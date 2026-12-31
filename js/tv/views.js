// Everything the TV shows during the game. Each stage is a "screen": built once when the stage starts,
// then updated in place as players join, answer and vote.
import { h, clear, OPTION_LETTERS, ordinal, plural, withBlanks, quoteParts } from '../util.js';
import { avatar } from '../avatar.js';
import { serverNow } from '../fb.js';
import { qrElement } from './qr.js';
import { podiumGroups, isRight } from '../scoring.js';
import { confetti } from './confetti.js';
import { playSound, hushSounds } from './sounds.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ANSWER_AT_MS = 1400; // how long the reveal keeps everyone waiting for the answer

export class Views {
  constructor({ root, store, plan, settings, game, asset, joinUrl, room, onPlayerClick }) {
    this.root = root;
    this.store = store;
    this.ctx = {
      store, plan, settings, game, asset, joinUrl, room, onPlayerClick,
      shortUrl: joinUrl.replace(/^https?:\/\//, '').replace(/\?.*$/, '').replace(/\/$/, ''),
      avatarFor: (uid, cls = '') => avatar(uid, store.data.players?.[uid] || { name: '?' }, store.data.selfies?.[uid], cls),
      linkedPlayers: (speaker) => store.playerList().filter((p) => speaker && p.speaker === speaker),
    };
    this.key = null;
    this.screen = null;
    this.wasPaused = false;
    this.stageEl = h('main.stage');
    this.progress = h('div.auto-progress', null, h('div.auto-progress-fill'));
    this.pausedEl = h('div.paused-overlay', null, h('div.paused-card', null, h('div.paused-title', 'Paused'), h('div.paused-sub', 'Back in a moment')));
    root.append(this.stageEl, this.progress, this.pausedEl);
    this.raf = requestAnimationFrame(() => this.tick());
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.screen?.destroy?.();
    this.root.textContent = '';
  }

  render(nodes) {
    const s = this.store.data.state;
    const key = screenKey(s, this.store.data.current);
    if (key !== this.key) {
      const old = this.screen;
      this.key = key;
      hushSounds();
      try {
        this.screen = buildScreen(s, this.ctx);
      } catch (err) {
        console.error(err);
        this.screen = { el: h('div.screen.center', null, h('p', `Couldn't draw this screen: ${err.message}`)) };
      }
      if (old) {
        old.destroy?.();
        old.el.classList.add('screen-leave');
        setTimeout(() => old.el.remove(), 450);
      }
      this.screen.el.classList.add('screen-enter');
      this.stageEl.appendChild(this.screen.el);
      requestAnimationFrame(() => requestAnimationFrame(() => this.screen.el.classList.remove('screen-enter')));
    } else {
      this.screen?.update?.(nodes, this.store.data);
    }
    const paused = Boolean(s?.paused);
    if (paused && !this.wasPaused) hushSounds();
    this.wasPaused = paused;
    this.root.classList.toggle('is-paused', paused);
  }

  /** The thin bar at the bottom that runs down until a reveal or leaderboard moves on by itself. */
  tick() {
    const s = this.store.data.state;
    const show = s && s.deadline && s.duration && !['question', 'qotyVote'].includes(s.stage);
    this.progress.classList.toggle('is-visible', Boolean(show));
    if (show) {
      const remaining = s.paused ? (s.remaining ?? 0) : Math.max(0, s.deadline - serverNow());
      this.progress.firstChild.style.transform = `scaleX(${Math.max(0, Math.min(1, remaining / s.duration))})`;
    }
    this.raf = requestAnimationFrame(() => this.tick());
  }
}

export function screenKey(s, current) {
  if (!s) return 'none';
  switch (s.stage) {
    case 'question':
    case 'reveal': return `${s.stage}:${s.qid}:${current?.qid === s.qid ? 1 : 0}`;
    case 'leaderboard':
    case 'intro': return `${s.stage}:${s.step}`;
    default: return s.stage;
  }
}

function buildScreen(s, ctx) {
  switch (s?.stage) {
    case 'lobby': return lobbyScreen(ctx);
    case 'question': return questionScreen(ctx);
    case 'reveal': return revealScreen(ctx);
    case 'leaderboard': return leaderboardScreen(ctx);
    case 'intro': return introScreen(ctx);
    case 'winner': return winnerScreen(ctx);
    case 'qotyVote': return qotyVoteScreen(ctx);
    case 'qotyReveal': return qotyRevealScreen(ctx);
    case 'qotyList': return qotyListScreen(ctx);
    case 'final': return finalScreen(ctx);
    default: return { el: h('div.screen.center', null, h('p.muted', 'Connecting…')) };
  }
}

// ----- shared pieces -----------------------------------------------------------------------------------

function topbar(ctx, title, extra = null) {
  return h('header.topbar', null,
    h('div.brand', null, ctx.game.title),
    h('div.topbar-title', null, title),
    extra || h('div.join-pill', null, h('span', null, `Join at ${ctx.shortUrl}`), h('b', null, ctx.room)));
}

function svg(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}

/** The countdown ring for answering and voting. */
function timerRing(ctx) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const track = svg('circle', { cx: 50, cy: 50, r, class: 'timer-track' });
  const ring = svg('circle', { cx: 50, cy: 50, r, class: 'timer-ring', 'stroke-dasharray': c });
  const icon = svg('svg', { viewBox: '0 0 100 100', class: 'timer-svg' });
  icon.append(track, ring);
  const label = h('span.timer-num');
  const el = h('div.timer', null, icon, label);
  let raf;
  let lastLeft = null;
  const tick = () => {
    const s = ctx.store.data.state;
    if (s?.duration) {
      const open = s.open !== false;
      const remaining = !open ? 0 : s.paused ? (s.remaining ?? 0) : Math.max(0, (s.deadline || 0) - serverNow());
      const frac = Math.max(0, Math.min(1, remaining / s.duration));
      ring.style.strokeDashoffset = String(c * (1 - frac));
      const left = Math.ceil(remaining / 1000);
      label.textContent = String(left);
      if (left !== lastLeft && left > 0 && left <= 5 && !s.paused) playSound('tick', { left });
      lastLeft = left;
      el.classList.toggle('timer-low', open && remaining <= 5000);
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
  return { el, destroy: () => cancelAnimationFrame(raf) };
}

/** Plays a sound when the number of answers or votes goes up. Ones already in when the screen opens are silent. */
function lockSound() {
  let before = null;
  return (count) => {
    if (before != null && count > before) playSound('lock', { count });
    before = count;
  };
}

/** A drum roll that ends as the next place is revealed, leaving a moment for the last one to sink in. */
function rollToNext(s) {
  if (!s?.deadline || s.paused) return;
  const left = (s.deadline - serverNow()) / 1000;
  const seconds = Math.min(2, left - 0.6);
  if (seconds > 0.3) playSound('roll', { seconds, delay: left - seconds });
}

/** The full quote at the reveal. Hidden words start as a black bar and show when the answer does. */
function revealedQuote(quote, prompt) {
  if (!quote) return withBlanks(prompt);
  if (!quote.marked) return quote.text;
  return quoteParts(quote.marked).map((p) => (p.hidden ? h('span.revealed-word', null, p.text) : p.text));
}

function quoteSizeClass(text) {
  const n = (text || '').length;
  if (n < 45) return 'len-xs';
  if (n < 90) return 'len-s';
  if (n < 160) return 'len-m';
  if (n < 260) return 'len-l';
  return 'len-xl';
}

function optionChip(label, i, extraClass = '') {
  return h(`div.option-chip${extraClass ? `.${extraClass}` : ''}`, { style: { '--opt': `var(--opt-${i % 8})` } },
    h('span.opt-letter', null, OPTION_LETTERS[i] || String(i + 1)),
    h('span.opt-name', null, label));
}

/** Keeps a list of elements in step with data, reusing elements so images don't flicker. */
function syncList(container, items, keyOf, sigOf, create) {
  const existing = new Map([...container.children].map((el) => [el.dataset.key, el]));
  let prev = null;
  for (const item of items) {
    const key = keyOf(item);
    const sig = sigOf(item);
    let el = existing.get(key);
    if (el && el.dataset.sig !== sig) { el.remove(); el = null; }
    if (el) existing.delete(key);
    else {
      el = create(item);
      el.dataset.key = key;
      el.dataset.sig = sig;
    }
    const want = prev ? prev.nextSibling : container.firstChild;
    if (el !== want) container.insertBefore(el, want);
    prev = el;
  }
  existing.forEach((el) => el.remove());
}

function playerSig(ctx, p) {
  const selfie = ctx.store.data.selfies?.[p.uid] || '';
  return `${p.name}|${p.online ? 1 : 0}|${selfie.length}|${selfie.slice(-16)}`;
}

/** Runs a mini-game's own drawing hook, giving it what it needs and a way to clean up. */
function pluginApi(ctx, q, cleanups) {
  const store = ctx.store;
  return {
    h,
    asset: ctx.asset,
    question: q,
    settings: ctx.settings,
    current: store.data.current,
    results: () => store.data.results?.[q.qid] || {},
    reveal: () => store.data.reveal?.[q.qid] || {},
    players: () => store.playerList(),
    avatarFor: ctx.avatarFor,
    durationMs: () => store.data.state?.duration || 0,
    elapsedMs: () => {
      const s = store.data.state;
      if (!s?.duration) return 0;
      if (s.open === false) return s.duration;
      const remaining = s.paused ? (s.remaining ?? 0) : Math.max(0, s.deadline - serverNow());
      return s.duration - remaining;
    },
    isPaused: () => Boolean(store.data.state?.paused),
    sound: playSound,
    onCleanup: (fn) => cleanups.push(fn),
  };
}

// ----- lobby -------------------------------------------------------------------------------------------

function lobbyScreen(ctx) {
  const grid = h('div.lobby-players');
  const count = h('div.lobby-count');
  const empty = h('p.lobby-empty', null, 'Waiting for the first player…');
  const el = h('div.screen.lobby', null,
    h('section.lobby-join', null,
      h('div.kicker', null, 'New Year’s Eve'),
      h('h1.wordmark', null, ctx.game.title),
      h('div.qr-card', null, qrElement(ctx.joinUrl)),
      h('div.join-steps', null, 'Scan with your phone camera, or go to'),
      h('div.join-url', null, ctx.shortUrl),
      h('div.room-code-label', null, 'Room code'),
      h('div.room-code', null, [...ctx.room].map((ch) => h('span', null, ch)))),
    h('section.lobby-side', null,
      h('div.lobby-head', null, count),
      grid,
      empty,
      h('div.host-hint', null, h('kbd', null, 'Enter'), ' start', h('span.sep', null, '·'), h('kbd', null, 'H'), ' host menu', h('span.sep', null, '·'), h('kbd', null, 'A'), ' ambient', h('span.sep', null, '·'), h('kbd', null, '?'), ' all keys')));

  let known = null;
  function update() {
    const players = ctx.store.playerList();
    if (known && players.some((p) => !known.has(p.uid))) playSound('join');
    known = new Set(players.map((p) => p.uid));
    const online = players.filter((p) => p.online).length;
    count.textContent = players.length ? `${plural(players.length, 'player')} joined${online < players.length ? ` · ${online} online` : ''}` : 'Nobody here yet';
    empty.hidden = players.length > 0;
    grid.classList.toggle('is-crowded', players.length > 12);
    syncList(grid, players, (p) => p.uid, (p) => playerSig(ctx, p), (p) =>
      h('button.player-tile', { class: p.online ? '' : 'is-offline', type: 'button', onclick: () => ctx.onPlayerClick?.(p.uid), title: 'Rename or remove' },
        ctx.avatarFor(p.uid), h('span.player-name', null, p.name)));
  }
  update();
  return { el, update };
}

// ----- question ----------------------------------------------------------------------------------------

function questionScreen(ctx) {
  const { store, plan } = ctx;
  const s = store.data.state;
  const current = store.data.current || {};
  const step = plan.steps[s.step] || {};
  const q = step.type === 'quote' ? step : step.questions?.[s.sub];
  const timer = timerRing(ctx);
  const cleanups = [timer.destroy];
  const answeredRow = h('div.answered-avatars');
  const answeredCount = h('span.answered-count');
  const options = current.input?.options || [];

  let body;
  if (current.kind === 'quote') {
    body = h('div.question-body', null,
      h('blockquote.quote-text', { class: quoteSizeClass(current.prompt) }, h('span.quote-mark', null, '“'), withBlanks(current.prompt)),
      h('div.options-row', { class: options.length > 4 ? 'is-many' : '' }, options.map((o, i) => optionChip(o, i))));
  } else {
    const media = h('div.mg-media');
    if (q?.renderQuestion) {
      try { q.renderQuestion(media, pluginApi(ctx, q, cleanups)); } catch (err) { console.error(err); }
    }
    let inputHint = null;
    if (current.input?.type === 'slider') {
      const { min, max, labels } = current.input;
      inputHint = h('div.slider-hint', null, `Slide to your answer on your phone (${labels?.[0] ?? min} to ${labels?.[labels.length - 1] ?? max})`);
    } else if (options.length) {
      inputHint = h('div.options-row', { class: options.length > 4 ? 'is-many' : '' }, options.map((o, i) => optionChip(o, i)));
    }
    body = h('div.question-body.is-minigame', { class: media.childNodes.length ? 'has-media' : '' },
      current.prompt ? h('div.mg-prompt', { class: quoteSizeClass(current.prompt) }, current.prompt) : null,
      media.childNodes.length ? media : null,
      inputHint);
  }

  const el = h('div.screen.question', null,
    topbar(ctx, current.title || ''),
    h('div.question-timer', null, timer.el),
    body,
    h('footer.answered', null, answeredCount, answeredRow));

  const lockedIn = lockSound();
  function update() {
    const answers = store.data.answers || {};
    const players = store.playerList();
    const eligible = players.filter((p) => (p.joinedAt || 0) <= (store.data.state?.openAt || 0));
    const answered = eligible.filter((p) => answers[p.uid]);
    answeredCount.textContent = `${answered.length} of ${eligible.length} locked in`;
    lockedIn(answered.length);
    syncList(answeredRow, answered, (p) => p.uid, (p) => playerSig(ctx, p), (p) => ctx.avatarFor(p.uid, 'avatar-sm pop-in'));
  }
  update();
  if (current.qid === s.qid) playSound('question');
  return { el, update, destroy: () => cleanups.forEach((fn) => fn()) };
}

// ----- reveal ------------------------------------------------------------------------------------------

function revealScreen(ctx) {
  const { store, plan } = ctx;
  const s = store.data.state;
  const current = store.data.current || {};
  const reveal = store.data.reveal?.[s.qid] || {};
  const results = store.data.results?.[s.qid] || {};
  const players = store.data.players || {};
  const step = plan.steps[s.step] || {};
  const q = step.type === 'quote' ? step : step.questions?.[s.sub];
  const isQuote = current.kind === 'quote';
  const options = current.input?.options || [];
  const cleanups = [];

  const pickers = (i) => Object.entries(results)
    .filter(([uid, r]) => r.choice === i && players[uid])
    .sort((a, b) => a[1].ms - b[1].ms);

  let columns = null;
  if (current.input?.type === 'grid') {
    // The mini-game draws the grid and who picked which square itself, in renderReveal.
  } else if (current.input?.type === 'slider') {
    const rows = Object.entries(results).filter(([uid]) => players[uid])
      .sort((a, b) => b[1].points - a[1].points || Math.abs(a[1].choice - reveal.answer) - Math.abs(b[1].choice - reveal.answer));
    columns = h('div.slider-results', null, rows.map(([uid, r]) => h('div.slider-row', { class: r.points ? 'is-scored' : '' },
      ctx.avatarFor(uid, 'avatar-sm'), h('span.slider-name', null, players[uid].name),
      h('span.slider-guess', null, sliderLabel(current.input, r.choice)),
      r.points ? h('span.points-pop', null, `+${r.points}`) : null)));
  } else {
    columns = h('div.reveal-cols', { style: { '--cols': Math.max(1, options.length) } }, options.map((label, i) => {
      const list = pickers(i);
      const correct = isRight(reveal.answer, i);
      return h('div.rcol', { class: correct ? 'is-correct' : 'is-wrong', style: { '--opt': `var(--opt-${i % 8})` } },
        h('div.rcol-head', null, h('span.opt-letter', null, OPTION_LETTERS[i]), h('span.opt-name', null, label)),
        h('div.rcol-stack', null, list.map(([uid, r]) => h('div.rpick', null,
          h('div.rpick-avatar', null, ctx.avatarFor(uid),
            r.fastest ? h('span.fast-badge', { title: 'Fastest' }, '⚡') : null,
            r.points ? h('span.points-pop', null, `+${r.points}`) : null),
          h('span.rpick-name', null, players[uid].name)))),
        h('div.rcol-count', null, list.length ? plural(list.length, 'pick') : 'no picks'));
    }));
  }

  // Who said it, the fastest correct guess, and the context line.
  let answerBanner = null;
  if (isQuote) {
    const linked = ctx.linkedPlayers(reveal.speaker);
    answerBanner = h('div.answer-banner', null,
      linked.length ? h('div.speaker-selfies', null, linked.map((p) => ctx.avatarFor(p.uid, 'avatar-xl'))) : null,
      h('div.answer-text', null,
        h('div.kicker', null, 'Said by'),
        h('div.speaker-name', null, reveal.speaker || '?'),
        reveal.context ? h('div.context-line', null, reveal.context) : null));
  } else if (reveal.answerLabel != null && current.input?.type !== 'player') {
    answerBanner = h('div.answer-banner', null, h('div.answer-text', null,
      h('div.kicker', null, 'Answer'), h('div.speaker-name', null, String(reveal.answerLabel))));
  }

  const fastest = Object.entries(results).filter(([uid, r]) => r.fastest && players[uid]);
  const correctCount = Object.values(results).filter((r) => r.correct).length;
  const answeredCount = Object.keys(results).length;
  const summary = h('div.reveal-summary', null,
    fastest.length ? h('span.fastest-line', null, '⚡ Fastest: ', fastest.map(([uid]) => players[uid].name).join(' & '),
      ` · ${(fastest[0][1].ms / 1000).toFixed(1)} s`) : null,
    current.input?.type !== 'player' && answeredCount ? h('span', null, `${correctCount} of ${answeredCount} got it`) : null,
    !answeredCount ? h('span', null, 'Nobody answered this one') : null);

  const media = h('div.mg-media');
  if (!isQuote && q?.renderReveal) {
    try { q.renderReveal(media, pluginApi(ctx, q, cleanups)); } catch (err) { console.error(err); }
  }

  const el = h('div.screen.reveal', { class: current.input?.type === 'grid' ? 'is-grid' : '' },
    topbar(ctx, current.title || ''),
    isQuote ? h('blockquote.reveal-quote', null, '“', revealedQuote(q?.quote, current.prompt), '”') : (current.prompt ? h('div.reveal-quote', null, current.prompt) : null),
    media.childNodes.length ? media : null,
    columns,
    h('div.reveal-bottom', null, answerBanner, summary));

  // A grid mini-game reveals the answer in its own time, so it plays its own sounds.
  const withSound = current.qid === s.qid && current.input?.type !== 'grid';
  if (withSound) playSound('roll', { seconds: ANSWER_AT_MS / 1000 });
  const t = setTimeout(() => {
    el.classList.add('show-answer');
    if (withSound) playSound(reveal.answer == null ? 'reveal' : correctCount ? 'correct' : 'wrong');
  }, ANSWER_AT_MS);
  cleanups.push(() => clearTimeout(t));
  // A crowded column (or one squeezed by a photo) switches to smaller avatars rather than hiding anyone.
  const fit = requestAnimationFrame(() => requestAnimationFrame(() => fitStacks(el)));
  cleanups.push(() => cancelAnimationFrame(fit));
  return { el, destroy: () => cleanups.forEach((fn) => fn()) };
}

function fitStacks(el) {
  const overflowing = (stack) => stack.scrollHeight > stack.clientHeight + 2;
  const stacks = [...el.querySelectorAll('.rcol-stack')];
  for (const stack of stacks) {
    // Shrink avatars step by step until the column fits; below about half size, drop the names instead.
    let fit = 1;
    while (overflowing(stack) && fit > 0.55) {
      fit -= 0.05;
      stack.style.setProperty('--fit', fit.toFixed(2));
    }
    if (overflowing(stack)) {
      stack.style.removeProperty('--fit');
      stack.classList.add('is-tiny');
    }
  }
  // Still too many: give the columns some of the photo's room, then fold the slowest pickers into "+N".
  if (stacks.some(overflowing)) el.classList.add('is-cramped');
  for (const stack of stacks) {
    if (!overflowing(stack)) continue;
    const picks = [...stack.children];
    const more = h('div.rpick.rpick-more');
    stack.appendChild(more);
    let hidden = 0;
    while (overflowing(stack) && hidden < picks.length - 1) {
      picks[picks.length - 1 - hidden].remove();
      hidden += 1;
      more.textContent = `+${hidden}`;
    }
  }
}

function sliderLabel(input, value) {
  if (Array.isArray(input?.labels) && input.labels.length) {
    const i = Math.round((value - input.min) / input.step);
    if (input.labels[i] != null) return input.labels[i];
  }
  return String(value);
}

// ----- leaderboard -------------------------------------------------------------------------------------

function leaderboardScreen(ctx) {
  const { store, plan, settings } = ctx;
  const s = store.data.state;
  const step = plan.steps[s.step] || {};
  const players = store.data.players || {};
  const scores = store.data.scores || {};
  const rows = Object.entries(scores).filter(([uid]) => players[uid])
    .map(([uid, sc]) => ({ uid, ...sc, name: players[uid].name, online: players[uid].online }));
  const byName = (a, b) => a.name.localeCompare(b.name);
  const now = rows.slice().sort((a, b) => a.rank - b.rank || byName(a, b));
  const before = rows.slice().sort((a, b) => a.prevRank - b.prevRank || byName(a, b));
  const N = settings.leaderboardSize;
  const shown = now.slice(0, N);
  const prevIndex = new Map(before.map((r, i) => [r.uid, i]));

  const list = h('div.lb-list', { style: { '--rows': Math.max(1, shown.length) } });
  const rowEls = shown.map((r, i) => {
    const moved = r.prevRank - r.rank;
    const from = Math.min(prevIndex.get(r.uid) ?? i, shown.length);
    const el = h('div.lb-row', { class: [r.online ? '' : 'is-offline', i === 0 ? 'is-top' : ''].join(' '), style: { '--i': from } },
      h('span.lb-rank', null, ordinal(r.rank)),
      ctx.avatarFor(r.uid, 'avatar-md'),
      h('span.lb-name', null, r.name),
      h('span.lb-gained', null, r.gained ? `+${r.gained}` : ''),
      h('span.lb-score', null, String(r.score)),
      h('span.lb-move', { class: moved > 0 ? 'up' : moved < 0 ? 'down' : 'same' }, moved > 0 ? `▲${moved}` : moved < 0 ? `▼${-moved}` : '–'));
    el.dataset.to = String(i);
    if (from >= shown.length) el.classList.add('is-new');
    return el;
  });
  list.append(...rowEls);
  const after = step.type === 'minigame' ? `after ${step.name}` : `after quote ${step.n} of ${plan.quoteTotal}`;
  const el = h('div.screen.leaderboard', null,
    topbar(ctx, 'Leaderboard'),
    h('div.lb-head', null, h('h2', null, 'Leaderboard'), h('span.muted', null, after)),
    rows.length ? list : h('p.muted.center-text', null, 'No players yet.'),
    now.length > N ? h('div.lb-more', null, `+ ${now.length - N} more · your phone shows your rank`) : null);

  if (rows.length) playSound('leaderboard');
  // Slide each row from where it was to where it is now.
  let raf = requestAnimationFrame(() => {
    raf = requestAnimationFrame(() => {
      rowEls.forEach((row) => {
        row.style.setProperty('--i', row.dataset.to);
        row.classList.remove('is-new');
      });
    });
  });
  return { el, destroy: () => cancelAnimationFrame(raf) };
}

// ----- mini-game intro ---------------------------------------------------------------------------------

function introScreen(ctx) {
  const current = ctx.store.data.current || {};
  const el = h('div.screen.intro', null,
    topbar(ctx, 'Mini-game'),
    h('div.intro-card', null,
      h('div.kicker', null, 'Mini-game'),
      h('h1.intro-title', null, current.title || ''),
      current.description ? h('p.intro-desc', null, current.description) : null,
      h('p.muted', null, `${plural(current.count || 0, 'question')} · get your phones ready`)));
  playSound('intro');
  return { el };
}

// ----- winner podium -----------------------------------------------------------------------------------

function winnerScreen(ctx) {
  const { store } = ctx;
  const ranking = store.data.final?.ranking || [];
  const groups = podiumGroups(ranking);
  const label = { 1: '1st', 2: '2nd', 3: '3rd' };
  const pedestals = new Map();
  const podium = h('div.podium');
  for (const rank of [2, 1, 3]) {
    const group = groups.find((g) => g.rank === rank);
    if (!group) continue;
    const el = h('div.pedestal', { class: `place-${rank}` },
      h('div.pedestal-people', null, group.rows.map((r) => h('div.pedestal-person', null,
        avatar(r.uid, store.data.players?.[r.uid] || { name: r.name }, store.data.selfies?.[r.uid], 'avatar-xl'),
        h('div.pedestal-name', null, r.name),
        h('div.pedestal-score', null, `${r.score} pts`)))),
      h('div.pedestal-block', null, h('span', null, label[rank])));
    pedestals.set(rank, el);
    podium.appendChild(el);
  }
  const rest = h('div.podium-rest', null, ranking.filter((r) => r.rank > 3).slice(0, 7).map((r) =>
    h('span.rest-item', null, h('b', null, ordinal(r.rank)), ` ${r.name} · ${r.score}`)));
  const heading = h('h2.winner-heading', null, 'And the winner is…');
  const hint = h('div.host-hint.next-hint', null, h('kbd', null, 'Space'), ' Quote of the Year');
  const el = h('div.screen.winner', null, topbar(ctx, 'Final results'), heading, podium, rest, hint);
  let celebrated = false;
  let shownBefore = null;

  function update() {
    const s = store.data.state;
    const shown = s?.podium || 0;
    groups.forEach((g, i) => pedestals.get(g.rank)?.classList.toggle('is-revealed', i < shown));
    const done = shown >= groups.length;
    if (shown !== shownBefore) {
      if (shownBefore != null && shown) {
        hushSounds();
        playSound(groups[shown - 1]?.rank === 1 ? 'fanfare' : 'place');
      }
      rollToNext(s);
      shownBefore = shown;
    }
    if (groups.length && groups[shown - 1]?.rank === 1 && !celebrated) {
      celebrated = true;
      confetti();
    }
    heading.textContent = !groups.length ? 'Nobody played this time' : done ? (groups.at(-1)?.rows.length > 1 ? 'Our winners!' : 'Our winner!') : 'And the winner is…';
    rest.classList.toggle('is-visible', done);
    hint.classList.toggle('is-visible', Boolean(s?.hold));
  }
  update();
  return { el, update };
}

// ----- Quote of the Year -------------------------------------------------------------------------------

function qotyVoteScreen(ctx) {
  const { store } = ctx;
  const timer = timerRing(ctx);
  const grid = h('div.vote-grid');
  const count = h('div.vote-count');
  const el = h('div.screen.qoty-vote', null,
    topbar(ctx, 'Quote of the Year'),
    h('div.question-timer', null, timer.el),
    h('div.qoty-head', null,
      h('div.kicker', null, 'The award'),
      h('h1.qoty-title', null, 'Quote of the Year'),
      h('p.qoty-sub', null, 'Rank your top 3 on your phone: 1st gets 3 points, 2nd 2, 3rd 1.')),
    grid, count);

  const lockedIn = lockSound();
  function update() {
    const votes = store.data.qoty?.votes || {};
    const players = store.playerList().filter((p) => p.online || votes[p.uid]);
    const voted = players.filter((p) => votes[p.uid]).length;
    count.textContent = `${voted} of ${players.length} voted`;
    lockedIn(voted);
    syncList(grid, players, (p) => p.uid, (p) => `${playerSig(ctx, p)}|${votes[p.uid] ? 1 : 0}`, (p) =>
      h('div.vote-tile', { class: votes[p.uid] ? 'has-voted' : '' }, ctx.avatarFor(p.uid), h('span.player-name', null, p.name), h('span.vote-check', null, '✓')));
  }
  update();
  playSound('intro');
  return { el, update, destroy: timer.destroy };
}

function qotyQuoteCard(ctx, row, quote, rankLabel, extraClass = '') {
  const linked = ctx.linkedPlayers(quote.speaker);
  return h(`div.qoty-card${extraClass ? `.${extraClass}` : ''}`, null,
    h('div.qoty-place', null, rankLabel),
    h('blockquote.qoty-quote', { class: quoteSizeClass(quote.text) }, `“${quote.text}”`),
    h('div.qoty-by', null,
      linked.map((p) => ctx.avatarFor(p.uid, 'avatar-md')),
      h('span.qoty-speaker', null, `— ${quote.speaker}`),
      h('span.qoty-points', null, plural(row.points, 'point'))),
    quote.context ? h('div.context-line', null, quote.context) : null);
}

function qotyRevealScreen(ctx) {
  const { store } = ctx;
  const result = store.data.qoty?.result || {};
  const list = store.data.qoty?.list || {};
  const groups = podiumGroups(result.ranked || [], { minPoints: 1 });
  const label = { 1: 'Quote of the Year', 2: '2nd place', 3: '3rd place' };
  const stage = h('div.qoty-stage');
  const past = h('div.qoty-past');
  const hint = h('div.host-hint.next-hint', null, h('kbd', null, 'Space'), ' every quote, ranked');
  const el = h('div.screen.qoty-reveal', null, topbar(ctx, 'Quote of the Year'), stage, past, hint);
  let shownBefore = -1;

  function update() {
    const s = store.data.state;
    const shown = Math.min(s?.place || 0, groups.length);
    hint.classList.toggle('is-visible', Boolean(s?.hold));
    if (shown === shownBefore) return;
    if (shownBefore >= 0 && shown) {
      hushSounds();
      playSound(groups[shown - 1].rank === 1 ? 'fanfare' : 'place');
    }
    rollToNext(s);
    shownBefore = shown;
    clear(stage);
    clear(past);
    if (!groups.length) {
      stage.append(h('div.qoty-empty', null, h('h2', null, 'No votes this time'), h('p.muted', null, 'Nobody ranked a quote before voting closed.')));
      return;
    }
    if (!shown) {
      stage.append(h('div.qoty-drumroll', null, h('div.kicker', null, `${plural(result.voters || 0, 'vote')} counted`), h('h2', null, 'The results are in…')));
      return;
    }
    const currentGroup = groups[shown - 1];
    stage.append(h('div.qoty-current', { class: currentGroup.rank === 1 ? 'is-winner' : '' },
      currentGroup.rows.map((row) => qotyQuoteCard(ctx, row, list[row.id] || { text: '?', speaker: '?' },
        currentGroup.rows.length > 1 && currentGroup.rank === 1 ? 'Joint Quote of the Year' : label[currentGroup.rank]))));
    // Places already revealed sit underneath, best first.
    const earlier = groups.slice(0, shown - 1).reverse();
    earlier.forEach((g) => g.rows.forEach((row) =>
      past.append(qotyQuoteCard(ctx, row, list[row.id] || { text: '?', speaker: '?' }, label[g.rank], 'is-small'))));
    past.classList.toggle('is-crowded', past.childElementCount > 4);
    stage.firstChild.classList.toggle('is-crowded', currentGroup.rows.length > 3);
    if (currentGroup.rank === 1) confetti();
  }
  update();
  return { el, update };
}

function qotyListScreen(ctx) {
  const { store } = ctx;
  const result = store.data.qoty?.result || {};
  const list = store.data.qoty?.list || {};
  const ranked = result.ranked || [];
  const el = h('div.screen.qoty-list', null,
    topbar(ctx, 'Every quote, ranked'),
    h('div.lb-head', null, h('h2', null, 'Every quote, ranked'), h('span.muted', null, `${plural(result.voters || 0, 'voter')}`)),
    h('ol.qlist', { class: ranked.length > 12 ? 'is-two-col' : '' }, ranked.map((row) => {
      const q = list[row.id] || {};
      return h('li.qlist-item', null,
        h('span.qlist-rank', null, ordinal(row.rank)),
        h('span.qlist-text', null, `“${q.text}”`, h('span.qlist-speaker', null, ` — ${q.speaker}`)),
        h('span.qlist-points', null, String(row.points)));
    })),
    h('div.host-hint.next-hint.is-visible', null, h('kbd', null, 'Space'), ' finish'));
  return { el };
}

// ----- the end -----------------------------------------------------------------------------------------

function finalScreen(ctx) {
  const { store } = ctx;
  const ranking = store.data.final?.ranking || [];
  const winners = ranking.filter((r) => r.rank === 1);
  const result = store.data.qoty?.result || {};
  const list = store.data.qoty?.list || {};
  const qotyWinners = (result.ranked || []).filter((r) => r.rank === 1 && r.points > 0);
  const el = h('div.screen.final', null,
    topbar(ctx, 'Thanks for playing'),
    h('div.final-card', null,
      h('div.kicker', null, 'Thanks for playing'),
      h('h1.final-title', null, 'Happy New Year!'),
      winners.length ? h('div.final-winners', null,
        winners.map((r) => h('div.final-winner', null,
          avatar(r.uid, store.data.players?.[r.uid] || { name: r.name }, store.data.selfies?.[r.uid], 'avatar-lg'),
          h('div', null, h('div.kicker', null, winners.length > 1 ? 'Joint champion' : 'Champion'), h('div.final-name', null, r.name), h('div.muted', null, `${r.score} pts`))))) : null,
      qotyWinners.length ? h('div.final-qoty', null,
        h('div.kicker', null, 'Quote of the Year'),
        qotyWinners.map((r) => h('blockquote.final-quote', null, `“${list[r.id]?.text}”`, h('span.qoty-speaker', null, ` — ${list[r.id]?.speaker}`)))) : null),
    h('div.host-hint.is-visible', null, h('kbd', null, 'A'), ' ambient mode', h('span.sep', null, '·'), h('kbd', null, 'H'), ' host menu (end game and delete room)'));
  playSound('finale');
  return { el };
}
