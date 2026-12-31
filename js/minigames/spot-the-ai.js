// Spot the AI: a real photo of the group has been changed with AI. The TV shows the changed photo with a
// lettered grid over it, and players tap the square on their phone where they think the change is. The reveal
// shows the AI photo on its own, fades the real photo in over it, then puts the two side by side with the right
// squares lit up and everyone's pick in its square.
//
// The grid only appears on the TV halfway through the time to answer, so everyone looks at the photo first.
//
// The photos stay on the TV: phones only get a blank grid of the same shape (see the "grid" input type).
// Mark where the change is with spot-the-ai.html, which writes the game file entry:
//
//   { "type": "spot-the-ai", "rounds": [
//     { "real": "photos/beach.jpg", "ai": "photos/beach-ai.jpg", "aspect": 1.333, "areas": [[62, 30, 10, 12]],
//       "caption": "Sam never had a moustache" }
//   ] }
//
// areas: one box per change, as [left, top, width, height] in percent of the photo.
import { registerMiniGame } from './registry.js';
import { gridLabel, orList } from '../util.js';

export const DEFAULT_PROMPT = 'Spot the AI! Tap the square where the photo was changed.';
const DEFAULT_SECONDS = 25;
const DEFAULT_REVEAL_SECONDS = 20;
const MAX_PICKS_SHOWN = 4;
const GRID_AFTER = 0.5;    // the grid appears over the photo after this share of the time to answer
const PICKS_SECONDS = 6;   // how long the side-by-side shows who picked which square before fading them
// The reveal's steps, for a 20-second reveal (shorter reveals squeeze them): the AI photo on its own, then the
// real photo fades in over it, then the side-by-side.
const REAL_AT_MS = 2500;
const COMPARE_AT_MS = 7000;
const STEPS_FOR_MS = 20000;

/** Picks a grid of about `target` squares, roughly square in shape, for a photo of this width ÷ height. */
export function gridShape(aspect, target = 20) {
  const a = Math.min(4, Math.max(0.25, Number(aspect) || 4 / 3));
  const rows = clamp(Math.round(Math.sqrt(target / a)), 2, 8);
  const cols = clamp(Math.round(rows * a), 2, 8);
  return { cols, rows };
}

/** An area as [left, top, width, height] in percent, trimmed to the photo. null if it isn't one. */
export function parseArea(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw.x, raw.y, raw.w, raw.h] : null;
  if (!list || list.length !== 4) return null;
  let [x, y, w, h] = list.map(Number);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const x1 = Math.min(100, x + w);
  const y1 = Math.min(100, y + h);
  x = Math.max(0, x);
  y = Math.max(0, y);
  if (x1 <= x || y1 <= y) return null;
  return [x, y, x1 - x, y1 - y];
}

/**
 * The squares that count as right for these areas. A square counts if a box covers at least a fifth of it,
 * or if at least a fifth of a box is in it (so a small change on a line between squares counts for both).
 * The square holding a box's centre always counts.
 */
export function cellsForAreas(areas, cols, rows) {
  const cells = new Set();
  const cellArea = 1 / (cols * rows);
  for (const [x, y, w, h] of areas) {
    const ax0 = x / 100;
    const ay0 = y / 100;
    const ax1 = (x + w) / 100;
    const ay1 = (y + h) / 100;
    const boxArea = (ax1 - ax0) * (ay1 - ay0);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ox = Math.min(ax1, (c + 1) / cols) - Math.max(ax0, c / cols);
        const oy = Math.min(ay1, (r + 1) / rows) - Math.max(ay0, r / rows);
        if (ox <= 0 || oy <= 0) continue;
        const overlap = ox * oy;
        if (overlap >= 0.2 * cellArea - 1e-9 || overlap >= 0.2 * boxArea - 1e-9) cells.add(r * cols + c);
      }
    }
    const cc = Math.min(cols - 1, Math.floor(((ax0 + ax1) / 2) * cols));
    const cr = Math.min(rows - 1, Math.floor(((ay0 + ay1) / 2) * rows));
    cells.add(cr * cols + cc);
  }
  return [...cells].sort((a, b) => a - b);
}

