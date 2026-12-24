/**
 * Real static build at phone viewport sizes: verify the launch notice regression, direct evidence navigation,
 * mobile filter disclosure and that the report shell fits the screen. Desktop filters remain expanded.
 * Run after a build with BASE_PATH=/finance-insights-reporting/.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium, webkit, devices } from 'playwright';

const port = 4173;
const basePath = process.env.BASE_PATH || '/';
const base = `http://127.0.0.2:${port}${basePath.replace(/\/$/, '')}`;
// A different loopback address reproduces the public-host path; the old greeting skipped only localhost/127.0.0.1.
const server = spawn('pnpm', ['exec', 'vite', 'preview', '--host', '0.0.0.0', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
const out = 'mobile-smoke-artifacts';
mkdirSync(out, { recursive: true });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const inViewport = async (locator, page, label) => {
  const b = await locator.boundingBox();
  assert.ok(b && b.width > 0 && b.x >= -1 && b.x + b.width <= page.viewportSize().width + 1, `${label} must fit screen: ${JSON.stringify(b)}`);
};
const noPageOverflow = async page => {
  const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
  assert.ok(size.scroll <= size.width + 1, `Page overflow: ${JSON.stringify(size)}`);
};

try {
  let started = false;
  for (let i = 0; i < 100; i++) {
    if (await fetch(base + '/').then(r => r.ok, () => false)) { started = true; break; }
    await pause(300);
  }
  assert.ok(started, 'Preview server started');
  for (const [name, engine] of [['webkit', webkit], ['chromium', chromium]]) {
    const browser = await engine.launch();
    const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
    const people = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/\/fixtures\/people\/|graph\.microsoft\.com|login\.microsoftonline\.com/.test(request.url())) people.push(request.url()); });
    try {
      await page.goto(base + '/');
      await page.getByRole('link', { name: 'Sensitivity analysis', exact: true }).waitFor({ timeout: 60000 });
      await page.waitForTimeout(1200);
      assert.deepEqual(people, [], 'Demo viewer must not request a live directory or people fixture');
      assert.equal(await page.getByText('Some results are unavailable for this selection.', { exact: true }).count(), 0);
      assert.equal(await page.getByText("Not in this demo's recorded data.", { exact: true }).count(), 0);
      await noPageOverflow(page);
      await page.screenshot({ path: `${out}/${name}-home.png` });

      await page.getByRole('link', { name: 'Sensitivity analysis', exact: true }).click();
      await page.getByRole('heading', { name: 'Analytical evidence & sensitivity', exact: true }).waitFor();
      assert.ok(await page.getByLabel('Documentation topic').isVisible());
      await inViewport(page.locator('input[type=range]').first(), page, 'Revenue control');
      const revenue = page.locator('input[type=range]').nth(0);
      const cost = page.locator('input[type=range]').nth(1);
      for (let i = 0; i < 5; i++) await revenue.press('ArrowRight');
      for (let i = 0; i < 2; i++) await cost.press('ArrowRight');
      await page.getByText('44.52%', { exact: true }).waitFor();
      await noPageOverflow(page);
      await page.screenshot({ path: `${out}/${name}-sensitivity.png` });
      const direct = await page.goto(base + '/docs/analytical-defensibility/');
      assert.equal(direct?.status(), 200, 'Shared sensitivity link loads successfully');
      await page.getByRole('heading', { name: 'Analytical evidence & sensitivity', exact: true }).waitFor();
      assert.equal(await page.getByText('Some results are unavailable for this selection.', { exact: true }).count(), 0);

      await page.getByRole('navigation', { name: 'Sections' }).locator('a[href$="/pnl"]').click();
      await page.getByRole('heading', { name: 'Income Statement', exact: true }).waitFor({ timeout: 60000 });
      const expand = page.getByRole('button', { name: 'Expand filters', exact: true });
      await expand.waitFor();
      await inViewport(expand, page, 'Collapsed filters');
      const tabs = page.locator('[data-page-tabs]');
      await inViewport(tabs, page, 'Navigation tabs');
      assert.ok(parseFloat(await tabs.evaluate(el => getComputedStyle(el).borderTopLeftRadius)) <= 8, 'Mobile navigation uses modest corners');
      await expand.click();
      const panel = page.locator('[data-slicer-panel="expanded"]');
      await panel.waitFor();
      await inViewport(panel, page, 'Expanded filters');
      const companies = page.getByRole('region', { name: 'Search companies' });
      const all = companies.getByRole('checkbox', { name: 'Select all', exact: true });
      await all.waitFor({ timeout: 90000 });
      await page.waitForFunction(() => [...document.querySelectorAll('[role="checkbox"]')].some(el => el.getAttribute('aria-checked') === 'true'), undefined, { timeout: 90000 });
      await noPageOverflow(page);
      await page.screenshot({ path: `${out}/${name}-filters.png` });
      await page.getByRole('button', { name: 'Collapse filters' }).click();
      await expand.waitFor();
      await inViewport(page.locator('.report-body > main'), page, 'Report content');
      await noPageOverflow(page);
      await page.screenshot({ path: `${out}/${name}-income.png` });
      assert.deepEqual(errors, [], 'No uncaught browser errors');
      console.log(`${name}: phone navigation, filters and sensitivity passed`);
    } finally {
      await page.screenshot({ path: `${out}/${name}-last.png` }).catch(() => {});
      await browser.close();
    }
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(base + '/pnl');
    const panel = page.locator('[data-slicer-panel="expanded"]');
    await panel.waitFor({ timeout: 60000 });
    await inViewport(panel, page, 'Desktop filters');
    await inViewport(page.locator('.report-body > main'), page, 'Desktop report content');
    await page.screenshot({ path: `${out}/desktop-income.png` });
    console.log('Desktop filter layout preserved');
  } finally { await browser.close(); }
} finally { server.kill(); }
