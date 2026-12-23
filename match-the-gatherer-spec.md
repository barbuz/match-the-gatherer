# Match the Gatherer — Specification

A Wordle-style daily guessing game for Magic: The Gathering cards, built as a Svelte Progressive Web App. Card data comes from Scryfall; the **daily puzzle and its anonymous stats come from the backend** (§5).

## 1. Overview

- Player guesses a target MTG card by entering card names.
- Each guess returns feedback showing which properties the guessed card shares with the target.
- A new target card is chosen daily and is the same for all players worldwide. The backend is the single source of truth for it, so no client can pick a different card (§5).
- Opening the app drops the player directly into the daily game; there is no separate mode picker.

## 2. Core Gameplay

- Player has up to **6 guesses** (Wordle's rhythm; `MAX_GUESSES` in `gameState.js`,
the single tunable constant) to identify the target card.
- Each guess is compared against the target across the properties below, and feedback is shown after every guess.
- Guessed cards are displayed as a running list/timeline (see §6).

## 3. Properties Compared

| Property | Notes |
|---|---|
| Mana cost & mana value | |
| Color | |
| Type | |
| Supertypes | |
| Subtypes | |
| Power | |
| Toughness | |
| Loyalty | |
| Defense | |
| Rarity | common, uncommon, rare, mythic, special, bonus |
| Dual-faced status | Including all properties above re-checked for the back face |
| Released date (`released_at`) | Oldest printing; used to place guess in the timeline |
| Keywords | Printed keyword abilities (rules text with reminder text removed) |
| Oracle text | Rules text with reminder text removed (keywords are shown in their own row) |
| Oracle tags ("otags") | All tags associated with the card |

### Comparison specifics
- **Mana cost**: three possible outcomes per guess — exact mana cost match, mana value match only (cost differs), or no match.
- **Color**: compares the card's actual color (not color identity).
- **Type**: supertype/type/subtype are compared as separate line items, consistent with how Scryfall models `type_line`.
- **Multi-faced cards**: a double-faced guess's per-face values are phrased in order with a `//` separator, for the mana cost, color, type line, P/T, Keywords and Oracle text rows alike. In the (wrapping) Oracle text row the separator sits on its own line between the faces.
- **Otags**: all otags are used for the comparison (no cap for now).

### Pre-revealed clue
- Every daily game starts with **one fact about the target already known**,
  chosen by the backend and identical for every player (§5), and rendered as a
  property-specific sentence: *“Today we are guessing a Kithkin”* / *“an
  Artifact”* / *“a card with Flying”* / *“a card whose text includes
  graveyard”*. Type-line words use a phonetic article (`articleFor()`: `a
  Unicorn` but `an Urza`); the other families carry no article.
- The clue families are a **type-line word** (`supertype`/`type`/`subtype`), a
  **keyword**, and a **single oracle-text word, standalone number of any length,
  printed p/t word (`2/2`, `+1/+1`, `-1/-1`), or run of adjacent `{...}`
  symbols** (`{T}`, `{2}{U}{W}` — a run is one token, never split into its
  symbols). Digits inside a p/t word or a brace run belong to that token and
  never become number clues. The mechanical families (mana value, rarity, release
  year, layout, set code) and multi-word oracle phrases are excluded to keep
  the clue flavourful; a curated set of broad oracle words is banned (colors,
  `card`/`cards`, `creature`/`creatures`, `create`, `cost`/`costs`, `mana`,
  `play`, `cast`, `hand`, `library`, `owner`, `turn`, `spell`, etc.; the full
  policy lives in the backend clue generator, backend spec §3.7). **Color
  and color identity are not candidates**: the
  Colors row keeps its per-face `colors` semantics, and a color clue would
  duplicate that row without adding a new kind of information.
- The clue is selected by the backend's offline generator and stored for the
  day (§5); the client never runs the simulation. Candidate policy and the
  random-player simulation live in backend spec §3.7.
- A type-line word is a **single printed word**, so a multi-word subtype
  arrives split (`Time Lord` → `Time` or `Lord`) and can read *“… a Time”*;
  Scryfall's `t:` matches either part, so the clue stays sound.
