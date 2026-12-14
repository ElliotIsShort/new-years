// Ambient mode: photos and quotes on a slow loop for the TV to show through the night.
// It never gives away a quote that is still to be played: before the game it shows spare quotes,
// and each game quote joins the loop once it has been played.
import { h, clear, shuffle } from '../util.js';
import { avatar } from '../avatar.js';
import { qrElement } from './qr.js';

export class Ambient {
  /**
   * game: the loaded game; plan: the night's running order (to know which quotes are still to come);
   * asset: path → URL; getRoom: () => ({ room, joinUrl, store }) or null when no room exists yet.
   */
  constructor({ game, plan, asset, getRoom, onStop }) {
    this.game = game;
    this.plan = plan;
    this.asset = asset;
    this.getRoom = getRoom;
    this.onStop = onStop;
    this.isOn = false;
    this.bag = [];
    this.last = null;
    this.timer = null;
    this.clockTimer = null;
  }

  start() {
    if (this.isOn) return;
    this.isOn = true;
    this.layers = [h('div.amb-layer'), h('div.amb-layer')];
    this.front = 0;
    this.corner = h('div.amb-corner');
    this.clock = h('div.amb-clock');
    this.el = h('div.ambient', { onclick: () => this.next() }, ...this.layers, this.clock, this.corner);
    document.body.appendChild(this.el);
    document.body.classList.add('ambient-on');
    this.updateCorner();
    this.tickClock();
    this.clockTimer = setInterval(() => this.tickClock(), 1000);
    this.next();
  }

  stop() {
    if (!this.isOn) return;
    this.isOn = false;
    clearTimeout(this.timer);
    clearInterval(this.clockTimer);
    this.el.classList.add('is-leaving');
    const el = this.el;
    setTimeout(() => el.remove(), 600);
    document.body.classList.remove('ambient-on');
    this.onStop?.();
  }

  toggle() {
    if (this.isOn) this.stop();
    else this.start();
  }

  /** Called when room data changes, to keep the join corner current. */
  update() {
    if (this.isOn) this.updateCorner();
  }

  safeQuotes() {
    const room = this.getRoom();
    const played = room?.store?.data?.played || {};
    const qoty = room?.store?.data?.qoty?.result?.ranked || [];
    const winners = new Set(qoty.filter((r) => r.rank === 1 && r.points > 0).map((r) => r.id));
    const list = [];
    for (const q of this.plan.spares) list.push({ ...q });
    for (const step of this.plan.quoteSteps) {
      if (played[step.qid]) list.push({ ...step.quote, qoty: winners.has(step.qid) });
    }
    for (const q of this.game.ambient.quotes) list.push({ ...q });
    return list;
  }

  buildBag() {
    const items = [];
    for (const path of this.game.ambient.photos) items.push({ type: 'photo', path, key: `p:${path}` });
    this.safeQuotes().forEach((q, i) => items.push({ type: 'quote', quote: q, key: `q:${q.text}:${i}` }));
    const room = this.getRoom();
    const selfies = Object.keys(room?.store?.data?.selfies || {}).filter((uid) => room.store.data.players?.[uid]);
    if (selfies.length >= 3) items.push({ type: 'crowd', key: 'crowd' });
    if (!items.length) items.push({ type: 'title', key: 'title' });
    let bag = shuffle(items);
    if (bag.length > 1 && bag[0].key === this.last) bag = [...bag.slice(1), bag[0]];
    return bag;
  }

  next() {
    clearTimeout(this.timer);
    if (!this.isOn) return;
    if (!this.bag.length) this.bag = this.buildBag();
    const item = this.bag.shift();
    this.last = item.key;
    const back = this.layers[1 - this.front];
    const front = this.layers[this.front];
    clear(back).appendChild(this.slide(item));
    back.classList.add('is-front');
    front.classList.remove('is-front');
    this.front = 1 - this.front;
    let seconds = this.game.settings.ambientSeconds;
    if (item.type === 'quote') seconds += Math.min(8, Math.floor((item.quote.text.length || 0) / 60) * 2);
    this.timer = setTimeout(() => this.next(), seconds * 1000);
  }

