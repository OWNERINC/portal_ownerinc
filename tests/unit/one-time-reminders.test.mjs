import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { createMountedHarness, drain } from '../helpers/maintained-page-harness.mjs';
import { localSmtp } from '../helpers/smtp-capture.mjs';

const require = createRequire(new URL('../../api/package.json', import.meta.url));
const { draft, resolvePreview } = require('./one-time-reminders');
const job = '00000000-0000-4000-8000-000000000001';
const body = { title: 'Exercício local', description: 'Mensagem fictícia.', when: 'now',
  user_uids: ['ana'], job_title_ids: [job] };

test('rolling: confirmação emitida pela base 7edd1f88 continua válida sem modelo', async () => {
  const data = draft({title:'Legado',when:'now',user_uids:['fixture'],job_title_ids:[]},false);
  const db = {query:async()=>({rows:[{uid:'fixture',name:'Fixture',email:'fixture@example.invalid',job_title:null}]})};
  assert.equal((await resolvePreview(db,'admin',data)).confirmation,
    'e7df0b6e8b039fca6f5793647dd633a557f0436d9c89779f2e90fcb096f58b00');
});

test('modelos: chave antes da prévia, campos de texto, prazo e destinos fechados', () => {
  const base = {...body,template:'announcement',request_key:randomUUID()};
  for (const extra of [{template:'constructor'},{template:'newsletter'},{template:'deadline'},
    {action_time:'2099-04-19T16:30'},{template:'deadline',action_time:'2099-02-30T16:30'},
    {request_key:undefined},{title:'Assunto\r\nextra'},{description:'<b>Texto</b>'},
    {description:'Abra javascript:invalido'},{description:'file:///teste'},
    {description:'https://operador:segredo@example.invalid'},{description:'http://example.invalid'},
    {destination:'https://example.invalid/'},{html:'Texto'}]) assert.throws(()=>draft({...base,...extra},false));
  assert.equal(draft({...base,description:'Data: sexta-feira.\n2 < 3 & 4 > 1\nhttps://example.invalid/detalhes'},false).template,'announcement');
});

