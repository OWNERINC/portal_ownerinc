// Invoked only after test-migrations authenticates its disposable empty cluster.
// No connection strings, SMTP transport, service startup or standalone entry point.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { assertApprovedMigrationCluster, requireDisposableMigrationEnvironment } from './migration-test-guards.mjs';
const require = createRequire(import.meta.url);
const { draft, resolvePreview, enqueue } = require('../api/one-time-reminders');
const { runOneTime } = require('../cron/one-time-reminders');

export async function testOnceConcurrency(pool, template) {
  requireDisposableMigrationEnvironment();
  assert.equal(process.env.NODE_ENV, 'test');
  await assertApprovedMigrationCluster(pool);
  assert.equal((await pool.query('SELECT id FROM reminders WHERE scheduled_at IS NOT NULL LIMIT 1')).rowCount,0);
  const uid = `once-test-${randomUUID()}`;
  const key = randomUUID(), mailbox = `${uid}@example.invalid`;
  const asRole = role => ({
    async connect() {
      const client = await pool.connect();
      try { await client.query(`SET ROLE ${role}`); }
      catch (error) { client.release(true); throw error; }
      return { query: client.query.bind(client), release: () => client.release(true) };
    },
    async query(sql, args) {
      const client = await this.connect();
      try { return await client.query(sql,args); } finally { client.release(); }
    },
  });
  const api = asRole('portal_api'), cron = asRole('portal_cron');
  const original = process.env.ONE_TIME_NOTIFICATIONS_ENABLED;
  const priorPresets = process.env.ONE_TIME_EMAIL_PRESETS_ENABLED;
  const url = process.env.PORTAL_PUBLIC_URL;
  try {
    process.env.ONE_TIME_NOTIFICATIONS_ENABLED='true';
    process.env.ONE_TIME_EMAIL_PRESETS_ENABLED=template ? 'true' : 'false';
    process.env.PORTAL_PUBLIC_URL='https://fixture.invalid';
    await pool.query('INSERT INTO users(uid,email,name) VALUES ($1,$2,$1)', [uid, mailbox]);
    const data = draft({ title:'Fixture',when:'now',user_uids:[uid],job_title_ids:[],
      ...(template && {template,request_key:key}) },false);
    const { confirmation } = await resolvePreview(api,uid,data);
    const req = { user:{uid}, id:key, body:{request_key:key,confirmation} };
    const results = await Promise.all([enqueue(api,req,data),enqueue(api,req,data)]);
    assert.equal(results[0].id,results[1].id);
    assert.equal(results.filter(row=>row.replay).length,1);
    if (template) for (const role of [api,cron]) {
      await assert.rejects(role.query('UPDATE reminders SET once_email_preset=NULL WHERE id=$1',[results[0].id]),
        {code:'42501'},'the runtime role must not rewrite a confirmed snapshot');
    }
    const captured = [];
    const send = async msg => {
      assert.equal(msg.to,mailbox); captured.push(msg.to);
      if (template) { assert.match(msg.html,/Ler comunicado/); assert.equal(msg.attachments.length,1); }
      else assert.equal(msg.html,undefined);
      // A second real DB session competes while SMTP is outstanding.
      assert.deepEqual(await runOneTime({database:cron,send:()=>assert.fail('duplicate claim')}),{busy:true});
      const cancel = await api.query(`UPDATE reminders SET once_state='cancelled',active=false
        WHERE id=$1 AND once_state='pending'`,[results[0].id]);
      assert.equal(cancel.rowCount,0);
      return {accepted:[msg.to]};
    };
    await runOneTime({database:cron,send}); await runOneTime({database:cron,send});
    assert.deepEqual(captured,[mailbox]);
    assert.deepEqual((await pool.query(`SELECT status,attempt_count FROM notifications_log WHERE user_uid=$1`,[uid])).rows,
      [{status:'sent',attempt_count:1}]);
    console.log('One-time notification: concurrent request replay, second worker denial, cancel-after-claim and single capture: PASS');
  } finally {
    if (original === undefined) delete process.env.ONE_TIME_NOTIFICATIONS_ENABLED; else process.env.ONE_TIME_NOTIFICATIONS_ENABLED=original;
    if (priorPresets === undefined) delete process.env.ONE_TIME_EMAIL_PRESETS_ENABLED; else process.env.ONE_TIME_EMAIL_PRESETS_ENABLED=priorPresets;
    if (url === undefined) delete process.env.PORTAL_PUBLIC_URL; else process.env.PORTAL_PUBLIC_URL=url;
    await pool.query('DELETE FROM notifications_log WHERE user_uid=$1',[uid]);
    await pool.query('DELETE FROM audit_log WHERE request_id=$1 AND actor_uid=$2',[key,uid]);
    await pool.query('DELETE FROM reminders WHERE request_key=$1 AND created_by=$2',[key,uid]);
    await pool.query('DELETE FROM users WHERE uid=$1',[uid]);
  }
}
