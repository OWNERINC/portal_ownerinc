import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { apiRequire, createDependencyHarness } from '../helpers/api-dependency-harness.mjs';

const { PLAYWRIGHT_MODULE_PATH, LEADERSHIP_REFERENCE_DIR, LEADERSHIP_VISUAL_OUTPUT } = process.env;
assert.ok(PLAYWRIGHT_MODULE_PATH && LEADERSHIP_REFERENCE_DIR && LEADERSHIP_VISUAL_OUTPUT, 'Set test paths');
const { chromium } = await import(pathToFileURL(PLAYWRIGHT_MODULE_PATH));
const manifest = JSON.parse(await readFile(path.join(LEADERSHIP_REFERENCE_DIR, 'telas.json'), 'utf8'));
assert.equal(manifest.length, 32);
assert.equal(manifest.filter(item => item.perfil === 'lider').length, 22);
await mkdir(LEADERSHIP_VISUAL_OUTPUT);

const cleanup = [];
const results = [];
// Real index/Express/auth/role enforcement; fixtures replace only Firebase,
// Postgres and unrelated routes. No network services outside the loopback.
const { app, port, profiles, state } = await createDependencyHarness({ after: fn => cleanup.push(fn) }, { leadershipPreview: true });
const base = `http://127.0.0.1:${port}`;
const nginx = await readFile(new URL('../../nginx/nginx.conf', import.meta.url), 'utf8');
const csp = nginx.match(/add_header Content-Security-Policy "([^"]+)"/)[1];
const express = apiRequire('express');
app.use((req, res, next) => {
  // The original embeds Manrope via data:. Permit that only for the baseline;
  // the implementation runs under the unchanged Portal CSP.
  res.set('Content-Security-Policy', req.path.startsWith('/reference/')
    ? csp.replace("font-src 'self'", "font-src 'self' data:") : csp);
  next();
});
app.use('/reference', express.static(LEADERSHIP_REFERENCE_DIR));
app.use(express.static('public'));

const firebaseApp = 'export const initializeApp = () => ({});';
const firebaseAuth = `
const token = window.fixtureIdentity;
let user = token ? { uid: 'dependency-' + token, getIdToken: async () => token } : null;
const listeners = new Set();
const auth = {
  get currentUser() { return user; },
  authStateReady: async () => {},
  onAuthStateChanged(listener) {
    listeners.add(listener);
    queueMicrotask(() => listener(user));
    return () => listeners.delete(listener);
  }
};
window.fixtureSwitch = value => {
  user = value ? { uid: 'dependency-' + value, getIdToken: async () => value } : null;
  for (const listener of listeners) listener(user);
};
export const browserLocalPersistence = {};
export const initializeAuth = () => auth;
export const connectAuthEmulator = () => {};
export const onAuthStateChanged = (_, listener) => auth.onAuthStateChanged(listener);
export const updateProfile = async () => {};
export const signOut = async () => window.fixtureSwitch(null);
`;

function measurement() {
  const section = document.querySelector('.screen:not([hidden])');
  if (!section) return null;
  const box = node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return [x, y, width, height].map(Math.round);
  };
  const heading = section.querySelector('h1');
  const headingText = document.createRange();
  headingText.selectNodeContents(heading);
  const art = [...section.querySelectorAll('.map-space,.landscape')].filter(node => node.getClientRects().length);
  return {
    id: section.id, section: box(section), heading: box(heading), font: getComputedStyle(heading).fontFamily,
    headingText: box(headingText),
    color: getComputedStyle(heading).color, ink: getComputedStyle(document.body).backgroundColor,
    art: art.map(box), overflow: document.documentElement.scrollWidth - innerWidth,
    manrope: document.fonts.check('800 30px Manrope'),
  };
}

async function openContext(browser, identity, viewport, options = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', ...options });
  if (identity) await ctx.addInitScript(value => { window.fixtureIdentity = value; }, identity);
  await ctx.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(`${base}/`)) return route.continue();
    if (url === 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js') {
      return route.fulfill({ contentType: 'text/javascript', body: firebaseApp });
    }
    if (url === 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js') {
      return route.fulfill({ contentType: 'text/javascript', body: firebaseAuth });
    }
    return route.abort();
  });
  return ctx;
}

