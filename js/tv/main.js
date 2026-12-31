// The TV page: load the game folder, create a room, then referee the game.
import {
  connect, isConfigured, usingEmulator, roomRef, get, set, update, remove, serverTimestamp, onConnectionChange, withEmuParam,
} from '../fb.js';
import { h, clear, plural, makeRoomCode, randomId, hashString } from '../util.js';
import { filesFromInput, filesFromDrop, tidyEntries, readGame, assetResolver } from './gamefile.js';
import { idbGet, idbSet } from './store.js';
import { buildPlan } from './plan.js';
import { getMiniGame, listMiniGames } from '../minigames/index.js';
import { RoomStore } from './room.js';
import { Referee } from './referee.js';
import { Views } from './views.js';
import { HostControls, toast, toggleFullscreen } from './host.js';
import { Ambient } from './ambient.js';
import { setUpSounds, useSoundSetting } from './sounds.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
// preview.html opens this page with ?sample=1: it loads the made-up sample game and opens a room by itself.
// Its room is remembered separately, because previews share a web address (and so storage) with the real game.
const sampleMode = params.get('sample') === '1';
const ROOM_KEY = sampleMode ? `quotegame.sample.room:${location.pathname}` : 'quotegame.tv.room';
// Every file in examples/sample-game. A static site can't list a folder, so a new sample file is added here too.
const SAMPLE_FILES = ['game.json', 'quotes.csv', 'photos/party.svg', 'photos/party-ai.svg', 'photos/hike.svg', 'photos/hike-ai.svg'];
let uid = null;
let loaded = null;     // the game folder that's loaded, plus its plan
let session = null;    // the room being run
let setupAmbient = null;
let pendingResume = null; // { room, seed, fingerprint } when a room is waiting for its game folder

async function boot() {
  setUpSounds();
  if (!isConfigured()) return showNotConfigured();
  showMessage('Connecting to Firebase…');
  try {
    uid = await connect();
  } catch (err) {
    return showMessage(`Couldn't sign in to Firebase (${err.code || err.message}). Check that Anonymous sign-in is turned on: see the README.`);
  }
  watchConnection();
  if (sampleMode) return bootSample();
  const saved = await idbGet('game').catch(() => null);
  if (saved?.entries?.length) loaded = await prepare(saved.entries, saved.seed, saved.sourceName);

  const savedRoom = localStorage.getItem(ROOM_KEY);
  if (savedRoom) {
    let meta = null;
    try { meta = (await get(roomRef(savedRoom, 'meta'))).val(); } catch { /* treated as gone */ }
    if (meta && meta.host === uid) {
      if (loaded?.game && meta.fingerprint === loaded.fingerprint) {
        if (loaded.seed !== meta.seed) loaded = await prepare(loaded.entries, meta.seed, loaded.sourceName);
        return startRoom(savedRoom, { resumed: true });
      }
      pendingResume = { room: savedRoom, seed: meta.seed, fingerprint: meta.fingerprint };
    } else {
      localStorage.removeItem(ROOM_KEY);
    }
  }
  showSetup();
}

/** Picks the sample room back up after a refresh, or opens a new one. ?fresh=1 always starts again. */
async function bootSample() {
  showMessage('Loading the sample game…');
  const entries = await Promise.all(SAMPLE_FILES.map(async (path) => {
    const res = await fetch(`examples/sample-game/${path}`);
    if (!res.ok) throw new Error(`couldn't load the sample game's ${path} (${res.status})`);
    return { path, file: await res.blob() };
  }));
  loaded = await prepare(entries, randomId(8), 'the sample game');
  if (!loaded.plan) return showSetup();

  const savedRoom = localStorage.getItem(ROOM_KEY);
  if (savedRoom) {
    const meta = (await get(roomRef(savedRoom, 'meta')).catch(() => null))?.val();
    if (meta?.host === uid) {
      if (params.get('fresh') !== '1' && meta.fingerprint === loaded.fingerprint) {
        loaded = await prepare(entries, meta.seed, loaded.sourceName);
        return startRoom(savedRoom, { resumed: true });
      }
      await remove(roomRef(savedRoom)).catch((err) => console.warn('Could not delete the old sample room', err));
    }
    localStorage.removeItem(ROOM_KEY);
  }
  return createRoom();
}

function fingerprint(game) {
  if (!game) return null;
  return String(hashString(game.quotes.map((q) => `${q.text}\u0001${q.speaker}`).join('\u0002')));
}

