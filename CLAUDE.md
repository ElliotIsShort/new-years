# The Quote Game

A New Year's Eve party quiz: a TV page (`tv.html`) and a phone page (`index.html`), on GitHub Pages and Firebase. README.md covers setup, the game folder, settings and host keys. Read it before changing behaviour.

Elliot usually prompts, reviews and tests from a phone. Keep pull requests small, one idea each, and write for someone reading on a small screen.

## Rules

- **This repo is public.** Never commit real quotes, guests' names or party photos, even if they come up in a prompt. Use made-up ones like those in `examples/sample-game`. Real ones go in the game folder on the laptop.
- **Merging to `main` puts it live** within a couple of minutes. Work on a branch and open a pull request; never push to `main` or merge.
- **No build step, server or paid plan.** Plain ES modules, Firebase from the CDN import map, and the free Spark plan (Realtime Database and Anonymous sign-in only: no Cloud Functions or Cloud Storage).
- **The TV is the referee.** It runs the timer, scores answers and moves the game on. Phones only show what the TV has published and write their own player, selfie, answer and vote.
- **Use relative links and paths.** Previews are served from a subfolder (`/new-years/pr-12/abc1234/`).
- **Database rules aren't deployed by merging.** Previews and the live game share one Firebase project and its published rules. If a change needs `database.rules.json` edited, say so at the top of the PR: Elliot has to paste the new rules into the Firebase console, and the preview won't work until then. Keep rule changes compatible with the version on `main`.
- The key in `js/firebase-config.js` is a public Firebase web key. It isn't a leak, so leave it there.

## Decisions from the original spec

- 10 to 20 guests, at least 15 quotes, 4 options per quote.
- Hosts control the game from the laptop keyboard. Controls on the host's own phone were a "nice to have" and aren't built.
- The first tap on an answer is final. No penalties. Players may vote for their own quotes in Quote of the Year.
- Photos are only ever shown on the TV and never sent to Firebase. Selfies are the exception.
- A refresh on any device must resume the game. Late joiners start on 0 from the next quote.
- The spec said to build only the framework for mini-games. Add a mini-game when Elliot asks for one, following `js/minigames/README.md`.

## Before opening a pull request

1. Run `npm test`. It needs no install. Add tests for changes to scoring, the plan, CSV or settings.
2. Check that a change works in `preview.html`, which shows the TV and players together. The emulators need `firebase-tools` and Java; if you can't run them, say in the PR that it wasn't tried in a browser.
3. If you add something that needs content to show up (a setting, a mini-game, a new column), add made-up content to `examples/sample-game` so the preview shows it.
4. In the PR description give: what changed, in plain words; **How to test on your phone**, as a few steps in the preview; and anything to do by hand.

The "Site and previews" workflow posts the test link on the pull request.
