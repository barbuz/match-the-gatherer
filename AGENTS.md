# AGENTS.md — Match the Gatherer

Wordle-style MTG daily guessing game (Svelte PWA). Spec: `match-the-gatherer-spec.md`.

## Commands

- `npm test` — vitest (comparison / scoring / countColors / gameState / hints / symbology / dailySeed / dailyApi / reveal)
- `npm run build` — production build to `dist/` (set `BASE_PATH=/repo-name/` on GitHub Pages)
- `npm run preview` — serve the production build

## Manual QA against a local mock (default procedure)

Exercising the **daily** game posts to the live stats sink, so never QA it
against production. Point the app at a local mock instead:

1. `VITE_API_BASE=<mock-origin> npm run build` — bakes the mock base URL into
   `dist/` (default build uses the real Worker). Rebuild without it afterwards.
2. Run `npm run mock` (or `node scripts/mock-server.mjs`; add `--port <n>` if
   12000 is taken) on that origin. It serves **both** `dist/` statically **and**
   the API:
   `GET /api/daily/<date>` (a real card JSON) and `GET|POST /api/stats*`
   (canned aggregates), and logs every request line. `http://127.0.0.1:<port>/mock`
   is a control page: pick one of six presets, fetch any target and pick one of
   its type-line words, keywords or oracle-text clues, or start a **random blind
   game** (the server picks a random vintage-legal card and clue and does not
   reveal them on the page; the game itself shows the clue). Every mode clears
   this origin's caches before loading the game.
   - The manual form's clue values are derived from the card: type-line words
     (`supertype`/`type`/`subtype`), `card.keywords`, and oracle-text words /
     numbers / p/t words / adjacent `{symbol}` runs. The server validates the
     chosen value against the card; an invalid one is rejected rather than
     serving a clue the hint query would contradict.
   - The blind pick is a random `f:v not:reprint` card (retried on `A-`
     Alchemy names), resolved to its oldest printing; the clue is a random
     non-empty family, with broad oracle words filtered by a stoplist. The
     server deliberately does not log the chosen card or clue.
   - The script fetches cards with the **same query the app uses**, `!"<name>"
     not:reprint` (i.e. the *oldest* printing), **not** `cards/named?exact=`:
     bare `named?exact` returns Scryfall's *newest* default printing, so the
     served card's `released_at` won't match the oldest printing every guess
     resolves to, and the board will show a phantom "target is newer" date clue
     on every row. (`named?exact=...&set=...` is fine — the `set` pins the
     printing — but the app itself never uses `named`.)
3. Open the mock origin in the browser and play. Confirm counts, endgame
   summary, and — on reload of a finished game — a `GET /api/stats/<date>` read
   (not another `POST`). The mock ships **no pre-seeded match**: a board state
   you want to inspect (endgame marks, a date bound being broken, …) is reached
   by playing the guesses that produce it.

Pitfalls that make this silently lie:
- **Serve the app from the mock origin itself**, not the dev/preview origin.
  The service worker caches `index.html` and old JS; pointing a different origin
  at the same API is not enough.
- **Force a full document reload** (add a `?cache-bust` query) when switching
  builds. SPA hash navigation (`#/` → `#/daily`) is a same-document change:
  the browser keeps the already-loaded bundle and the SW may serve stale JS, so
  the page can run the *previous* build (e.g. the production API) while you think
  you're testing the mock. Confirm by reading the mock's request log, not the UI.
- The mock origin has no prior SW/cache, so a fresh origin is the cleanest.
  **Restart the mock** after editing the API the script reproduces (it reads
  cards/caches at startup) rather than after every UI change.

## Key facts

- **The app is the daily game.** Opening it drops the player straight into
  today's puzzle; there is no home screen or free/practice mode. `/` and
  `/daily` both render `DailyGame.svelte`, and `GameBoard`/`gameState` are
  daily-only.
- **There is a backend now.** The daily answer and anonymous stats come from
  the [`match-the-gatherer-backend`](https://github.com/barbuz/match-the-gatherer-backend)
  Cloudflare Worker
  (`src/lib/api/config.js`, base URL override `VITE_API_BASE`). The daily game
  is **hard-coupled** to it (`src/lib/api/dailyApi.js`): `GameBoard.svelte`
  fetches `GET /api/daily/<today-utc>` and shows a retry state on failure —
  it must **never** fall back to a locally-picked card.
- **Result reporting** (`src/lib/api/statsApi.js`, wired in
  `gameState.js addGuess`): when a daily game concludes, `POST /api/stats`
  with `{date, outcome, guesses, hintsUsed, mistakes, clientVersion, deviceId}`
  and the response's day aggregates render via `YouVsWorld.svelte`. `mistakes`
  is `countMistakes(guesses, targetCard, baseHints)`, so `createGame()` takes
  the daily reveal's `baseHints` (a first guess that lacks the revealed word is
  a mistake). The backend stores it raw and buckets it into the map's cells; a report that
  omits `mistakes` is counted as `unknown`, never as clean. **Deploy the
  backend before the frontend**: the old backend rejects unknown fields, so a
  new client's `mistakes` field would 400 until it is live. A random
  `deviceId` is generated once per UTC day and stored in `mtg:device-id` as a
  day→UUID map (today and yesterday, so a late report still dedupes); the server
  dedupes on `(date, deviceId)` and prunes its dedupe rows to the same one-day
  window.
  The ID rotates daily, so it cannot link a device across days; a bare
  install-wide string under that key is ignored and overwritten. Reporting is
  best-effort — offline/`400`/`429` resolve to `null` and never block the
  summary. The backend accepts only today's and yesterday's dates; a tab left
  open for longer than that gets a `400` and shows the summary without world
  stats. A concluded game
  restored from storage refreshes its aggregates on load (`reportIfConcluded`):
  it re-`POST`s only when they never arrived, and otherwise reads them back via
  `GET /api/stats/<date>` (`fetchDailyStats`, backend spec §4.4) so a reload
  costs a shared-cached read, not another counted write — keeping the day at
  the spec's budget of 2 requests per player (a reload adds one CDN-absorbed
  read). The read omits `target` for a live day, which the summary doesn't need
  (it already knows the card).
