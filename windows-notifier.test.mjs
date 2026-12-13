import assert from 'node:assert/strict';
import { createWindowsNotifier, notificationWav } from './windows-notifier.js';
import { NativeAttention } from './native-attention.js';
import { readFile } from 'node:fs/promises';

const wav = notificationWav();
assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
assert.equal(wav.readUInt32LE(24), 16000);
assert.equal(wav.readUInt16LE(22), 1);
assert.equal(wav.readUInt16LE(34), 16);
assert.equal(wav.readUInt32LE(40), wav.length - 44);
let peak = 0;
for (let offset = 44; offset < wav.length; offset += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(offset)));
assert.ok(peak > 1000 && peak < 6000, 'audible original chime has bounded amplitude');
assert.equal(createWindowsNotifier({ get: () => undefined }, 'linux'), null);
assert.equal(createWindowsNotifier({ get: () => undefined }, 'win32'), null);

const specs = [];
const subprocess = { spawn(spec) {
  specs.push(spec);
  return { done: Promise.resolve({ exitCode: 0 }), collected: { stdout: { readFrom: () => ({ text: JSON.stringify({ nativeSubmitted: true, soundSubmitted: true, appId: 'electron.app.DeepSeek Harness' }) }) } } };
} };
const notifier = createWindowsNotifier({ get: name => name === 'subprocess' ? subprocess : undefined }, 'win32');
const title = 'Session <text> & "quotes" $ not code\u0000';
const result = await notifier.show({ type: 'completion', sessionId: 's', seq: 1, sessionTitle: title }, { systemToast: true, sound: true });
assert.equal(result.nativeSubmitted, true);
assert.equal(result.soundSubmitted, true);
assert.equal(result.appId, 'electron.app.DeepSeek Harness');
const spec = specs[0];
assert.equal(spec.stdio.stdin, 'ignore');
assert.equal(spec.stdio.stdout.maxBytes, 4096);
assert.ok(spec.argv.includes('-NonInteractive'));
assert.ok(spec.argv.includes('-WindowStyle'));
assert.ok(spec.argv.includes('Hidden'));
const script = Buffer.from(spec.argv.at(-1), 'base64').toString('utf16le');
assert.ok(!script.includes(title), 'user title stays data, never script source');
assert.ok(script.includes('SecurityElement]::Escape'));
assert.ok(script.includes('CreateToastNotifier($app.AppID)'));
assert.ok(!script.includes('NotifyIcon'), 'not a PowerShell tray balloon');
const payload = JSON.parse(spec.env.DSH_NOTIFY_PAYLOAD);
assert.equal(payload.sessionTitle.includes('\u0000'), false);
assert.equal(payload.tag.length, 16);
assert.equal(Buffer.from(spec.env.DSH_NOTIFY_WAV, 'base64').toString('ascii', 0, 4), 'RIFF');
await notifier.clear('attention:request');
assert.equal(JSON.parse(specs[1].env.DSH_NOTIFY_PAYLOAD).action, 'clear');
assert.equal(specs[1].env.DSH_NOTIFY_WAV, '');
await notifier.dispose();
assert.equal((await notifier.show({ type: 'test' }, { sound: true })).nativeSubmitted, false);
assert.equal(specs.length, 2, 'disposed bridge does not spawn anything');
const partial = createWindowsNotifier({ get: () => ({ spawn: () => ({ done: Promise.resolve({ exitCode: 0 }), collected: { stdout: { readFrom: () => ({ text: '{"nativeSubmitted":false,"soundSubmitted":true}' }) } } }) }) }, 'win32');
assert.equal((await partial.show({ type: 'test' }, { systemToast: true, sound: true })).soundSubmitted, true, 'sound result survives native-toast failure');
await partial.dispose();
const failed = createWindowsNotifier({ get: () => ({ spawn: () => ({ done: Promise.reject(new Error('spawn failed')), collected: {} }) }) }, 'win32');
assert.equal((await failed.show({ type: 'test' }, { systemToast: true, sound: true })).nativeSubmitted, false, 'spawn failure stays fallback-safe');
await failed.dispose();

const calls = [];
const registry = new NativeAttention({
  show(notice, settings, signal) {
    calls.push('show:' + notice.notificationId);
    return new Promise(resolve => signal.addEventListener('abort', () => resolve({ nativeSubmitted: false, soundSubmitted: false }), { once: true }));
  },
  async clear(id) { calls.push('clear:' + id); },
});
await registry.clear('cleared-before-show');
await registry.show({ sessionId: 's', notificationId: 'cleared-before-show' }, {});
assert.deepEqual(calls, ['clear:cleared-before-show'], 'late show cannot resurrect a withdrawn request');
const showing = registry.show({ sessionId: 's', notificationId: 'pending-show' }, {});
assert.equal(registry.hasSession('s'), true);
await registry.clear('pending-show');
await showing;
assert.deepEqual(calls.slice(-2), ['show:pending-show', 'clear:pending-show'], 'abort/drain completes before history removal');
assert.equal(registry.hasSession('s'), false);
registry.dispose();
await registry.show({ sessionId: 's', notificationId: 'after-dispose' }, {});
assert.equal(calls.length, 3);
const client = await readFile(new URL('./client.js', import.meta.url), 'utf8');
assert.ok(client.indexOf('let requestTest = () => {};') > client.indexOf('apply(ctx)'), 'test action must be activation-local, not clobbered by old teardown');
assert.ok(client.includes('inject: () => ({ requestTest: () => requestTest() })'), 'test button receives its own activation callback');
console.log('PASS: original PCM chime, native sender, safe payload, Windows arguments and teardown');