async function prepare(entries, seed, sourceName) {
  const result = await readGame(entries);
  const asset = assetResolver(result.assets);
  let plan = null;
  if (result.game) {
    plan = buildPlan({ game: result.game, settings: result.game.settings, seed, getMiniGame, asset });
  }
  const warnings = [...result.warnings, ...(plan?.warnings || [])];
  return { ...result, warnings, entries, seed, sourceName, asset, plan, fingerprint: fingerprint(result.game) };
}

async function loadEntries(rawEntries, sourceName) {
  const entries = tidyEntries(rawEntries);
  if (!entries.length) {
    toast('No quotes file or photos found there.');
    return;
  }
  showMessage('Reading the game folder…');
  let next = await prepare(entries, randomId(8), sourceName);
  if (pendingResume && next.fingerprint === pendingResume.fingerprint) {
    next = await prepare(entries, pendingResume.seed, sourceName);
  }
  loaded = next;
  if (loaded.game) {
    try {
      await idbSet('game', { entries, seed: loaded.seed, sourceName, savedAt: Date.now() });
    } catch (err) {
      console.warn('Could not save the game folder in this browser', err);
      loaded.warnings.push('This browser could not keep a copy of the folder, so after a refresh you will need to load it again.');
    }
  }
  if (pendingResume && loaded.fingerprint === pendingResume.fingerprint) {
    const { room } = pendingResume;
    pendingResume = null;
    return startRoom(room, { resumed: true });
  }
  showSetup();
}

// ----- screens before the game -------------------------------------------------------------------------

function showMessage(text) {
  clear(app).appendChild(h('div.setup', null, h('div.setup-card.center', null, h('p', null, text))));
}

function showNotConfigured() {
  clear(app).appendChild(h('div.setup', null,
    h('header.setup-head', null, h('h1.wordmark', null, 'The Quote Game'), h('p.muted', null, 'Host setup')),
    h('section.setup-card', null,
      h('h2', null, 'Connect Firebase first'),
      h('ol.steps', null,
        h('li', null, 'Create a free Firebase project and add a Web app.'),
        h('li', null, 'Turn on Authentication → Sign-in method → Anonymous.'),
        h('li', null, 'Create a Realtime Database and publish the rules from database.rules.json.'),
        h('li', null, 'Paste the web app config into js/firebase-config.js and push to GitHub.')),
      h('p.muted', null, 'The README walks through each step. To try it locally with the Firebase emulators, open this page with ?emu=1.'))));
}

function showSetup({ message } = {}) {
  setupAmbient?.stop();
  const folderInput = h('input', { type: 'file', hidden: true, multiple: true });
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.addEventListener('change', () => folderInput.files.length && loadEntries(filesFromInput(folderInput.files), folderName(folderInput.files)));
  const fileInput = h('input', { type: 'file', hidden: true, multiple: true, accept: '.csv,.tsv,.json,image/*' });
  fileInput.addEventListener('change', () => fileInput.files.length && loadEntries(filesFromInput(fileInput.files), fileInput.files[0].name));

  const ok = loaded?.game && loaded.plan;
  const root = h('div.setup', null,
    h('header.setup-head', null,
      h('div.kicker', null, 'New Year’s Eve'),
      h('h1.wordmark', null, 'The Quote Game'),
      h('p.muted', null, 'Host setup · this laptop runs the game, so keep this tab open')),
    message ? h('div.banner', null, message) : null,
    pendingResume ? h('div.banner.is-warning', null,
      `Room ${pendingResume.room} is still running. Load the same game folder to pick it up where it left off.`,
      h('button.btn.btn-small', { type: 'button', onclick: () => { localStorage.removeItem(ROOM_KEY); pendingResume = null; showSetup(); } }, 'Forget that room')) : null,
    h('section.setup-card.drop-zone', null,
      h('h2', null, ok ? 'Game folder' : '1. Load your game folder'),
      h('p', null, 'The folder with your quotes.csv or game.json, and any photos. It stays on this laptop: quotes go to Firebase one at a time as they are played, photos never do.'),
      h('div.btn-row', null,
        h('button.btn.btn-primary', { type: 'button', onclick: () => folderInput.click() }, ok ? 'Load a different folder' : 'Choose folder'),
        h('button.btn', { type: 'button', onclick: () => fileInput.click() }, 'Choose files'),
        h('span.muted', null, 'or drag the folder onto this page')),
      folderInput, fileInput),
    loaded ? summaryCard(loaded) : null,
    h('section.setup-card', null,
      h('h2', null, '2. Open the room'),
      h('p', null, 'Creates a room code and QR code for guests to join. Plug the laptop into the TV and press F for full screen.'),
      h('div.btn-row', null,
        h('button.btn.btn-primary.btn-big', { type: 'button', disabled: !ok, onclick: (e) => { e.currentTarget.disabled = true; createRoom(); } }, 'Create room'),
        h('button.btn', { type: 'button', disabled: !ok, onclick: () => startSetupAmbient() }, 'Ambient mode only'),
        h('button.btn', { type: 'button', onclick: () => toggleFullscreen() }, 'Full screen'))),
    h('footer.setup-foot.muted', null,
      usingEmulator ? 'Using the local Firebase emulators. ' : '',
      'Keys during the game: Enter start · Space skip · P pause · M sound · H host menu · A ambient · ? all keys',
      h('br'),
      h('a', { href: 'spot-the-ai.html', target: '_blank', rel: 'noopener' }, 'Mark the photos for Spot the AI')));

  root.addEventListener('dragover', (e) => { e.preventDefault(); root.classList.add('is-dragging'); });
  root.addEventListener('dragleave', (e) => { if (e.target === root) root.classList.remove('is-dragging'); });
  root.addEventListener('drop', async (e) => {
    e.preventDefault();
    root.classList.remove('is-dragging');
    const entries = await filesFromDrop(e.dataTransfer);
    if (entries.length) loadEntries(entries, entries[0].path.split('/')[0]);
  });
  clear(app).appendChild(root);
}

