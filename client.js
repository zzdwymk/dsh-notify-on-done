window.__ModuleLoader__.load({
  id: '@local/dsh-notify-on-done',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Locale namespace for this bundle's visible text. */
    const NS = 'dsh-notify-on-done';
    const DICTS = {
      en: { title: 'DeepSeek Harness', body: 'Response complete', approval: 'Waiting for your authorization', question: 'Waiting for your answer', 'plan-review': 'Waiting for your plan confirmation', close: 'Dismiss notification', openSession: 'Open session', unavailable: 'System notification unavailable', test: 'Notification self-test (not task completion)', testButton: 'Test notifications', connecting: 'Connecting', connected: 'Connected', disconnected: 'Connection failed; retrying', attentionFailed: 'User-attention observer unavailable' },
      zh: { title: 'DeepSeek Harness', body: '回答已完成', approval: '等待你授权', question: '等待你回答', 'plan-review': '等待你确认计划', close: '关闭提示', openSession: '打开会话', unavailable: '系统通知不可用', test: '通知测试（非任务完成）', testButton: '测试通知', connecting: '连接中', connected: '连接正常', disconnected: '连接失败，正在重试', attentionFailed: '待确认提醒观察器不可用' },
    };
    const listeners = new Set();
    const seen = new Set();
    const sessionNames = new Map();
    const healthListeners = new Set();
    let health = { connection: 'connecting', native: 'unknown' };
    const setHealth = next => { health = { ...health, ...next }; for (const listener of healthListeners) listener(health); };

    // BEGIN pure attention observer
    /** Read only actual answerable carriers; historical review cards are not requests. */
    function isActionable(carrier) {
      if (carrier?.kind === 'approval') return carrier.answerable === true;
      if (carrier?.kind !== 'question' && carrier?.kind !== 'plan-review') return false;
      if (carrier.review !== undefined || typeof carrier.getSnapshot !== 'function') return false;
      const state = carrier.getSnapshot();
      return state?.closed === false && (state.channel === 'waterfall' || state.channel === 'rpc');
    }
    const attentionKey = carrier => JSON.stringify([carrier.sessionId, carrier.kind, carrier.key]);
    /** Observe the effective request map AND individual question state without answering it. */
    function watchAttention(source, notify, withdraw, clock = { set: setTimeout, clear: clearTimeout }) {
      const records = new Map();
      const announced = new Set();
      let disposed = false;
      const retire = (key, record) => {
        if (record.timer !== undefined) clock.clear(record.timer);
        record.unsubscribe?.();
        if (record.visible) withdraw(key);
        records.delete(key);
      };
      const evaluate = (key, record) => {
        if (disposed) return;
        const active = source.getSnapshot().get(record.carrier.sessionId) === record.carrier && isActionable(record.carrier);
        if (!active) {
          if (record.timer !== undefined) clock.clear(record.timer);
          record.timer = undefined;
          if (record.visible) { withdraw(key); record.visible = false; }
          return;
        }
        if (announced.has(key) || record.timer !== undefined) return;
        record.timer = clock.set(() => {
          record.timer = undefined;
          if (disposed || source.getSnapshot().get(record.carrier.sessionId) !== record.carrier || !isActionable(record.carrier) || announced.has(key)) return;
          announced.add(key);
          if (announced.size > 1024) announced.delete(announced.values().next().value);
          record.visible = true;
          notify({ type: 'attention', sessionId: record.carrier.sessionId, kind: record.carrier.kind, requestKey: key });
        }, 500);
      };
      const reconcile = () => {
        if (disposed) return;
        const current = new Map();
        source.getSnapshot().forEach(carrier => {
          if (carrier && typeof carrier.key === 'string' && typeof carrier.sessionId === 'string') current.set(attentionKey(carrier), carrier);
        });
        for (const [key, record] of records) {
          if (current.get(key) !== record.carrier) retire(key, record);
        }
        for (const [key, carrier] of current) {
          let record = records.get(key);
          if (!record) {
            record = { carrier, timer: undefined, visible: false, unsubscribe: undefined };
            records.set(key, record);
            if (typeof carrier.subscribe === 'function') record.unsubscribe = carrier.subscribe(() => evaluate(key, record));
          }
          evaluate(key, record);
        }
      };
      const unsubscribe = source.subscribe(reconcile);
      reconcile();
      return () => {
        disposed = true;
        unsubscribe();
        for (const [key, record] of records) retire(key, record);
      };
    }
    // END pure attention observer

    const noticeId = notice => notice.type === 'attention' ? 'attention:' + notice.requestKey : 'completion:' + notice.sessionId + ':' + notice.seq;
    function noticeText(notice, tr) {
      const status = tr(notice.type === 'test' ? 'test' : notice.type === 'attention' ? notice.kind : 'body');
      return notice.nativeUnavailable ? status + ' · ' + tr('unavailable') : status;
    }

    const CSS = [
      '.dsh-nod-stack{position:fixed;right:24px;bottom:24px;display:flex;flex-direction:column;gap:12px;pointer-events:none;width:360px;max-width:calc(100vw - 48px);}',
      '.dsh-nod-toast{position:relative;isolation:isolate;overflow:hidden;pointer-events:auto;display:flex;align-items:flex-start;gap:14px;padding:18px 16px 18px 20px;border-radius:22px;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 65%,transparent);box-shadow:0 12px 36px -12px color-mix(in srgb,var(--dsw-alias-bg-base) 42%,transparent),inset 0 1px 0 color-mix(in srgb,var(--dsw-alias-bg-overlay) 85%,transparent);font:inherit;font-size:13px;line-height:1.5;animation:dsh-nod-in .32s cubic-bezier(.2,.8,.2,1);}',
      '@supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.dsh-nod-toast{background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-bg-overlay) 88%,transparent),color-mix(in srgb,var(--dsw-alias-bg-base) 34%,transparent));-webkit-backdrop-filter:blur(24px) saturate(0%);backdrop-filter:blur(24px) saturate(0%);}}',
      '.dsh-nod-toast::before{content:"";position:absolute;z-index:-1;inset:0;pointer-events:none;border-radius:inherit;background:radial-gradient(ellipse at 0 0,color-mix(in srgb,var(--dsw-alias-bg-overlay) 78%,transparent),transparent 65%);box-shadow:inset 1px 1px 0 color-mix(in srgb,var(--dsw-alias-bg-overlay) 85%,transparent),inset -1px -1px 0 color-mix(in srgb,var(--dsw-alias-bg-base) 12%,transparent);}',
      '.dsh-nod-dot{flex:0 0 auto;width:9px;height:9px;margin-top:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary);box-shadow:0 0 0 5px color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent),0 0 14px color-mix(in srgb,var(--dsw-alias-state-success-primary) 25%,transparent);}',
      '.dsh-nod-dot-attention{background:var(--dsw-alias-state-warn-primary);box-shadow:0 0 0 5px color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent),0 0 14px color-mix(in srgb,var(--dsw-alias-state-warn-primary) 25%,transparent);}',
      '.dsh-nod-body{min-width:0;flex:1 1 auto;align-self:center;}',
      '.dsh-nod-open{min-width:0;flex:1 1 auto;display:flex;align-items:flex-start;gap:14px;padding:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer;border-radius:10px;}',
      '.dsh-nod-open:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:5px;}',
      '.dsh-nod-title{font-size:13px;font-weight:600;letter-spacing:.01em;margin:0 0 4px;color:var(--dsw-alias-label-primary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;}',
      '.dsh-nod-text{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;margin:0;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;}',
      '.dsh-nod-close{flex:0 0 auto;display:grid;place-items:center;width:28px;height:28px;margin:-4px -4px 0 0;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:18px;line-height:1;padding:0;border-radius:50%;transition:background .15s,color .15s;}',
      '.dsh-nod-close:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-primary);border-color:color-mix(in srgb,var(--dsw-alias-border-l1) 60%,transparent);}',
      '.dsh-nod-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.dsh-nod-test{border:0;border-radius:6px;padding:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;}',
      '.dsh-nod-test:hover{background:var(--dsw-alias-bg-layer-2);}',
      '@keyframes dsh-nod-in{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}',
      '@media (prefers-reduced-motion:reduce){.dsh-nod-toast{animation:none;}.dsh-nod-close{transition:none;}}',
      '@media (prefers-reduced-transparency:reduce){.dsh-nod-toast{background:var(--dsw-alias-bg-overlay);-webkit-backdrop-filter:none;backdrop-filter:none;}.dsh-nod-toast::before{display:none;}}',
      '@media (forced-colors:active){.dsh-nod-toast{border-color:CanvasText;background:Canvas;color:CanvasText;box-shadow:none;}.dsh-nod-toast::before{display:none;}.dsh-nod-title,.dsh-nod-text,.dsh-nod-close{color:CanvasText;}.dsh-nod-dot,.dsh-nod-dot-attention{background:Highlight;box-shadow:none;}}',
    ].join('');

    /** Play a very short two-tone chime; safe when WebAudio is unavailable. */
    let audioCtx;
    function chime() {
      try {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return;
        audioCtx = audioCtx || new Ctor();
        const ctx = audioCtx;
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
        const now = ctx.currentTime;
        [880, 1180].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const start = now + i * 0.12;
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
          osc.connect(gain).connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.18);
        });
      } catch (e) { /* sound is best-effort */ }
    }

    /** How long one toast stays before it fades out on its own. */
    const HOLD_MS = 5000;
    /** Most toasts kept on screen at once. */
    const MAX_TOASTS = 4;

    /**
     * Root overlay receives only Host-confirmed clean completed responses.
     */
    function NotifyOverlay(props) {
      const useState = React.useState;
      const useEffect = React.useEffect;
      const useRef = React.useRef;
      const useCallback = React.useCallback;

      const useSessions = props.useSessions;
      const t = props.t;
      const openSession = props.openSession;

      const [toasts, setToasts] = useState([]);
      const timers = useRef(new Map());

      const list = useSessions ? useSessions((s) => s) : null;
      const listRef = useRef(list);
      listRef.current = list;
      useEffect(() => {
        const entries = Object.entries(list?.byId || {});
        for (const [id, summary] of entries) {
          if (summary.displayTitle) sessionNames.set(id, summary.displayTitle);
        }
        for (const id of sessionNames.keys()) if (!list?.byId?.[id]) sessionNames.delete(id);
      }, [list]);

      const remove = useCallback((id) => {
        setToasts((cur) => cur.filter((x) => x.id !== id));
        const timer = timers.current.get(id);
        if (timer) { clearTimeout(timer); timers.current.delete(id); }
      }, []);

      useEffect(() => {
        const receive = (completion) => {
          if (completion.type === 'withdraw') { remove(completion.id); return; }
          if (!completion.inAppToast) return;
          const summary = listRef.current?.byId?.[completion.sessionId];
          const tr = typeof t === 'function' ? t : key => DICTS.en[key];
          const item = {
            id: noticeId(completion),
            sessionId: completion.sessionId,
            title: completion.sessionTitle || summary?.displayTitle || completion.sessionId,
            body: noticeText(completion, tr),
            attention: completion.type === 'attention',
            close: tr('close'),
          };
          if (completion.updateOnly) {
            setToasts(cur => cur.map(current => current.id === item.id ? { ...current, body: item.body } : current));
            return;
          }
          // Actionable prompts stay until answered/withdrawn or explicitly dismissed.
          // Ordinary completion/test toasts still time out automatically.
          if (!item.attention) timers.current.set(item.id, setTimeout(() => remove(item.id), completion.type === 'test' ? 10000 : HOLD_MS));
          setToasts((cur) => {
            const merged = [...cur, item];
            while (merged.length > MAX_TOASTS) {
              const oldestOrdinary = merged.findIndex(x => !x.attention);
              const [evicted] = merged.splice(oldestOrdinary >= 0 ? oldestOrdinary : 0, 1);
              const timer = timers.current.get(evicted.id);
              if (timer) { clearTimeout(timer); timers.current.delete(evicted.id); }
            }
            return merged;
          });
        };
        listeners.add(receive);
        return () => listeners.delete(receive);
      }, [remove, t]);

      // Clean up every pending dismiss timer when the overlay unmounts.
      useEffect(() => () => {
        timers.current.forEach((timer) => clearTimeout(timer));
        timers.current.clear();
      }, []);

      if (toasts.length === 0) return null;
      return h(React.Fragment, null, h('style', null, CSS), h('div', { className: 'dsh-nod-stack', role: 'status', 'aria-live': 'polite' },
        toasts.map((item) => h('div', { key: item.id, className: 'dsh-nod-toast' },
          h('button', {
            type: 'button', className: 'dsh-nod-open',
            'aria-label': t('openSession') + ': ' + item.title,
            title: t('openSession'),
            onClick: () => openSession(item.sessionId),
          },
            h('span', { className: 'dsh-nod-dot' + (item.attention ? ' dsh-nod-dot-attention' : ''), 'aria-hidden': true }),
            h('span', { className: 'dsh-nod-body' },
              h('span', { className: 'dsh-nod-title' }, item.title),
              h('span', { className: 'dsh-nod-text' }, item.body),
            ),
          ),
          h('button', {
            type: 'button', className: 'dsh-nod-close', 'aria-label': item.close,
            onClick: () => remove(item.id),
          }, '\u00d7'),
        )),
      ));
    }

    function TestButton({ t, requestTest }) {
      const [state, update] = React.useState(health);
      React.useEffect(() => { healthListeners.add(update); update(health); return () => healthListeners.delete(update); }, []);
      const label = t('testButton') + ' v1.0.5 · ' + t(state.connection) + (state.native === 'failed' ? ' · ' + t('unavailable') : '') + (state.attention === 'failed' ? ' · ' + t('attentionFailed') : '');
      const detail = (state.lastTitle ? label + ' · ' + state.lastTitle : label) + (state.error ? ' · ' + state.error : '');
      return h(React.Fragment, null, h('style', null, CSS), h('button', {
        type: 'button', className: 'dsh-nod-test', title: detail, 'aria-label': detail, disabled: state.connection !== 'connected',
        onClick: () => requestTest(),
      }, h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, 'aria-hidden': true },
        h('path', { d: 'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5l-2 3zM10 20h4' }))));
    }

    return {
      inject: ['slots', 'locale', 'uiSession', 'uiWorkspace'],
      apply(ctx) {
        // Each activation owns its callback; an old activation's teardown
        // must not overwrite the test handler of a newly loaded activation.
        let requestTest = () => {};
        // Register the bundle's dictionaries so the toast follows the active app language.
        if (ctx.locale && typeof ctx.locale.register === 'function') {
          ctx.effect(() => ctx.locale.register(NS, DICTS), 'notify-on-done: locale');
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'dsh-notify-on-done', order: 60, locale: NS,
          inject: () => ({ openSession: sessionId => ctx.uiWorkspace.openSession(sessionId) }),
        }, NotifyOverlay));
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: 'dsh-notify-on-done-test', order: 60, locale: NS,
          inject: () => ({ requestTest: () => requestTest() }),
        }, TestButton));

        ctx.effect(() => {
          const controller = new AbortController();
          const notifications = new Set();
          const noticesById = new Map();
          const tr = ctx.locale.bind(NS);
          let settings = { systemToast: true, inAppToast: true, sound: true, attention: true };
          let stopAttention = () => {};
          let watchingAttention = false;
          const deliver = (completion) => {
            if (completion.type === 'ready') {
              settings = { ...settings, ...completion.settings };
              // Observe pending requests only after the Host's real config arrives.
              if (!settings.attention) { stopAttention(); stopAttention = () => {}; watchingAttention = false; }
              else if (!watchingAttention) {
                try { startAttention(); }
                catch (error) { watchingAttention = false; setHealth({ attention: 'failed' }); console.warn('[notify-on-done] Attention observer failed', error); }
              }
              return;
            }
            if (!['completion', 'attention', 'test'].includes(completion.type)) return;
            if (completion.type === 'attention' && !settings.attention) return;
            completion = { ...completion, sessionTitle: completion.type === 'test' ? tr('title') : completion.sessionTitle || sessionNames.get(completion.sessionId) || completion.sessionId };
            const key = noticeId(completion);
            // A timed question can outlive a model turn; never label that
            // Session completed while it still has a genuinely answerable request.
            if (completion.type === 'completion') {
              try { if (isActionable(ctx.uiSession.pendingInteractions.getSnapshot().get(completion.sessionId))) return; }
              catch (error) { console.warn('[notify-on-done] Pending-state check failed', error); }
            }
            setHealth({ lastTitle: completion.sessionTitle });
            if (seen.has(key)) return;
            seen.add(key);
            if (seen.size > 512) seen.delete(seen.values().next().value);
            let nativeUnavailable = false;
            if (completion.error) setHealth({ error: completion.error });
            if (completion.systemToast) {
              try {
                if (typeof Notification === 'undefined' || Notification.permission !== 'granted') throw new Error('Notification permission unavailable');
                const notification = new Notification(tr('title') + ' · ' + noticeText(completion, tr), {
                  body: completion.sessionTitle,
                  icon: new URL('/local-notify-on-done/icon.png', window.location.href).href,
                  tag: key, silent: true,
                });
                notifications.add(notification);
                noticesById.set(key, notification);
                notification.onclose = () => { notifications.delete(notification); if (noticesById.get(key) === notification) noticesById.delete(key); };
                let reportedFailure = false;
                notification.onerror = () => {
                  if (reportedFailure || controller.signal.aborted || noticesById.get(key) !== notification) return;
                  setHealth({ native: 'failed' });
                  reportedFailure = true;
                  console.warn('[notify-on-done] Native notification failed');
                  for (const listener of listeners) listener({ ...completion, nativeUnavailable: true, updateOnly: true });
                };
              } catch (error) {
                nativeUnavailable = true;
                setHealth({ native: 'failed' });
                console.warn('[notify-on-done] Native notification unavailable', error);
              }
            }
            if (completion.sound && completion.type !== 'test') chime();
            for (const listener of listeners) listener({ ...completion, nativeUnavailable });
          };
          const primeSound = () => {
            try {
              const Ctor = window.AudioContext || window.webkitAudioContext;
              if (!Ctor) return;
              audioCtx = audioCtx || new Ctor();
              if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
            } catch { /* Audio remains best-effort. */ }
          };
          window.addEventListener('pointerdown', primeSound, { capture: true, once: true });
          window.addEventListener('keydown', primeSound, { capture: true, once: true });
          const startAttention = () => {
            watchingAttention = true;
            stopAttention = watchAttention(ctx.uiSession.pendingInteractions,
              notice => deliver({ ...notice, ...settings }),
              requestKey => {
                const id = 'attention:' + requestKey;
                const notification = noticesById.get(id);
                notification?.close();
                noticesById.delete(id);
                for (const listener of listeners) listener({ type: 'withdraw', id });
              });
          };
          const pause = () => new Promise(resolve => {
            if (controller.signal.aborted) { resolve(); return; }
            const stop = () => { clearTimeout(timer); controller.signal.removeEventListener('abort', stop); resolve(); };
            const timer = setTimeout(stop, 1000);
            controller.signal.addEventListener('abort', stop, { once: true });
          });
          const following = (async () => {
            // Permissions NEVER block completion delivery or in-app notifications.
            let generation, cursor;
            while (!controller.signal.aborted) {
              try {
                const url = new URL('/local-notify-on-done/events', window.location.href);
                if (generation !== undefined) { url.searchParams.set('generation', generation); url.searchParams.set('cursor', cursor); }
                const response = await fetch(url.href, {
                  credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
                });
                if (!response.ok) throw new Error('Completion feed unavailable: ' + response.status);
                const batch = await response.json();
                if (batch.type !== 'batch' || typeof batch.generation !== 'string' || !Number.isSafeInteger(batch.cursor) || !Array.isArray(batch.notices)) throw new Error('Invalid notification batch');
                deliver({ type: 'ready', settings: batch.settings });
                for (const notice of batch.notices) deliver(notice);
                generation = batch.generation; cursor = batch.cursor;
                setHealth({ connection: 'connected' });
              } catch (error) {
                if (!controller.signal.aborted) { setHealth({ connection: 'disconnected' }); console.warn('[notify-on-done] Completion feed retrying', error); }
              }
              await pause();
            }
          })();
          requestTest = async () => {
            if (health.connection !== 'connected') return;
            if (settings.sound) chime();
            try {
              if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
                const permission = await Notification.requestPermission();
                if (permission !== 'granted') {
                  setHealth({ native: 'failed', error: 'System notification permission was not granted' });
                  return;
                }
              }
              const response = await fetch('/local-notify-on-done/test', { method: 'POST', credentials: 'same-origin', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
              if (!response.ok) throw new Error('Test request failed: ' + response.status);
            } catch (error) { setHealth({ connection: 'disconnected' }); console.warn('[notify-on-done] Self-test request failed', error); }
          };
          return async () => {
            requestTest = () => {};
            stopAttention();
            controller.abort();
            window.removeEventListener('pointerdown', primeSound, { capture: true });
            window.removeEventListener('keydown', primeSound, { capture: true });
            for (const notification of notifications) notification.close();
            if (audioCtx) { await audioCtx.close().catch(() => {}); audioCtx = undefined; }
            await following;
          };
        }, 'completion notifier: live feed and native notifications');
      },
    };
  },
});
