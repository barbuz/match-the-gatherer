<script>
  /** Endgame result: washed bright on-screen bars plus copy-to-clipboard share text (spec §11). */
  import { formatShareText, shareSummary, SHARE_BLOCKS } from '../game/scoring.js';
  import { bandColor } from '../game/countColors.js';
  import { buildChallengeUrl, challengeCta } from '../game/challenge.js';
  import { readShareMode, writeShareMode } from '../storage/sharePreference.js';

  export let guesses = []; // [{ card, results }]
  export let dayKey = '';
  export let label = '';
  export let hintsUsed = [];
  export let targetCard = null;
  export let hintCounts = {};
  /** Pre-known clues (the day's revealed fact), so the row markers agree with
   * the board's mistake flags. See `game/reveal.js`. */
  export let baseHints = [];
  /** Still-matching count after the final guess (1 on a win), scored from the
   * hint set built from every guess; overrides the last row's stored count so
   * the summary reflects the fully-constrained search. */
  export let revealCount = null;
  /** Concluded result used to build the challenge link. */
  export let challengeResult = null;
  /** True when this player arrived from someone else's challenge. */
  export let challengeActive = false;

  let copied = false;
  /** Bright band colour washed 80% toward the page (20% colour), so the compact
   * result rows stay quiet while still using the same palette as the hint bar. */
  const rowTint = (band) =>
    band == null
      ? 'var(--muted)'
      : `color-mix(in srgb, ${bandColor(band)} 20%, var(--bg))`;
  /** The filled-block count is the match level; the tint is the count band, so
   * spell the raw count out for colour-blind readers. */
  const rowTitle = (block) =>
    `Match level ${block.level} of ${SHARE_BLOCKS}${
      block.count != null ? ` · ${block.count} ${block.count === 1 ? 'card' : 'cards'} left` : ''
    }`;
  /** No link, the normal app link, or the challenge link. Persisted across
   * games; a fresh install defaults to the challenge link when this player
   * arrived from someone else's challenge. */
  let shareMode = readShareMode(challengeActive ? 'challenge' : 'normal');

  $: writeShareMode(shareMode);
  // A challenge link needs a concluded result; fall back if it is unavailable.
  $: if (shareMode === 'challenge' && !challengeUrl) shareMode = 'normal';

  $: url = typeof location !== 'undefined' ? location.origin + location.pathname : '';
  // The last row ends the game, so its count is the fully-constrained one.
  $: finalCounts =
    revealCount != null && guesses.length > 0
      ? { ...hintCounts, [guesses.length - 1]: revealCount }
      : hintCounts;
  $: summary = shareSummary({
    dayKey: dayKey || label,
    guesses,
    url,
    hintsUsed,
    targetCard,
    hintCounts: finalCounts,
    baseHints,
  });
  $: challengeUrl =
    challengeResult && typeof location !== 'undefined'
      ? buildChallengeUrl(location.href.split('#')[0], challengeResult)
      : '';
  $: challengeLink = shareMode === 'challenge' && challengeUrl ? challengeUrl : '';
  $: shareHeader = {
    title: summary.title,
    url: challengeLink || (shareMode === 'normal' ? summary.url : ''),
    linkText: challengeLink ? challengeCta(challengeResult) : null,
  };
  // The copied text and the rendered header come from the same summary, so the
  // selected link is the only difference between the three modes.
  $: shareText = formatShareText(
    { ...summary, ...shareHeader },
    { includeLink: Boolean(shareHeader.url) },
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<div class="share">
  <p class="share-header">
    {#if shareHeader.linkText && shareHeader.url}
      <span class="share-title">{shareHeader.title}</span>
      <a class="share-cta" href={shareHeader.url}>{shareHeader.linkText}</a>
    {:else if shareHeader.url}
      <a href={shareHeader.url}>{shareHeader.title}</a>
    {:else}
      {shareHeader.title}
    {/if}
  </p>
  <div class="share-rows" aria-label="Share result">
    {#each summary.blocks as block}
      <p class="share-row" title={rowTitle(block)}>
        <span class="bar" aria-hidden="true">
          {#each Array.from({ length: SHARE_BLOCKS }, (_, i) => i) as i (i)}
            <span
              class="cell"
              class:on={i < block.level}
              style={i < block.level ? `--c: ${rowTint(block.band)}` : ''}
            ></span>
          {/each}
        </span>
        {#if block.mistake}
          <span class="mark mark--warn" role="img" aria-label="Contradicted an earlier clue" title="Contradicted an earlier clue">⚠</span>
        {/if}
        {#if block.hint}
          <span class="mark" role="img" aria-label="Hint used" title="Hint used">🔮</span>
        {/if}
      </p>
    {/each}
  </div>
  <div class="share-actions">
    <label class="share-mode">
      <span>Link</span>
      <select bind:value={shareMode} aria-label="Link to include">
        <option value="none">No link</option>
        <option value="normal">Normal link</option>
        {#if challengeUrl}<option value="challenge">Challenge link</option>{/if}
      </select>
    </label>
    <button class="copy" on:click={copy}>{copied ? '✓ Copied' : 'Copy result'}</button>
  </div>
</div>

<style>
  .share {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.35rem;
    margin: 1rem 0;
    text-align: center;
  }
  .share-header {
    margin: 0 0 0.15rem;
    font-size: 0.9rem;
  }
  .share-header a {
    color: var(--accent);
  }
  .share-title,
  .share-cta {
    display: block;
  }
  .share-cta {
    margin-top: 0.1rem;
  }
  /* Rows are left-aligned inside a block that is itself centered, so a row with a
     hint marker does not sit off-centre from the bars above it. */
  .share-rows {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    text-align: left;
  }
  .share-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    line-height: 1;
  }
  .bar {
    display: inline-flex;
    gap: 2px;
  }
  .cell {
    width: 0.72rem;
    height: 0.72rem;
    border: 1px solid var(--line);
    border-radius: 2px;
    background: var(--surface-2);
  }
  .cell.on {
    border-color: transparent;
    background: var(--c);
  }
  .mark {
    font-size: 0.7rem;
    line-height: 1;
  }
  .mark--warn {
    color: var(--warn-fg);
  }
  .share-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    margin-top: 0.55rem;
  }
  .share-mode {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--muted);
    font-size: 0.8rem;
  }
  .share-mode select {
    padding: 0.32rem 0.5rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .copy {
    padding: 0.45rem 1.05rem;
    border-radius: var(--radius-control);
    border: 1px solid transparent;
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: 600;
    cursor: pointer;
  }
  .copy:hover {
    filter: brightness(1.06);
  }
</style>