function folderName(files) {
  const first = files[0];
  return (first.webkitRelativePath || first.name).split('/')[0];
}

function summaryCard(l) {
  if (!l.game) {
    return h('section.setup-card.summary', null,
      h('h2', null, `Couldn't use ${l.sourceName || 'that folder'}`),
      h('ul.issues.is-error', null, l.errors.map((e) => h('li', null, e))),
      l.warnings.length ? h('ul.issues', null, l.warnings.map((w) => h('li', null, w))) : null);
  }
  const { game, plan } = l;
  const counts = new Map();
  game.quotes.forEach((q) => counts.set(q.speaker, (counts.get(q.speaker) || 0) + 1));
  const minis = plan.steps.filter((s) => s.type === 'minigame');
  const hiddenCount = plan.playedQuotes.filter((q) => q.marked).length;
  const installed = listMiniGames();
  const s = game.settings;
  const quoteSecs = plan.quoteTotal * (s.quoteSeconds + s.revealSeconds + s.leaderboardSeconds);
  const miniSecs = minis.reduce((sum, m) => sum + s.miniGameIntroSeconds + s.leaderboardSeconds
    + m.questions.reduce((t, q) => t + q.seconds + (q.revealSeconds ?? s.miniGameRevealSeconds), 0), 0);
  const minutes = Math.round((quoteSecs + miniSecs + s.qotyVoteSeconds + 120) / 60);
  return h('section.setup-card.summary', null,
    h('div.summary-head', null,
      h('h2', null, game.title),
      h('span.muted', null, l.sourceName ? `from ${l.sourceName}` : '')),
    h('dl.facts', null,
      h('dt', null, 'Quotes'), h('dd', null, `${plan.quoteTotal} to play${plan.spares.length ? `, ${plan.spares.length} spare` : ''} · ${s.options} options each · ${s.quoteSeconds} s to answer${hiddenCount ? ` · ${hiddenCount} with [hidden] words` : ''}`),
      h('dt', null, 'Speakers'), h('dd.chips', null, [...counts].map(([name, n]) => h('span.chip', null, name, h('small', null, ` ×${n}`)))),
      h('dt', null, 'Mini-games'), h('dd', null, minis.length
        ? minis.map((m) => `${m.name} after quote ${m.after}`).join(' · ')
        : installed.length ? 'None set in the game file: the quotes run straight through.' : 'None installed yet: the quotes run straight through.'),
      h('dt', null, 'Ambient'), h('dd', null, `${plural(game.ambient.photos.length, 'photo')} from the ${s.ambientFolder}/ folder · ${plural(plan.spares.length + game.ambient.quotes.length, 'spare quote')} until the game quotes have been played`),
      h('dt', null, 'Running time'), h('dd', null, `about ${minutes} minutes`)),
    l.warnings.length ? h('div', null, h('h3', null, 'Worth checking'), h('ul.issues', null, l.warnings.map((w) => h('li', null, w)))) : null);
}

