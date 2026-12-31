# The Quote Game

A New Year's Eve party quiz: who said it? The TV shows a quote from the year, and everyone guesses the speaker on their phone. It plays 20 quotes, then shows a winner podium and a vote for Quote of the Year. Between games, an ambient mode keeps photos and quotes on the TV all night.

- **TV** (`tv.html`, on the laptop plugged into the TV): the join QR code, quotes, timer, reveals and leaderboards. It is also the referee: it runs the timer, scores the answers and moves the game on.
- **Phones** (`index.html`, opened from the QR code): join, answer, vote, and see your own score and rank.

It is a static site on GitHub Pages, with Firebase on the free Spark plan: the Realtime Database plus Anonymous sign-in. There's no server of its own and no build step.

## What's in it, and what isn't yet

Built:
- **The game:** joining by QR code or room code, with a selfie or coloured initials and "Are you in the quotes?".
- **Each quote:** 20 seconds to answer, the reveal and the leaderboard. Scoring is 100 for a correct answer plus 25 for the fastest correct one.
- **The ending:** the winner podium (3rd, 2nd, 1st), then Quote of the Year: everyone ranks a top 3, followed by the reveal and the full ranked list.
- **Host controls** on the laptop keyboard, plus a host menu to rename or remove players and end the game.
- **Sound effects** on the TV: answers locking in, the last five seconds, drum rolls, reveals and a fanfare for the winner. Phones stay silent.
- **Refresh-proofing:** the TV, phones and late joiners all recover.
- **Ambient mode.**
- **Mini-games**, between quotes: the game file lists them and the TV runs them after quotes 5, 10 and 15. One is built so far, [Spot the AI](#spot-the-ai). [js/minigames/README.md](js/minigames/README.md) explains how to add another. A game file that names a mini-game which isn't installed warns at setup and skips it.

Not built, as the spec asks:
- **Host controls on the host's phone** (the spec's "nice to have"). The laptop keyboard and the host menu do everything.

## One-time setup

### 1. Firebase