- **Endgame "You vs. the world"** (`YouVsWorld.svelte`, shaped by the pure
  `game/positionGrid.js` and `game/worldStats.js`): one **position map** — hints
  used across, mistakes up the left margin, and the solve-length split drawn
  inside each cell (one column per guess count plus `out`). Your cell gets a
  dashed accent edge, your own solve sits as a dark dot on its column, and
  tapping a cell moves the readout to it. A column is a stack of **dots that
  keep their size**: as it fills, `markMode()` shrinks the pitch, the dots
  overlap more and more, and the column fuses into a solid run. The bar is not
  a second encoding — it is that fused run, with rounded ends matching the dot
  radius, so the silhouette is unchanged across the switch and the column just
  stops resolving into separate dots. `MARK_ADVANCE` (2 px) is the fusion
  point — 21 players in the busiest column with the current 44 px mark area and
  6 px dots, a count the tests derive rather than hardcode so retuning the
  geometry can't leave a stale threshold behind; switching earlier would drop
  dots that are still countable. Count and height are identical either way, and the
  threshold is global (`grid.maxColumn`) so no two cells disagree about what a
  dot means. A cell is **only its marks** — no per-cell number, which would
  cost a row of vertical space in every cell to print two characters in a
  corner; the exact count is one hover/tap away in the readout under the map,
  and the cell heights already compare across the grid.
  `positionGrid.js` folds the backend's **raw** `byPosition` pairs
  (`"<hints>-<mistakes>"` → guess-count split) into the 3×3 grid and buckets
  both axes at `0 / 1 / 2+`. Those bucket edges are a presentation choice and
  live only there: the backend stores raw pairs, so retuning them needs no
  migration. `worldPhase()` gates the copy, not the map: no aggregates render
  nothing; the map renders from the first player, captioned "First to finish
  today" (one dot and eight empty cells is the honest picture, and the readout
  already states their result — a separate chip row only repeated it); fewer
  than `WORLD_FULL_AT` (20) players caption it "Early day". The header count is the map's own total, so the label and
  the marks always agree; abandoned games have no solve length and stay off the
  map.
  - **Your own result is always in the numbers.** The backend counts it: both
    `POST /api/stats` paths re-project the day's rows after the write (and after
    a dedupe hit), so the response the client stores already includes it. The
    one hole is the read-only refresh on reload — `GET /api/stats/<date>` is
    shared-cached for 60 s, so it can return a body from *before* this device's
    report. `worldStats.js freshestStats()` therefore keeps whichever snapshot
    has more results (`won + lost + abandoned`): counts only accumulate within
    a day, so the smaller one is the stale one. That is an either/or choice,
    never a merge, so it cannot count a player twice. A cell that is still
    empty for the player (a report that never counted, e.g. a `429`) gets a
    note rather than a highlight.
- **Challenge links** (`lib/game/challenge.js`, `ChallengeResult.svelte`): a concluded result travels in the URL hash as
  `#/?c=<token>`. The token is a compact bit-packed v1 payload —
  day, outcome, guess count, the used guesses' levels and counts, and
  `g`-bit hint/mistake masks — plus a 16-bit checksum, base64url-encoded. Only
  used guesses are stored. Counts use one of two encodings chosen per payload:
  a single fixed width when counts stay high, or per-count varints when the
  first count is much larger than the rest, so an early win or a steep drop is
  much shorter than a six-guess game (typically 10–30 token chars, 30 at the
  fixed maximum). The packing keeps links short and makes
  casual editing non-obvious; the checksum catches accidental corruption, not
  deliberate forgery. All per-guess fields are mandatory. The payload is
  card-blind: no guessed names, hint clauses, target or device id.
  It returns `none` / `ok` / `invalid`; a same-day challenge activates, a
  different day is a stale note and today's game plays normally.
  - The challenger's final result is not shown while playing; their progress
    appears only through the count-bar marker, per-guess match levels, the hint
    pill and the mistake badge. The count bar is the live race: `barTargetFor()` returns the displayed
    count **and its guess index**, and `challengeGhost()` places the
    challenger's marker at their count for that same index. It is present from
    the start at the shared initial count, then follows the player's stage; once
    the challenger has no later guesses it freezes at their final count. The
    marker uses the same caret geometry, inverted upward and tucked inside the
    track, while the player's downward caret stays on top when they overlap.
    `HintBar` drives it with the same 700 ms ease-out animation as the player's
    number, with a you/challenger legend.
  - A dedicated `--challenger` colour (soft violet on the night palette, darker on
    the day palette) is used by every challenger marker: the bar caret and
    legend, the hint pill, the feedback label and badge, the result header, and
    the map dot/cell/key. It sits outside the count gradient
    and is distinct from the blue crowd dots, the dark "you" dot and the red
    out-of-guesses mark.
  - `GuessFeedback` shows the challenger's `MatchMeter` beside the player's for
    the same guess index and a `challenger mistake` pill beside the player's own
    `mistake` pill. `GameBoard` shows a `challenger asked for a hint` pill beside
    the Hint button when the challenger's `hi` contains the upcoming guess
    index.
  - `ChallengeResult` compares **guesses, hints and mistakes as independent
    axes**. A solve beats running out of guesses outright, regardless of hints
    or mistakes. When both solved, each axis has its own edge (You / Challenger
    / Tie); a side wins only when it is at least as good on every scored axis
    and strictly better on one, and a split — better guesses but more mistakes,
    fewer hints but more mistakes — is `No clear winner`, never a victory. When
    both players ran out, **best match is scored as a fourth axis**, breaking
    the tied guesses axis. Best match still cannot override hints or mistakes,
    so a better best match with more mistakes remains a split. Counts are the
    race visual, not a tiebreaker. The table also has a guess-by-guess view of
    both players' levels, counts and hint/mistake badges.
    `ShareSummary` offers a persisted link choice — No link / Normal link /
    Challenge link — and the normal Copy result button copies the selected form.
    Challenge mode puts `Match the Gatherer <date>` on the first line as plain
    text and a `Can you beat me?` (or `Can you do better?` after a loss) link on
    the second, pointing at the generated challenge URL, with the emoji rows
    below.
  - `YouVsWorld` also marks the challenger on the position map: their
    hint/mistake cell gets a dotted challenger edge and their solve column gets
    a filled challenger dot with a page-coloured halo. When the player and the
    challenger share a column, the challenger sits at the bottom and the player's
    dark dot stays on the top, so the two stay distinct. The map key and readout
    name the challenger, and the readout reports their result when their cell is
    selected. The out-of-guesses key uses a hollow ring, so it is distinct from
    the filled crowd, you and challenger dots.
  - No backend or `/api/stats` change: opening a challenge adds no request, and
    challenge fields are never sent to the stats sink. Tests live in
    `tests/challenge.test.js`.
- The backend owns selection (FNV-1a over the UTC date key, `A-`-filtered name
  list, attempt-seeded rerolls, vintage-legal + non-reprint). `dailySeed.js`
  keeps `utcDateKey` plus the pure hash/index reference covered by tests; the
  client never picks the card.
- A response's **final URL** decides the day key (a non-today date 302s to
  today), so a clock-skewed client self-heals instead of mis-persisting.
- Loading is **bounded**: `dailyApi.js` and `cardNames.js` abort their request
  after 12 s, and `GameBoard.svelte`'s `setup()` has a 20 s watchdog that drops
  into the existing retry state. A request or storage call that never settles
  therefore cannot pin the board on "Loading game…" forever — the player always
  gets either the game or a Retry button (a late success still recovers).
- The `/api/daily/<date>` body is **gzipped and served with no
  `Content-Encoding`** (deliberate anti-casual-cheat obfuscation, backend spec
  §3.4), so the browser does *not* inflate it and `res.json()` fails on the raw
  bytes. `dailyApi.js` reads the bytes and inflates them itself via
  `DecompressionStream('gzip')`; the stats response is negotiated normally and
  still parses with `res.json()`. Re-test against the live Worker, not a mock —
  a mock that sets `Content-Encoding` hides this.
