// Words in [square brackets] are hidden until the reveal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGame } from '../js/tv/gamefile.js';
import { buildPlan } from '../js/tv/plan.js';
import { resolveSettings } from '../js/settings.js';
import { BLANK, hasHidden, plainQuote, maskedQuote, quoteParts } from '../js/util.js';

const fileOf = (text) => ({ text: async () => text });

test('hidden words: plain, blanked and in pieces', () => {
  const marked = "[Rosa] doesn't need to know about [the boat].";
  assert.equal(hasHidden(marked), true);
  assert.equal(plainQuote(marked), "Rosa doesn't need to know about the boat.");
  assert.equal(maskedQuote(marked), `${BLANK} doesn't need to know about ${BLANK}.`);
  assert.deepEqual(quoteParts(marked), [
    { text: 'Rosa', hidden: true },
    { text: " doesn't need to know about ", hidden: false },
    { text: 'the boat', hidden: true },
    { text: '.', hidden: false },
  ]);
});

test('hidden words: empty or unpaired brackets hide nothing', () => {
  for (const text of ['Nothing to hide', 'Empty [] brackets', 'Blank [  ] brackets', 'Half [open', 'Half closed]']) {
    assert.equal(hasHidden(text), false, text);
    assert.equal(maskedQuote(text), text);
    assert.equal(plainQuote(text), text);
  }
});

test('game file: a bracketed quote keeps plain text, and the plan blanks the prompt', async () => {
  const csv = [
    'text,speaker',
    "[Rosa] doesn't need to know,Mo",
    'Who left the oven on?,Sam',
    'Half [open,Alex',
  ].join('\n');
  const { game, warnings } = await readGame([{ path: 'quotes.csv', file: fileOf(csv) }]);
  const [hidden, normal, broken] = game.quotes;

  assert.equal(hidden.text, "Rosa doesn't need to know", 'ambient, Quote of the Year and speaker checks see the plain quote');
  assert.equal(hidden.marked, "[Rosa] doesn't need to know");
  assert.equal('marked' in normal, false);
  assert.equal(broken.text, 'Half [open');
  assert.equal(warnings.filter((w) => w.includes('without its partner')).length, 1);

  const [settings] = resolveSettings({ quoteCount: 3 });
  const plan = buildPlan({ game, settings, seed: 'x' });
  assert.equal(plan.quoteSteps[0].prompt, `${BLANK} doesn't need to know`, 'the hidden word never goes to Firebase with the question');
  assert.equal(plan.quoteSteps[1].prompt, 'Who left the oven on?');
});
