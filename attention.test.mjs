import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Test only the exact pure observer embedded in the browser bundle: no DOM,
// React renderer, permissions, or real user answers are emulated or changed.
const source = await readFile(new URL('./client.js', import.meta.url), 'utf8');
const section = source.split('// BEGIN pure attention observer')[1].split('// END pure attention observer')[0];
const context = {};
vm.runInNewContext(section + '\nglobalThis.logic = { isActionable, attentionKey, watchAttention };', context);
const { isActionable, watchAttention } = context.logic;
function observable(initial) {
  let value = initial;
  const subscribers = new Set();
  return {
    getSnapshot: () => value,
    subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
    set(next) { value = next; for (const fn of [...subscribers]) fn(); },
    get subscriberCount() { return subscribers.size; },
  };
}
function question(key = 'q1', sessionId = 's1') {
  const state = observable({ closed: false, channel: 'none' });
  return { kind: 'question', sessionId, key, subscribe: state.subscribe, getSnapshot: state.getSnapshot, state };
}
const timers = new Map();
let sequence = 0;
const clock = { set(fn, ms) { assert.equal(ms, 500); timers.set(++sequence, fn); return sequence; }, clear(id) { timers.delete(id); } };
const flush = () => { const current = [...timers.values()]; timers.clear(); for (const fn of current) fn(); };
const table = observable(new Map());
const sent = [], withdrawn = [];
const stop = watchAttention(table, notice => sent.push(notice), key => withdrawn.push(key), clock);

const q = question();
table.set(new Map([['s1', q]]));
flush(); assert.equal(sent.length, 0, 'unattached question is not actionable');
q.state.set({ closed: false, channel: 'waterfall' });
assert.equal(timers.size, 1, 'carrier state change alone schedules');
flush(); assert.equal(sent.length, 1, 'live question emits once');
q.state.set({ closed: false, channel: 'waterfall' }); flush();
assert.equal(sent.length, 1, 'editing/countdown publication does not duplicate');
table.set(new Map());
assert.equal(withdrawn.length, 1, 'no-longer-effective notice withdrawn');
table.set(new Map([['s1', q]])); flush();
assert.equal(sent.length, 1, 'hide/reveal with same key does not repeat');

const review = question('review'); review.review = [{ selected: ['Yes'] }];
review.state.set({ closed: false, channel: 'rpc' });
assert.equal(isActionable(review), false, 'historical answers never notify');
const closed = question('closed'); closed.state.set({ closed: true, channel: 'rpc' });
assert.equal(isActionable(closed), false);
assert.equal(isActionable({ kind: 'unknown', key: 'x', answerable: true }), false);

const approval = { kind: 'approval', sessionId: 's1', key: 'approval:1', callId: 'same-tool', answerable: true };
table.set(new Map([['s1', approval]]));
approval.answerable = false; flush();
assert.equal(sent.length, 1, 'settled before debounce does not notify');
const replacement = { ...approval, key: 'approval:2', answerable: true };
table.set(new Map([['s1', replacement]])); flush();
assert.equal(sent.length, 2, 'replacement approval with same callId is new request');
const other = { ...replacement, sessionId: 's2' };
table.set(new Map([['s1', replacement], ['s2', other]])); flush();
assert.equal(sent.length, 3, 'same local key in another Session stays distinct');

const plan = question('plan'); plan.kind = 'plan-review';
plan.state.set({ closed: false, channel: 'rpc' });
table.set(new Map([['s1', plan]])); flush();
assert.equal(sent.at(-1).kind, 'plan-review');
assert.equal(sent.at(-1).type, 'attention', 'never completion');
const transient = question('transient'); transient.state.set({ closed: false, channel: 'waterfall' });
table.set(new Map([['s1', transient]]));
table.set(new Map()); flush();
assert.equal(sent.length, 4, 'disappearing request suppressed');
stop();
assert.equal(table.subscriberCount, 0);
assert.equal(q.state.subscriberCount, 0);
assert.equal(plan.state.subscriberCount, 0);
assert.equal(transient.state.subscriberCount, 0);
assert.equal(timers.size, 0);
console.log('PASS: live questions, approvals, plans, historical filtering, dedup and observer disposal');
