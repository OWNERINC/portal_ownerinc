import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { apiRequire, createDependencyHarness } from '../helpers/api-dependency-harness.mjs';
import { schoolCourseDestination } from '../../public/js/preview-simulation.js';

const path = '/api/leadership-preview';
const destinations = {
  L19: 'https://escoladepessoas.com.br/curso/primeira-lideranca/',
  L03: 'https://escoladepessoas.com.br/curso/lideranca-situacional/',
  L20: 'https://escoladepessoas.com.br/curso/feedback-construtivo/',
  L21: 'https://escoladepessoas.com.br/curso/pdi-na-pratica/',
};
const auth = token => `Bearer ${token}`;
const privateHeaders = res => {
  assert.equal(res.headers['cache-control'], 'private, no-store');
  assert.match(res.headers.vary, /\bAuthorization\b/i);
};
const noFixture = res => {
  assert.doesNotMatch(res.text ?? '', /Camila Duarte|Liderança situacional|data:image|class="screen|escoladepessoas\.com\.br\/curso\//);
};

test('school CTAs accept only the exact approved HTTPS URL for their course', () => {
  for (const [screen, course] of Object.entries({
    L02: 'L19', L19: 'L19', L01: 'L03', L03: 'L03', L10: 'L03',
    L15: 'L20', L20: 'L20', L22: 'L21', L21: 'L21',
  })) {
    const expected = destinations[course];
    assert.equal(schoolCourseDestination(screen, destinations), expected);
    for (const candidate of [
      null, '', [expected], `${expected} `, ` ${expected}`, expected.slice(0, -1),
      expected.replace('https:', 'http:'), expected.replace('.com.br', '.com.br.invalid'),
      expected.replace('.com.br', '.com.br:443'), expected.replace('://', '://user@'),
      expected.replace('/curso/', '/curso/../curso/'),
      expected.replace('curso', '%63urso'), `${expected}?next=https://example.invalid/`, `${expected}#`,
      'https://escoladepessoas.com.br/', '//escoladepessoas.com.br/curso/primeira-lideranca/',
      'javascript:void(0)', ...Object.values(destinations).filter(url => url !== expected),
    ]) {
      assert.equal(schoolCourseDestination(screen, { ...destinations, [course]: candidate }), null);
    }
    for (const links of [undefined, null, {}, 'not-a-map', Object.create(destinations)]) {
      assert.equal(schoolCourseDestination(screen, links), null);
    }
  }
  for (const screen of ['L04', 'DHO05', 'constructor', undefined]) {
    assert.equal(schoolCourseDestination(screen, { ...destinations, [screen]: destinations.L19 }), null);
  }
});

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
  assert.deepEqual(admin.body.courseLinks, destinations);
  assert.doesNotMatch(admin.body.markup, /href="https:\/\/escoladepessoas\.com\.br\//);
  assert.match(admin.body.styles, /data:image\/png;base64/);
  assert.doesNotMatch(admin.body.styles, /@import|assets\/paisagem/);
  assert.doesNotMatch(admin.body.markup, /<(?:script|iframe|input)\b|Owner News|Editor CMS|\son[a-z]+=/i);
  const [leader, dho] = admin.body.markup.split('<!-- DHO01');
  assert.doesNotMatch(leader, /\b\d+\s*(?:h|horas?|aulas)\b/i, 'the participant preview must not assert unverified course totals');
  assert.equal([...leader.matchAll(/Carga a confirmar/g)].length, 9);
  assert.match(leader, /Cargas horárias a confirmar/);
  assert.equal([...leader.matchAll(/Percurso de exemplo/g)].length, 5);
  assert.equal([...leader.matchAll(/em 30 dias/g)].length, 2, 'the PDI practice horizon is not a course duration');
  assert.match(dho, /Liderança situacional\s*·\s*2 h<\/span><small>EXEMPLO\s*·\s*SEM VALOR OFICIAL/);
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
