import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { apiRequire, createDependencyHarness } from '../helpers/api-dependency-harness.mjs';

const { PLAYWRIGHT_MODULE_PATH, LEADERSHIP_BASELINE_PUBLIC, LEADERSHIP_NAV_OUTPUT } = process.env;
assert.ok(PLAYWRIGHT_MODULE_PATH && LEADERSHIP_BASELINE_PUBLIC && LEADERSHIP_NAV_OUTPUT, 'Set test paths');
const { chromium } = await import(pathToFileURL(resolve(PLAYWRIGHT_MODULE_PATH)));
const csp = (await readFile('nginx/nginx.conf', 'utf8')).match(/add_header Content-Security-Policy "([^"]+)"/)[1];
const express = apiRequire('express');
const out = resolve(LEADERSHIP_NAV_OUTPUT);
await mkdir(out);
const cleanup = [], results = [], errors = [];
const widths = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };
const preview = '/admin-preview.html';
const linkSelector = `a[href$="admin-preview.html"]`;
const inNav = `.sidebar-nav ${linkSelector}`;
const inAdmin = `main ${linkSelector}`;
const capture = async (page, name, data) => {
  await page.screenshot({ path: join(out, `${name}.png`), animations: 'disabled' });
  results.push({ name, ...data });
};

const fixtureModule = `
const key = 'firebase:authUser:fixture:[DEFAULT]';
let user = window.fixtureIdentity ? {
  uid: 'dependency-' + window.fixtureIdentity,
  getIdToken: async () => window.fixtureIdentity
} : null;
const listeners = new Set();
export const auth = {
  get currentUser() { return user; },
  app: { name: '[DEFAULT]', options: { apiKey: 'fixture' } },
  authStateReady: async () => {},
  onAuthStateChanged: callback => {
    listeners.add(callback);
    queueMicrotask(() => callback(user));
    return () => listeners.delete(callback);
  }
};
export function onAuthStateChanged(auth, callback) { return auth.onAuthStateChanged(callback); }
export async function updateProfile() {}
export async function signInWithEmailAndPassword() {
  throw new Error('This fixture does not accept credentials.');
}
export async function signOut() {
  user = null;
  localStorage.removeItem(key);
  for (const listener of listeners) listener(user);
}
`;

async function site(publicDir) {
  const { app, port, profiles } = await createDependencyHarness({ after: fn => cleanup.push(fn) }, { leadershipPreview: true });
  // Admin role alone is sufficient; not a super-admin and no functional permissions.
  profiles.manager.permissions = {};
  app.use((_req, res, next) => { res.set('Content-Security-Policy', csp); next(); });
  app.use(express.static(publicDir));
  return { origin: `http://127.0.0.1:${port}`, profiles };
}

async function setup(browser, origin, viewport, identity, { stale = false, delay = false } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  await context.addInitScript(({ identity, stale }) => {
    window.fixtureIdentity = identity;
    window.documentIdentity = Math.random();
    if (stale) {
      const uid = 'dependency-' + identity;
      const firebaseStorageKey = 'firebase:authUser:fixture:[DEFAULT]';
      localStorage.setItem(firebaseStorageKey, JSON.stringify({ uid }));
      sessionStorage.setItem('ownerinc-auth-snapshot', JSON.stringify({
        version: 2, uid, firebaseStorageKey, savedAt: Date.now(), role: 'admin', user: { uid }, permissions: {},
      }));
    }
  }, { identity, stale });
  let release, pending;
  if (delay) {
    const gate = new Promise(resolve => { release = resolve; });
    let arrived;
    pending = new Promise(resolve => { arrived = resolve; });
    await context.route(`${origin}/api/users/me`, async route => {
      arrived();
      await gate;
      await route.continue();
    }, { times: 1 });
  }
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url === `${origin}/js/firebase-config.js` || url.startsWith('https://www.gstatic.com/firebasejs/')) {
      return route.fulfill({ contentType: 'text/javascript', body: fixtureModule });
    }
    if (url.startsWith(`${origin}/`)) return route.fallback();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, release, pending };
}

