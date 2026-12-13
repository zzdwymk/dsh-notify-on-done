import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CompletionDetector, recoverCompletedResponse } from './detector.js';
import { apply, STREAM_PATH, ICON_PATH, TEST_PATH } from './index.js';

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

const storedAnswer = assistant([text('reply committed before plugin reload')]);
const storedEnd = end();
const ranges = [];
const recoveredSession = {
  ...session(),
  async readEvents(from, to) {
    ranges.push([from, to]);
    return [start(), storedAnswer, storedEnd, assistant([tool], {}, 2, 3)].filter(event => event.seq >= from && event.seq < to);
  },
};
assert.equal((await recoverCompletedResponse(recoveredSession, storedEnd)).seq, storedEnd.seq, 'recover message committed before a reload');
assert.equal(ranges[0][1], storedEnd.seq + 1, 'never read newer turns while recovering');
assert.equal(await recoverCompletedResponse(recoveredSession, end('aborted')), null);
const toolEndingSession = { ...session(), async readEvents() { return [start(), assistant([text('commentary')]), assistant([tool], {}, 1, 2), end('completed', 1, 3)]; } };
assert.equal(await recoverCompletedResponse(toolEndingSession, end('completed', 1, 3)), null, 'recovery never falls back to older commentary');
assert.equal(await recoverCompletedResponse({ ...recoveredSession, header: { origin: 'subagent' } }, storedEnd), null);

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
assert.match(response.headers.get('cache-control'), /(?:^|,)\s*no-transform(?:,|$)/, 'notification responses opt out of transformation');
const ready = await response.json();
assert.equal(ready.type, 'batch');
assert.deepEqual(ready.notices, [], 'first connection establishes baseline only');
assert.equal(ready.settings.attention, false, 'real attention config arrives before watching');
const poll = async (cursor, generation = ready.generation) => {
  const url = new URL('http://localhost' + STREAM_PATH);
  url.searchParams.set('cursor', cursor); url.searchParams.set('generation', generation);
  return (await routes.get(STREAM_PATH).resource(new Request(url), { principal: { kind: 'owner' } })).json();
};
const publish = event => events.get('session/event')(session(), event);
publish(start()); publish(assistant([text('cancelled')])); publish(end('aborted'));
publish(start(2, 3)); publish(assistant([text('Done')], {}, 2, 4)); publish(end('completed', 2, 5));
const batch = await poll(ready.cursor);
assert.equal(batch.notices.length, 1);
const record = batch.notices[0];
assert.deepEqual({ type: record.type, turn: record.turn, seq: record.seq, sound: record.sound }, { type: 'completion', turn: 2, seq: 5, sound: true });
assert.equal(record.sessionTitle, '具体会话名称', 'Host completion carries exact Session title');
assert.equal((await poll(batch.cursor)).notices.length, 0, 'acknowledged cursor does not replay');
assert.equal((await poll(ready.cursor)).notices.length, 1, 'reconnect can recover an unacknowledged recent notice');
assert.equal((await poll(0, 'old-host-generation')).notices.length, 0, 'host reload resets baseline without stale replay');
const testResponses = [];
const testRes = { writeHead(status) { testResponses.push(status); }, end() {} };
routes.get(TEST_PATH).handler({ method: 'POST' }, testRes, undefined);
routes.get(TEST_PATH).handler({ method: 'GET' }, testRes, { principal: { kind: 'owner' } });
routes.get(TEST_PATH).handler({ method: 'POST' }, testRes, { principal: { kind: 'owner' } });
assert.deepEqual(testResponses, [403, 405, 204]);
assert.equal((await poll(batch.cursor)).notices[0].type, 'test', 'user self-test is not a real completion');
routes.get(TEST_PATH).handler({ method: 'POST' }, testRes, { principal: { kind: 'owner' } });
const tests = (await poll(batch.cursor)).notices;
assert.notEqual(tests[0].seq, tests[1].seq, 'test identities remain unique across cursor resets');
let releaseQuestion;
const pendingQuestion = new Promise(resolve => { releaseQuestion = resolve; });
const questionAnswer = events.get('user-questions/request')({ agent: { id: 'waiting-for-user' } }, () => pendingQuestion);
const waitingSession = { ...session(), id: 'waiting-for-user' };
const beforeQuestion = (await poll(batch.cursor)).cursor;
events.get('session/event')(waitingSession, start());
events.get('session/event')(waitingSession, assistant([text('needs confirmation')]));
events.get('session/event')(waitingSession, storedEnd);
assert.equal((await poll(beforeQuestion)).notices.length, 0, 'Host blocks completed notices while a real user request is pending');
const answer = { answers: [{ id: 'q', selected: ['yes'] }] };
releaseQuestion(answer);
assert.equal(await questionAnswer, answer, 'observer forwards the exact answer without making a decision');
const reloadSession = { ...recoveredSession, id: 'reloaded-session' };
const beforeReload = await poll(batch.cursor);
events.get('session/event')(reloadSession, storedEnd);
await new Promise(resolve => setImmediate(resolve));
const recoveredBatch = await poll(beforeReload.cursor);
assert.equal(recoveredBatch.notices.length, 1, 'real Host observer recovers end after lost live cache');
assert.equal(recoveredBatch.notices[0].sessionId, 'reloaded-session');
events.get('session/event')(reloadSession, storedEnd);
await new Promise(resolve => setImmediate(resolve));
assert.equal((await poll(recoveredBatch.cursor)).notices.length, 0, 'repeated end does not schedule duplicate recovery');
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
let finishRead;
const disposalSession = { ...session(), id: 'disposed-session', readEvents: () => new Promise(resolve => { finishRead = resolve; }) };
const cursorBeforeDisposal = (await poll(recoveredBatch.cursor)).cursor;
events.get('session/event')(disposalSession, storedEnd);
events.get('session/disposed')(disposalSession);
finishRead([start(), storedAnswer, storedEnd]);
await new Promise(resolve => setImmediate(resolve));
assert.equal((await poll(cursorBeforeDisposal)).notices[0].sessionId, 'disposed-session', 'committed completion survives normal Session teardown');
let finishLateRead;
const lateSession = { ...session(), id: 'after-plugin-disposal', readEvents: () => new Promise(resolve => { finishLateRead = resolve; }) };
events.get('session/event')(lateSession, storedEnd);
const routeBeforeUnload = routes.get(STREAM_PATH);
for (const dispose of disposers.reverse()) await dispose();
finishLateRead([start(), storedAnswer, storedEnd]);
await new Promise(resolve => setImmediate(resolve));
const afterUnload = await routeBeforeUnload.resource(new Request('http://localhost' + STREAM_PATH + '?generation=' + ready.generation + '&cursor=0'), { principal: { kind: 'owner' } });
assert.equal((await afterUnload.json()).notices.length, 0, 'plugin unload suppresses late asynchronous recovery');
assert.equal(routes.size, 0, 'route teardown');
console.log('PASS: completion edge cases, finite reconnect feed, access control, self-test, DSH icon and disposal');
