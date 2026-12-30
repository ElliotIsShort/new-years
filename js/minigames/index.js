// Every installed mini-game is imported here; importing a game's file registers it.
// To add one, create js/minigames/<id>.js (see README.md) and import it below.
import './spot-the-ai.js';

export { registerMiniGame, getMiniGame, listMiniGames } from './registry.js';
