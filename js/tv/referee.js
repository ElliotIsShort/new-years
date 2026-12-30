// The referee: the TV runs the timers, scores the answers and moves the game on. Firebase only relays state.
//
// Stages, in order:
//   lobby → question → reveal → leaderboard → (next quote | mini-game | winner)
//   mini-game: intro → question → reveal → … → leaderboard
//   winner (podium 3rd, 2nd, 1st) → qotyVote → qotyReveal (3rd, 2nd, 1st) → qotyList → final
//
// Every change is written to rooms/<code>/state with a rising `seq`, so a timer that fires late, or a
// key pressed twice, can tell the stage has already moved on.
import { roomRef, get, update, remove, serverNow } from '../fb.js';
import { scoreQuestion, standings, tallyQoty, podiumGroups } from '../scoring.js';
import { cleanName, nameKey, gridLabel, orList } from '../util.js';

export class Referee {
  constructor({ room, store, plan, settings, onError }) {
    this.room = room;
    this.store = store;
    this.plan = plan;
    this.settings = settings;
    this.onError = onError || ((err) => console.error(err));
    this.queue = Promise.resolve();
    this.timer = null;
    this.stopped = false;
    this.unsub = store.onChange((nodes) => this.onStoreChange(nodes));
  }

  get state() { return this.store.data.state; }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.unsub?.();
  }

  /** Runs actions one at a time, so a timer and a key press can't both move the game on. */
  run(fn) {
    this.queue = this.queue.then(() => (this.stopped ? null : fn())).catch((err) => this.onError(err));
    return this.queue;
  }

  // ----- reading the plan -------------------------------------------------------------------------------

  question(stepIndex, sub = 0) {
    const step = this.plan.steps[stepIndex];
    if (!step) return null;
    if (step.type === 'quote') return step;
    if (step.type === 'minigame') return step.questions[sub] || null;
    return null;
  }

  playedQuoteSteps() {
    const played = this.store.data.played || {};
    return this.plan.quoteSteps.filter((q) => played[q.qid]);
  }

  // ----- writing ---------------------------------------------------------------------------------------

  async writeState(state, extra = {}) {
    const seq = (this.state?.seq || 0) + 1;
    const full = { paused: false, ...state, seq };
    for (const key of Object.keys(full)) if (full[key] === undefined) delete full[key];
    await update(roomRef(this.room), { state: full, ...extra });
  }

  // ----- timers ----------------------------------------------------------------------------------------

  onStoreChange(nodes) {
    if (this.stopped) return;
    const any = (...names) => names.some((n) => nodes.has(n));
    if (any('state')) this.schedule();
    if (any('state', 'answers', 'players')) this.checkAllAnswered();
    if (any('state', 'qoty', 'players')) this.checkAllVoted();
  }

  schedule() {
    clearTimeout(this.timer);
    const s = this.state;
    if (!s || s.paused || !s.deadline) return;
    const seq = s.seq;
    const ms = Math.max(0, s.deadline - serverNow());
    this.timer = setTimeout(() => this.run(() => this.onDeadline(seq)), ms);
  }

  async onDeadline(seq) {
    const s = this.state;
    if (!s || s.seq !== seq || s.paused) return;
    await this.advance();
  }

  /** Players who can answer the open question: still connected and joined before it opened. */
  eligiblePlayers() {
    const s = this.state;
    return this.store.playerList().filter((p) => p.online && (p.joinedAt || 0) <= (s?.openAt || 0));
  }

  checkAllAnswered() {
    const s = this.state;
    if (!s || s.stage !== 'question' || !s.open || s.paused) return;
    if (this.store.answersQid !== s.qid) return;
    const eligible = this.eligiblePlayers();
    if (!eligible.length) return;
    const answers = this.store.data.answers || {};
    if (eligible.every((p) => answers[p.uid])) {
      const seq = s.seq;
      this.run(() => (this.state?.seq === seq ? this.closeQuestion() : null));
    }
  }

  checkAllVoted() {
    const s = this.state;
    if (!s || s.stage !== 'qotyVote' || !s.open || s.paused) return;
    const online = this.store.playerList().filter((p) => p.online);
    if (!online.length) return;
    const votes = this.store.data.qoty?.votes || {};
    if (online.every((p) => votes[p.uid])) {
      const seq = s.seq;
      this.run(() => (this.state?.seq === seq ? this.closeQoty() : null));
    }
  }

  // ----- host controls ---------------------------------------------------------------------------------

  start() {
    return this.run(() => (this.state?.stage === 'lobby' ? this.enterStep(0) : null));
  }

  skip() {
    return this.run(() => this.advance());
  }

  togglePause() {
    return this.run(async () => {
      const s = this.state;
      if (!s || ['lobby', 'final'].includes(s.stage)) return;
      const now = serverNow();
      if (s.paused) {
        const deadline = s.remaining != null ? now + s.remaining : null;
        await update(roomRef(this.room, 'state'), { paused: false, remaining: null, deadline, seq: s.seq + 1 });
      } else {
        const remaining = s.deadline ? Math.max(0, s.deadline - now) : null;
        await update(roomRef(this.room, 'state'), { paused: true, remaining, seq: s.seq + 1 });
      }
    });
  }

  /** Stops the quiz and goes straight to the winner. A quote that is still open doesn't count. */
  endEarly() {
    return this.run(async () => {
      const s = this.state;
      if (!s || !['question', 'reveal', 'leaderboard', 'intro'].includes(s.stage)) return;
      const winner = this.plan.steps.findIndex((st) => st.type === 'winner');
      await this.startWinner(winner);
    });
  }

  async renamePlayer(uid, newName) {
    const name = cleanName(newName).slice(0, 16);
    if (!name) throw new Error('Type a name first.');
    const key = nameKey(name);
    const player = this.store.data.players?.[uid];
    if (!player) throw new Error('That player has left.');
    const owner = (await get(roomRef(this.room, `names/${key}`))).val();
    if (owner && owner !== uid) throw new Error('That name is taken.');
    const changes = {};
    if (player.nameKey && player.nameKey !== key) changes[`names/${player.nameKey}`] = null;
    changes[`names/${key}`] = uid;
    changes[`players/${uid}/name`] = name;
    changes[`players/${uid}/nameKey`] = key;
    await update(roomRef(this.room), changes);
  }

  async removePlayer(uid) {
    const player = this.store.data.players?.[uid];
    const changes = { [`players/${uid}`]: null, [`selfies/${uid}`]: null, [`scores/${uid}`]: null };
    if (player?.nameKey) changes[`names/${player.nameKey}`] = null;
    await update(roomRef(this.room), changes);
  }

  async deleteRoom() {
    this.stop();
    await remove(roomRef(this.room));
  }

  // ----- moving on -------------------------------------------------------------------------------------

  /** What happens when a stage's time is up, or the host presses Space. */
  async advance() {
    const s = this.state;
    if (!s) return;
    switch (s.stage) {
      case 'lobby': return this.enterStep(0);
      case 'question': return this.closeQuestion();
      case 'reveal': return this.afterReveal();
      case 'leaderboard': return this.enterStep(s.step + 1);
      case 'intro': return this.openQuestion(s.step, 0);
      case 'winner': return this.podiumNext();
      case 'qotyVote': return this.closeQoty();
      case 'qotyReveal': return this.qotyNext();
      case 'qotyList': return this.writeState({ stage: 'final', step: s.step });
      default: return null;
    }
  }

  async enterStep(index) {
    const step = this.plan.steps[index];
    if (!step) return this.writeState({ stage: 'final', step: index });
    if (step.type === 'quote') return this.openQuestion(index, 0);
    if (step.type === 'winner') return this.startWinner(index);
    if (step.type === 'qoty') return this.startQoty(index);
    if (step.type === 'minigame') {
      const duration = this.settings.miniGameIntroSeconds * 1000;
      return this.writeState(
        { stage: 'intro', step: index, sub: 0, kind: 'minigame', deadline: serverNow() + duration, duration },
        { current: { kind: 'intro', title: step.name, description: step.description, count: step.questions.length } },
      );
    }
    return null;
  }

  async openQuestion(stepIndex, sub) {
    const step = this.plan.steps[stepIndex];
    const q = this.question(stepIndex, sub);
    if (!q) return this.enterStep(stepIndex + 1);
    const now = serverNow();
    const duration = q.seconds * 1000;
    const isQuote = step.type === 'quote';
    let input = { ...q.input };
    let optionIds = null;
    if (input.type === 'player') {
      const players = this.store.playerList();
      input = { type: 'player', options: players.map((p) => p.name) };
      optionIds = players.map((p) => p.uid);
    }
    const current = {
      qid: q.qid,
      kind: isQuote ? 'quote' : 'minigame',
      title: isQuote ? `Quote ${q.n} of ${this.plan.quoteTotal}` : `${step.name} · ${sub + 1} of ${step.questions.length}`,
      prompt: q.prompt || '',
      input,
      optionIds,
      gameId: isQuote ? null : step.gameId,
    };
    await this.writeState({
      stage: 'question', step: stepIndex, sub, qid: q.qid, kind: current.kind,
      open: true, openAt: now, deadline: now + duration, duration,
      quoteNumber: isQuote ? q.n : null,
    }, { current, [`played/${q.qid}`]: true });
  }

  async closeQuestion() {
    const s = this.state;
    if (!s || s.stage !== 'question') return;
    // First stop new answers (the database rules check `open`), then read what arrived.
    if (s.open) await update(roomRef(this.room, 'state'), { open: false });
    const answers = (await get(roomRef(this.room, `answers/${s.qid}`))).val() || {};
    const step = this.plan.steps[s.step];
    const q = this.question(s.step, s.sub);
    const current = this.store.data.current || {};
    const { pointsCorrect, pointsFastest } = this.settings;
    const defaultScore = (correct = q.answer) => scoreQuestion({ answers, correct, openAt: s.openAt, pointsCorrect, pointsFastest });

    let results;
    if (step.type === 'minigame' && typeof step.def.score === 'function') {
      results = step.def.score({
        question: q, answers, openAt: s.openAt, settings: this.settings,
        players: this.store.data.players || {}, optionIds: current.optionIds || null, defaultScore,
      }) || {};
    } else {
      results = defaultScore();
    }
    results = cleanResults(results, answers);

    const allResults = { ...(this.store.data.results || {}), [s.qid]: results };
    // `shown` keeps the node from being empty (Firebase drops all-null objects) when there's no right answer.
    const reveal = step.type === 'quote'
      ? { shown: true, answer: q.answer, speaker: q.quote.speaker, context: q.quote.context || null }
      : { shown: true, answer: q.answer ?? null, answerLabel: q.answerLabel ?? optionLabel(current.input, q.answer) };
    const duration = (step.type === 'quote' ? this.settings.revealSeconds : q.revealSeconds ?? this.settings.miniGameRevealSeconds) * 1000;
    await this.writeState(
      { ...stageBase(s), stage: 'reveal', open: false, openAt: s.openAt, deadline: serverNow() + duration, duration },
      { [`results/${s.qid}`]: results, scores: this.scoreTable(allResults, [s.qid]), [`reveal/${s.qid}`]: reveal },
    );
  }

  async afterReveal() {
    const s = this.state;
    const step = this.plan.steps[s.step];
    if (step.type === 'minigame' && s.sub + 1 < step.questions.length) return this.openQuestion(s.step, s.sub + 1);
    const segment = step.type === 'minigame' ? step.questions.map((q) => q.qid) : [s.qid];
    const duration = this.settings.leaderboardSeconds * 1000;
    return this.writeState(
      { ...stageBase(s), stage: 'leaderboard', segment, deadline: serverNow() + duration, duration },
      { scores: this.scoreTable(this.store.data.results || {}, segment) },
    );
  }

  /** Scores, ranks and how much each player gained in the latest question (or whole mini-game). */
  scoreTable(results, segmentQids) {
    const players = this.store.data.players || {};
    const now = standings(players, results);
    const beforeList = standings(players, results, segmentQids);
    const before = new Map(beforeList.map((r) => [r.uid, r]));
    const anyoneScoredBefore = beforeList.some((r) => r.score > 0);
    const table = {};
    for (const row of now) {
      const prev = anyoneScoredBefore ? before.get(row.uid) : null;
      table[row.uid] = {
        score: row.score,
        fastest: row.fastest,
        rank: row.rank,
        prevRank: prev ? prev.rank : row.rank,
        gained: row.score - (before.get(row.uid)?.score || 0),
        of: now.length,
      };
    }
    return table;
  }

  // ----- winner ----------------------------------------------------------------------------------------

  async startWinner(index) {
    const s = this.state;
    if (s?.stage === 'question' && s.open) await update(roomRef(this.room, 'state'), { open: false });
    const ranking = standings(this.store.data.players || {}, this.store.data.results || {})
      .map(({ uid, name, score, fastest, rank }) => ({ uid, name, score, fastest, rank }));
    const groups = podiumGroups(ranking);
    const lead = 2500;
    await this.writeState(
      { stage: 'winner', step: index, podium: 0, hold: !groups.length, deadline: groups.length ? serverNow() + lead : null, duration: lead },
      { final: { ranking }, current: null },
    );
  }

  async podiumNext() {
    const s = this.state;
    const groups = podiumGroups(this.store.data.final?.ranking || []);
    const shown = s.podium || 0;
    if (shown >= groups.length) return this.enterStep(s.step + 1);
    const next = shown + 1;
    const more = next < groups.length;
    const duration = this.settings.podiumStepSeconds * 1000;
    return this.writeState({ stage: 'winner', step: s.step, podium: next, hold: !more, deadline: more ? serverNow() + duration : null, duration });
  }

  // ----- Quote of the Year -----------------------------------------------------------------------------

  async startQoty(index) {
    const played = this.playedQuoteSteps();
    if (!played.length) return this.writeState({ stage: 'final', step: index });
    const list = {};
    played.forEach((q, order) => {
      list[q.qid] = { text: q.quote.text, speaker: q.quote.speaker, context: q.quote.context || null, order };
    });
    const now = serverNow();
    const duration = this.settings.qotyVoteSeconds * 1000;
    await this.writeState(
      { stage: 'qotyVote', step: index, open: true, openAt: now, deadline: now + duration, duration },
      { qoty: { list }, current: null },
    );
  }

  async closeQoty() {
    const s = this.state;
    if (!s || s.stage !== 'qotyVote') return;
    if (s.open) await update(roomRef(this.room, 'state'), { open: false });
    const votes = (await get(roomRef(this.room, 'qoty/votes'))).val() || {};
    const list = this.store.data.qoty?.list || {};
    const ids = Object.keys(list).sort((a, b) => list[a].order - list[b].order);
    const ranked = tallyQoty(votes, ids).map(({ id, points, firsts, seconds, thirds, rank }) => ({ id, points, firsts, seconds, thirds, rank }));
    const voters = Object.keys(votes).length;
    const groups = podiumGroups(ranked, { minPoints: 1 });
    const lead = 2500;
    await this.writeState(
      { stage: 'qotyReveal', step: s.step, place: 0, hold: !groups.length, deadline: groups.length ? serverNow() + lead : null, duration: lead },
      { 'qoty/result': { ranked, voters } },
    );
  }

  async qotyNext() {
    const s = this.state;
    const groups = podiumGroups(this.store.data.qoty?.result?.ranked || [], { minPoints: 1 });
    const shown = s.place || 0;
    if (shown >= groups.length) return this.writeState({ stage: 'qotyList', step: s.step, hold: true });
    const next = shown + 1;
    const more = next < groups.length;
    const duration = this.settings.qotyRevealStepSeconds * 1000;
    return this.writeState({ stage: 'qotyReveal', step: s.step, place: next, hold: !more, deadline: more ? serverNow() + duration : null, duration });
  }

  // ----- after a TV refresh ----------------------------------------------------------------------------

  /** Picks the game back up after the TV page reloads. The current question's timer restarts. */
  resume() {
    return this.run(async () => {
      const s = this.state;
      if (!s || s.paused) return;
      const now = serverNow();
      const restart = (ms) => update(roomRef(this.room, 'state'), { deadline: now + ms, seq: s.seq + 1 });
      switch (s.stage) {
        case 'question':
          if (s.open) await restart(s.duration || this.settings.quoteSeconds * 1000);
          else await this.closeQuestion();
          break;
        case 'qotyVote':
          if (s.open) await restart(s.duration || this.settings.qotyVoteSeconds * 1000);
          else await this.closeQoty();
          break;
        case 'reveal':
        case 'leaderboard':
        case 'intro':
          await restart(s.duration || 8000);
          break;
        case 'winner':
        case 'qotyReveal':
          if (!s.hold) await restart(1500);
          break;
        default:
          break;
      }
    });
  }
}

function stageBase(s) {
  return { step: s.step, sub: s.sub ?? 0, qid: s.qid, kind: s.kind, quoteNumber: s.quoteNumber ?? null };
}

function optionLabel(input, answer) {
  if (!input || answer == null) return null;
  const one = (a) => {
    if (input.type === 'grid' && typeof a === 'number') return gridLabel(input.cols, a);
    if (Array.isArray(input.options) && typeof a === 'number') return input.options[a] ?? null;
    return String(a);
  };
  return Array.isArray(answer) ? orList(answer.map(one).filter((x) => x != null)) || null : one(answer);
}

/** Keeps only plain numbers and flags in results, so a mini-game can't write anything odd to the database. */
function cleanResults(results, answers) {
  const out = {};
  for (const [uid, r] of Object.entries(results || {})) {
    if (!r || typeof r !== 'object') continue;
    out[uid] = {
      choice: typeof r.choice === 'number' ? r.choice : (answers[uid]?.choice ?? null),
      correct: Boolean(r.correct),
      points: Math.round(Number(r.points) || 0),
      fastest: Boolean(r.fastest),
      ms: Math.max(0, Math.round(Number(r.ms) || 0)),
    };
  }
  return out;
}
