/**
 * The game the board is showing, for the feedback log.
 *
 * `createGame()` runs inside GameBoard and the footer is its sibling under the
 * router, so a store is the one place both can reach without threading a prop
 * through every route.
 */
import { writable } from 'svelte/store';

/** `{ dayKey, game }`, or null before the board has set up. */
export const currentGame = writable(null);
