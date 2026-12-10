// Run from the repository root. Uses only the existing read-only loopback
// preview and the browser supplied via PLAYWRIGHT_MODULE_PATH / CHROME_PATH.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const { chromium } = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH)).href);
const server = spawn(process.execPath, ['tests/visual/serve-conecta.mjs'], {
  env: { ...process.env, PORT: '0', VISUAL_PUBLIC_ROOT: resolve('public') }, stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  const [output] = await once(server.stdout, 'data');
  const origin = String(output).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(origin, 'loopback fixture must be ready');
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(`${origin}/reminders.html`);
  const list = page.locator('#reminders-table-wrapper');
  await list.getByRole('button', { name: /Editar/ }).first().waitFor();
  for (const width of [320, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.allSettled(document.querySelector('.main-content').getAnimations().map(a => a.finished));
    });
    const results = await list.evaluate(node => {
      const row = node.querySelector('tbody tr');
      const cell = row.querySelector('.col-actions');
      const rect = node.getBoundingClientRect();
      return {
        listFits: node.scrollWidth === node.clientWidth,
        totalIds: [...document.querySelectorAll('[id]')].map(n => n.id),
        actionFits: [...node.querySelectorAll('button')].every(n => {
          const b = n.getBoundingClientRect();
          return b.left >= rect.left && b.right <= rect.right && b.height >= 44;
        }),
        display: getComputedStyle(cell).display,
        compact: rect.width <= 58 * parseFloat(getComputedStyle(document.documentElement).fontSize),
        verticalGap: Math.abs(cell.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom),
      };
    });
    assert.ok(results.listFits && results.actionFits, `geometry at ${width}`);
    assert.equal(new Set(results.totalIds).size, results.totalIds.length);
    const table = list.getByRole('table');
    assert.equal(await table.getByRole('columnheader').count(), 6);
    assert.equal(await table.getByRole('row').nth(1).getByRole('cell').count(), 6);
    if (width <= 390) assert.ok(results.compact);
    if (width === 1366) assert.ok(!results.compact);
    if (!results.compact) {
      assert.equal(results.display, 'table-cell');
      assert.ok(results.verticalGap <= 1);
    } else assert.equal(results.display, 'block');
    console.log(`PASS: ${width}px, row controls, semantics and geometry`);
  }
} finally {
  try { await browser?.close(); } finally { server.kill(); }
}
