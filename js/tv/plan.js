// Turns the loaded game file into the night's running order:
// quote 1 … quote 5, mini-game, quote 6 … quote 20, winner, Quote of the Year.
// Everything random is seeded, so the TV rebuilds exactly the same plan after a refresh.
import { seededRandom, shuffle, maskedQuote } from '../util.js';

export function speakersOf(quotes) {
  const seen = new Set();
  const list = [];
  for (const q of quotes) {
    if (!seen.has(q.speaker)) { seen.add(q.speaker); list.push(q.speaker); }
  }
  return list;
}

export function buildPlan({ game, settings, seed, getMiniGame = () => null, asset = () => null }) {
  const warnings = [];
  const random = seededRandom(`${seed}:quotes`);
  const all = game.quotes;
  const ordered = settings.shuffleQuotes ? shuffle(all, random) : all.slice();
  const count = Math.min(settings.quoteCount, ordered.length);
  const playedQuotes = ordered.slice(0, count);
  const spares = ordered.slice(count);
  const speakers = speakersOf(all);

  const quoteSteps = playedQuotes.map((quote, i) => {
    const others = shuffle(speakers.filter((s) => s !== quote.speaker), random).slice(0, settings.options - 1);
    const options = shuffle([quote.speaker, ...others], random);
    return {
      type: 'quote',
      qid: `q${i + 1}`,
      n: i + 1,
      quote,
      // Hidden words are blanked here, so they never reach Firebase before the reveal.
      prompt: quote.marked ? maskedQuote(quote.marked) : quote.text,
      input: { type: 'options', options },
      answer: options.indexOf(quote.speaker),
      seconds: settings.quoteSeconds,
    };
  });

  // Mini-games: each entry runs after the quote named in "after", or by default after quote 5, 10, 15 …
  const miniBySlot = new Map();
  let slot = 0;
  (game.miniGames || []).forEach((entry, i) => {
    if (!entry || entry.enabled === false) return;
    const label = entry.title || entry.type || `mini-game ${i + 1}`;
    const after = entry.after != null ? Number(entry.after) : settings.blockSize * (i + 1);
    if (!Number.isInteger(after) || after < 1 || after >= count) {
      warnings.push(`"${label}" is set to run after quote ${entry.after ?? after}, but only ${count} quotes are played, so it is skipped.`);
      return;
    }
    const def = getMiniGame(entry.type);
    if (!def) {
      warnings.push(`Mini-game "${entry.type}" isn't installed yet, so it is skipped.`);
      return;
    }
    slot += 1;
    const id = `m${slot}`;
    let rawQuestions = [];
    try {
      rawQuestions = def.buildQuestions({
        config: entry,
        quotes: all,
        playedQuotes,
        spareQuotes: spares,
        speakers,
        settings,
        random: seededRandom(`${seed}:${id}`),
        asset,
        warn: (message) => warnings.push(`"${label}": ${message}`),
      }) || [];
    } catch (err) {
      warnings.push(`"${label}" couldn't be set up: ${err.message}`);
      return;
    }
    const questions = [];
    rawQuestions.forEach((raw, j) => {
      const q = normalizeQuestion(raw, `${id}-${j + 1}`, settings);
      if (typeof q === 'string') warnings.push(`"${label}" question ${j + 1}: ${q}`);
      else questions.push(q);
    });
    if (!questions.length) {
      warnings.push(`"${label}" has no usable questions, so it is skipped.`);
      return;
    }
    const step = {
      type: 'minigame',
      id,
      gameId: def.id,
      name: entry.title || def.name,
      description: entry.description || def.description || '',
      def,
      config: entry,
      questions,
      after,
    };
    if (!miniBySlot.has(after)) miniBySlot.set(after, []);
    miniBySlot.get(after).push(step);
  });

  const steps = [];
  for (const q of quoteSteps) {
    steps.push(q);
    for (const m of miniBySlot.get(q.n) || []) steps.push(m);
  }
  steps.push({ type: 'winner' });
  steps.push({ type: 'qoty' });

  if (count < settings.quoteCount && all.length) {
    warnings.push(`The file has ${all.length} quotes, fewer than the ${settings.quoteCount} the game is set to play, so all ${all.length} will be played.`);
  }
  if (speakers.length < settings.options && all.length) {
    warnings.push(`Only ${speakers.length} different speakers, so each quote shows ${speakers.length} options instead of ${settings.options}.`);
  }

  return { steps, quoteSteps, playedQuotes, spares, speakers, warnings, quoteTotal: count };
}

/** Checks a mini-game question and fills in defaults. Returns the question, or a string saying what's wrong. */
export function normalizeQuestion(raw, qid, settings) {
  if (!raw || typeof raw !== 'object') return 'not a question object';
  const input = raw.input ? { ...raw.input } : { type: 'options', options: raw.options };
  if (input.type === 'options') {
    if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 8) return 'needs 2 to 8 options';
    input.options = input.options.map((o) => String(o));
  } else if (input.type === 'slider') {
    input.min = Number(input.min ?? 0);
    input.max = Number(input.max ?? 100);
    input.step = Number(input.step ?? 1);
    if (!(input.max > input.min) || !(input.step > 0)) return 'slider needs min < max and a positive step';
    if (input.labels && !Array.isArray(input.labels)) return 'slider labels must be a list';
  } else if (input.type === 'player') {
    // Options are filled in with the players in the room when the question opens.
  } else if (input.type === 'grid') {
    const cols = Number(input.cols);
    const rows = Number(input.rows);
    if (![cols, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= 8) || cols * rows < 2) return 'grid needs 1 to 8 columns and rows, and at least 2 squares';
    const aspect = Number(input.aspect) || cols / rows;
    input.cols = cols;
    input.rows = rows;
    input.aspect = Math.round(Math.min(4, Math.max(0.25, aspect)) * 1000) / 1000;
  } else {
    return `unknown input type "${input.type}"`;
  }
  const seconds = Math.max(5, Math.min(120, Number(raw.seconds) || settings.quoteSeconds));
  const revealSeconds = raw.revealSeconds != null && Number(raw.revealSeconds) ? Math.max(3, Math.min(60, Number(raw.revealSeconds))) : null;
  return {
    type: 'minigame-question',
    qid,
    prompt: String(raw.prompt ?? ''),
    input,
    answer: raw.answer ?? null,
    answerLabel: raw.answerLabel ?? null,
    seconds,
    revealSeconds,
    data: raw.data ?? null,
    renderQuestion: typeof raw.renderQuestion === 'function' ? raw.renderQuestion : null,
    renderReveal: typeof raw.renderReveal === 'function' ? raw.renderReveal : null,
  };
}
