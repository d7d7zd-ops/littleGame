// End-to-end match flow check: menu → rounds → shop purchases → results → play again → pause.
// Usage: node scripts/flow.mjs [outDir] [baseUrl]   (needs `vite preview` running)
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2] ?? 'shots';
const base = process.argv[3] ?? 'http://localhost:4173/';
mkdirSync(outDir, { recursive: true });
const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const assert = (c, msg) => {
  if (!c) {
    errors.push('ASSERT: ' + msg);
    console.log('FAIL', msg);
  } else console.log('ok  ', msg);
};

async function run(width, height, tag) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text());
  });
  await page.route(/crazygames/, (r) => r.abort());
  await page.goto(base + '?seed=21&manual=1&q=high');
  await page.waitForFunction(() => !!window.__wb);
  const st = () => page.evaluate(() => ({ state: window.__wb.game.state, round: window.__wb.game.match?.round, gold: window.__wb.game.match?.roster[0].gold, loadout: window.__wb.game.match?.roster[0].loadout }));
  const shot = (n) => page.screenshot({ path: join(outDir, `${tag}-${n}.png`) });

  await page.click('.menu-play');
  assert((await st()).state === 'round', `${tag}: PLAY starts round 1`);
  await page.evaluate(() => window.__wb.advance(4));
  await shot('round1');
  await page.evaluate(() => window.__wb.skip());
  let s = await st();
  assert(s.state === 'shop' && s.round === 1, `${tag}: round 1 scored → shop (gold ${s.gold})`);
  await page.waitForTimeout(350);
  await shot('shop');
  // Buy through the real UI buttons: first enabled UNLOCK, then first enabled upgrade.
  const unlocked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.shop .btn-buy.unlock')].find((x) => !x.disabled);
    if (!b) return false;
    b.click();
    return true;
  });
  const s2 = await st();
  assert(unlocked && s2.loadout.length === 3, `${tag}: unlock via UI → ${s2.loadout.join(',')}`);
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.shop .up-row .btn-buy')].find((x) => !x.disabled);
    b?.click();
  });
  await page.waitForTimeout(200);
  await shot('shop-bought');
  await page.click('.shop .btn-primary');
  s = await st();
  assert(s.state === 'round' && s.round === 1, `${tag}: NEXT ROUND starts round 2`);
  await page.evaluate(() => window.__wb.advance(3));
  const slots = await page.$$eval('.hud-spells .spell', (x) => x.length);
  assert(slots === 3, `${tag}: HUD shows ${slots} spell slots`);
  await shot('round2-hud');
  // Pause.
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__wb.game.frame(1 / 30, true));
  await page.waitForTimeout(350);
  const paused = await page.$eval('.pause', (e) => !e.classList.contains('hidden'));
  assert(paused, `${tag}: Esc opens pause`);
  await shot('pause');
  await page.click('.pause .btn-primary');
  // Rounds 2..5.
  for (let r = 2; r <= 5; r++) {
    await page.evaluate(() => window.__wb.skip());
    s = await st();
    if (r < 5) {
      assert(s.state === 'shop' && s.round === r, `${tag}: round ${r} → shop`);
      await page.keyboard.press('Enter');
    }
  }
  assert(s.state === 'results', `${tag}: after 5 rounds → results`);
  await page.waitForTimeout(400);
  await shot('results');
  await page.click('.results .btn-primary');
  s = await st();
  assert(s.state === 'round' && s.round === 0, `${tag}: PLAY AGAIN starts a fresh match`);
  await page.close();
}

await run(1280, 720, 'hd');
await run(800, 450, 'small');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'flow OK, no console errors');
await browser.close();
process.exit(errors.length ? 1 : 0);
