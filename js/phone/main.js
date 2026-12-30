// The phone page: join with a name and selfie, then follow the TV — answer, see how you did, vote.
// The phone never decides anything; it shows whatever stage the TV has published, so a phone that wakes
// from sleep or reloads lands in the right place.
import {
  connect, isConfigured, roomRef, onValue, get, set, update, serverTimestamp, onDisconnect, serverNow,
  onConnectionChange, ref, db,
} from '../fb.js';
import { h, clear, nameKey, cleanName, normalizeRoomCode, ordinal, OPTION_LETTERS, plural, gridLabel, withBlanks } from '../util.js';
import { avatar } from '../avatar.js';
import { makeSelfie } from './selfie.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let room = normalizeRoomCode(params.get('room'));
let uid = null;

const data = {
  meta: undefined, state: null, current: null, me: undefined, selfie: null, playerCount: 0,
  myAnswer: undefined, reveal: null, myResult: undefined, myScore: null, final: null, qotyList: null, myVote: undefined,
};
let wasJoined = false;
let removedNotice = false;
let pendingAnswer = null;  // { qid, choice } while the answer is on its way
let lateAnswer = null;     // qid of an answer the database refused
let qotyPicks = { first: null, second: null, third: null };
let qotySending = false;
let screenKey = null;
let unsubs = [];
let qidUnsubs = [];
let watchedQid = null;
let timerRaf = null;

const header = h('header.phone-head');
const main = h('main.phone-main');
const pausedBar = h('div.phone-paused', null, 'Paused · hang tight');
const offlineBar = h('div.phone-offline', null, 'Reconnecting…');

async function start() {
  if (!isConfigured()) {
    clear(app).appendChild(h('div.phone-main', null, card('Not set up yet', 'The host still needs to connect this game to Firebase.')));
    return;
  }
  clear(app).append(offlineBar, header, pausedBar, main);
  if (!room) {
    render();
    return;
  }
  render();
  uid = await connect();
  onConnectionChange((online) => {
    offlineBar.classList.toggle('is-visible', !online);
    if (online) armPresence();
  });
  subscribe();
}

function subscribe() {
  unsubs.forEach((u) => u());
  unsubs = [];
  const watch = (path, fn) => unsubs.push(onValue(roomRef(room, path), (snap) => { fn(snap.val()); render(); },
    (err) => console.warn(`Can't read ${path}:`, err.message)));
  watch('meta', (v) => {
    data.meta = v;
    if (!v) cleanupPresence();
  });
  watch('state', (v) => {
    data.state = v;
    watchQid(v?.qid || null);
  });
  watch('current', (v) => { data.current = v; });
  watch('players', (v) => {
    const players = v || {};
    const me = players[uid] || null;
    if (me && !data.me) armPresence(me);
    if (!me && wasJoined && data.meta) removedNotice = true;
    if (me) { wasJoined = true; removedNotice = false; }
    data.me = me;
    data.playerCount = Object.keys(players).length;
  });
  watch(`selfies/${uid}`, (v) => { data.selfie = v; });
  watch(`scores/${uid}`, (v) => { data.myScore = v; });
  watch('final', (v) => { data.final = v; });
  watch('qoty/list', (v) => { data.qotyList = v; });
  watch(`qoty/votes/${uid}`, (v) => { data.myVote = v; });
  setInterval(() => document.visibilityState === 'visible' && tickTimer(), 1000);
}

function watchQid(qid) {
  if (qid === watchedQid) return;
  qidUnsubs.forEach((u) => u());
  qidUnsubs = [];
  watchedQid = qid;
  data.myAnswer = undefined;
  data.reveal = null;
  data.myResult = undefined;
  if (!qid) return;
  const watch = (path, fn) => qidUnsubs.push(onValue(roomRef(room, path), (snap) => {
    if (watchedQid !== qid) return;
    fn(snap.val());
    render();
  }, () => {}));
  watch(`answers/${qid}/${uid}`, (v) => { data.myAnswer = v; });
  watch(`reveal/${qid}`, (v) => { data.reveal = v; });
  watch(`results/${qid}/${uid}`, (v) => { data.myResult = v; });
}

