// Every installed mini-game is imported here; importing a game's file registers it.
// None are built yet. To add one, create js/minigames/<id>.js (see README.md) and import it below:
//
//   import './real-or-fake.js';

export { registerMiniGame, getMiniGame, listMiniGames } from './registry.js';
