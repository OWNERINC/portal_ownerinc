const { createHash } = require('node:crypto');
const { classifySmtpResult, classifySmtpError } = require('./mailTransport');
const { reminderContentUrl } = require('./checkReminders');
const { sendEmail } = require('./sendEmail');
const pool = require('./db');
const { renderEmail } = require('../api/once-email');

// Independent of the daily schedule/retention locks. One session owns this
// stream across the committed claim, SMTP call, and acknowledgement.
const LOCK = 7193044;
async function transaction(db, fn) {
  await db.query('BEGIN');
  try {
    const result = await fn();
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function nextDecision(db) {
  return transaction(db, async () => {
    const { rows: [r] } = await db.query(`SELECT r.id,r.title,r.description,r.scheduled_at,r.once_state,to_jsonb(p) AS preset
      FROM reminders r LEFT JOIN reminder_email_presets p ON p.reminder_id=r.id
      WHERE active AND once_state IN ('pending','processing') AND scheduled_at <= now()
      ORDER BY scheduled_at,r.id LIMIT 1 FOR UPDATE OF r`);
    if (!r) return null;
    if (r.once_state === 'pending') {
      // Materialize once, under the same row lock as cancellation. Never
      // reconstruct this ledger from today's users during recovery or retention.
      await db.query(`INSERT INTO notifications_log(reminder_id,user_uid,scheduled_date,channel,status,attempt_count)
        SELECT r.id,u.uid,(r.scheduled_at AT TIME ZONE 'America/Sao_Paulo')::date,'email','pending',0
        FROM reminders r CROSS JOIN LATERAL jsonb_array_elements_text(r.target_users) t(uid)
        JOIN users u ON u.uid=t.uid WHERE r.id=$1`, [r.id]);
      await db.query("UPDATE reminders SET once_state='processing',updated_at=now() WHERE id=$1", [r.id]);
    }
    const { rows: [item] } = await db.query(`SELECT l.id,l.user_uid,r.once_snapshot->l.user_uid AS confirmed
      FROM notifications_log l JOIN reminders r ON l.reminder_id=r.id
      WHERE l.reminder_id=$1 AND l.status='pending' ORDER BY l.id LIMIT 1 FOR UPDATE OF l`, [r.id]);
    if (!item) {
      await db.query("UPDATE reminders SET once_state='completed',updated_at=now() WHERE id=$1", [r.id]);
      return { status: 'completed' };
    }
    const { rows: [u] } = await db.query(`SELECT u.email,u.name,u.firebase_enable_pending,
        u.permissions->>'accountDisabled' AS disabled,j.id AS job
      FROM users u LEFT JOIN job_titles j ON j.id=u.job_title_id AND j.active
      WHERE u.uid=$1 FOR UPDATE OF u`, [item.user_uid]);
    const verified = item.confirmed;
    const reason = !u ? 'recipient_removed' : u.disabled === 'true' ? 'recipient_disabled'
      : u.firebase_enable_pending ? 'recipient_enablement_pending'
      : !verified || (verified.job && verified.job !== u.job) ? 'recipient_not_in_audience'
      : createHash('sha256').update(u.email.toLowerCase()).digest('hex') !== verified.mailbox ? 'recipient_address_changed' : null;
    if (reason) {
      await db.query(`UPDATE notifications_log SET status='skipped',finished_at=now(),last_error=$2 WHERE id=$1`, [item.id,reason]);
      return { status: 'skipped' };
    }
    await db.query(`UPDATE notifications_log SET status='sending',claimed_at=now(),attempt_count=1 WHERE id=$1`, [item.id]);
    const content = r.preset ? renderEmail(r, r.preset) : {
      subject: r.title,
      text: `${r.description || r.title}\n\nVer no Conecta: ${reminderContentUrl(r.id)}`,
    };
    return { id: item.id, message: {to:u.email, ...content} };
  });
}

async function runOneTime({ database = pool, send = sendEmail, limit = 100 } = {}) {
  if (process.env.ONE_TIME_NOTIFICATIONS_ENABLED !== 'true') return { paused: true };
  const db = await database.connect();
  let locked = false, discard = false;
  try {
    ({ rows: [{ locked }] } = await db.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK]));
    if (!locked) return { busy: true };
    // A committed sending claim left by a prior session may have reached SMTP.
    // Never return it to pending, even if the acknowledgement was lost.
    await db.query(`UPDATE notifications_log l SET status='failed',finished_at=now(),
        last_error='delivery_unknown_not_retried'
      FROM reminders r WHERE l.reminder_id=r.id AND r.once_state='processing' AND l.status='sending'`);
    const counts = { completed: 0, skipped: 0, sent: 0, failed: 0 };
    for (let i = 0; i < limit; i++) {
      const item = await nextDecision(db);
      if (!item) break;
      if (!item.message) { counts[item.status]++; continue; }
      let result;
      try {
        const info = await send(item.message);
        result = classifySmtpResult(info, item.message.to);
        if (info?.accepted?.length && (result !== 'accepted' || info.accepted.length !== 1)) result = 'unknown';
      } catch (error) {
        result = classifySmtpError(error, item.message.to) === 'permanent' ? 'permanent' : 'unknown';
      }
      const status = result === 'accepted' ? 'sent' : 'failed';
      const reason = status === 'sent' ? null : result === 'unknown' ? 'delivery_unknown_not_retried' : 'smtp_not_accepted';
      await db.query(`UPDATE notifications_log SET status=$2,sent_at=CASE WHEN $2='sent' THEN now() END,
        finished_at=now(),last_error=$3 WHERE id=$1 AND status='sending'`, [item.id,status,reason]);
      counts[status]++;
    }
    return counts;
  } catch (error) {
    discard = true;
    throw error;
  } finally {
    if (locked && !discard) {
      try { await db.query('SELECT pg_advisory_unlock($1)', [LOCK]); } catch { discard = true; }
    }
    db.release(discard);
  }
}
module.exports = { runOneTime };