const preview = '/admin-preview.html';
const school = 'https://escoladepessoas.com.br/curso/';
const courseSlugs = {
  L19: 'primeira-lideranca', L03: 'lideranca-situacional', L20: 'feedback-construtivo', L21: 'pdi-na-pratica',
};
const workloadStates = new Set(['L01', 'L02', 'L03', 'L11', 'L14', 'L15', 'L18', 'L19', 'L20', 'L21', 'L22']);
const revisedMapStates = new Set(['L01', 'L02', 'L15', 'L22']);
const courseNavigation = [];
const workload = [];
const errors = [];
let browser;
try {
  browser = await chromium.launch();
  for (const { user, status } of [{ user: null, status: 401 }, { user: 'reader', status: 403 }]) {
    const ctx = await openContext(browser, user, { width: 402, height: 874 });
    const page = await ctx.newPage();
    for (const suffix of ['#L02', '#DHO05', ...Object.keys(courseSlugs).map(id => `#${id}`)]) {
      await page.goto(`${base}${preview}${suffix}`);
      await page.getByText('Acesso exclusivo para administradores autenticados.').waitFor();
      assert.equal(await page.locator('.screen').count(), 0);
      const direct = await ctx.request.get(`${base}/api/leadership-preview`, {
        headers: user ? { Authorization: `Bearer ${user}` } : {},
      });
      assert.equal(direct.status(), status);
      assert.doesNotMatch(await direct.text(), /Camila Duarte|data:image|escoladepessoas\.com\.br/);
    }
    await ctx.close();
  }

  for (const [label, viewport] of [['desktop', { width: 1920, height: 1080 }], ['mobile', { width: 402, height: 874 }]]) {
    const ctx = await openContext(browser, 'manager', viewport, label === 'mobile' ? { hasTouch: true, isMobile: true } : {});
    const schoolRequests = [];
    await ctx.route(`${school}**`, async route => {
      const request = route.request();
      const headers = await request.allHeaders();
      schoolRequests.push({ url: request.url(), method: request.method(), referrer: headers.referer ?? null, authorization: headers.authorization ?? null });
      // Capture the actual top-level request; this is not the provider response.
      await route.fulfill({ contentType: 'text/html', body: '<title>Destino interceptado no teste</title>' });
    });
    const comparison = await openContext(browser, null, viewport);
    const appPage = await ctx.newPage();
    const reference = await comparison.newPage();
    appPage.on('pageerror', error => errors.push(error.message));
    appPage.on('console', message => {
      if (/content security policy/i.test(message.text()) && message.type() === 'error') errors.push(message.text());
    });
    await appPage.goto(`${base}${preview}`);
    await appPage.locator('#L02').waitFor();
    assert.equal(await appPage.locator('#L02 [role=progressbar]').getAttribute('aria-valuenow'), '0');
    assert.equal(await appPage.locator('#L02 .current').count(), 1);
    assert.equal(schoolRequests.length, 0, `${label}: no prefetch`);
    const maps = [['L02', 'L19', '0'], ['L01', 'L03', '1'], ['L15', 'L20', '2'], ['L22', 'L21', '3']];
    for (const [mapId, courseId, progress] of maps) {
      await appPage.goto(`${base}${preview}#${mapId}`);
      const meter = appPage.locator(`#${mapId} [role=progressbar]`);
      assert.equal(await meter.getAttribute('aria-valuenow'), progress);
      const slug = courseSlugs[courseId];
      const expected = `${school}${slug}/`;
      assert.equal(await appPage.locator(`#${mapId} a.button.primary[target="_blank"]`).getAttribute('href'), expected);
      await appPage.locator(`#${mapId} .lesson.current`).click();
      const courseLink = appPage.locator(`#${courseId} a.button.primary`);
      assert.equal(await courseLink.getAttribute('href'), expected);
      assert.equal(await courseLink.getAttribute('rel'), 'noopener noreferrer');
      assert.equal(await courseLink.getAttribute('aria-description'), 'Abre em uma nova aba.');
      const sourceURL = appPage.url();
      const [destination] = await Promise.all([
        ctx.waitForEvent('page'),
        label === 'mobile' ? courseLink.tap() : courseLink.click(),
      ]);
      await destination.waitForURL(expected);
      assert.equal(await destination.title(), 'Destino interceptado no teste');
      assert.equal(await destination.evaluate(() => window.opener === null && !document.referrer), true);
      assert.deepEqual(schoolRequests.at(-1), { url: expected, method: 'GET', referrer: null, authorization: null });
      assert.equal(appPage.url(), sourceURL);
      assert.equal(await appPage.locator('dialog[open]').count(), 0);
      await destination.close();
      await appPage.goBack();
      await appPage.locator(`#${mapId}`).waitFor();
      assert.equal(await meter.getAttribute('aria-valuenow'), progress);
      courseNavigation.push({ label, courseId, url: expected, unchangedProgress: progress });
    }
    assert.equal(schoolRequests.length, maps.length, `${label}: exactly one request per click/tap`);
    await appPage.goto(`${base}${preview}#L10`);
    assert.equal(await appPage.locator('#L10 a.button.primary[target="_blank"]').getAttribute('href'), `${school}${courseSlugs.L03}/`);
    await appPage.goto(`${base}${preview}#L02`);
    const fileChooser = [];
    appPage.on('filechooser', event => fileChooser.push(event));
    const action = (id, type) => appPage.locator(`#${id} [data-action="${type}"]`).first().click();
    const link = (id, hash) => appPage.locator(`#${id} a[href="#${hash}"]`).first().click();
    await appPage.locator('#L02 .lesson.current').click();
    await action('L19', 'submit-file');
    await appPage.getByRole('button', { name: 'Simular envio', exact: true }).click();
    await appPage.getByRole('button', { name: 'Demonstrar revisão', exact: true }).click();
    await appPage.getByRole('button', { name: 'Confirmar aprovação de exemplo' }).click();
    await appPage.locator('#L01').waitFor();
    assert.equal(await appPage.locator('#L01 .current').count(), 1);
    await appPage.locator('#L01 .lesson.current').click();
    await action('L03', 'submit-file');
    await action('L04', 'pick');
    await appPage.getByRole('button', { name: 'Testar formato inválido' }).click();
    await action('L06', 'pick');
    await appPage.getByRole('button', { name: 'Anexar PDF fictício' }).click();
    await action('L05', 'send');
    await appPage.locator('#L08').waitFor();
    assert.equal(await appPage.locator('#L15').isVisible(), false);
    const selectState = async id => {
      await appPage.locator('.account:visible').click();
      await appPage.getByLabel('Escolher estado').selectOption(id);
      await appPage.getByRole('button', { name: 'Abrir estado' }).click();
    };
    await selectState('DHO01');
    await action('DHO01', 'review');
    await link('DHO05', 'DHO06');
    await appPage.locator('#adjust-form button[type=submit]').click();
    await appPage.locator('#DHO09').waitFor();
    await selectState('L09');
    await link('L09', 'L07');
    await action('L07', 'send');
    await appPage.locator('#L08').waitFor();
    await appPage.goBack();
    await appPage.locator('#L07').waitFor();
    await appPage.goForward();
    await appPage.locator('#L08').waitFor();
    await appPage.locator('#L08 .result-note span').filter({ hasText: 'lideranca-completo.pdf' }).waitFor();
    await selectState('DHO01');
    await action('DHO01', 'review');
    await link('DHO05', 'DHO07');
    await link('DHO07', 'DHO08');
    await appPage.locator('#DHO08').waitFor();
    await selectState('L15');
    assert.equal(await appPage.locator('#L15 [role=progressbar]').getAttribute('aria-valuenow'), '2');
    assert.equal(await appPage.locator('#L15 .locked').count(), 1);
    for (const [from, detail, next] of [['L15', 'L20', 'L22'], ['L22', 'L21', 'DHO10']]) {
      await appPage.locator(`#${from} .lesson.current`).click();
      await action(detail, 'submit-file');
      await appPage.getByRole('button', { name: 'Simular envio', exact: true }).click();
      await appPage.getByRole('button', { name: 'Demonstrar revisão', exact: true }).click();
      await appPage.getByRole('button', { name: 'Confirmar aprovação de exemplo' }).click();
      await appPage.locator(`#${next}`).waitFor();
    }
    await selectState('L14');
    await link('L14', 'L17');
    assert.equal(await appPage.locator('#L17 [role=progressbar]').getAttribute('aria-valuenow'), '4');
    assert.equal(fileChooser.length, 0);

    await reference.goto(`${base}/reference/index.html#L02`);
    if (label === 'mobile') {
      const openMenu = appPage.getByRole('button', { name: 'Abrir navegação' });
      await openMenu.click();
      await appPage.getByRole('button', { name: 'Fechar menu' }).waitFor();
      await appPage.keyboard.press('Escape');
      assert.equal(await openMenu.getAttribute('aria-expanded'), 'false');
    }
    for (const { id } of manifest) {
      await appPage.goto(`${base}${preview}#${id}`);
      await reference.goto(`${base}/reference/index.html#${id}`);
      for (const p of [appPage, reference]) {
        await p.locator(`#${id}`).waitFor();
        await p.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
      }
      const actual = await appPage.evaluate(measurement);
      const expected = await reference.evaluate(measurement);
      assert.equal(actual.id, expected.id);
      assert.equal(actual.overflow, 0, `${label} ${id}: horizontal overflow`);
      if (workloadStates.has(id)) {
        const section = appPage.locator(`#${id}`);
        const durationCopy = id === 'L14' ? 'Percurso de exemplo'
          : id === 'L18' ? 'Cargas horárias a confirmar' : 'Carga a confirmar';
        assert.doesNotMatch(await section.innerText(), /\b\d+\s*(?:h|horas?|aulas)\b/i);
        const copyVisible = await section.getByText(durationCopy).last().isVisible();
        assert.equal(copyVisible, id !== 'L18' || label !== 'mobile', `${label}/${id}: workload label`);
        workload.push({ label, id, durationCopy, copyVisible });
      }
      assert.ok(actual.manrope && expected.manrope, `${label}/${id}: fonte aprovada`);
      for (const prop of ['color', 'ink', 'font', 'art']) assert.deepEqual(actual[prop], expected[prop], `${label}/${id}/${prop}`);
      // The preview indicator and portal-safe links are intentional; on L12
      // there is one less action, which can alter the total section height.
      for (const prop of ['section', 'heading']) {
        const compare = prop === 'section' ? 3 : 4;
        for (let i = 0; i < compare; i++) {
          // The map heading's block width is sized by its subtitle in the flex
          // row. Compare the unchanged heading text width, not the revised copy.
          const metric = prop === 'heading' && i === 2 && revisedMapStates.has(id) ? 'headingText' : prop;
          assert.ok(Math.abs(actual[metric][i] - expected[metric][i]) <= 3,
            `${label}/${id}/${metric}[${i}]: ${actual[metric][i]} versus ${expected[metric][i]}`);
        }
      }
      for (const [name, p] of [['preview', appPage], ['reference', reference]]) {
        await p.screenshot({ path: path.join(LEADERSHIP_VISUAL_OUTPUT, `${label}-${id}-${name}.png`), fullPage: true });
      }
      results.push({ label, id, actual, expected });
    }
    await comparison.close();
    await ctx.close();

    const invalid = await openContext(browser, 'manager', viewport);
    const negativePage = await invalid.newPage();
    await invalid.route(`${base}/api/leadership-preview`, async route => {
      const response = await route.fetch();
      const payload = await response.json();
      delete payload.courseLinks.L19;
      payload.courseLinks.L03 = `${school}${courseSlugs.L03}/?redirect=https://example.invalid/`;
      payload.courseLinks.L20 = `${school}${courseSlugs.L21}/`;
      payload.courseLinks.L21 = 'https://escoladepessoas.com.br.example.invalid/curso/pdi-na-pratica/';
      await route.fulfill({ response, json: payload });
    });
    for (const [id, reason] of [['L19', 'missing'], ['L03', 'query'], ['L20', 'wrong-course'], ['L21', 'wrong-host']]) {
      await negativePage.goto(`${base}${preview}#${id}`);
      const section = negativePage.locator(`#${id}`);
      await section.getByText('Link do curso indisponível. Informe o DHO.').waitFor();
      const blocked = section.locator('button[data-action=school]');
      assert.equal(await blocked.isDisabled(), true);
      assert.equal(await section.locator('a.button.primary').count(), 0);
      assert.equal(invalid.pages().length, 1);
      courseNavigation.push({ label, courseId: id, blocked: reason });
    }
    await invalid.close();
  }
  const ctx = await openContext(browser, 'manager', { width: 1280, height: 800 });
  const page = await ctx.newPage();
  await page.goto(`${base}${preview}#L19`);
  await page.locator('#L19 a[target="_blank"]').waitFor();
  profiles.manager.role = 'viewer';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByText('Acesso exclusivo para administradores autenticados.').waitFor();
  assert.equal(await page.locator('.screen').count(), 0);
  profiles.manager.role = 'admin';
  await page.goto(`${base}${preview}#DHO05`);
  await page.reload();
  await page.locator('#DHO05').waitFor();
  await page.evaluate(() => window.fixtureSwitch(null));
  await page.waitForURL('**/login.html?**');
  assert.equal(new URL(page.url()).searchParams.get('next'), `${preview}#DHO05`);
  assert.equal(await page.locator('.screen').count(), 0);
  assert.deepEqual(errors, []);
  assert.ok(state.incoming.filter(req => req.url.startsWith('/api/leadership-preview')).every(req => ['GET', 'HEAD'].includes(req.method)));
  console.log(`OWN-244: ${results.length} estados comparados; ${workload.length} conferências de carga; ${courseNavigation.length} casos de cursos; visitante, colaborador e perda de acesso comprovados por fixtures.`);
} finally {
  await browser?.close();
  for (const stop of cleanup.reverse()) await stop();
  await writeFile(path.join(LEADERSHIP_VISUAL_OUTPUT, 'results.json'), JSON.stringify({ results, courseNavigation, workload, errors }, null, 2));
}