- The clue is shown above the guess input for the whole game, tagged *Daily
  clue*. It is a **real clue, not decoration**: it seeds the hint list, so the
  Hint link and the "Possible cards" bar include it (`t:kithkin`, `kw:flying`,
  `o:graveyard`, `mana:{1}`, …) from the very first guess, and a guess that
  lacks the clue counts as a mistake under the rule below — including the
  **first** guess, which is otherwise never judged.

### Feedback rules
- **Anti-leak rendering**: unlike the fixed property list (mana, color, type, etc.), the guessed card drives which rows appear: a property absent on the guessed card renders no row (e.g. a non-creature guess shows no P/T row; a keyword-less guess shows no Keywords row), so an absent property never leaks thatthe target has it.
- **Fully correct property** (e.g., exact type match, exact power/toughness match): show the correct value, highlighted.
- **Partially correct property** (e.g., 2 of 3 subtypes match, some otags match): show the matching values first, then the non-matching values, with clear visual distinction between the two groups.
- **Fully incorrect property**: show the (incorrect) guessed values, visually marked as wrong.
- **Shape, not just colour**: the four value states stay distinct in greyscale — a correct value is a filled capsule with no visible frame, a wrong value is an empty capsule with a dashed frame, a value that contradicts an earlier clue is a filled capsule with a solid frame, and a clue value the guess lacks is a filled amber chip with a dashed frame.
- **Tag key on the board**: a compact legend under the guessed cards shows the four swatches with the labels Match / Miss / Mistake / Clue. Hovering an item gives its full sentence; tapping it writes that sentence to a detail line under the legend.
- **Against an earlier clue**: a guess that contradicts something already learned —
  it carries a value a previous guess showed the target does *not* have, or it
  lacks a value a previous guess showed the target *does* have — has its
  offending property row marked with a dashed amber rail, and the exact value
  framed as above. Such
  guesses are counted as *mistakes* in the end-of-game summary (§11). The check
  is derived only from clues already shown, so it never leaks the target; see
  `lib/game/consistency.js`. The day's pre-revealed clue counts as a clue shown
  before guess 0, so it can flag a first guess too (`reveal.js` supplies it as
  `baseHints`).

## 4. Data Sources & Fetching Strategy

All data comes directly from Scryfall's public API; there is no custom backend.

### 4.1 Card properties (per card)
- Fetched via exact-name search, oldest printing:
  `https://api.scryfall.com/search?q=!"card name here" prefer:oldest`
- All special characters and spaces in the card name must be correctly URL-encoded.
- Used both for the target card and for every guessed card.

### 4.2 Card name list (for autocomplete + daily card selection)
- Downloaded from `https://api.scryfall.com/catalog/card-names`.
- All names starting with `"A-"` are filtered out (Alchemy-only cards, never printed in paper).
- Downloaded in parallel with the oracle tag bulk data.
- Used to power the fuzzy-filtering guess input, and as the source list for picking the daily card.

### 4.3 Oracle tags (bulk data)
- Oracle tags are not available per-card via the normal API, so they require the bulk dataset.
- Metadata (download URL + last-updated timestamp) is fetched from:
  `https://api.scryfall.com/bulk-data/oracle_tags`
- Compare the reported "last updated" timestamp against the locally cached copy; re-download whenever a newer version exists (no fixed staleness window — any mismatch triggers a re-fetch), or if there's no local copy at all.
- The actual data file is gzip-compressed JSON (~5MB compressed). Attempt to read it directly without a separate decompression step, using an established JS library capable of streaming/parsing gzip-compressed JSON in the browser (e.g. `pako` or the native `DecompressionStream` API), rather than manually decompressing to a temp file.
- This download starts automatically when the app loads (if the cached copy is stale) and **must not be interrupted** while it is in progress — it should continue in the background (e.g., a shared store / singleton fetch promise that persists across route changes).

## 5. Daily Puzzle Selection & Backend

The daily game is **server-authoritative** (backend spec §3):

