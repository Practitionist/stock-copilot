/**
 * Puts distance between the app and a local Postgres, and counts what it costs.
 *
 *   node scripts/dev/slow-db.mjs --delay 220 --port 55432 --target localhost:5432
 *   DATABASE_URL=postgresql://cai:cai@localhost:55432/<database> npm run dev
 *
 * Every trip to the database and back then takes --delay milliseconds, as it does when the functions and the
 * database are on different continents. The port above --port answers over HTTP:
 *   /reset          start counting again
 *   /delay?ms=0     change the delay, for example while the dev server compiles pages
 *   /stats          { trips, connections, bytes, statements }. `bytes` is what the database sent. `trips` leaves out opening connections; trips that ran side
 *                   by side are counted one by one, so compare the time taken with trips x delay to see what waits.
 * Local use only: it listens on 127.0.0.1 and refuses a target that is not this machine.
 */
import { createServer as createHttp } from 'node:http';
import { connect, createServer } from 'node:net';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { delay: { type: 'string', default: '220' }, port: { type: 'string', default: '55432' }, target: { type: 'string', default: 'localhost:5432' } } });
const [host, targetPort] = values.target.split(':');
if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('The target must be on this machine.');
let delay = Number(values.delay);
const nothing = () => ({ trips: 0, connections: 0, bytes: 0, statements: [] });
let stats = nothing();

/** Passes chunks on after half the delay, in order. */
function late(write) {
  let last = Promise.resolve();
  return (chunk) => {
    const due = Date.now() + delay / 2;
    last = last.then(async () => { const wait = due - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); write(chunk); });
  };
}

/** Reads whole messages from the client, for the text of each statement. */
function statementReader(onStatement) {
  let rest = Buffer.alloc(0);
  let started = false;
  return (chunk) => {
    rest = Buffer.concat([rest, chunk]);
    for (;;) {
      const head = started ? 1 : 0; // the first message has no type byte
      if (rest.length < head + 4) return;
      const size = head + rest.readUInt32BE(head);
      if (rest.length < size) return;
      const type = started ? String.fromCharCode(rest[0]) : '';
      const body = rest.subarray(head + 4, size);
      started = true;
      if (type === 'Q') onStatement(body.toString('utf8', 0, body.length - 1));
      if (type === 'P') { const from = body.indexOf(0) + 1; onStatement(body.toString('utf8', from, body.indexOf(0, from))); }
      rest = rest.subarray(size);
    }
  };
}

createServer({ noDelay: true }, (client) => {
  stats.connections += 1;
  const server = connect({ host, port: Number(targetPort), noDelay: true });
  let ready = false, waiting = true;
  const read = statementReader((sql) => stats.statements.push(sql.replace(/\s+/g, ' ').slice(0, 200)));
  const toServer = late((c) => { if (!server.destroyed) server.write(c); });
  const toClient = late((c) => { if (!client.destroyed) client.write(c); });
  client.on('data', (c) => { read(c); if (ready && waiting) { stats.trips += 1; waiting = false; } toServer(c); });
  server.on('data', (c) => {
    stats.bytes += c.length;
    // "Z" with a length of 5 ends a reply: the client may ask the next thing.
    if (c.length >= 6 && c[c.length - 6] === 0x5a) { ready = true; waiting = true; }
    toClient(c);
  });
  client.on('close', () => server.destroy()); server.on('close', () => client.destroy());
  client.on('error', () => server.destroy()); server.on('error', () => client.destroy());
}).listen(Number(values.port), '127.0.0.1');

createHttp((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/reset') stats = nothing();
  if (url.pathname === '/delay') delay = Number(url.searchParams.get('ms'));
  res.setHeader('content-type', 'application/json').end(JSON.stringify({ delay, ...stats }));
}).listen(Number(values.port) + 1, '127.0.0.1');
console.log(`Postgres at ${values.target} is ${delay} ms away on port ${values.port}; counts on ${Number(values.port) + 1}`);
