// V1 is also copied into the cron image. Keep this version for queued snapshots.
const logo = require('node:fs').readFileSync(require('node:path').join(__dirname, 'logo-conecta.png'));
const cid = 'logo-conecta-v1@conecta';
const careers = 'https://ownerinc.vagas.solides.com.br/';
const models = {
  announcement: ['#E8E6EB', 'Comunicado interno', 'Ler comunicado'],
  opportunities: ['#2A275E', 'Carreiras', 'Ver vagas abertas'],
  deadline: ['#F6EDDA', 'Lembrete', 'Ver aviso'],
};
const escape = value => value.replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);

function trustedScheme(url) {
  const local = process.env.NODE_ENV !== 'production' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  return !url.username && !url.password && (url.protocol === 'https:' || (local && url.protocol === 'http:'));
}

function detailDestination(id) {
  const base = new URL(process.env.PORTAL_PUBLIC_URL || 'https://portal.ownerinc.com.br');
  if (!trustedScheme(base) || base.search || base.hash) throw new Error('Invalid PORTAL_PUBLIC_URL');
  return `${base.origin}/reminders.html#reminder-${id}`;
}

function makeSnapshot(data, id) {
  return { version: 1, model: data.template, action_time: data.action_time || null,
    destination: data.template === 'opportunities' ? careers : detailDestination(id) };
}

function renderEmail({id,title,description}, snapshot, preview = false) {
  const {version, model, action_time, destination} = snapshot;
  if (version !== 1) throw new Error('Unknown email snapshot version');
  const url = new URL(destination);
  if (!trustedScheme(url) || (model === 'opportunities' ? destination !== careers :
    destination !== `${url.origin}/reminders.html#reminder-${id}`)) throw new Error('Invalid email destination');
  const body = (description || title).replace(/\r\n?/g, '\n');
  if (model === 'plain') return {subject:title, text:`${body}\n\nVer no Conecta: ${destination}`};
  const [hero, signature, cta] = models[model];
  const deadline = action_time && `${action_time.slice(8,10)}/${action_time.slice(5,7)}/${action_time.slice(0,4)} às ${action_time.slice(11)}`;
  const paragraphs = body.split(/\n[ \t]*\n/).map(p => `<p class="gap" style="margin:0 0 26px">${escape(p).replace(/\n/g,'<br>')}</p>`).join('');
  const src = preview ? `data:image/png;base64,${logo.toString('base64')}` : `cid:${cid}`;
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@media(max-width:520px){.head{padding:28px!important}.logo{width:170px!important}.hero{padding:34px 28px!important}.hero h1{font-size:34px!important;margin-top:18px!important}.body{padding:32px 28px 38px!important;font-size:16px!important}.gap{margin-bottom:22px!important}.date{font-size:17px!important}.foot{padding:21px 28px!important}}</style></head>
<body style="margin:0;background:#F7F6F2;font-family:Manrope,Arial,Helvetica,sans-serif;color:#2A275E">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#FFFEFB" style="max-width:600px;table-layout:fixed;text-align:left;overflow-wrap:anywhere">
<tr><td class="head" style="padding:32px 48px"><img class="logo" width="196" style="display:block;width:196px;max-width:100%;height:auto" src="${src}" alt="Conecta Ownerinc"></td></tr>
<tr><td class="hero" bgcolor="${hero}" style="padding:40px 48px"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td width="42" height="4" bgcolor="#E84F1C" style="font-size:1px;line-height:4px">&nbsp;</td></tr></table>
<h1 style="margin:20px 0 0;font-size:46px;line-height:1.1;letter-spacing:-.03em;color:${model === 'opportunities' ? '#FFFEFB' : '#2A275E'}">${escape(title)}</h1></td></tr>
<tr><td class="body" style="padding:40px 48px 48px;font-size:18px;line-height:1.58"><p class="gap" style="margin:0 0 26px;font-size:17px;line-height:1.4;font-weight:bold">Olá!</p>${paragraphs}
${deadline ? `<div class="gap" style="margin:0 0 26px;padding:12px 16px;background:#F7F6F2"><div style="font-size:13px;color:#535754">Prazo da ação</div><strong class="date" style="font-size:19px">${escape(deadline)}</strong></div>` : ''}
<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#2A275E" style="border-radius:8px;mso-padding-alt:13px 22px">
<a href="${escape(destination)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 22px;color:#FFFEFB;font-size:16px;font-weight:bold;text-decoration:none">${cta}</a></td></tr></table></td></tr>
<tr><td class="foot" style="border-top:1px solid #E1E2DD;padding:24px 48px;font-size:13px;color:#535754">Conecta Ownerinc &nbsp;·&nbsp; ${signature}</td></tr>
</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  const text = [title, 'Olá!', body, deadline && `Prazo da ação: ${deadline}`, `${cta}: ${destination}`, `Conecta Ownerinc · ${signature}`].filter(Boolean).join('\n\n');
  return {subject:title, text, html, ...(!preview && {attachments:[{
    filename:'logo-conecta.png', content:logo, contentType:'image/png', contentDisposition:'inline', cid,
  }]})};
}
module.exports = { makeSnapshot, renderEmail, models };
