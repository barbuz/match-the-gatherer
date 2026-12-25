/**
 * Local mock of the daily backend, for manual QA (AGENTS.md "Manual QA against
 * a local mock"). Serves the built `dist/` **and** the API from one origin, so
 * the app and the API share an origin and the service worker can't serve a
 * different build than the API you think you're testing.
 *
 * Mirrors the real Worker's quirks deliberately:
 * - `/api/daily/<date>` is a **pre-gzipped** body with **no `Content-Encoding`**
 *   (backend spec §3.4), so the client's own inflate path is exercised.
 * - a non-today date 302s to today, so the client's final-URL day-key logic runs.
 * - `/api/stats*` returns aggregates with no `target` (§4.5).
 *
 * The preset reveal is a type-line stand-in chosen by FNV-1a over the date key
 * (the real clue lives in `daily_clues`). The control page also takes a manual
 * target + clue, or picks a random target + clue for a blind test; both are
 * derived from the card's type line, keywords and oracle text.
 *
 * Usage (run from the repo root so `dist/` and `.mock-cards/` resolve):
 *   npm run mock            # or: node scripts/mock-server.mjs [--port 12000] [--dist dist]
 * Then open http://127.0.0.1:<port>/mock to pick a preset, choose a target and
 * clue manually, or start a blind game, or /#/daily to play.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { searchableOracleText, stripReminderText } from '../src/lib/game/comparison.js';

const args = process.argv.slice(2);
const argOf = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};

const PORT = Number(argOf('--port', process.env.PORT ?? 12000));
const DIST = path.resolve(argOf('--dist', 'dist'));
const CARD_CACHE = path.resolve('.mock-cards');
/** Cards offered on the control page, chosen to exercise different clues. */
const SCENARIOS = [
  { id: 'kithkin', label: 'Kithkin Healer', why: 'one subtype of several', name: 'Kithkin Healer' },
  { id: 'solring', label: 'Sol Ring', why: 'single type, no subtypes', name: 'Sol Ring' },
  { id: 'counterspell', label: 'Counterspell', why: 'vowel-initial type ("an …")', name: 'Counterspell' },
  { id: 'llanowar', label: 'Llanowar Elves', why: 'vowel-initial subtype ("an Elf")', name: 'Llanowar Elves' },
  { id: 'akroma', label: 'Akroma, Angel of Wrath', why: 'supertypes are candidates too', name: 'Akroma, Angel of Wrath' },
  { id: 'doctor', label: 'The Tenth Doctor', why: 'multi-word subtype splits ("Time", "Lord", "Doctor")', name: 'The Tenth Doctor' },
];


// ---------------------------------------------------------------- utilities

const utcDateKey = (d = new Date()) => d.toISOString().slice(0, 10);

let activeId = process.env.MOCK_CARD ?? 'kithkin';
/** A manual/random target + clue; overrides `activeId`/`selectReveal` when set. */
let activeCard = null;
let activeReveal = null;
let activeBlind = false;
/** The date the mock pretends is today; any other requested date 302s to it. */
let activeDate = argOf('--date', process.env.MOCK_DATE ?? utcDateKey());
/** `full` (default), `small` (5 players) or `none` (only your result) for QA. */
const SEED = argOf('--seed', process.env.MOCK_SEED ?? 'full');

function seedFromDateKey(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const SUPER_TYPES = new Set(['Basic', 'Legendary', 'Snow', 'World', 'Ongoing']);

function typeLineTokens(typeLine) {
  const text = String(typeLine ?? '');
  const dash = text.indexOf('—');
  const left = (dash === -1 ? text : text.slice(0, dash)).trim();
  const right = dash === -1 ? '' : text.slice(dash + 1).trim();
  const out = [];
  for (const t of left.split(/\s+/).filter(Boolean)) {
    out.push({ property: SUPER_TYPES.has(t) ? 'supertype' : 'type', value: t });
  }
  for (const t of right.split(/\s+/).filter(Boolean)) {
    out.push({ property: 'subtype', value: t });
  }
  return out;
}

const escapeHtml = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]),
  );

