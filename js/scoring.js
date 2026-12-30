// Scoring, rankings and the Quote of the Year count. Pure functions: the TV calls them, the tests run them in Node.

/**
 * Scores one question.
 * answers: { uid: { choice, at } } where `at` is the Firebase server time of the answer.
 * correct: the right choice, a list of right choices when more than one counts, or null when there's no right answer.
 * The single fastest correct answer gets the bonus; answers on the same millisecond share it.
 * Returns { uid: { choice, correct, points, fastest, ms } }.
 */
export function scoreQuestion({ answers, correct, openAt, pointsCorrect = 100, pointsFastest = 25 }) {
  const results = {};
  let fastestAt = Infinity;
  for (const [uid, answer] of Object.entries(answers || {})) {
    if (!answer || typeof answer.choice !== 'number') continue;
    const isCorrect = isRight(correct, answer.choice);
    results[uid] = {
      choice: answer.choice,
      correct: isCorrect,
      points: isCorrect ? pointsCorrect : 0,
      fastest: false,
      ms: Math.max(0, (answer.at || 0) - (openAt || 0)),
    };
    if (isCorrect && answer.at < fastestAt) fastestAt = answer.at;
  }
  if (fastestAt !== Infinity) {
    for (const [uid, result] of Object.entries(results)) {
      if (result.correct && answers[uid].at === fastestAt) {
        result.fastest = true;
        result.points += pointsFastest;
      }
    }
  }
  return results;
}

/** Whether a choice matches the right answer: one choice, or any of a list. */
export function isRight(correct, choice) {
  if (correct == null) return false;
  return Array.isArray(correct) ? correct.includes(choice) : choice === correct;
}

/**
 * Totals for every current player from the per-question results, best first.
 * Ties on score are broken by "Fastest" badges; still level means a shared place (1, 2, 2, 4).
 * excludeQids leaves out questions, to get the standings as they were before them.
 */
export function standings(players, results, excludeQids = []) {
  const excluded = new Set(excludeQids);
  const totals = {};
  for (const [uid, player] of Object.entries(players || {})) {
    totals[uid] = { uid, name: player?.name || '', score: 0, fastest: 0 };
  }
  for (const [qid, perPlayer] of Object.entries(results || {})) {
    if (excluded.has(qid)) continue;
    for (const [uid, result] of Object.entries(perPlayer || {})) {
      const row = totals[uid];
      if (!row) continue;
      row.score += Number(result?.points) || 0;
      if (result?.fastest) row.fastest += 1;
    }
  }
  const list = Object.values(totals);
  list.sort((a, b) => b.score - a.score || b.fastest - a.fastest || a.name.localeCompare(b.name));
  return withRanks(list, (a, b) => a.score === b.score && a.fastest === b.fastest);
}

/** Adds competition ranks to an already-sorted list: equal neighbours share a rank. */
export function withRanks(sorted, same) {
  sorted.forEach((row, i) => {
    row.rank = i > 0 && same(sorted[i - 1], row) ? sorted[i - 1].rank : i + 1;
  });
  return sorted;
}

/**
 * Counts Quote of the Year votes: 1st = 3 points, 2nd = 2, 3rd = 1.
 * Ties go to more 1st-place votes, then more 2nd-place votes; still level means a shared place.
 * votes: { uid: { first, second, third } } holding quote IDs. ids: the quotes that were played, in order.
 */
export function tallyQoty(votes, ids) {
  const rows = new Map(ids.map((id, order) => [id, { id, order, points: 0, firsts: 0, seconds: 0, thirds: 0 }]));
  const ranks = [['first', 3, 'firsts'], ['second', 2, 'seconds'], ['third', 1, 'thirds']];
  for (const vote of Object.values(votes || {})) {
    const seen = new Set();
    for (const [key, points, field] of ranks) {
      const id = vote?.[key];
      const row = rows.get(id);
      if (!row || seen.has(id)) continue;
      seen.add(id);
      row.points += points;
      row[field] += 1;
    }
  }
  const list = [...rows.values()];
  list.sort((a, b) => b.points - a.points || b.firsts - a.firsts || b.seconds - a.seconds || a.order - b.order);
  return withRanks(list, (a, b) => a.points === b.points && a.firsts === b.firsts && a.seconds === b.seconds);
}

/**
 * The places to reveal on a podium, in reveal order (3rd, then 2nd, then 1st).
 * Shared places come out as one group; a place nobody holds (1, 1, 3) is simply missing.
 */
export function podiumGroups(ranked, { minPoints = null } = {}) {
  const groups = new Map();
  for (const row of ranked) {
    if (row.rank > 3) continue;
    if (minPoints != null && (row.points ?? row.score) < minPoints) continue;
    if (!groups.has(row.rank)) groups.set(row.rank, []);
    groups.get(row.rank).push(row);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([rank, rows]) => ({ rank, rows }));
}
