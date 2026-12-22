<script>
  /** Six-block heat meter shown in each guess's feedback header. */
  import { MATCH_LEVELS, levelDescription, levelLabel } from '../game/scoring.js';

  export let level = 1;

  $: safe = Math.max(0, Math.min(MATCH_LEVELS, Number(level) || 0));
  $: label = levelLabel(safe);
  $: title = `${label} — ${levelDescription(safe)}`;
</script>

<span class="match-meter" role="img" aria-label={title} {title}>
  <span class="blocks" aria-hidden="true">
    {#each Array.from({ length: MATCH_LEVELS }, (_, i) => i) as i (i)}
      <span
        class="block"
        class:on={i < safe}
        style={i < safe ? `opacity:${0.45 + (0.55 * i) / (MATCH_LEVELS - 1)}` : ''}
      ></span>
    {/each}
  </span>
  <span class="level-text" aria-hidden="true">{label}</span>
</span>

<style>
  .match-meter {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .blocks {
    display: inline-flex;
    gap: 3px;
  }
  .block {
    width: 6px;
    height: 11px;
    border: 1px solid var(--line);
    border-radius: 3px;
    background: transparent;
  }
  .block.on {
    border-color: var(--accent);
    background: var(--accent);
  }
  .level-text {
    color: var(--fg);
  }
</style>