function startSetupAmbient() {
  if (!loaded?.plan) return;
  setupAmbient = new Ambient({
    game: loaded.game, plan: loaded.plan, asset: loaded.asset, getRoom: () => null,
    onStop: () => document.removeEventListener('keydown', onSetupKey),
  });
  document.addEventListener('keydown', onSetupKey);
  setupAmbient.start();
}

function onSetupKey(e) {
  if (['Escape', 'a', 'A', ' ', 'Enter'].includes(e.key)) {
    e.preventDefault();
    setupAmbient?.stop();
  } else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
}

// ----- the room ----------------------------------------------------------------------------------------

async function createRoom() {
  const { game, plan, seed } = loaded;
  for (let attempt = 0; attempt < 12; attempt++) {
    const code = makeRoomCode();
    try {
      if ((await get(roomRef(code, 'meta'))).exists()) continue;
      await set(roomRef(code), {
        meta: {
          host: uid,
          createdAt: serverTimestamp(),
          title: game.title,
          speakers: plan.speakers,
          quoteTotal: plan.quoteTotal,
          seed,
          fingerprint: loaded.fingerprint,
        },
        state: { stage: 'lobby', seq: 1, paused: false },
      });
      localStorage.setItem(ROOM_KEY, code);
      return startRoom(code, {});
    } catch (err) {
      console.warn('Room code attempt failed', code, err);
      if (attempt === 11) {
        toast(`Couldn't create a room: ${err.message}`);
        showSetup();
      }
    }
  }
  return null;
}

async function startRoom(code, { resumed }) {
  setupAmbient?.stop();
  showMessage(`Opening room ${code}…`);
  const store = new RoomStore(code);
  await store.start();
  if (!store.data.meta) {
    store.stop();
    localStorage.removeItem(ROOM_KEY);
    return showSetup({ message: `Room ${code} no longer exists.` });
  }
  const hostSession = randomId(12);
  await update(roomRef(code, 'meta'), { hostSession });

  const { game, plan, asset } = loaded;
  useSoundSetting(game.settings.sounds);
  const joinUrl = withEmuParam(new URL(`./?room=${code}`, location.href)).toString();
  const root = h('div.tv-root');
  clear(app).appendChild(root);

  const referee = new Referee({
    room: code, store, plan, settings: game.settings,
    onError: (err) => { console.error(err); toast(`Something went wrong: ${err.message}`); },
  });
  const ambient = new Ambient({ game, plan, asset, getRoom: () => ({ room: code, joinUrl, store }) });
  let host = null;
  const views = new Views({
    root, store, plan, settings: game.settings, game, asset, joinUrl, room: code,
    onPlayerClick: (playerId) => host?.openPanel(playerId),
  });
  host = new HostControls({ store, referee, ambient, room: code, onDeleted: () => endSession('Room deleted. Thanks for playing!') });
  session = { code, store, referee, views, host, ambient };
  if (sampleMode && window.parent !== window) window.parent.postMessage({ type: 'quotegame:room', room: code }, location.origin);

  store.onChange((nodes, data) => {
    if (session?.code !== code) return;
    if (!data.meta) {
      endSession('The room was deleted.');
      return;
    }
    if (data.meta.hostSession && data.meta.hostSession !== hostSession) {
      takenOver();
      return;
    }
    views.render(nodes);
    host.update();
    ambient.update();
  });
  views.render(new Set(['state']));
  if (resumed) toast(`Picked up room ${code} where it left off.`);
  referee.resume();
}

function teardown() {
  if (!session) return;
  session.referee.stop();
  session.ambient.stop();
  session.host.destroy();
  session.views.destroy();
  session.store.stop();
  session = null;
}

function endSession(message) {
  teardown();
  localStorage.removeItem(ROOM_KEY);
  showSetup({ message });
}

function takenOver() {
  teardown();
  clear(app).appendChild(h('div.setup', null, h('section.setup-card.center', null,
    h('h2', null, 'This game moved to another window'),
    h('p', null, 'The room is now being run from another tab or window. Only one TV page can referee at a time.'),
    h('button.btn.btn-primary', { type: 'button', onclick: () => location.reload() }, 'Run it from here instead'))));
}

function watchConnection() {
  const banner = h('div.offline-banner', { role: 'status' }, 'Reconnecting to Firebase…');
  document.body.appendChild(banner);
  let timer;
  onConnectionChange((online) => {
    clearTimeout(timer);
    if (online) banner.classList.remove('is-visible');
    else timer = setTimeout(() => banner.classList.add('is-visible'), 2500);
  });
}

boot().catch((err) => {
  console.error(err);
  showMessage(`Something went wrong starting up: ${err.message}`);
});
