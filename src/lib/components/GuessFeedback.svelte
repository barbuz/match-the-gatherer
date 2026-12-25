<script>
  /** Per-property feedback for one guess (spec §3). */
  import { manaParts, symbols } from '../api/symbology.js';
  import { scoreGuess } from '../game/scoring.js';
  import { conflictTokens } from '../game/consistency.js';
  import MatchMeter from './MatchMeter.svelte';
  import ManaText from './ManaText.svelte';

  export let entry; // { card, results }
  export let targetCard = null;
  /** Clues from earlier guesses this guess contradicts (see consistency.js). */
  export let conflicts = [];
  /** Challenge comparison for this guess index, when a challenge is active. */
  export let challengerActive = false;
  export let challengerLevel = null;
  export let challengerMistake = false;

  $: conflictRows = new Set(conflicts.map((c) => c.row).filter(Boolean));
  // The tokens/values that connect this guess to an earlier clue, per row:
  // `segments`/`mv` mark the guess's own offending values, `missing` lists the
  // clue's values the guess lacks (drawn as dashed chips).
  $: conflictMarks = conflictTokens(entry.results, conflicts);

  // A release-date clue that this guess contradicts names its bound
  // ("older than 2018-04-27"); a satisfied one stays generic.
  $: releasedBound = conflicts.find((c) => c.kind === 'excluded' && c.hint?.kind === 'released')?.hint ?? null;
  // Once an earlier guess pinned the exact date, the dashed chip says it all.
  $: exactReleaseKnown = (conflictMarks.released?.missing ?? []).some((m) => m.kind === 'released');

  // `$symbols` is just a reactivity anchor — when the map finishes downloading
  // the store updates and any already-rendered mana rows re-render as images.

  $: score = scoreGuess(entry.card, targetCard);
</script>