- Scryfall exact-name search (`cards/search?q=!"name" prefer:oldest`) also matches
  **individual face names**, so `lib/api/scryfall.js` prefers a whole-card name
  match, then face-name match, then first result.

- Oracle text + keywords: a single shared tokenizer (`comparison.js
  parseOracleText`) feeds both rows and the hint URL, so what the player sees
  marked is exactly what the search filters on. It strips reminder text, splits
  each face's `oracle_text` into a **Keywords** stream and an **Oracle text**
  stream, and splits the rules text into tokens at newlines, `.` and `"`
  (`ruleLineTokens`). `{...}` mana symbols are **opaque** (a `.`/`"` inside
  one never splits; Scryfall indexes braces literally, verified: `o:"Add {G}"`
  matches Llanowar Elves while `o:"Add G"` matches nothing) and `[...]` spans are
  kept whole. A `:` is **not** a boundary: an activation cost stays with its
  effect (`{3}, {T}: Draw a card.`), so the whole ability is the compared unit —
  splitting the cost off made `{T}:` substring-match inside a different cost
  (`{3}, {T}:`). A `.` **stays on the token it ends** (`Add {G}.`); a
  `"` splits but is **not part of any token**. Each segment records a `quotes`
  marker (`'open'`/`'close'`/`'both'`/`''`) from the quote's position (line start
  or after whitespace marks the following run, otherwise the preceding run), so
  the UI draws the quotes **outside** the token frame — the border hugs the text,
  not the quotes. Quotes are never in the compared token (a quote inside a quoted
  `o:"..."` clause would make Scryfall silently drop it). Only the ends are trimmed.
  Tokens with no letter/digit or below a 2-char floor are dropped, so every
  compared token is a verbatim substring of the stripped text.
  - **Rendering = data.** Each display stream (`segments`, `keywordSegments`,
    `rulesSegments`) holds one segment per compared unit — a chip for a keyword,
    one chip per rules **clause** — with `{ break: true }` between printed lines.
    A line whose keyword was removed therefore renders no blank row, and a
    printed line break stays visible. A multi-faced guess joins its two faces'
    rules clauses with a `{ sep: true, text: '//' }` segment, the same face
    separator the type-line and mana rows use. In the wrapping oracle row that
    separator is styled `display: block`, so it sits on its own line between the
    two faces rather than landing mid-line. An oracle segment carries `text` (the
    compared/hinted value, verbatim `{...}` braces in place) and `quotes` (the
    enclosing-quote marker, drawn as siblings just outside the frame). There is
    **no per-part muting**: a keyword that appears mid-rules-text (e.g.
    `Proliferate`) or a brace run (`{T}`) is an ordinary literal inside its
    clause chip and gets no distinct highlight — only
    the whole chip is marked by status. Both rows draw a **frame**
    around each chip (the Oracle row wraps within the value column; it is no
    longer a dotted list). Oracle chips are `display: inline` with `box-decoration-break: slice`,
    so a token that wraps is framed **per line** — top/bottom on every line, the
    left edge only on the first fragment and the right only on the last — and the
    next token can continue on the same line. (The row is a block, not flex, so
    the chips sit in an inline formatting context and can fragment; a flex item
    is atomic and would not.)
  - **Reminder text** (`(...)`, depth-aware so nested spans like `Super haste`
    are removed cleanly) is **ignored for matching** and never hinted. This is
    what lets the hints use `o:` instead of `fo:`: Scryfall's `o:` indexes the
    oracle text with reminder spans removed, so the client and Scryfall index the
    same string. Square brackets are **not** reminder text (cleave text is
    indexed by `o:`), and an unmatched `)` stays literal.
  - **Keywords** come straight from `card.keywords`: the Keywords row renders
    that array unchanged (names joined by `, `) and compares each name against
    the target's `card.keywords`, exactly as `kw:` matches. Every entry is
    listed, including ones that never lead a printed line (`Treasure`, `Food`,
    `Double`, `Monstrosity`, `Transform`), and each emits a `kw:` hint.
  - The oracle text is parsed with `card.keywords` as recognition vocabulary
    (longest name first) to strip only **bare** leading keyword occurrences
    (`Flying, first strike`; an ability word like `Landfall — …` contributes only
    its word, the following rules text stays). A keyword printed with a
    parameter (`Enchant creature`, `Protection from red`, `Kicker {2}`,
    `Ward {2}`, `Equip legendary creature {3}`) stays in the oracle text,
    because the parameter is not covered by `card.keywords`; it is therefore
    compared and hinted as an `o:` token too. A comma ends a text parameter
    unless the keyword's value may contain one (`Partner with Krav, the
    Unredeemed`). `parseOracleText`'s `keywords` output lists only the bare
    spans removed from the rules text.
  - Hints: the oracle row uses `o:"<token>"` (positive keeps the answer,
    `-o:"<token>"` excludes only literal occurrences); the keywords row uses
    `kw:<canonical-name>` (lowercased, from `card.keywords`). Because a guessed
    token can sit inside a longer target run, the oracle row matches by
    case-insensitive **substring** (mirroring `o:`) rather than whole-token
    equality, so a contained token reads correct instead of emitting a `-o:` that
    would exclude the answer. The compared unit is the whole ability (cost +
    effect), so `{T}:` never becomes a token that could match inside `{3}, {T}:`.
    `compareCards`' `correct`/`wrong` carry the
    **original-case** token (matching stays case-insensitive), since `o:` is
    literal; the keywords row additionally carries `correctNames`/`wrongNames`
    for the hint values (each `kw:` hint also keeps `display`, the printed
    casing, for the feedback chip; the clause uses `value`). `oracle` and
    `keywords` join `type`/`colors` as
    contains-match exceptions: negated hints survive a fully-matched row. The
    rows render only when the guess has the property (text / any
    `card.keywords` entry), so a text-less or keyword-less target is never leaked. Substring semantics are deliberate:
    over-broad positives are harmless and
  negatives exclude only literal occurrences.
- `catalog/card-names` needs `A-` prefix filtering (Alchemy-only cards. The
  names download is a singleton in-flight promise (`stores/backgroundFetch.js`), cached
  in idb-keyval (`storage/dataCache.js`), falling back to the cache when offline.

- Mana costs render as SVG images via Scryfall `/symbology` (`lib/api/symbology.js`):
  fetched once at module import (fire-and-forget), cached in localStorage
  (`mtg:card-symbols`) and mirrored in a `$symbols` store. Consumers render images
  only when the map is loaded and fall back to the ascii `{..}` placeholder otherwise
  (`manaParts()`). Oracle-text chips and the pre-revealed clue use `ManaText.svelte`
  + `manaTextParts()` instead: mixed text is split into plain runs and symbol
  images, so `{T}: Add {G}.` keeps its words and renders both symbols, while
  `{3}{G}` renders two adjacent images and stays one compared clue token. Unknown
  symbols stay literal; no map means the original text is shown.

- Daily pick: FNV-1a(UTC 'YYYY-MM-DD') % names.length → deterministic, but the
  **server** is the source of truth for the served card (see above).

- Game logic is DOM-freein `src/lib/game/` (incl. `gameState.js`,which imports
  svelte/store but runs fine under node)for unit-testability.Anti-leak rules:

  properties absent on the GUESSED card render no row;(so a creature-only target is
  never leaked);layout row appears only for non-normal guesses;rarity is a core
  Scryfall field present on every card, so the rarity row always renders for every guess;
  the oracle-text row appears only when the guessed card has text. The share score is
  a **weighted per-property similarity**, not a matched/applicable count:
  `scoring.js scoreGuess(guess, target)` compares each property on its own scale
  (the whole type line, colors and keywords by Sørensen–Dice set overlap; mana
  value, power/toughness/loyalty/defense and release date by numeric distance; mana costs by
  Sørensen–Dice over the symbol multiset; oracle text by Sørensen–Dice over the
  displayed rules clauses — the same clause tokens the Oracle row renders, with
  reminder text removed and keywords split into their own row) and takes a
  weighted mean. Type carries the most weight; stats and release date follow;
  colors, mana value, keywords and oracle text come next; mana cost, rarity and
  layout are light signals. The type score is one Sørensen–Dice over all
  supertype/type/subtype words, so sharing only `Creature` against
  `Creature — Beast` is 2/5 (0.4), not a 0.6 baseline.
  A property is counted when either card has it. A guess missing a property the
  target has contributes 0 while its weight stays in the denominator, so a
  keyword-less guess against a keyword target is not divided by a smaller total.
  Only a property absent from both cards is skipped, so neither card is
  penalised for a property neither has. The aggregate still never reveals which
  individual properties exist on the target.
  `GuessFeedback`/`GameBoard`/`ShareSummary` all pass `targetCard` so the score can be
  computed at render time (results rows no longer carry enough info).
  - The continuous ratio is presented as **6 discrete match levels** (`MATCH_LEVELS`),
    not a percentage: 1 < 0.30, 2 < 0.45, 3 < 0.60, 4 < 0.80, 5 ≥ 0.80, 6 only for
    the actual answer (same `oracle_id`, else same name). Level 6 is gated rather
    than inferred from the ratio so a property-identical functional reprint reads
    5/6, never 6/6. The levels are labelled as a heat meter — **Cold, Cool, Warm,
    Hot, Blazing, Matched** — and `GuessFeedback` renders each as a six-block
    `MatchMeter.svelte` plus the tier word (no `N/6` numbers); the tooltip carries
    the one-line explanation. The lost-game heading prints the best tier, e.g.
    `Best match: Hot`.
  - The endgame heading comes from `game/endgame.js` `endgameMessage()`, with a
    separate ladder per combination of hints and mistakes: clean
    (Lucky guess → Peerless → Sharp → Clean sweep → Clutch → Last-guess hero),
    mistakes only (This should be impossible → Almost perfect → Impressive →
    Well done → You know your cards → You need no hint), hints only (Bullseye →
    Quick → Neat → Precisely → Never didn't have it → Slow and steady), and both
    (Impossible → Found it fast → There it is → You got there → Down to the wire
    → Just in time). The 1-guess mistake rungs are unreachable, since the sole
    guess cannot also contradict an earlier clue. A loss gets `Unlucky.`
    (no mistakes), `Need a hint?` (no hints) or `Better luck next time.`
    (hints and mistakes); the `Best match: <tier>` line stays as a subline under
    that heading. All inputs — guesses, `countMistakes()` and `hintsUsed` — are
    already on screen, so it leaks nothing.
  - The thresholds/weights were calibrated against the full Scryfall oracle-card
    list: random pairs land around 0.20 (level 1), "same colors only" around 0.34
    (level 2), "same colors + card type" around 0.50 (level 3), close creatures
    around 0.61 (level 4), near-reprints around 0.77–0.99 (levels 4–5); only the
    answer reaches 6. Retune the thresholds in `levelForScore`/`WEIGHTS`, not the
    UI.
  - The share bar has one block per level (`SHARE_BLOCKS = MATCH_LEVELS`,
    deliberately independent of `MAX_GUESSES`). On screen it is a quiet row of
    six small blocks tinted by the count scale (see below), with the mistake and
    hint markers beside it; the clipboard text keeps the emoji form, where an
    unresolved count uses ⬛ for filled blocks so the level stays visible against
    the ⬜ empty tail.

- Comparison rows are normalized in `comparison.js` `line()`: `segments` is the single
  source of truth for display, and `correct`/`wrong` (the token lists `hints.js` and
  share text consume) plus `status` are derived from the segments' statuses, so a row
  builder only describes what it renders. Plain rows (layout, released, rarity, the
  `—` placeholders) are just a single segment per value, so the UI has one render path.

- The **First released** row carries a direction note (`comparison.js`
  `releaseNote()`): the generic `target is older` / `target is newer`, with the
  direction bold and no date of its own. The bound is spelled out only when the
  guess contradicts a clue already known — `GuessFeedback.svelte` finds the
  excluded `released` conflict and appends ``than <that clue's date>`` (the
  *earlier guess's* date, i.e. the bound the guess broke). The note is italic
  and muted by default; it takes the warning accent only when the guess broke a
  release-date clue, so a mere direction hint does not read as an error. Once an
  earlier guess pinned the
  exact date, the sentence is dropped altogether — the dashed date chip already
  says it. `noteBold` is what `hints.js` turns into `date<` / `date>`.

- The **Colors** row and `colorTokens()` mirror Scryfall's **per-face** `c:`
  semantics: `c:X` matches when ANY face has X, and `c:colorless` matches when
  ANY face has no colors. A face that omits `colors` (the "combined" layouts:
  split, adventure, flip; some transforming back faces) inherits the card-level
  set, so `Twinmaw Stormbrood` is `W`, not `colorless`. When no face carries its
  own `colors`, the row shows that single card-level set once, with **no `//`**;
  a card-level-empty set still renders the explicit `colorless` token. When all
  faces are colorless the row shows one `colorless`, never
  `colorless // colorless`; otherwise each face renders its own set joined by
  `//` (`Delver of Secrets` → `U // U`), and an explicitly empty face renders
  `colorless` in place (`Elbrus` → `colorless // B`). A card with one colorless
  face and one colored face is therefore **both** `colorless` and that color,
  exactly as `c:colorless` and `c:b` both match it. `colorTokens()` feeds the
  row, the hints and the match score, so all three agree.
  The row reports **how many** of the guessed colours are on the target, not
  which ones: `N = |colorTokens(guess) ∩ colorTokens(target)|`. A partial
  overlap (`0 < N < |G|`) is a **count** row — the guessed chips carry no
  per-colour verdict and the row says `N of |G| shared · which unknown` —
  because `c:` is a contains-match, a single "yes" would confirm that colour
  and let a five-colour first guess pin the target's exact set (the
  Chromanticore cliff: five positive chips already say the answer is all of
  WUBRG). The intersection is exactly the set a `c:`-contains row reveals.
  `N = 0` stays as per-colour misses (none shared) and `N = |G|` as per-colour
  matches (all shared); both are already implied by the count. A mixed-face
  card (`colorless // B`) contributes both tokens, exactly as `c:colorless` and
  `c:b` both match it. The hints emit `c:colorless` / `-c:colorless` like any
  other colour (never `c=`).

