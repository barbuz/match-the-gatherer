<script>
  /** Emoji-bar share summary + copy to clipboard (spec §11). */
  import { formatShareText, shareSummary } from '../game/scoring.js';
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
  $: shareHeader =
    shareMode === 'challenge' && challengeUrl
      ? {
          title: summary.title,
          url: challengeUrl,
          linkText: challengeCta(challengeResult),
        }
      : {
          title: summary.title,
          url: shareMode === 'normal' ? summary.url : '',
          linkText: null,
        };
  // The copied text and the rendered header come from the same summary, so the
  // selected link is the only difference between the three modes.
  $: shareText = formatShareText(
    { ...summary, ...shareHeader },
    { includeLink: Boolean(shareHeader.url) },
  );

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
  }

  async function copy() {
    await copyText(shareText);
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
    {#each summary.rows as row}
      <p class="share-row">{row}</p>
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
    gap: 0.2rem;
    text-align: left;
  }
  .share-row {
    margin: 0;
    font-size: 0.95rem;
    line-height: 1.3;
    white-space: nowrap;
  }
  .share-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    margin-top: 0.4rem;
  }
  .share-mode {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.8rem;
  }
  .share-mode select {
    padding: 0.3rem 0.45rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .copy {
    padding: 0.4rem 1rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--accent);
    color: var(--accent-ink);
    cursor: pointer;
  }
</style>
