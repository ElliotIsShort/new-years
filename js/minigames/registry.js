// The mini-game registry. A mini-game is a plain object passed to registerMiniGame(); see README.md in this folder.

const games = new Map();

export function registerMiniGame(def) {
  if (!def || typeof def.id !== 'string' || !def.id) throw new Error('A mini-game needs an id.');
  if (typeof def.buildQuestions !== 'function') throw new Error(`Mini-game "${def.id}" needs a buildQuestions() function.`);
  games.set(def.id, { name: def.id, description: '', ...def });
}

export function getMiniGame(id) {
  return games.get(id);
}

export function listMiniGames() {
  return [...games.values()];
}