// ----- presence ----------------------------------------------------------------------------------------

let presenceRef = null;
function armPresence(me = data.me) {
  if (!me || !uid || !room) return;
  presenceRef = roomRef(room, `players/${uid}/online`);
  onDisconnect(presenceRef).set(false).catch(() => {});
  set(presenceRef, true).catch(() => {});
}

function cleanupPresence() {
  if (presenceRef) onDisconnect(presenceRef).cancel().catch(() => {});
  presenceRef = null;
}

// ----- rendering ---------------------------------------------------------------------------------------

function currentKey() {
  if (!room) return 'enter-code';
  if (data.meta === undefined || (data.meta && data.me === undefined)) return 'loading';
  if (data.meta === null) return wasJoined ? 'ended' : 'not-found';
  if (!data.me) return 'join';
  const s = data.state || {};
  const qid = s.qid;
  switch (s.stage) {
    case 'lobby': return `lobby:${data.me.name}:${data.me.speaker || ''}:${(data.selfie || '').length}`;
    case 'question': {
      const answered = data.myAnswer?.choice ?? (pendingAnswer?.qid === qid ? pendingAnswer.choice : '');
      return `question:${qid}:${answered}:${data.myAnswer ? 'saved' : ''}:${s.open}:${data.current?.qid === qid}:${lateAnswer === qid}`;
    }
    case 'reveal': return `reveal:${qid}:${data.reveal ? 1 : 0}:${data.myResult ? data.myResult.points : 'x'}`;
    case 'leaderboard': return `leaderboard:${s.step}:${data.myScore?.rank}:${data.myScore?.score}`;
    case 'intro': return `intro:${s.step}`;
    case 'winner': return `winner:${s.hold ? 1 : 0}`;
    case 'qotyVote': return `qotyVote:${data.myVote ? 1 : 0}:${s.open}:${Object.keys(data.qotyList || {}).length}`;
    case 'qotyReveal':
    case 'qotyList': return 'qotyWatch';
    case 'final': return 'final';
    default: return 'waiting';
  }
}

let renderQueued = false;
/** Several database events can arrive for one change on the TV; draw once they have all landed. */
function render() {
  if (renderQueued) return;
  renderQueued = true;
  queueMicrotask(() => {
    renderQueued = false;
    draw();
  });
}

function draw() {
  renderHeader();
  pausedBar.classList.toggle('is-visible', Boolean(data.state?.paused && data.me));
  const key = currentKey();
  if (key === screenKey) return;
  screenKey = key;
  cancelAnimationFrame(timerRaf);
  const screen = buildScreen(key.split(':')[0]);
  clear(main).appendChild(screen);
  window.scrollTo(0, 0); // the page scrolls, not main: without this, answer A can start out of sight on a small phone
  tickTimer();
}

function renderHeader() {
  clear(header);
  header.hidden = !data.me;
  if (!data.me) return;
  const score = data.myScore;
  header.append(
    avatar(uid, data.me, data.selfie, 'avatar-sm'),
    h('div.head-name', null, data.me.name),
    score ? h('div.head-score', null, h('b', null, String(score.score)), ' pts', score.rank ? ` · ${ordinal(score.rank)}` : '') : h('div.head-score', null, `Room ${room}`));
}

function buildScreen(kind) {
  switch (kind) {
    case 'enter-code': return enterCodeScreen();
    case 'not-found': return enterCodeScreen(`There's no game with the code ${room}. Check the code on the TV.`);
    case 'loading': return h('div.center-screen', null, h('div.spinner'), h('p.muted', null, 'Connecting…'));
    case 'ended': return card('That’s a wrap!', 'The host has closed this game. Happy New Year!');
    case 'join': return joinScreen();
    case 'lobby': return lobbyScreen();
    case 'question': return questionScreen();
    case 'reveal': return revealScreen();
    case 'leaderboard': return leaderboardScreen();
    case 'intro': return introScreen();
    case 'winner': return winnerScreen();
    case 'qotyVote': return qotyVoteScreen();
    case 'qotyWatch': return card('Quote of the Year', 'Eyes on the TV for the results!');
    case 'final': return finalScreen();
    default: return card('Hang on', 'Waiting for the TV…');
  }
}

