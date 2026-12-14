// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreQuestion, standings, tallyQoty, podiumGroups } from '../js/scoring.js';
import { parseCsv, csvToObjects } from '../js/tv/csv.js';
import { buildPlan, normalizeQuestion } from '../js/tv/plan.js';
import { resolveSettings, DEFAULT_SETTINGS } from '../js/settings.js';
import { nameKey, ordinal } from '../js/util.js';

test('correct answers score 100, the single fastest correct one gets 25 more', () => {
  const answers = {
    a: { choice: 1, at: 1500 },
    b: { choice: 1, at: 1200 },
    c: { choice: 0, at: 1100 },
  };
  const r = scoreQuestion({ answers, correct: 1, openAt: 1000, pointsCorrect: 100, pointsFastest: 25 });
  assert.deepEqual(r.b, { choice: 1, correct: true, points: 125, fastest: true, ms: 200 });
  assert.equal(r.a.points, 100);
  assert.equal(r.a.fastest, false);
  assert.equal(r.c.points, 0, 'a faster wrong answer gets nothing');
  assert.equal(r.c.fastest, false);
});

test('two correct answers on the same millisecond both get the bonus', () => {
  const r = scoreQuestion({ answers: { a: { choice: 2, at: 50 }, b: { choice: 2, at: 50 } }, correct: 2, openAt: 0 });
  assert.equal(r.a.points, 125);
  assert.equal(r.b.points, 125);
});

test('no right answer means nobody scores', () => {
  const r = scoreQuestion({ answers: { a: { choice: 0, at: 5 } }, correct: null, openAt: 0 });
  assert.equal(r.a.points, 0);
});

test('standings: ties on score are broken by Fastest badges, then shared', () => {
  const players = { a: { name: 'Ann' }, b: { name: 'Bob' }, c: { name: 'Cat' }, d: { name: 'Dan' } };
  const results = {
    q1: { a: { points: 125, fastest: true }, b: { points: 100 }, c: { points: 100 }, d: { points: 0 } },
    q2: { a: { points: 0 }, b: { points: 125, fastest: true }, c: { points: 100 } },
    q3: { removed: { points: 999 } },
  };
  const s = standings(players, results);
  // a: 125 (1 fast), b: 225 (1 fast), c: 200 (0), d: 0
  assert.deepEqual(s.map((r) => [r.uid, r.score, r.rank]), [['b', 225, 1], ['c', 200, 2], ['a', 125, 3], ['d', 0, 4]]);
  const before = standings(players, results, ['q2']);
  assert.deepEqual(before.map((r) => [r.uid, r.rank]), [['a', 1], ['b', 2], ['c', 2], ['d', 4]]);
});

test('standings: same score and same badges share a place', () => {
  const players = { a: { name: 'A' }, b: { name: 'B' }, c: { name: 'C' } };
  const s = standings(players, { q1: { a: { points: 100 }, b: { points: 100 } } });
  assert.deepEqual(s.map((r) => r.rank), [1, 1, 3]);
  const groups = podiumGroups(s);
  assert.deepEqual(groups.map((g) => [g.rank, g.rows.length]), [[3, 1], [1, 2]]);
});

test('Quote of the Year: 3/2/1 points, ties go to more firsts then seconds', () => {
  const votes = {
    u1: { first: 'q1', second: 'q2', third: 'q3' },
    u2: { first: 'q2', second: 'q1', third: 'q3' },
    u3: { first: 'q3', second: 'q4', third: 'q1' },
    u4: { first: 'q1', second: 'q1', third: 'q1' }, // duplicates only count once
  };
  const ranked = tallyQoty(votes, ['q1', 'q2', 'q3', 'q4']);
  const byId = Object.fromEntries(ranked.map((r) => [r.id, r]));
  assert.equal(byId.q1.points, 3 + 2 + 1 + 3);
  assert.equal(byId.q2.points, 2 + 3);
  assert.equal(byId.q3.points, 1 + 1 + 3);
  assert.deepEqual(ranked.map((r) => r.id), ['q1', 'q2', 'q3', 'q4']);
  // q2 and q3 both have 5 points and one first; q2 has a second, so it wins the tie.
  assert.equal(byId.q2.rank, 2);
  assert.equal(byId.q3.rank, 3);
});

test('Quote of the Year: completely level quotes share the place', () => {
  const ranked = tallyQoty({ u1: { first: 'a' }, u2: { first: 'b' } }, ['a', 'b', 'c']);
  assert.deepEqual(ranked.map((r) => r.rank), [1, 1, 3]);
  const groups = podiumGroups(ranked, { minPoints: 1 });
  assert.equal(groups.length, 1, 'the unvoted quote is not on the podium');
  assert.deepEqual(groups[0].rows.map((r) => r.id), ['a', 'b']);
});