- At game start the client calls `GET <api>/api/daily/<today-utc>` and renders the full Scryfall card object it returns, plus the day's pre-revealed type-line clue (`reveal`, backend spec §3.7). The date in the URL is the cache key, so a new day is always a fresh request. The response's final URL decides the day key the game is stored under, so a clock-skewed client follows the server's 302 to today and self-heals.
- The response body is **gzipped and sent without a `Content-Encoding` header** (anti-casual-cheat obfuscation, backend spec §3.4), so the browser will not inflate it: the client reads the raw bytes and inflates them itself with `DecompressionStream('gzip')`. Only `/api/daily` does this; `/api/stats` negotiates normally.
- **No client-side fallback.** If the request fails, show an "unable to load today's puzzle" state with a Retry button. The client must never fall back to a locally-picked card — that would split players across different answers on the same day.
- The backend reuses the same deterministic selection rules (FNV-1a over the UTC date key, `A-`-filtered Scryfall name list, attempt-seeded re-rolls, vintage-legal + non-reprint), so the daily answer stays familiar. It may diverge when its quality gate requires; the server's pick wins.
- The puzzle resets at UTC midnight.

### 5.1 Result reporting & community stats

When a daily game concludes (win or loss), the client `POST`s an anonymous result to `<api>/api/stats`:

```json
{
  "date": "2026-09-15",
  "outcome": "won|lost|abandoned",
  "guesses": 3,
  "hintsUsed": 1,
  "mistakes": 1,
  "clientVersion": "0.12.0",
  "deviceId": "…"
}
```

- `deviceId` is a random UUID generated once per **UTC day** and stored locally (a small day→UUID map, keeping today and yesterday so a late report still dedupes). The server dedupes on `(date, deviceId)`, so a replay/reload never double-counts and never blocks play. It rotates daily, so it cannot link a device across days; the backend prunes its dedupe rows to the same one-day window.
- `mistakes` is the number of guesses that contradicted a clue already on screen (`countMistakes()`), including the daily reveal. It is reported so the global endgame can separate clean solves from lucky ones; a client that omits it is counted as `unknown`, never as clean.
- The response body carries the day's totals (`won`, `lost`, `abandoned`) and one distribution, `byPosition` — raw `(hints, mistakes)` pairs keyed `"<hints>-<mistakes>"`, each holding that cell's guess-count split. `YouVsWorld.svelte` folds it into the position map (hints across, mistakes down, solve length inside each cell) with the player's own mark highlighted. The map renders from the first player; the copy changes with the sample: no aggregates → nothing, one player → "First to finish today", fewer than 20 players → "Early day" with raw counts, 20+ → percentages. A result missing from a cached aggregate (the 60 s read cache can predate the write) is not highlighted and is called out.
- Reporting is best-effort telemetry: offline, `400`, or `429` responses are swallowed and never block the summary. A concluded game restored from local storage refreshes its aggregates on load: if the original report never landed it re-`POST`s (idempotent server-side), otherwise it reads them back with `GET <api>/api/stats/<date>` (backend spec §4.4), whose 60-second shared cache keeps reloads off the backend.
Total cost per player per day: **2 backend requests** in the common path (one `GET /api/daily`, one `POST /api/stats`); reloading an already-finished game adds at most one shared-cached `GET /api/stats/<date>`.

## 6. Guess Timeline / Card Images

- Guessed cards are displayed in a horizontal row of card images, ordered from oldest to newest `released_at`.
- Visual separators split the row into: older-than-target | same release date as target | newer-than-target.
- Images should be small/compact — some horizontal scrolling is acceptable, but the layout must remain comfortable on a smartphone screen (no oversized images, no awkward reflow).

## 7. Guess Input

- Text field with fuzzy filtering against the card name list (§4.2) as the player types.
- Selecting/submitting a name triggers the Scryfall lookup (§4.1) for that card.
- Cards already guessed in the current game are removed from the filtered list — a card cannot be guessed twice.

## 8. Daily Game Page