function card(title, text, ...extra) {
  return h('div.card.center-card', null, h('h1', null, title), text ? h('p', null, text) : null, ...extra);
}

// ----- before joining ----------------------------------------------------------------------------------

function enterCodeScreen(problem) {
  const input = h('input.code-input', {
    type: 'text', inputmode: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
    maxlength: '8', placeholder: 'K7QX', value: room || '', 'aria-label': 'Room code',
  });
  const go = (e) => {
    e.preventDefault();
    const code = normalizeRoomCode(input.value);
    if (code.length < 4) return;
    const url = new URL(location.href);
    url.searchParams.set('room', code);
    location.href = url.toString();
  };
  return h('form.card.join-card', { onsubmit: go },
    h('div.kicker', null, 'The Quote Game'),
    h('h1', null, 'Join the game'),
    problem ? h('p.error', null, problem) : h('p', null, 'Type the room code shown on the TV.'),
    input,
    h('button.btn.btn-primary.btn-block', { type: 'submit' }, 'Join'));
}

function joinScreen() {
  let selfie = null;
  let busy = false;
  const speakers = Array.isArray(data.meta?.speakers) ? data.meta.speakers : [];
  const nameInput = h('input.text-input', {
    type: 'text', maxlength: '16', autocomplete: 'nickname', autocapitalize: 'words', enterkeyhint: 'done',
    placeholder: 'Your name', 'aria-label': 'Your name',
  });
  const error = h('p.error', { role: 'alert' });
  const preview = h('div.selfie-preview');
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  fileInput.setAttribute('capture', 'user');
  const selfieBtn = h('button.btn.btn-block', { type: 'button', onclick: () => fileInput.click() }, '📷  Take a selfie');
  const speakerSelect = h('select.text-input', { 'aria-label': 'Are you in the quotes?' },
    h('option', { value: '' }, 'No, or not sure'),
    speakers.map((s) => h('option', { value: s }, `Yes, I’m ${s}`)));
  const joinBtn = h('button.btn.btn-primary.btn-block.btn-big', { type: 'submit' }, 'Join');

  const showPreview = () => {
    clear(preview).appendChild(avatar(uid, { name: nameInput.value || '?' }, selfie, 'avatar-xl'));
    selfieBtn.textContent = selfie ? '📷  Retake selfie' : '📷  Take a selfie';
  };
  nameInput.addEventListener('input', () => { error.textContent = ''; if (!selfie) showPreview(); });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    selfieBtn.disabled = true;
    selfieBtn.textContent = 'Processing…';
    try {
      selfie = await makeSelfie(file);
    } catch (err) {
      error.textContent = err.message;
    }
    selfieBtn.disabled = false;
    showPreview();
  });

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = cleanName(nameInput.value).slice(0, 16);
    if (!name) {
      error.textContent = 'Type a name first.';
      nameInput.focus();
      return;
    }
    busy = true;
    joinBtn.disabled = true;
    joinBtn.textContent = 'Joining…';
    try {
      await joinGame(name, selfie, speakerSelect.value || null);
    } catch (err) {
      error.textContent = err.message;
      busy = false;
      joinBtn.disabled = false;
      joinBtn.textContent = 'Join';
    }
  };

  showPreview();
  return h('form.card.join-card', { onsubmit: submit },
    h('div.kicker', null, `${data.meta?.title || 'The Quote Game'} · room ${room}`),
    h('h1', null, removedNotice ? 'Join again' : 'Join the game'),
    removedNotice ? h('p.notice', null, 'The host took you out of the game. You can join again with a different name.') : null,
    h('label.field-label', null, 'Your name'),
    nameInput,
    preview,
    selfieBtn,
    h('p.muted.small', null, 'Optional. Skip it and you get coloured initials.'),
    fileInput,
    speakers.length ? [h('label.field-label', null, 'Are you in the quotes?'), speakerSelect,
      h('p.muted.small', null, 'Then your selfie shows up next to the things you said.')] : null,
    error,
    joinBtn);
}

