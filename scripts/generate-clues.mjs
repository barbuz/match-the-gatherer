/**
 * Offline daily-clue generator (spec §3, backend spec §3.7).
 *
 * Downloads Scryfall's `default_cards` JSONL bulk file once, builds the same
 * vintage-legal / first-printing universe the game uses, resolves the target
 * card for the upcoming days with the backend's FNV-1a selection, and writes a
 * compact clue table (JSON + D1 upsert SQL) for the Worker to read.
 *
 * The simulation is intentionally offline: a 3,000-run random simulation over
 * an 18k-card pool costs far more than a Worker request may spend, and the
 * Worker only needs the chosen clue. Run this in CI/containers, never in the
 * request path.
 *
 * Usage:
 *   node scripts/generate-clues.mjs                 # day+1 and day+2, 3000 sims
 *   node scripts/generate-clues.mjs --days 3
 *   node scripts/generate-clues.mjs --date 2026-12-01
 *   node scripts/generate-clues.mjs --sims 200 --limit 500   # quick smoke run
 *   node scripts/generate-clues.mjs --bulk path/to/default-cards.jsonl.gz
 *
 * Outputs `clues/clues.json` and `clues/clues.sql` by default.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

import { selectClue, mulberry32 } from '../src/lib/game/clueSelection.js';
import { seedFromDateKey, utcDateKey } from '../src/lib/game/dailySeed.js';

const SCRYFALL = 'https://api.scryfall.com';
const USER_AGENT = 'match-the-gatherer-clue-generator/1.0';
const POLICY_VERSION = 'clue-v3';
const CACHE_DIR = '.clue-cache';

/** Layouts that are not real, playable cards (tokens, emblems, art, …). */
const BAD_LAYOUTS = new Set([
  'token',
  'double_faced_token',
  'emblem',
  'art_series',
  'reversible_card',
  'planar',
  'scheme',
  'vanguard',
]);

/** Vintage allows restricted cards too. */
const VINTAGE_LEGAL = new Set(['legal', 'restricted']);

function argOf(flag, fallback) {
  const args = process.argv.slice(2);
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
}

function hasFlag(flag) {
  return process.argv.slice(2).includes(flag);
}

/** The same universe filter the game/backend uses, plus a playable layout. */
export function isUniverseCard(card, { filterAPrefix = true } = {}) {
  if (!card || typeof card !== 'object') return false;
  if (card.lang !== 'en') return false;
  if (card.reprint !== false) return false;
  if (filterAPrefix && String(card.name ?? '').startsWith('A-')) return false;
  if (!VINTAGE_LEGAL.has(card.legalities?.vintage ?? '')) return false;
  if (BAD_LAYOUTS.has(card.layout ?? '')) return false;
  return Boolean(card.oracle_id && card.name);
}

/** Sane fields + an image, mirroring the backend's quality gate. */
export function passesQualityGate(card) {
  if (!card?.name || !card.oracle_id) return false;
  if (!card.image_uris && !(card.card_faces?.some((f) => f.image_uris))) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(card.released_at ?? '')) return false;
  return VINTAGE_LEGAL.has(card.legalities?.vintage ?? '') && card.reprint === false;
}

/** Build the universe from parsed cards, deduplicating by oracle id. */
export function buildUniverse(cards, options = {}) {
  const seen = new Set();
  const universe = [];
  for (const card of cards) {
    if (!isUniverseCard(card, options)) continue;
    if (seen.has(card.oracle_id)) continue;
    seen.add(card.oracle_id);
    universe.push(card);
  }
  return universe;
}

/** Resolve the backend's daily target for a UTC date key from the universe. */
export function resolveDailyTarget(dateKey, names, byName, { attempts = 100 } = {}) {
  if (!Array.isArray(names) || names.length === 0) return null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const idx = seedFromDateKey(`${dateKey}:${attempt}`) % names.length;
    const card = byName.get(String(names[idx] ?? '').toLocaleLowerCase());
    if (card && passesQualityGate(card)) return card;
  }
  return null;
}

/** UTC date keys for `count` days starting at `start` (inclusive). */
export function dateRange(start, count) {
  const base = new Date(`${start}T00:00:00Z`);
  const keys = [];
  for (let i = 0; i < count; i += 1) keys.push(utcDateKey(new Date(base.getTime() + i * 86_400_000)));
  return keys;
}

/** One compact clue row, matching the `daily_clues` table. */
export function clueRow(dateKey, target, universe, {
  simulations = 3000,
  textWordLimit = 40,
  minPoolSize = 1,
  bulkVersion = null,
  policyVersion = POLICY_VERSION,
  rng = mulberry32(seedFromDateKey(dateKey)),
} = {}) {
  const { selected, audit, candidates, universeSize } = selectClue(target, universe, {
    simulations,
    textWordLimit,
    minPoolSize,
    rng,
  });
  if (!selected) throw new Error(`no clue candidate for ${dateKey} (${target?.name})`);
  return {
    date: dateKey,
    target: target.name,
    oracle_id: target.oracle_id,
    clue_type: selected.property,
    clue_value: selected.value,
    second_type: null,
    second_value: null,
    random_win_rate: selected.pWin6,
    mode_guess: selected.mode,
    mean_guess: selected.mean,
    median_guess: selected.median,
    pool_size: selected.poolSize,
    policy_version: policyVersion,
    bulk_version: bulkVersion,
    generated_at: new Date().toISOString(),
    universe_size: universeSize,
    candidates,
    audit,
  };
}

const SQL_COLUMNS = [
  'date',
  'oracle_id',
  'clue_type',
  'clue_value',
  'second_type',
  'second_value',
  'random_win_rate',
  'mode_guess',
  'mean_guess',
  'median_guess',
  'pool_size',
  'policy_version',
  'bulk_version',
  'generated_at',
];

