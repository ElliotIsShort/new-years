# Mini-games

A mini-game is one JavaScript file that registers itself. The TV runs it between quotes, using the same phones, timer, reveal and scoring as the quotes do.

Built so far:
- **Spot the AI** ([spot-the-ai.js](spot-the-ai.js)): find the AI change in a photo by tapping a square of a grid. The main README covers setting it up, and [spot-the-ai.html](../../spot-the-ai.html) marks where each change is. It's the example to copy for a game that shows photos and draws its own reveal.

## Adding one

1. Create `js/minigames/<id>.js`:

   ```js
   import { registerMiniGame } from './registry.js';

   registerMiniGame({
     id: 'real-or-fake',                 // what the game file's "type" refers to
     name: 'Real or Fake?',              // shown on the intro screen (the game file's "title" overrides it)
     description: 'One of these quotes was never said. Which?',
     buildQuestions(ctx) {
       return [
         { prompt: 'Which one is fake?', options: ['…', '…', '…'], answer: 1 },
       ];
     },
   });
   ```

2. Import it in `js/minigames/index.js`:

   ```js
   import './real-or-fake.js';
   ```

3. Add it to the game file's `miniGames` list:

   ```json
   "miniGames": [
     { "type": "real-or-fake", "after": 5 },
     { "type": "baby-photos", "title": "Guess the Baby", "photos": ["photos/baby1.jpg", "photos/baby2.jpg"] }
   ]
   ```

   - `after`: the quote it follows. Leave it out and entry 1 runs after quote 5, entry 2 after quote 10, entry 3 after quote 15 (`settings.blockSize` sets the 5). It must come before the last quote.
   - `title` and `description` replace the game's own on the intro screen.
   - `"enabled": false` skips an entry.
   - Any other fields are the game's own settings. `buildQuestions` gets the whole entry as `ctx.config`.

If the file names a mini-game that isn't installed, the TV's setup screen warns about it and the night runs without it.

## What runs on the night

intro screen (`miniGameIntroSeconds`) → for each question: question → reveal (`miniGameRevealSeconds`) → one leaderboard for the whole mini-game → back to the quotes.

The host keys work as usual: Space skips ahead, P pauses.

## `buildQuestions(ctx)`

This runs on the TV laptop when the game file loads. It returns a list of questions. It must be deterministic: use `ctx.random`, never `Math.random()`. After a refresh the TV rebuilds the night from a stored seed and must get the same questions back.

| `ctx.` | What it is |
|---|---|
| `config` | This game's entry from the game file's `miniGames` list. |
| `quotes` | Every quote in the file: `{ text, speaker, context, date, …any extra columns }`. |
| `playedQuotes` | The quotes the quiz will play tonight, in order. |
| `spareQuotes` | The quotes past `quoteCount`, which the quiz never shows. Handy for "Real or Fake?". |
| `speakers` | Every speaker name, in order of first appearance. |
| `settings` | The resolved game settings (`js/settings.js`). |
| `random()` | A seeded random number generator, 0 ≤ n < 1. |
| `asset(path)` | Turns a path in the game folder (`"photos/baby1.jpg"`) into a URL the TV can show, or `null` if the file isn't there. |
| `warn(message)` | Puts a warning on the setup screen, e.g. "photos/baby3.jpg is missing". |

Throwing an error, or returning no usable questions, skips the game with a warning.

## A question

```js
{
  prompt: 'Whose baby photo is this?',   // shown on the TV and on phones
  input: { type: 'options', options: ['Sam', 'Priya', 'Mo', 'Chloe'] },
  answer: 2,                 // index of the right option (or the right slider value); a list like [2, 3] if more than one is right; null for no right answer
  answerLabel: 'Mo',         // optional: what the reveal shows as the answer (defaults to the option text)
  seconds: 15,               // optional: answer time, 5–120 (defaults to quoteSeconds)
  revealSeconds: 12,         // optional: how long the reveal stays up, 3–60 (defaults to miniGameRevealSeconds)
  data: { … },               // optional: anything your own score() or draw hooks need later
  renderQuestion(el, api) { … },   // optional: draw extra things on the TV, e.g. the photo
  renderReveal(el, api) { … },     // optional: the same, for the reveal
}
```

