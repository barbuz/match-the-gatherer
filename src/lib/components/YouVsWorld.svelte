<script>
  /**
   * Endgame "You vs. the world" block (backend spec §4.1).
   *
   * Places the player in the day's crowd: hints used on one axis, mistakes on
   * the other, with the solve-length split drawn inside each cell. The edge
   * states live in `worldStats.js` (no data / first player / small sample) and
   * the folding plus the copy live in `positionGrid.js`.
   */
  import { worldPhase, worldSelf } from '../game/worldStats.js';
  import {
    POSITION_OUT,
    gridFromPositions,
    outcomeSentence,
    positionOf,
  } from '../game/positionGrid.js';

  export let stats = null; // { won, lost, abandoned, byGuesses, byMistakes, byHints, byPosition }
  export let outcome = 'lost'; // 'won' | 'lost'
  export let guesses = 0;
  export let hintsUsed = 0;
  export let mistakes = 0;

  // Marks: stacked dots until they crowd, then one bar per column. Both are
  // drawn from the same count, so the switch never changes the reading.
  const UNIT_H = 34;
  const DOT = 5;
  const PITCH = 7;
  const BAR_AT = 2;

  const cellKey = (cell) => `${cell.hi}-${cell.mi}`;

  let picked = null; // cell key the player tapped; your own cell until then

  $: phase = worldPhase(stats);
  $: grid = gridFromPositions(stats?.byPosition);
  $: you = positionOf({ outcome, guesses, hintsUsed, mistakes });
  $: youKey = `${you.hi}-${you.mi}`;
  $: selectedKey = picked ?? youKey;
  $: selected = grid.cells.find((cell) => cellKey(cell) === selectedKey) ?? null;
  $: pitch = Math.min(PITCH, (UNIT_H - DOT) / Math.max(1, grid.maxColumn - 1));
  $: barMode = pitch < BAR_AT;
  $: self = worldSelf({ outcome, guesses, hintsUsed, mistakes });
  $: guessChip =
    self.guesses === 'Out'
      ? 'Out of guesses'
      : `${self.guesses} ${self.guesses === '1' ? 'guess' : 'guesses'}`;
  $: youCell = grid.cells.find((cell) => cellKey(cell) === youKey) ?? null;
  $: youMissing = grid.total > 0 && (youCell?.total ?? 0) === 0;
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
{:else if phase !== 'none' && grid.total > 0}
  <section class="world" aria-labelledby="world-title">
    <div class="world__head">
      <h3 id="world-title">You vs. the world</h3>
      <span class="world__total">{grid.total} {grid.total === 1 ? 'player' : 'players'}</span>
    </div>
    {#if phase === 'early'}
      <p class="world__early">Early day · {grid.total} players so far.</p>
    {/if}

    <div class="map">
      <span class="axis axis--hints">hints</span>
      <span class="axis axis--mistakes">mistakes</span>
      {#each grid.rows[0] as cell, hi}
        <span class="axis axis--top" style={`grid-row:2;grid-column:${hi + 3}`}>{cell.hLabel}</span>
      {/each}
      {#each grid.rows as row, mi}
        <span class="axis axis--left" style={`grid-row:${mi + 3};grid-column:2`}>{row[0].mLabel}</span>
        {#each row as cell, hi}
          <button
            type="button"
            class="cell"
            class:cell--you={cellKey(cell) === youKey}
            class:cell--sel={cellKey(cell) === selectedKey}
            class:cell--zero={cell.total === 0}
            style={`grid-row:${mi + 3};grid-column:${hi + 3}`}
            aria-pressed={cellKey(cell) === selectedKey}
            aria-label={`${cell.hLabel} hints, ${cell.mLabel} mistakes: ${cell.total} ${
              cell.total === 1 ? 'player' : 'players'
            }`}
            on:click={() => (picked = cellKey(cell))}
          >
            <span class="unit">
              {#each cell.columns as column}
                <span class="unit__col">
                  {#if column.value > 0}
                    {#if barMode}
                      <span
                        class="unit__bar"
                        class:unit__bar--out={column.key === POSITION_OUT}
                        style={`height:${(column.value - 1) * pitch + DOT}px`}
                      ></span>
                    {:else}
                      {#each Array(column.value) as _, i}
                        <span
                          class="dot"
                          class:dot--out={column.key === POSITION_OUT}
                          style={`bottom:${i * pitch}px`}
                        ></span>
                      {/each}
                    {/if}
                  {/if}
                  {#if cellKey(cell) === youKey && column.key === you.column}
                    <span
                      class="dot dot--me"
                      style={`bottom:${column.value > 0 ? (column.value - 1) * pitch : 0}px`}
                    ></span>
                  {/if}
                </span>
              {/each}
            </span>
            <span class="cell__n">{cell.total}</span>
          </button>
        {/each}
      {/each}
    </div>

    <p class="map-readout" aria-live="polite">
      {#if selected}
        <span>
          {#if selectedKey === youKey}<b>Your cell</b> · {/if}{selected.hLabel}
          {selected.hLabel === '1' ? 'hint' : 'hints'}, {selected.mLabel}
          {selected.mLabel === '1' ? 'mistake' : 'mistakes'} · <b>{selected.total}</b>
          {selected.total === 1 ? 'player' : 'players'}
        </span>
        {#if outcomeSentence(selected)}<span>{outcomeSentence(selected)}</span>{/if}
      {/if}
    </p>

    <p class="map-key">
      <span><i class="dot"></i>other players</span>
      <span><i class="dot dot--me"></i>you</span>
      <span><i class="unit__bar unit__bar--out"></i>out of guesses</span>
    </p>

    {#if youMissing}
      <p class="world__note">Your result isn't in today's totals yet.</p>
    {/if}
  </section>
{:else if phase !== 'none'}
  <section class="world" aria-labelledby="world-title">
    <div class="world__head">
      <h3 id="world-title">You vs. the world</h3>
      <span class="world__total">—</span>
    </div>
    <p class="world__note">Today's map isn't available yet.</p>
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

  /* The map: hints across, mistakes up the left margin. */
  .map {
    display: grid;
    gap: 2px;
    margin-top: 0.7rem;
    grid-template-columns: 0.8rem 1.15rem repeat(3, 1fr);
    grid-template-rows: 0.8rem 0.9rem repeat(3, auto);
  }
  .axis {
    display: flex;
    align-items: center;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
  }
  .axis--top {
    justify-content: center;
    font-variant-numeric: tabular-nums;
  }
  .axis--left {
    justify-content: flex-end;
    padding-right: 0.2rem;
    font-variant-numeric: tabular-nums;
  }
  .axis--hints {
    grid-column: 3 / span 3;
    grid-row: 1;
    justify-content: center;
    font-size: 0.5rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .axis--mistakes {
    grid-column: 1;
    grid-row: 3 / span 3;
    justify-content: center;
    font-size: 0.5rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    writing-mode: vertical-rl;
    transform: rotate(180deg);
  }
  .cell {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 0.15rem;
    min-height: 3.5rem;
    padding: 0.18rem 0.22rem 0.2rem;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--surface-2);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  /* Your cell: a dashed accent edge. The tapped cell: a solid ring. */
  .cell--you {
    border-color: var(--accent);
    border-style: dashed;
  }
  .cell--sel {
    border-color: var(--accent);
    border-style: solid;
    box-shadow: 0 0 0 2px var(--accent-soft);
  }
  .cell--zero {
    opacity: 0.7;
  }
  .cell__n {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-variant-numeric: tabular-nums;
  }
  .cell--you .cell__n {
    color: var(--fg);
    font-weight: 600;
  }

  .unit {
    display: flex;
    align-items: flex-end;
    gap: 1px;
    height: 34px;
    border-bottom: 1px solid var(--line);
  }
  .unit__col {
    position: relative;
    flex: 1;
    height: 100%;
    border-radius: 1px;
    background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  .unit__bar {
    position: absolute;
    bottom: 0;
    left: 50%;
    width: 5px;
    border-radius: 2.5px;
    background: var(--accent);
    transform: translateX(-50%);
  }
  .unit__bar--out {
    background: var(--bad-fg);
  }
  .dot {
    display: inline-block;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent);
  }
  .unit__col .dot {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
  }
  .dot--out {
    background: var(--bad-fg);
  }
  .dot--me {
    z-index: 2;
    background: var(--fg);
  }

  .map-readout {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-height: 1.9em;
    margin: 0.55rem 0 0;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    line-height: 1.45;
  }
  .map-readout b {
    color: var(--fg);
    font-weight: 600;
  }
  .map-key {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.2rem 0.8rem;
    margin: 0.5rem 0 0;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }
  .map-key span {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
  }
  .map-key .unit__bar {
    position: static;
    width: 5px;
    height: 10px;
    transform: none;
  }
</style>
