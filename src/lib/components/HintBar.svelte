<script>
  /**
   * Horizontal gradient bar under the Hint button showing how many cards still
   * match the gathered hints. The bar is drawn high → low on a log scale:
   * `MAX_COUNT` at the left, 1 at the right (see `game/countColors.js`). It
   * carries the bright emoji band colours, so the 50% page-background wash over
   * the wide, high-count end is what keeps the field quiet: the pointer travels
   * from a washed wide end into the clear, bright low-count end. A pointer
   * carrying the count slides to the matching position, and the number visibly
   * counts up or down.
   */
  import { onDestroy } from 'svelte';
  import { barPosition, countColor, gradientStops } from '../game/countColors.js';
  import { remainingWeight } from '../game/remaining.js';

  /** Latest still-matching count, or null while it is still resolving. */
  export let count = null;
  /** Starting value shown before any guess (the local card-name count). */
  export let initialCount = null;
  /** True while a Scryfall count query is in flight (shows the spinner). */
  export let pending = false;
  /** Guesses still available; null hides the line. */
  export let guessesLeft = null;
  /** Total guess budget, used to scale the remaining-count emphasis. */
  export let maxGuesses = null;
  /** Challenger's marker: { count, index, finished } or null. */
  export let ghost = null;

  // Gradient stops are static for a given scale; compute once. The bar runs
  // high → low, so the low-count blue lands at the right. The bright bands are
  // deliberate: the wash does the quieting, so muting the bands as well would
  // double up.
  const stops = gradientStops();
  const gradient = `linear-gradient(270deg, ${stops
    .map(([c, p]) => `${c} ${(p * 100).toFixed(2)}%`)
    .join(', ')})`;

  // The target value: the latest count, or — while it resolves — the previous
  // one, so we never flash "???" once we have a number. Before the first count
  // it starts from the local name-list size.
  let target = null;
  $: if (count != null) {
    target = count;
  } else if (target == null && initialCount != null) {
    target = initialCount;
  }

  // The number actually painted, animated towards `target`. Drives both the
  // digits and the pointer so the two stay in lockstep.
  let animated = null;
  let shown = 0;
  let pos = 0;
  let ready = false;
  // The challenger's marker follows the same 700 ms ease-out as the player's
  // number, so the two markers move together instead of one snapping.
  let ghostTarget = null;
  let ghostAnimated = null;
  let ghostShown = null;

  const playerAnimation = animation((value) => {
    animated = value;
    shown = value;
  });
  const ghostAnimation = animation((value) => {
    ghostAnimated = value;
    ghostShown = value;
  });

  // Restart the count animation whenever the target changes.
  $: if (target != null) {
    ready = true;
    animateTo(target);
  }
  $: if (ghost?.count != null && ghost.count !== ghostTarget) {
    ghostTarget = ghost.count;
    animateGhostTo(ghost.count);
  } else if (ghost?.count == null) {
    resetGhost();
  }

  // Slide the pointer proportionally to the animated value so its movement and
  // the digits stay in lockstep (the caret follows the number, not a jump).
  // `barPosition` mirrors the scale: the pointer starts at the high-count left
  // and travels right as the count falls.
  $: if (ready) pos = barPosition(shown);
  $: ghostPos = ghostShown != null ? barPosition(ghostShown) : null;

  function animation(set) {
    let id = null;
    return {
      run(from, to) {
        if (id) cancelAnimationFrame(id);
        const start = performance.now();
        const step = (now) => {
          if (from === to) {
            set(to);
            id = null;
            return;
          }
          const t = Math.min(1, (now - start) / 700);
          const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
          set(t === 1 ? to : Math.round(from + (to - from) * eased));
          id = t < 1 ? requestAnimationFrame(step) : null;
        };
        // Paint the starting value immediately (no flash of 0), then ease.
        set(from);
        id = requestAnimationFrame(step);
      },
      stop() {
        if (id) cancelAnimationFrame(id);
        id = null;
      },
    };
  }

  function animateTo(to) {
    playerAnimation.run(animated ?? to, to);
  }

  function animateGhostTo(to) {
    ghostAnimation.run(ghostAnimated ?? to, to);
  }

  function resetGhost() {
    ghostAnimation.stop();
    ghostTarget = null;
    ghostAnimated = null;
    ghostShown = null;
  }

  onDestroy(() => {
    playerAnimation.stop();
    ghostAnimation.stop();
  });

  $: value = ready ? shown.toLocaleString() : '…';
  $: valueColor = ready ? countColor(shown) : 'var(--muted)';
  $: ghostWhen = ghost
    ? ghost.index < 0
      ? 'at the start'
      : `after guess ${ghost.index + 1}`
    : '';
  $: ghostTitle = ghost
    ? `Challenger: ${ghost.count.toLocaleString()} possible cards ${ghostWhen}${ghost.finished ? ' (finished)' : ''}`
    : '';
</script>

