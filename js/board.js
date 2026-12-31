// Board geometry in millimetres. Origin = bull, x to the right, y down.
export const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
export const R = { bull: 6.35, outerBull: 15.9, trebleIn: 99, trebleOut: 107, doubleIn: 162, doubleOut: 170, board: 225.5 };

// Point at `radius` mm and `deg` degrees clockwise from 12 o'clock.
export function polar(radius, deg) {
  const a = (deg * Math.PI) / 180;
  return { x: radius * Math.sin(a), y: -radius * Math.cos(a) };
}

// Calibration marks: outer edge of the double ring, on four wires 90 degrees apart.
export const CALIBRATION = [
  { label: 'between 20 and 1', deg: 9 },
  { label: 'between 6 and 10', deg: 99 },
  { label: 'between 3 and 19', deg: 189 },
  { label: 'between 11 and 14', deg: 279 },
].map((m) => ({ ...m, ...polar(R.doubleOut, m.deg) }));

export function makeDart(seg, mult, x = null, y = null) {
  const value = seg * mult;
  let label = 'MISS';
  if (seg === 25) label = mult === 2 ? 'BULL' : '25';
  else if (seg > 0) label = (mult === 3 ? 'T' : mult === 2 ? 'D' : 'S') + seg;
  return { seg, mult, value, label, x, y };
}

// A dart typed on the keypad: only the field is known, so place it mid-field
// (good enough for the heatmap, flagged so it does not count towards grouping).
export function keypadDart(seg, mult) {
  if (!seg) return makeDart(0, 0);
  const radius = seg === 25 ? (mult === 2 ? 0 : 11) : mult === 3 ? 103 : mult === 2 ? 166 : 134;
  const p = polar(radius, seg === 25 ? 0 : SECTORS.indexOf(seg) * 18);
  return { ...makeDart(seg, mult, p.x, p.y), approx: true };
}

export function scorePoint(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return makeDart(25, 2, x, y);
  if (r <= R.outerBull) return makeDart(25, 1, x, y);
  if (r > R.doubleOut) return makeDart(0, 0, x, y);
  const deg = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  const seg = SECTORS[Math.floor(((deg + 9) % 360) / 18)];
  const mult = r >= R.doubleIn ? 2 : r >= R.trebleIn && r <= R.trebleOut ? 3 : 1;
  return makeDart(seg, mult, x, y);
}
