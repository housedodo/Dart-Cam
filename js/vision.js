// Pure image processing on grayscale buffers (no DOM), so it can be unit tested.

export function toGray(rgba, out) {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  }
  return out;
}

// Pixels inside `mask` that differ by more than `threshold`, after removing the
// global brightness shift (phone auto-exposure changes the whole frame at once).
export function diffMask(a, b, mask, threshold, out) {
  let shift = 0;
  let n = 0;
  for (let i = 0; i < a.length; i += 7) {
    if (mask[i]) { shift += a[i] - b[i]; n++; }
  }
  shift = n ? shift / n : 0;
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    const on = mask[i] && Math.abs(a[i] - b[i] - shift) > threshold ? 1 : 0;
    out[i] = on;
    count += on;
  }
  return count;
}

export function dilate(src, w, h, radius) {
  const tmp = new Uint8Array(src.length);
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      for (let k = Math.max(0, x - radius); k <= Math.min(w - 1, x + radius); k++) tmp[y * w + k] = 1;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!tmp[y * w + x]) continue;
      for (let k = Math.max(0, y - radius); k <= Math.min(h - 1, y + radius); k++) out[k * w + x] = 1;
    }
  }
  return out;
}

// 8-connected components; each is a list of pixel indices, biggest first.
export function components(mask, w, h) {
  const seen = new Uint8Array(mask.length);
  const stack = [];
  const list = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const pixels = [];
    seen[s] = 1;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop();
      pixels.push(i);
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
    }
    list.push(pixels);
  }
  return list.sort((a, b) => b.length - a.length);
}

function principalAxis(points) {
  let mx = 0;
  let my = 0;
  for (const p of points) { mx += p.x; my += p.y; }
  mx /= points.length;
  my /= points.length;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const p of points) {
    xx += (p.x - mx) ** 2;
    yy += (p.y - my) ** 2;
    xy += (p.x - mx) * (p.y - my);
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const mean = (xx + yy) / 2;
  const d = Math.hypot((xx - yy) / 2, xy);
  const elongation = Math.sqrt((mean + d) / Math.max(mean - d, 1e-6));
  return { mx, my, ux, uy, elongation };
}

// Finds the point where a newly arrived dart touches the board. The dart is an
// elongated blob; the flight end is wide and the point end is narrow.
export function findTip(changed, w, h) {
  const blobs = components(dilate(changed, w, h, 2), w, h);
  if (!blobs.length) return null;
  const toPoints = (blob) => blob.filter((i) => changed[i]).map((i) => ({ x: i % w, y: (i / w) | 0 }));
  let points = toPoints(blobs[0]);
  if (points.length < 8) return null;

  // Barrel and flight can separate (thin shaft, low contrast): join fragments on the same line.
  const main = principalAxis(points);
  const length = Math.sqrt(points.length) * 4;
  for (const blob of blobs.slice(1, 6)) {
    const part = toPoints(blob);
    if (part.length < 6) continue;
    const c = principalAxis(part);
    const along = Math.abs((c.mx - main.mx) * main.ux + (c.my - main.my) * main.uy);
    const across = Math.abs((c.mx - main.mx) * -main.uy + (c.my - main.my) * main.ux);
    if (across < 8 && along < length) points = points.concat(part);
  }

  const axis = principalAxis(points);
  const proj = points.map((p) => ({
    p,
    t: (p.x - axis.mx) * axis.ux + (p.y - axis.my) * axis.uy,
    s: (p.x - axis.mx) * -axis.uy + (p.y - axis.my) * axis.ux,
  }));
  proj.sort((a, b) => a.t - b.t);
  const min = proj[0].t;
  const max = proj[proj.length - 1].t;
  const span = max - min;

  // Seen head-on the dart is a round blob and the direction is unknown.
  if (axis.elongation < 1.6) return { x: axis.mx, y: axis.my, confidence: 0.3, area: points.length };

  const width = (list) => {
    if (!list.length) return 0;
    const m = list.reduce((a, q) => a + q.s, 0) / list.length;
    return Math.sqrt(list.reduce((a, q) => a + (q.s - m) ** 2, 0) / list.length);
  };
  const low = width(proj.filter((q) => q.t < min + span * 0.3));
  const high = width(proj.filter((q) => q.t > max - span * 0.3));
  const fromLow = low <= high;
  const end = proj.filter((q) => (fromLow ? q.t <= min + 1.5 : q.t >= max - 1.5));
  const x = end.reduce((a, q) => a + q.p.x, 0) / end.length;
  const y = end.reduce((a, q) => a + q.p.y, 0) / end.length;
  const ratio = Math.min(low, high) / Math.max(low, high, 1e-6);
  const confidence = Math.max(0.35, Math.min(0.95, 1.2 - ratio));
  return { x, y, confidence, area: points.length };
}