async function joinGame(name, selfie, speaker) {
  const key = nameKey(name);
  const owner = (await get(roomRef(room, `names/${key}`))).val();
  if (owner && owner !== uid) throw new Error('That name’s taken, try another.');
  const player = { name, nameKey: key, joinedAt: serverTimestamp(), online: true };
  if (speaker) player.speaker = speaker;
  const changes = { [`names/${key}`]: uid, [`players/${uid}`]: player };
  if (selfie) changes[`selfies/${uid}`] = selfie;
  try {
    await update(roomRef(room), changes);
  } catch (err) {
    console.warn(err);
    const again = (await get(roomRef(room, `names/${key}`)).catch(() => null))?.val();
    if (again && again !== uid) throw new Error('That name’s taken, try another.');
    throw new Error('Couldn’t join. Check your connection and try again.');
  }
}

// ----- lobby -------------------------------------------------------------------------------------------

function lobbyScreen() {
  const speakers = Array.isArray(data.meta?.speakers) ? data.meta.speakers : [];
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  fileInput.setAttribute('capture', 'user');
  const status = h('p.muted.small', { role: 'status' });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    status.textContent = 'Saving your selfie…';
    try {
      await set(roomRef(room, `selfies/${uid}`), await makeSelfie(file));
      status.textContent = '';
    } catch (err) {
      status.textContent = `Couldn’t save that: ${err.message}`;
    }
  });
  const select = h('select.text-input', {
    'aria-label': 'Are you in the quotes?',
    onchange: () => update(roomRef(room, `players/${uid}`), { speaker: select.value || null }).catch(() => {}),
  },
  h('option', { value: '' }, 'Not in the quotes'),
  speakers.map((s) => h('option', { value: s, selected: data.me.speaker === s }, `I’m ${s}`)));
  return h('div.card.lobby-card', null,
    avatar(uid, data.me, data.selfie, 'avatar-xxl'),
    h('h1', null, `You’re in, ${data.me.name}!`),
    h('p', null, 'Keep this page open and watch the TV. The game starts soon.'),
    h('div.btn-col', null,
      h('button.btn.btn-block', { type: 'button', onclick: () => fileInput.click() }, data.selfie ? '📷  Retake selfie' : '📷  Add a selfie'),
      speakers.length ? select : null),
    status, fileInput);
}

// ----- answering ---------------------------------------------------------------------------------------