/** Original-case oracle text, union of faces, reminder spans stripped. */
function oracleSource(card) {
  const faces =
    Array.isArray(card?.card_faces) && card.card_faces.length ? card.card_faces : [card];
  return faces.map((f) => stripReminderText(f?.oracle_text ?? '')).join('\n');
}

/**
 * Oracle words the backend's clue generator bans as too broad to be a useful
 * blind clue (the full policy lives in the backend). Only filters the random
 * pick; a manual clue may still use any word the card contains.
 */
const CLUE_STOPWORDS = new Set(
  `a about above after again against all also an and another any are as at be because been before
   being below between both but by can card cards cast casts cost costs could creature creatures
   create creates created damage destroy did do does done down draw draws during each either else
   even ever every exile exiled first for from get gets gain gains had hand hands has have having he
   her here hers him his how if in instead into is it its just last less least library life like
   lose loses make makes many may me might more most much must my near neither new next no not now
   of off on once one only or other others our out over own owner owners per player players play
   plays played permanent permanents put puts rather sacrifice same she should since so some spell
   spells still such target targets than that the their them then there these they this those
   though through to token tokens too turn turns under until up upon us very was we were what when
   whenever where whether which while who whom whose why will with within without would yet you your
   two three four five six seven eight nine ten second`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Every clue the control page can offer for a card: type-line words, keywords,
 * and oracle-text words / numbers / p/t words / adjacent {symbol} runs (the
 * families the backend's generator emits).
 */
function clueCandidates(card) {
  const out = [];
  const seen = new Set();
  const add = (property, family, value) => {
    const v = String(value ?? '').trim();
    if (!v || v.includes('"')) return;
    const key = `${property}:${v.toLocaleLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ property, family, value: v });
  };
  const faces =
    Array.isArray(card?.card_faces) && card.card_faces.length ? card.card_faces : [card];
  for (const face of faces) {
    for (const token of typeLineTokens(face?.type_line ?? '')) {
      add(token.property, 'type line', token.value);
    }
  }
  for (const keyword of Array.isArray(card?.keywords) ? card.keywords : []) {
    add('keyword', 'keyword', keyword);
  }
  const text = oracleSource(card);
  const withoutSymbols = text.replace(/\{[^}\n]*\}/g, ' ');
  for (const m of withoutSymbols.matchAll(/[\p{L}][\p{L}'-]{2,}/gu)) {
    if (m[0].length >= 3) add('oracle', 'oracle word', m[0]);
  }
  const withoutNumbers = withoutSymbols.replace(/[+-]?\d+\/\d+/g, ' ');
  for (const m of withoutNumbers.matchAll(/\b\d+\b/g)) add('oracle', 'oracle number', m[0]);
  for (const m of text.matchAll(/[+-]?\d+\/\d+/g)) add('oracle', 'oracle P/T', m[0]);
  for (const m of text.matchAll(/(?:\{[^}\n]{1,15}\})+/g)) add('oracle', 'oracle symbol', m[0]);
  return out;
}

/** Validate a manually chosen clue against the card; null when it isn't there. */
function validateReveal(card, property, value) {
  const v = String(value ?? '').trim();
  if (!v || v.includes('"')) return null;
  const lower = v.toLocaleLowerCase();
  if (property === 'keyword') {
    const keyword = (Array.isArray(card?.keywords) ? card.keywords : []).find(
      (k) => String(k).toLocaleLowerCase() === lower,
    );
    return keyword ? { property, value: keyword } : null;
  }
  if (property === 'supertype' || property === 'type' || property === 'subtype') {
    const faces =
      Array.isArray(card?.card_faces) && card.card_faces.length ? card.card_faces : [card];
    for (const face of faces) {
      const token = typeLineTokens(face?.type_line ?? '').find(
        (t) => t.value.toLocaleLowerCase() === lower,
      );
      if (token) return { property, value: token.value };
    }
    return null;
  }
  if (property === 'oracle') {
    return searchableOracleText(card).includes(lower) ? { property, value: v } : null;
  }
  return null;
}

/**
 * Type-line stand-in for the backend's stored clue (§3.7). The real clue is
 * chosen offline and read from `daily_clues`, so the mock cannot reproduce it
 * without that row; a date-random type word still exercises the clue UI.
 */
function selectReveal(dateKey, card) {
  const faces = Array.isArray(card?.card_faces) && card.card_faces.length ? card.card_faces : [card];
  const out = [];
  const seen = new Set();
  for (const face of faces) {
    for (const token of typeLineTokens(face?.type_line ?? '')) {
      const key = token.value.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(token);
    }
  }
  return out.length ? out[seedFromDateKey(dateKey) % out.length] : null;
}

/**
 * The next date (starting from the mock's today) whose reveal is `value` for
 * this card, so the control page can offer "show me the an Elf clue" without
 * making the user hunt through dates by hand.
 */
function nextDateRevealing(card, value, from = activeDate) {
  const start = Date.parse(`${from}T00:00:00Z`);
  for (let i = 0; i < 400; i++) {
    const key = utcDateKey(new Date(start + i * 86_400_000));
    if (selectReveal(key, card)?.value === value) return key;
  }
  return null;
}

// ------------------------------------------------------------------- cards

async function loadCard(name) {
  fs.mkdirSync(CARD_CACHE, { recursive: true });
  const file = path.join(CARD_CACHE, `${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  // The same query the app uses to resolve a guess (lib/api/scryfall.js), so
  // the served printing is the one the board compares against. A bare
  // `cards/named?exact=` returns Scryfall's *newest* printing instead, which
  // shows a phantom "target is newer" date clue on every guess.
  const q = encodeURIComponent(`!"${name}" not:reprint`);
  const url = `https://api.scryfall.com/cards/search?q=${q}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'mtg-mock/1.0' } });
  if (!res.ok) throw new Error(`Scryfall ${res.status} for ${name}`);
  const body = await res.json();
  const card = body?.data?.[0];
  if (!card) throw new Error(`Scryfall returned no card for ${name}`);
  fs.writeFileSync(file, JSON.stringify(card, null, 2));
  return card;
}

const cards = new Map();
async function prefetchCards() {
  for (const s of SCENARIOS) {
    try {
      cards.set(s.id, await loadCard(s.name));
    } catch (err) {
      console.warn(`! could not preload ${s.name}: ${err.message}`);
    }
  }
}

/** Pick a random non-empty clue family, then a value from it. */
function randomReveal(card) {
  const clues = clueCandidates(card);
  const families = [...new Set(clues.map((c) => c.family))].sort(() => Math.random() - 0.5);
  for (const family of families) {
    const pool = clues.filter(
      (c) =>
        c.family === family &&
        (family !== 'oracle word' || !CLUE_STOPWORDS.has(c.value.toLocaleLowerCase())),
    );
    if (pool.length) return pool[Math.floor(Math.random() * pool.length)];
  }
  return null;
}

/** A random vintage-legal non-reprint card, resolved to its oldest printing. */
async function randomCard() {
  for (let i = 0; i < 6; i += 1) {
    const res = await fetch(
      `https://api.scryfall.com/cards/random?q=${encodeURIComponent('f:v not:reprint')}`,
      { headers: { 'User-Agent': 'mtg-mock/1.0' } },
    );
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, (Number(res.headers.get('retry-after')) || 3) * 1000));
      continue;
    }
    if (!res.ok) continue;
    const card = await res.json();
    if (!card?.name || card.name.startsWith('A-')) continue;
    try {
      return await loadCard(card.name);
    } catch (err) {
      console.warn(`! random card load failed: ${err.message}`);
    }
  }
  throw new Error('could not choose a random card');
}