<div class="guess-feedback">
  <div class="card-header">
    <div class="card-heading">
      <h3 class="card-name">{entry.card.name}</h3>
      {#if conflicts.length || challengerMistake}
        <div class="card-badges">
          {#if conflicts.length}
            <span
              class="conflict-badge"
              role="img"
              aria-label="Mistake — this guess contradicts an earlier clue"
              title="This guess contradicts an earlier clue"
            >mistake</span>
          {/if}
          {#if challengerMistake}
            <span
              class="challenger-badge"
              role="img"
              aria-label="Your challenger made a mistake on this guess"
              title="Your challenger made a mistake on this guess"
            >challenger mistake</span>
          {/if}
        </div>
      {/if}
    </div>
    <div class="match-pair">
      <span class="match-side">
        <span class="match-label">you</span>
        <MatchMeter level={score.level} />
      </span>
      {#if challengerActive}
        <span class="match-side match-side--challenger">
          <span class="match-label">challenger</span>
          {#if challengerLevel != null}
            <MatchMeter level={challengerLevel} />
          {:else}
            <span class="match-none">—</span>
          {/if}
        </span>
      {/if}
    </div>
  </div>
  <div class="lines">
    {#each entry.results as r (r.key)}
      <div class="line {r.status}" class:conflict={conflictRows.has(r.key)} class:count={r.status === 'count'}>
        <span class="prop-label" class:absent={r.absentOnTarget}>{r.label}</span>
        <span class="values seg-values" class:mana={r.key === 'mana'} class:oracle={r.key === 'oracle'} class:keywords={r.key === 'keywords'} class:count-group={r.status === 'count'}>
          {#each r.segments as seg, i (i)}
            {#if seg.break}
              <span class="line-break" aria-hidden="true"></span>
            {:else if seg.dash}
              <span class="dash">—</span>
            {:else if seg.slash}
              <span class="pt-sep">/</span>
            {:else if seg.sep}
              <span class="sep">//</span>
            {:else if seg.kind === 'keyword'}
              <!-- Keyword abilities render verbatim (punctuation and parameters
                   included), never symbol-substituted, so the row reads exactly
                   as printed on the card. Only the canonical name is the
                   compared token, so the parameter stays muted. -->
              <span class="keyword">
                <span class="val keyword-name {seg.status}" class:mistake={conflictMarks[r.key]?.segments.has(i)}>{seg.nameText}</span>{#if seg.nameText.length < seg.text.length}<span class="keyword-param">{seg.text.slice(seg.nameText.length)}</span>{/if}
              </span>
            {:else if seg.kind === 'oracle'}
              <!-- One rules token = one compared chip, rendered verbatim: `{...}`
                   braces keep their printed position with no special highlight.
                   Any enclosing quotes are drawn outside the frame so the token
                   border hugs the text, not the quotes. -->
              <span class="oracle-wrap">{#if seg.quotes === 'open' || seg.quotes === 'both'}<span class="oracle-quote">"</span>{/if}<span class="oracle-token {seg.status}" class:mistake={conflictMarks[r.key]?.segments.has(i)}><ManaText text={seg.text} /></span>{#if seg.quotes === 'close' || seg.quotes === 'both'}<span class="oracle-quote">"</span>{/if}</span>
            {:else if seg.token}
              {#if $symbols && manaParts(seg.text)}
                <span class="val mana {seg.status}" class:mistake={conflictMarks[r.key]?.segments.has(i)}>
                  {#each manaParts(seg.text) as p, pi (pi)}
                    <img class="mana-img" src={p.uri} alt={p.token} title={p.token} loading="lazy" />
                  {/each}
                </span>
              {:else}
                <span class="val {seg.status}" class:mistake={conflictMarks[r.key]?.segments.has(i)}>{seg.text}</span>
              {/if}
            {:else if seg.count}
              <span class="val count">{seg.text}</span>
            {:else if seg.status}
              <span class="val {seg.status}" class:mistake={conflictMarks[r.key]?.segments.has(i)}>{seg.text}</span>
            {:else}
              <span class="plain">{seg.text}</span>
            {/if}
          {/each}
          {#if r.mvValues}
            {#each r.mvValues as mv, i (i)}
              {#if i > 0}
                <span class="pt-sep">,</span>
              {/if}
              <span class="prop-label mv-label">MV</span>
              <span class="val {mv.status}" class:mistake={conflictMarks[r.key]?.mv.has(i)}>{mv.text}</span>
            {/each}
          {/if}
          {#each conflictMarks[r.key]?.missing ?? [] as m, mi (`m${mi}`)}
            {#if m.kind === 'mana' && $symbols && manaParts(m.text)}
              <span class="val mana missing" title="Mana cost known from an earlier clue: {m.text}">
                {#each manaParts(m.text) as p, pi (pi)}
                  <img class="mana-img" src={p.uri} alt={p.token} title={p.token} loading="lazy" />
                {/each}
              </span>
            {:else}
              <span
                class="val missing"
                title="{m.kind === 'manaValue' ? 'Mana value' : 'Value'} known from an earlier clue: {m.text}"
              ><ManaText text={m.text} /></span>
            {/if}
          {/each}
        </span>
        {#if r.colorCount && r.colorCount.total > 1}
          <span class="color-count" class:partial={r.status === 'count'}>
            <strong>{r.colorCount.shared}</strong> of {r.colorCount.total}{' '}{#if r.status === 'count'}shared · which unknown{:else if r.colorCount.shared === 0}· none of these{:else}· all of these{/if}
          </span>
        {/if}
        {#if r.noteBold && !exactReleaseKnown}
          <span class="note" class:warn={releasedBound}
            >{r.noteLead}<strong>{r.noteBold}</strong>{#if releasedBound}{` than ${releasedBound.value}`}{/if}</span
          >
        {:else if r.note && !exactReleaseKnown}
          <span class="note" class:warn={releasedBound}>{r.note}</span>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .guess-feedback {
    position: relative;
    border: 1px solid var(--line);
    border-radius: var(--radius-card);
    padding: 0.7rem 0.85rem;
    background: var(--surface);
    box-shadow: 0 1px 0 color-mix(in srgb, var(--text) 4%, transparent);
  }
  .card-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0.35rem 0.5rem;
    margin-bottom: 0.5rem;
  }
  .card-heading {
    display: flex;
    flex: 1 1 12rem;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }
  .card-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .match-pair {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.35rem 0.7rem;
    margin-left: auto;
  }
  .match-side {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }
  .match-label {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .match-side--challenger .match-label {
    color: var(--challenger);
  }
  .match-none {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.7rem;
  }
  .challenger-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.08rem 0.42rem;
    border: 1px solid color-mix(in srgb, var(--challenger) 55%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--challenger) 12%, transparent);
    color: var(--challenger);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .card-name {
    margin: 0;
    font-family: var(--font-ui);
    font-size: 0.98rem;
    font-weight: 600;
    letter-spacing: 0;
    overflow-wrap: anywhere;
  }
  .conflict-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.08rem 0.42rem;
    border: 1px solid color-mix(in srgb, var(--warning) 55%, transparent);
    border-radius: 999px;
    background: var(--warn-bg);
    color: var(--warn-fg);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  /* A row the guess got wrong *and* that an earlier clue already ruled out. */
  .line.conflict .prop-label {
    color: var(--warn-fg);
  }
  .line.conflict {
    border-left: 2px dashed var(--warn-fg);
    padding-left: 0.35rem;
    margin-left: -0.45rem;
  }
  .lines {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  /* No wrap here: the value block must stay in its own column next to the
     label, so a long row (keywords, oracle) wraps internally and stays
     indented rather than dropping below the label at the container edge. */
  .line {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    font-size: 0.82rem;
  }
  .prop-label {
    flex: 0 0 7.25rem;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    letter-spacing: 0.01em;
    color: var(--muted);
  }
  .prop-label.absent {
    color: var(--muted);
    text-decoration: line-through;
    text-decoration-style: dotted;
    text-decoration-color: var(--bad-fg);
  }
  .mv-label {
    flex: 0 0 auto;
    margin-left: 0.5rem;
  }
  .values {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    /* Let the block shrink below its content width so it wraps internally
       instead of pushing the row wider than the container. */
    min-width: 0;
  }
  /* The token fills and frames live in `styles/feedbackTokens.css`, shared with
     the legend. Only the row-specific layout lives here. */
  .values.seg-values.oracle .oracle-token.wrong.mistake {
    color: var(--warn-fg);
    border-color: var(--warn-fg);
    border-style: solid;
    background: var(--warn-bg);
  }
  /* A value an earlier clue already established that this guess lacks: the
     shared amber dashed chip, laid out at the end of the row. */
  .values.seg-values .val.missing {
    display: inline-flex;
    align-items: center;
    padding: 0.06rem 0.35rem;
  }
  .values.seg-values .val.missing.mana {
    padding: 0.12rem 0.35rem;
  }
  .val.mana {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding: 0.1rem 0.32rem;
  }
  .mana-img {
    width: 1em;
    height: 1em;
    display: inline-block;
    vertical-align: -0.15em;
  }
  .pt-sep {
    color: var(--muted);
    padding: 0 0.1rem;
  }
  /* Segments rows phrase values in order: the type line like the card
     ("Supertypes Types — Subtypes"), each Power/Toughness row as one value. */
  .values.seg-values {
    gap: 0.3em;
    align-items: baseline;
  }
  /* A partial colour row is one group fact: plain dotted chips inside a soft
     group, with the shared count pushed to the right of the row. */
  .values.seg-values.count-group {
    background: color-mix(in srgb, var(--accent) 4%, transparent);
    border-radius: 0.4rem;
    padding: 0.08rem 0.2rem;
  }
  .color-count {
    flex: 0 0 auto;
    margin-left: auto;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
  .color-count strong {
    color: var(--accent);
    font-size: 0.66rem;
  }
  .values.seg-values .dash, .values.seg-values .pt-sep, .values.seg-values .sep {
    padding: 0 0.25rem;
    color: var(--muted);
  }
  /* A printed line break: in a wrapping row it forces a new line; in the
     column-stacked oracle row it is simply hidden. */
  .line-break {
    flex-basis: 100%;
    height: 0;
  }
  /* Oracle text: one chip per compared token. Chips are inline so a token that
     wraps is fragmented per line (`box-decoration-break: slice`): each line
     gets top/bottom borders, the left border only on the first fragment and the
     right only on the last, so a wrapped chip reads as an open-sided frame that
     the next token can follow on the same line. The row is a block (not flex)
     so the chips live in an inline formatting context and can fragment. */
  .values.seg-values.oracle {
    display: block;
    line-height: 1.6;
  }
  .values.seg-values.oracle .line-break {
    display: block;
    height: 0;
  }
  /* In the wrapping oracle row the face separator gets its own line, so the two
     faces read as distinct blocks instead of the `//` landing mid-line. */
  .values.seg-values.oracle .sep {
    display: block;
  }
  /* The chip's enclosing quotes are siblings of the framed token, so the frame
     hugs the text and the quote sits just outside it. Spacing lives on the
     wrapper, so it falls after the closing quote. */
  .values.seg-values.oracle .oracle-wrap {
    display: inline;
    margin: 0 0.1rem 0 0;
  }
  /* The quote is additional punctuation, not the compared text, so it reads as
     muted like the other separators — never the chip's status colour. */
  .values.seg-values.oracle .oracle-quote {
    color: var(--muted);
  }
  .values.seg-values.oracle .oracle-token {
    display: inline;
    border: 1px solid var(--border);
    border-radius: 0.35rem;
    padding: 0.05rem 0.3rem;
    -webkit-box-decoration-break: slice;
    box-decoration-break: slice;
  }
  /* A match fills the chip; a miss empties it and switches the frame to a
     dashed outline, so the two states differ in shape as well as colour. */
  .values.seg-values.oracle .oracle-token.correct {
    background: var(--ok-bg);
    color: var(--ok-fg);
    border-color: transparent;
  }
  .values.seg-values.oracle .oracle-token.wrong {
    color: var(--muted);
    border-style: dashed;
    border-color: color-mix(in srgb, var(--danger) 48%, var(--line));
  }
  /* Mana rows phrase per-face costs in order, `//` between faces. */
  .values.seg-values.mana {
    align-items: center;
  }
  /* Keyword abilities: one span per printed ability, verbatim. Only the canonical
     name is the compared token (capsule); the parameter stays muted and outside
     the capsule. */
  .values.seg-values.keywords {
    gap: 0.35rem;
  }
  .values.seg-values .keyword-param {
    margin-left: 0.08rem;
    color: var(--muted);
    opacity: 0.75;
  }
  .values.seg-values .plain {
    white-space: pre-wrap;
    color: var(--muted);
  }
  .note {
    font-size: 0.7rem;
    color: var(--muted);
    font-style: italic;
  }
  /* The bound sentence reads as a warning only when the guess broke a clue. */
  .note.warn {
    color: var(--warn-fg);
  }
</style>
