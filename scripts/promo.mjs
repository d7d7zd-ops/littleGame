// Store art candidates: renders a slow-mo highlight moment from an all-bot brawl at several
// aspect ratios, with and without the title logo. Usage: node scripts/promo.mjs [outDir] [baseUrl]
// Needs `vite preview` running. Output is for the CrazyGames developer portal, not shipped.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2] ?? 'promo';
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

const SIZES = [
  { name: 'landscape-1920x1080', w: 1920, h: 1080, zoom: 0.78 },
  { name: 'portrait-800x1200', w: 800, h: 1200, zoom: 0.62 },
  { name: 'square-800x800', w: 800, h: 800, zoom: 0.7 },
];
const LOGO = `
  <div id="promo-logo" style="position:fixed;left:0;right:0;top:6%;display:flex;flex-direction:column;align-items:center;
    font-family:'Trebuchet MS',system-ui,sans-serif;font-weight:900;line-height:.9;pointer-events:none;z-index:99">
    <span style="font-size:calc(min(9vw,11vh));letter-spacing:.12em;color:#fff4e0;text-shadow:0 0 30px #ff6a00,0 .06em 0 #5a1800,0 .14em .3em #000">WARLOCK</span>
    <span style="font-size:calc(min(12vw,15vh));letter-spacing:.14em;color:#ffd36a;text-shadow:0 0 36px #ff4a00,0 .06em 0 #6a1a00,0 .14em .3em #000">BRAWL</span>
  </div>`;

for (const seed of [3, 8]) {
  for (const s of SIZES) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h } });
    await page.route(/crazygames/, (r) => r.abort());
    await page.goto(`${base}?bots=1&manual=1&hud=0&q=high&seed=${seed}`);
    await page.waitForFunction(() => !!window.__wb);
    const ok = await page.evaluate((zoom) => {
      const g = window.__wb.game;
      g.view.showLabels = false;
      for (let i = 0; i < 1800; i++) {
        g.frame(1 / 30, false);
        if (g.inSlowmo) {
          for (let k = 0; k < 10; k++) g.frame(1 / 30, false);
          g.view.rig.zoom = zoom;
          for (let k = 0; k < 4; k++) g.frame(1 / 30, false);
          g.frame(1 / 30, true);
          return true;
        }
      }
      return false;
    }, s.zoom);
    if (!ok) {
      console.log('no highlight for seed', seed);
      await page.close();
      continue;
    }
    // Hide the in-game highlight banner and letterbox for clean art.
    await page.addStyleTag({ content: '.hud-highlight{display:none!important}' });
    await page.evaluate(() => {
      const g = window.__wb.game;
      // Fade the cinematic grade out quickly while the sim is nearly frozen.
      g.view.setHighlight(false);
      g.timeScale = 0.02;
      for (let k = 0; k < 40; k++) g.frame(1 / 30, false);
      g.frame(1 / 30, true);
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, `${s.name}-seed${seed}-clean.png`) });
    await page.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), LOGO);
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, `${s.name}-seed${seed}-logo.png`) });
    console.log('saved', s.name, seed);
    await page.close();
  }
}
await browser.close();