function setCustomGame(card, reveal, blind) {
  activeId = null;
  activeCard = card;
  activeReveal = { property: reveal.property, value: reveal.value };
  activeBlind = blind;
  activeDate = utcDateKey();
  statsByDay.clear();
  seenDevices.clear();
}

// ------------------------------------------------------------------- stats

/** In-memory aggregates, so a played game shows up in the summary. */
const statsByDay = new Map();
const seenDevices = new Set();

function emptyStats(date) {
  return { date, won: 0, lost: 0, abandoned: 0, byPosition: {} };
}

/**
 * Raw (hints, mistakes) shares for the seeded crowd, so the endgame map has a
 * shape to draw. The Worker stores raw pairs; the client buckets them.
 */
const POSITION_WEIGHTS = [
  [0, 0, 0.52],
  [1, 0, 0.18],
  [2, 0, 0.04],
  [0, 1, 0.14],
  [1, 1, 0.07],
  [2, 1, 0.02],
  [0, 2, 0.02],
  [1, 2, 0.01],
];

/** Wins per solve length for the seeded crowd. */
const SEED_WINS = { 1: 12, 2: 48, 3: 96, 4: 118, 5: 89, 6: 49 };

/** Add `value` players to one column of a map cell. */
function addToCell(byPosition, hints, mistakes, column, value) {
  const split = (byPosition[`${hints}-${mistakes}`] ??= {});
  split[column] = (split[column] ?? 0) + value;
}