function questionScreen() {
  const s = data.state;
  const current = data.current;
  if (!current || current.qid !== s.qid) return card('Get ready…', '');
  const eligible = (data.me.joinedAt || 0) <= (s.openAt || 0);
  const answered = data.myAnswer ?? (pendingAnswer?.qid === s.qid ? pendingAnswer : null);
  const input = current.input || {};
  const options = input.options || [];
  const isQuote = current.kind === 'quote';

  const top = [
    h('div.q-title', null, current.title || ''),
    h('div.timer-bar', null, h('div.timer-fill')),
    current.prompt ? h(isQuote ? 'blockquote.q-prompt' : 'div.q-prompt', null, isQuote ? ['“', withBlanks(current.prompt), '”'] : current.prompt) : null,
  ];

  let body;
  if (!eligible) {
    body = h('div.q-status', null, h('div.status-big', null, 'You’re in from the next one'), h('p.muted', null, 'This question opened before you joined.'));
  } else if (lateAnswer === s.qid && !data.myAnswer) {
    body = h('div.q-status.is-late', null, h('div.status-big', null, 'Too late!'), h('p.muted', null, 'That answer arrived after the timer ran out, so it didn’t count.'));
  } else if (answered) {
    const label = input.type === 'slider' ? sliderText(input, answered.choice) : options[answered.choice];
    const plain = input.type === 'slider' ? label : input.type === 'grid' ? `Square ${gridLabel(input.cols, answered.choice)}` : null;
    body = h('div.q-status.is-locked', null,
      h('div.status-big', null, 'Locked in'),
      plain != null ? h('div.locked-pick', null, plain) : h('div.locked-pick', { style: { '--opt': `var(--opt-${answered.choice % 8})` } },
        h('span.opt-letter', null, OPTION_LETTERS[answered.choice]), h('span', null, label ?? '')),
      data.myAnswer ? null : h('p.muted.small', null, 'Sending…'));
  } else if (!s.open) {
    body = h('div.q-status', null, h('div.status-big', null, 'Time’s up!'), h('p.muted', null, 'Eyes on the TV.'));
  } else if (input.type === 'slider') {
    body = sliderInput(input, (value) => sendAnswer(s.qid, value));
  } else if (input.type === 'grid') {
    body = gridInput(input, (cell) => sendAnswer(s.qid, cell));
  } else {
    body = h('div.answer-grid', { class: options.length > 4 ? 'is-many' : '' }, options.map((label, i) =>
      h('button.answer-btn', {
        type: 'button', style: { '--opt': `var(--opt-${i % 8})` },
        onclick: () => sendAnswer(s.qid, i),
      }, h('span.opt-letter', null, OPTION_LETTERS[i]), h('span.answer-label', null, label))));
  }
  return h('div.question-screen', null, ...top, body);
}

function sliderText(input, value) {
  if (Array.isArray(input.labels) && input.labels.length) {
    const i = Math.round((value - input.min) / input.step);
    if (input.labels[i] != null) return String(input.labels[i]);
  }
  return String(value);
}

function sliderInput(input, onLock) {
  const mid = input.min + Math.round((input.max - input.min) / input.step / 2) * input.step;
  const range = h('input.slider', { type: 'range', min: input.min, max: input.max, step: input.step, value: String(mid), 'aria-label': 'Your answer' });
  const value = h('div.slider-value', null, sliderText(input, mid));
  range.addEventListener('input', () => { value.textContent = sliderText(input, Number(range.value)); });
  return h('div.slider-box', null, value, range,
    h('div.slider-ends', null, h('span', null, sliderText(input, input.min)), h('span', null, sliderText(input, input.max))),
    h('button.btn.btn-primary.btn-block.btn-big', { type: 'button', onclick: () => onLock(Number(range.value)) }, 'Lock it in'));
}

/** A blank grid the shape of the photo on the TV, with the same square labels. The photo itself never comes here. */
function gridInput(input, onPick) {
  const cells = Array.from({ length: input.cols * input.rows }, (_, i) => h('button.grid-cell', {
    type: 'button', onclick: () => onPick(i), 'aria-label': `Square ${gridLabel(input.cols, i)}`,
  }, gridLabel(input.cols, i)));
  return h('div.grid-box', null,
    h('div.grid-pick', { style: { '--cols': input.cols, '--rows': input.rows, '--aspect': input.aspect || input.cols / input.rows } }, cells),
    h('p.muted.small.center-text', null, 'Find the square on the TV, then tap it here. Your first tap counts.'));
}

function sendAnswer(qid, choice) {
  if (pendingAnswer?.qid === qid || data.myAnswer) return;
  pendingAnswer = { qid, choice };
  if (navigator.vibrate) navigator.vibrate(30);
  render();
  set(roomRef(room, `answers/${qid}/${uid}`), { choice, at: serverTimestamp() }).catch((err) => {
    console.warn('Answer refused', err.message);
    if (pendingAnswer?.qid === qid) pendingAnswer = null;
    lateAnswer = qid;
    render();
  });
}