test('CSV: quotes, commas, doubled quotes, line breaks, BOM and header aliases', () => {
  const text = '﻿Quote,Who,Context\r\n"Hello, world",Sam,\r\n"She said ""no""",Alex,"multi\nline"\r\n\r\n';
  const rows = csvToObjects(parseCsv(text));
  assert.deepEqual(rows, [
    { text: 'Hello, world', speaker: 'Sam', context: '' },
    { text: 'She said "no"', speaker: 'Alex', context: 'multi\nline' },
  ]);
  assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
});

test('settings: unknown keys warned about, numbers clamped', () => {
  const [s, warnings] = resolveSettings({ quoteCount: '15', options: 99, bogus: 1 });
  assert.equal(s.quoteCount, 15);
  assert.equal(s.options, 8);
  assert.equal(s.quoteSeconds, DEFAULT_SETTINGS.quoteSeconds);
  assert.equal(warnings.length, 1);
});

function sampleGame(n = 23) {
  const speakers = ['Sam', 'Alex', 'Priya', 'Jordan', 'Mo', 'Chloe'];
  return {
    title: 'Test',
    quotes: Array.from({ length: n }, (_, i) => ({ text: `Quote ${i + 1}`, speaker: speakers[i % speakers.length], context: '', date: '' })),
    miniGames: [],
    ambient: { photos: [], quotes: [] },
  };
}

test('plan: 20 quotes with 4 options each, the real speaker always among them, the rest spare', () => {
  const game = sampleGame();
  const [settings] = resolveSettings({});
  const plan = buildPlan({ game, settings, seed: 'abc' });
  assert.equal(plan.quoteTotal, 20);
  assert.equal(plan.spares.length, 3);
  assert.equal(plan.steps.at(-2).type, 'winner');
  assert.equal(plan.steps.at(-1).type, 'qoty');
  for (const q of plan.quoteSteps) {
    assert.equal(q.input.options.length, 4);
    assert.equal(new Set(q.input.options).size, 4);
    assert.equal(q.input.options[q.answer], q.quote.speaker);
  }
  const again = buildPlan({ game, settings, seed: 'abc' });
  assert.deepEqual(again.quoteSteps.map((q) => q.input.options), plan.quoteSteps.map((q) => q.input.options), 'same seed, same plan');
});

test('plan: mini-games slot in after quotes 5, 10 and 15; unknown ones are skipped with a warning', () => {
  const game = sampleGame();
  const fake = {
    id: 'fake',
    name: 'Fake game',
    buildQuestions: ({ random }) => [
      { prompt: 'Pick one', options: ['A', 'B'], answer: random() < 2 ? 0 : 1 },
      { prompt: 'Slide', input: { type: 'slider', min: 1, max: 12 }, answer: 6 },
      { prompt: 'Broken', options: ['only one'] },
    ],
  };
  game.miniGames = [{ type: 'fake' }, { type: 'missing' }, { type: 'fake', after: 15, title: 'Again' }, { type: 'fake', after: 20 }];
  const [settings] = resolveSettings({});
  const plan = buildPlan({ game, settings, seed: 1, getMiniGame: (id) => (id === 'fake' ? fake : null) });
  const order = plan.steps.map((s) => (s.type === 'quote' ? s.n : s.type === 'minigame' ? `${s.name}@${s.after}` : s.type));
  assert.deepEqual(order.slice(0, 7), [1, 2, 3, 4, 5, 'Fake game@5', 6]);
  assert.ok(order.includes('Again@15'));
  assert.equal(plan.steps.filter((s) => s.type === 'minigame').length, 2);
  const mg = plan.steps.find((s) => s.type === 'minigame');
  assert.deepEqual(mg.questions.map((q) => q.qid), ['m1-1', 'm1-2']);
  assert.ok(plan.warnings.some((w) => w.includes('"missing" isn\'t installed')));
  assert.ok(plan.warnings.some((w) => w.includes('question 3')));
  assert.ok(plan.warnings.some((w) => w.includes('after quote 20')));
});

test('plan: fewer speakers than options shows them all', () => {
  const game = { ...sampleGame(4), quotes: sampleGame(4).quotes.map((q, i) => ({ ...q, speaker: i % 2 ? 'A' : 'B' })) };
  const [settings] = resolveSettings({});
  const plan = buildPlan({ game, settings, seed: 1 });
  assert.equal(plan.quoteSteps[0].input.options.length, 2);
  assert.ok(plan.warnings.some((w) => w.includes('Only 2 different speakers')));
});

test('normalizeQuestion rejects bad input types', () => {
  const [settings] = resolveSettings({});
  assert.equal(typeof normalizeQuestion({ input: { type: 'wheel' } }, 'x', settings), 'string');
  assert.equal(normalizeQuestion({ input: { type: 'player' } }, 'x', settings).input.type, 'player');
});

test('name keys ignore case and spacing and are safe Firebase keys', () => {
  assert.equal(nameKey(' Sam  Smith '), nameKey('sam smith'));
  assert.ok(!/[.#$[\]/]/.test(nameKey('a.b#c$d[e]/f')));
  assert.equal(ordinal(1), '1st');
  assert.equal(ordinal(12), '12th');
  assert.equal(ordinal(23), '23rd');
});
