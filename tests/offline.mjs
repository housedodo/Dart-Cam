// Visit once, switch the server off, and check the app still starts and scores.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const port = 8140;
const server = spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env, PORT: port } });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => document.querySelector('#offline').textContent.includes('✓'));
  server.kill();
  await new Promise((r) => server.once('exit', r));

  await page.reload();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.locator('#keypad').getByRole('button', { name: '20', exact: true }).click();
  assert.match(await page.locator('#scores').innerText(), /481/);
  assert.ok(await page.evaluate(() => document.fonts.check('700 16px "Barlow Condensed"')));
  // Files not needed yet during the first visit must be saved as well.
  for (const file of ['vendor/qrcode.js', 'js/watch.js', 'watch.html']) {
    assert.ok(await page.evaluate((f) => fetch(f).then((r) => r.ok), file), file);
  }
  assert.deepEqual(errors, []);
  console.log('offline test passed');
} finally {
  await browser.close();
  server.kill();
}