- Opening the app drops the player directly into today's daily game. There is no home screen, mode picker, or practice mode.
- Shows a **minimal** stats summary from previous daily games in the end-of-game summary (exact fields TBD later — start with something lightweight like games played / win rate, extendable without a schema rewrite), alongside the current win streak.
- A daily game is only recorded as a win or loss once it actually concludes — the player finds the card, or exhausts all `MAX_GUESSES` (6) guesses. Closing and reopening the tab mid-game does **not** count as a loss: in-progress guesses/state are persisted locally and resume exactly where the player left off.
- Under the **Hint** button, a log-scale gradient bar (a five-band bright count ramp from 50 000 at the left to 1 at the right, with the same blue/green/yellow/orange/red hue families as the emoji export) labelled **Possible cards:**, with a pointer that slides to the number of cards still matching the accumulated hints while the number visibly counts to it. The bar is drawn **high → low**, so the pointer starts at the wide left end and travels right as the field narrows; the high-count end carries a 50% page-colour wash, leaving the low-count end clear. Because the bands are defined on a log scale, the red tail (> 1000) owns the left portion and the blue tip (exactly 1) is narrow at the right. It starts at the local name-list size before the first guess (or at the daily clue's already-constrained count, since that clue is itself a hint), shows a small spinner beside the number from the moment a guess is submitted until its count resolves (when the pointer starts moving), and only ever shows a resolved count for the current guess — never a fallback that would jump the pointer back toward the wide end. Near either end the number anchors its inner edge to the caret so a five-digit count does not hang off the bar. On conclusion it counts down to 1 (a win) or the real count (a loss) before the outcome is revealed.
- The Hint button also opens a `https://scryfall.com/search/?q=…` link built from the same accumulated hints (so the count and the link always search the same set). It is enabled before the first guess, since the daily clue already yields a query; it is disabled only when there is nothing to search (once the game is over). A used hint marks the row of the guess it was taken **before** — the row still to be played — so a hint taken before the first guess marks the first row rather than being lost; that row always exists, because a hint cannot be taken after the final guess. Scryfall truncates `q` at ~1024 characters, cutting a long query mid-clause, so the query is kept within 1000 characters — the link **and** the count share one clamp that, only when over budget, drops only as many negated `o:` clauses as needed (longest first) and then the longest remaining clauses (never `f:v`/`not:reprint`). When clauses were dropped, a small note under the button says so.
- Triggers the otag + card-name background download on load if a newer otag version is available than the cached one (§4.3).
- Displays the current app/service-worker version in small print at the bottom (see §12).

## 9. Navigation

- `/` and `/daily` both render the daily game; unknown hashes fall back to it rather than showing a blank page.
- There is no separate free/practice mode: the daily puzzle is the only game.

## 10. Game-Over Behavior (loss)

- If all `MAX_GUESSES` (6) guesses are used without identifying the card, the game ends immediately: the target card is revealed, the board is locked (no further guesses), and the end-of-game summary (§11) is shown.

## 11. End-of-Game Summary & Sharing

At the end of a **daily** game (win or loss), show a summary that:
- For each guess, a **weighted per-property similarity** in [0, 1]. Each property is compared on its own scale: the whole type line as one Sørensen–Dice over supertypes, types and subtypes; colors and keywords by Sørensen–Dice set overlap; mana value, power/toughness/loyalty/defense and release date by numeric distance (equal is 1, roughly halving every two points or eight years); mana costs by Sørensen–Dice over the symbol multiset (a light tiebreaker, since the symbols overlap with colors and mana value); oracle text by Sørensen–Dice over the displayed rules clauses — the same clause tokens the Oracle row renders, with reminder text removed and keywords split into their own row; rarity by rank proximity; layout exactly. The weighted mean gives type the most influence; stats and release date next; colors, mana value, keywords and oracle text after those; mana cost, rarity and layout the least. A property is counted when either card has it: a guess missing a property the target has contributes 0 while its weight stays in the denominator, so it is not divided by a smaller total. A property absent from both cards is skipped entirely.
- A property present on only one card (e.g. a creature's P/T against a spell) contributes 0 rather than being dropped.
- Converts the continuous score to **six discrete match levels**, labelled as a heat meter — **Cold, Cool, Warm, Hot, Blazing, Matched**: 1 < 0.30, 2 < 0.45, 3 < 0.60, 4 < 0.80, 5 ≥ 0.80. Level 6 is reserved for the answer itself (same oracle id, else same name), so a functional reprint with identical properties still reads 5/6. The feedback card shows the level as a six-block meter plus the tier word (no numeric `N/6`); a lost game's heading reads "Best match: Hot".
- Renders each guess's level as a **horizontal bar of six blocks**, with one filled block per level and a muted empty tail — one row per guess. On screen the blocks use the same bright bands as the Hint bar, washed 20% toward the page colour; the clipboard/emoji form uses six emoji squares instead.
- Draws each row's filled blocks tinted by the same bright bands as the Hint button's bar, washed 20% toward the page colour (blue = 1, green ≤ 10, yellow ≤ 100, orange ≤ 1000, red > 1000; muted when unknown) rather than appending a separate square, so the bar itself carries the count and matches the emoji export's band order. Each on-screen row's `title` also spells out the raw count, so the tint is not the only carrier of that number. The clipboard/emoji form keeps the bright five hue squares (blue = 1, green ≤ 10, yellow ≤ 100, orange ≤ 1000, red > 1000; dark = unknown). The last row uses the count after all guesses (1 on a win).
- Is copy-pasteable as a single shareable text block (the emoji bars) with a
  **Link** choice beside the normal copy button: **No link**, **Normal link**
  (the app URL), or **Challenge link** (the date title on the first line as
  plain text, then a `Can you beat me?` / `Can you do better?` link to the
  challenge URL on the second). The choice is remembered for future games in
  `mtg:share-mode`; a fresh install defaults to Normal, or to Challenge when the
  player arrived from a challenge. The copied markdown and the on-screen header
  come from the same selected summary.
- Flags guesses that **go against an earlier clue** (§3): a guess that carries a
  value a previous guess already ruled out, or that lacks a value a previous guess
  established, has its offending property row marked with a dashed amber rail,
  with a `mistake` pill under the card name, and counts as a *mistake*. The summary
  reports the total ("Solved in N guesses
  with M mistakes"), and the copyable block marks each row ✅ (no contradiction)
  or ⚠️ (a mistake) at the end of the row, before the 🔮 hint marker. The yellow
  warning sign matches the amber accent of the `mistake` pill and the offending
  row on the guess's feedback card. The check
  reuses the same clue list the Hint button searches
  (`gatherHints`), so it adds no new information beyond what is already on
  screen; it is derived from the persisted guesses, so it needs no schema change
  and survives a reload.
- Ends with the URL to the game in plain text; in Markdown a normal link lives
  in the header link, while a challenge link lives on its own CTA line under the
  plain date title.

### Challenge links

At the end of a game the player can choose **Challenge link** in the share
Link selector and copy it with the normal Copy result button. The copied block
puts `Match the Gatherer <date>` on the first line as plain text, then a
`Can you beat me?` (or `Can you do better?` after a loss) link on the second,
followed by the emoji rows. It is a self-contained URL fragment, so no backend
storage or account is involved:

```text
#/?c=<token>
```

- `c` is a compact, bit-packed v1 token: day, outcome, guess count, the used
  guesses' match levels and pool counts, and `g`-bit hint/mistake masks.
- Only used guesses are stored. Counts are either fixed-width or per-count
  varints, chosen per payload: fixed width wins when counts stay high, and
  varints win when the first count is much larger than the rest.
- A 16-bit checksum catches accidental corruption. This is obfuscation, not
  authenticity: a deliberate edit can be re-encoded.
- The token is base64url, so the payload is opaque at a glance.
- No guessed card names, hint clauses, target, or device id are included.

When a same-day link is opened, the daily game plays normally. The challenger's
final result is not shown while playing; their progress appears only through
the count-bar marker, per-guess match levels, the hint pill and the mistake
badge. The challenger's position is drawn on the count bar from the start, at
the same initial count as the player's marker, then follows the player's stage. It is the
same caret geometry inverted upward inside the track; the player's downward
caret stays on top when the two overlap. Both move with the same 700 ms ease-out
animation. A dedicated challenger colour (soft violet on the night palette, darker
violet on the day palette) marks every challenger indicator: the bar caret and legend,
the hint pill, the feedback label and badge, the result header, and the map
dot/cell/key. `GuessFeedback` shows the challenger's match
level beside the player's for the same guess and a `challenger mistake` pill
beside the player's own `mistake` pill. A `challenger asked for a hint` pill appears
beside the Hint button when the challenger used a hint before the upcoming
guess.

At the end, **Challenge result** compares the two games on independent axes:
guesses (between solves, fewer wins), hints and mistakes (fewer wins). A solve
beats running out of guesses outright, regardless of hints or mistakes. When
both solved, each axis gets its own edge, and a side wins only when it is at
least as good on every scored axis and strictly better on one; a split — better
guesses but more mistakes, fewer hints but more mistakes — is **No clear
winner**, never a victory. When both players ran out, **best match is scored as
a fourth axis**, breaking the tied guesses axis. Best match still cannot
override hints or mistakes, so a better best match with more mistakes remains
a split. The count race is context, not a tiebreak. A guess-by-guess table shows both
players' levels and pool counts plus the hint/mistake badges. The
**You vs. the world** map also marks the challenger: their hint/mistake cell
gets a dotted challenger edge and their solve column gets a filled challenger
dot with a page-coloured halo, with a map-key entry and a readout line when
that cell is selected. If the player and challenger share a column, the
challenger dot sits at the bottom and the player's dot stays on top. The
out-of-guesses key uses the same circular dot as the other key entries. A link
from another day shows a note and today's puzzle plays normally; a malformed
link is ignored with a short note. Opening a challenge makes no extra API
request and reports the player's own result exactly as a normal daily game.

Note: an earlier idea used a per-property emoji grid (one column per property), but this was dropped — it would reveal which properties exist on the target (e.g. a filled power/toughness column would confirm the target is a creature) before the player has actually guessed that. The match level remains a single aggregate: it never lists which properties matched, so a six-block level can be shown even for guesses that got some properties wrong.

## 12. Technical Architecture

- **Framework**: Svelte, built as a Progressive Web App (PWA).
- **Structure**: componentized, with clear separation of concerns (e.g., data-fetching/caching layer, game-state/logic layer, comparison/scoring logic, and presentational components should be distinct modules).
- **Hosting**: GitHub Pages.
- **CI/CD**: GitHub Action that deploys on every push to `main` and supports manual dispatch.
- **Service Worker**: version string embedded (including a date component), bumped with every change, so updates are detected client-side. The same version string is shown in small print in the footer.
- **Backend**: a small Cloudflare Worker (`match-the-gatherer-backend`) serves the daily answer and the anonymous stats sink (§5). It is required for the daily game; all other game logic stays client-side. Override the base URL with `VITE_API_BASE` for local development against `wrangler dev`.
- **No accounts** — anonymous play, no login and no cross-device sync. The only per-device value sent to the server is a random per-UTC-day dedupe ID; it rotates daily and the backend prunes it after one day. All persistent data (stats, per-day IDs, otag cache, card name cache, in-progress game state) lives in browser storage on-device (e.g., IndexedDB/localStorage).
- **Theming**: dark and light modes both supported; default follows system preference, with a manual toggle to override, persisted locally.
- **Connectivity**: the app assumes an active internet connection to query Scryfall for every lookup; no offline gameplay in v1 (may be revisited later).

## 13. Proposed File Architecture

Plain **Vite + Svelte** (no SvelteKit needed — the app is a static client, and GitHub Pages just serves files). `svelte-spa-router` for the `/` and `/daily` aliases, `idb-keyval` for IndexedDB access, `vite-plugin-pwa` for the service worker/manifest. The backend is a separate deployed Worker, not part of this build.

```
match-the-gatherer/
├── .github/
│   └── workflows/
│       └── deploy.yml            # build + deploy to GitHub Pages, on push to main + manual dispatch
├── public/
│   ├── icons/                    # PWA icons (various sizes)
│   └── favicon.svg
├── src/
│   ├── main.js                   # app entry point, mounts App.svelte
│   ├── App.svelte                # root: router outlet + ThemeToggle + VersionFooter
│   ├── app.css                   # global styles, CSS variables for light/dark theming
│   │
│   ├── routes/
│   │   └── DailyGame.svelte      # §2,5-8,10-11 — daily game screen + local stats
│   │
│   ├── lib/
│   │   ├── api/
│   │   │   ├── scryfall.js       # §4.1 — exact-name card lookup (oldest printing)
│   │   │   ├── cardNames.js      # §4.2 — catalog/card-names fetch + A- filtering
│   │   │   ├── config.js         # §5 — backend base URL (VITE_API_BASE override)
│   │   │   ├── dailyApi.js       # §5 — GET /api/daily/<today>, no client fallback
│   │   │   ├── statsApi.js       # §5.1 — POST /api/stats, per-install device id
│   │   │   └── oracleTags.js     # §4.3 — bulk-data metadata check, gzip JSON fetch/parse
│   │   │
│   │   ├── game/
│   │   │   ├── dailySeed.js      # §5 — UTC date key + backend-selection reference
│   │   │   ├── comparison.js     # §3 — per-property comparison rules (mana, color, type, otags…)
│   │   │   ├── scoring.js        # §11 — weighted property similarity → 6 match levels
│   │   │   ├── countColors.js    # §8/§11 — shared match-count color bands + log scale
│   │   │   ├── barTarget.js      # §8 — pure chooser for the Hint bar's displayed count
│   │   │   ├── gameState.js      # store: guesses, remaining attempts, win/loss, persisted per day
│   │   │   └── worldStats.js     # §5.1 — pure endgame distributions, phases and captions
│   │   │
│   │   ├── storage/
│   │   │   ├── db.js             # thin idb-keyval wrapper (get/set/del helpers)
│   │   │   ├── statsStore.js     # §8 — minimal win/loss stats, read/write
│   │   │   └── dataCache.js      # §4.2/4.3 — cached card-name list + otag bulk data + versions
│   │   │
│   │   ├── stores/
│   │   │   ├── theme.js          # §12 — dark/light mode, system default + manual override
│   │   │   └── backgroundFetch.js# §4.3/§8 — singleton in-flight download promise, survives route changes
│   │   │
│   │   └── components/
│   │       ├── GuessInput.svelte     # §7 — fuzzy autocomplete, excludes already-guessed cards
│   │       ├── GuessFeedback.svelte  # §3 — per-property feedback row for one guess
│   │       ├── CardTimeline.svelte   # §6 — horizontal release-date-ordered guess row
│   │       ├── CardImage.svelte      # compact card image tile used by the timeline
│   │       ├── StatsSummary.svelte   # §8 — minimal local stats block
│   │       ├── ShareSummary.svelte   # §11 — emoji-bar summary + copy-to-clipboard
│   │       ├── HintBar.svelte         # §11 — count-gradient bar under the Hint button
│   │       ├── YouVsWorld.svelte     # §5.1 — personal result against the day's three distributions
│   │       ├── ThemeToggle.svelte    # §12 — light/dark switch
│   │       └── VersionFooter.svelte  # §11 — shows service-worker version string
│   │
│   └── service-worker.js         # §11 — generated/configured via vite-plugin-pwa, versioned
│
├── tests/
│   ├── comparison.test.js        # unit tests for §3 comparison rules (esp. mana cost tiers, otags)
│   ├── scoring.test.js           # unit tests for §11 match levels
│   ├── gameState.test.js         # unit tests for §5.1 result reporting + persistence
│   ├── dailyApi.test.js          # unit tests for §5 daily endpoint + stats client
│   ├── dailySeed.test.js         # unit tests for deterministic date → card mapping
│
├── index.html
├── vite.config.js                # vite-plugin-svelte + vite-plugin-pwa config
├── package.json
└── README.md
```

### Notes on the structure
- `lib/api/` holds the external-data clients: `scryfall.js`/`cardNames.js`/`oracleTags.js` for card data, and `dailyApi.js`/`statsApi.js`/`config.js` for the backend. None of them carry game logic, so they can be reused unchanged if a data source changes.
- `lib/game/` is pure logic (comparison, scoring, seeding) with no DOM/Svelte dependency, making it straightforward to unit test in isolation (see `tests/`).
- `lib/storage/` isolates all browser-persistence concerns (IndexedDB via `idb-keyval`) so the rest of the app just calls plain functions/stores without knowing the storage mechanism.
- `lib/stores/backgroundFetch.js` is the piece that specifically satisfies §4.3's "must not be interrupted by navigation" requirement — it's a singleton promise created once and shared across routes rather than being re-triggered per-page.
- Routing is intentionally minimal (`/` and `/daily` both render the game) — `svelte-spa-router` avoids pulling in SvelteKit's SSR-oriented conventions that aren't needed for a static, client-only app.
