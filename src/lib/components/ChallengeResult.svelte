<script>
  /** Endgame head-to-head against the challenger. */
  import { levelLabel } from '../game/scoring.js';

  export let challenge = null;
  export let player = null;
  export let comparison = null;

  const VERDICTS = {
    player: 'You beat the challenger.',
    challenger: 'The challenger beat you.',
    tie: 'Dead heat.',
    mixed: 'No clear winner.',
  };
  $: verdict = comparison ? (VERDICTS[comparison.winner] ?? '') : '';
  $: axes = comparison?.axes ?? {};
  $: bothLost = challenge?.outcome === 'l' && player?.outcome === 'l';
  $: oneSolved = comparison?.oneSolved ?? false;

  function edgeLabel(edge) {
    return edge === 'player' ? 'You' : edge === 'challenger' ? 'Challenger' : edge === 'tie' ? 'Tie' : '—';
  }
  $: guessRows = (() => {
    if (!challenge || !player) return [];
    const count = Math.max(challenge.guesses, player.guesses);
    return Array.from({ length: count }, (_, index) => ({
      index,
      you: cellFor(player, index),
      them: cellFor(challenge, index),
    }));
  })();

  function displayGuesses(result) {
    if (!result) return '—';
    return result.outcome === 'w' ? String(result.guesses) : 'Out';
  }

  function displayBest(result) {
    if (!result) return '—';
    return levelLabel(result.bestLevel);
  }

  function cellFor(result, index) {
    if (!result || index >= result.guesses) return null;
    const count = result.counts?.[index];
    return {
      level: levelLabel(result.levels[index]),
      count: count == null ? '—' : count.toLocaleString(),
      hint: result.hints.includes(index),
      mistake: result.mistakes.includes(index),
    };
  }
</script>

{#if challenge && player && comparison}
  <section class="challenge-result" aria-labelledby="challenge-result-title">
    <h3 id="challenge-result-title">Challenge result</h3>
    <p class="verdict">{verdict}</p>
    <p class="reason">{comparison.reason}</p>

    <table class="metrics">
      <thead>
        <tr><th></th><th>You</th><th class="them">Challenger</th><th>Edge</th></tr>
      </thead>
      <tbody>
        <tr>
          <td>Guesses</td>
          <td class:better={axes.guesses === 'player'}>{displayGuesses(player)}</td>
          <td class="them" class:better={axes.guesses === 'challenger'}>{displayGuesses(challenge)}</td>
          <td class="edge" class:edge--player={axes.guesses === 'player'} class:edge--challenger={axes.guesses === 'challenger'}>
            {edgeLabel(axes.guesses)}
          </td>
        </tr>
        {#if bothLost}
          <tr>
            <td>Best match</td>
            <td class:better={axes.bestMatch === 'player'}>{displayBest(player)}</td>
            <td class="them" class:better={axes.bestMatch === 'challenger'}>{displayBest(challenge)}</td>
            <td
              class="edge"
              class:edge--player={axes.bestMatch === 'player'}
              class:edge--challenger={axes.bestMatch === 'challenger'}
            >
              {edgeLabel(axes.bestMatch)}
            </td>
          </tr>
        {/if}
        <tr>
          <td>Hints</td>
          <td class:better={axes.hints === 'player'}>{player.hints.length}</td>
          <td class="them" class:better={axes.hints === 'challenger'}>{challenge.hints.length}</td>
          <td class="edge" class:edge--player={axes.hints === 'player'} class:edge--challenger={axes.hints === 'challenger'}>
            {edgeLabel(axes.hints)}
          </td>
        </tr>
        <tr>
          <td>Mistakes</td>
          <td class:better={axes.mistakes === 'player'}>{player.mistakes.length}</td>
          <td class="them" class:better={axes.mistakes === 'challenger'}>{challenge.mistakes.length}</td>
          <td class="edge" class:edge--player={axes.mistakes === 'player'} class:edge--challenger={axes.mistakes === 'challenger'}>
            {edgeLabel(axes.mistakes)}
          </td>
        </tr>
      </tbody>
    </table>
    <p class="axis-note">
      {#if oneSolved}
        A solve beats running out of guesses, regardless of hints or mistakes.
      {:else if bothLost}
        Guesses, hints and mistakes are scored independently; when both ran out, best match breaks
        the tied guesses axis.
      {:else}
        Guesses, hints and mistakes are scored independently.
      {/if}
    </p>

    <details class="guess-details">
      <summary>Guess by guess</summary>
      <table class="guesses">
        <thead>
          <tr><th>#</th><th>You</th><th class="them">Challenger</th></tr>
        </thead>
        <tbody>
          {#each guessRows as row (row.index)}
            <tr>
              <td>{row.index + 1}</td>
              <td>
                {#if row.you}
                  {row.you.level} · {row.you.count} left
                  {#if row.you.hint}<span class="badge">hint</span>{/if}
                  {#if row.you.mistake}<span class="badge badge--warn">mistake</span>{/if}
                {:else}
                  <span class="empty">—</span>
                {/if}
              </td>
              <td>
                {#if row.them}
                  {row.them.level} · {row.them.count} left
                  {#if row.them.hint}<span class="badge">hint</span>{/if}
                  {#if row.them.mistake}<span class="badge badge--warn">mistake</span>{/if}
                {:else}
                  <span class="empty">—</span>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </details>
  </section>
{/if}

<style>
  .challenge-result {
    margin: 1rem 0;
    text-align: left;
  }
  .challenge-result h3 {
    margin: 0 0 0.35rem;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted);
    padding-bottom: 0.35rem;
    border-bottom: 1px solid var(--line);
  }
  .verdict {
    margin: 0.45rem 0 0;
    font-weight: 700;
  }
  .reason {
    margin: 0.15rem 0 0.6rem;
    color: var(--muted);
    font-size: 0.8rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: 0.2rem 0.3rem;
    text-align: left;
    border-bottom: 1px solid var(--line);
    vertical-align: top;
  }
  th {
    color: var(--muted);
    font-weight: 600;
  }
  th.them {
    color: var(--challenger);
  }
  td:first-child,
  th:first-child {
    color: var(--muted);
  }
  td.better {
    font-weight: 700;
  }
  .edge {
    white-space: nowrap;
    color: var(--muted);
  }
  .edge--player {
    color: var(--accent);
    font-weight: 600;
  }
  .edge--challenger {
    color: var(--challenger);
    font-weight: 600;
  }
  .axis-note {
    margin: 0.35rem 0 0;
    color: var(--muted);
    font-size: 0.66rem;
  }
  .guess-details {
    margin-top: 0.7rem;
  }
  .guess-details summary {
    cursor: pointer;
    color: var(--accent);
    font-family: var(--font-mono);
    font-size: 0.66rem;
  }
  .guesses {
    margin-top: 0.35rem;
  }
  .badge {
    display: inline-block;
    margin-left: 0.25rem;
    padding: 0 0.25rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    color: var(--muted);
    font-size: 0.56rem;
    line-height: 1.3;
  }
  .badge--warn {
    border-color: var(--warn-fg);
    color: var(--warn-fg);
  }
  .empty {
    color: var(--muted);
  }
</style>
