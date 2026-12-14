// Visual self-check: renders an all-bot match headlessly and captures key moments.
// Usage: node scripts/screenshot.mjs [outDir] [baseUrl] [query]
// Expects `vite preview` (default http://localhost:4173) or `vite` dev server running.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2] ?? 'shots';
const base = process.argv[3] ?? 'http://localhost:4173/';
const extra = process.argv[4] ?? '';
const scale = Number(process.env.SCALE ?? 1);
mkdirSync(outDir, { recursive: true });

// Resolve Playwright from the project or from the global install (preinstalled in CI images).
const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const { chromium } = pw;

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: scale });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
// The CrazyGames SDK is not reachable from CI; abort it quickly.
await page.route(/crazygames/, (r) => r.abort());

const shoot = async (name, url, steps) => {
  await page.goto(base + url, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__wb, null, { timeout: 30000 });
  for (const [t, label] of steps) {
    await page.evaluate((s) => window.__wb.advance(s), t);
    await page.waitForTimeout(50);
    const f = join(outDir, `${name}-${label}.png`);
    await page.screenshot({ path: f });
    console.log('saved', f);
  }
};

const q = `seed=${process.env.SEED ?? 3}&manual=1&q=${process.env.Q ?? 'high'}${extra}`;
await shoot('bots', `?bots=1&${q}`, [
  [0.5, '0-countdown'],
  [4.5, '1-fight'],
  [9, '2-warning'],
  [3.5, '3-collapse'],
  [8, '4-late'],
]);
await shoot('menu', `?${q}`, [[6, 'attract']]);

console.log(errors.length ? errors.join('\n') : 'no console errors');
await browser.close();