/** Moves the thin countdown bar at the top of the question screen. */
function tickTimer() {
  cancelAnimationFrame(timerRaf);
  const fill = main.querySelector('.timer-fill');
  if (!fill) return;
  const step = () => {
    const s = data.state;
    if (!s?.duration) return;
    const remaining = s.open === false ? 0 : s.paused ? (s.remaining ?? 0) : Math.max(0, s.deadline - serverNow());
    fill.style.transform = `scaleX(${Math.max(0, Math.min(1, remaining / s.duration))})`;
    fill.classList.toggle('is-low', remaining < 5000);
    if (document.body.contains(fill)) timerRaf = requestAnimationFrame(step);
  };
  step();
}

// ----- after each question -----------------------------------------------------------------------------

function revealScreen() {
  const current = data.current || {};
  const reveal = data.reveal;
  const result = data.myResult;
  if (!reveal) return card('Revealing…', 'Eyes on the TV.');
  const isQuote = current.kind === 'quote';
  const noRightAnswer = current.input?.type === 'player' || (reveal.answer == null && reveal.answerLabel == null);
  let headline;
  let cls;
  if (!result) { headline = 'No answer'; cls = 'is-none'; }
  else if (noRightAnswer) { headline = result.points ? 'Nice pick!' : 'Picked!'; cls = result.points ? 'is-right' : 'is-none'; }
  else if (result.correct) { headline = 'Correct!'; cls = 'is-right'; }
  else { headline = 'Not this time'; cls = 'is-wrong'; }
  const answerText = isQuote ? reveal.speaker : reveal.answerLabel;
  return h('div.card.reveal-card', { class: cls },
    h('div.reveal-headline', null, headline),
    result?.points ? h('div.reveal-points', null, `+${result.points}`) : null,
    result?.fastest ? h('div.fast-chip', null, '⚡ Fastest!') : null,
    answerText != null && !noRightAnswer ? h('p.reveal-answer', null, isQuote ? 'It was ' : 'Answer: ', h('b', null, String(answerText))) : null,
    isQuote && reveal.context ? h('p.muted', null, reveal.context) : null);
}

function leaderboardScreen() {
  const sc = data.myScore;
  if (!sc) return card('Leaderboard', 'Eyes on the TV.');
  const moved = (sc.prevRank || sc.rank) - sc.rank;
  return h('div.card.rank-card', null,
    h('div.kicker', null, 'You’re'),
    h('div.rank-big', null, ordinal(sc.rank)),
    h('p', null, `of ${sc.of || data.playerCount} · ${sc.score} points`),
    moved ? h('div.rank-move', { class: moved > 0 ? 'up' : 'down' }, moved > 0 ? `▲ up ${moved}` : `▼ down ${-moved}`) : null,
    sc.gained ? h('div.reveal-points.small', null, `+${sc.gained}`) : null);
}

function introScreen() {
  const current = data.current || {};
  return h('div.card.center-card', null,
    h('div.kicker', null, 'Mini-game'),
    h('h1', null, current.title || 'Mini-game'),
    current.description ? h('p', null, current.description) : null,
    h('p.muted', null, 'Get ready…'));
}

function myFinalRow() {
  return (data.final?.ranking || []).find((r) => r.uid === uid) || null;
}

function winnerScreen() {
  if (!data.state?.hold) return card('And the winner is…', 'Eyes on the TV!');
  const me = myFinalRow();
  if (!me) return card('That’s the quiz!', 'Quote of the Year is next.');
  const total = data.final.ranking.length;
  return h('div.card.rank-card', { class: me.rank === 1 ? 'is-champion' : '' },
    h('div.kicker', null, me.rank === 1 ? 'Champion!' : 'You finished'),
    h('div.rank-big', null, ordinal(me.rank)),
    h('p', null, `of ${total} · ${me.score} points`),
    h('p.muted', null, 'Quote of the Year is next.'));
}

// ----- Quote of the Year -------------------------------------------------------------------------------

const RANK_KEYS = ['first', 'second', 'third'];

