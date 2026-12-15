import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { apiRequire, createDependencyHarness } from '../helpers/api-dependency-harness.mjs';

const path = '/api/leadership-preview';
const auth = token => `Bearer ${token}`;
const privateHeaders = res => {
  assert.equal(res.headers['cache-control'], 'private, no-store');
  assert.match(res.headers.vary, /\bAuthorization\b/i);
};
const noFixture = res => {
  assert.doesNotMatch(res.text ?? '', /Camila Duarte|Liderança situacional|data:image|class="screen/);
};

test('real Portal middleware authorizes the private preview only for current active admins', async t => {
  const { request, profiles, state } = await createDependencyHarness(t, { leadershipPreview: true });
  profiles.reader.permissions.superAdmin = true; // A permission alone cannot substitute for the admin role.
  for (const route of [path, `${path}/access`, `${path}/L02`, `${path}/art/mapa.png`, `${path}/%61ccess`, '/api/Leadership-Preview/']) {
    for (const method of ['get', 'head']) {
      const anonymous = await request[method](route).expect(401);
      const reader = await request[method](route).set('Authorization', auth('reader')).expect(403);
      for (const res of [anonymous, reader]) { privateHeaders(res); noFixture(res); }
    }
  }
  await request.get(path).set('Authorization', auth('expired')).expect(401);
  const admin = await request.get(path).set('Authorization', auth('manager')).expect(200);
  privateHeaders(admin);
  assert.equal(admin.headers.etag, undefined);
  assert.match(admin.body.markup, /Camila Duarte/);
  assert.match(admin.body.styles, /data:image\/png;base64/);
  assert.doesNotMatch(admin.body.styles, /@import|assets\/paisagem/);
  assert.doesNotMatch(admin.body.markup, /<(?:script|iframe|input)\b|Owner News|Editor CMS|\son[a-z]+=/i);
  const states = [...admin.body.markup.matchAll(/class="screen [^"]+" id="([A-Z0-9]+)"/g)].map(m => m[1]).sort();
  assert.deepEqual(states, [
    ...Array.from({ length: 10 }, (_, i) => `DHO${String(i + 1).padStart(2, '0')}`),
    ...Array.from({ length: 22 }, (_, i) => `L${String(i + 1).padStart(2, '0')}`),
  ]);
  for (const href of [...admin.body.markup.matchAll(/href="#([^"]+)"/g)].map(m => m[1])) {
    assert.ok(href === 'main' || states.includes(href), `unresolved hash: ${href}`);
  }
  privateHeaders(await request.get(`${path}/access`).set('Authorization', auth('manager')).expect(204));
  for (const method of ['post', 'put', 'delete']) {
    await request[method](path).set('Authorization', auth('manager')).expect(404);
  }
  await request.get(`${path}/art/mapa.png`).set('Authorization', auth('manager')).expect(404);
  profiles.manager.ethics_accepted = false;
  assert.equal((await request.get(path).set('Authorization', auth('manager')).expect(403)).body.reason, 'ethics-required');
  profiles.manager.ethics_accepted = true;
  profiles.manager.permissions.accountDisabled = true;
  await request.get(path).set('Authorization', auth('manager')).expect(403);
  profiles.manager.permissions.accountDisabled = false;
  profiles.manager.role = 'viewer';
  noFixture(await request.get(path).set('Authorization', auth('manager')).expect(403));
  assert.ok(state.verifiedTokens.every(({ checkRevoked }) => checkRevoked));
  assert.ok(state.sql.every(({ sql }) => /^SELECT\b/.test(sql.trim())));
  assert.equal(state.writes.length, 0);
});

test('the static origin does not contain private templates, artwork or the ZIP', async t => {
  const { app, request } = await createDependencyHarness(t, { leadershipPreview: true });
  app.use(apiRequire('express').static('public'));
  const shell = await request.get('/admin-preview.html').expect(200);
  noFixture(shell);
  for (const url of [
    '/leadership-preview/views.html', '/api/leadership-preview/views.html',
    '/leadership-preview/art/mapa.png', '/assets/paisagem/mapa.png', '/css/trilha.css', '/telas.html',
    '/telas.json', '/Conecta-Trilha-HTML-CSS.zip', '/uploads/leadership-preview/art/mapa.png',
  ]) {
    const res = await request.get(url).expect(url.startsWith('/api/') ? 401 : 404);
    noFixture(res);
  }
  const nginx = await readFile(new URL('../../nginx/nginx.conf', import.meta.url), 'utf8');
  assert.match(nginx, /root \/usr\/share\/nginx\/html;/);
  assert.match(nginx, /location \/api\/ \{[^}]*return 403; \}[^}]*proxy_pass \$api_upstream;/s);
});
