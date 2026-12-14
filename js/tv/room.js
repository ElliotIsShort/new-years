// Mirrors one room in Firebase for the TV: every view and the referee read from here.
import { roomRef, onValue } from '../fb.js';

const NODES = ['meta', 'state', 'current', 'players', 'selfies', 'results', 'scores', 'reveal', 'qoty', 'final', 'played'];

export class RoomStore {
  constructor(room) {
    this.room = room;
    this.data = {
      meta: null, state: null, current: null, players: {}, selfies: {}, results: {}, scores: {},
      reveal: {}, qoty: {}, final: null, played: {}, answers: {},
    };
    this.loaded = new Set();
    this.unsubs = [];
    this.answersQid = null;
    this.answersUnsub = null;
    this.listeners = new Set();
    this.pending = new Set();
    this.flushQueued = false;
  }

  /** Subscribes to the room; resolves once every node has loaded once. */
  start() {
    return new Promise((resolve) => {
      for (const node of NODES) {
        this.unsubs.push(onValue(roomRef(this.room, node), (snap) => {
          const value = snap.val();
          this.data[node] = value ?? (['meta', 'state', 'current', 'final'].includes(node) ? null : {});
          if (node === 'state') this.watchAnswers(value?.qid || null);
          this.loaded.add(node);
          if (this.loaded.size === NODES.length) {
            resolve();
            this.emit(node);
          }
        }, (err) => console.warn(`Couldn't read ${node}:`, err.message)));
      }
    });
  }

  watchAnswers(qid) {
    if (qid === this.answersQid) return;
    this.answersUnsub?.();
    this.answersUnsub = null;
    this.answersQid = qid;
    this.data.answers = {};
    if (!qid) return;
    this.answersUnsub = onValue(roomRef(this.room, `answers/${qid}`), (snap) => {
      if (this.answersQid !== qid) return;
      this.data.answers = snap.val() || {};
      this.emit('answers');
    });
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * One database update (say, the next quote: state + current) fires a separate event per node.
   * Listeners hear about them together, once the whole update has arrived, as a Set of node names.
   */
  emit(node) {
    if (this.loaded.size < NODES.length) return;
    this.pending.add(node);
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      const nodes = this.pending;
      this.pending = new Set();
      for (const fn of this.listeners) {
        try { fn(nodes, this.data); } catch (err) { console.error(err); }
      }
    });
  }

  stop() {
    this.unsubs.forEach((u) => u());
    this.answersUnsub?.();
    this.unsubs = [];
    this.listeners.clear();
  }

  /** Players still in the room, as [{ uid, ...player }], sorted by name. */
  playerList() {
    return Object.entries(this.data.players || {})
      .map(([uid, p]) => ({ uid, ...p }))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }
}
