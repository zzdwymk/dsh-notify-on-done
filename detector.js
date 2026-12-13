/** Incremental, live-only fold: idle state is never evidence of completion. */
export class CompletionDetector {
  latest = new Map();
  observedEnds = new Map();

  observe(session, event) {
    const id = session.id;
    if (session.header?.origin === 'subagent' || (session.header?.delegationDepth ?? 0) > 0) return null;
    if (session.isOwnSeq && !session.isOwnSeq(event.seq)) return null;
    if (event.type === 'turn/start') { this.latest.delete(id); return null; }
    if (event.type === 'assistant/message') {
      // Always replace, including tool-only/empty/interrupted messages. Never
      // fall back to earlier commentary when the latest message is unsuitable.
      this.latest.set(id, event);
      return null;
    }
    if (event.type !== 'turn/end') return null;
    const previousEnd = this.observedEnds.get(id);
    if (previousEnd !== undefined && event.seq <= previousEnd) return null;
    this.observedEnds.set(id, event.seq);
    const last = this.latest.get(id);
    // A stale end must not consume the candidate for a newer turn.
    if (last && last.data.turn <= event.data.turn) this.latest.delete(id);
    if (event.data?.reason?.kind !== 'completed') return null;
    if (!last || last.seq >= event.seq || last.data.turn !== event.data.turn || last.data.interrupted) return null;
    const message = last.data.message;
    if (message?.role !== 'assistant' || !Array.isArray(message.content)) return null;
    if (message.content.some(block => block.type === 'tool-call')) return null;
    if (!message.content.some(block => block.type === 'text' && typeof block.text === 'string' && /\S/.test(block.text))) return null;
    return { sessionId: id, turn: event.data.turn, seq: event.seq, time: event.time };
  }

  remove(id) { this.latest.delete(id); this.observedEnds.delete(id); }
  clear() { this.latest.clear(); this.observedEnds.clear(); }
}
