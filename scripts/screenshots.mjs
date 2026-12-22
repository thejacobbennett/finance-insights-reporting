/**
 * Screenshots every page of the static build into docs/screenshots/, and reports any query the recording didn't
 * cover (a fixture the page asked for that isn't in public/fixtures).
 *
 *   pnpm build && pnpm screenshots
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

const PORT = 4173;
const base = `http://localhost:${PORT}`;
const out = 'docs/screenshots';

/** The pages of the trimmed app: LEAN_ROUTES in src/profile/variant.ts, plus the landing page. */
const block = readFileSync('src/profile/variant.ts', 'utf8').match(/const LEAN_ROUTES = new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? '';
const routes = ['/', ...[...block.matchAll(/'([^']+)'/g)].map((m) => m[1])];
const fileOf = (route) => (route === '/' ? 'home' : route.slice(1).replace(/\//g, '-'));

const server = spawn(`npx vite preview --port ${PORT} --strictPort`, { shell: true, stdio: 'ignore' });
// Until the preview server answers (up to a minute).
for (let i = 0; i < 120; i++) {
  if (await fetch(base).then((r) => r.ok, () => false)) break;
  await new Promise((ok) => setTimeout(ok, 500));
}

// PW_CHANNEL=msedge (or chrome) uses an installed browser instead of Playwright's download.
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
// 80% zoom on a 1440×900 screen at 2× (same 2880×1800 image, more of the page in it).
const ZOOM = 0.8;
const page = await browser.newPage({ viewport: { width: Math.round(1440 / ZOOM), height: Math.round(900 / ZOOM) }, deviceScaleFactor: 2 * ZOOM });
let pending = 0;
let last = Date.now();
const missing = new Map();
let current = '/';
const isFixture = (u) => u.includes('/fixtures/');
page.on('request', (r) => isFixture(r.url()) && (pending++, (last = Date.now())));
page.on('requestfinished', async (r) => {
  if (!isFixture(r.url())) return;
  pending--;
  last = Date.now();
  if ((await r.response())?.status() === 404) missing.set(current, (missing.get(current) ?? 0) + 1);
});
page.on('requestfailed', (r) => isFixture(r.url()) && (pending--, (last = Date.now())));

async function settle() {
  const start = Date.now();
  while (Date.now() - start < 60_000) {
    await page.waitForTimeout(400);
    if (pending <= 0 && Date.now() - last > 1500) return;
  }
}

mkdirSync(out, { recursive: true });
const index = [];
try {
  for (const route of routes) {
    current = route;
    await page.goto(base + route);
    await settle();
    await page.waitForTimeout(800); // charts animate in
    const file = `${fileOf(route)}.png`;
    await page.screenshot({ path: `${out}/${file}` });
    index.push({ route, file, title: await page.title() });
    console.log(`${route}${missing.get(route) ? `  (${missing.get(route)} unrecorded queries)` : ''}`);
  }
} finally {
  await browser.close();
  server.kill();
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
}
writeFileSync(`${out}/index.json`, JSON.stringify(index, null, 2));
const total = [...missing.values()].reduce((a, b) => a + b, 0);
console.log(total ? `${total} unrecorded queries (pages show no data for those)` : 'every query was recorded');
