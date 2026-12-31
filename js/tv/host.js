// Host controls on the TV laptop: keyboard shortcuts, the host menu (rename/remove players, end game),
// the help card and small toasts.
import { h, clear, plural } from '../util.js';
import { soundsOn, toggleSounds } from './sounds.js';

const STAGE_NAMES = {
  lobby: 'Lobby', question: 'Answering', reveal: 'Reveal', leaderboard: 'Leaderboard', intro: 'Mini-game intro',
  winner: 'Winner podium', qotyVote: 'Quote of the Year vote', qotyReveal: 'Quote of the Year reveal',
  qotyList: 'All quotes ranked', final: 'Finished',
};

export const KEYS = [
  ['Enter', 'Start the game (from the lobby)'],
  ['Space', 'Skip ahead to the next step'],
  ['P', 'Pause or resume'],
  ['M', 'Sound effects on or off'],
  ['E', 'End the quiz early (press twice): straight to the winner'],
  ['A', 'Ambient mode: photos and quotes on a loop'],
  ['H', 'Host menu: rename or remove players, end the game'],
  ['F', 'Full screen'],
  ['?', 'This list'],
  ['Esc', 'Close whatever is open'],
];

export function toast(message, ms = 3200) {
  let holder = document.querySelector('.toasts');
  if (!holder) {
    holder = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(holder);
  }
  const el = h('div.toast', null, message);
  holder.appendChild(el);
  setTimeout(() => el.classList.add('is-leaving'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

export class HostControls {
  constructor({ store, referee, ambient, room, onDeleted }) {
    this.store = store;
    this.referee = referee;
    this.ambient = ambient;
    this.room = room;
    this.onDeleted = onDeleted;
    this.panel = null;
    this.help = null;
    this.armed = {};
    this.focusUid = null;
    this.renaming = null;
    this.onKey = this.onKey.bind(this);
    document.addEventListener('keydown', this.onKey);
    this.gear = h('button.host-gear', { type: 'button', title: 'Host menu (H)', 'aria-label': 'Host menu', onclick: () => this.togglePanel() }, '☰');
    document.body.appendChild(this.gear);
    let idle;
    this.onMove = () => {
      this.gear.classList.add('is-visible');
      clearTimeout(idle);
      idle = setTimeout(() => this.gear.classList.remove('is-visible'), 2500);
    };
    document.addEventListener('mousemove', this.onMove);
  }

  destroy() {
    document.removeEventListener('keydown', this.onKey);
    document.removeEventListener('mousemove', this.onMove);
    this.gear.remove();
    this.closePanel();
    this.help?.remove();
  }

  /** A key that needs pressing twice within a few seconds. */
  confirmTwice(key, message) {
    const now = Date.now();
    if (this.armed[key] && now - this.armed[key] < 3500) {
      this.armed[key] = 0;
      return true;
    }
    this.armed[key] = now;
    toast(message);
    return false;
  }

  onKey(e) {
    if (e.target.closest?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const s = this.store.data.state;
    const key = e.key;
    if (key === 'Escape') {
      if (this.help) this.toggleHelp();
      else if (this.panel) this.closePanel();
      else if (this.ambient.isOn) this.ambient.stop();
      return;
    }
    if (key === '?' || (key === '/' && e.shiftKey)) { this.toggleHelp(); return; }
    if (key === 'h' || key === 'H') { this.togglePanel(); return; }
    if (key === 'a' || key === 'A') { this.toggleAmbient(); return; }
    if (key === 'f' || key === 'F') { toggleFullscreen(); return; }
    if (key === 'm' || key === 'M') { this.toggleSound(); return; }
    if (this.ambient.isOn && (key === ' ' || key === 'Enter')) {
      e.preventDefault();
      this.ambient.stop();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      if (e.repeat) return;
      if (s?.stage === 'lobby') this.startGame();
      else if (key === ' ') this.referee.skip();
      return;
    }
    if (key === 'p' || key === 'P') {
      this.referee.togglePause();
      return;
    }
    if (key === 'e' || key === 'E') {
      if (!['question', 'reveal', 'leaderboard', 'intro'].includes(s?.stage)) {
        toast('Ending early works during the quiz rounds.');
        return;
      }
      if (this.confirmTwice('end', 'Press E again to end the quiz now and go to the winner.')) this.referee.endEarly();
    }
  }

  startGame() {
    const players = this.store.playerList();
    if (!players.length && !this.confirmTwice('start', 'Nobody has joined yet. Press Enter again to start anyway.')) return;
    this.referee.start();
  }

  toggleSound() {
    toast(toggleSounds() ? 'Sound effects on.' : 'Sound effects off.');
    this.update();
  }

  toggleAmbient() {
    if (this.ambient.isOn) {
      this.ambient.stop();
      return;
    }
    const s = this.store.data.state;
    if (s && ['question', 'reveal', 'leaderboard', 'intro', 'qotyVote', 'qotyReveal', 'winner'].includes(s.stage) && !s.paused) {
      this.referee.togglePause();
      toast('Game paused for ambient mode. Press P to carry on.');
    }
    this.ambient.start();
  }

  toggleHelp() {
    if (this.help) {
      this.help.remove();
      this.help = null;
      return;
    }
    this.help = h('div.overlay', { onclick: (e) => { if (e.target === this.help) this.toggleHelp(); } },
      h('div.dialog.help-dialog', { role: 'dialog', 'aria-label': 'Keyboard shortcuts' },
        h('h2', null, 'Host keys'),
        h('dl.keys', null, KEYS.map(([k, what]) => [h('dt', null, h('kbd', null, k)), h('dd', null, what)])),
        h('p.muted', null, 'Click a player in the lobby, or open the host menu, to rename or remove them.')));
    document.body.appendChild(this.help);
  }

  // ----- host menu -------------------------------------------------------------------------------------

  openPanel(uid = null) {
    this.focusUid = uid;
    this.renaming = uid;
    if (!this.panel) {
      this.panel = h('div.overlay', { onclick: (e) => { if (e.target === this.panel) this.closePanel(); } });
      document.body.appendChild(this.panel);
    }
    this.update();
    if (uid) this.panel.querySelector('input.rename-input')?.focus();
  }

  closePanel() {
    this.panel?.remove();
    this.panel = null;
    this.renaming = null;
  }

  togglePanel() {
    if (this.panel) this.closePanel();
    else this.openPanel();
  }

  update() {
    if (!this.panel) return;
    if (this.renaming && this.panel.querySelector('input.rename-input:focus')) return; // don't wipe what the host is typing
    const s = this.store.data.state || {};
    const scores = this.store.data.scores || {};
    const players = this.store.playerList();
    const button = (label, onclick, cls = '') => h('button.btn', { type: 'button', class: cls, onclick }, label);
    const inQuiz = ['question', 'reveal', 'leaderboard', 'intro'].includes(s.stage);

    const rows = players.map((p) => {
      if (this.renaming === p.uid) {
        const input = h('input.rename-input', { type: 'text', value: p.name, maxlength: '16', 'aria-label': `New name for ${p.name}` });
        const save = async () => {
          try {
            await this.referee.renamePlayer(p.uid, input.value);
            input.blur();
            this.renaming = null;
            toast('Renamed.');
            this.update();
          } catch (err) { toast(err.message); }
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') { e.stopPropagation(); input.blur(); this.renaming = null; this.update(); }
        });
        return h('div.panel-row.is-editing', null, input, button('Save', save, 'btn-primary'), button('Cancel', () => { this.renaming = null; this.update(); }));
      }
      return h('div.panel-row', { class: p.uid === this.focusUid ? 'is-focus' : '' },
        h('span.status-dot', { class: p.online ? 'on' : 'off', title: p.online ? 'Connected' : 'Not connected' }),
        h('span.panel-name', null, p.name),
        p.speaker ? h('span.panel-tag', null, `is ${p.speaker}`) : null,
        h('span.panel-score', null, scores[p.uid] ? `${scores[p.uid].score} pts` : ''),
        button('Rename', () => { this.renaming = p.uid; this.update(); this.panel.querySelector('input.rename-input')?.focus(); }),
        button('Remove', async () => {
          if (!this.confirmTwice(`remove:${p.uid}`, `Click Remove again to take ${p.name} out of the game.`)) return;
          await this.referee.removePlayer(p.uid);
          toast(`${p.name} removed.`);
        }, 'btn-danger'));
    });

    clear(this.panel).appendChild(h('div.dialog.host-dialog', { role: 'dialog', 'aria-label': 'Host menu' },
      h('div.dialog-head', null,
        h('h2', null, 'Host menu'),
        h('span.muted', null, `Room ${this.room} · ${STAGE_NAMES[s.stage] || 'Starting'}${s.paused ? ' (paused)' : ''}`),
        h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: () => this.closePanel() }, '×')),
      h('div.panel-actions', null,
        s.stage === 'lobby' ? button('Start game (Enter)', () => { this.closePanel(); this.startGame(); }, 'btn-primary') : null,
        s.stage !== 'lobby' && s.stage !== 'final' ? button(s.paused ? 'Resume (P)' : 'Pause (P)', () => this.referee.togglePause()) : null,
        s.stage !== 'lobby' && s.stage !== 'final' ? button('Skip ahead (Space)', () => this.referee.skip()) : null,
        inQuiz ? button('End quiz early (E)', () => {
          if (this.confirmTwice('end', 'Click again to end the quiz now and go to the winner.')) { this.closePanel(); this.referee.endEarly(); }
        }) : null,
        button(this.ambient.isOn ? 'Leave ambient mode (A)' : 'Ambient mode (A)', () => { this.closePanel(); this.toggleAmbient(); }),
        button(soundsOn() ? 'Sound off (M)' : 'Sound on (M)', () => this.toggleSound()),
        button('Full screen (F)', () => toggleFullscreen())),
      h('h3', null, players.length ? plural(players.length, 'player') : 'No players yet'),
      h('div.panel-list', null, rows),
      h('div.panel-danger', null,
        h('div', null, h('b', null, 'After the party'), h('p.muted', null, 'Deletes this room from Firebase: players, selfies, answers and scores. The game file on this laptop is kept.')),
        button('End game and delete room', async () => {
          if (!this.confirmTwice('delete', 'Click again to delete the room for everyone.')) return;
          this.closePanel();
          await this.referee.deleteRoom();
          this.onDeleted?.();
        }, 'btn-danger'))));
  }
}

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is blocked here; try F11.'));
}
