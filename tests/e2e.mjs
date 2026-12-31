// Drives the real app in Chromium with a synthetic camera: a drawn board seen
// in perspective, with darts that appear and disappear.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const port = 8123;
const server = spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env, PORT: port } });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch();

try {
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const [{ CALIBRATION, polar }, { solveHomography, applyH }, { drawBoard }] = await Promise.all(
        ['/js/board.js', '/js/homography.js', '/js/render.js'].map((p) => import(p)));
      const marks = [{ x: 700, y: 150 }, { x: 960, y: 385 }, { x: 590, y: 590 }, { x: 330, y: 345 }];
      const toImage = solveHomography(CALIBRATION, marks);
      const flat = document.createElement('canvas');
      flat.width = flat.height = 800;
      drawBoard(flat);
      const scene = document.createElement('canvas');
      scene.width = 1280;
      scene.height = 720;
      const ctx = scene.getContext('2d');
      const darts = [];
      const source = flat.getContext('2d').getImageData(0, 0, 800, 800).data;
      const toBoard = solveHomography(marks, CALIBRATION);
      const still = ctx.createImageData(1280, 720);
      for (let y = 0; y < 720; y++) {
        for (let x = 0; x < 1280; x++) {
          const p = applyH(toBoard, { x, y });
          const u = Math.round(p.x * 2 + 400);
          const v = Math.round(p.y * 2 + 400);
          const i = (y * 1280 + x) * 4;
          const inside = u >= 0 && v >= 0 && u < 800 && v < 800;
          for (let c = 0; c < 3; c++) still.data[i + c] = inside ? source[(v * 800 + u) * 4 + c] : 90;
          still.data[i + 3] = 255;
        }
      }
      const paint = () => {
        ctx.putImageData(still, 0, 0);
        for (const d of darts) {
          const tip = applyH(toImage, d);
          ctx.save();
          ctx.translate(tip.x, tip.y);
          ctx.rotate(0.6);
          ctx.fillStyle = '#35c8ff';
          ctx.fillRect(0, -1.5, 35, 3);
          ctx.fillRect(35, -5, 40, 10);
          ctx.beginPath();
          ctx.moveTo(75, -2); ctx.lineTo(105, -18); ctx.lineTo(112, 0); ctx.lineTo(105, 18); ctx.lineTo(75, 2);
          ctx.fill();
          ctx.restore();
        }
      };
      paint();
      setInterval(paint, 50);
      window.sim = { marks, throwAt: (r, deg) => darts.push(polar(r, deg)), clear: () => { darts.length = 0; } };
      return scene.captureStream(20);
    };
  });

  await page.goto(`http://localhost:${port}/`);
  await page.getByLabel('Player 1 name').fill('Ann');
  await page.getByLabel('Player 2 name').fill('Ben');
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.getByRole('button', { name: 'Start camera' }).click();
  await page.waitForFunction(() => window.sim);
  for (const [x, y] of await page.evaluate(() => window.sim.marks.map((m) => [m.x / 1280, m.y / 720]))) {
    const box = await page.locator('#overlay').boundingBox();
    await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
  }
  await page.getByRole('button', { name: 'Start tracking' }).click();
  const status = (text) => page.waitForFunction((t) => document.querySelector('#status').textContent.includes(t), text, { timeout: 8000 });
  await status('Throw when ready');

  for (const [r, deg, label] of [[103, 0, 'T20'], [135, 108, 'S10'], [166, 216, 'D7']]) {
    await page.evaluate(([a, b]) => window.sim.throwAt(a, b), [r, deg]);
    await status(label);
  }
  assert.match(await page.locator('#scores').innerText(), /417/);
  await page.screenshot({ path: process.env.SHOT || '/dev/null', type: 'png', fullPage: true });
  // Correct the second dart with the keypad: tap it, DOUBLE, 10.
  await page.getByRole('button', { name: 'Correct dart 2: S10' }).click();
  await page.getByRole('button', { name: 'Double' }).click();
  await page.locator('#keypad').getByRole('button', { name: 'D10', exact: true }).click();
  assert.match(await page.locator('#scores').innerText(), /407/);
  await page.evaluate(() => window.sim.clear());
  await status('Board clear');
  await page.waitForFunction(() => document.querySelector('.card.active .name')?.textContent === 'Ben');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Stats' }).click();
  assert.match(await page.locator('#table').innerText(), /Ann/);
  assert.deepEqual(errors, []);
  console.log('e2e passed');
} catch (e) {
  console.log('status:', await browser.contexts()[0]?.pages()[0]?.locator('#status').innerText());
  console.log('scores:', await browser.contexts()[0]?.pages()[0]?.locator('#scores').innerText());
  throw e;
} finally {
  await browser.close();
  server.kill();
}
