import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { scorePoint, polar, makeDart, keypadDart, CALIBRATION } from '../js/board.js';
import { solveHomography, applyH } from '../js/homography.js';
import { replay, addDart, endVisit, undo, checkout, defaultConfig } from '../js/games.js';
import { playerStats } from '../js/stats.js';
import { Detector } from '../js/detector.js';

const match = (config = {}, players = ['A', 'B']) => ({ id: 'm', config: { ...defaultConfig(), ...config }, players, log: [] });
const d = (label) => {
  if (label === 'BULL') return makeDart(25, 2);
  if (label === 'MISS') return makeDart(0, 0);
  return makeDart(Number(label.slice(1)), { S: 1, D: 2, T: 3 }[label[0]]);
};
const turn = (m, ...labels) => { labels.forEach((l) => addDart(m, d(l))); endVisit(m); };

test('scoring by position', () => {
  const at = (r, deg) => { const p = polar(r, deg); return scorePoint(p.x, p.y).label; };
  assert.equal(at(0, 0), 'BULL');
  assert.equal(at(10, 0), '25');
  assert.equal(at(103, 0), 'T20');
  assert.equal(at(166, 90), 'D6');
  assert.equal(at(130, 180), 'S3');
  assert.equal(at(130, 270), 'S11');
  assert.equal(at(171, 0), 'MISS');
});

test('homography maps calibration marks back to board coordinates', () => {
  const image = [{ x: 410, y: 80 }, { x: 650, y: 300 }, { x: 380, y: 560 }, { x: 140, y: 290 }];
  const h = solveHomography(image, CALIBRATION);
  image.forEach((p, i) => {
    const q = applyH(h, p);
    assert.ok(Math.hypot(q.x - CALIBRATION[i].x, q.y - CALIBRATION[i].y) < 1e-6);
  });
});

test('x01: double out, bust, checkout and stats', () => {
  const m = match({ start: 101 });
  turn(m, 'T20', 'S1', 'S20'); // A: 20 left
  turn(m, 'T20', 'T20');       // B busts
  assert.equal(replay(m).players[1].remaining, 101);
  addDart(m, d('D10'));
  let s = replay(m);
  assert.equal(s.winner, 0);
  endVisit(m);
  s = playerStats([m]);
  assert.equal(s[0].highCheckout, 20);
  assert.equal(s[0].checkoutPct, 50); // missed one dart at D20, then hit D10
  assert.equal(s[1].busts, 1);
  undo(m);
  assert.equal(replay(m).winner, null);
});

test('legs alternate the starting player', () => {
  const m = match({ start: 101, legs: 2 });
  turn(m, 'T17', 'BULL');
  assert.equal(replay(m).current, 1);
  assert.equal(replay(m).players[0].legs, 1);
  assert.equal(replay(m).players[1].remaining, 101);
});

test('cricket standard and cut-throat points', () => {
  for (const [mode, expected] of [['standard', [60, 0]], ['cutthroat', [0, 60]]]) {
    const m = match({ game: 'cricket', cricket: mode });
    turn(m, 'T20', 'T20');
    assert.deepEqual(replay(m).players.map((p) => p.points), expected);
  }
});

test('around the clock and count-up finish', () => {
  const clock = match({ game: 'clock' }, ['A']);
  for (let n = 1; n <= 20; n++) addDartAndMaybeEnd(clock, `S${n}`);
  addDart(clock, d('BULL'));
  assert.equal(replay(clock).winner, 0);

  const count = match({ game: 'countup', rounds: 2 });
  turn(count, 'S20'); turn(count, 'S1'); turn(count, 'S20');
  assert.equal(replay(count).winner, null);
  turn(count, 'S1');
  assert.equal(replay(count).winner, 0);
});
function addDartAndMaybeEnd(m, label) {
  addDart(m, d(label));
  if (replay(m).visit?.complete) endVisit(m);
}

test('checkout suggestions', () => {
  assert.deepEqual(checkout(40, 3, 'double'), ['D20']);
  assert.deepEqual(checkout(170, 3, 'double'), ['T20', 'T20', 'BULL']);
  assert.equal(checkout(169, 3, 'double'), null);
});

test('detector: dart, second dart, hand, takeout', () => {
  const w = 200, h = 200;
  const mask = new Uint8Array(w * h).fill(1);
  const det = new Detector(w, h, mask);
  const board = new Uint8Array(w * h).map((_, i) => (((i % w) >> 4) + ((i / w) >> 4)) % 2 ? 180 : 60);
  // Horizontal dart: thin point at x0, wide flight at the far end.
  const dart = (frame, x0, y) => {
    const out = frame.slice();
    for (let x = x0; x < x0 + 60; x++) {
      const half = x < x0 + 20 ? 1 : x < x0 + 45 ? 3 : 8;
      for (let k = y - half; k <= y + half; k++) out[k * w + x] = 255 - frame[k * w + x] > 80 ? 250 : 10;
    }
    return out;
  };
  let t = 0;
  const feed = (frame) => {
    const events = [];
    for (let i = 0; i < 8; i++) events.push(...det.process(frame, (t += 90)));
    return events;
  };
  assert.equal(feed(board)[0].type, 'ready');
  const one = dart(board, 40, 60);
  let [e] = feed(one);
  assert.equal(e.type, 'dart');
  assert.ok(Math.hypot(e.x - 40, e.y - 60) < 3, `tip ${e.x},${e.y}`);
  [e] = feed(dart(one, 90, 130));
  assert.ok(Math.hypot(e.x - 90, e.y - 130) < 3);
  const hand = board.slice();
  for (let i = 0; i < hand.length / 2; i++) hand[i] = 120;
  assert.deepEqual(feed(hand), []);
  assert.deepEqual(feed(board).map((x) => x.type), ['takeout']);
});

test('keypad darts land in the right field and stay out of grouping', () => {
  for (let seg = 1; seg <= 20; seg++) {
    for (let mult = 1; mult <= 3; mult++) {
      const d = keypadDart(seg, mult);
      assert.equal(scorePoint(d.x, d.y).label, d.label);
    }
  }
  for (const mult of [1, 2]) assert.equal(scorePoint(keypadDart(25, mult).x, keypadDart(25, mult).y).mult, mult);
  const m = match();
  addDart(m, keypadDart(20, 3));
  assert.equal(playerStats([m])[0].grouping, null);
  assert.equal(playerStats([m])[0].points.length, 1);
});

test('the offline cache lists every app file', () => {
  const root = new URL('../', import.meta.url);
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  for (const dir of ['js', 'css', 'vendor', 'fonts']) {
    for (const name of readdirSync(new URL(dir, root))) {
      if (!name.startsWith('LICENSE')) assert.ok(sw.includes(`'${dir}/${name}'`), `${dir}/${name} missing from sw.js`);
    }
  }
});
