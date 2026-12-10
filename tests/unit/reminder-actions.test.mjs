import assert from 'node:assert/strict';
import test from 'node:test';
import { createMountedHarness, drain, TestEvent } from '../helpers/maintained-page-harness.mjs';

const monthly = { id: '11111111-1111-4111-a111-000000000001', title: 'Mensal de teste',
  trigger_day: 10, active: true, channel: 'email', target_users: ['fixture'] };
const pending = { ...monthly, id: '11111111-1111-4111-a111-000000000002',
  title: 'Envio de teste', scheduled_at: '2099-01-11T02:00:00Z', once_state: 'pending' };
async function setup(t, user) {
  const h = await createMountedHarness('reminders', { user });
  t.after(() => h.page.dispose());
  h.page.history = { replaceState(_s, _t, url) { h.page.location.href = new URL(url, h.page.location).href; } };
  h.context.confirmResult = true;
  const list = () => h.latest('/api/reminders?');
  list().resolve({ data: [monthly, pending], total: 2 });
  await drain();
  return { h, list, row: id => h.node(`reminder-${id}`) };
}
const activate = node => node.dispatchEvent(new TestEvent('click', { currentTarget: node }));

test('reader has no management requests, action cells or header; sees a localized audience and channel', async t => {
  const { h, row } = await setup(t, { permissions: {} });
  assert.equal(h.node('th-actions').hidden, true);
  assert.equal(row(monthly.id).querySelectorAll('td').length, 5);
  assert.equal(row(monthly.id).querySelectorAll('button').length, 0);
  assert.match(row(monthly.id).textContent, /1 pessoa/);
  assert.match(row(monthly.id).textContent, /E-mail/);
  assert.deepEqual(h.requests.map(r => r.path), ['/api/reminders?limit=50&offset=0']);
});

test('pending action confirms once per transaction, recovers from error, and restores a stable target on success', async t => {
  const { h, list, row } = await setup(t);
  const button = row(pending.id).querySelector('button');
  const writes = () => h.matching('/cancel');
  activate(button); activate(button);
  assert.equal(h.confirms, 1);
  assert.equal(writes().length, 1);
  writes()[0].reject(new Error('Falha de teste')); await drain();
  assert.equal(button.disabled, false);
  assert.equal(h.doc.activeElement, button);
  activate(button);
  writes()[1].resolve({}); await drain();
  list().resolve({ data: [monthly, { ...pending, once_state: 'cancelled', active: false }], total: 2 });
  await drain();
  assert.equal(row(pending.id).querySelectorAll('button').length, 0);
  assert.equal(h.doc.activeElement.id, `title-${pending.id}`);
});

test('failed deletion keeps the open detail and hash; success clears both and focuses the next notice', async t => {
  const { h, list, row } = await setup(t);
  h.page.location.hash = `#reminder-${monthly.id}`;
  h.window.dispatchEvent(new TestEvent('hashchange'));
  h.latest(monthly.id).resolve(monthly); await drain();
  const button = row(monthly.id).querySelectorAll('button')[1];
  activate(button);
  h.latest(monthly.id).reject(new Error('Falha de teste')); await drain();
  assert.equal(h.node('reminder-detail').hidden, false);
  assert.equal(h.page.location.hash, `#reminder-${monthly.id}`);
  activate(button);
  h.latest(monthly.id).resolve(null); await drain();
  list().resolve({ data: [pending], total: 1 }); await drain();
  assert.equal(h.page.location.hash, '');
  assert.equal(h.node('reminder-detail').hidden, true);
  assert.equal(h.doc.activeElement.id, `title-${pending.id}`);
});

test('monthly edit keeps a failed draft inside the dialog and reloads the open detail only after saving', async t => {
  const { h, list, row } = await setup(t);
  // The generic DOM double does not serialize forms. Dirty-discard behavior is
  // tested in Chromium, not emulated by this request-ordering regression.
  h.context.FormData = class { *entries() {} };
  h.page.location.hash = `#reminder-${monthly.id}`;
  h.window.dispatchEvent(new TestEvent('hashchange'));
  h.latest(monthly.id).resolve(monthly); await drain();
  row(monthly.id).querySelector('button').click();
  h.node('r-title').value = 'Título corrigido';
  h.submit('reminder-form');
  const failed = h.latest(monthly.id);
  assert.equal(failed.options.method, 'PUT');
  failed.reject(new Error('Falha simulada')); await drain();
  assert.equal(h.doc.activeElement, h.node('monthly-error'));
  assert.equal(h.node('r-title').value, 'Título corrigido');
  assert.equal(h.node('reminder-detail-title').textContent, monthly.title);
  h.submit('reminder-form');
  const updated = { ...monthly, title: h.node('r-title').value };
  h.latest(monthly.id).resolve(updated); await drain();
  list().resolve({ data: [updated, pending], total: 2 }); await drain();
  h.latest(monthly.id).resolve(updated); await drain();
  assert.equal(h.node('reminder-detail-title').textContent, updated.title);
  assert.equal(h.doc.activeElement, h.node('reminder-detail'));
  assert.equal(h.page.location.hash, `#reminder-${monthly.id}`);
});