function sqlValue(value) {
  if (value == null) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** D1 upsert SQL for the generated rows. */
export function toSql(rows) {
  const columns = SQL_COLUMNS.join(', ');
  const updates = SQL_COLUMNS.filter((c) => c !== 'date')
    .map((c) => `${c} = excluded.${c}`)
    .join(', ');
  const statements = rows.map((row) => {
    const values = SQL_COLUMNS.map((c) => sqlValue(row[c])).join(', ');
    return `INSERT INTO daily_clues (${columns}) VALUES (${values}) ON CONFLICT(date) DO UPDATE SET ${updates};`;
  });
  return `${statements.join('\n')}\n`;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`GET ${url} failed: HTTP ${res.status}`);
  return res.json();
}

async function download(url, dest) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/gzip, application/json' },
  });
  if (!res.ok) throw new Error(`GET ${url} failed: HTTP ${res.status}`);
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  await fs.promises.rename(tmp, dest);
}

async function* readJsonl(file) {
  const input = file.endsWith('.gz')
    ? fs.createReadStream(file).pipe(zlib.createGunzip())
    : fs.createReadStream(file);
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) yield JSON.parse(trimmed);
  }
}

/** Resolve the bulk JSONL path, downloading/caching it by `updated_at`. */
export async function ensureBulk({ bulkPath = null, cacheDir = CACHE_DIR } = {}) {
  if (bulkPath) return { file: bulkPath, updatedAt: null };
  const meta = await fetchJson(`${SCRYFALL}/bulk-data/default_cards`);
  const url = meta.jsonl_download_uri ?? meta.download_uri;
  if (!url) throw new Error('default_cards bulk metadata has no JSONL download URI');
  const file = path.join(cacheDir, 'default-cards.jsonl.gz');
  const stamp = path.join(cacheDir, 'bulk-meta.json');
  let cached = null;
  try {
    cached = JSON.parse(await fs.promises.readFile(stamp, 'utf8'));
  } catch {
    // no cache
  }
  if (cached?.updated_at === meta.updated_at && fs.existsSync(file)) {
    return { file, updatedAt: meta.updated_at };
  }
  console.error(`downloading ${url}`);
  await download(url, file);
  await fs.promises.writeFile(
    stamp,
    JSON.stringify({ updated_at: meta.updated_at, url, compressed_size: meta.compressed_size }, null, 2)
  );
  return { file, updatedAt: meta.updated_at };
}

export async function generateClues({
  dates,
  bulkPath = null,
  cacheDir = CACHE_DIR,
  simulations = 3000,
  textWordLimit = 40,
  minPoolSize = 1,
  limit = 0,
  namesPath = null,
} = {}) {
  const { file, updatedAt } = await ensureBulk({ bulkPath, cacheDir });
  const universe = [];
  for await (const card of readJsonl(file)) {
    if (!isUniverseCard(card)) continue;
    universe.push(card);
    if (limit > 0 && universe.length >= limit) break;
  }
  if (universe.length === 0) throw new Error(`no cards in ${file}`);

  const names = namesPath
    ? JSON.parse(await fs.promises.readFile(namesPath, 'utf8'))
    : (await fetchJson(`${SCRYFALL}/catalog/card-names`)).data.filter((n) => !n.startsWith('A-'));

  const byName = new Map();
  for (const card of universe) byName.set(String(card.name).toLocaleLowerCase(), card);

  const rows = [];
  for (const dateKey of dates) {
    const target = resolveDailyTarget(dateKey, names, byName);
    if (!target) throw new Error(`could not resolve a target for ${dateKey}`);
    const row = clueRow(dateKey, target, universe, {
      simulations,
      textWordLimit,
      minPoolSize,
      bulkVersion: updatedAt,
    });
    rows.push(row);
    console.error(
      `${dateKey} ${target.name}: ${row.clue_type}:${row.clue_value} ` +
        `pool=${row.pool_size} pWin6=${row.random_win_rate.toFixed(3)}`
    );
  }
  return { rows, bulkVersion: updatedAt, universeSize: universe.length };
}

async function main() {
  const start = argOf('--date', null);
  const days = Number(argOf('--days', '2'));
  const startDate = start ?? utcDateKey(new Date(Date.now() + 86_400_000));
  const dates = dateRange(startDate, days);
  const simulations = Number(argOf('--sims', '3000'));
  const textWordLimit = Number(argOf('--text-words', '40'));
  const minPoolSize = Number(argOf('--min-pool', '1'));
  const limit = Number(argOf('--limit', '0'));
  const bulkPath = argOf('--bulk', null);
  const namesPath = argOf('--names', null);
  const out = argOf('--out', 'clues/clues.json');
  const sqlOut = argOf('--sql', 'clues/clues.sql');

  const { rows, bulkVersion, universeSize } = await generateClues({
    dates,
    bulkPath,
    simulations,
    textWordLimit,
    minPoolSize,
    limit,
    namesPath,
  });

  const payload = {
    generated_at: new Date().toISOString(),
    policy_version: POLICY_VERSION,
    bulk_version: bulkVersion,
    universe_size: universeSize,
    rows: rows.map(({ audit, candidates, ...row }) => row),
    audit: rows.map(({ date, candidates, audit }) => ({
      date,
      candidates,
      simulated: audit,
    })),
  };
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  await fs.promises.writeFile(out, `${JSON.stringify(payload, null, 2)}\n`);
  await fs.promises.mkdir(path.dirname(sqlOut), { recursive: true });
  await fs.promises.writeFile(sqlOut, toSql(rows));
  console.error(`wrote ${out} and ${sqlOut}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}

export { hasFlag, argOf };