function parseGrid(raw) {
  if (!Array.isArray(raw) || raw.length !== 2) return null;
  const [cols, rows] = raw.map(Number);
  if (![cols, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= 8) || cols * rows < 2) return null;
  return { cols, rows };
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** Turns the game file entry into one question per round. Rounds that can't be played are skipped with a warning. */
export function buildRounds(ctx) {
  const { config, asset, warn } = ctx;
  const rounds = Array.isArray(config.rounds) ? config.rounds : [];
  if (!rounds.length) warn('has no "rounds" yet. Mark your photos with spot-the-ai.html, then paste what it gives you into the game file.');
  const questions = [];
  rounds.forEach((round, i) => {
    const n = i + 1;
    if (!round || typeof round !== 'object' || round.enabled === false) return;
    const ai = text(round.ai);
    const real = text(round.real);
    if (!ai) {
      warn(`round ${n} has no "ai" photo, so it is skipped.`);
      return;
    }
    if (!asset(ai)) {
      warn(`round ${n}: the AI photo "${ai}" isn't in the folder, so the round is skipped.`);
      return;
    }
    const hasReal = Boolean(real && asset(real));
    if (!real) warn(`round ${n} has no "real" photo, so its reveal shows only the AI one.`);
    else if (!hasReal) warn(`round ${n}: the real photo "${real}" isn't in the folder, so its reveal shows only the AI one.`);
    const areas = (Array.isArray(round.areas) ? round.areas : []).map(parseArea).filter(Boolean);
    if (!areas.length) {
      warn(`round ${n} (${ai}) doesn't say where the change is, so it is skipped. Mark it with spot-the-ai.html.`);
      return;
    }
    let aspect = Number(round.aspect);
    if (!(aspect > 0)) {
      aspect = 4 / 3;
      warn(`round ${n} has no "aspect", so the phones' grid may not be the same shape as the photo. Marking it again with spot-the-ai.html adds it.`);
    }
    const { cols, rows } = parseGrid(round.grid) || parseGrid(config.grid) || gridShape(aspect);
    const cells = cellsForAreas(areas, cols, rows);
    questions.push({
      prompt: text(round.prompt) || text(config.prompt) || DEFAULT_PROMPT,
      input: { type: 'grid', cols, rows, aspect },
      answer: cells,
      answerLabel: orList(cells.map((c) => gridLabel(cols, c))),
      seconds: round.seconds ?? config.seconds ?? DEFAULT_SECONDS,
      revealSeconds: round.revealSeconds ?? config.revealSeconds ?? DEFAULT_REVEAL_SECONDS,
      data: { ai, real: hasReal ? real : null, areas, cells, caption: text(round.caption) },
      renderQuestion,
      renderReveal,
    });
  });
  return questions;
}

// ----- drawing on the TV -------------------------------------------------------------------------------

/** A photo with the grid over it, kept at the photo's own shape. */
function photoFrame(api, path, input, tag) {
  const { h } = api;
  const img = h('img', { src: api.asset(path), alt: '', draggable: 'false' });
  const frame = h('div.sta-frame', { style: { '--aspect': input.aspect } }, img);
  // The game file's aspect is rounded; once the photo loads, use its exact shape so the grid lines up.
  img.addEventListener('load', () => {
    if (img.naturalWidth && img.naturalHeight) frame.style.setProperty('--aspect', String(img.naturalWidth / img.naturalHeight));
  });
  if (tag) frame.append(h('div.sta-tag', null, tag));
  return frame;
}

function gridOverlay(api, input, cellContent = () => null, cellClass = () => '') {
  const { h } = api;
  return h('div.sta-grid', { style: { '--cols': input.cols, '--rows': input.rows } },
    Array.from({ length: input.cols * input.rows }, (_, i) => h('div.sta-cell', { class: cellClass(i) },
      h('span.sta-label', null, gridLabel(input.cols, i)),
      cellContent(i))));
}

function renderQuestion(el, api) {
  const { input, data } = api.question;
  el.classList.add('sta-media', 'is-grid-hidden');
  const frame = photoFrame(api, data.ai, input);
  frame.append(gridOverlay(api, input));
  el.append(photoSide(api, frame));
  // The photo shows on its own for the first half of the time, then the grid fades in over it. This follows the
  // TV's timer, so it holds while paused and picks up in the right place after a refresh.
  const check = () => {
    const total = api.durationMs();
    if (total && api.elapsedMs() >= total * GRID_AFTER) {
      el.classList.remove('is-grid-hidden');
      clearInterval(timer);
      api.sound('grid');
    }
  };
  const timer = setInterval(check, 200);
  check();
  api.onCleanup(() => clearInterval(timer));
}

function renderReveal(el, api) {
  const { h } = api;
  const { input, data } = api.question;
  const right = new Set(data.cells);
  const results = api.results();
  const names = new Map(api.players().map((p) => [p.uid, p.name]));
  const byCell = new Map();
  Object.entries(results)
    .filter(([uid, r]) => names.has(uid) && typeof r.choice === 'number')
    .sort((a, b) => (a[1].ms || 0) - (b[1].ms || 0))
    .forEach(([uid, r]) => {
      if (!byCell.has(r.choice)) byCell.set(r.choice, []);
      byCell.get(r.choice).push(uid);
    });
  const picks = (i) => {
    const uids = byCell.get(i);
    if (!uids) return null;
    const shown = uids.length > MAX_PICKS_SHOWN ? uids.slice(0, MAX_PICKS_SHOWN - 1) : uids;
    return h('div.sta-picks', null,
      shown.map((uid) => api.avatarFor(uid, 'avatar-sm')),
      uids.length > shown.length ? h('span.sta-more', null, `+${uids.length - shown.length}`) : null);
  };

  // The side-by-side: the real photo, and the AI one with the grid, the right squares and everyone's picks.
  const aiFrame = photoFrame(api, data.ai, input, 'AI');
  aiFrame.append(gridOverlay(api, input, picks, (i) => [right.has(i) ? 'is-right' : '', byCell.has(i) ? 'has-picks' : ''].join(' ')));
  const sides = [];
  if (data.real) sides.push(photoSide(api, photoFrame(api, data.real, input, 'Real'), 'is-real'));
  sides.push(photoSide(api, aiFrame));
  const compare = h('div.sta-pair', { class: sides.length > 1 ? 'is-two' : '' }, sides);

  // Before it: the AI photo on its own, with the real one ready to fade in over the top.
  let flip = null;
  if (data.real) {
    const frame = photoFrame(api, data.ai, input, 'AI');
    frame.append(h('img.sta-over', { src: api.asset(data.real), alt: '', draggable: 'false' }), h('div.sta-tag.is-light.sta-over', null, 'Real'));
    flip = photoSide(api, frame, 'sta-flip');
  }

  el.classList.add('sta-media', 'is-reveal');
  el.append(h('div.sta-views', null, flip, compare), data.caption ? h('div.sta-caption', null, data.caption) : null);
  const timers = [];
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));
  const squeeze = Math.min(1, ((api.question.revealSeconds || DEFAULT_REVEAL_SECONDS) * 1000) / STEPS_FOR_MS);
  const compareAt = flip ? COMPARE_AT_MS * squeeze : 0;
  const result = Object.values(results).some((r) => r.correct) ? 'correct' : 'wrong';
  if (flip) {
    at(REAL_AT_MS * squeeze, () => {
      el.classList.add('is-real-over');
      api.sound('shimmer');
    });
    at(compareAt, () => {
      el.classList.add('is-compare');
      api.sound(result);
    });
  } else {
    el.classList.add('is-real-over', 'is-compare');
    api.sound(result);
  }
  // A few seconds into the side-by-side the picks fade, so the rest of the reveal shows the photos themselves.
  at(compareAt + PICKS_SECONDS * 1000, () => el.classList.add('is-settled'));
  api.onCleanup(() => timers.forEach(clearTimeout));
}

/** Each photo sits in its own box, which it fills as far as its shape allows. */
function photoSide(api, frame, cls = '') {
  return api.h('div.sta-side', { class: cls }, frame);
}

registerMiniGame({
  id: 'spot-the-ai',
  name: 'Spot the AI',
  description: 'These photos have been changed with AI. Find the change and tap that square on your phone.',
  buildQuestions: buildRounds,
});
