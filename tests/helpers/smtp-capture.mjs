import { createServer } from 'node:net';

export async function localSmtp(t) {
  const messages = [];
  const sockets = new Set();
  let rejection = null;
  const server = createServer(socket => {
    sockets.add(socket);
    socket.setEncoding('utf8');
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    let buffer = '';
    let data = null;
    let authenticated = false;
    let envelope;
    const reply = line => socket.write(`${line}\r\n`);
    reply('220 fixture.example.test ESMTP');
    socket.on('data', chunk => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line === '.') {
            messages.push({ envelope, message: data.join('\r\n') });
            data = null;
            reply('250 2.0.0 fixture accepted');
          } else {
            data.push(line.replace(/^\.\./, '.'));
          }
        } else if (/^(EHLO|HELO) /.test(line)) {
          reply('250-fixture.example.test\r\n250 AUTH PLAIN');
        } else if (line.startsWith('AUTH PLAIN ')) {
          authenticated = Buffer.from(line.slice(11), 'base64').toString() === '\0fixture\0fixture-password';
          reply(authenticated ? '235 2.7.0 fixture authenticated' : '535 5.7.8 fixture auth rejected');
        } else if (line.startsWith('MAIL FROM:')) {
          envelope = { from: line.match(/<([^>]+)>/)[1], to: [] };
          reply(authenticated ? '250 2.1.0 sender accepted' : '530 5.7.0 authentication required');
        } else if (line.startsWith('RCPT TO:')) {
          if (rejection) {
            reply(rejection);
          } else {
            envelope.to.push(line.match(/<([^>]+)>/)[1]);
            reply('250 2.1.5 recipient accepted');
          }
        } else if (line === 'DATA') {
          data = [];
          reply('354 End with a single dot');
        } else if (line === 'QUIT') {
          socket.end('221 2.0.0 closing\r\n');
        } else {
          reply('500 5.5.1 unsupported fixture command');
        }
      }
    });
  });
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { messages, port: server.address().port, rejectWith: value => { rejection = value; } };
}
