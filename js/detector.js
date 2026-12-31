import { diffMask, findTip } from './vision.js';

const DEFAULTS = {
  threshold: 26,        // grey level change that counts as "different"
  motion: 0.0006,       // frame-to-frame changed fraction that means "moving"
  stableFrames: 4,
  minDart: 0.0007,      // changed fraction of the board area
  maxDart: 0.07,        // anything bigger is a hand or a person
  emptyMatch: 0.0012,
  blockedMs: 6000,
};

// Feed it grayscale frames. It returns events:
//   {type:'ready'}  reference of the empty board taken
//   {type:'dart', x, y, confidence}
//   {type:'takeout'}  darts removed
//   {type:'blocked'}  view changed and does not settle back
export class Detector {
  constructor(width, height, mask, options = {}) {
    this.w = width;
    this.h = height;
    this.mask = mask;
    this.o = { ...DEFAULTS, ...options };
    this.area = mask.reduce((a, v) => a + (v ? 1 : 0), 0) || 1;
    this.tmp = new Uint8Array(width * height);
    this.reset();
  }

  reset() {
    this.state = 'init';
    this.prev = null;
    this.ref = null;
    this.empty = null;
    this.darts = 0;
    this.stable = 0;
    this.since = 0;
    this.reported = false;
  }

  changed(a, b) {
    return diffMask(a, b, this.mask, this.o.threshold, this.tmp) / this.area;
  }

  process(frame, now) {
    const events = [];
    const moving = this.prev ? this.changed(frame, this.prev) > this.o.motion : true;
    this.prev = frame.slice();
    this.stable = moving ? 0 : this.stable + 1;
    const settled = this.stable >= this.o.stableFrames;

    if (this.state === 'init') {
      if (settled) {
        this.empty = frame.slice();
        this.ref = frame.slice();
        this.state = 'watching';
        events.push({ type: 'ready' });
      }
    } else if (this.state === 'watching') {
      if (moving || this.changed(frame, this.ref) > this.o.minDart) {
        this.state = 'moving';
        this.since = now;
        this.reported = false;
      }
    } else if (settled) {
      const event = this.analyse(frame);
      if (event) events.push(event);
    }

    if (this.state === 'moving' && !this.reported && now - this.since > this.o.blockedMs) {
      this.reported = true;
      events.push({ type: 'blocked' });
    }
    return events;
  }

  analyse(frame) {
    const vsEmpty = this.changed(frame, this.empty);
    if (this.darts > 0 && vsEmpty < this.o.emptyMatch) {
      this.accept(frame);
      this.empty = frame.slice();
      this.darts = 0;
      return { type: 'takeout' };
    }
    const vsRef = this.changed(frame, this.ref);
    if (vsRef > this.o.maxDart) return null; // still obstructed, keep waiting
    if (vsRef < this.o.minDart) {
      this.accept(frame);
      return null;
    }
    // A removed dart makes pixels look like the empty board again.
    const mask = this.tmp.slice();
    let restored = 0;
    let total = 0;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      total++;
      if (Math.abs(frame[i] - this.empty[i]) <= this.o.threshold) restored++;
    }
    if (this.darts > 0 && restored / total > 0.7) {
      this.accept(frame);
      return null;
    }
    const tip = findTip(mask, this.w, this.h);
    this.accept(frame);
    if (!tip) return null;
    this.darts++;
    return { type: 'dart', x: tip.x, y: tip.y, confidence: tip.confidence };
  }

  accept(frame) {
    this.ref = frame.slice();
    this.state = 'watching';
  }

  // Manual "the board is empty now" (after the camera was bumped, lights changed...).
  rebase() {
    this.reset();
  }
}
