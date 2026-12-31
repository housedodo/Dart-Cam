import { replay } from './games.js';

const pct = (a, b) => (b ? (100 * a) / b : null);
const avg = (a, b) => (b ? a / b : null);

// Aggregates statistics per player name over any number of matches.
export function playerStats(matches) {
  const out = new Map();
  const get = (name) => {
    const key = name.trim().toLowerCase();
    if (!out.has(key)) {
      out.set(key, {
        name, matches: 0, matchesWon: 0, legsWon: 0, darts: 0, x01Darts: 0, x01Points: 0,
        first9Darts: 0, first9Points: 0, highVisit: 0, ton: 0, ton40: 0, max: 0, busts: 0,
        highCheckout: 0, bestLeg: null, doubleAttempts: 0, checkouts: 0,
        cricketDarts: 0, cricketMarks: 0, trebles: 0, doubles: 0, bulls: 0, misses: 0,
        segments: {}, points: [],
      });
    }
    return out.get(key);
  };

  for (const match of matches) {
    const state = replay(match);
    for (const name of match.players) get(name).matches++;
    if (state.winner !== null) get(match.players[state.winner]).matchesWon++;
    const x01 = match.config.game === 'x01';
    for (const leg of state.legsPlayed) {
      const s = get(leg.winner);
      s.legsWon++;
      if (x01 && match.config.start === 501 && (s.bestLeg === null || leg.darts < s.bestLeg)) s.bestLeg = leg.darts;
    }
    for (const v of state.visits) {
      const s = get(v.name);
      for (const d of v.darts) {
        s.darts++;
        if (d.mult === 3) s.trebles++;
        if (d.mult === 2 && d.seg !== 25) s.doubles++;
        if (d.seg === 25) s.bulls++;
        if (!d.seg) s.misses++;
        s.segments[d.label] = (s.segments[d.label] || 0) + 1;
        if (d.x !== null) s.points.push({ x: d.x, y: d.y, approx: d.approx });
      }
      if (match.config.game === 'cricket') {
        s.cricketDarts += v.darts.length;
        s.cricketMarks += v.marks;
      }
      if (!x01) continue;
      s.x01Darts += v.darts.length;
      s.x01Points += v.scored;
      if (v.index < 3) { s.first9Darts += v.darts.length; s.first9Points += v.scored; }
      if (v.bust) s.busts++;
      s.highVisit = Math.max(s.highVisit, v.scored);
      if (v.scored === 180) s.max++;
      else if (v.scored >= 140) s.ton40++;
      else if (v.scored >= 100) s.ton++;
      s.doubleAttempts += v.doubleAttempts;
      if (v.won && match.config.out === 'double') s.checkouts++;
      s.highCheckout = Math.max(s.highCheckout, v.checkout);
    }
  }

  return [...out.values()].map((s) => ({
    ...s,
    average: avg(s.x01Points * 3, s.x01Darts),
    first9: avg(s.first9Points * 3, s.first9Darts),
    checkoutPct: pct(s.checkouts, s.doubleAttempts),
    mpr: avg(s.cricketMarks * 3, s.cricketDarts),
    treblePct: pct(s.trebles, s.darts),
    doublePct: pct(s.doubles, s.darts),
    grouping: grouping(s.points.filter((p) => !p.approx)),
  }));
}

// Mean distance from the player's average impact point, and that point's offset from the bull.
export function grouping(points) {
  if (!points.length) return null;
  const cx = points.reduce((a, p) => a + p.x, 0) / points.length;
  const cy = points.reduce((a, p) => a + p.y, 0) / points.length;
  const spread = points.reduce((a, p) => a + Math.hypot(p.x - cx, p.y - cy), 0) / points.length;
  return { cx, cy, spread };
}
