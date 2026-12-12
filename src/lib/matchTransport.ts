import { publishRealtime, subscribeRealtimeTopic } from '@/lib/backend';
import { loadVoiceIceServers } from '@/lib/voice';
import type { MatchParticipantRole } from '@/lib/multiplayer';

type P2PSignal =
  | { type: 'hello'; from: MatchParticipantRole }
  | { type: 'offer'; from: MatchParticipantRole; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; from: MatchParticipantRole; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; from: MatchParticipantRole; candidate: RTCIceCandidateInit };

interface LiveRelayEnvelope<T> {
  from: MatchParticipantRole;
  payload: T;
}

export type MatchTransportMode = 'p2p' | 'relay';

export interface MatchFastLink<T> {
  /** Send an event immediately: over WebRTC P2P DataChannel if open (~20-40ms), else fast SSE relay. */
  send: (payload: T) => void;
  /**
   * Send high-frequency snapshots (e.g. Snake frames / live opponent boards) without ever piling up
   * concurrent HTTP requests when falling back to SSE relay.
   */
  sendCoalesced: (channelKey: string, payload: T) => void;
  /** True when direct WebRTC P2P DataChannel is open and active. */
  isP2PConnected: () => boolean;
  /** Cleanly close RTCPeerConnection, DataChannel, timers, and SSE subscriptions. */
  close: () => void;
}

const HANDSHAKE_INTERVAL_MS = 2200;
const OFFER_RESEND_MIN_MS = 1800;
const ICE_RESTART_COOLDOWN_MS = 8000;
const MAX_DC_BUFFER_BYTES = 32 * 1024;

/**
 * Low-latency bidirectional game transport:
 * 1. Automatically negotiates a zero-permission WebRTC RTCDataChannel between Host and Guest
 *    (same ~20-40ms direct P2P path as voice mic, bypassing Cloudflare Tunnel & SQLite!).
 * 2. Transparently falls back to memory-only SSE relay (`match-live:<matchId>`) with in-flight
 *    request coalescing while P2P connects or if strict NAT blocks direct UDP.
 */
