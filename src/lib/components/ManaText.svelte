<script>
  /**
   * Render a value with its `{…}` mana symbols as Scryfall images, leaving any
   * surrounding text untouched. Falls back to the literal value when the
   * symbol map has not loaded or the value has no known symbols.
   */
  import { manaTextParts, symbols } from '../api/symbology.js';

  export let text = '';

  let parts = null;

  $: {
    // `$symbols` is the reactivity anchor: when the map finishes downloading,
    // mixed oracle text re-renders with images without a parent re-render.
    $symbols;
    parts = manaTextParts(text);
  }
</script>

{#if parts}
  {#each parts as part, i (i)}
    {#if part.token}
      <img class="mana-img" src={part.uri} alt={part.token} title={part.token} loading="lazy" />
    {:else}{part.text}{/if}
  {/each}
{:else}{text}{/if}

<style>
  .mana-img {
    width: 1em;
    height: 1em;
    display: inline-block;
    vertical-align: -0.15em;
  }
</style>
