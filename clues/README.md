# Daily clue table

Generated offline by `npm run clues` (`scripts/generate-clues.mjs`). The
generator downloads Scryfall's `default_cards` JSONL bulk, builds the
vintage-legal first-printing universe, resolves day+1/day+2 with the backend's
FNV-1a selection, and writes:

- `clues.json` — the compact rows plus the full candidate audit.
- `clues.sql` — D1 upsert statements for the backend's `daily_clues` table.

Apply `clues.sql` to the backend's D1 database (the Worker reads it when
building `GET /api/daily/<date>`):

```sh
cd ../match-the-gatherer-backend
# Once, to create daily_clues (migration 0003_clue.sql):
npx wrangler d1 migrations apply match-the-gatherer-db --remote
# Every generated table:
npx wrangler d1 execute match-the-gatherer-db --remote --file=../match-the-gatherer/clues/clues.sql
```

Pools are simulated largest first and the simulation stops once the next pool
is below 1% of the eligible pool mass found so far (no cutoff until an eligible
pool exists). Among the candidates whose
simulated random P(win in 6) is above 90%, one is picked at random with
probability proportional to its pool size; if none clears the bar, the highest
win rate wins. Candidates are type-line words, keywords, single oracle-text
words, standalone numbers of any length, printed p/t words (`2/2`, `+1/+1`,
`-1/-1`), and runs of adjacent `{...}` symbols (`{T}`, `{2}{U}{W}` — a run is
one token, never split into its symbols). Digits inside a p/t word or a brace
run belong to that token and never become number clues. Mechanical families
(mana value, rarity, release year, layout, set code), multi-word oracle
phrases, color and color identity are not candidates; a curated set of broad
oracle words (colors, `card`/`cards`, `creature`/`creatures`, `create`,
`cost`/`costs`, `mana`, `play`, `cast`, `hand`, `library`, `owner`, `turn`,
`spell`, etc.) is banned to keep the pool varied. Run this after
Scryfall's bulk refresh (the generator caches the bulk by `updated_at`), never
in a Worker request.

The full candidate audit lives in `clues.json`; the bulk cache is
`.clue-cache/` (gitignored). Use `--sims 1000` for a quicker run and
`--sims 3000` for the production table.
