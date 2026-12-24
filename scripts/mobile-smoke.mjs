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
    const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 650 } });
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

      await page.getByRole('button', { name: 'Open sections' }).click();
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
      // These are available directly in Filters, even when report-context details are closed.
      const accounting = panel.locator('[data-accounting-options]');
      const labels = ['Display Period 013 Impact in Period 012 & Calculations', 'Only Show Closed Periods in Actuals', 'Eliminate intercompany'];
      for (const label of labels) {
        const toggle = accounting.getByRole('checkbox', { name: label, exact: true });
        await toggle.waitFor();
        const before = await toggle.isChecked();
        if (label === 'Eliminate intercompany') assert.equal(before, true, 'Elimination is enabled by default');
        await toggle.setChecked(!before);
        assert.equal(await toggle.isChecked(), !before, label + ' can be changed in Filters');
        const shortcut = page.locator('[data-statement-context]').getByRole('checkbox', { name: label, exact: true, includeHidden: true });
        assert.equal(await shortcut.isChecked(), !before, label + ' uses shared report filter state');
        await toggle.setChecked(before);
        assert.equal(await shortcut.isChecked(), before, label + ' restored');
      }
      await noPageOverflow(page);
      await page.screenshot({ path: `${out}/${name}-filters.png` });
      await page.getByRole('button', { name: 'Collapse filters' }).click();
      await expand.waitFor();
      await inViewport(page.locator('.report-body > main'), page, 'Report content');
      const statement = page.locator('table[data-financial-matrix]');
      await statement.waitFor({ timeout: 120000 });
      await page.waitForFunction(() => [...document.querySelectorAll('table[data-financial-matrix] tbody td')].some(td => /\d/.test(td.textContent || '')), undefined, { timeout: 120000 });
      // Wait for the default matrix to be fully populated, not merely for the report shell.
      const geometry = await statement.evaluate(table => {
        const row = [...table.tBodies[0].rows].find(r => r.cells.length > 1 && /\d/.test(r.cells[1].textContent || ''));
        if (!row) return null;
        const account = row.cells[0].getBoundingClientRect();
        const firstAmount = row.cells[1].getBoundingClientRect();
        const scroller = table.closest('.overflow-x-auto, .overflow-auto');
        return { account: account.width, accountRight: account.right, amountLeft: firstAmount.left, amountRight: firstAmount.right, firstRowY: firstAmount.top, reportRight: scroller.getBoundingClientRect().right, screenWidth: innerWidth, viewportHeight: innerHeight, sample: row.cells[1].textContent };
      });
      assert.ok(geometry, 'Matrix has an actual number in the first amount column');
      assert.ok(geometry.account < geometry.screenWidth * .45, 'Frozen account column uses less than 45% of the viewport: ' + JSON.stringify(geometry));
      assert.ok(geometry.amountLeft >= geometry.accountRight - 2 && geometry.amountRight <= geometry.reportRight + 2, 'First amount column is fully visible alongside account names: ' + JSON.stringify(geometry));
      assert.ok(geometry.firstRowY < geometry.viewportHeight * .52, 'Actual rows start in the upper half of the phone screen: ' + JSON.stringify(geometry));
      await noPageOverflow(page);
      await page.screenshot({ path: `${out}/${name}-income.png` });
      await page.getByText('Scope & report options', { exact: true }).click();
      assert.ok(await page.getByLabel('Only Show Closed Periods in Actuals').isVisible());
      await page.getByText('Scope & report options', { exact: true }).click();
      await page.getByLabel('Number basis', { exact: true }).selectOption('m');
      await statement.getByText('$ millions', { exact: false }).first().waitFor();
      const moved = await statement.evaluate(table => {
        const scroller = table.closest('.overflow-x-auto, .overflow-auto');
        const account = table.querySelector('tbody th[scope="row"]');
        const x0 = account.getBoundingClientRect().left;
        scroller.scrollLeft = 250;
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve({ scroll: scroller.scrollLeft, x0, x1: account.getBoundingClientRect().left }))));
      });
      assert.ok(moved.scroll > 80 && Math.abs(moved.x1 - moved.x0) <= 2, 'Horizontal scrolling leaves account names frozen: ' + JSON.stringify(moved));
      await page.screenshot({ path: `${out}/${name}-income-scrolled.png` });
      // Focus mode uses the entire remaining screen without losing report selection.
      await page.getByRole('button', { name: 'Focus mode', exact: true }).first().click();
      await page.locator('.visual-focused').waitFor();
      await page.getByRole('button', { name: 'Close focus mode', exact: true }).click();
      console.log(name + ': populated matrix geometry ' + JSON.stringify(geometry));
      // Watch the whole startup, not just the final screen, for any flash of the old filter-selection tutorial.
      await page.addInitScript(() => {
        window.selectionPromptSeen = false;
        const check = () => { if (document.body?.textContent?.includes('Select what to report on')) window.selectionPromptSeen = true; };
        new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true });
      });
      const populatedKpis = async (selector, count) => page.waitForFunction(({selector, count}) => {
        const values = [...document.querySelectorAll(selector)];
        return values.length >= count && values.slice(0, count).every(v => /\d/.test(v.textContent || ''));
      }, {selector,count}, { timeout: 120000 });
      await page.goto(base + '/scorecard');
      await populatedKpis('[data-modern-kpi] [data-modern-value]', 4);
      assert.equal(await page.evaluate(() => window.selectionPromptSeen), false, 'No misleading filter-selection tutorial on startup');
      await page.getByRole('button', { name: 'Expand filters', exact: true }).click();
      const elimination = page.locator('[data-accounting-options]').getByRole('checkbox',{name:'Eliminate intercompany',exact:true});
      assert.ok(await elimination.isChecked(), 'Elimination is enabled on direct Scorecard load');
      await elimination.uncheck();
      assert.equal(await elimination.isChecked(), false);
      await page.getByRole('button',{name:'Reset',exact:true}).click();
      await elimination.waitFor();
      assert.ok(await elimination.isChecked(), 'Reset restores the default elimination setting');
      await page.getByRole('button',{name:'Collapse filters',exact:true}).click();
      await populatedKpis('[data-modern-kpi] [data-modern-value]', 4);
      assert.equal(await page.evaluate(() => window.selectionPromptSeen), false, 'No misleading filter-selection tutorial after Reset');
      await page.screenshot({ path: `${out}/${name}-scorecard.png` });

      await page.goto(base + '/cfo/balance-sheet/roe');
      await populatedKpis('[data-roe-grid] [data-modern-value]', 4);
      const checkRoe = async () => {
        const geometry = await page.locator('[data-roe-grid]').evaluate(grid => [...grid.querySelectorAll('[data-modern-kpi]')].map(card => {
          const r = card.getBoundingClientRect();
          const v = card.querySelector('[data-modern-value]');
          return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, value:v.textContent, fits:v.scrollWidth <= v.clientWidth + 1, cardFits:card.scrollWidth <= card.clientWidth + 1 };
        }));
        assert.equal(geometry.length, 4);
        assert.equal(Math.round(geometry[0].top), Math.round(geometry[1].top), 'First two tiles form one row');
        assert.ok(geometry[2].top >= geometry[0].bottom - 1 && Math.round(geometry[2].top) === Math.round(geometry[3].top), 'Remaining tiles form a second row');
        assert.ok(geometry.every(g => g.fits && g.cardFits && g.left >= 0 && g.right <= page.viewportSize().width+1), 'All values and card content fit: '+JSON.stringify(geometry));
        assert.ok(await page.locator('[data-roe-formula]').isVisible(), 'ROE formula remains visible on mobile');
        await noPageOverflow(page);
        return geometry;
      };
      const roeGeometry = await checkRoe();
      await page.screenshot({ path: `${out}/${name}-roe.png` });
      await page.setViewportSize({width:320,height:650});
      await checkRoe();
      await page.screenshot({ path: `${out}/${name}-roe-narrow.png` });
      console.log(name + ': ROE mobile geometry ' + JSON.stringify(roeGeometry));
      assert.equal(await page.evaluate(() => window.selectionPromptSeen), false);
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
    const options = panel.locator('[data-accounting-options]');
    for (const label of ['Display Period 013 Impact in Period 012 & Calculations', 'Only Show Closed Periods in Actuals', 'Eliminate intercompany']) {
      assert.ok(await options.getByRole('checkbox', { name: label, exact: true }).isVisible(), label + ' available in desktop Filters');
    }
    await inViewport(page.locator('.report-body > main'), page, 'Desktop report content');
    await page.locator('table[data-financial-matrix] tbody td').first().waitFor({ timeout: 120000 });
    await page.screenshot({ path: `${out}/desktop-income.png` });
    console.log('Desktop filter layout preserved');
  } finally { await browser.close(); }
} finally { server.kill(); }
