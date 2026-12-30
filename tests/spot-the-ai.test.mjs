// Spot the AI: the grid, which squares count, and turning the game file entry into rounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { gridShape, parseArea, cellsForAreas, buildRounds, DEFAULT_PROMPT } from '../js/minigames/spot-the-ai.js';
import { getMiniGame } from '../js/minigames/index.js';
import { buildPlan, normalizeQuestion } from '../js/tv/plan.js';
import { resolveSettings } from '../js/settings.js';
import { scoreQuestion } from '../js/scoring.js';
import { gridLabel } from '../js/util.js';

const [settings] = resolveSettings({});

test('grid: about 20 squares, shaped like the photo', () => {
  assert.deepEqual(gridShape(4 / 3), { cols: 5, rows: 4 });
  assert.deepEqual(gridShape(3 / 2), { cols: 6, rows: 4 });
  assert.deepEqual(gridShape(16 / 9), { cols: 5, rows: 3 });
  assert.deepEqual(gridShape(3 / 4), { cols: 4, rows: 5 });
  assert.deepEqual(gridShape(9 / 16), { cols: 3, rows: 6 });
  assert.deepEqual(gridShape(10), { cols: 8, rows: 2 }, 'a panorama is capped at 8 columns');
});

test('grid labels: rows are letters, columns numbers', () => {
  assert.equal(gridLabel(5, 0), 'A1');
  assert.equal(gridLabel(5, 4), 'A5');
  assert.equal(gridLabel(5, 5), 'B1');
  assert.equal(gridLabel(5, 19), 'D5');
});

test('areas: trimmed to the photo, nonsense refused', () => {
  assert.deepEqual(parseArea([10, 20, 30, 40]), [10, 20, 30, 40]);
  assert.deepEqual(parseArea({ x: 90, y: -5, w: 20, h: 10 }), [90, 0, 10, 5]);
  assert.equal(parseArea([10, 20, 0, 5]), null);
  assert.equal(parseArea([10, 20, 'wide', 5]), null);
  assert.equal(parseArea([1, 2, 3]), null);
  assert.equal(parseArea([120, 0, 10, 10]), null, 'entirely off the photo');
});

test('squares: a small change inside one square is just that square', () => {
  // 5 × 4 grid: squares are 20% wide and 25% tall.
  assert.deepEqual(cellsForAreas([[46, 28, 8, 12]], 5, 4), [7]);
});

test('squares: a small change on the line between two squares counts for both', () => {
  assert.deepEqual(cellsForAreas([[37, 30, 6, 10]], 5, 4), [6, 7]);
});

test('squares: a box that barely reaches a square leaves it out', () => {
  // Mostly in B3, with a 1% sliver over the line into B4.
  assert.deepEqual(cellsForAreas([[42, 30, 19, 15]], 5, 4), [7]);
});

test('squares: a big change counts the squares it covers by a fifth or more', () => {
  // Across: 30% of column 1, all of 2 and 3, 30% of 4. Down: 12% of row A, all of B and C, 12% of D.
  const cells = cellsForAreas([[14, 22, 52, 56]], 5, 4);
  assert.deepEqual(cells, [5, 6, 7, 8, 10, 11, 12, 13]);
});

test('squares: two changes give both sets of squares', () => {
  assert.deepEqual(cellsForAreas([[2, 2, 5, 5], [92, 92, 5, 5]], 5, 4), [0, 19]);
});

test('scoring: any right square scores, the fastest of them gets the bonus', () => {
  const answers = { a: { choice: 6, at: 1300 }, b: { choice: 7, at: 1200 }, c: { choice: 0, at: 1100 } };
  const r = scoreQuestion({ answers, correct: [6, 7], openAt: 1000 });
  assert.equal(r.a.points, 100);
  assert.equal(r.b.points, 125);
  assert.equal(r.b.fastest, true);
  assert.equal(r.c.points, 0);
  assert.equal(r.c.correct, false);
});

