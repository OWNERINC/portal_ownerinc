const { getMailTransport } = require('./mailTransport');

async function sendEmail({ to, subject, text, html, attachments }, env = process.env) {
  const result = await getMailTransport(env).sendMail({ to, from: env.MAILER_SENDER_EMAIL, subject, text,
    ...(html && { html, attachments, disableFileAccess:true, disableUrlAccess:true }) });
  return result;
}

module.exports = { sendEmail };
