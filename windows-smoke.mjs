/** Manual Windows-only test; intentionally excluded from npm test/CI. */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createWindowsNotifier } from './windows-notifier.js';

if (process.platform !== 'win32') {
  console.log('SKIP: this manual native notification/sound test requires Windows.');
} else {
  const subprocess = { spawn(spec) {
    const child = spawn(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, env: spec.env, signal: spec.signal, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', data => { stdout = (stdout + data).slice(-4096); });
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-4096); });
    const done = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (exitCode, signal) => resolve({ exitCode, signal }));
    });
    return { done, collected: { stdout: { readFrom: () => ({ text: stdout }) }, stderr: { readFrom: () => ({ text: stderr }) } } };
  } };
  const notifier = createWindowsNotifier({ get: name => name === 'subprocess' ? subprocess : undefined });
  try {
    const result = await notifier.show({ type: 'test', sessionId: 'manual-sound-test', seq: randomUUID(), sessionTitle: 'Windows 通知与声音测试（非任务完成）' }, { systemToast: true, sound: true });
    console.log(JSON.stringify(result));
    if (!result.nativeSubmitted || !result.soundSubmitted) process.exitCode = 1;
  } finally { await notifier.dispose(); }
}