<div class="hintbar-wrap">
  <div class="hintbar">
    <span class="label">Possible cards:</span>
    <div class="bar">
      <div class="track" style={`background: ${gradient}`}>
        <span class="wash" aria-hidden="true"></span>
      </div>
      {#if ghostPos != null}
        <div
          class="ghost"
          class:ghost--finished={ghost.finished}
          style={`left: ${(ghostPos * 100).toFixed(3)}%`}
          role="img"
          title={ghostTitle}
          aria-label={ghostTitle}
        >
          <span class="ghost__caret" aria-hidden="true"></span>
        </div>
      {/if}
      {#if ready}
        <div
          class="pointer"
          class:pointer--edge-left={pos < 0.1}
          class:pointer--edge-right={pos > 0.9}
          style={`left: ${(pos * 100).toFixed(3)}%`}
          title={`${shown.toLocaleString()} matching cards`}
        >
          <span class="caret" aria-hidden="true"></span>
          <span class="value" style={`color: ${valueColor}`}>
            {value}
            {#if pending}
              <span class="spinner" role="status" aria-label="counting"></span>
            {/if}
          </span>
        </div>
      {:else}
        <span class="value pending">
          <span class="spinner" role="status" aria-label="loading"></span>
        </span>
      {/if}
    </div>
  </div>
  {#if ghostPos != null}
    <p class="legend">
      <span class="legend__item"><i class="legend__caret legend__caret--you"></i>you</span>
      <span class="legend__item legend__item--challenger"
        ><i class="legend__caret legend__caret--challenger"></i>challenger</span
      >
    </p>
  {/if}
  {#if guessesLeft != null}
    <p class="remaining">
      <span
        class="remaining__count"
        style={`font-weight: ${remainingWeight(guessesLeft, maxGuesses)}`}
      >{guessesLeft}</span>
      {guessesLeft === 1 ? 'guess' : 'guesses'} left
    </p>
  {/if}
</div>

<style>
  .hintbar-wrap {
    width: 100%;
    max-width: 24rem;
    margin: 0.6rem auto 0;
  }
  .hintbar {
    display: flex;
    /* Align to the top so the label can be centred on the *track* (the bar
       itself), not on the whole widget including the number hanging below. */
    align-items: flex-start;
    gap: 0.55rem;
    width: 100%;
  }
  .remaining {
    margin: 0.35rem 0 0;
    text-align: center;
    font-size: 0.76rem;
    color: var(--muted);
  }
  .remaining__count {
    color: var(--fg);
    font-variant-numeric: tabular-nums;
  }
  .label {
    flex: 0 0 auto;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
    white-space: nowrap;
    /* Match the track's height so the text is vertically centred on the bar. */
    line-height: 0.7rem;
  }
  .bar {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    height: 2.35rem;
    overflow: visible;
  }
  .track {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 0.7rem;
    border-radius: 999px;
    border: 1px solid var(--line);
    overflow: hidden;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.18);
  }
  /* Global fade: the high-count (left) end is washed halfway back to the page
     colour, while the low-count (right) end stays clear. The hue bands remain
     readable at 50%; the pointer travels from the quiet wide end into colour. */
  .wash {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    background: linear-gradient(270deg, transparent, var(--count-wash));
  }
  .pointer {
    position: absolute;
    top: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    transform: translateX(-50%);
    /* The JS animation drives the digits; the pointer follows in step, with a
       short easing so tiny frame jitter does not read as a stutter. */
    transition: left 0.12s linear;
    white-space: nowrap;
  }
  /* Near an end the number would hang off the bar, so anchor its inner edge to
     the caret instead of centring it: at the left start the digits run right,
     at the low-count goal they run left. The caret stays on the true count. */
  .pointer--edge-left .value {
    transform: translateX(50%);
  }
  .pointer--edge-right .value {
    transform: translateX(-50%);
  }
  /* Challenger's marker: the same caret geometry, inverted upward and tucked
     inside the track. It sits under the player's downward caret so ours stays
     on top when their counts meet. Its position uses the same eased animation
     as the player's number. */
  .ghost {
    position: absolute;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    height: 0.7rem;
    transform: translateX(-50%);
    transition: left 0.12s linear;
    pointer-events: none;
  }
  .ghost__caret {
    display: block;
    width: 0;
    height: 0;
    border-left: 0.46rem solid transparent;
    border-right: 0.46rem solid transparent;
    border-bottom: 0.6rem solid var(--challenger);
    filter: drop-shadow(0 0 1px var(--bg));
  }
  .legend {
    display: flex;
    justify-content: center;
    gap: 0.75rem;
    margin: 0.3rem 0 0;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
  }
  .legend__item {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
  }
  .legend__caret {
    display: inline-block;
    width: 0;
    height: 0;
    border-left: 0.28rem solid transparent;
    border-right: 0.28rem solid transparent;
    border-top: 0.34rem solid var(--fg);
  }
  .legend__item--challenger {
    color: var(--challenger);
  }
  .legend__caret--challenger {
    border-top: 0;
    border-bottom: 0.34rem solid var(--challenger);
  }
  .caret {
    width: 0;
    height: 0;
    border-left: 0.4rem solid transparent;
    border-right: 0.4rem solid transparent;
    border-top: 0.5rem solid var(--fg);
  }
  .value {
    margin-top: 0.24rem;
    font-size: 0.84rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }
  .value.pending {
    position: absolute;
    top: 0.95rem;
    left: 50%;
    transform: translateX(-50%);
  }
  /* Small "still counting" ring shown beside the number. */
  .spinner {
    display: inline-block;
    width: 0.6rem;
    height: 0.6rem;
    margin-left: 0.3rem;
    vertical-align: -0.05em;
    border: 2px solid currentColor;
    border-top-color: transparent;
    border-radius: 50%;
    animation: hintbar-spin 0.7s linear infinite;
  }
  @keyframes hintbar-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
