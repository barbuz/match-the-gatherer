<script>
  /**
   * Endgame "You vs. the world" block (backend spec §4.1).
   *
   * Shows the player's solve length, hint usage and mistake count against the
   * day's distributions. The edge states live in `worldStats.js`: no data
   * renders nothing, a one-player day shows the result without a comparison,
   * and a small sample uses raw counts instead of percentages.
   */
  import { worldPhase, worldRows, worldSelf } from '../game/worldStats.js';

  export let stats = null; // { won, lost, abandoned, byGuesses, byMistakes, byHints }
  export let outcome = 'lost'; // 'won' | 'lost'
  export let guesses = 0;
  export let hintsUsed = 0;
  export let mistakes = 0;

  $: phase = worldPhase(stats);
  $: view = worldRows({ stats, outcome, guesses, hintsUsed, mistakes });
  $: self = worldSelf({ outcome, guesses, hintsUsed, mistakes });
  $: guessChip =
    self.guesses === 'Out'
      ? 'Out of guesses'
      : `${self.guesses} ${self.guesses === '1' ? 'guess' : 'guesses'}`;
</script>

{#if phase === 'first'}
  <section class="world" aria-labelledby="world-title">
    <div class="world__head">
      <h3 id="world-title">You vs. the world</h3>
      <span class="world__total">1 player</span>
    </div>
    <p class="world__first">First to finish today.</p>
    <p class="world__sub">You're the first to finish — the crowd is still arriving.</p>
    <div class="world__self">
      <span class="chip">{guessChip}</span>
      <span class="chip">{self.hints} {self.hints === '1' ? 'hint' : 'hints'}</span>
      <span class="chip" class:chip--warn={self.mistakes !== '0'}>{self.mistakes}
        {self.mistakes === '1' ? 'mistake' : 'mistakes'}</span>
    </div>
  </section>
{:else if phase !== 'none' && view.rows.length > 0}
  <section class="world" aria-labelledby="world-title">
    <div class="world__head">
      <h3 id="world-title">You vs. the world</h3>
      <span class="world__total">{view.total} players</span>
    </div>
    {#if phase === 'early'}
      <p class="world__early">Early day · {view.total} players so far.</p>
    {/if}

    <div class="world__rows">
      {#each view.rows as row (row.key)}
        <div class="vs-row" class:vs-row--warn={row.key === 'mistakes'}>
          <div class="vs-row__head">
            <span>{row.title}</span>
            <span class="vs-row__you">You: {row.you}</span>
          </div>
          <div
            class="vs-track"
            role="img"
            aria-label={`${row.title}: ${phase === 'full' ? row.caption.pct : row.caption.raw} You: ${row.you}`}
          >
            {#each row.segments as segment, i}
              <span
                class="vs-seg"
                class:vs-seg--you={i === row.highlight && !row.missing}
                style={`width: ${row.segmentTotal > 0 ? (segment.value / row.segmentTotal) * 100 : 0}%`}
                title={`${segment.label}: ${segment.value}`}
              >{segment.label}</span>
            {/each}
          </div>
          <p class="vs-row__caption">
            {phase === 'full' ? row.caption.pct : row.caption.raw}
          </p>
        </div>
      {/each}
    </div>

    {#if view.partialHints}
      <p class="world__note">
        Hint stats cover {view.hintTotal} of {view.total} players.
      </p>
    {/if}
    {#if view.unknownMistakes > 0}
      <p class="world__note">
        {view.unknownMistakes}
        {view.unknownMistakes === 1 ? 'result has' : 'results have'} no mistake data.
      </p>
    {/if}
    {#if view.missingSelf}
      <p class="world__note">Your result isn't in today's totals yet.</p>
    {/if}
  </section>
{/if}

<style>
  .world {
    margin: 1rem 0;
    text-align: left;
  }
  .world__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
    padding-bottom: 0.35rem;
    border-bottom: 1px solid var(--line);
  }
  .world__head h3 {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .world__total {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }
  .world__first {
    margin: 0.75rem 0 0.1rem;
    color: var(--fg);
    font-weight: 600;
  }
  .world__sub,
  .world__early,
  .world__note {
    color: var(--muted);
    font-size: 0.75rem;
    margin: 0.15rem 0 0;
  }
  .world__early {
    margin-top: 0.55rem;
  }
  .world__self {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-top: 0.6rem;
  }
  .chip {
    padding: 0.12rem 0.5rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    color: var(--fg);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }
  .chip--warn {
    border-color: var(--warn-fg);
    color: var(--warn-fg);
  }
  .world__rows {
    display: grid;
    gap: 0.75rem;
    margin-top: 0.8rem;
  }
  .vs-row__head {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }
  .vs-row__you {
    color: var(--fg);
    font-weight: 600;
  }
  .vs-track {
    display: flex;
    height: 1.05rem;
    margin-top: 0.2rem;
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--surface-2);
  }
  .vs-seg {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    overflow: hidden;
    background: var(--accent-soft);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .vs-seg + .vs-seg {
    border-left: 1px solid var(--surface);
  }
  .vs-seg--you {
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: 700;
  }
  .vs-row--warn .vs-seg {
    background: color-mix(in srgb, var(--warn-fg) 16%, var(--surface-2));
  }
  .vs-row--warn .vs-seg--you {
    background: var(--warn-fg);
    color: var(--surface);
  }
  .vs-row__caption {
    margin: 0.2rem 0 0;
    color: var(--muted);
    font-size: 0.72rem;
  }
  .world__note {
    margin-top: 0.45rem;
    font-style: italic;
  }
</style>