The shorthand `options: [...]` without `input` means `input: { type: 'options', options: [...] }`.

### Input types (what the phones show)

| `input` | Phones show | `choice` in an answer |
|---|---|---|
| `{ type: 'options', options: [...] }` | 2 to 8 big buttons. | The option's index. |
| `{ type: 'slider', min, max, step, labels? }` | A slider and a "Lock it in" button. `labels` names each step, e.g. month names. | The number. |
| `{ type: 'player' }` | One button per player in the room, filled in when the question opens. | The player's index; `optionIds[choice]` is their ID. |
| `{ type: 'grid', cols, rows, aspect }` | A blank grid of 1 to 8 columns and rows, labelled A1, A2 … row by row, at `aspect` (width ÷ height). For pointing at part of a photo the TV shows: draw the same grid over it. | The square's index: 0 is A1, `cols` is B1. |

Phones get the prompt and options only. `answer` and `data` stay on the TV until the reveal, so nobody can find the answer by poking at the network traffic.

## Photos stay on the TV

`renderQuestion` and `renderReveal` draw into an element on the TV screen. Use them for photos from the game folder (`api.asset('photos/x.jpg')`), and they never go to Firebase. Phones only ever see the prompt and the buttons.

`api` holds:

| `api.` | What it is |
|---|---|
| `h(tag, props, ...children)` | A small element helper: `api.h('img', { src, alt: '' })`, `api.h('div.caption', null, 'text')`. |
| `asset(path)` | Game-folder path → URL. |
| `question` | This question, as normalised (`qid`, `prompt`, `input`, `answer`, `data`, …). |
| `current` | What the phones were sent for this question. |
| `settings` | Game settings. |
| `players()` | `[{ uid, name, online, speaker? }]`, sorted by name. |
| `avatarFor(uid, className?)` | A player's selfie or initials, as an element. |
| `results()` / `reveal()` | During the reveal: `{ uid: { choice, correct, points, fastest, ms } }` and `{ answer, answerLabel }`. |
| `elapsedMs()`, `durationMs()`, `isPaused()` | Timer state: e.g. un-blur a photo as time runs out (poll them with `requestAnimationFrame`). |
| `sound(name)` | Plays one of the sound effects in [js/tv/sounds.js](../tv/sounds.js), e.g. `api.sound('shimmer')`. The TV already plays the usual ones; a `grid` question plays its own at the reveal. |
| `onCleanup(fn)` | Runs when the screen changes: cancel timers and animation frames here. |

The TV already draws the prompt, the option chips, the timer, who has answered, and the reveal columns with everyone's avatars. The hooks only add to that. A `grid` question is the exception: it has no reveal columns, so `renderReveal` shows who picked what itself.

## Scoring

By default a mini-game question scores like a quote: `pointsCorrect` (100) for the right answer, plus `pointsFastest` (25) for the single fastest correct answer.

For anything else, add `score(args)` to the game definition. It runs on the TV when the timer ends:

```js
score({ question, answers, openAt, settings, players, optionIds, defaultScore }) {
  // answers: { uid: { choice, at } }   at = server time of the answer, in ms; openAt = when the question opened
  // defaultScore(correct?) gives the standard result, optionally with a different right answer
  // Return: { uid: { choice, correct, points, fastest?, ms? } } for everyone who answered
}
```

Example, closest guess on a slider:

```js
score({ question, answers }) {
  const out = {};
  const off = (a) => Math.abs(a.choice - question.answer);
  const best = Math.min(...Object.values(answers).map(off));
  for (const [uid, a] of Object.entries(answers)) {
    out[uid] = { choice: a.choice, correct: off(a) === best, points: off(a) === best ? 100 : 0 };
  }
  return out;
}
```

`correct` decides who is highlighted in the reveal, and `points` are added to the scoreboard. Fastest badges, the second tie-breaker after score, only count where you set `fastest: true`.

## Trying one out

Run the emulators and open `tv.html?emu=1` (see the main README). Load a game folder whose `game.json` lists your game with `"after": 1`. Then join from a couple of browser tabs at the link the TV shows.
