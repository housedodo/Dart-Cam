// Camera access, calibration mapping and the frame loop around the Detector.
import { R, CALIBRATION, polar } from './board.js';
import { solveHomography, applyH } from './homography.js';
import { Detector } from './detector.js';
import { toGray } from './vision.js';

const MAX_SIDE = 640;
const INTERVAL = 90;

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.timer = null;
    this.work = document.createElement('canvas');
  }

  async start() {
    if (this.stream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera needs HTTPS (or localhost).');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    if (!this.video.videoWidth) await new Promise((r) => this.video.addEventListener('loadedmetadata', r, { once: true }));
  }

  stop() {
    this.stopDetection();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  // points: the four calibration marks, normalised 0..1 in the video frame.
  startDetection(points, onEvent) {
    this.stopDetection();
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    const marks = points.map((p) => ({ x: p.x * vw, y: p.y * vh }));
    const toImage = solveHomography(CALIBRATION, marks);
    if (!toImage) throw new Error('Calibration points are invalid.');

    // Crop to the board plus room for darts and flights sticking out.
    const ring = (radius) => Array.from({ length: 72 }, (_, i) => applyH(toImage, polar(radius, i * 5)));
    const outline = ring(R.doubleOut * 1.3);
    const clamp = (v, max) => Math.max(0, Math.min(max, v));
    const x0 = clamp(Math.min(...outline.map((p) => p.x)), vw);
    const y0 = clamp(Math.min(...outline.map((p) => p.y)), vh);
    const cw = clamp(Math.max(...outline.map((p) => p.x)), vw) - x0;
    const ch = clamp(Math.max(...outline.map((p) => p.y)), vh) - y0;
    const scale = Math.min(1, MAX_SIDE / Math.max(cw, ch));
    const w = Math.round(cw * scale);
    const h = Math.round(ch * scale);
    this.work.width = w;
    this.work.height = h;
    const ctx = this.work.getContext('2d', { willReadFrequently: true });

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    outline.forEach((p) => ctx.lineTo((p.x - x0) * scale, (p.y - y0) * scale));
    ctx.fill();
    const maskData = ctx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) mask[i] = maskData[i * 4] > 127 ? 1 : 0;

    const toBoard = solveHomography(marks, CALIBRATION);
    this.detector = new Detector(w, h, mask);
    const gray = new Uint8Array(w * h);
    this.timer = setInterval(() => {
      if (this.video.readyState < 2) return;
      ctx.drawImage(this.video, x0, y0, cw, ch, 0, 0, w, h);
      toGray(ctx.getImageData(0, 0, w, h).data, gray);
      for (const event of this.detector.process(gray, performance.now())) {
        if (event.type === 'dart') {
          const p = applyH(toBoard, { x: event.x / scale + x0, y: event.y / scale + y0 });
          onEvent({ ...event, x: p.x, y: p.y });
        } else onEvent(event);
      }
    }, INTERVAL);
  }

  stopDetection() {
    clearInterval(this.timer);
    this.timer = null;
  }
}

// Draws the wire frame of the board as implied by the calibration points.
export function drawOverlay(ctx, points, w, h, active = -1) {
  ctx.clearRect(0, 0, w, h);
  const px = points.map((p) => ({ x: p.x * w, y: p.y * h }));
  const m = px.length === 4 ? solveHomography(CALIBRATION, px) : null;
  const unit = Math.max(w, h) / 500;
  if (m) {
    ctx.strokeStyle = '#35e0ff';
    ctx.lineWidth = unit;
    const path = (list) => {
      ctx.beginPath();
      list.forEach((p) => { const q = applyH(m, p); ctx.lineTo(q.x, q.y); });
      ctx.stroke();
    };
    for (const r of [R.doubleOut, R.doubleIn, R.trebleOut, R.trebleIn, R.outerBull]) {
      path(Array.from({ length: 73 }, (_, i) => polar(r, i * 5)));
    }
    for (let i = 0; i < 20; i++) path([polar(R.outerBull, i * 18 + 9), polar(R.doubleOut, i * 18 + 9)]);
    const top = applyH(m, polar(195, 0));
    ctx.fillStyle = '#35e0ff';
    ctx.font = `700 ${unit * 14}px system-ui`;
    ctx.textAlign = 'center';
    ctx.fillText('20', top.x, top.y);
  }
  px.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, unit * 9, 0, Math.PI * 2);
    ctx.strokeStyle = i === active ? '#ffd23f' : '#ff4fa3';
    ctx.lineWidth = unit * 2;
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.font = `700 ${unit * 11}px system-ui`;
    ctx.textAlign = 'center';
    ctx.fillText(i + 1, p.x, p.y - unit * 13);
  });
}
