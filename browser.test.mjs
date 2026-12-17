import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [host, client, manifest] = await Promise.all([
  readFile(new URL('./index.js', import.meta.url), 'utf8'),
  readFile(new URL('./client.js', import.meta.url), 'utf8'),
  readFile(new URL('./package.json', import.meta.url), 'utf8').then(JSON.parse),
]);

assert.ok(!host.includes('windows-notifier'), 'Host must not load an external native bridge');
assert.ok(!host.includes('subprocess'), 'Host must not spawn notification helpers');
assert.ok(!host.includes('/local-notify-on-done/native'), 'Host must not expose a PowerShell-backed native route');
assert.ok(client.includes('new Notification('), 'Client sends system notifications through the runtime Notification API');
assert.ok(client.includes('Notification.requestPermission()'), 'permission is requested only from the user-triggered test action');
assert.ok(client.includes('if (settings.sound) chime();'), 'the test gesture starts the enabled independent sound');
assert.ok(client.includes('function chime()'), 'Client owns the independent chime');
assert.ok(client.includes('ctx.uiWorkspace.openSession(sessionId)'), 'clicking a notice opens its owning Session');
assert.ok(client.includes("'aria-label': t('openSession') + ': ' + item.title"), 'Session navigation has an accessible label');
assert.ok(client.includes('sessionId: completion.sessionId'), 'each in-app toast retains the Session ID used by its open action');
assert.equal(manifest.version, '1.0.5');
assert.equal(manifest.engines.dsh, '^0.3.0-rc.3');
assert.ok(!manifest.scripts['test:windows'], 'no Windows script test may spawn PowerShell');
assert.ok(!manifest.files.some(file => /notify\.ps1|windows-notifier|native-attention/.test(file)), 'distribution contains no PowerShell bridge');
console.log('PASS: client notification path, permission gesture, chime and no subprocess bridge');