test('normalizeQuestion: grid needs sensible columns and rows; reveal time is optional', () => {
  const ok = normalizeQuestion({ input: { type: 'grid', cols: 5, rows: 4, aspect: 1.3333 }, revealSeconds: 15 }, 'x', settings);
  assert.deepEqual(ok.input, { type: 'grid', cols: 5, rows: 4, aspect: 1.333 });
  assert.equal(ok.revealSeconds, 15);
  assert.equal(normalizeQuestion({ options: ['a', 'b'] }, 'x', settings).revealSeconds, null);
  assert.equal(typeof normalizeQuestion({ input: { type: 'grid', cols: 9, rows: 4 } }, 'x', settings), 'string');
  assert.equal(typeof normalizeQuestion({ input: { type: 'grid', cols: 1, rows: 1 } }, 'x', settings), 'string');
});

function roundsFor(config, files = ['real.jpg', 'ai.jpg']) {
  const warnings = [];
  const questions = buildRounds({ config, asset: (p) => (files.includes(p) ? `blob:${p}` : null), warn: (m) => warnings.push(m) });
  return { questions, warnings };
}

test('rounds: a marked round becomes a grid question with the right squares', () => {
  const { questions, warnings } = roundsFor({ rounds: [{ real: 'real.jpg', ai: 'ai.jpg', aspect: 1.5, areas: [[59, 54, 6.5, 21.5]], caption: 'A flamingo' }] });
  assert.deepEqual(warnings, []);
  const [q] = questions;
  assert.deepEqual(q.input, { type: 'grid', cols: 6, rows: 4, aspect: 1.5 });
  assert.deepEqual(q.answer, [15]);
  assert.equal(q.answerLabel, 'C4');
  assert.equal(q.prompt, DEFAULT_PROMPT);
  assert.equal(q.seconds, 25);
  assert.equal(q.revealSeconds, 15);
  assert.equal(q.data.real, 'real.jpg');
  assert.equal(q.data.caption, 'A flamingo');
});

test('rounds: the game file can set the grid, prompt and times', () => {
  const { questions } = roundsFor({ grid: [4, 3], seconds: 30, prompt: 'Where?', rounds: [{ ai: 'ai.jpg', real: 'real.jpg', aspect: 1.333, areas: [[0, 0, 10, 10]], revealSeconds: 20 }] });
  assert.deepEqual([questions[0].input.cols, questions[0].input.rows], [4, 3]);
  assert.equal(questions[0].seconds, 30);
  assert.equal(questions[0].revealSeconds, 20);
  assert.equal(questions[0].prompt, 'Where?');
});

test('rounds: missing photos, unmarked rounds and no rounds are warned about', () => {
  const { questions, warnings } = roundsFor({
    rounds: [
      { real: 'real.jpg', ai: 'gone.jpg', aspect: 1.5, areas: [[1, 1, 5, 5]] },
      { real: 'real.jpg', ai: 'ai.jpg', aspect: 1.5 },
      { real: 'gone.jpg', ai: 'ai.jpg', aspect: 1.5, areas: [[1, 1, 5, 5]] },
      { ai: 'ai.jpg', areas: [[1, 1, 5, 5]] },
    ],
  });
  assert.equal(questions.length, 2);
  assert.ok(warnings.some((w) => w.includes('round 1') && w.includes('gone.jpg') && w.includes('skipped')));
  assert.ok(warnings.some((w) => w.includes('round 2') && w.includes('spot-the-ai.html')));
  assert.ok(warnings.some((w) => w.includes('round 3') && w.includes('only the AI one')));
  assert.equal(questions[0].data.real, null);
  assert.ok(warnings.some((w) => w.includes('round 4') && w.includes('"aspect"')));
  assert.ok(roundsFor({}).warnings[0].includes('no "rounds"'));
});

test('sample game: Spot the AI is installed and both rounds play after quote 2', () => {
  const dir = new URL('../examples/sample-game/', import.meta.url);
  const game = JSON.parse(readFileSync(new URL('game.json', dir), 'utf8'));
  const quotes = Array.from({ length: 20 }, (_, i) => ({ text: `Q${i}`, speaker: `S${i % 5}`, context: '', date: '' }));
  const plan = buildPlan({
    game: { ...game, quotes, ambient: { photos: [], quotes: [] } },
    settings,
    seed: 1,
    getMiniGame,
    asset: (p) => (existsSync(new URL(p, dir)) ? p : null),
  });
  assert.deepEqual(plan.warnings, []);
  const step = plan.steps[2];
  assert.equal(step.type, 'minigame');
  assert.equal(step.name, 'Spot the AI');
  assert.deepEqual(step.questions.map((q) => q.answerLabel), ['B3', 'C4']);
});
