const HEARTBEAT_MS = 15_000;

/**
 * Minimal SSE hub. Topics are opaque strings chosen by the frontend
 * (`dm:{userId}`, `match:{id}`, `voice-dm:a:b`, ...). The server only fans
 * events out; durable rows are always written to SQLite first by REST
 * handlers, so a missed SSE event can be recovered by the client's normal
 * refresh/polling path.
 */
export class RealtimeHub {
  constructor() {
    this.topics = new Map();
    this.heartbeats = new Set();
  }

  subscribe(topic, res) {
    let set = this.topics.get(topic);
    if (!set) {
      set = new Set();
      this.topics.set(topic, set);
    }
    set.add(res);
    res.write(`event: ready\ndata: ${JSON.stringify({ topic })}\n\n`);

    const beat = setInterval(() => {
      try {
        res.write(`: heartbeat\n\n`);
      } catch {
        this.unsubscribe(topic, res);
      }
    }, HEARTBEAT_MS);
    this.heartbeats.add(beat);
    res.on('close', () => {
      clearInterval(beat);
      this.heartbeats.delete(beat);
      this.unsubscribe(topic, res);
    });
  }

  unsubscribe(topic, res) {
    const set = this.topics.get(topic);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) this.topics.delete(topic);
  }

  publish(topic, eventName, payload) {
    const set = this.topics.get(topic);
    if (!set || set.size === 0) return;
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of [...set]) {
      try {
        res.write(frame);
      } catch {
        this.unsubscribe(topic, res);
      }
    }
  }

  subscriberCount(topic) {
    return this.topics.get(topic)?.size ?? 0;
  }
}
