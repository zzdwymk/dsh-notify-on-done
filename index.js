import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CompletionDetector } from './detector.js';

export const inject = ['webServer'];
export const STREAM_PATH = '/local-notify-on-done/events';
export const ICON_PATH = '/local-notify-on-done/icon.png';

/** Host owns the decision; the desktop renderer owns native notification identity. */
export function apply(ctx, config = {}) {
  const detector = new CompletionDetector();
  const subscribers = new Set();
  const encoder = new TextEncoder();
  const settings = {
    systemToast: config.systemToast !== false,
    sound: config.sound !== false,
    inAppToast: config.inAppToast !== false,
    attention: config.attention !== false,
  };
  const send = (record) => {
    const bytes = encoder.encode(JSON.stringify(record) + '\n');
    for (const subscriber of subscribers) subscriber.push(bytes);
  };

  // A resource route works through both the authenticated Web carrier and
  // Desktop's dsh-app protocol proxy. Never publish/replay historical turns.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: STREAM_PATH, auth: 'required',
    resource: async (request, peer) => {
      if (peer?.principal?.kind !== 'owner') return new Response(null, { status: 403 });
      let cleanup = () => {};
      const body = new ReadableStream({
        start(controller) {
          let closed = false;
          const close = () => {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            subscribers.delete(subscriber);
            request.signal.removeEventListener('abort', close);
            try { controller.close(); } catch { /* already cancelled */ }
          };
          const subscriber = {
            push(bytes) {
              if (closed) return;
              if (controller.desiredSize < -16) { close(); return; }
              try { controller.enqueue(bytes); } catch { close(); }
            },
            close,
          };
          const heartbeat = setInterval(() => subscriber.push(encoder.encode('\n')), 20000);
          cleanup = close;
          subscribers.add(subscriber);
          subscriber.push(encoder.encode(JSON.stringify({ type: 'ready', settings }) + '\n'));
          request.signal.addEventListener('abort', close, { once: true });
          if (request.signal.aborted) close();
        },
        cancel() { cleanup(); },
      });
      return new Response(body, { headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      } });
    },
  }), 'completion notifier: authenticated live feed');

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: ICON_PATH, auth: 'required',
    resource: async (_request, peer) => {
      if (peer?.principal?.kind !== 'owner') return new Response(null, { status: 403 });
      // Use the installed app's unchanged artwork, not a PowerShell/system icon.
      const executable = process.env.DSH_DESKTOP_NODE_EXECUTABLE || process.execPath;
      try {
        const bytes = await readFile(join(dirname(executable), 'resources', 'icon.png'));
        return new Response(bytes, { headers: {
          'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600',
        } });
      } catch { return new Response(null, { status: 404 }); }
    },
  }), 'completion notifier: installed DSH icon');

  ctx.on('session/event', (session, event) => {
    const completion = detector.observe(session, event);
    if (!completion) return;
    const sessionTitle = ctx.get?.('sessionTitle')?.get(session)?.title || '';
    send({ ...completion, type: 'completion',
      sessionTitle, ...settings,
    });
  });
  ctx.on('session/disposed', session => detector.remove(session.id));
  ctx.effect(() => () => {
    for (const subscriber of subscribers) subscriber.close();
    detector.clear();
  }, 'completion notifier: dispose streams and derived state');
}