  slide(item) {
    if (item.type === 'photo') {
      const url = this.asset(item.path);
      const kb = ['kb-1', 'kb-2', 'kb-3', 'kb-4'][Math.floor(Math.random() * 4)];
      return h('div.amb-slide.amb-photo', { style: { '--dur': `${this.game.settings.ambientSeconds + 2}s` } },
        h('div.amb-photo-bg', { style: { backgroundImage: `url("${url}")` } }),
        h('img', { class: `amb-photo-img ${kb}`, src: url, alt: '' }));
    }
    if (item.type === 'quote') {
      const q = item.quote;
      const n = q.text.length;
      const size = n < 60 ? 'len-s' : n < 140 ? 'len-m' : n < 240 ? 'len-l' : 'len-xl';
      return h('div.amb-slide.amb-quote', null,
        q.qoty ? h('div.kicker', null, '★ Quote of the Year') : null,
        h('blockquote', { class: size }, `“${q.text}”`),
        h('div.amb-speaker', null, `— ${q.speaker}`),
        q.context ? h('div.amb-context', null, q.context) : null);
    }
    if (item.type === 'crowd') {
      const room = this.getRoom();
      const data = room.store.data;
      const uids = shuffle(Object.keys(data.selfies || {}).filter((uid) => data.players?.[uid])).slice(0, 24);
      return h('div.amb-slide.amb-crowd', null,
        h('div.kicker', null, 'Who’s here tonight'),
        h('div.amb-crowd-grid', null, uids.map((uid) => h('div.amb-crowd-item', null,
          avatar(uid, data.players[uid], data.selfies[uid], 'avatar-lg'), h('span', null, data.players[uid].name)))));
    }
    return h('div.amb-slide.amb-title', null,
      h('div.kicker', null, 'New Year’s Eve'),
      h('h1', null, this.game.title),
      h('p.muted', null, 'Add photos in an "ambient" folder next to the game file to show them here.'));
  }

  updateCorner() {
    const room = this.getRoom();
    const stage = room?.store?.data?.state?.stage;
    clear(this.corner);
    this.corner.hidden = !room || !stage || ['final', 'qotyVote', 'qotyReveal', 'qotyList', 'winner'].includes(stage);
    if (this.corner.hidden) return;
    const count = Object.keys(room.store.data.players || {}).length;
    this.corner.append(
      h('div.amb-qr', null, qrElement(room.joinUrl)),
      h('div.amb-join', null,
        h('div.amb-join-title', null, stage === 'lobby' ? 'Join the Quote Game' : 'The Quote Game is on'),
        h('div', null, 'Room ', h('b', null, room.room)),
        count ? h('div.muted', null, `${count} joined`) : null));
  }

  /** Time now, and on New Year's Eve a countdown to midnight. */
  tickClock() {
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let countdown = '';
    if (now.getMonth() === 11 && now.getDate() === 31) {
      const midnight = new Date(now.getFullYear() + 1, 0, 1);
      const left = Math.max(0, Math.floor((midnight - now) / 1000));
      const hrs = Math.floor(left / 3600);
      const mins = Math.floor((left % 3600) / 60);
      const secs = left % 60;
      countdown = left < 3600 ? `${mins}:${String(secs).padStart(2, '0')} to midnight` : `${hrs}h ${String(mins).padStart(2, '0')}m to midnight`;
    } else if (now.getMonth() === 0 && now.getDate() === 1 && now.getHours() < 6) {
      countdown = `Happy ${now.getFullYear()}!`;
    }
    this.clock.replaceChildren(h('span.amb-time', null, time), countdown ? h('span.amb-countdown', null, countdown) : '');
  }
}
