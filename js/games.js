// Game rules. A match is replayed from its log of visits, so undo and
// correcting an earlier dart are just edits to the log.
import { makeDart } from './board.js';

export const GAMES = {
  x01: 'X01',
  cricket: 'Cricket',
  clock: 'Around the Clock',
  countup: 'Count-Up',
};
export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25];

export const defaultConfig = () => ({
  game: 'x01', start: 501, in: 'straight', out: 'double',
  cricket: 'standard', rounds: 8, legs: 1, sets: 1,
});

const freshLeg = (config) => ({
  remaining: config.start, opened: config.in !== 'double',
  marks: Object.fromEntries(CRICKET_TARGETS.map((t) => [t, 0])),
  points: 0, target: 1, total: 0, darts: 0, visits: 0,
});

const isDouble = (d) => d.mult === 2;
const finishes = (d, out) => out === 'straight' || isDouble(d) || (out === 'master' && d.mult === 3);

function applyX01(config, p, dart, visit) {
  if (!p.opened) {
    if (!isDouble(dart)) return {};
    p.opened = true;
  }
  const left = p.remaining - dart.value;
  const bust = left < 0 || (left === 0 && !finishes(dart, config.out)) || (left === 1 && config.out !== 'straight');
  if (bust) {
    p.remaining = visit.startRemaining;
    p.opened = visit.startOpened;
    return { bust: true };
  }
  p.remaining = left;
  return { scored: dart.value, won: left === 0 };
}

function applyCricket(config, players, i, dart) {
  const p = players[i];
  if (!CRICKET_TARGETS.includes(dart.seg)) return {};
  const t = dart.seg;
  const used = Math.min(dart.mult, 3 - p.marks[t]);
  p.marks[t] += used;
  const extra = dart.mult - used;
  const open = players.filter((o, k) => k !== i && o.marks[t] < 3);
  let marks = used;
  if (extra > 0 && open.length) {
    marks += extra;
    if (config.cricket === 'cutthroat') open.forEach((o) => { o.points += extra * t; });
    else p.points += extra * t;
  }
  const closed = CRICKET_TARGETS.every((n) => p.marks[n] === 3);
  const best = players.every((o) =>
    config.cricket === 'cutthroat' ? p.points <= o.points : p.points >= o.points);
  return { marks, won: closed && best };
}

function applyClock(p, dart) {
  const wanted = p.target <= 20 ? p.target : 25;
  if (dart.seg !== wanted) return {};
  p.target++;
  return { hit: true, won: p.target > 21 };
}

// log: [{darts:[dart], done:boolean}]
export function replay(match) {
  const { config, players: names, log } = match;
  const n = names.length;
  const state = {
    players: names.map((name) => ({ name, legs: 0, sets: 0, ...freshLeg(config) })),
    current: 0, leg: 1, set: 1, legStarter: 0, winner: null,
    visit: null, visits: [], legsPlayed: [],
  };

  const newLeg = () => {
    state.legStarter = (state.legStarter + 1) % n;
    state.current = state.legStarter;
    for (const p of state.players) Object.assign(p, freshLeg(config));
  };

  const winLeg = (i) => {
    const w = state.players[i];
    state.legsPlayed.push({ winner: w.name, darts: w.darts });
    w.legs++;
    if (w.legs >= config.legs) {
      w.sets++;
      if (w.sets >= config.sets) { state.winner = i; return; }
      for (const p of state.players) p.legs = 0;
      state.set++;
      state.leg = 1;
    } else state.leg++;
    state.pendingLeg = true;
  };

  for (const entry of log) {
    if (state.winner !== null) break;
    const i = state.current;
    const p = state.players[i];
    const visit = {
      player: i, name: p.name, leg: state.legsPlayed.length, darts: [], scored: 0, marks: 0,
      startRemaining: p.remaining, startOpened: p.opened, bust: false, won: false, complete: false,
      doubleAttempts: 0, checkout: 0, index: p.visits,
    };
    for (const dart of entry.darts) {
      if (visit.complete) break;
      const before = p.remaining;
      if (config.game === 'x01' && config.out === 'double' && before <= 50 && (before === 50 || (before <= 40 && before % 2 === 0))) {
        visit.doubleAttempts++;
      }
      visit.darts.push(dart);
      p.darts++;
      let r = {};
      if (config.game === 'x01') r = applyX01(config, p, dart, visit);
      else if (config.game === 'cricket') r = applyCricket(config, state.players, i, dart);
      else if (config.game === 'clock') r = applyClock(p, dart);
      else r = { scored: dart.value };

      if (r.bust) { visit.bust = true; visit.scored = 0; visit.complete = true; }
      visit.scored += r.scored || 0;
      visit.marks += r.marks || 0;
      if (config.game === 'countup') p.total += r.scored;
      if (r.won) {
        visit.won = true;
        visit.complete = true;
        if (config.game === 'x01') visit.checkout = visit.startRemaining;
      }
      if (visit.darts.length === 3) visit.complete = true;
    }
    if (config.game === 'x01' && visit.bust) p.remaining = visit.startRemaining;
    state.visits.push(visit);
    if (!entry.done && !visit.won) { state.visit = visit; return state; }

    p.visits++;
    if (visit.won) winLeg(i);
    else if (config.game === 'countup' && i === (state.legStarter + n - 1) % n && p.visits >= config.rounds) {
      const top = Math.max(...state.players.map((q) => q.total));
      const leaders = state.players.filter((q) => q.total === top);
      if (leaders.length === 1) winLeg(state.players.indexOf(leaders[0]));
    }
    // A winning visit stays on screen until the darts are pulled.
    if (!entry.done) { state.visit = visit; return state; }
    if (state.winner === null) {
      if (state.pendingLeg) { newLeg(); state.pendingLeg = false; }
      else state.current = (i + 1) % n;
    }
  }
  return state;
}

