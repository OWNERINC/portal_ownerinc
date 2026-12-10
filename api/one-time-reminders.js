const { createHash } = require('node:crypto');
const { firebaseUid, text, uuid, validBody, withAudit } = require('./route-utils');
const { literalSubstring } = require('./admin-list-filters');
const { makeSnapshot, renderEmail, models } = require('./once-email');

const LIMIT = 500;
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (status, message) => { throw Object.assign(new Error(message), { onceStatus: status }); };
const ids = check => values => Array.isArray(values) && values.length <= LIMIT && values.every(check);
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
// No display-name, list, group or separator syntax accepted by the SMTP transport.
const eligible = `COALESCE(u.permissions->>'accountDisabled','') <> 'true'
  AND NOT u.firebase_enable_pending
  AND u.email ~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z0-9-]+$'`;
const lookup = `FROM users u LEFT JOIN job_titles j ON j.id=u.job_title_id AND j.active`;
const columns = 'u.uid, u.name, u.email, j.id AS job_id, j.name AS job_title';
const display = ({ uid, name, email, job_title }) => ({ uid, name, email, job_title });
const zoned = `($1::timestamp AT TIME ZONE 'America/Sao_Paulo')`;
const civilMinute = v => {
  if (typeof v !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return false;
  const dt = new Date(`${v}:00Z`);
  return Number.isFinite(+dt) && dt.toISOString().slice(0, 16) === v;
};

// Text fields are never HTML or CTA targets. Do not pass dangerous URI-like
// strings through to mail clients that automatically recognize links.
function safeCopy(value) {
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|<\/?[a-z][\w:-]*(?:\s|\/?>)|<!--|(?:^|[\s(<])(?:\/\/|\\\\)/i.test(value)) return false;
  for (const [token] of value.matchAll(/\b[a-z][\w+.-]*:[^\s<>]+/gi)) {
    try {
      const u = new URL(token);
      if (!/^https:\/\/[^/]/i.test(token) || u.protocol !== 'https:' || u.username || u.password || token.includes('\\')) return false;
    } catch { return false; }
  }
  return true;
}

function draft(body, submit) {
  const schema = {
    title: text(200, true), description: text(5000),
    when: v => v === 'now' || v === 'scheduled',
    local_time: v => v === undefined || civilMinute(v),
    action_time: v => v === undefined || civilMinute(v),
    template: v => v === undefined || v === 'plain' || (typeof v === 'string' && Object.hasOwn(models, v)),
    user_uids: ids(firebaseUid), job_title_ids: ids(uuid),
    ...(submit ? { confirmation: digest, request_key: uuid } : { request_key: v => v === undefined || uuid(v) }),
  };
  if (!validBody(body, schema, ['title','when','user_uids','job_title_ids'])
    || (body.when === 'scheduled') !== !!body.local_time
    || (body.template === 'deadline') !== !!body.action_time
    || (!submit && !!body.template !== !!body.request_key)
    || (!body.user_uids.length && !body.job_title_ids.length)
    || Object.keys(body).some(k => !Object.hasOwn(schema, k))) {
    fail(400, 'Revise os campos e selecione ao menos uma pessoa ou cargo.');
  }
  if (body.template && (/[\r\n]/.test(body.title) || !safeCopy(body.title) || !safeCopy(body.description || ''))) {
    fail(400, 'Use texto sem marcação HTML e apenas endereços HTTPS sem credenciais.');
  }
  return {
    title: body.title.trim(), description: (body.description || '').trim(),
    when: body.when, local_time: body.local_time || null,
    user_uids: [...new Set(body.user_uids)].sort(),
    job_title_ids: [...new Set(body.job_title_ids.map(id => id.toLowerCase()))].sort(),
    ...(body.template && {template:body.template, action_time:body.action_time || null, request_key:body.request_key.toLowerCase()}),
  };
}

async function resolvePreview(db, actor, data) {
  let scheduled_at = null;
  if (data.local_time) {
    const { rows: [time] } = await db.query(`SELECT ${zoned} AS instant
      WHERE ${zoned} > clock_timestamp()
        AND (${zoned} AT TIME ZONE 'America/Sao_Paulo') = $1::timestamp
        AND ((${zoned} - INTERVAL '1 hour') AT TIME ZONE 'America/Sao_Paulo') <> $1::timestamp`, [data.local_time]);
    if (!time) fail(400, 'Escolha uma data e hora futura válida em São Paulo.');
    scheduled_at = time.instant.toISOString();
  }
  if (data.action_time) {
    const {rows} = await db.query(`SELECT 1 WHERE ${zoned} > COALESCE($2::timestamptz,clock_timestamp())
      AND (${zoned} AT TIME ZONE 'America/Sao_Paulo') = $1::timestamp
      AND ((${zoned} - INTERVAL '1 hour') AT TIME ZONE 'America/Sao_Paulo') <> $1::timestamp`, [data.action_time,scheduled_at]);
    if (!rows.length) fail(400, 'O prazo da ação deve ser posterior ao envio.');
  }
  const { rows } = await db.query(`SELECT ${columns} ${lookup}
    WHERE ${eligible} AND (u.uid=ANY($1::text[]) OR j.id=ANY($2::uuid[]))
    ORDER BY u.uid COLLATE "C" LIMIT 501`, [data.user_uids, data.job_title_ids]);
  if (!rows.length || rows.length > LIMIT) fail(409, 'Selecione de 1 a 500 destinatários elegíveis.');
  const direct = new Set(data.user_uids);
  const snapshot = Object.fromEntries(rows.map(r => [r.uid, {
    mailbox: hash(r.email.toLowerCase()), job: direct.has(r.uid) ? null : r.job_id,
  }]));
  const recipients = rows.map(display);
  const inputs = [actor, data, scheduled_at, recipients, snapshot];
  if (!data.template) return {recipients, scheduled_at, snapshot, confirmation:hash(JSON.stringify(inputs))};
  // Stable per actor/key, without reserving a row or trusting a client-supplied reminder ID.
  const hex = hash(JSON.stringify(['once-email-v1', actor, data.request_key]));
  const id = `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
  const email = makeSnapshot(data, id);
  const content = renderEmail({...data,id}, email, true);
  return {recipients, scheduled_at, snapshot, id, email, content,
    confirmation:hash(JSON.stringify([...inputs, email, content]))};
}

async function enqueue(pool, req, data) {
  const { request_key, confirmation } = req.body;
  const actor = req.user.uid;
  const fingerprint = hash(JSON.stringify([data, confirmation]));
  return withAudit(pool, req, 'reminder.once.confirm', 'reminder', async db => {
    // Serialize the same operation, including after an ambiguous client timeout.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`once:${actor}:${request_key.toLowerCase()}`]);
    const { rows: [prior] } = await db.query(
      'SELECT id, scheduled_at, once_state, request_hash FROM reminders WHERE created_by=$1 AND request_key=$2',
      [actor, request_key]);
    if (prior) {
      if (prior.request_hash !== fingerprint) fail(409, 'A chave já identifica outra confirmação.');
      return { id: prior.id, scheduled_at: prior.scheduled_at, once_state: prior.once_state, replay: true };
    }
    requirePresetsEnabled(data);
    const preview = await resolvePreview(db, actor, data);
    if (preview.confirmation !== confirmation) fail(409, 'A prévia mudou. Revise a audiência e o horário novamente.');
    const { rows: [row] } = await db.query(`INSERT INTO reminders
      (title,description,target_users,created_by,scheduled_at,once_state,once_snapshot,request_key,request_hash,id)
      VALUES ($1,$2,$3::jsonb,$4,COALESCE($5::timestamptz,clock_timestamp()),'pending',$6::jsonb,$7,$8,COALESCE($9::uuid,gen_random_uuid()))
      RETURNING id, scheduled_at, once_state`, [data.title, data.description,
      JSON.stringify(preview.recipients.map(r => r.uid)), actor, preview.scheduled_at,
      JSON.stringify(preview.snapshot), request_key, fingerprint, preview.id || null]);
    if (preview.email) {
      const {version,model,action_time,destination} = preview.email;
      await db.query(`INSERT INTO reminder_email_presets(reminder_id,version,model,action_time,destination)
        VALUES($1,$2,$3,$4,$5)`, [row.id,version,model,action_time,destination]);
    }
    return row;
  }, { targetId: row => row.id, details: row => ({ replay: !!row.replay }) });
}

const presetsEnabled = () => process.env.ONE_TIME_EMAIL_PRESETS_ENABLED === 'true';
function requirePresetsEnabled(data) {
  if (data.template && !presetsEnabled()) fail(409, 'Modelos indisponíveis. Atualize a página para usar texto simples.');
}

function registerOneTimeRoutes(router, { pool, authMiddleware, can, forbidden }) {
  const manager = (method, path, operation, allowPaused = false) => router[method](path, authMiddleware, async (req, res, next) => {
    if (!can(req.user, 'manageReminders')) return forbidden(req, res);
    try {
      if (!allowPaused && process.env.ONE_TIME_NOTIFICATIONS_ENABLED !== 'true') fail(503, 'Os envios únicos estão pausados.');
      await operation(req, res);
    } catch (e) {
      if (e.onceStatus) return res.status(e.onceStatus).json({ error: e.message, requestId: req.id });
      next(e);
    }
  });
  manager('get', '/once/status', async (_req, res) => {
    res.json({ enabled: process.env.ONE_TIME_NOTIFICATIONS_ENABLED === 'true', presets:presetsEnabled() });
  }, true);
  manager('get', '/once/options', async (req, res) => {
    const q = req.query.q;
    if (Object.keys(req.query).length !== 1 || !text(120,true)(q)) fail(400, 'Informe um nome ou cargo.');
    const search = [literalSubstring(q)];
    const [{rows: users}, {rows: jobs}] = await Promise.all([
      pool.query(`SELECT ${columns} ${lookup} WHERE ${eligible} AND u.name ILIKE $1
        ORDER BY lower(u.name), u.uid LIMIT 25`, search),
      pool.query('SELECT id,name FROM job_titles WHERE active AND name ILIKE $1 ORDER BY lower(name),id LIMIT 25', search),
    ]);
    res.json({ users: users.map(display), jobs });
  });
  manager('post', '/once/preview', async (req, res) => {
    const data = draft(req.body, false);
    requirePresetsEnabled(data);
    const {recipients,scheduled_at,confirmation,content,email} = await resolvePreview(pool, req.user.uid, data);
    res.json({recipients,scheduled_at,confirmation,content,destination:content?.html ? email.destination : undefined});
  });
  manager('post', '/once', async (req, res) => {
    const result = await enqueue(pool, req, draft(req.body, true));
    res.status(result.replay ? 200 : 201).json(result);
  });
  manager('post', '/:id/cancel', async (req, res) => {
    if (!uuid(req.params.id)) fail(400, 'Identificador inválido.');
    const row = await withAudit(pool, req, 'reminder.once.cancel', 'reminder', async db =>
      (await db.query(`UPDATE reminders SET once_state='cancelled',active=false,updated_at=now()
        WHERE id=$1 AND once_state='pending' RETURNING id,once_state`, [req.params.id])).rows[0],
    { targetId: req.params.id });
    if (!row) fail(409, 'Somente um envio único ainda pendente pode ser cancelado.');
    res.json(row);
  }, true);
}

module.exports = { registerOneTimeRoutes, draft, resolvePreview, enqueue };
