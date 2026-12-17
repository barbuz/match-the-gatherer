<script>
  import { APP_VERSION } from '../version.js';
  import { FEEDBACK_URL, writeFeedbackAttachment } from '../feedback.js';
  import BARBUZ_LOCKUP from './barbuz-lockup.svg?raw';

  const SITE = 'https://barbuz.github.io';
  const REPO = 'https://github.com/barbuz/match-the-gatherer';
  const TIP = 'https://donate.stripe.com/9B6eVd1madcF8Dt8yp1gs00';

  // The log write is async (IndexedDB), so the link waits for it before going.
  async function handleFeedback(event) {
    event.preventDefault();
    await writeFeedbackAttachment();
    window.location.href = FEEDBACK_URL;
  }
</script>

<footer class="foot">
  <p class="foot__links">
    <a class="foot__brand" href={SITE} target="_blank" rel="noopener" aria-label="made by barbuz">
      <span>made by</span>
      <span class="foot__lockup" aria-hidden="true">{@html BARBUZ_LOCKUP}</span>
    </a>
    <span aria-hidden="true">·</span>
    <a href={REPO} target="_blank" rel="noopener">source ↗</a>
    <span aria-hidden="true">·</span>
    <a href={TIP} target="_blank" rel="noopener">leave a tip ↗</a>
    <span aria-hidden="true">·</span>
    <a href={FEEDBACK_URL} on:click={handleFeedback}>feedback ↗</a>
  </p>
  <p class="foot__ver">v{APP_VERSION}</p>
</footer>

<style>
  .foot {
    margin-top: 2rem;
    padding: 1.1rem 1rem 1.25rem;
    border-top: 1px solid var(--border);
    text-align: center;
  }
  .foot__links {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: baseline;
    gap: 0.45rem;
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    color: var(--muted);
  }
  .foot__links a {
    color: var(--muted);
    text-decoration: none;
  }
  .foot__links a:hover {
    color: var(--accent);
  }

  .foot__brand {
    display: inline-flex;
    align-items: baseline;
    gap: 0.45rem;
  }

  .foot__lockup {
    display: inline-flex;
    align-items: center;
    color: var(--text);
  }

  .foot__lockup :global(svg) {
    display: block;
    width: auto;
    height: 20px;
    transform: translateY(calc(20px * 0.0686));
  }

  .foot__brand:hover .foot__lockup {
    color: var(--accent);
  }
  .foot__ver {
    margin: 0.4rem 0 0;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    color: var(--muted);
    opacity: 0.7;
  }
</style>