// Decode the leaf parts produced by the installed Nodemailer (no SMTP/provider mock).
function mimePart(message, type) {
  const leaf = message.split(/\r\n--[^\r\n]+/).find(p=>p.toLowerCase().includes(`content-type: ${type}`));
  assert.ok(leaf, `missing ${type}`);
  const split = leaf.indexOf('\r\n\r\n');
  const headers = leaf.slice(0,split), data = leaf.slice(split+4);
  if (/Content-Transfer-Encoding: base64/i.test(headers)) return Buffer.from(data,'base64');
  return Buffer.from(data.replace(/=\r\n/g,'').replace(/=([\da-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),'latin1');
}
const normalize = s => s.replace(/\r\n/g,'\n').trim();
async function verifyMime(raw, p) {
  assert.equal(normalize(mimePart(raw,'text/plain').toString()),normalize(p.content.text));
  if (!p.content.html) return assert.doesNotMatch(raw,/text\/html|Content-ID:/i);
  for (const value of ['multipart/alternative','multipart/related','Content-ID: <logo-conecta-v1@conecta>','Content-Disposition: inline']) {
    assert.ok(raw.includes(value),value);
  }
  const png = await readFile('api/once-email/logo-conecta.png');
  assert.deepEqual(mimePart(raw,'image/png'),png);
  const html = normalize(mimePart(raw,'text/html').toString());
  assert.equal(html,normalize(p.content.html.replace(`data:image/png;base64,${png.toString('base64')}`,'cid:logo-conecta-v1@conecta')));
  assert.ok(html.includes(`href="${p.destination}"`));
  assert.doesNotMatch(html,/Portal interno|Brasília|Confirmar presença/i);
}

test('draft: audiência explícita, horário civil válido, campos permitidos e confirmação obrigatória', () => {
  for (const input of [
    { ...body, user_uids: [], job_title_ids: [] }, { ...body, user_uids: 'all' },
    { ...body, target_users: 'all' }, { ...body, when: 'scheduled' },
    { ...body, when: 'scheduled', local_time: '2031-02-30T09:00' },
    { ...body, when: 'now', local_time: '2031-01-01T10:30' },
  ]) assert.throws(() => draft(input, false));
  assert.throws(() => draft(body, true));
  assert.deepEqual(draft({ ...body, user_uids: ['ana','ana'] }, false).user_uids, ['ana']);
});

test('formulário: confirma lista nominal e reaproveita a chave depois de timeout', async t => {
  const h = await createMountedHarness('reminders');
  t.after(() => h.page.dispose());
  h.context.crypto = { randomUUID };
  assert.equal(h.node('once-panel').hidden, true);
  h.latest('/once/status').resolve({enabled:true}); await drain();
  assert.equal(h.node('once-panel').hidden, false);
  assert.equal(h.node('once-preview').disabled, true);
  h.input(h.node('once-title'), 'Aviso de teste');
  h.input(h.node('once-query'), 'Ana');
  h.node('once-search').click();
  const ana = { uid: 'ana', name: 'Ana Exemplo', email: 'ana@example.invalid' };
  h.latest('/once/options').resolve({ users: [ana], jobs: [] }); await drain();
  h.node('once-options').querySelector('button').click();
  h.submit('once-form');
  assert.deepEqual(JSON.parse(h.latest('/once/preview').options.body).user_uids, ['ana']);
  h.latest('/once/preview').resolve({ recipients: [ana], confirmation: 'fixture' }); await drain();
  assert.match(h.node('once-schedule').textContent, /Agora.*1 destinatário/);
  assert.match(h.node('once-recipients').textContent, /Ana Exemplo/);
  h.node('once-confirm').click();
  const first = h.requests.at(-1);
  first.reject(new Error('timeout')); await drain();
  assert.equal(h.node('once-back').disabled, true);
  h.node('once-confirm').click();
  assert.equal(h.requests.at(-1).options.body, first.options.body);
  h.requests.at(-1).resolve({ id: randomUUID() }); await drain();
  assert.match(h.node('once-status').textContent, /enfileirado/);
});

test('SQL, rotas e worker com SMTP em loopback; sem conexão a SMTP/Firebase/DB remotos', {
  skip: !process.env.PGLITE_MODULE_PATH && 'Defina PGLITE_MODULE_PATH para o motor PostgreSQL local em memória.',
}, async t => {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH));
  const db = new PGlite();
  t.after(() => db.close());
  const schema = await readFile('api/db/schema.sql','utf8');
  for (const table of ['job_titles','users','reminders','notifications_log','audit_log','cron_status']) {
    await db.exec(schema.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\n\\);`))[0]);
  }
  await db.exec(`INSERT INTO job_titles(id,name) VALUES('${job}','Análise');
    INSERT INTO users(uid,name,email) SELECT n,n,n || '@example.invalid'
      FROM unnest(ARRAY['admin','ana','bia','caio','dora','eva','fora','incerto','mudou']) n;
    UPDATE users SET job_title_id='${job}' WHERE uid IN ('ana','bia','caio','dora','eva','mudou');
    UPDATE users SET permissions='{"accountDisabled":true}' WHERE uid='dora';
    UPDATE users SET firebase_enable_pending=true WHERE uid='eva';
    INSERT INTO reminders(title,trigger_day) VALUES('Mensal',31);
    ALTER TABLE reminders DROP COLUMN once_email_preset, DROP CONSTRAINT reminders_schedule_check, DROP COLUMN scheduled_at,
      DROP COLUMN once_state,DROP COLUMN request_hash,DROP COLUMN request_key,DROP COLUMN once_snapshot,
      ALTER COLUMN trigger_day SET NOT NULL;`);
  await db.exec(await readFile('api/db/migrations/044_one_time_notifications.sql', 'utf8'));
  await db.exec(await readFile('api/db/migrations/045_reminder_email_presets.sql', 'utf8'));
  const pool = { query: (s,a) => db.query(s,a), connect: async () => ({ query: (s,a) => db.query(s,a), release() {} }) };
  const inject = (p, value) => { const id = require.resolve(p); require.cache[id] = { id, filename:id, loaded:true, exports:value }; };
  inject('./db', pool);
  inject('./middleware/auth', {
    authMiddleware(req,res,next) {
      const uid=req.get('test-user') || 'fora';
      req.user = {uid, role: uid==='admin' ? 'admin' : 'viewer', permissions: {manageReminders:uid==='admin'}};
      next();
    },
    can: (user, perm) => user.uid === 'admin' && perm === 'manageReminders',
  });
  // mayViewAll uses the real policy with the same synthetic identity.
  const express = require('express'), app = express();
  app.use(express.json());
  const router = require('./routes/reminders');
  app.use('/r',router);
  const http = require('supertest')(app);
  const post = (path, payload, user='admin') => http.post(`/r${path}`).set('test-user',user).send(payload);
  const preview = async b => (await post('/once/preview',b).expect(200)).body;
  const make = async b => {
    const p = await preview(b), data = {...b, confirmation:p.confirmation, request_key:randomUUID()};
    return { data, id: (await post('/once',data).expect(201)).body.id, p };
  };
  process.env.ONE_TIME_NOTIFICATIONS_ENABLED='true';
  process.env.PORTAL_PUBLIC_URL='http://127.0.0.1:8080';
  t.after(() => { delete process.env.ONE_TIME_NOTIFICATIONS_ENABLED; delete process.env.PORTAL_PUBLIC_URL; });
  const { runOneTime } = require('../cron/one-time-reminders');
  const { sendEmail } = require('../cron/sendEmail');
  const smtp = await localSmtp(t);
  const env = { SMTP_ADDRESS: '127.0.0.1', SMTP_PORT: String(smtp.port),
    SMTP_USERNAME: 'fixture', SMTP_PASSWORD:'fixture-password', MAILER_SENDER_EMAIL:'teste@example.invalid' };
  const captured = [];
  const run = (limit=100, send=async msg => {
    captured.push(msg);
    const info = await sendEmail(msg,env);
    if (msg.to === 'incerto@example.invalid') throw Object.assign(new Error('timeout'),{code:'ETIMEDOUT'});
    return info;
  }) => runOneTime({database:pool,send,limit});
  await post('/once/preview',body,'fora').expect(403);
  await http.get('/r/once/options?q=An').set('test-user','admin').expect(200).expect(res => {
    assert.ok(res.body.jobs.some(j => j.id === job)); assert.ok(res.body.users.some(u => u.uid === 'ana'));
  });
  await post('/once/preview',{...body,when:'scheduled',local_time:'2020-01-01T00:00'}).expect(400);
  const future = {...body,when:'scheduled',local_time:'2099-04-18T23:45'};
  const scheduled = await make(future); assert.equal(scheduled.p.scheduled_at,'2099-04-19T02:45:00.000Z');
  await run(); assert.equal(captured.length,0);
  await post(`/${scheduled.id}/cancel`,{},'fora').expect(403);
  await post(`/${scheduled.id}/cancel`,{}).expect(200);
  await http.get(`/r/${scheduled.id}`).set('test-user','admin').expect(200);
  await http.get(`/r/${scheduled.id}`).set('test-user','ana').expect(404);
  const p = await preview(body);
  assert.deepEqual(p.recipients.map(r => r.uid),['ana','bia','caio','mudou']);
  await db.exec(`UPDATE users SET job_title_id='${job}' WHERE uid='fora'`);
  await post('/once',{...body,confirmation:p.confirmation,request_key:randomUUID()}).expect(409);
  await db.exec("UPDATE users SET job_title_id=NULL WHERE uid='fora'");
  const now = await make({...body,user_uids:['ana','incerto']});
  await db.exec(`UPDATE users SET job_title_id='${job}' WHERE uid='fora';
    UPDATE users SET job_title_id=NULL WHERE uid='caio';
    UPDATE users SET email='outro@example.invalid' WHERE uid='mudou';`);
  const replay = await post('/once',now.data).expect(200); assert.equal(replay.body.id,now.id);
  await post('/once',{...now.data,title:'Outro'}).expect(409);
  await http.delete(`/r/${now.id}`).set('test-user','admin').expect(404);
  await http.get(`/r/${now.id}`).set('test-user','fora').expect(404);
  await http.get(`/r/${now.id}`).set('test-user','caio').expect(404);
  await http.get(`/r/${now.id}`).set('test-user','mudou').expect(404);
  const detail = (await http.get(`/r/${now.id}`).set('test-user','ana').expect(200)).body;
  assert.ok(!('once_snapshot' in detail) && !('target_users' in detail) && !('request_key' in detail));
  for (const path of ['/r','/r/upcoming?days=7']) {
    const result = await http.get(path).set('test-user','fora').expect(200);
    assert.ok(!result.body.some(row => row.id===now.id || row.id===scheduled.id));
  }
  process.env.ONE_TIME_NOTIFICATIONS_ENABLED='false';
  assert.deepEqual(await run(),{paused:true});
  await post('/once/preview',body).expect(503);
  process.env.ONE_TIME_NOTIFICATIONS_ENABLED='true';
  await run(1);
  await post(`/${now.id}/cancel`,{}).expect(409);
  await run(); await run();
  assert.deepEqual(captured.map(m=>m.to).sort(),['ana@example.invalid','bia@example.invalid','incerto@example.invalid']);
  assert.deepEqual(smtp.messages.flatMap(m=>m.envelope.to).sort(),captured.map(m=>m.to).sort());
  assert.ok(captured.every(m=>m.text.includes(now.id) && m.subject===body.title));
  const history = await db.query(`SELECT user_uid,status,last_error,attempt_count FROM notifications_log WHERE reminder_id=$1
    ORDER BY user_uid`,[now.id]);
  assert.deepEqual(history.rows.map(r=>[r.user_uid,r.status,r.attempt_count]),[
    ['ana','sent',1],['bia','sent',1],['caio','skipped',0],['incerto','failed',1],['mudou','skipped',0],
  ]);
  assert.equal(history.rows.find(r=>r.user_uid==='incerto').last_error,'delivery_unknown_not_retried');
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM reminders WHERE title='Mensal' AND trigger_day=31")).rows[0].n,1);
  // Simulate losing the DB acknowledgement after SMTP accepted. The committed
  // sending claim survives; a fresh worker can only mark the result unknown.
  const lost = await make({...body,job_title_ids:[]});
  let offered = 0;
  const broken = {connect: async () => ({release(){},query:(s,a)=>{
    if (s.includes("sent_at=CASE")) throw new Error('connection lost after send');
    return db.query(s,a);
  }})};
  await assert.rejects(runOneTime({database:broken,send:async m=>{offered++; return {accepted:[m.to]};}}),/connection lost/);
  // PGlite is single-session; model pg dropping the failed client's session locks.
  await db.exec('SELECT pg_advisory_unlock_all()');
  await run(100,async()=>{offered++;}); assert.equal(offered,1);
  assert.equal((await db.query('SELECT status,last_error FROM notifications_log WHERE reminder_id=$1',[lost.id])).rows[0].last_error,
    'delivery_unknown_not_retried');
  // PGlite has one physical session. Only the second session's advisory-lock
  // denial is doubled; the competing cancel and all ledger decisions use SQL.
  const race = await make({...body,job_title_ids:[]});
  let attempted = 0;
  const busyPool = { connect: async () => ({ release() {}, query(sql,args) {
    assert.match(sql, /pg_try_advisory_lock/); assert.deepEqual(args,[7193044]); return {rows:[{locked:false}]};
  } }) };
  await run(100,async msg => {
    attempted++;
    assert.equal((await runOneTime({database:busyPool,send:()=>assert.fail('second worker sent')})).busy,true);
    await post(`/${race.id}/cancel`,{}).expect(409);
    return sendEmail(msg,env);
  });
  assert.equal(attempted,1); assert.equal(smtp.messages.length,4);
  // Advance only the synthetic scheduled row rather than sleeping/changing the host clock.
  const later = await make({...future,user_uids:['bia'],job_title_ids:[]});
  await run(); assert.equal(smtp.messages.length,4);
  await db.query("UPDATE reminders SET scheduled_at=now()-INTERVAL '1 minute' WHERE id=$1",[later.id]);
  await run(); await run();
  assert.equal(smtp.messages.length,5);
  assert.deepEqual(smtp.messages[4].envelope.to,['bia@example.invalid']);
  const base = {...body,job_title_ids:[],user_uids:['ana'],request_key:randomUUID(),template:'announcement',
    title:'Encontro & equipe',description:'Material local: 2 < 3.\nSegunda linha.\n\nFim.'};
  await post('/once/preview',base).expect(409);
  process.env.ONE_TIME_EMAIL_PRESETS_ENABLED='true';
  t.after(()=>{delete process.env.ONE_TIME_EMAIL_PRESETS_ENABLED;});
  await post('/once/preview',{...base,template:'deadline',action_time:'2020-01-01T12:00'}).expect(400);
  await post('/once/preview',{...base,...future,template:'deadline',action_time:future.local_time}).expect(400);
  for (const template of ['announcement','opportunities','deadline','plain']) {
    const b = {...base,template,request_key:randomUUID(),...(template==='deadline' && {
      when:'scheduled',local_time:future.local_time,action_time:'2099-04-19T16:30',
    })};
    const p = await preview(b), payload = {...b,confirmation:p.confirmation};
    await post('/once',{...payload,description:'Outro corpo'}).expect(409);
    if (template === 'announcement') await post('/once',{...payload,template:'opportunities'}).expect(409);
    if (template === 'deadline') await post('/once',{...payload,action_time:'2099-04-20T13:30'}).expect(409);
    const {body:{id}} = await post('/once',payload).expect(201);
    const destination = template==='opportunities' ? 'https://ownerinc.vagas.solides.com.br/' : `http://127.0.0.1:8080/reminders.html#reminder-${id}`;
    const {rows:[{once_email_preset}]} = await db.query('SELECT once_email_preset FROM reminders WHERE id=$1',[id]);
    assert.deepEqual(once_email_preset,{version:1,model:template,action_time:b.action_time || null,destination});
    if (template==='announcement') {
      for (const invalid of [{}, {...once_email_preset,version:2}, {...once_email_preset,model:'deadline'}]) {
        await assert.rejects(db.query('UPDATE reminders SET once_email_preset=$2 WHERE id=$1',[id,invalid]),{code:'23514'});
      }
      await assert.rejects(db.query('UPDATE reminders SET once_email_preset=$1 WHERE scheduled_at IS NULL',[once_email_preset]),{code:'23514'});
    }
    for (const [path,viewer] of [[`/${id}`,'ana'],[`/${id}`,'admin'],['','ana'],['?all=true','admin']]) {
      const {body:response} = await http.get(`/r${path}`).set('test-user',viewer).expect(200);
      const row = Array.isArray(response) ? response.find(r=>r.id===id) : response;
      assert.ok(row && !('once_email_preset' in row) && !('once_snapshot' in row) && !('request_hash' in row));
    }
    assert.ok(p.content.text.includes(destination));
    process.env.ONE_TIME_EMAIL_PRESETS_ENABLED='false';
    assert.equal((await post('/once',payload).expect(200)).body.id,id);
    await post('/once',{...payload,template:'plain',action_time:undefined,title:'Outro assunto'}).expect(409);
    const before = smtp.messages.length;
    // Once confirmed, the worker must not recalculate the destination from its environment.
    process.env.PORTAL_PUBLIC_URL='https://outro.example.invalid';
    if (template==='deadline') {
      await run(); assert.equal(smtp.messages.length,before);
      await db.query("UPDATE reminders SET scheduled_at=now()-INTERVAL '1 minute' WHERE id=$1",[id]);
    }
    await run(); await run();
    assert.equal(smtp.messages.length,before+1);
    await verifyMime(smtp.messages.at(-1).message,p);
    process.env.PORTAL_PUBLIC_URL='http://127.0.0.1:8080';
    process.env.ONE_TIME_EMAIL_PRESETS_ENABLED='true';
  }
  if (process.env.ONCE_BROWSER_CHECK === 'true') {
    app.use('/api/reminders',router);
    app.get('/api/users/me',(_req,res)=>res.json({uid:'admin',name:'Gestora de teste',role:'admin',
      ethics_accepted:true,permissions:{manageReminders:true}}));
    const nginx = await readFile('nginx/nginx.conf','utf8');
    const policy = nginx.match(/add_header Content-Security-Policy "([^"]+)"/)[1];
    app.use((_req,res,next)=>{ res.setHeader('Content-Security-Policy',policy); next(); });
    app.use(express.static(fileURLToPath(new URL('../../public/',import.meta.url))));
    const reviewed = await (await import('../helpers/once-browser.mjs')).exerciseOnceBrowser(app);
    const before = smtp.messages.length;
    await run(); await run();
    assert.equal(smtp.messages.length,before+3);
    await db.query("UPDATE reminders SET scheduled_at=now()-INTERVAL '1 minute' WHERE title=$1 AND once_state='pending'",[reviewed.find(p=>p.model==='deadline').content.subject]);
    await run(); await run();
    assert.equal(smtp.messages.length,before+4);
    for (const p of reviewed) {
      const message = smtp.messages.slice(before).find(m=>m.message.includes(`Subject: ${p.content.subject}\r\n`));
      assert.deepEqual(message.envelope.to,['ana@example.invalid']);
      await verifyMime(message.message,p);
      if (process.env.ONCE_VISUAL_OUTPUT) await writeFile(join(process.env.ONCE_VISUAL_OUTPUT,`${p.model}.eml`),message.message);
    }
  }
});
