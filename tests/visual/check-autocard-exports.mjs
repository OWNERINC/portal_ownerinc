// Loopback visual fixture only. No application credentials, DB or live API.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';

const { chromium } = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH)).href);
const output = resolve(process.env.VISUAL_OUTPUT || 'output/playwright/autocard');
await mkdir(output, { recursive: true });
const server = spawn(process.execPath, ['tests/visual/serve-conecta.mjs'], { env: { ...process.env, PORT: '0' } });
let browser;
try {
  const [line] = await once(server.stdout, 'data');
  const origin = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(10000);
  const legacy = { id: 'fixture-square', template: 'comunicado', name: 'Fixture histórica',
    updatedAt: '2026-01-01', values: { titulo: 'Histórico' } };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (url.pathname.startsWith('/api/autocard/cards')) {
        return route.fulfill({ json: url.pathname.endsWith(legacy.id) ? legacy : [legacy], headers: { 'X-Total-Count': '1' } });
      }
      return route.continue();
    }
    if (['unpkg.com','cdnjs.cloudflare.com'].includes(url.hostname)) {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      return route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' },
        body: Buffer.from(await response.arrayBuffer()) });
    }
    return route.abort();
  });
  page.on('dialog', dialog => dialog.accept());
  await page.goto(`${origin}/autocard.html`);
  for (const [name,height] of [['novo',1350],['historico',1080]]) {
    if (name === 'novo') await page.locator('#templateGallery [data-template="comunicado"]').click();
    else {
      await page.locator('[data-tab="saved"]').click();
      await page.locator(`[data-edit="${legacy.id}"]`).click();
      await page.waitForFunction(() => document.querySelector('#field-titulo')?.value === 'Histórico');
    }
    const canvas = page.locator('#cardCanvas');
    const title = canvas.locator('h2');
    await page.locator('#field-titulo').fill(`Teste ${name}`);
    await page.locator('#field-corpo').fill('Conteúdo de demonstração.');
    const font = node => node.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const before = await font(title), bodySize = await font(canvas.locator('.body'));
    await page.locator('#font-titulo').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#font-value-titulo').textContent(), '105%');
    assert.ok(Math.abs(await font(title) - before * 1.05) < 0.02);
    assert.equal(await font(canvas.locator('.body')), bodySize);
    const { width:w, height:h } = await canvas.boundingBox();
    assert.ok(Math.abs(h - w * height / 1080) < 0.1);
    await canvas.screenshot({ path: resolve(output, `${name}-preview.png`) });
    for (const [ext,id] of [['png','exportButton'],['pdf','exportPdfButton']]) {
      const downloading = page.waitForEvent('download');
      await page.locator(`#${id}`).click();
      const download = await downloading;
      const target = resolve(output, `${name}.${ext}`);
      await download.saveAs(target);
      const bytes = await readFile(target);
      if (ext === 'png') assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)], [1080,height]);
      else {
        const pdf = bytes.toString('latin1');
        assert.match(pdf, /^%PDF/);
        assert.match(pdf, new RegExp(`/MediaBox\\s*\\[0\\s+0\\s+810\\.?0*\\s+${height * .75}(?:\\.0*)?\\]`));
        assert.match(pdf, new RegExp(`/Width 1080\\s+/Height ${height}`));
      }
      console.log(`${name}.${ext}: ${bytes.length} bytes, 1080 × ${height}`);
    }
    const logo = canvas.locator('.card-footer img');
    await logo.evaluate(el => { el.style.transform = 'translateX(60px)'; });
    await page.locator('#font-corpo').focus();
    await page.keyboard.press('ArrowRight');
    assert.match(await page.locator('#contentOverflow').textContent(), /gráfico cortado/);
    for (const id of ['exportButton','exportPdfButton']) assert.equal(await page.locator(`#${id}`).isDisabled(), true);
  }
  const targets = {
    comunicado: { titulo:'h2', subtitulo:'.sub', regraPrincipal:'.highlight', corpo:'.body' },
    aniversariante: { titulo:'h2', data:'.card-kicker span' },
    novo_funcionario: { titulo:'h2', subtitulo:'.sub', data:'.employee-start strong', corpo:'.body' },
    vaga: { titulo:'h2', subtitulo:'.sub', descricao:'.vacancy-description p',
      requisitos:'.vacancy-sections > div:first-child .requirements span',
      beneficios:'.vacancy-sections > div:last-child .requirements span',
      prazo:'.vacancy-apply span:first-of-type', contato:'.vacancy-apply span:last-of-type' },
  };
  await page.setViewportSize({width:390,height:844});
  for (const [template,fields] of Object.entries(targets)) {
    await page.goto(`${origin}/autocard.html`);
    await page.locator(`#templateGallery [data-template="${template}"]`).click();
    for (const [field,selector] of Object.entries(fields)) {
      const text = page.locator(`#cardCanvas ${selector}`).first();
      await text.waitFor({state:'attached'});
      const before = await text.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
      await page.locator(`#font-${field}`).focus();
      await page.keyboard.press('ArrowLeft');
      const after = await text.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
      assert.ok(Math.abs(after - before * .95) < .02, `${template}.${field}: ${before} → ${after}`);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    console.log(`${template}: ${Object.keys(fields).length} campos conferidos a 390 px`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.kill();
}