const go = (page, origin, url) => page.goto(`${origin}${url}`, { waitUntil: 'domcontentloaded' });
function ready(page) {
  return page.locator('html[data-auth-state=ready] main:not([data-route-pending])').waitFor();
}
async function openMenu(page, mode) {
  if (mode === 'mobile' && !(await page.locator('body').evaluate(body => body.classList.contains('sidebar-open')))) {
    await page.getByRole('button', { name: 'Abrir menu' }).click();
  }
}
async function directDenied(page, context, origin, identity) {
  await go(page, origin, `${preview}#DHO05`);
  await page.getByText('Acesso exclusivo para administradores autenticados.').waitFor();
  assert.equal(await page.locator('.screen').count(), 0);
  const response = await context.request.get(`${origin}/api/leadership-preview`, {
    headers: identity ? { Authorization: `Bearer ${identity}` } : {},
  });
  assert.equal(response.status(), identity ? 403 : 401);
  assert.equal(response.headers()['cache-control'], 'private, no-store');
}

let browser;
try {
  const before = await site(resolve(LEADERSHIP_BASELINE_PUBLIC));
  const after = await site(resolve('public'));
  // Assert the server templates as well as the resulting browser DOM.
  for (const area of ['dashboard', 'admin', 'knowledge']) {
    const old = await (await fetch(`${before.origin}/${area}.html`)).text();
    const revised = await (await fetch(`${after.origin}/${area}.html`)).text();
    assert.equal([...old.matchAll(/href="[^"]*admin-preview\.html"/g)].length, area === 'admin' ? 1 : 0);
    assert.equal([...revised.matchAll(/href="[^"]*admin-preview\.html"/g)].length, 1);
    assert.match(revised, /<li id="leadership-preview-link" hidden><a /);
  }
  browser = await chromium.launch();
  for (const [mode, viewport] of Object.entries(widths)) {
    const old = await setup(browser, before.origin, viewport, 'manager');
    await go(old.page, before.origin, '/dashboard.html');
    await ready(old.page);
    await openMenu(old.page, mode);
    assert.equal(await old.page.locator(inNav).count(), 0);
    await capture(old.page, `${mode}-before-dashboard`, { nav: 0 });
    const oldDoc = await old.page.evaluate(() => window.documentIdentity);
    await old.page.locator('.sidebar-nav a[href="./admin.html"]').click();
    await old.page.waitForURL('**/admin.html');
    await old.page.locator(inAdmin).waitFor();
    assert.equal(await old.page.evaluate(() => window.documentIdentity), oldDoc);
    await capture(old.page, `${mode}-before-admin-spa`, { nav: 0, main: 1 });
    await go(old.page, before.origin, '/admin.html');
    await old.page.locator(inAdmin).waitFor();
    await capture(old.page, `${mode}-before-admin-direct`, { nav: 0, main: 1 });
    await old.context.close();

    const admin = await setup(browser, after.origin, viewport, 'manager', { stale: true, delay: true });
    await go(admin.page, after.origin, '/dashboard.html');
    await admin.pending;
    await openMenu(admin.page, mode);
    assert.equal(await admin.page.locator(inNav).isVisible(), false, 'cached admin may not see the shortcut');
    await capture(admin.page, `${mode}-after-pending`, { visible: false, snapshot: 'admin' });
    admin.release();
    await ready(admin.page);
    await admin.page.getByRole('link', { name: 'Trilha do líder', exact: true }).waitFor();
    assert.equal(await admin.page.locator(linkSelector).count(), 1);
    assert.deepEqual(await admin.page.locator('#leadership-preview-link').evaluate(item => [
      item.previousElementSibling.querySelector('a')?.getAttribute('href'),
      item.nextElementSibling.querySelector('a')?.getAttribute('href'),
    ]), ['./reminders.html', './pages.html']);
    await capture(admin.page, `${mode}-after-dashboard`, { visible: true, nav: 1 });
    await admin.page.getByRole('link', { name: 'Trilha do líder', exact: true }).click();
    await admin.page.locator('#L02').waitFor();
    await capture(admin.page, `${mode}-after-preview`, { initial: 'L02' });
    if (mode === 'mobile') await admin.page.getByRole('button', { name: 'Abrir navegação' }).click();
    await admin.page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await admin.page.waitForURL('**/dashboard.html');
    await ready(admin.page);
    await openMenu(admin.page, mode);
    await admin.page.locator(inNav).waitFor();
    await capture(admin.page, `${mode}-after-return`, { visible: true, nav: 1 });
    const currentDoc = await admin.page.evaluate(() => window.documentIdentity);
    await admin.page.locator('.sidebar-nav a[href="./admin.html"]').click();
    await admin.page.waitForURL('**/admin.html');
    assert.equal(await admin.page.evaluate(() => window.documentIdentity), currentDoc);
    assert.equal(await admin.page.locator(inAdmin).count(), 0);
    await openMenu(admin.page, mode);
    await admin.page.locator(inNav).waitFor();
    await capture(admin.page, `${mode}-after-admin-spa`, { nav: 1, main: 0 });
    await go(admin.page, after.origin, '/admin.html');
    await ready(admin.page);
    await openMenu(admin.page, mode);
    await admin.page.locator(inNav).waitFor();
    await capture(admin.page, `${mode}-after-admin-direct`, { nav: 1, main: 0 });
    await go(admin.page, after.origin, '/dashboard.html');
    await ready(admin.page);
    const profile = after.profiles.manager;
    profile.role = 'viewer';
    await admin.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await admin.page.locator('html[data-auth-state=ready][data-portal-role=viewer]').waitFor();
    await openMenu(admin.page, mode);
    assert.equal(await admin.page.locator(inNav).isVisible(), false);
    await capture(admin.page, `${mode}-after-demotion`, { visible: false });
    profile.role = 'admin';
    await admin.context.close();

    const viewer = await setup(browser, after.origin, viewport, 'reader', { stale: true });
    await go(viewer.page, after.origin, '/dashboard.html');
    await ready(viewer.page);
    await openMenu(viewer.page, mode);
    assert.equal(await viewer.page.locator(inNav).isVisible(), false);
    const viewerDoc = await viewer.page.evaluate(() => window.documentIdentity);
    await viewer.page.locator('.sidebar-nav a[href="./knowledge.html"]').click();
    await viewer.page.waitForURL('**/knowledge.html');
    assert.equal(await viewer.page.evaluate(() => window.documentIdentity), viewerDoc);
    await openMenu(viewer.page, mode);
    assert.equal(await viewer.page.locator(inNav).isVisible(), false);
    await capture(viewer.page, `${mode}-after-viewer-spa`, { visible: false });
    await directDenied(viewer.page, viewer.context, after.origin, 'reader');
    await capture(viewer.page, `${mode}-after-viewer-denied`, { status: 403 });
    await viewer.context.close();

    const visitor = await setup(browser, after.origin, viewport, null);
    await go(visitor.page, after.origin, '/dashboard.html');
    await visitor.page.waitForURL('**/login.html?**');
    assert.equal(await visitor.page.locator(inNav).count(), 0);
    await directDenied(visitor.page, visitor.context, after.origin, null);
    await capture(visitor.page, `${mode}-after-visitor-denied`, { status: 401 });
    await visitor.context.close();
  }
  assert.deepEqual(errors, []);
  console.log(`OWN-244 navegação: ${results.length} evidências, desktop e mobile; papéis verificados no servidor.`);
} finally {
  await browser?.close();
  for (const stop of cleanup.reverse()) await stop();
  await writeFile(join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2));
}
