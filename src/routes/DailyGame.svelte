<script>
  import { querystring } from 'svelte-spa-router';
  import GameBoard from '../lib/components/GameBoard.svelte';
</script>

<GameBoard challengeQuery={$querystring} />