/**
 * Spread `count` players over the shares, parking the rounding remainder in the
 * biggest cell so a column always adds back up to `count` — a real day's map
 * total is `won + lost`, and the summary header reads that total.
 */
function spread(byPosition, column, count) {
  const values = POSITION_WEIGHTS.map(([, , share]) => Math.round(count * share));
  values[0] += count - values.reduce((a, b) => a + b, 0);
  POSITION_WEIGHTS.forEach(([hints, mistakes], i) => {
    if (values[i] > 0) addToCell(byPosition, hints, mistakes, column, values[i]);
  });
}

/** Wins into their column, losses into `out`. */
function seedPositions(byPosition, lost) {
  for (const [n, total] of Object.entries(SEED_WINS)) spread(byPosition, n, total);
  spread(byPosition, 'out', lost);
}

/** The Worker's `toPublicStats` shape: the day's totals and the map. */
const publicStats = (s) => ({
  date: s.date,
  won: s.won,
  lost: s.lost,
  abandoned: s.abandoned,
  byPosition: s.byPosition,
});

function statsFor(date) {
  if (!statsByDay.has(date)) {
    const s = emptyStats(date);
    if (SEED === 'none') {
      statsByDay.set(date, s);
      return s;
    }
    if (SEED === 'band') {
      // The busiest column sits just under the dots->bars switch, so the
      // overlap is visible instead of implied.
      s.won = 18;
      s.lost = 3;
      s.byPosition = { '0-0': { '6': 15 }, '1-1': { '4': 3 }, '2-2': { out: 3 } };
      statsByDay.set(date, s);
      return s;
    }
    if (SEED === 'small') {
      s.won = 4;
      s.lost = 1;
      s.byPosition = { '0-0': { '3': 3 }, '1-1': { '4': 1 }, '0-2': { out: 1 } };
      statsByDay.set(date, s);
      return s;
    }
    // Seed with a plausible crowd so the summary isn't an empty skeleton.
    s.won = Object.values(SEED_WINS).reduce((a, b) => a + b, 0);
    s.lost = 96;
    s.abandoned = 23;
    seedPositions(s.byPosition, s.lost);
    statsByDay.set(date, s);
  }
  return statsByDay.get(date);
}

