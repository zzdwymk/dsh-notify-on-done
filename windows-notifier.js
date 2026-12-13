import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Original short two-note PCM chime, not an OS sound-theme dependency. */
export function notificationWav() {
  const rate = 16000, samples = Math.round(rate * 0.32);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / rate, note = t < 0.16 ? 0 : 1, local = t - note * 0.16;
    const envelope = Math.max(0, Math.min(1, local / 0.015, (0.145 - local) / 0.025));
    wav.writeInt16LE(Math.round(32767 * 0.16 * envelope * Math.sin(2 * Math.PI * (note ? 1180 : 880) * local)), 44 + i * 2);
  }
  return wav;
}

/** Native Windows bridge runs in the Host, even when no renderer is polling. */
export function createWindowsNotifier(ctx, platform = process.platform) {
  const subprocess = ctx.get?.('subprocess');
  if (platform !== 'win32' || typeof subprocess?.spawn !== 'function') return null;
  const controller = new AbortController();
  const handles = new Set();
  let script;
  const sound = notificationWav().toString('base64');
  const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const icon = pathToFileURL(join(dirname(process.env.DSH_DESKTOP_NODE_EXECUTABLE || process.execPath), 'resources', 'icon.png')).href;
  const tagOf = id => createHash('sha256').update(String(id)).digest('hex').slice(0, 16);
  const run = async (notice, settings, action = 'show', requestSignal) => {
    if (controller.signal.aborted) return { nativeSubmitted: false, soundSubmitted: false };
    let handle;
    try {
      const source = await (script ??= readFile(new URL('./notify.ps1', import.meta.url), 'utf8'));
      if (controller.signal.aborted) return { nativeSubmitted: false, soundSubmitted: false };
      handle = subprocess.spawn({
        argv: [executable, '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')],
        cwd: process.cwd(), graceMs: 1000,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000), ...(requestSignal ? [requestSignal] : [])]),
        stdio: { stdin: 'ignore', stdout: { maxBytes: 4096 }, stderr: { maxBytes: 4096 } },
        env: { ...process.env,
          DSH_NOTIFY_WAV: settings.sound && action !== 'clear' ? sound : '',
          DSH_NOTIFY_PAYLOAD: JSON.stringify({ action, kind: notice.type === 'attention' ? notice.kind : notice.type,
            sessionTitle: String(notice.sessionTitle || notice.sessionId || 'DeepSeek Harness').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 500),
            systemToast: settings.systemToast, sound: settings.sound, icon,
            tag: tagOf(notice.notificationId || notice.sessionId + ':' + notice.seq),
          }),
        },
      });
      handles.add(handle);
      const outcome = await handle.done;
      if (outcome.exitCode !== 0) return { nativeSubmitted: false, soundSubmitted: false, error: 'Windows bridge exit ' + outcome.exitCode + ': ' + (handle.collected.stderr?.readFrom(0).text || '').slice(0,300) };
      const result = JSON.parse(handle.collected.stdout.readFrom(0).text.replace(/^\uFEFF/, '').trim());
      return { nativeSubmitted: result.nativeSubmitted === true, soundSubmitted: result.soundSubmitted === true, appId: typeof result.appId === 'string' ? result.appId : '', error: typeof result.error === 'string' ? result.error : '' };
    } catch (error) { return { nativeSubmitted: false, soundSubmitted: false, error: String(error).slice(0,300) }; }
    finally { if (handle) handles.delete(handle); }
  };
  return {
    show: (notice, settings, signal) => run(notice, settings, 'show', signal),
    clear: notificationId => run({ notificationId }, { systemToast: true, sound: false }, 'clear'),
    async dispose() { controller.abort(); await Promise.allSettled([...handles].map(handle => handle.done)); },
  };
}
