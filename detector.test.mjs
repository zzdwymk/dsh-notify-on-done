import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CompletionDetector } from './detector.js';
import { apply, STREAM_PATH, ICON_PATH } from './index.js';

const session = (header = {}) => ({ id: 'root', header, isOwnSeq: seq => seq >= 0 });
const start = (turn = 1, seq = 0) => ({ type: 'turn/start', seq, data: { turn } });
const assistant = (content, extra = {}, turn = 1, seq = 1) => ({
  type: 'assistant/message', seq,
  data: { turn, message: { role: 'assistant', content }, ...extra },
});
const end = (kind = 'completed', turn = 1, seq = 2) => ({
  type: 'turn/end', seq, time: 123, data: { turn, reason: { kind } },
});
const text = value => ({ type: 'text', text: value });
const tool = { type: 'tool-call', id: 'call', name: 'ask_user_question', arguments: '{}' };
const run = (events, header = {}) => {
  const detector = new CompletionDetector();
  return events.map(event => detector.observe(session(header), event)).filter(Boolean);
};

assert.equal(run([start(), assistant([text('Done')]), end()]).length, 1);
for (const kind of ['aborted', 'blocked', 'error', 'max-tokens', 'interrupted', 'forked']) {
  assert.equal(run([start(), assistant([text('partial')]), end(kind)]).length, 0, kind);
}
assert.equal(run([start(), end()]).length, 0, 'empty completed turn');
assert.equal(run([start(), assistant([text(' ')]), end()]).length, 0, 'whitespace');
assert.equal(run([start(), assistant([{ type: 'reasoning', text: 'thinking' }]), end()]).length, 0, 'reasoning only');
assert.equal(run([start(), assistant([text('Wait'), tool]), end()]).length, 0, 'tools concluded completed');
assert.equal(run([start(), assistant([text('partial')], { interrupted: true }), end()]).length, 0, 'interrupted');
assert.equal(run([start(), assistant([text('earlier')]), assistant([tool], {}, 1, 2), end('completed', 1, 3)]).length, 0, 'never reuse commentary');
assert.equal(run([start(), assistant([text('child')]), end()], { origin: 'subagent' }).length, 0, 'child');
assert.equal(run([start(), assistant([text('child')]), end()], { delegationDepth: 1 }).length, 0, 'nested child');
assert.equal(run([start(), assistant([text('side answer')]), end()], { parentSession: 'parent', origin: 'side' }).length, 1, 'side conversation is not a subagent');
assert.equal(run([start(), assistant([text('wrong turn')], {}, 7), end()]).length, 0, 'turn mismatch');
assert.equal(run([start(), assistant([text('Done')]), end(), end()]).length, 1, 'duplicate end');
assert.equal(run([start(), assistant([text('first')]), end(), start(2, 3), assistant([text('next')], {}, 2, 4), end(), end('completed', 2, 5)]).length, 2, 'duplicate old end preserves next answer');
assert.equal(run([end()]).length, 0, 'reload mid-turn without observed answer');
assert.equal(run([assistant([text('inherited')], {}, 1, -1), end()]).length, 0, 'inherited output');
assert.equal(run([start(), { type: 'assistant/attempt', seq: 1, data: {} }, end()]).length, 0, 'retry attempt');
assert.equal(run([start(), assistant([tool]), { type: 'tool/result', seq: 2, data: {} }, assistant([text('actual final')], {}, 1, 3), end('completed', 1, 4)]).length, 1, 'tools then clean answer');

// Exercise the real Host plugin decision + streaming route without a model call.
const routes = new Map();
const events = new Map();
const disposers = [];
const ctx = {
  get(name) { return name === 'sessionTitle' ? { get() { return { title: '具体会话名称' }; } } : undefined; },
  webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path); } },
  effect(fn) { const dispose = fn(); if (dispose) disposers.push(dispose); },
  on(name, fn) { events.set(name, fn); },
};
apply(ctx, { systemToast: true, sound: true, inAppToast: true, attention: false });
assert.equal(routes.get(STREAM_PATH).auth, 'required');
assert.equal((await routes.get(STREAM_PATH).resource(new Request('http://localhost' + STREAM_PATH), undefined)).status, 403);
const abort = new AbortController();
const response = await routes.get(STREAM_PATH).resource(new Request('http://localhost' + STREAM_PATH, { signal: abort.signal }), { principal: { kind: 'owner' } });
const reader = response.body.getReader();
const decode = new TextDecoder();
const ready = JSON.parse(decode.decode((await reader.read()).value));
assert.equal(ready.type, 'ready');
assert.equal(ready.settings.attention, false, 'real attention config arrives before watching');
const publish = event => events.get('session/event')(session(), event);
publish(start()); publish(assistant([text('cancelled')])); publish(end('aborted'));
publish(start(2, 3)); publish(assistant([text('Done')], {}, 2, 4)); publish(end('completed', 2, 5));
const record = JSON.parse(decode.decode((await reader.read()).value));
assert.deepEqual({ type: record.type, turn: record.turn, seq: record.seq, sound: record.sound }, { type: 'completion', turn: 2, seq: 5, sound: true });
assert.equal(record.sessionTitle, '具体会话名称', 'Host completion carries exact Session title');
assert.equal((await routes.get(ICON_PATH).resource(new Request('http://localhost' + ICON_PATH), undefined)).status, 403);
const icon = await routes.get(ICON_PATH).resource(new Request('http://localhost' + ICON_PATH), { principal: { kind: 'owner' } });
const executable = process.env.DSH_DESKTOP_NODE_EXECUTABLE || process.execPath;
if (existsSync(join(dirname(executable), 'resources', 'icon.png'))) {
  assert.equal(icon.status, 200, 'installed app icon');
  assert.equal(icon.headers.get('content-type'), 'image/png');
  assert.ok((await icon.arrayBuffer()).byteLength > 1000);
} else {
  assert.equal(icon.status, 404, 'ordinary Node/CI without Desktop artwork fails safely');
}
abort.abort();
assert.equal((await reader.read()).done, true);
reader.releaseLock();
for (const dispose of disposers.reverse()) await dispose();
assert.equal(routes.size, 0, 'route teardown');
console.log('PASS: completion edge cases, actual Host feed, access control, DSH icon and disposal');
