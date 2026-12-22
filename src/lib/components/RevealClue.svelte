<script>
  /**
   * The day's pre-revealed clue (spec §3, backend spec §3.7), shown above the
   * guess input for the whole daily game: one type-line word, keyword or text
   * word.
   *
   * It is a real clue, not decoration — the Hint link and the match count
   * include it, and a guess that lacks it counts as a mistake (see
   * `game/reveal.js`, `game/consistency.js`).
   */
  import { revealParts } from '../game/reveal.js';
  import ManaText from './ManaText.svelte';

  /** `{ property, value }` from the daily answer, or null when none is present. */
  export let reveal = null;

  $: parts = revealParts(reveal);
</script>

{#if parts}
  <div class="reveal" role="note">
    <p class="text">
      {parts.lead}{#if parts.article}{' '}{parts.article}{/if}{' '}<strong class="word"><ManaText text={parts.value} /></strong>{parts.suffix}
    </p>
  </div>
{/if}

<style>
  .reveal {
    margin: 0.25rem 0 1rem;
    text-align: center;
  }
  .text {
    margin: 0;
    font-size: 1.12rem;
    line-height: 1.4;
  }
  .word {
    color: var(--accent);
    font-weight: 700;
    font-size: 1.16em;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent) 35%, transparent);
    text-underline-offset: 0.18em;
  }
  .word :global(.mana-img) {
    width: 1.15em;
    height: 1.15em;
    display: inline-block;
    vertical-align: -0.15em;
  }
</style>