// -------------------------------------------------------------------- http

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
};

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, headers);
  res.end(body);
};

const sendJson = (res, status, obj) =>
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json' });

function gzip(buf) {
  return zlib.gzipSync(buf);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function controlPage() {
  const rows = SCENARIOS.map((s) => {
    const card = cards.get(s.id);
    const reveal = card ? selectReveal(activeDate, card) : null;
    const active = s.id === activeId;
    const clue = reveal ? `${reveal.property}: ${reveal.value}` : '—';
    // Offer a jump to each other token this card could reveal, so the article
    // cases ("an Elf", "a Kithkin") are one click away instead of a date hunt.
    const tokens = card ? typeLineTokens(card.type_line) : [];
    const jumps = tokens
      .filter((t) => t.value !== reveal?.value)
      .map((t) => {
        const date = nextDateRevealing(card, t.value);
        return date
          ? `<a href="/mock/select/${s.id}/${date}">${t.value}</a>`
          : t.value;
      })
      .join(' · ');
    return `<tr class="${active ? 'on' : ''}">
      <td><a href="/mock/select/${s.id}">${s.label}</a></td>
      <td class="why">${s.why}</td>
      <td><code>${card?.type_line ?? '?'}</code></td>
      <td>${clue}${active ? ' <strong>· active</strong>' : ''}
          ${jumps ? `<div class="jumps">also: ${jumps}</div>` : ''}</td>
    </tr>`;
  }).join('\n');

  const custom = activeCard
    ? activeBlind
      ? '<div class="note">A <strong>blind game</strong> is active — the target and clue are hidden here. The game itself shows the clue.</div>'
      : `<div class="note">A custom game is active: <strong>${escapeHtml(activeCard.name)}</strong></div>`
    : '';
  const scenarioNames = SCENARIOS.map((s) => `<option value="${s.name}"></option>`).join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Mock backend</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body { font: 15px/1.5 system-ui, sans-serif; margin: 2rem auto; max-width: 62rem; padding: 0 1rem; }
  h1 { font-size: 1.3rem; } h2 { font-size: 1rem; margin-top: 2rem; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: .45rem .6rem; border-bottom: 1px solid #ddd; vertical-align: top; }
  tr.on { background: #eef6ff; }
  .why { color: #666; font-size: .9em; }
  .jumps { color: #666; font-size: .85em; margin-top: .25rem; }
  code { background: #f4f4f4; padding: .1rem .3rem; border-radius: 3px; }
  .play { display: inline-block; margin-top: 1rem; padding: .6rem 1rem; background: #1b6ef3;
          color: #fff; text-decoration: none; border-radius: 6px; font-weight: 600; }
  .note { background: #fffbe6; border-left: 3px solid #e6c200; padding: .6rem .8rem; margin: 1rem 0; }
  .hint { color: #666; font-size: .9em; }
  .form { background: #f7f9fc; border: 1px solid #dde5f0; border-radius: 8px; padding: 1rem; }
  .form label { display: block; margin: .55rem 0; font-weight: 600; }
  .form input, .form select, .form button { font: inherit; padding: .45rem .55rem; border: 1px solid #b9c6d8;
          border-radius: 5px; background: #fff; }
  .form input { min-width: 22rem; max-width: 100%; }
  .form button { cursor: pointer; background: #1b6ef3; color: #fff; border-color: #1b6ef3; font-weight: 600; }
  .form button.secondary { background: #fff; color: #1b6ef3; }
  .form button:disabled { opacity: .45; cursor: not-allowed; }
  .form .status { min-height: 1.5em; color: #555; margin: .6rem 0 0; }
  .form .loaded { color: #333; font-size: .95em; margin-top: .5rem; }
</style></head><body>
<h1>Mock backend</h1>
<p>Origin <code>http://127.0.0.1:${PORT}</code> · mock day <code>${activeDate}</code></p>
<div class="note">Starting a game clears this origin's caches (IndexedDB, localStorage,
service worker) and then loads the daily game, so you always get the newly chosen
card rather than a cached answer for today.</div>
${custom}
<h2>Pick a target and clue</h2>
<p class="hint">Fetch any card, then pick one of its type-line words, keywords or
oracle-text clues. <strong>Random blind game</strong> chooses both server-side and
does not reveal them here — the game shows only its clue.</p>
<div class="form">
  <label>Target card
    <input id="target" list="scenario-names" placeholder="Type a card name…" autocomplete="off">
    <datalist id="scenario-names">${scenarioNames}</datalist>
  </label>
  <button id="load" type="button">Load card</button>
  <div id="loaded" class="loaded"></div>
  <label>Clue property <select id="property" disabled></select></label>
  <label>Clue value
    <input id="value" list="values" placeholder="Pick from the list or type a value" autocomplete="off" disabled>
    <datalist id="values"></datalist>
  </label>
  <button id="start" type="button" disabled>Start game</button>
  <button id="random" type="button" class="secondary">Random blind game</button>
  <p id="status" class="status"></p>
</div>
<h2>Or a preset</h2>
<table>
  <tr><th>Card</th><th>Demonstrates</th><th>Type line</th><th>Today's clue</th></tr>
  ${rows}
</table>
<a class="play" href="/#/daily">Play the daily game →</a>
<h2>Request log</h2>
<p>Every API call is printed to the server's stdout, so you can confirm which
requests the app actually makes.</p>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const PROPERTIES = ['supertype', 'type', 'subtype', 'keyword', 'oracle'];
  let loaded = null;
  let clues = [];
  const setStatus = (text) => { $('status').textContent = text; };
  const fillValues = () => {
    const chosen = $('property').value;
    const list = clues.filter((c) => c.property === chosen);
    $('values').innerHTML = '';
    for (const c of list) {
      const o = document.createElement('option');
      o.value = c.value;
      o.label = c.family;
      $('values').appendChild(o);
    }
    $('value').value = list[0]?.value ?? '';
  };
  $('load').addEventListener('click', async () => {
    const name = $('target').value.trim();
    if (!name) { setStatus('Type a card name first.'); return; }
    $('load').disabled = true;
    $('start').disabled = true;
    setStatus('Loading card…');
    try {
      const res = await fetch('/mock/clues?name=' + encodeURIComponent(name));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      loaded = data.name;
      clues = data.clues;
      $('loaded').textContent = data.name + ' — ' + data.type_line;
      $('property').innerHTML = '';
      for (const p of PROPERTIES) {
        const count = clues.filter((c) => c.property === p).length;
        const o = document.createElement('option');
        o.value = p;
        o.textContent = p + (count ? ' (' + count + ')' : ' (none — type a value)');
        $('property').appendChild(o);
      }
      $('property').value =
        PROPERTIES.find((p) => clues.some((c) => c.property === p)) ?? PROPERTIES[0];
      $('property').disabled = false;
      $('value').disabled = false;
      fillValues();
      $('start').disabled = false;
      setStatus(clues.length + ' clues available.');
    } catch (err) {
      loaded = null;
      $('loaded').textContent = '';
      $('property').disabled = true;
      $('value').disabled = true;
      setStatus('Could not load: ' + err.message);
    } finally {
      $('load').disabled = false;
    }
  });
  $('property').addEventListener('change', fillValues);
  $('start').addEventListener('click', async () => {
    if (!loaded) return;
    $('start').disabled = true;
    setStatus('Starting…');
    try {
      const res = await fetch('/mock/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: loaded, property: $('property').value, value: $('value').value.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      location.href = data.redirect;
    } catch (err) {
      setStatus('Could not start: ' + err.message);
      $('start').disabled = false;
    }
  });
  $('random').addEventListener('click', async () => {
    $('random').disabled = true;
    setStatus('Choosing a random card and clue…');
    try {
      const res = await fetch('/mock/random', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      location.href = data.redirect;
    } catch (err) {
      setStatus('Could not start: ' + err.message);
      $('random').disabled = false;
    }
  });
})();
</script>
</body></html>`;
}

/** Shown after starting a game: clears client caches, then loads the game. */
function clearingPage(label) {
  const target = label ? `<strong>${escapeHtml(label)}</strong>` : 'a blind game';
  const title = label ? `Switching to ${escapeHtml(label)}…` : 'Choosing a blind game…';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:15px/1.5 system-ui,sans-serif;margin:4rem auto;max-width:32rem;text-align:center;}</style>
</head><body>
<p>Switching to ${target}…</p>
<p id="s">Clearing caches…</p>
<script>
(async () => {
  const set = (t) => { document.getElementById('s').textContent = t; };
  try {
    localStorage.clear();
    sessionStorage.clear();
    for (const d of await indexedDB.databases()) {
      if (d.name) await new Promise((r) => {
        const req = indexedDB.deleteDatabase(d.name);
        req.onsuccess = req.onerror = req.onblocked = r;
      });
    }
    if ('caches' in window) {
      for (const k of await caches.keys()) await caches.delete(k);
    }
    if (navigator.serviceWorker) {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    }
    set('Loading the game…');
    location.replace('/?fresh=' + Date.now() + '#/daily');
  } catch (err) {
    set('Could not clear caches: ' + err.message + ' — clear them manually, then open /#/daily');
  }
})();
</script>
</body></html>`;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  console.log(`${req.method} ${url.pathname}${url.search}`);

  // ---- control
  if (url.pathname === '/mock') return send(res, 200, controlPage(), { 'Content-Type': TYPES['.html'] });
  const sel = /^\/mock\/select\/([\w-]+)(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(url.pathname);
  if (sel) {
    if (!cards.has(sel[1])) return sendJson(res, 404, { error: 'unknown scenario' });
    activeId = sel[1];
    activeCard = null;
    activeReveal = null;
    activeBlind = false;
    if (sel[2]) activeDate = sel[2];
    statsByDay.clear();
    seenDevices.clear();
    console.log(`  → active card is now ${activeId}`);
    // The app caches the day's answer (and the game) client-side, so a plain
    // redirect would keep showing the previous card. Clear everything first,
    // then navigate; a 302 can't do that, hence this page.
    const label = SCENARIOS.find((s) => s.id === sel[1])?.label ?? sel[1];
    return send(res, 200, clearingPage(label), { 'Content-Type': TYPES['.html'] });
  }

  if (url.pathname === '/mock/clear') {
    const blind = url.searchParams.get('blind') === '1';
    return send(res, 200, clearingPage(blind ? null : url.searchParams.get('name')), {
      'Content-Type': TYPES['.html'],
    });
  }

  if (url.pathname === '/mock/clues') {
    const name = url.searchParams.get('name')?.trim();
    if (!name) return sendJson(res, 400, { error: 'name is required' });
    try {
      const card = await loadCard(name);
      return sendJson(res, 200, {
        name: card.name,
        type_line: card.type_line,
        clues: clueCandidates(card),
      });
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  if (url.pathname === '/mock/start' && req.method === 'POST') {
    let record;
    try {
      record = JSON.parse(await readBody(req));
    } catch {
      return sendJson(res, 400, { error: 'bad json' });
    }
    const { name, property, value } = record ?? {};
    if (!name) return sendJson(res, 400, { error: 'name is required' });
    let card;
    try {
      card = await loadCard(name);
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
    const reveal = validateReveal(card, property, value);
    if (!reveal) {
      return sendJson(res, 400, { error: `"${value}" is not a ${property} clue on ${card.name}` });
    }
    setCustomGame(card, reveal, false);
    console.log(`  → custom game: ${card.name} / ${reveal.property}: ${reveal.value}`);
    return sendJson(res, 200, { redirect: `/mock/clear?name=${encodeURIComponent(card.name)}` });
  }

  if (url.pathname === '/mock/random' && req.method === 'POST') {
    try {
      const card = await randomCard();
      const reveal = randomReveal(card);
      if (!reveal) return sendJson(res, 500, { error: 'that card has no usable clue' });
      setCustomGame(card, reveal, true);
      // Deliberately does not log the card or clue: a blind game.
      console.log('  → blind game selected');
      return sendJson(res, 200, { redirect: '/mock/clear?blind=1' });
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  // ---- api
  const daily = /^\/api\/daily\/(\d{4}-\d{2}-\d{2})$/.exec(url.pathname);
  if (daily) {
    // Any date but the mock's "today" 302s to it, so the client's final-URL
    // day-key logic is exercised (backend §3.4).
    const today = activeDate;
    if (daily[1] !== today) {
      return send(res, 302, '', { Location: `/api/daily/${today}` });
    }
    const card = activeCard ?? cards.get(activeId);
    if (!card) return sendJson(res, 500, { error: 'no card loaded' });
    const envelope = JSON.stringify({
      card,
      reveal: activeReveal ?? selectReveal(today, card),
      generated_at: new Date().toISOString(),
    });
    // Pre-gzipped, and deliberately no Content-Encoding (backend §3.4).
    return send(res, 200, gzip(Buffer.from(envelope)), { 'Content-Type': 'application/json' });
  }

  if (url.pathname === '/api/stats' && req.method === 'POST') {
    const body = await readBody(req);
    let record;
    try {
      record = JSON.parse(body);
    } catch {
      return sendJson(res, 400, { error: 'bad json' });
    }
    const { date, outcome, guesses, hintsUsed, mistakes, deviceId } = record ?? {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !['won', 'lost', 'abandoned'].includes(outcome)) {
      return sendJson(res, 400, { error: 'invalid record' });
    }
    // The Worker requires `mistakes`; mirror that so the mock can't accept a
    // payload production would reject.
    if (!Number.isInteger(mistakes)) {
      return sendJson(res, 400, { error: 'mistakes is required' });
    }
    const key = `${date}:${deviceId}`;
    if (!seenDevices.has(key)) {
      seenDevices.add(key);
      const s = statsFor(date);
      if (outcome === 'won') s.won += 1;
      else if (outcome === 'lost') s.lost += 1;
      else s.abandoned += 1;
      // Raw pair, exactly as the Worker stores it (§4.2). An abandoned game has
      // no solve length, so it stays off the map.
      if (outcome !== 'abandoned') {
        addToCell(s.byPosition, hintsUsed, mistakes, outcome === 'won' ? String(guesses) : 'out', 1);
      }
    }
    // No `target`, ever (§4.5).
    return sendJson(res, 200, publicStats(statsFor(date)));
  }

  const statsDay = /^\/api\/stats\/(\d{4}-\d{2}-\d{2})$/.exec(url.pathname);
  if (statsDay) return sendJson(res, 200, publicStats(statsFor(statsDay[1])));

  if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });

  // ---- static dist
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  const full = path.join(DIST, file);
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    // SPA fallback: unknown paths get the shell.
    return send(res, 200, fs.readFileSync(path.join(DIST, 'index.html')), {
      'Content-Type': TYPES['.html'],
    });
  }
  send(res, 200, fs.readFileSync(full), {
    'Content-Type': TYPES[path.extname(full)] ?? 'application/octet-stream',
  });
});

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error(`No build at ${DIST}/index.html — run npm run build first.`);
  process.exit(1);
}

await prefetchCards();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`mock on http://127.0.0.1:${PORT}  (control page: /mock)`);
  console.log(`cards loaded: ${[...cards.keys()].join(', ') || 'none'}`);
  console.log(`active card: ${activeId}`);
});
