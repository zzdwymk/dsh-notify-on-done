import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { CompletionDetector, recoverCompletedResponse } from './detector.js';

export const inject = ['webServer'];
export const STREAM_PATH = '/local-notify-on-done/events';
export const ICON_PATH = '/local-notify-on-done/icon.png';
export const TEST_PATH = '/local-notify-on-done/test';

/** Bounded reconnect buffer, independent of HTTP streams and notification permissions. */
export function apply(ctx, config = {}) {
  const detector = new CompletionDetector();
  const generation = randomUUID();
  const records = [];
  let active = true;
  let cursor = 0;
  const pendingHostRequests = new Map();
  const observeRequest = async (request, next) => {
    const id = request.agent?.id;
    if (!id) return next();
    pendingHostRequests.set(id, (pendingHostRequests.get(id) || 0) + 1);
    try { return await next(); }
    finally {
      const count = (pendingHostRequests.get(id) || 1) - 1;
      if (count > 0) pendingHostRequests.set(id, count); else pendingHostRequests.delete(id);
    }
  };
  // Passive observation only: policies and answers remain owned by DSH.
  ctx.on('approval/request', observeRequest);
  ctx.on('user-questions/request', observeRequest);
  const settings = {
    systemToast: config.systemToast !== false,
    sound: config.sound !== false,
    inAppToast: config.inAppToast !== false,
    attention: config.attention !== false,
  };
  const enqueue = notice => {
    if (!active) return;
    const waitingForUser = notice.type === 'completion' && pendingHostRequests.has(notice.sessionId);
    if (waitingForUser) return;
    records.push({ ...notice, ...settings, deliveryCursor: ++cursor, queuedAt: Date.now() });
    if (records.length > 128) records.shift();
  };

  // Finite JSON responses: no endless resource, gzip flushing or custom-scheme
  // stream lifetime dependency. First connection establishes a baseline only.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: STREAM_PATH, auth: 'required',
    resource: async (request, peer) => {
      if (peer?.principal?.kind !== 'owner') return new Response(null, { status: 403 });
      const url = new URL(request.url);
      const requested = Number(url.searchParams.get('cursor'));
      const sameGeneration = url.searchParams.get('generation') === generation;
      const validCursor = url.searchParams.has('cursor') && Number.isSafeInteger(requested) && requested >= 0 && requested <= cursor;
      const baseline = !sameGeneration || !validCursor;
      const notices = baseline ? [] : records.filter(record => record.deliveryCursor > requested && Date.now() - record.queuedAt <= 120000);
      return Response.json({ type: 'batch', generation, cursor, settings, notices }, {
        headers: { 'Cache-Control': 'no-store, no-transform', 'X-Content-Type-Options': 'nosniff' },
      });
    },
  }), 'completion notifier: finite authenticated reconnect feed');

  // Pure presentation test: no Session is created, no model runs and no
  // approval or task state changes. The displayed text explicitly says test.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: TEST_PATH, auth: 'required',
    handler: (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') { res.writeHead(403); res.end(); return; }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      enqueue({ type: 'test', sessionId: 'notification-self-test', seq: randomUUID() });
      res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end();
    },
  }), 'completion notifier: user-triggered end-to-end self-test');

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: ICON_PATH, auth: 'required',
    resource: async (_request, peer) => {
      if (peer?.principal?.kind !== 'owner') return new Response(null, { status: 403 });
      const executable = process.env.DSH_DESKTOP_NODE_EXECUTABLE || process.execPath;
      try {
        const bytes = await readFile(join(dirname(executable), 'resources', 'icon.png'));
        return new Response(bytes, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' } });
      } catch { return new Response(null, { status: 404 }); }
    },
  }), 'completion notifier: installed DSH icon');

  const publishCompletion = (session, completion) => {
    if (!active || !completion) return;
    let sessionTitle = '';
    try { sessionTitle = ctx.get?.('sessionTitle')?.get(session)?.title || ''; }
    catch { /* Title lookup must never discard a completed response. */ }
    enqueue({ ...completion, type: 'completion', sessionTitle });
  };
  ctx.on('session/event', (session, event) => {
    const previousEnd = detector.observedEnds.get(session.id);
    if (event.type === 'turn/end' && previousEnd !== undefined && event.seq <= previousEnd) return;
    const completion = detector.observe(session, event);
    if (completion) publishCompletion(session, completion);
    else if (event.type === 'turn/end' && event.data.reason.kind === 'completed') {
      // Reload may occur after assistant/message committed but before turn/end.
      // Recover from the exact bounded log prefix instead of silently dropping it.
      recoverCompletedResponse(session, event).then(result => publishCompletion(session, result)).catch(error => console.warn('[notify-on-done] Completion recovery failed', error));
    }
  });
  ctx.on('session/disposed', session => detector.remove(session.id));
  ctx.effect(() => () => { active = false; records.length = 0; detector.clear(); pendingHostRequests.clear(); }, 'completion notifier: dispose derived state');
}
