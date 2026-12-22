<script>
  /**
   * Endgame "You vs. the world" block (backend spec §4.1).
   *
   * Places the player in the day's crowd: hints used on one axis, mistakes on
   * the other, with the solve-length split drawn inside each cell. The edge
   * states live in `worldStats.js` (no data / first player / small sample) and
   * the folding plus the copy live in `positionGrid.js`.
   */
  import { worldPhase } from '../game/worldStats.js';
  import {
    MARK_DOT,
    MARK_HEIGHT,
    POSITION_OUT,
    gridFromPositions,
    markMode,
    outcomeSentence,
    positionOf,
  } from '../game/positionGrid.js';

  export let stats = null; // { won, lost, abandoned, byPosition }
  export let outcome = 'lost'; // 'won' | 'lost'
  export let guesses = 0;
  export let hintsUsed = 0;
  export let mistakes = 0;
  /** The challenger's concluded result, shaped like the player's arguments. */
  export let challenger = null;

  const cellKey = (cell) => `${cell.hi}-${cell.mi}`;

  let picked = null; // cell key the player tapped; your own cell until then

  $: phase = worldPhase(stats);
  $: grid = gridFromPositions(stats?.byPosition);
  $: you = positionOf({ outcome, guesses, hintsUsed, mistakes });
  $: youKey = `${you.hi}-${you.mi}`;
  $: them = challenger ? positionOf(challenger) : null;
  $: themKey = them ? `${them.hi}-${them.mi}` : null;
  // A shared column would stack both markers on the same top dot. Put the
  // challenger at the bottom of that column instead, leaving the player's dot
  // on the top.
  $: challengerSharesColumn = Boolean(them && themKey === youKey && them.column === you.column);
  $: selectedKey = picked ?? youKey;
  $: selected = grid.cells.find((cell) => cellKey(cell) === selectedKey) ?? null;
  $: marks = markMode(grid.maxColumn);
  $: pitch = marks.pitch;
  $: barMode = marks.barMode;
  $: youCell = grid.cells.find((cell) => cellKey(cell) === youKey) ?? null;
  $: youMissing = grid.total > 0 && (youCell?.total ?? 0) === 0;
</script>

{#if phase !== 'none' && grid.total > 0}
  <section
    class="world"
    aria-labelledby="world-title"
    style={`--mark-h:${MARK_HEIGHT}px;--mark-dot:${MARK_DOT}px`}
  >
    <div class="world__head">
      <h3 id="world-title">You vs. the world</h3>
      <span class="world__total">{grid.total} {grid.total === 1 ? 'player' : 'players'}</span>
    </div>
    {#if phase === 'first'}
      <p class="world__first">First to finish today.</p>
      <p class="world__sub">You're the first to finish — the crowd is still arriving.</p>
    {:else if phase === 'early'}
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
            class:cell--them={themKey && cellKey(cell) === themKey}
            class:cell--sel={cellKey(cell) === selectedKey}
            class:cell--zero={cell.total === 0}
            style={`grid-row:${mi + 3};grid-column:${hi + 3}`}
            aria-pressed={cellKey(cell) === selectedKey}
            aria-label={`${cell.hLabel} hints, ${cell.mLabel} mistakes: ${cell.total} ${
              cell.total === 1 ? 'player' : 'players'
            }${themKey === cellKey(cell) ? ' · challenger here' : ''}`}
            on:mouseenter={() => (picked = cellKey(cell))}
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
                        style={`height:${(column.value - 1) * pitch + MARK_DOT}px`}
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
                  {#if them && themKey === cellKey(cell) && column.key === them.column}
                    <span
                      class="dot dot--them"
                      style={`bottom:${
                        challengerSharesColumn ? 0 : column.value > 0 ? (column.value - 1) * pitch : 0
                      }px`}
                      role="img"
                      aria-label="Challenger"
                      title="Challenger"
                    ></span>
                  {/if}
                </span>
              {/each}
            </span>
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
        {#if themKey && selectedKey === themKey}
          <span class="map-readout__them">
            <b>Challenger</b> · {challenger.outcome === 'won'
              ? `solved in ${challenger.guesses}`
              : 'ran out of guesses'} · {challenger.hintsUsed}
            {challenger.hintsUsed === 1 ? 'hint' : 'hints'}, {challenger.mistakes}
            {challenger.mistakes === 1 ? 'mistake' : 'mistakes'}
          </span>
        {/if}
      {/if}
    </p>

    <p class="map-key">
      <span><i class="dot"></i>other players</span>
      <span><i class="dot dot--me"></i>you</span>
      {#if themKey}<span class="map-key__them"><i class="dot dot--them"></i>challenger</span>{/if}
      <span><i class="dot dot--out"></i>out of guesses</span>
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
    letter-spacing: 0.08em;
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
  /* The map: hints across, mistakes up the left margin. */
  .map {
    display: grid;
    gap: 3px;
    margin-top: 0.75rem;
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
    position: relative;
    display: block;
    padding: 0.24rem 0.26rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease),
      border-color var(--dur-fast) var(--ease);
  }
  .cell:hover {
    background: var(--surface-2);
  }
  /* Your cell: a dashed accent edge. The challenger's cell: dotted. The tapped
     cell: a solid ring. A cell can be both yours and the challenger's. */
  .cell--you {
    border-color: var(--accent);
    border-style: dashed;
  }
  .cell--them {
    border-color: var(--challenger);
    border-style: dotted;
  }
  .cell--you.cell--them {
    border-style: dashed;
  }
  .cell--sel {
    border-color: var(--accent);
    border-style: solid;
    box-shadow: 0 0 0 2px var(--accent-soft);
  }
  .cell--sel.cell--them {
    border-color: var(--challenger);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--challenger) 28%, transparent);
  }
  .cell--zero {
    opacity: 0.7;
  }
  .unit {
    display: flex;
    width: 100%;
    align-items: flex-end;
    gap: 1px;
    height: var(--mark-h);
    border-bottom: 1px solid var(--line);
  }
  .unit__col {
    position: relative;
    flex: 1;
    height: 100%;
    border-radius: 2px;
    background: color-mix(in srgb, var(--fg) 5%, transparent);
  }
  .unit__bar {
    position: absolute;
    bottom: 0;
    left: 50%;
    width: var(--mark-dot);
    border-radius: 999px;
    background: var(--accent);
    transform: translateX(-50%);
  }
  .unit__bar--out {
    background: transparent;
    border: 1.5px solid var(--bad-fg);
  }
  .dot {
    display: inline-block;
    width: var(--mark-dot);
    height: var(--mark-dot);
    border-radius: 50%;
    background: var(--accent);
  }
  .unit__col .dot {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
  }
  .dot--out {
    background: transparent;
    border: 1.5px solid var(--bad-fg);
  }
  /* Both the dark "you" dot and the challenger dot carry a page-coloured
     halo, so each reads against the blue crowd dots. */
  .dot--me {
    z-index: 2;
    background: var(--fg);
    box-shadow: 0 0 0 1px var(--bg);
  }
  /* A filled challenger-coloured dot with a page-coloured halo, so it reads
     against the blue crowd dots and the dark "you" dot. */
  .dot--them {
    z-index: 3;
    background: var(--challenger);
    box-shadow: 0 0 0 1px var(--bg);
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
  .map-readout__them b {
    color: var(--challenger);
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
  .map-key__them {
    color: var(--challenger);
  }
</style>
