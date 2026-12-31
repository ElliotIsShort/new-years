// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SOUNDS } from '../js/tv/sounds.js';
import { resolveSettings } from '../js/settings.js';

const TYPES = ['sine', 'triangle', 'square', 'sawtooth', 'noise'];

test('every sound is made of notes the browser can play', () => {
  for (const [name, make] of Object.entries(SOUNDS)) {
    const notes = make();
    assert.ok(notes.length, `${name} has notes`);
    for (const note of notes) {
      assert.ok(note.at >= 0 && note.dur > 0, `${name}: timing`);
      assert.ok(note.freq > 20 && note.freq < 20000, `${name}: pitch ${note.freq}`);
      if (note.to != null) assert.ok(note.to > 20 && note.to < 20000, `${name}: slide ${note.to}`);
      assert.ok(note.gain > 0 && note.gain <= 0.3, `${name}: volume ${note.gain}`);
      assert.ok(TYPES.includes(note.type), `${name}: type ${note.type}`);
    }
  }
});

test('a drum roll waits, then ends on time', () => {
  const notes = SOUNDS.roll({ seconds: 2, delay: 1 });
  assert.equal(Math.min(...notes.map((n) => n.at)), 1);
  const end = Math.max(...notes.map((n) => n.at + n.dur));
  assert.ok(end > 2.9 && end < 3.1, `ends at ${end}`);
});

test('each answer locks in higher than the last', () => {
  const pitch = (count) => SOUNDS.lock({ count })[0].to;
  for (let n = 2; n <= 15; n++) assert.ok(pitch(n) > pitch(n - 1), `answer ${n}`);
  assert.equal(pitch(16), pitch(1), 'a big crowd starts again rather than going off the top');
});

test('the screens only ask for sounds that exist', async () => {
  for (const file of ['../js/tv/views.js', '../js/tv/sounds.js', '../js/minigames/spot-the-ai.js']) {
    const code = await readFile(new URL(file, import.meta.url), 'utf8');
    for (const [, name] of code.matchAll(/(?:playSound|api\.sound)\('(\w+)'/g)) assert.ok(name in SOUNDS, `${file}: ${name}`);
  }
});

test('sounds are on unless the game file turns them off', () => {
  assert.equal(resolveSettings({})[0].sounds, true);
  assert.equal(resolveSettings({ sounds: false })[0].sounds, false);
});
