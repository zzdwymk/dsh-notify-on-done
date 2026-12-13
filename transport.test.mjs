import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { createGzip } from 'node:zlib';
import { createRequire } from 'node:module';
import { apply, STREAM_PATH } from './index.js';

// With DSH_COMPRESSION_ANCHOR this loads the installed DSH compression package.
// Ordinary Node/CI still exercises a real gzip HTTP response using node:zlib.
let compression;
if (process.env.DSH_COMPRESSION_ANCHOR) {
  const require = createRequire(process.env.DSH_COMPRESSION_ANCHOR);
  compression = require('compression')({ level: 1, threshold: 1024 });
} else {
  compression = (_req, res, next) => {
    if (!/(?:^|,)\s*no-transform(?:,|$)/i.test(String(res.getHeader('Cache-Control')))) {
      const write = res.write.bind(res), end = res.end.bind(res);
      const gzip = createGzip({ level: 1 });
      res.setHeader('Content-Encoding', 'gzip');
      gzip.on('data', chunk => write(chunk));
      gzip.on('end', () => end());
      gzip.on('error', () => res.destroy());
      res.on('close', () => gzip.destroy());
      res.write = (...args) => gzip.write(...args);
      res.end = (...args) => gzip.end(...args);
    }
    next();
  };
}

const routes = new Map(), handlers = new Map(), disposers = [];
const ctx = {
  webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path); } },
  on(name, handler) { handlers.set(name, handler); },
  effect(fn) { const dispose = fn(); if (dispose) disposers.push(dispose); },
};
apply(ctx, {});
const server = http.createServer((req, res) => {
  (async () => {
    const response = await routes.get(STREAM_PATH).resource(new Request('http://localhost' + req.url), { principal: { kind: 'owner' } });
    res.statusCode = response.status;
    for (const [key, value] of response.headers) res.setHeader(key, value);
    if (req.url.startsWith('/compressed')) res.setHeader('Cache-Control', 'no-store');
    compression(req, res, () => {
      const stream = Readable.fromWeb(response.body);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    });
  })().catch(() => res.destroy());
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const read = async path => {
  const response = await fetch(origin + path, { headers: { 'Accept-Encoding': 'gzip' }, signal: AbortSignal.timeout(3000) });
  return { response, batch: await response.json() };
};
try {
  const initial = await read('/fixed');
  assert.equal(initial.response.headers.get('content-encoding'), null);
  assert.equal(initial.batch.type, 'batch');
  assert.deepEqual(initial.batch.notices, []);
  const session = { id: 'transport-test', header: {}, isOwnSeq: () => true };
  const publish = event => handlers.get('session/event')(session, event);
  publish({ type: 'turn/start', seq: 0, data: { turn: 1 } });
  publish({ type: 'assistant/message', seq: 1, data: { turn: 1, message: { role: 'assistant', content: [{ type: 'text', text: 'finished' }] } } });
  publish({ type: 'turn/end', seq: 2, time: 1, data: { turn: 1, reason: { kind: 'completed' } } });
  const query = '?generation=' + encodeURIComponent(initial.batch.generation) + '&cursor=' + initial.batch.cursor;
  const compressed = await read('/compressed' + query);
  assert.equal(compressed.response.headers.get('content-encoding'), 'gzip');
  assert.equal(compressed.batch.notices[0].sessionId, 'transport-test');
  const recovered = await read('/fixed' + query);
  assert.equal(recovered.batch.notices[0].deliveryCursor, compressed.batch.notices[0].deliveryCursor, 'retry retains exact same notice identity');
  const acknowledged = await read('/fixed?generation=' + encodeURIComponent(initial.batch.generation) + '&cursor=' + recovered.batch.cursor);
  assert.deepEqual(acknowledged.batch.notices, []);
  console.log('PASS: finite HTTP batches, actual gzip delivery, reconnect recovery and acknowledged cursor');
} finally {
  for (const dispose of disposers.reverse()) await dispose();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