// ---- log editing ----
const openEntry = (log) => (log.length && !log[log.length - 1].done ? log[log.length - 1] : null);

export function addDart(match, dart) {
  const state = replay(match);
  if (state.winner !== null || state.visit?.complete) return false;
  let entry = openEntry(match.log);
  if (!entry) match.log.push((entry = { darts: [], done: false }));
  entry.darts.push(dart);
  return true;
}

// Ends the turn (darts pulled). Darts not detected count as misses.
export function endVisit(match) {
  const state = replay(match);
  let entry = openEntry(match.log);
  if (!entry) {
    if (state.winner !== null) return false;
    match.log.push((entry = { darts: [], done: false }));
  }
  if (!state.visit?.complete) {
    while (entry.darts.length < 3) entry.darts.push(makeDart(0, 0));
  }
  entry.done = true;
  return true;
}

export function undo(match) {
  const entry = match.log[match.log.length - 1];
  if (!entry) return;
  if (entry.done) entry.done = false;
  entry.darts.pop();
  if (!entry.darts.length) match.log.pop();
}

export function replaceDart(match, index, dart) {
  const entry = match.log[match.log.length - 1];
  if (entry?.darts[index]) entry.darts[index] = dart;
}

// ---- checkout suggestions ----
const THROWS = [];
for (let s = 20; s >= 1; s--) THROWS.push(makeDart(s, 3));
THROWS.push(makeDart(25, 2), makeDart(25, 1));
for (let s = 20; s >= 1; s--) THROWS.push(makeDart(s, 1));
for (let s = 20; s >= 1; s--) THROWS.push(makeDart(s, 2));
const PREFERRED = [20, 16, 18, 12, 8, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];

export function checkout(remaining, dartsLeft, out) {
  if (remaining > 180 || remaining < 1 || dartsLeft < 1) return null;
  const last = [];
  if (out === 'straight') last.push(...THROWS);
  else {
    last.push(...PREFERRED.map((s) => makeDart(s, 2)), makeDart(25, 2));
    if (out === 'master') last.push(...THROWS.filter((d) => d.mult === 3));
  }
  const search = (left, count) => {
    if (count === 1) {
      const d = last.find((x) => x.value === left);
      return d ? [d.label] : null;
    }
    for (const first of THROWS) {
      if (first.value >= left) continue;
      const rest = search(left - first.value, count - 1);
      if (rest) return [first.label, ...rest];
    }
    return null;
  };
  for (let count = 1; count <= dartsLeft; count++) {
    const found = search(remaining, count);
    if (found) return found;
  }
  return null;
}
