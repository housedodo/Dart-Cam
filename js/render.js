import { R, SECTORS, polar, scorePoint } from './board.js';

const TAU = Math.PI * 2;
const VIEW = 200; // mm from the centre to the canvas edge

export function drawBoard(canvas, { darts = [], heat = null, muted = false } = {}) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const font = getComputedStyle(canvas).fontFamily || 'sans-serif';
  const k = size / (2 * VIEW);
  ctx.setTransform(k, 0, 0, k, size / 2, size / 2);
  ctx.clearRect(-VIEW, -VIEW, 2 * VIEW, 2 * VIEW);
  const disc = (r, color) => { ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = color; ctx.fill(); };
  const c = muted
    ? { bg: '#101215', dark: '#1a1d21', light: '#2c3036', a: '#3a3f46', b: '#454b53' }
    : { bg: '#101215', dark: '#17191c', light: '#e8dcb5', a: '#c8362f', b: '#1f8a4c' };
  disc(VIEW - 1, c.bg);
  SECTORS.forEach((n, i) => {
    const from = ((i * 18 - 99) * Math.PI) / 180;
    const to = from + Math.PI / 10;
    const ring = (r0, r1, color) => {
      ctx.beginPath();
      ctx.arc(0, 0, r1, from, to);
      ctx.arc(0, 0, r0, to, from, true);
      ctx.fillStyle = color;
      ctx.fill();
    };
    const even = i % 2 === 0;
    ring(R.outerBull, R.trebleIn, even ? c.dark : c.light);
    ring(R.trebleIn, R.trebleOut, even ? c.a : c.b);
    ring(R.trebleOut, R.doubleIn, even ? c.dark : c.light);
    ring(R.doubleIn, R.doubleOut, even ? c.a : c.b);
    const p = polar(185, i * 18);
    ctx.fillStyle = '#d7dae0';
    ctx.font = `600 15px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(n, p.x, p.y);
  });
  disc(R.outerBull, c.b);
  disc(R.bull, c.a);

  if (heat?.length) drawHeat(ctx, heat, size, k);

  darts.forEach((d, i) => {
    if (d.x === null) return;
    const s = Math.min(1, (VIEW - 6) / Math.hypot(d.x, d.y));
    ctx.beginPath();
    ctx.arc(d.x * s, d.y * s, 6, 0, TAU);
    ctx.fillStyle = '#ffd23f';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#000';
    ctx.stroke();
    ctx.fillStyle = '#000';
    ctx.font = `700 8px ${font}`;
    ctx.fillText(i + 1, d.x * s, d.y * s);
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawHeat(ctx, points, size, k) {
  const layer = document.createElement('canvas');
  layer.width = layer.height = size;
  const g = layer.getContext('2d');
  const radius = 16 * k;
  const alpha = Math.max(0.08, Math.min(0.6, 8 / points.length));
  for (const p of points) {
    const x = size / 2 + p.x * k;
    const y = size / 2 + p.y * k;
    const grad = g.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  const image = g.getImageData(0, 0, size, size);
  const data = image.data;
  let max = 1;
  for (let i = 3; i < data.length; i += 4) max = Math.max(max, data[i]);
  const stops = [[59, 28, 140], [190, 45, 110], [245, 125, 30], [255, 235, 110]];
  for (let i = 0; i < data.length; i += 4) {
    const v = data[i + 3] / max;
    if (!v) continue;
    const t = Math.min(2.999, v * 3);
    const j = t | 0;
    for (let n = 0; n < 3; n++) data[i + n] = stops[j][n] + (stops[j + 1][n] - stops[j][n]) * (t - j);
    data[i + 3] = Math.min(235, 60 + v * 220);
  }
  g.putImageData(image, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}

export function boardEventToDart(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2 * VIEW;
  const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2 * VIEW;
  return scorePoint(x, y);
}
