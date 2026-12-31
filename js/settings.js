// Default game settings. Any of these can be overridden in the game file's "settings" section.
export const DEFAULT_SETTINGS = {
  quoteCount: 20,          // quotes played on the night; extra rows in the file are spares
  blockSize: 5,            // a mini-game slot after every this-many quotes (5, 10, 15)
  shuffleQuotes: false,    // false: play quotes in file order
  options: 4,              // answer options per quote: the real speaker plus random others
  quoteSeconds: 20,        // time to answer
  revealSeconds: 12,
  leaderboardSeconds: 8,
  pointsCorrect: 100,
  pointsFastest: 25,       // the single fastest correct guesser (ties share it)
  leaderboardSize: 10,     // rows on the TV; phones always show their own rank
  miniGameIntroSeconds: 6,
  miniGameRevealSeconds: 8,
  podiumStepSeconds: 3,    // winner podium: 3rd, then 2nd, then 1st
  qotyVoteSeconds: 90,
  qotyRevealStepSeconds: 5,
  ambientSeconds: 9,       // how long each ambient slide stays up
  ambientFolder: 'ambient',
  sounds: true,            // sound effects on the TV; M turns them on and off during the game
};

const LIMITS = {
  quoteCount: [1, 200], blockSize: [1, 100], options: [2, 8], quoteSeconds: [5, 120],
  revealSeconds: [3, 60], leaderboardSeconds: [3, 60], pointsCorrect: [0, 10000], pointsFastest: [0, 10000],
  leaderboardSize: [3, 30], miniGameIntroSeconds: [2, 60], miniGameRevealSeconds: [3, 60],
  podiumStepSeconds: [1, 20], qotyVoteSeconds: [15, 600], qotyRevealStepSeconds: [2, 30], ambientSeconds: [3, 120],
};

/** Merges overrides into the defaults, ignoring unknown keys and clamping numbers. Returns [settings, warnings]. */
export function resolveSettings(overrides = {}) {
  const settings = { ...DEFAULT_SETTINGS };
  const warnings = [];
  for (const [key, value] of Object.entries(overrides || {})) {
    if (!(key in DEFAULT_SETTINGS)) {
      warnings.push(`Unknown setting "${key}" was ignored.`);
      continue;
    }
    const def = DEFAULT_SETTINGS[key];
    if (typeof def === 'number') {
      const n = Number(value);
      if (!Number.isFinite(n)) { warnings.push(`Setting "${key}" should be a number.`); continue; }
      const [lo, hi] = LIMITS[key] || [-Infinity, Infinity];
      settings[key] = Math.min(hi, Math.max(lo, Math.round(n)));
    } else if (typeof def === 'boolean') {
      settings[key] = value === true || value === 'true' || value === 1;
    } else {
      settings[key] = String(value);
    }
  }
  return [settings, warnings];
}