function qotyVoteScreen() {
  const s = data.state;
  const list = data.qotyList || {};
  const ids = Object.keys(list).sort((a, b) => list[a].order - list[b].order);
  if (data.myVote) {
    return h('div.card.center-card', null,
      h('div.kicker', null, 'Quote of the Year'),
      h('h1', null, 'Votes in!'),
      h('ol.my-votes', null, RANK_KEYS.filter((k) => data.myVote[k]).map((k) => h('li', null, `“${list[data.myVote[k]]?.text ?? ''}”`))),
      h('p.muted', null, 'Watch the TV for the reveal.'));
  }
  if (!s.open) return card('Voting has closed', 'Watch the TV for the reveal.');
  const need = Math.min(3, ids.length);
  // Drop picks for quotes that aren't in this list (from an earlier game in the same tab).
  for (const k of RANK_KEYS) if (qotyPicks[k] && !list[qotyPicks[k]]) qotyPicks[k] = null;

  const submit = h('button.btn.btn-primary.btn-block.btn-big.vote-submit', { type: 'button' }, 'Submit my top 3');
  const hint = h('p.vote-hint');
  const items = ids.map((id) => {
    const badge = h('span.vote-badge');
    const el = h('button.vote-item', { type: 'button', onclick: () => tap(id) },
      badge,
      h('span.vote-text', null, h('span.vote-quote', null, `“${list[id].text}”`), h('span.vote-speaker', null, `— ${list[id].speaker}`)));
    return { id, el, badge };
  });

  function picked() { return RANK_KEYS.filter((k) => qotyPicks[k]).length; }
  function tap(id) {
    const at = RANK_KEYS.find((k) => qotyPicks[k] === id);
    if (at) qotyPicks[at] = null;
    else {
      const free = RANK_KEYS.slice(0, need).find((k) => !qotyPicks[k]);
      if (!free) {
        hint.textContent = 'You’ve picked three. Tap one to clear it first.';
        return;
      }
      qotyPicks[free] = id;
    }
    refresh();
  }
  function refresh() {
    for (const item of items) {
      const at = RANK_KEYS.findIndex((k) => qotyPicks[k] === item.id);
      item.badge.textContent = at >= 0 ? ordinal(at + 1) : '';
      item.el.classList.toggle('is-picked', at >= 0);
      item.el.dataset.rank = at >= 0 ? String(at + 1) : '';
    }
    const n = picked();
    submit.hidden = n < need;
    const nextFree = RANK_KEYS.slice(0, need).findIndex((k) => !qotyPicks[k]);
    hint.textContent = n >= need ? 'Happy with that? You can’t change it after submitting.' : `Tap your ${ordinal(nextFree + 1)} favourite.`;
  }
  submit.addEventListener('click', async () => {
    if (qotySending) return;
    qotySending = true;
    submit.disabled = true;
    submit.textContent = 'Sending…';
    const vote = { at: serverTimestamp() };
    RANK_KEYS.forEach((k) => { if (qotyPicks[k]) vote[k] = qotyPicks[k]; });
    try {
      await set(roomRef(room, `qoty/votes/${uid}`), vote);
    } catch (err) {
      hint.textContent = 'That vote didn’t go through: voting may have closed.';
      submit.disabled = false;
      submit.textContent = 'Submit my top 3';
    }
    qotySending = false;
  });
  refresh();
  return h('div.qoty-screen', null,
    h('div.timer-bar', null, h('div.timer-fill')),
    h('div.kicker', null, 'Quote of the Year'),
    h('h1.qoty-h1', null, 'Rank your top 3'),
    hint,
    h('div.vote-list', null, items.map((i) => i.el)),
    h('div.vote-footer', null, submit));
}

function finalScreen() {
  const me = myFinalRow();
  return h('div.card.center-card', null,
    h('div.kicker', null, 'Thanks for playing'),
    h('h1', null, 'Happy New Year!'),
    me ? h('p', null, `You finished ${ordinal(me.rank)} with ${plural(me.score, 'point')}.`) : null,
    h('p.muted', null, 'You can close this page.'));
}

start().catch((err) => {
  console.error(err);
  clear(app).appendChild(h('div.phone-main', null, card('Something went wrong', err.message)));
});