- Hints (`src/lib/game/hints.js`): `gatherHints()` distills every guess's feedback into a
  deduplicated minimal hint list; `buildScryfallSearchUrl()` turns it into a
  `https://scryfall.com/search/?q=...` link with clauses `t:`, `c:`, `layout:`,
  `mana=`, `mv=`, `pow=`, `tou=`, `loy=`, `r:`, `kw:`, `o:`, `date>`/`date<`, negations via
  `-`/`!=`, and always ending `not:reprint`. Defense stats have no Scryfall operator, so
  those hints are dropped. Scryfall's `pow`/`tou`/`loy` operators are
  numeric-only but **coerce** a variable stat rather than rejecting it: the
  leading signed constant wins and a bare `*`/`X`/`?` counts as 0 (`tou=1`
  matches Tarmogoyf's `1+*`, `pow=2` matches Angry Mob's `2+*`, `pow=0` matches
  the ~220 cards with a bare `*`; verified against the live API). `comparison.js`
  `statValue()` applies that same coercion so the feedback agrees with the hint
  URL — without it a `1+*` guess against a `1` target would read "wrong" and
  emit `tou!=1`, filtering out the answer. Only values with no numeric reading
  (`∞`) are unexpressible and dropped.
  **exception**: Scryfall's `t:`, `c:`, `kw:` and `o:` are all
  contains-matches with no exact operator, so negated hints for `type`, `colors`,
  `keywords` and `oracle` survive even after a fully-matched row. Colors never use the
  exact-set `c=` operator: the colours row is a **count** of what the guess
  shares with the target, encoded as a `colorCount` hint (`{ set, count,
  value: 'N:RW' }`). A partial count is an OR over the exact colour sets of
  that size (a card's union over WUBRG is exactly one set), e.g. count 2 of
  WUBRG is the ten two-colour groups; a 0/all count expands to per-colour
  `-c:`/`c:` hints. The exact-set OR is chosen over the compact
  at-least/at-most form when the latter would need more than 20 nested
  conditions (a five-colour count 2 is 21 → the OR, 278 chars; small sets keep
  the compact form, e.g. `WU` count 1 → `(c:w or c:u) (-c:w or -c:u)`).
  `colorSets` folds the colour clues into the surviving exact sets (the
  intersection of every count and per-colour verdict) in one clause: a second
  count cannot stand beside the first inside the 20-condition budget, and the
  per-colour verdicts a later guess adds trim the count's branches instead of
  sitting beside them — a five-colour count 2 followed by `-c:r -c:w` keeps the
  three sets with neither red nor white. A lone count keeps its compact form
  unless the trimmed set-list is genuinely shorter (small guesses).
  A `//` face separator
  is never emitted as a filter value, and the colour group survives the length
  clamp until every other clause is gone (see below), so a late-game prune
  cannot silently drop the colour clue. Same-direction date bounds fold down to
  the tightest, and an exact date subsumes all date hints. The HintButton opens that URL, and
  each used hint press marks its share row with 🔮 (`buildShareText` `hintsUsed`).
  The button is **enabled before the first guess**: the daily clue alone
  yields a valid query (`t:creature f:v not:reprint`), so there is something to
  open from the start. It is disabled only once the game is over, when there
  is nothing left to search.
  `markHintUsed()` records the **guess about to be played** (`guesses.length`),
  not the last one played, so a hint taken before the first guess is attributed
  to guess 0 instead of being dropped (the summary used to lose that icon
  entirely). The marker therefore always lands on a row that exists: a hint
  cannot be taken after the final guess, because the game has concluded and
  `markHintUsed()` returns early on a non-playing status. `hintsUsed` remains a
  set of indices, deduped per upcoming guess.
  - **The marker is mirrored to localStorage synchronously** (`storage/hintMirror.js`,
    `mtg:hints:v1`, one `{day, indices}` slot rewritten per day). Pressing Hint
    is the only action whose very next statement can destroy the document:
    `window.open(url, '_blank')` is turned into a same-tab navigation in some
    browsers/PWAs (so Back reloads the app), and the game's IndexedDB `persist`
    is fire-and-forget, so a transaction that loses that race is aborted
    silently — the reload then restored a game with no hint, and both the share
    text and the stats report said 0 hints while every guess survived. The
    synchronous write makes the marker durable before any navigation, and
    `load()` unions it with the persisted set (hints are only ever added within
    a day, and the slot is day-scoped, so the union can't resurrect a stale one;
    a saved game for a *different* target drops it, since its indices would
    point at rows that no longer exist). `onHintPress` also marks **before**
    opening, so the state change cannot be skipped if the environment replaces
    the page mid-handler, and only when there is a URL to open — a press that
    opens nothing must not count as a hint the player never saw.
  `buildScryfallQuery()` returns the raw (unencoded) clause string, and
  `buildScryfallSearchUrl()` is just it URL-encoded, so the hint's count and the
  link it opens always search the same set.
  - **Scryfall truncates `q` at ~1024 characters**, cutting it mid-clause so a
    long query 400s ("unclosed parentheses") or 404s as if nothing matched — not
    a syntax error, so it is easy to mistake for a genuine empty result. A
    late-game daily (6 guesses) can gather ~50 clauses totalling >1100 chars.
    A single shared `clampClauses()` in `hints.js` keeps every query we build
    (the link **and** the count) within `MAX_QUERY_LENGTH` (1000, a safe margin
    under the observed ~1024 cut): all clauses are kept when they fit, and only
    an over-budget query is pruned — **negated `o:`** clauses first (bulky and
    the least specific hint), longest first and only as many as needed, then
    the **longest** remaining clauses, never `f:v`/`not:reprint`, until it fits.
    The colour group is pruned last (after every other clause), so a long
    `colorCount` OR survives a late-game prune instead of losing the colour
    clue. Because both the URL and the count go through the same clamp they
    still search the identical set.
    `buildScryfallSearchUrl()` returns `{ url, truncated, dropped, warning }`
    and `GameBoard.svelte` renders `warning` ("Some longer clues were omitted…")
    directly under the Hint button (above the colored bar) when clauses were
    dropped.

- **Hint count** (`lib/api/scryfall.js countSearchResults()`): how many cards
  still match, counted after each guess from the **cumulative** hint set
  `gatherHints(guesses.slice(0, i+1))` — the same clause set the link opens, so
  the number always describes that link (a per-guess set would ignore earlier
  clues and could even grow). The count is rendered as a **color** and a bar
  position, not as digits on the button (see `game/countColors.js` below).
  Scryfall emits `total_cards` as the first field of a search list, so the client
  reads only the opening streamed bytes and then cancels the body — a few KB
  instead of the ~100 KB gzipped (~900 KB raw) full page, and never paginates. A
  404 (Scryfall's empty-result shape) maps to 0. Requests send a User-Agent
  (Node's fetch 400s without one).
  The count is **async and non-blocking**: `GameBoard.svelte` kicks it off on each
  new guess. An earlier guess's request is **left to finish, not aborted** — its
  result is still saved per guess index so it can appear in the endgame summary,
  while the bar only ever reads the *latest* guess's count, so a slow older
  response can't interfere with the number shown. A new guess shows the previous
  guess's count (never `???`) until its own resolves; before the first guess the
  bar starts at the local **name-list size** (`ensureData()` length), since no
  smaller set has been implied yet. A failed request keeps the previous value —
  never a wrong number. Resolved counts live in `gameState.js` `hintCounts` keyed
  by guess index and persist with the daily game; they surface in the share text
  (`buildShareText` colors each emoji row by its count). The `Hint` button itself
  is label-only.
- **Count color scheme** (`game/countColors.js`): one set of count bands (blue =
  exactly 1, green ≤ 10, yellow ≤ 100, orange ≤ 1000, red > 1000; gray =
  unknown) with two presentations. The clipboard/share **emoji** rows and the
  on-screen **hint bar** use the five bright `TIER_COLORS` (🟦/🟩/🟨/🟧/🟥); the
  bar overlays a 50% page-colour wash, so its high-count end is quiet while the
  low-count end stays bright. The on-screen **share rows** use the same bright
  bands washed 20% toward the page colour (`bandColor()` into a `color-mix`), so
  they read as near-full colour while still sitting inside the page palette.
  `countBand()` maps a count to its band; `bandColor()` maps a band index to its
  bright hex, and `countColor()` is the count → bright hex helper. The **hint
  bar is drawn high → low**: `MAX_COUNT` (50 000) at the left and 1 at the
  right, so the pointer starts at the wide end and travels right as the field
  narrows; the share rows keep the low → high band order. `barPosition()` mirrors
  `logPosition()` for that display. Because a log scale spends a decade per order
  of magnitude, the red tail owns the left side and the blue tip is a narrow
  sliver at the right. `bandEdges()` places each color flat across the middle of
  its band and blends to its neighbor at the edges. The hint bar draws the stops
  with `linear-gradient(270deg, …)` and overlays a 50% page-colour wash
  (`--count-wash`) that is transparent at the low-count (right) end and reaches
  full 50% strength at the high-count (left) end, so the wide field is muted but
  its red band is still readable.
  Each on-screen share row's `title` also spells out the raw count ("… · 37
  cards left"), so the tint is not the only carrier of that number.
- **HintBar animation** (`HintBar.svelte`): a **"Possible cards:"** label sits to
  the left of the bar. The **"N guesses left"** count sits under the bar
  (`guessesLeft`/`maxGuesses` props; hidden once the outcome is revealed) and its
  number's font weight ramps from 400 at a full budget to 800 on the last guess
  via the pure `remaining.js` `remainingWeight()`, so the shrinking budget is
  visible at a glance. A pointer slides to the latest count and the number
  **visibly counts up or down** to the new value (a ~0.7 s `requestAnimationFrame`
  ease-out; the pointer position is derived from the animated value so digits and
  caret stay in lockstep). The bar runs high → low, so the pointer starts near
  the left at the name-list size and travels right as the count falls; near
  either end the value anchors its inner edge to the caret (rather than centring
  on it) so a five-digit count cannot hang off the bar. The jump can span tens of
  thousands, but only the ~42 painted frames are computed, so the cost is
  independent of the gap. While a
  count query is in flight (`pending` from `GameBoard.svelte`'s `countPending`) a
  small **spinner** shows beside the number, from the moment a guess is submitted
  until its count resolves and the pointer starts moving — no minimum duration.
  `countPending` is raised **at submit**, before the Scryfall name lookup that
  precedes `addGuess` (the guess is not recorded until that round-trip returns),
  so the spinner is not delayed by it; it is kept imperative rather than derived
  so the submit→count hand-off cannot be reordered by Svelte's scheduling.
  The number itself keeps the previous value until the new one arrives (never
  `???`). The bar's value comes from the pure `barTarget.js` `barTargetFor()`:
  while the current
  guess's count is resolving (or after it failed) it holds the most recent
  *resolved* count, so the bar only ever moves down into the true value — it never
  falls back to an older guess or the name-list size, which would make the pointer
  jump back toward the wide (left) end when a backgrounded query failed and a
  later guess was made.
  Before the first guess the bar starts at the local **name-list size** near the
  left (`ensureData()` length). On conclusion the board holds the outcome back while the
  bar counts down to the fully-constrained count — 1 on a win (known without a
  request), or the real `countSearchResults()` value on a loss — then reveals it
  ~1.2 s later.
  The final count is scored once from `gatherHints(guesses)` (all guesses) and
  overrides the last summary row's stored count via `ShareSummary`'s
  `revealCount`, so summary and bar agree.

- **Mistakes** (`lib/game/consistency.js`): a guess "goes against an earlier clue"
  when it contradicts a fact the previous guesses already established about the
  target. Every clue is the `gatherHints()` output, so the check reuses the exact
  semantics of the Hint search: a hint is **excluded** when it says the target
  does *not* have a value (a negated type/color/keyword/oracle token, an exact
  mana cost / mana value / stat it isn't, or a release-date bound the guess falls
  on the wrong side of) and the guess carries it anyway; a hint is **missing**
  when it says the target *does* have a value (a matched type, color, keyword,
  mana cost/value, stat, layout, rarity or exact release date) and the guess
  lacks it. `analyzeGuesses(guesses)` checks guess *i* against
  `gatherHints(guesses.slice(0, i))`, so guess 0 can never conflict and a guess is
  never judged against itself; `countMistakes()` counts *guesses* that
  contradicted ≥1 clue (a guess breaking several is still one mistake). All
  conflicts are derived from feedback already on screen, so flagging them never
  leaks the target. Oracle text contributes **excluded** conflicts only:
  a positive oracle hint is a whole rules clause, so treating the target's prose
  as a checklist would flag nearly every non-answer (`MISSING_KINDS`), whereas
  guessing a clause the target was shown not to contain is a real contradiction.
  A partial colour count is a set fact, not a per-colour verdict, so it
  contributes no conflict (only the 0/all counts expand to per-colour hints) —
  a guess cannot be flagged for a count it cannot contradict. Once the colour
  clues fold into a `colorSets` list, `findGuessConflicts()` expands it back
  into the per-colour verdicts every surviving set agrees on (a colour all of
  them carry is *missing* from a guess that lacks it, one none carries is
  *excluded*), so folding the hint does not cost the mistake check the facts it
  already had.
  `GuessFeedback.svelte` draws the conflict on the exact value, not just the
  row: `consistency.js conflictTokens()` matches each hint per property
  (type/color/keyword/oracle/layout/rarity by name, mana by normalized cost,
  stats by coerced value, release date by direction) and returns, per row, the
  guess's offending segments/`mv` (an **excluded** conflict) plus the clue's own
  values the guess **lacks** (`missing`). The four states form a fill × frame
  system that survives greyscale: a match is a filled capsule with no visible
  frame, a miss is an empty capsule with a dashed outline (not a
  strike-through), an excluded token is a filled capsule with a **solid**
  warning frame, and a missing value is a filled amber chip with a **dashed**
  frame at the end of its row (the chip is the bare value; the row already
  prints `MV`), so the row shows *why* it broke the clue. No state uses a
  leading dot; the frame itself is the shape cue. The fills and frames live in
  `src/lib/styles/feedbackTokens.css`, shared with `FeedbackLegend`; that
  legend sits under the guess list and names Match / Miss / Mistake / Clue /
  Count, with a hover `title` and a tap-to-read detail line. The Count state is
  a **dotted** capsule (the frame is the count's cue): the guessed chips stay
  neutral and the row prints `N of |G| shared · which unknown` at its right, so
  the count reads as an aggregate rather than a per-colour yes/no. A directional
  release-date clue is a bound, not a value, so it only ever produces an
  `excluded` conflict (a guess on the wrong side of it); only an exact known
  date yields a chip. The row (a dashed rail and an amber label) and the
  `mistake` pill use the same accent; the pill names the state, and every shown
  value came from a green token on an earlier card, so nothing leaks. `power` and `toughness` are separate
  comparison rows (each with its own `pow=`/`tou=` hint), so a missing stat
  cannot land on the wrong axis. The
  endgame block prints "Solved in N guesses with M
  mistakes", and `buildShareText` marks each share row ✅ or ⚠️ (a mistake,
  matching the mistake accent on the feedback card)
  before the 🔮 hint marker instead of summarizing mistakes in the header. The
  normal header carries only the day. The share block is markdown-only:
  `scoring.js shareSummary()` returns `{ title, url, rows }` as data, and
  `ShareSummary.svelte` renders it as markup — the header contains a real `<a>`
  when a link is selected (the title for a normal link, the CTA for a challenge
  link), one `<p>` per bar row, no box/frame — while `formatShareText()`
  / `buildShareText()` flatten the same summary to `[title](url)` + rows for the
  clipboard, so the copied text and the screen can never disagree. A challenge
  share passes `linkText`: the title stays plain on the first line and the link
  (`Can you beat me?` / `Can you do better?`) sits on its own second line.
  The rows are
  `text-align: left` inside a fit-content block that the flex parent centers, so
  the bars share one left edge (a row ending in the 🔮 hint marker would
  otherwise be centred on its own longer width and read as skewed); the block is
  still centred on the page as a whole. A **Link** selector beside the copy
  button chooses **No link**, **Normal link** (the app URL) or **Challenge
  link** (the date title, then a CTA link to the challenge URL). It
  controls both places: the copied markdown and the on-screen header come from
  the same selected summary. The choice is persisted in `mtg:share-mode`
  (`storage/sharePreference.js`) and reused next game; a fresh install defaults
  to Normal, or to Challenge when the player arrived from a challenge.

  The per-guess result is recomputed from the persisted guesses, so
  it needs no storage schema change and works on a reloaded daily game.
  - **`baseHints`**: both `analyzeGuesses`/`countMistakes` and `gatherHints` take
    an optional third/second argument of facts known *before guess 0*. It exists
    for the daily pre-revealed clue (`game/reveal.js`), which is a real clue, so
    a first guess that lacks the revealed word is a mistake even though guess 0
    is otherwise never judged. `buildShareText` forwards it too, or a first guess
    would show a `mistake` pill on the board and ✅ in the share text.

- **Pre-revealed daily clue** (`lib/game/reveal.js`, backend spec §3.7): every
  daily answer carries `reveal: { property, value }` — one fact about the
  target, chosen offline by simulating a random player and stored by the
  backend, so it is the same for everyone. The generator emits three
  flavour-first families: a type-line word (`supertype`/`type`/`subtype`), a
  keyword, and a single oracle-text word, a standalone number of any length, a
  printed p/t word (`2/2`, `+1/+1`, `-1/-1`), or a run of adjacent `{...}`
  symbols (`{T}`, `{2}{U}{W}` — a run is one token, never split into its
  symbols). Digits inside a p/t word or a brace run belong to that token and
  never become number clues. The mechanical
  families (mana value, rarity, release year, layout, set code)
  and multi-word oracle phrases are deliberately excluded, and a curated set of
  broad oracle words is banned (colors, `card`/`cards`, `creature`/`creatures`,
  `create`, `cost`/`costs`, `mana`, `play`, `cast`, `hand`, `library`, `owner`,
  `turn`, `spell`, etc.; the full policy lives in the backend's clue
  generator). **Color and color
  identity are never clue candidates** (the Colors row keeps its per-face
  `colors` semantics). `revealHints()` maps each family to the same hint kind
  its feedback row emits (`t:`, `kw:`, `o:`; the older `mana:`, `mv=`, `r:`,
  `date=`, `layout:`, `set:` families are still accepted for cached answers),
  seeded into `gatherHints`, so the Hint link and the Possible-cards bar include
  it from the first guess, and `GameBoard` counts that clue's constrained set
  once on load as the bar's starting value. `RevealClue.svelte` renders it above
  the guess input as plain centered text — no tag, box or frame — as a
  property-specific sentence ("Today we are guessing a Kithkin" / "a card with
  Flying" / "a card whose text includes graveyard"), with the value in bold
  accent so the clue reads as the actionable part. The sentence
  is composed from `revealParts()` (lead / article / value / suffix) rather
  than one string, so the component styles only the value; `revealText()` stays
  the plain-text form for tests and non-markup consumers, and a test pins the
  two to recompose identically. For type-line words the article comes from
  `articleFor()` — a phonetic test, not a vowel test: ~24% of type-line token
  occurrences need "an", and the `u` split is real (`a Unicorn` but `an Urza`).
  Every H-initial token is pronounced, so `h` always takes "a"; a silent-h word
  would need adding. A multi-word subtype arrives split (`Time Lord` → `Time`)
  and the sentence can read "a Time" — accepted; don't "fix" it by
  reintroducing a label-plus-word layout. Known residue, 57 of 35,385 cards
  (0.16%): a plural token (`Creature — Elves`), a function word (`Lady of
  Proper Etiquette`), and the Un-set `Stickers` type. Filtering those belongs in
  the candidate generator, not in the copy. `dailyApi.js` parses it defensively
  (missing/malformed → `null`, never a load failure) and caches it under
  `mtg:daily-card:v2` — versioned so a pre-feature cached answer without a clue
  is not reused for the rest of the day.

- **Clue selection lives in the backend.** The daily clue is generated offline
  by the backend's `scripts/generate-clues.ts` (`Generate daily clues` workflow,
  12:00 UTC) and stored in `daily_clues`. The client never picks the clue: it
  receives `reveal` from `GET /api/daily/<date>`, renders it, and seeds it into
  `gatherHints`. Candidate policy, banlist and the random-player simulation are
  documented in the backend spec §3.7.

- **Guesses per game: 6**, and all three copies of that number agree: the
  client (`MAX_GUESSES` in `lib/game/gameState.js`), the backend
  (`MAX_GUESSES` in its `src/stats.ts` — the validation bound *and* the set of
  per-guess buckets, so a looser value there accepts reports the game cannot
  produce and ships bucket columns the map never renders), and the clue
  generator (`scripts/clue/selection.ts`). The endgame share
  bar's width is **not** tied to it: a row
  has one square per match level (`scoring.js SHARE_BLOCKS = MATCH_LEVELS = 6`),
  so the bar encodes closeness rather than the guess budget. Tests derive from
  `MAX_GUESSES`/`SHARE_BLOCKS` rather than hardcoding the number.

- Games persist per UTC day (`mtg:game:${dayKey}`, via `lib/game/gameState.js`).
  Stats live in `storage/statsStore.js`
  (`mtg:stats`), idempotent per day, with full history retained (no cap: `played`/`won`
  are lifetime totals and a trimmed roster would silently reset the all-time best
  streak). `days` is the recorded-day list and `results` is a parallel
  `{dayKey: won}` map so the streak can replay the calendar. `game/streak.js`
  `calculateStreak()` is pure and derives the current/best win streak from
  `results`: a loss resets it, a skipped day breaks it, and the current run stays
  alive while today is still unplayed. The endgame summary renders it via
  `StreakMeter.svelte`.

- Scryfall rejects browser-less fetches without a User-Agent (Node returns 400);
  browsers are fine.

- Version string in `src/lib/version.js` is shown in footer AND embedded in the
  service worker — bump on every change. (`package.json` `version` is independent.)

- vite-plugin-pwa `injectManifest` + `workbox-precaching`; SW code lives in
  `src/service-worker.js` and must reference `self.__WB_MANIFEST`. Navigations are
  served network-first (`mtg:navigation`); the SW answers a `GET_VERSION` message with
  `APP_VERSION` and calls `skipWaiting()` / `clients.claim()`.
  - **Route order matters.** Workbox matches routes in registration order, so
    the navigate `NetworkFirst` route must be registered **before**
    `precacheAndRoute()`. The precache route also answers a navigation to `/`
    with the precached `index.html`; if it went first it would win and pin the
    app to the cached HTML shell (and thus the old hashed bundle) indefinitely —
    a deploy would appear not to take. Offline still works via
    `PrecacheFallbackPlugin({ fallbackURL: 'index.html' })` on that route.
    The browser picks up a new worker on its own schedule and `autoUpdate`
    reloads once it activates; no extra polling is done in `main.js`.



- Emoji fonts may be missing in headless browsers (glyphs show as boxes) — not a bug.

## Visual design

`src/app.css` is the palette layer. `src/brand/tokens.css` is vendored from
`barbuz.github.io` and supplies the shared base palette (backgrounds, text,
lines, accent, status hues, shadows) plus the display/mono fonts. The app keeps
those base values and softens only the surfaces that would otherwise shout: a
lower-opacity accent tint for large fills, muted semantic mixes for the
feedback tokens, a violet challenger, and a bright five-band count bar under a
50% page wash. The look is **warm paper** in light mode and **near-black blue**
in dark mode, with the brand blue accent.

Colour is semantic, not decorative:

- `--accent` (brand blue) marks structure and interaction: the brand, the pre-revealed
  clue word, match-meter blocks, focus rings, links, the player's map cell.
- `--ok-*` (brand green), `--warn-*` (brand amber) and `--bad-*` (brand red) are
  status only: matched values, contradictions, wrong values. Their fill and text
  mixes are deliberately quieter than the raw brand hues, so large areas stay
  calm.
- `--challenger` (violet) belongs to the challenge feature and nothing else.
- Counts use the five bright bands `TIER_COLORS` in `countColors.js`
  (`gradientStops` / `countColor` / `bandColor`). The hint bar overlays a 50%
  page-colour wash; the share rows wash the same bands 20% toward the page. The
  band order and hue families match the emoji export (blue, green, yellow,
  orange, red), so the bar, share rows and copied text agree.
- The position map is blue crowd dots, a dark "you" dot, a violet challenger dot,
  and a hollow red out-of-guesses ring — no per-column colours. The "you" and
  challenger dots carry a 1px page-coloured halo so they read against a column
  of blue crowd dots; the out-of-guesses mark is hollow so it does not depend on
  hue.

Surfaces are soft cards (`--radius-card`) on a hairline `--line` border; controls
share `--radius-control`; dialogs use `--radius-lg` and `--shadow`. The header is
a solid sticky bar (a `backdrop-filter` there would become the containing block
for the fixed dialog backdrop). Don't introduce a new hue for a new feature:
pick an existing semantic token, or add one only if it is genuinely a new
meaning.

Feedback tokens are shaped, not just coloured: a matched value is a filled
capsule with no visible frame, a miss is an empty capsule with a dashed outline
(no strike-through), a clue value the guess lacks is a filled amber capsule with
a dashed frame, and a value that broke an earlier clue is a filled amber capsule
with a solid frame. A partial colours count is a **dotted** capsule with no
per-colour fill: the row is an aggregate (`N of |G| shared · which unknown`)
and the count itself carries the accent. No pill or chip carries a leading dot;
the frame is the shape cue. The card header gives
the name its own line, with the `mistake` / `challenger mistake` pills on a
second line beneath it, and the offending row a dashed amber rail. A
`FeedbackLegend` under the guess list repeats the five swatches with labels
and tap details, so the key is on the board as well as in the help dialog.

Theme colours live in four places that must stay in sync: the `theme-color` meta
and pre-paint script in `index.html`, `src/lib/stores/theme.js`, and the PWA
manifest colours in `vite.config.js`.

## Feedback

The footer's **report a bug** link goes to the hub's feedback page with
`?app=match-the-gatherer` (`src/lib/feedback.js`). The click writes
`localStorage['barbuz_feedback_attachment']` under the hub's key, carrying the
version, the day key, the phase, the guess list, the hint count and the backend
URL. The page shows the text, lets the reader drop it, and only a bug report
carries it.

The board publishes that into the `feedbackSnapshot` store as it changes; the
footer reads it on the click. **The target stays out until the game ends** —
a mid-game report must not read as a peek at the answer, and the page shows the
text before it is sent. Keep that rule if you add fields.

The info overlay's **send feedback** link asks the same page for something other
than a fault: `&kind=note` (`FEEDBACK_NOTE_URL`), a plain anchor that writes no
log. A rule that reads wrong is not a bug report, and the page's note mode is
where it belongs.

Write on the click and never on load: a key written on every page load turns the
feedback page into a silent collector. The app and the hub share
`barbuz.github.io`, so the key survives the hop in production; a local dev server
is a different origin, where the link still works but the page finds no details.
The hub's `docs/NEW-APP.md` → "Handing over a log" has the contract.