export function createMatchFastLink<T>(
  matchId: string,
  role: MatchParticipantRole,
  onMessage: (payload: T, from: MatchParticipantRole) => void,
  onModeChange?: (mode: MatchTransportMode) => void,
): MatchFastLink<T> {
  const signalTopic = `match-p2p:${matchId}`;
  const liveTopic = `match-live:${matchId}`;
  const isHost = role === 'host';

  let disposed = false;
  let signalReady = false;
  const signalQueue: P2PSignal[] = [];
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let mode: MatchTransportMode = 'relay';
  let makingOffer = false;
  let lastOfferSentAt = 0;
  let lastIceRestartAt = 0;
  let iceRestartCount = 0;
  const pendingRemoteIce: RTCIceCandidateInit[] = [];
  const localCandidates: RTCIceCandidateInit[] = [];
  const coalescedInFlight = new Set<string>();
  const coalescedPending = new Map<string, T>();
  let handshakeTimer: number | null = null;

  const setMode = (next: MatchTransportMode) => {
    if (next === mode) return;
    mode = next;
    onModeChange?.(next);
  };

  const sendSignal = (sig: P2PSignal) => {
    if (disposed) return;
    if (!signalReady) {
      signalQueue.push(sig);
      if (signalQueue.length > 40) signalQueue.shift();
      return;
    }
    void publishRealtime(signalTopic, 'p2p', sig);
  };

  const replayLocalCandidates = () => {
    for (const candidate of localCandidates) {
      sendSignal({ type: 'ice', from: role, candidate });
    }
  };

  const attachDataChannel = (channel: RTCDataChannel) => {
    if (dc && dc !== channel) {
      try {
        dc.close();
      } catch {
        // ignore
      }
    }
    dc = channel;
    channel.onopen = () => {
      if (disposed) return;
      iceRestartCount = 0;
      setMode('p2p');
    };
    channel.onclose = () => {
      if (disposed) return;
      if (dc === channel) setMode('relay');
    };
    channel.onerror = () => {
      if (disposed) return;
      if (dc === channel && channel.readyState !== 'open') setMode('relay');
    };
    channel.onmessage = (event: MessageEvent) => {
      if (disposed || typeof event.data !== 'string') return;
      try {
        const parsed = JSON.parse(event.data) as LiveRelayEnvelope<T>;
        if (parsed && parsed.from && parsed.from !== role) {
          onMessage(parsed.payload, parsed.from);
        }
      } catch {
        // Ignore malformed frame
      }
    };
  };

  const flushRemoteCandidates = async () => {
    if (!pc || !pc.remoteDescription) return;
    while (pendingRemoteIce.length > 0) {
      const next = pendingRemoteIce.shift();
      if (!next) continue;
      try {
        await pc.addIceCandidate(next);
      } catch {
        // Ignore stale candidate
      }
    }
  };

  const sendOffer = async (iceRestart = false) => {
    if (disposed || !isHost || !pc || makingOffer) return;
    try {
      makingOffer = true;
      if (iceRestart) {
        lastIceRestartAt = Date.now();
        localCandidates.length = 0;
      } else if (!pc.localDescription) {
        localCandidates.length = 0;
      }
      const offer = await pc.createOffer({ iceRestart });
      if (disposed || !pc) return;
      await pc.setLocalDescription(offer);
      if (pc.localDescription) {
        lastOfferSentAt = Date.now();
        sendSignal({ type: 'offer', from: role, sdp: pc.localDescription.toJSON() });
      }
    } catch {
      // Retry timer will recover
    } finally {
      makingOffer = false;
    }
  };

  const resendPendingOffer = () => {
    if (!isHost || !pc || !pc.localDescription || pc.signalingState !== 'have-local-offer') return;
    const now = Date.now();
    if (now - lastOfferSentAt < OFFER_RESEND_MIN_MS) return;
    lastOfferSentAt = now;
    sendSignal({ type: 'offer', from: role, sdp: pc.localDescription.toJSON() });
    replayLocalCandidates();
  };

  const handleSignal = async (sig: P2PSignal) => {
    if (disposed || !sig || sig.from === role) return;
    if (!pc) return;

    if (sig.type === 'hello') {
      if (!isHost) return;
      if (dc?.readyState === 'open') return;
      if (pc.signalingState === 'have-local-offer' && pc.localDescription) {
        resendPendingOffer();
      } else if (pc.signalingState === 'stable' && !pc.localDescription) {
        void sendOffer(false);
      } else if (
        pc.iceConnectionState === 'failed' &&
        iceRestartCount < 2 &&
        Date.now() - lastIceRestartAt >= ICE_RESTART_COOLDOWN_MS
      ) {
        iceRestartCount += 1;
        void sendOffer(true);
      }
      return;
    }

    if (sig.type === 'offer') {
      if (isHost) return;
      try {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(sig.sdp);
        await flushRemoteCandidates();
        const answer = await pc.createAnswer();
        if (disposed || !pc) return;
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          sendSignal({ type: 'answer', from: role, sdp: pc.localDescription.toJSON() });
          replayLocalCandidates();
        }
      } catch {
        // Retry loop will recover
      }
      return;
    }

    if (sig.type === 'answer') {
      if (!isHost || pc.signalingState !== 'have-local-offer') return;
      try {
        await pc.setRemoteDescription(sig.sdp);
        await flushRemoteCandidates();
        replayLocalCandidates();
      } catch {
        // Ignore stale answer
      }
      return;
    }

    if (sig.type === 'ice') {
      if (!pc.remoteDescription) {
        if (pendingRemoteIce.length < 50) pendingRemoteIce.push(sig.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(sig.candidate);
      } catch {
        // Ignore stale ICE
      }
    }
  };

  // Subscribe to fallback live SSE relay immediately (instant updates even before P2P opens).
  const unsubLive = subscribeRealtimeTopic<LiveRelayEnvelope<T>>(
    liveTopic,
    'live',
    (envelope) => {
      if (disposed || !envelope || envelope.from === role) return;
      onMessage(envelope.payload, envelope.from);
    },
  );

  // Subscribe to WebRTC P2P signaling channel.
  const unsubSignal = subscribeRealtimeTopic<P2PSignal>(
    signalTopic,
    'p2p',
    (sig) => {
      void handleSignal(sig);
    },
    () => {
      if (disposed) return;
      signalReady = true;
      while (signalQueue.length > 0) {
        const next = signalQueue.shift();
        if (next) void publishRealtime(signalTopic, 'p2p', next);
      }
      if (!isHost && dc?.readyState !== 'open') {
        sendSignal({ type: 'hello', from: role });
      }
    },
  );

  // Initialize RTCPeerConnection asynchronously with cached STUN/TURN servers.
  void (async () => {
    if (typeof RTCPeerConnection === 'undefined') return;
    const iceServers = await loadVoiceIceServers();
    if (disposed) return;

    const conn = new RTCPeerConnection({ iceServers });
    pc = conn;

    conn.onicecandidate = (event) => {
      if (!event.candidate || disposed) return;
      const json = event.candidate.toJSON();
      if (localCandidates.length < 40) localCandidates.push(json);
      sendSignal({ type: 'ice', from: role, candidate: json });
    };

    conn.oniceconnectionstatechange = () => {
      if (disposed || !pc) return;
      const st = pc.iceConnectionState;
      if (st === 'failed' || st === 'disconnected' || st === 'closed') {
        if (dc?.readyState !== 'open') setMode('relay');
        if (
          isHost &&
          st === 'failed' &&
          iceRestartCount < 2 &&
          Date.now() - lastIceRestartAt >= ICE_RESTART_COOLDOWN_MS
        ) {
          iceRestartCount += 1;
          void sendOffer(true);
        }
      }
    };

    if (isHost) {
      const channel = conn.createDataChannel('orz-game', { ordered: true });
      attachDataChannel(channel);
      void sendOffer(false);
    } else {
      conn.ondatachannel = (event) => {
        if (!disposed) attachDataChannel(event.channel);
      };
      sendSignal({ type: 'hello', from: role });
    }

    handshakeTimer = window.setInterval(() => {
      if (disposed || !pc || dc?.readyState === 'open') return;
      if (isHost) {
        if (!makingOffer && pc.signalingState === 'have-local-offer') {
          resendPendingOffer();
        } else if (!makingOffer && pc.signalingState === 'stable' && !pc.localDescription) {
          void sendOffer(false);
        }
      } else if (!pc.remoteDescription) {
        sendSignal({ type: 'hello', from: role });
      }
    }, HANDSHAKE_INTERVAL_MS);
  })();

  const sendViaRelay = (payload: T) => {
    if (disposed) return;
    void publishRealtime(liveTopic, 'live', { from: role, payload });
  };

  const flushCoalescedRelay = (channelKey: string) => {
    if (disposed || coalescedInFlight.has(channelKey)) return;
    const next = coalescedPending.get(channelKey);
    if (next === undefined) return;
    coalescedPending.delete(channelKey);
    coalescedInFlight.add(channelKey);
    void publishRealtime(liveTopic, 'live', { from: role, payload: next }).finally(() => {
      coalescedInFlight.delete(channelKey);
      if (!disposed && coalescedPending.has(channelKey)) {
        flushCoalescedRelay(channelKey);
      }
    });
  };

  return {
    send: (payload: T) => {
      if (disposed) return;
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(JSON.stringify({ from: role, payload } satisfies LiveRelayEnvelope<T>));
          return;
        } catch {
          setMode('relay');
        }
      }
      sendViaRelay(payload);
    },
    sendCoalesced: (channelKey: string, payload: T) => {
      if (disposed) return;
      if (dc && dc.readyState === 'open') {
        if (dc.bufferedAmount > MAX_DC_BUFFER_BYTES) return;
        try {
          dc.send(JSON.stringify({ from: role, payload } satisfies LiveRelayEnvelope<T>));
          return;
        } catch {
          setMode('relay');
        }
      }
      coalescedPending.set(channelKey, payload);
      flushCoalescedRelay(channelKey);
    },
    isP2PConnected: () => Boolean(dc && dc.readyState === 'open'),
    close: () => {
      if (disposed) return;
      disposed = true;
      if (handshakeTimer !== null) {
        window.clearInterval(handshakeTimer);
        handshakeTimer = null;
      }
      unsubLive();
      unsubSignal();
      coalescedPending.clear();
      coalescedInFlight.clear();
      if (dc) {
        dc.onopen = null;
        dc.onclose = null;
        dc.onerror = null;
        dc.onmessage = null;
        try {
          dc.close();
        } catch {
          // ignore
        }
        dc = null;
      }
      if (pc) {
        pc.onicecandidate = null;
        pc.oniceconnectionstatechange = null;
        pc.ondatachannel = null;
        pc.close();
        pc = null;
      }
    },
  };
}
