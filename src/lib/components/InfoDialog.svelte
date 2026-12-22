<script>
  /**
   * Info modal: how-to-play guide (spec §8 style) + the Fan Content
   * Policy disclaimer and Scryfall attribution, shown at the bottom of the
   * panel. Opens from the ⓘ button next to the theme toggle.
   */
  import { onMount, onDestroy } from 'svelte';
  import { FEEDBACK_NOTE_URL } from '../feedback.js';

  let open = false;
  let visible = false;
  let dialogEl;

  function openModal() {
    open = true;
    visible = false;
    requestAnimationFrame(() => {
      // Always start at the top: a reopened dialog can otherwise keep the
      // scroll position from the last time it was shown.
      if (dialogEl) dialogEl.scrollTop = 0;
      visible = true;
    });
  }

  function closeModal() {
    visible = false;
    setTimeout(() => (open = false), 150);
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && open) closeModal();
  }

  onMount(() => document.addEventListener('keydown', onKeydown));
  onDestroy(() => document.removeEventListener('keydown', onKeydown));
</script>

<button class="info-btn" on:click={openModal} title="How to play" aria-label="How to play" aria-expanded={open}>
  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
</button>

{#if open}
  <div
    class="backdrop"
    class:visible
    on:click|self={closeModal}
    on:keydown={onKeydown}
  >
    <div class="dialog" bind:this={dialogEl} role="dialog" aria-modal="true" aria-labelledby="info-title" aria-describedby="info-desc">
      <button class="close-btn" on:click={closeModal} aria-label="Close" title="Close (Esc)">×</button>

      <h2 id="info-title">How to play</h2>
      <p id="info-desc" class="lede">
        Guess the same daily Magic: The Gathering card as the whole world, in up to 6 tries. The
        daily card is served by the game's server, so everyone gets the same puzzle, and a new one
        arrives each day at midnight UTC.
      </p>

      <ol class="steps">
        <li>
          <strong>Start from the daily clue.</strong> Every day begins with one fact about the target
          already revealed — a type-line word, keyword or text word, e.g.
          <em>“Today we are guessing a Kithkin”</em> or <em>“a card with Flying”</em>. It is a real
          clue: the Hint search counts it, and a guess that lacks it goes against what you were told.
        </li>
        <li>
          <strong>Make a guess.</strong> Type a card name and pick it from the autocomplete list. Cards
          already guessed are removed from the list. You can guess any card you want, but <em>only vintage-legal cards will ever 
          be picked as the day's target</em>.
        </li>
        <li>
          <strong>Read the feedback.</strong> Every property of your guess is compared against the target:
          a filled green tag matches the target, an empty dashed tag is not on the target, and a filled amber
          tag with a solid frame is a value that broke an earlier clue. A clue value your guess lacks appears
          as an amber dashed tag at the end of the row, and a <strong>mistake</strong> pill sits under the
          card name. The six-block heat meter runs
          from <strong>Cold</strong> to <strong>Matched</strong>
          (<strong>Cold</strong> → <strong>Cool</strong> → <strong>Warm</strong> → <strong>Hot</strong> →
          <strong>Blazing</strong> → <strong>Matched</strong>); more filled blocks means closer, and
          <strong>Matched</strong> is the actual card.

          <ul class="props">
            <li>Mana cost and mana value (MV)</li>
            <li>Colors</li>
            <li>Type line — supertypes, types, and subtypes</li>
            <li>Power/toughness (creatures), loyalty (planeswalkers), defense (battles)</li>
            <li>Layout (e.g. double-faced)</li>
            <li>First release date (showing also if it's older or newer)</li>
            <li>Rarity (common, uncommon, rare, mythic, special, bonus)</li>
            <li>Keywords appearing on the card's text (only shown when your guess has any)</li>
          </ul>
        </li>
        <li>
          <strong>Narrow it down.</strong> The cards are laid out oldest-to-newest by first printing, with
          dividers showing what's older than, same day as, or newer than the target. Press <strong>Hint</strong> to
          open a Scryfall search for every card still matching everything you've learned so far — the bar
          beneath it shows how many cards are still in contention, shading from a strong blue when only a
          few remain to a quiet grey as the field widens. The same shading marks each guess's row
          in the end-of-game summary.

        </li>
        <li>
          <strong>Win, or reveal.</strong> Find the card in 6 tries to win; otherwise the target is revealed. At the end,
          you can share your score as an emoji bar graph.

        </li>
        <li>
          <strong>Mind your earlier clues.</strong> A guess that goes against something you already learned — it has a
          property you were told the target <em>doesn't</em> have, or it's missing one you were told it <em>does</em> —
          gets a dashed amber rail on that property row and a <strong>mistake</strong> pill under the card name, and counts
          as a mistake. The summary tells you how many you made.

        </li>
      </ol>

      <h3>Stats & privacy</h3>
      <p>
        Daily games are tracked locally in your browser (games played, won, win rate), and you can
        close the tab any time and come back to the game later in the day. When a daily game ends, an
        anonymous result (win/loss, guess count, hints used) is sent to the server so you can see how
        the world did. A random ID is generated fresh each UTC day and sent only so the server doesn't
        count the same result twice; it isn't used for ads or to follow you across days. No account,
        and no personal data beyond that short-lived random ID.
      </p>

      <h3>Tell me something</h3>
      <p>
        A board that misbehaves has <strong>report a bug</strong> in the footer, which sends
        the day's game with it. For anything else — a rule that reads wrong, a feature you
        would use — <a href={FEEDBACK_NOTE_URL}>send feedback</a>.
      </p>

      <div class="disclaimer" aria-label="Disclaimer and attribution">
        <p>
          match the gatherer is unofficial Fan Content permitted under the Fan Content Policy. Not
          approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the
          Coast. ©Wizards of the Coast LLC.
        </p>
        <p>
          Card data, images, and the mana symbols are provided by <a href="https://scryfall.com" target="_blank" rel="noopener noreferrer">Scryfall</a>.
          This project is not affiliated with or endorsed by Scryfall or Wizards of the Coast.
        </p>
      </div>
    </div>
  </div>
{/if}

<style>
  .info-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: none;
    color: var(--fg);
    cursor: pointer;
    font-size: 1rem;
  }
  .info-btn:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.55);
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .backdrop.visible {
    opacity: 1;
  }
  .dialog {
    position: relative;
    border: 1px solid var(--line);
    box-shadow: var(--shadow);
    max-width: 32rem;
    width: 100%;
    max-height: 85vh;
    overflow-y: auto;
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 1.35rem 1.5rem;
    transform: translateY(8px) scale(0.98);
    transition: transform 0.15s ease;
  }
  .backdrop.visible .dialog {
    transform: none;
  }
  .close-btn {
    position: absolute;
    top: 0.6rem;
    right: 0.6rem;
    width: 2rem;
    height: 2rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    color: var(--fg);
    cursor: pointer;
    font-size: 1.1rem;
    line-height: 1;
  }
  .close-btn:hover {
    background: var(--accent-soft);
  }
  h2 {
    margin: 0 0 0.4rem;
  }
  h3 {
    margin: 1.1rem 0 0.4rem;
    font-size: 0.95rem;
  }
  .lede {
    margin-top: 0;
    color: var(--muted);
  }
  .steps {
    margin: 0.5rem 0 0;
    padding-left: 1.3rem;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    font-size: 0.92rem;
  }
  .props {
    margin: 0.4rem 0 0;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .disclaimer {
    margin-top: 1.2rem;
    padding: 0.7rem 0.9rem;
    border-top: 1px solid var(--border);
    font-size: 0.72rem;
    color: var(--muted);
  }
  .disclaimer p {
    margin: 0.3rem 0;
  }
  .disclaimer a {
    color: var(--accent);
  }
</style>