1. Go to [console.firebase.google.com](https://console.firebase.google.com), **Create a project**. Google Analytics isn't needed. Stay on the free Spark plan.
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable.**
3. **Build → Realtime Database → Create database.** Pick a location and start in **locked mode**.
4. On the database's **Rules** tab, replace everything with the contents of [`database.rules.json`](database.rules.json) and **Publish**.
   - These rules are what keep the game fair. A phone can only write its own player, selfie and answer. Answers are refused once the timer has run out. Only the TV can see answers before the reveal.
   - If you use the Firebase CLI, `firebase deploy --only database` does the same.
5. **Project settings (gear) → General → Your apps → Web (`</>`)**. Register an app; Hosting isn't needed. Copy the config values into [`js/firebase-config.js`](js/firebase-config.js).
   - Also fill in `databaseURL`. It's at the top of the Realtime Database **Data** tab, like `https://your-project-default-rtdb.europe-west1.firebasedatabase.app`.
   - These values are not secrets. Every Firebase web app sends them to the browser; the rules are the protection.
6. **Authentication → Settings → Authorized domains**: add `elliotisshort.github.io`.

### 2. GitHub Pages

1. The code lives in [ElliotIsShort/new-years](https://github.com/ElliotIsShort/new-years), so the phone link is `https://elliotisshort.github.io/new-years/?room=K7QX`. Commit and push your `js/firebase-config.js` changes there.
2. **Settings → Pages → Build and deployment → Source → GitHub Actions**. The [Site and previews](.github/workflows/pages.yml) workflow publishes `main`, plus a test copy of every open pull request.
3. After a couple of minutes:
   - TV: `https://elliotisshort.github.io/new-years/tv.html`
   - Phones: `https://elliotisshort.github.io/new-years/` (but they'll just scan the QR code)

**Don't commit your quotes.** On the free plan a Pages repository is public. The quotes live in a folder on the laptop (next section) that is loaded into the TV page and never uploaded to GitHub. `.gitignore` already ignores `game/`, `my-game/` and `*.local.csv` in case you keep the folder next to the code.

## Changing the game from your phone

1. In the Claude app, open **Code**, pick `ElliotIsShort/new-years` and describe the change. [CLAUDE.md](CLAUDE.md) tells Claude how this project works.
2. Claude pushes a branch. Open a pull request from the session, or ask Claude to.
3. A minute or two later, the pull request gets a comment with a **Test this on your phone** link. It opens `preview.html`: the TV on top and up to four players underneath, with the sample game already running.
4. To change something, reply in the Claude session. Each push updates the link in the comment.
5. Merge in the GitHub app. `main` goes live in a couple of minutes, so don't merge during the party.

Previews use the same Firebase project as the real game, each in its own room. **Restart** in the preview deletes its test room and opens another. A change to `database.rules.json` has to be published by hand in the Firebase console (Realtime Database → Rules).

## The game folder

Make a folder on the laptop like the one in [`examples/sample-game`](examples/sample-game):

```
my-game/
  quotes.csv        ← the quotes (required)
  game.json         ← title and settings (optional)
  ambient/          ← party photos for ambient mode (optional)
  photos/           ← photos for mini-games, like Spot the AI (optional)
```

### quotes.csv

```csv
text,speaker,context,date
Who left the oven on?,Sam,Said at Dave's birthday,2026-03-14
"I'm not lost, I'm exploring.",Alex,On the Lake District hike,2026-05-02
```

- `text` and `speaker` are required. `context` is the optional line shown at the reveal. `date` is optional.
- Header names are flexible: `quote`, `who`, `said by` and `notes` work too. Commas, semicolons or tabs all work, so a spreadsheet export is fine. Put quotes that contain commas in "double quotes".
- **Spell each speaker the same way every time.** The four options for each quote are the real speaker plus three others picked at random from all speakers. "Sam" and "sam" would count as two people; the setup screen warns about that.
- **Hide a giveaway** by putting it in [square brackets]: `[Rosa] doesn't need to know`. It can be a name, a place or any words. The TV and phones show a black bar instead, and the TV reveal shows the words highlighted. Ambient mode and Quote of the Year show the whole quote. The setup screen counts the quotes with hidden words.
- Quotes play in file order. Add `"shuffleQuotes": true` to the settings to mix them up.
- Extra quotes beyond `quoteCount` (20) aren't played. They're spares for ambient mode before the game starts.
- Photos must be JPEG, PNG, GIF or WebP. iPhone HEIC files don't show in most browsers, so export them as JPEG.

You can also put the quotes straight into `game.json` as `"quotes": [{ "text": "…", "speaker": "…", "context": "…" }]`.

### game.json

```json
{
  "title": "The Quote Game 2026",
  "quotesFile": "quotes.csv",
  "settings": { "quoteCount": 20, "quoteSeconds": 20 },
  "miniGames": [],
  "ambient": { "folder": "ambient", "photos": [], "quotes": [] }
}
```

- `ambient.photos` lists extra photos from elsewhere in the folder.
- `ambient.quotes` adds quotes that are only for ambient mode, never the quiz.

All `settings` are optional:

| Setting | Default | |
|---|---|---|
| `quoteCount` | 20 | Quotes played on the night. |
| `shuffleQuotes` | false | Shuffle instead of file order. |
| `options` | 4 | Answer options per quote (2 to 8). |
| `quoteSeconds` | 20 | Time to answer. It ends early once everyone connected has answered. |
| `revealSeconds` | 12 | How long the reveal stays up. |
| `leaderboardSeconds` | 8 | How long the leaderboard stays up. |
| `pointsCorrect` / `pointsFastest` | 100 / 25 | Points for a correct answer / bonus for the single fastest correct one (ties share it). |
| `leaderboardSize` | 10 | Rows on the TV. Phones always show their own rank. |
| `blockSize` | 5 | Mini-game slots fall after every this-many quotes. |
| `miniGameIntroSeconds` / `miniGameRevealSeconds` | 6 / 8 | |
| `podiumStepSeconds` | 3 | Pause between 3rd, 2nd and 1st on the podium. |
| `qotyVoteSeconds` | 90 | Quote of the Year voting time. It ends early once everyone has voted. |
| `qotyRevealStepSeconds` | 5 | |
| `ambientSeconds` | 9 | Time per ambient slide. |
| `sounds` | true | Sound effects on the TV. M turns them on and off during the game. |

### Spot the AI

A real photo of the group, changed with AI. The TV shows the changed photo, and halfway through the time to answer a lettered grid (A1, A2 …) appears over it. Everyone taps the square on their phone where they think the change is. The reveal shows the AI photo on its own, then fades the real photo in over it so everyone can see what changed. Then it puts the two side by side, with the right squares lit up and everyone's selfie in the square they picked.

The photos are only shown on the TV. Phones get a blank grid of the same shape, never the photo.

1. Put each pair in the game folder, named like `photos/beach.jpg` and `photos/beach-ai.jpg`. JPEG, not HEIC.
2. On the laptop, open `spot-the-ai.html` (there's a link at the bottom of the TV's setup screen) and choose the game folder. It pairs the photos, shades what changed, and draws a box round the biggest change. Fix the box if it's wrong: drag to draw one, × to remove one. **Show the grid** shows which squares will count. A caption is optional; it's shown at the reveal.
3. **Download game.json** and put it in the folder in place of the old one, or **Copy** the entry into the `miniGames` list yourself. Then load the folder on the TV again.

The entry looks like this. Add `"after"` to choose which quote it follows:

```json
{ "type": "spot-the-ai", "after": 10, "rounds": [
  { "real": "photos/beach.jpg", "ai": "photos/beach-ai.jpg", "aspect": 1.333, "areas": [[62, 30, 10, 12]], "caption": "Sam never had a moustache" }
] }
```

- `areas`: one box per change, as left, top, width and height in percent of the photo. A square counts as right if a box covers a fifth of it, or a fifth of the box is in it.
- Scoring is like a quote: 100 for a right square, plus 25 for the fastest right one.
- Optional, for the whole entry or for one round: `"seconds"` to answer (25), `"revealSeconds"` (20), `"grid": [6, 4]` for the columns and rows (it picks about 20 squares to suit the photo), and `"prompt"`.
- The sample game plays two made-up rounds after quote 2, so the preview reaches it quickly.

## On the night

1. Plug the laptop into the TV, open `tv.html` in Chrome or Edge, and press **F** for full screen.
2. **Choose folder** (or drag the folder onto the page). Check the summary and any warnings, then **Create room**.
3. Check the sound: the laptop should be playing through the TV or a speaker. Press **M** twice in the lobby to hear a test blip.
4. The lobby shows the QR code and the room code. People scan, pick a name, and take a selfie or skip it. If they're quoted, they can say which speaker they are, and their selfie then shows up when their quote is revealed.
5. Press **Enter** to start. After that it runs itself: quote → reveal → leaderboard → next quote … → winner podium.
6. Press **Space** for Quote of the Year. Everyone ranks their top 3 on their phone, and the TV lights up each person as they vote. Then come 3rd, 2nd and the winner, and **Space** again for every quote ranked.
7. When the party's over: **H → End game and delete room** removes the room, players, selfies and answers from Firebase. The game folder on the laptop is untouched.

| Key | |
|---|---|
| Enter | Start the game (from the lobby). |
| Space | Skip ahead to the next step. |
| P | Pause / resume. Phones show "Paused" and the timer freezes. |
| M | Sound effects on / off. |
| E (twice) | End the quiz early and go straight to the winner. |
| A | Ambient mode on/off. It pauses a running game; press P to carry on. |
| H | Host menu: rename or remove players, end the game. You can also click a player in the lobby. |
| F | Full screen. |
| ? | List of keys. |
| Esc | Close whatever is open. |

**Ambient mode:**
- Shows the party photos with a slow pan, quotes, a wall of everyone's selfies, and the clock. On 31 December the clock counts down to midnight.
- While a room is open, a corner card shows the QR code so people can still join.
- It never shows a quote the quiz hasn't played yet: before the game it uses spares and ambient-only quotes, and each game quote joins the loop once it has been played.
- The setup screen has **Ambient mode only** for running it without a game.

### If something goes wrong

- **A phone refreshes, locks or drops Wi-Fi:**
  - Opening the link again brings the player back as themselves, with their score.
  - An answer sent while offline still counts if it reaches Firebase before the timer ends, and not after.
  - Players who leave are greyed out.
- **The TV refreshes or the laptop restarts:** open `tv.html` again. The game folder is kept in the browser, so the game picks up where it left off; the current quote restarts its timer.
  - If the browser lost the folder, it asks for the same folder again.
  - Opening `tv.html` in a second tab takes over, and the old tab steps aside.
- **No sound after a refresh:** browsers block sound until you press a key or click on the page. Pressing F for full screen is enough. Otherwise press M, and check the laptop's volume and sound output.
- **Someone joins late:** they start on 0 from the next quote.
- **A rude or duplicated name:** H → Rename, or Remove. Names must be unique in the room ("That name's taken, try another").

## Limits

- **100 simultaneous connections** on the free plan: plenty for 10 to 20 people plus the TV.
- Selfies are 256×256 JPEGs, capped at about 45 KB each and usually much smaller. They're stored in the database because Cloud Storage isn't free. A party of 20 uses about 1 MB of the 1 GB allowance.
- Quotes reach Firebase one at a time as they are played. Mini-game photos never do: they are shown only on the TV, and Spot the AI sends phones only the grid's shape.

## Testing locally

You need Node.js and Java 21 or later (the Firebase emulators run on Java).

```sh
npm install -g firebase-tools
npm run emulators      # auth on :9099, database on :9000, using database.rules.json
npm run serve          # http://localhost:8080
npm test               # unit tests for scoring, ties, Quote of the Year tally, CSV, plan
```

Open `http://localhost:8080/tv.html?emu=1` and load `examples/sample-game`. The join link carries `emu=1` too. Each player needs a separate browser profile or a private window, because tabs in the same browser share one sign-in and so count as the same player. To try it with real phones, use your real Firebase project and the GitHub Pages site.

## Files

```
index.html, tv.html        the two pages
preview.html               the TV and players on one screen, for testing
spot-the-ai.html           marks where the AI changed each photo, for Spot the AI
.github/workflows/         unit tests, and publishing the site and previews
CLAUDE.md                  instructions for Claude
database.rules.json        Firebase security rules
js/firebase-config.js      your Firebase settings
js/settings.js             default game settings
js/scoring.js              scoring, standings, ties, Quote of the Year tally
js/tv/                     TV: setup, referee, screens, host keys, sounds, ambient mode
js/phone/                  phone: join, selfie, answer, vote
js/minigames/              the mini-game framework and the mini-games (Spot the AI)
js/tools/                  the Spot the AI marking page
css/                       styles
vendor/qrcode.mjs          QR code generator (qrcode-generator, MIT)
examples/sample-game/      a made-up game folder to try it with
tests/                     unit tests
```
