// Two real browser pages: one scores, the other shows the scoreboard.
// Needs a local PeerJS server: PEER_MODULE=/path/to/node_modules/peer
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { PeerServer } = require(process.env.PEER_MODULE || 'peer');

const port = 8130;
const server = spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env, PORT: port } });
await new Promise((r) => server.stdout.once('data', r));
const broker = PeerServer({ port: 9130, path: '/', host: '0.0.0.0' });
await new Promise((r) => setTimeout(r, 500));
const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
const errors = [];
const open = async (viewport) => {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await context.addInitScript(() => { window.DARTCAM_PEER = { host: 'localhost', port: 9130, path: '/', secure: false, config: { iceServers: [] } }; });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
};

try {
  const phone = await open({ width: 390, height: 700 });
  await phone.goto(`http://localhost:${port}/`);
  await phone.getByLabel('Player 1 name').fill('Ann');
  await phone.getByLabel('Player 2 name').fill('Ben');
  await phone.getByRole('button', { name: 'Start game' }).click();
  await phone.getByRole('button', { name: 'Menu' }).click();
  await phone.getByRole('button', { name: 'Second screen' }).click();
  await phone.waitForSelector('#qr svg');
  const url = await phone.locator('#shareLink').getAttribute('href');
  await phone.waitForFunction(() => document.querySelector('#shareStatus').textContent.includes('Waiting'));
  if (process.env.SHOTS) await phone.screenshot({ path: `${process.env.SHOTS}/share.png` });

  const tv = await open({ width: 844, height: 390 });
  await tv.goto(url);
  const shows = (text) => tv.waitForFunction((t) => document.querySelector('#scores').textContent.includes(t), text, { timeout: 15000 });
  await shows('501');
  await phone.getByRole('button', { name: 'Done' }).click();
  await phone.getByRole('button', { name: 'Triple' }).click();
  await phone.locator('#keypad').getByRole('button', { name: 'T20', exact: true }).click();
  await shows('441');
  if (process.env.SHOTS) {
    await tv.screenshot({ path: `${process.env.SHOTS}/tv.png` });
    await tv.setViewportSize({ width: 390, height: 700 });
    await tv.screenshot({ path: `${process.env.SHOTS}/tv-portrait.png` });
  }

  // The scoring phone reloads: sharing resumes and the viewer finds it again.
  await phone.reload();
  await phone.locator('#keypad').getByRole('button', { name: '20', exact: true }).click();
  await tv.waitForFunction(() => document.querySelector('#scores').textContent.includes('421'), null, { timeout: 40000 });
  assert.deepEqual(errors, []);
  console.log('share test passed');
} finally {
  await browser.close();
  server.kill();
  process.exit(process.exitCode || 0);
}
