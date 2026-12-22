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
const live = process.env.SCREENSHOT_BASE_URL?.replace(/\/$/, '');
const base = live || `http://localhost:${PORT}`;
const segment = process.env.SCREENSHOT_SEGMENT || 'Industrial Materials';
const out = 'docs/screenshots';

/** The pages of the trimmed app: LEAN_ROUTES in src/profile/variant.ts, plus the landing page. */
const block = readFileSync('src/profile/variant.ts', 'utf8').match(/const LEAN_ROUTES = new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? '';
const allRoutes = ['/', ...[...block.matchAll(/'([^']+)'/g)].map((m) => m[1])];
const routes = process.env.SCREENSHOT_ROUTES?.split(',') || allRoutes;
const fileOf = (route) => (route === '/' ? 'home' : route.slice(1).replace(/\//g, '-'));

const server = live ? null : spawn(`npx vite preview --port ${PORT} --strictPort`, { shell: true, stdio: 'ignore' });
// Until the preview server answers (up to a minute).
for (let i = 0; !live && i < 120; i++) {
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
    const expand = page.getByRole('button', { name: 'Expand filters', exact: true });
    if (await expand.isVisible()) await expand.click();
    const companies = page.getByRole('region', { name: 'Search companies' });
    if (await companies.count()) {
      const choice = companies.getByRole('checkbox', { name: segment, exact: true });
      await choice.waitFor({ state: 'visible', timeout: 30000 });
      const all = companies.getByRole('checkbox', { name: 'Select all', exact: true });
      if (await choice.getAttribute('aria-checked') !== 'true' || await all.getAttribute('aria-checked') === 'true') {
        await choice.click();
      }
      if (await choice.getAttribute('aria-checked') !== 'true' || await all.getAttribute('aria-checked') === 'true') {
        throw new Error(`Could not isolate ${segment} on ${route}`);
      }
      await settle();
    }
    if (route === '/cfo/balance-sheet') {
      const mtd = page.getByRole('button', { name: 'Current Month', exact: true });
      await mtd.waitFor({ state: 'visible', timeout: 30000 });
      await mtd.click();
      if (await mtd.getAttribute('aria-pressed') !== 'true') throw new Error('MTD selection did not apply');
      await settle();
    }
    // Report calculations run in-browser; fixture network idleness is not sufficient.
    // Pages can show several loaders at once: wait until none is left.
    await page.waitForFunction(() => !document.querySelector('main [role="status"][aria-label="Loading values"]') && !/(^|\n)Loading…(\n|$)/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 180000, polling: 500 }).catch(() => console.warn(`  ${route}: loaders still showing after 3 minutes`));
    if (companies && await companies.count()) {
      await page.waitForFunction(() => /\$\s*[\d,.]+|[\d,.]+\s*[KM]?\s*(gal|bbl|tons?)\b|\d+(\.\d+)?%/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 180000 }).catch(() => console.warn(`  ${route}: no figures found after 3 minutes`));
    }
    // These wide report layouts benefit from the extra space; scope remains visible above the visuals.
    if (['/cfo/balance-sheet', '/cfo/cash-flow', '/cfo/summary'].includes(route)) {
      const collapse = page.getByRole('button', { name: 'Collapse filters', exact: true });
      if (await collapse.isVisible()) await collapse.click();
      await page.getByRole('button', { name: 'Expand filters', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    }
    await page.mouse.move(0, 0);
    await page.waitForTimeout(1200); // charts animate in
    const file = `${fileOf(route)}.png`;
    const main = await page.locator('main').innerText().catch(() => '');
    console.log(`Preview ${route}: ${main.replace(/\s+/g, ' ').slice(0, 240)}`);
    if (await page.getByText(/Not in this demo's recorded data/).isVisible().catch(() => false)) {
      console.warn(`Unrecorded-data notice still visible on ${route}`);
    }
    await page.screenshot({ path: `${out}/${file}` });
    index.push({ route, file, title: await page.title() });
    console.log(`${route}${missing.get(route) ? `  (${missing.get(route)} unrecorded queries)` : ''}`);
  }
} finally {
  await browser.close();
  server?.kill();
  if (server && process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
}
if (!process.env.SCREENSHOT_ROUTES) writeFileSync(`${out}/index.json`, JSON.stringify(index, null, 2));
const total = [...missing.values()].reduce((a, b) => a + b, 0);
console.log(total ? `${total} unrecorded queries (pages show no data for those)` : 'every query was recorded');
