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
  const url = base + '?seed=21&manual=1&q=high&fakeads=1';
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.goto(url);
  await page.waitForFunction(() => !!window.__wb);
  const shot = (n) => page.screenshot({ path: join(outDir, `${tag}-${n}.png`) });
  const prof = () => page.evaluate(() => ({ ...window.__wb.game.profile }));
  await page.evaluate(() => window.__wb.advance(3));
  await page.waitForTimeout(300);
  await shot('menu');

  // Schools: Bronze player sees locked schools.
  await page.click('.menu-row .menu-sub:nth-child(1)');
  await page.waitForTimeout(300);
  const lockedSchools = await page.$$eval('.schools .school-card.locked', (x) => x.length);
  assert(lockedSchools === 3, `${tag}: 3 schools locked at Bronze`);
  await shot('schools');
  await page.click('.schools .btn-close');

  // Wardrobe: grant essence, buy Ember Lord.
  await page.evaluate(() => {
    window.__wb.game.profile.essence = 500;
  });
  await page.click('.menu-row .menu-sub:nth-child(2)');
  await page.waitForTimeout(300);
  const imgs = await page.$$eval('.wardrobe .skin-img', (x) => x.filter((i) => i.src.startsWith('data:image/png') && i.naturalWidth > 0).length);
  assert(imgs === 6, `${tag}: wardrobe shows 6 rendered portraits`);
  await page.click('.wardrobe .skin-card:nth-child(2) .btn-buy');
  let p = await prof();
  assert(p.skin === 'ember' && p.essence === 350, `${tag}: bought & equipped Ember Lord (essence ${p.essence})`);
  await page.waitForTimeout(250);
  await shot('wardrobe');
  await page.click('.wardrobe .btn-close');

  // Settings: change volume + quality, persisted.
  await page.click('.gear');
  await page.waitForTimeout(250);
  await page.click('.settings .seg-btn:nth-child(3)');
  await page.$eval('.settings input[type=range]', (i) => {
    i.value = '25';
    i.dispatchEvent(new Event('input'));
  });
  await shot('settings');
  const set = await page.evaluate(() => ({ ...window.__wb.game.settings, q: window.__wb.game.view.renderer.quality }));
  // ?q= in the URL pins the renderer tier, so only the stored setting is checked here.
  assert(set.quality === 'medium' && set.music === 0.25, `${tag}: settings saved (quality ${set.quality}, music ${set.music})`);
  await page.click('.settings .btn-close');

  // Rewarded ad → relic.
  await page.click('.relic-btn');
  await page.waitForSelector('.relics:not(.hidden)', { timeout: 5000 });
  await page.waitForTimeout(300);
  await shot('relics');
  await page.click('.relics .relic-card:first-child');
  p = await prof();
  assert(!!p.pendingRelic, `${tag}: relic claimed (${p.pendingRelic})`);
  await page.waitForTimeout(250);
  await shot('menu-relic');
  const st = () => page.evaluate(() => ({ state: window.__wb.game.state, round: window.__wb.game.match?.round, gold: window.__wb.game.match?.roster[0].gold, loadout: window.__wb.game.match?.roster[0].loadout }));

  await page.click('.menu-play');
  assert((await st()).state === 'round', `${tag}: PLAY starts round 1`);
  // Regression: a focused (hidden) PLAY button must not be re-triggered by Enter later.
  assert(await page.evaluate(() => !document.activeElement || document.activeElement === document.body), `${tag}: no UI button keeps focus during play`);
  assert((await prof()).pendingRelic === null, `${tag}: relic consumed by the match`);
  await page.evaluate(() => window.__wb.advance(4));
  const au = await page.evaluate(() => ({ state: window.__wb.audio.state, played: window.__wb.audio.played }));
  assert(au.state === 'running' && au.played > 3, `${tag}: audio running after gesture (${au.played} sfx played)`);
  const coach = await page.$eval('.coach', (e) => !e.classList.contains('hidden') && e.textContent);
  assert(!!coach && coach.includes('move'), `${tag}: first-match coach shows "${coach && coach.slice(0, 20)}…"`);
  // Walk a bit so the move tip completes and the fireball tip follows.
  // Walk toward the island centre (never into the lava) so the move tip completes.
  const dir = await page.evaluate(() => {
    const me = window.__wb.game.world.warlocks[0];
    return Math.abs(me.pos.x) > Math.abs(me.pos.y) ? (me.pos.x > 0 ? 'KeyA' : 'KeyD') : me.pos.y > 0 ? 'KeyW' : 'KeyS';
  });
  await page.keyboard.down(dir);
  await page.evaluate(() => window.__wb.advance(1.6));
  await page.keyboard.up(dir);
  await page.evaluate(() => window.__wb.advance(0.3));
  const coach2 = await page.$eval('.coach', (e) => e.textContent);
  assert(coach2.includes('Fireball'), `${tag}: coach advances to the fireball tip ("${coach2.slice(0, 30)}")`);
  await page.waitForTimeout(400);
  await shot('coach');
  await page.evaluate(() => window.__wb.advance(4));
  await shot('round1');
  await page.evaluate(() => window.__wb.skip());
  let s = await st();
  assert(s.state === 'shop' && s.round === 1, `${tag}: round 1 scored → shop (gold ${s.gold})`);
  await page.waitForTimeout(350);
  await shot('shop');
  assert(!!(await page.$('.shop .shop-tip')), `${tag}: first shop shows a tip`);
  // Buy through the real UI buttons: first enabled UNLOCK, then first enabled upgrade.
  const before = (await st()).loadout.length;
  const unlocked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.shop .btn-buy.unlock')].find((x) => !x.disabled);
    if (!b) return false;
    b.click();
    return true;
  });
  const s2 = await st();
  assert(unlocked && s2.loadout.length === before + 1, `${tag}: unlock via UI → ${s2.loadout.join(',')}`);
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
  const want = (await st()).loadout.length;
  assert(slots === want, `${tag}: HUD shows ${slots}/${want} spell slots`);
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
      if (r === 2 || r === 4) {
        const ad = await page.$('.fake-ad');
        assert(!!ad, `${tag}: midgame ad plays after round ${r}`);
        assert(await page.evaluate(() => window.__wb.audio.muted), `${tag}: audio muted during ad`);
        await page.waitForTimeout(1500);
      }
      await page.waitForSelector('.shop:not(.hidden)', { timeout: 5000 });
      if (r === 2) assert(!(await page.evaluate(() => window.__wb.audio.muted)), `${tag}: audio unmuted after ad`);
      await page.keyboard.press('Enter');
    }
  }
  assert(s.state === 'results', `${tag}: after 5 rounds → results`);
  await page.waitForTimeout(400);
  await shot('results');
  const rewards = await page.$$eval('.results .reward', (x) => x.length);
  assert(rewards >= 2, `${tag}: results show trophies + essence`);
  p = await prof();
  assert(p.matches === 1, `${tag}: profile counts the match (trophies ${p.trophies}, essence ${p.essence})`);
  assert(p.tutorialDone === true, `${tag}: tutorial marked done after the first match`);
  await page.click('.results .btn-primary');
  s = await st();
  assert(s.state === 'round' && s.round === 0, `${tag}: PLAY AGAIN starts a fresh match`);
  await page.evaluate(() => window.__wb.advance(4));
  assert(await page.$eval('.coach', (e) => e.classList.contains('hidden')), `${tag}: no coach on the second match`);
  // Persistence across reload.
  await page.goto(url);
  await page.waitForFunction(() => !!window.__wb);
  p = await prof();
  assert(p.matches === 1 && p.skin === 'ember', `${tag}: profile persists across reload`);
  await page.close();
}

await run(1280, 720, 'hd');
await run(800, 450, 'small');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'flow OK, no console errors');
await browser.close();
process.exit(errors.length ? 1 : 0);
