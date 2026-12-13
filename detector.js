/** One eligibility rule for both live observations and reload recovery. */
export function completedResponse(session, event, last) {
  if (event.type !== 'turn/end' || event.data?.reason?.kind !== 'completed') return null;
  if (session.header?.origin === 'subagent' || (session.header?.delegationDepth ?? 0) > 0) return null;
  if (session.isOwnSeq && !session.isOwnSeq(event.seq)) return null;
  if (!last || last.type !== 'assistant/message' || last.seq >= event.seq || last.data.turn !== event.data.turn || last.data.interrupted) return null;
  if (session.isOwnSeq && !session.isOwnSeq(last.seq)) return null;
  const message = last.data.message;
  if (message?.role !== 'assistant' || !Array.isArray(message.content)) return null;
  if (message.content.some(block => block.type === 'tool-call')) return null;
  if (!message.content.some(block => block.type === 'text' && typeof block.text === 'string' && /\S/.test(block.text))) return null;
  return { sessionId: session.id, turn: event.data.turn, seq: event.seq, time: event.time };
}

/** Recover only this newly ended turn, never replay older completed turns. */
export async function recoverCompletedResponse(session, event) {
  if (event.type !== 'turn/end' || event.data?.reason?.kind !== 'completed' || typeof session.readEvents !== 'function') return null;
  if (session.header?.origin === 'subagent' || (session.header?.delegationDepth ?? 0) > 0) return null;
  for (let size = 64; size <= 4096; size *= 4) {
    const from = Math.max(0, event.seq + 1 - size);
    const events = await session.readEvents(from, event.seq + 1);
    const last = events.findLast(candidate => candidate.type === 'assistant/message' && candidate.seq < event.seq && candidate.data.turn === event.data.turn);
    if (last) return completedResponse(session, event, last);
    if (from === 0 || events.some(candidate => candidate.type === 'turn/start' && candidate.data.turn === event.data.turn)) return null;
  }
  return null;
}

/** Incremental fast path: idle state is never evidence of completion. */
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
    return completedResponse(session, event, last);
  }

  remove(id) { this.latest.delete(id); this.observedEnds.delete(id); }
  clear() { this.latest.clear(); this.observedEnds.clear(); }
}
