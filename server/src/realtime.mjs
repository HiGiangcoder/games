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
    this._subscribeTopics([topic], res, false);
  }

  /**
   * Multiplex multiple topics onto ONE SSE connection per browser tab.
   * Avoids exhausting the browser's 6-connection-per-origin HTTP/1.1 limit.
   */
  subscribeMany(topics, res) {
    const unique = [...new Set(topics.filter((t) => typeof t === 'string' && t.length > 0 && t.length <= 200))].slice(0, 64);
    this._subscribeTopics(unique, res, true);
  }

  _subscribeTopics(topics, res, multiplexed) {
    const client = { res, multiplexed };
    for (const topic of topics) {
      let set = this.topics.get(topic);
      if (!set) {
        set = new Set();
        this.topics.set(topic, set);
      }
      set.add(client);
    }
    res.write(`event: ready\ndata: ${JSON.stringify({ topics })}\n\n`);

    const cleanup = () => {
      clearInterval(beat);
      this.heartbeats.delete(beat);
      for (const topic of topics) {
        this.unsubscribe(topic, client);
      }
    };

    const beat = setInterval(() => {
      try {
        res.write(`: heartbeat\n\n`);
      } catch {
        cleanup();
      }
    }, HEARTBEAT_MS);
    this.heartbeats.add(beat);
    res.on('close', cleanup);
  }

  unsubscribe(topic, client) {
    const set = this.topics.get(topic);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.topics.delete(topic);
  }

  publish(topic, eventName, payload) {
    const set = this.topics.get(topic);
    if (!set || set.size === 0) return;
    let legacyFrame = null;
    let muxFrame = null;
    for (const client of [...set]) {
      try {
        if (client.multiplexed) {
          if (muxFrame === null) {
            muxFrame = `event: msg\ndata: ${JSON.stringify({ topic, eventName, payload })}\n\n`;
          }
          client.res.write(muxFrame);
        } else {
          if (legacyFrame === null) {
            legacyFrame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
          }
          client.res.write(legacyFrame);
        }
      } catch {
        this.unsubscribe(topic, client);
      }
    }
  }

  subscriberCount(topic) {
    return this.topics.get(topic)?.size ?? 0;
  }
}
