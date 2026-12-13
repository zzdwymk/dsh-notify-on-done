/** Native request ownership; cleared IDs cannot be resurrected by late POSTs. */
export class NativeAttention {
  constructor(notifier) { this.notifier = notifier; }
  pending = new Map();
  cleared = new Set();
  closed = false;

  hasSession(id) { return [...this.pending.values()].some(request => request.sessionId === id); }
  show(notice, settings) {
    if (this.closed || !this.notifier || this.cleared.has(notice.notificationId)) return Promise.resolve({ nativeSubmitted: false, soundSubmitted: false });
    let record = this.pending.get(notice.notificationId);
    if (!record) {
      const controller = new AbortController();
      record = { sessionId: notice.sessionId, controller, result: this.notifier.show({ ...notice, type: 'attention' }, settings, controller.signal) };
      this.pending.set(notice.notificationId, record);
      if (this.pending.size > 128) {
        const key = this.pending.keys().next().value;
        this.pending.get(key).controller.abort(); this.pending.delete(key);
      }
    }
    return record.result;
  }
  async clear(id) {
    if (this.closed) return;
    this.cleared.add(id);
    if (this.cleared.size > 1024) this.cleared.delete(this.cleared.values().next().value);
    const record = this.pending.get(id);
    this.pending.delete(id);
    if (record) { record.controller.abort(); await record.result.catch(() => {}); }
    if (this.notifier) await this.notifier.clear(id);
  }
  dispose() {
    this.closed = true;
    for (const record of this.pending.values()) record.controller.abort();
    this.pending.clear(); this.cleared.clear();
  }
}
