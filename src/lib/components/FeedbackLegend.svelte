<script>
  const items = [
    { label: 'Match', cls: 'correct', detail: 'The value matches the target.' },
    { label: 'Miss', cls: 'wrong', detail: 'The value is not on the target.' },
    {
      label: 'Mistake',
      cls: 'wrong mistake',
      detail: 'The value contradicts a clue from an earlier guess.',
    },
    {
      label: 'Clue',
      cls: 'missing',
      detail: 'A value an earlier clue established that this guess lacks.',
    },
    {
      label: 'Count',
      cls: 'count',
      detail: 'How many of the guessed values are on the target — not which ones.',
    },
  ];

  let detail = '';
</script>

<div class="legend" role="group" aria-label="Feedback tag key">
  <span class="mono-label">Tag key</span>
  <div class="legend-items">
    {#each items as item (item.label)}
      <button
        type="button"
        class="legend-item"
        title={item.detail}
        aria-label={`${item.label}: ${item.detail}`}
        on:click={() => (detail = item.detail)}
      >
        <span class="val {item.cls} legend-swatch" aria-hidden="true"></span>
        <span>{item.label}</span>
      </button>
    {/each}
  </div>
  <p class="legend-detail" aria-live="polite">{detail || 'Tap a tag for details.'}</p>
</div>

<style>
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.7rem;
    margin: 0.55rem 0 0;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-card);
    background: var(--surface);
  }
  .legend-items {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.7rem;
  }
  .legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    cursor: pointer;
  }
  .legend-item:hover {
    color: var(--fg);
  }
  .legend-item .legend-swatch {
    flex: none;
    width: 1.05rem;
    height: 0.8rem;
    padding: 0;
    border-radius: 0.25rem;
  }
  .legend-detail {
    flex-basis: 100%;
    min-height: 1em;
    margin: 0;
    color: var(--muted);
    font-size: 0.66rem;
    line-height: 1.4;
  }
</style>
