import { supabase } from '@/lib/supabase';
import {
  getVoiceSettings,
  isEffectiveSpeakerEnabled,
  subscribeVoiceSettings,
  type VoiceSettings,
} from '@/lib/voiceSettings';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const NOISE_GATE_HOLD_MS = 220;
const METER_INTERVAL_MS = 35;

export type VoiceConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface VoiceRoomSnapshot {
  status: VoiceConnectionStatus;
  micOn: boolean;
  localSpeaking: boolean;
  remoteMicOn: boolean;
  remoteSpeaking: boolean;
  remoteActivePeers: string[];
  remoteSpeakingPeers: string[];
  autoplayBlocked: boolean;
  error: string | null;
}

export const IDLE_VOICE_SNAPSHOT: VoiceRoomSnapshot = {
  status: 'idle',
  micOn: false,
  localSpeaking: false,
  remoteMicOn: false,
  remoteSpeaking: false,
  remoteActivePeers: [],
  remoteSpeakingPeers: [],
  autoplayBlocked: false,
  error: null,
};

export interface VoiceRingEvent {
  /** Room key for the receiver: for DM = sender's lowercase username, for Group = "group:<id>". */
  roomKind: 'dm' | 'group';
  groupId?: string;
  groupName?: string;
  from: string;
  fromUserId: string | null;
  active: boolean;
  ts: number;
}

type SignalMessage =
  | { type: 'hello'; from: string; fromDisplay: string; to?: string; micOn: boolean; ts: number }
  | { type: 'hello-ack'; from: string; fromDisplay: string; to: string; micOn: boolean }
  | { type: 'mic-state'; from: string; fromDisplay: string; micOn: boolean }
  | { type: 'offer'; from: string; fromDisplay: string; to: string; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; from: string; fromDisplay: string; to: string; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; from: string; to: string; candidate: RTCIceCandidateInit }
  | { type: 'bye'; from: string };

export interface BroadcastTransport<T> {
  send: (payload: T) => void;
  close: () => void;
}

export function dmVoiceTopic(userA: string, userB: string): string {
  const pair = [userA.trim().toLowerCase(), userB.trim().toLowerCase()].sort();
  return `voice-dm:${pair[0]}:${pair[1]}`;
}

export function groupVoiceTopic(groupId: string): string {
  return `voice-group:${groupId}`;
}

function ringTopic(username: string): string {
  return `voice-ring:${username.trim().toLowerCase()}`;
}

/**
 * Lightweight Realtime Broadcast transport (uses Supabase Realtime Broadcast online,
 * or native BroadcastChannel for local multi-tab fallback when offline).
 */
export function createBroadcastTransport<T>(
  topic: string,
  eventName: string,
  onPayload: (payload: T) => void,
): BroadcastTransport<T> {
  let closed = false;

  if (supabase) {
    let subscribed = false;
    const queue: T[] = [];
    const channel = supabase.channel(topic, {
      config: { broadcast: { self: false, ack: false } },
    });

    channel
      .on('broadcast', { event: eventName }, (envelope: { payload?: unknown }) => {
        if (closed || envelope.payload === undefined) return;
        onPayload(envelope.payload as T);
      })
      .subscribe((status) => {
        if (closed) return;
        if (status === 'SUBSCRIBED') {
          subscribed = true;
          while (queue.length > 0) {
            const next = queue.shift();
            if (next !== undefined) {
              void channel.send({ type: 'broadcast', event: eventName, payload: next });
            }
          }
        }
      });

    return {
      send: (payload: T) => {
        if (closed) return;
        if (!subscribed) {
          queue.push(payload);
          if (queue.length > 32) queue.shift();
          return;
        }
        void channel.send({ type: 'broadcast', event: eventName, payload });
      },
      close: () => {
        if (closed) return;
        closed = true;
        queue.length = 0;
        if (supabase) void supabase.removeChannel(channel);
      },
    };
  }

  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    bc = new BroadcastChannel(`orz:${topic}`);
    bc.onmessage = (event: MessageEvent) => {
      if (closed) return;
      const data = event.data as { event?: string; payload?: T } | null;
      if (data && data.event === eventName && data.payload !== undefined) {
        onPayload(data.payload);
      }
    };
  }

  return {
    send: (payload: T) => {
      if (closed || !bc) return;
      try {
        bc.postMessage({ event: eventName, payload });
      } catch {
        // Channel already closed
      }
    },
    close: () => {
      if (closed) return;
      closed = true;
      bc?.close();
      bc = null;
    },
  };
}

/** Subscribe to incoming voice presence pings targeted at `meUsername`. */
export function subscribeVoiceRing(
  meUsername: string,
  onEvent: (event: VoiceRingEvent) => void,
): () => void {
  const transport = createBroadcastTransport<VoiceRingEvent>(
    ringTopic(meUsername),
    'ring',
    onEvent,
  );
  return () => transport.close();
}

/** Create a lightweight sender handle for notifying a peer that our voice is active/inactive. */
export function createVoiceRingSender(targetUsername: string): {
  notify: (event: VoiceRingEvent) => void;
  close: () => void;
} {
  const transport = createBroadcastTransport<VoiceRingEvent>(
    ringTopic(targetUsername),
    'ring',
    () => undefined,
  );
  return {
    notify: (event) => transport.send(event),
    close: () => transport.close(),
  };
}

/** Compute RMS level in dBFS (-100..0) from an AnalyserNode. */
function measureDb(analyser: AnalyserNode, buffer: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buffer);
  let sumSq = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = buffer[i];
    sumSq += sample * sample;
  }
  const rms = Math.sqrt(sumSq / buffer.length);
  if (rms <= 1e-6) return -100;
  return Math.max(-100, Math.min(0, 20 * Math.log10(rms)));
}

export interface ProcessedMicHandle {
  track: MediaStreamTrack;
  stream: MediaStream;
  updateSettings: (settings: VoiceSettings) => void;
  stop: () => void;
}

/**
 * Acquire the user's microphone and pass it through a Discord-style Web Audio DSP chain:
 *  - Hardware AEC / Noise Suppression / AGC via getUserMedia constraints
 *  - High-pass rumble filter (85 Hz) + vocal low-pass (7.6 kHz) when noise suppression is ON
 *  - Dynamics compressor for smooth voice leveling when AGC is ON
 *  - Voice Activity Noise Gate with smooth attack/hold/release to silence background noise
 *  - Global Master Mic Mute support (silences outgoing track instantly when globalMicEnabled is OFF)
 */
export async function createProcessedMic(
  initialSettings: VoiceSettings,
  onLevel?: (db: number, speaking: boolean) => void,
  options?: { ignoreGlobalMute?: boolean },
): Promise<ProcessedMicHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Your browser does not support microphone capture.');
  }

  let settings = initialSettings;
  const ignoreGlobalMute = Boolean(options?.ignoreGlobalMute);
  let rawStream: MediaStream;
  try {
    rawStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: settings.echoCancellation,
        noiseSuppression: settings.noiseSuppression,
        autoGainControl: settings.autoGainControl,
        channelCount: 1,
      },
      video: false,
    });
  } catch (err) {
    const domErr = err as { name?: string };
    if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
      throw new Error('Microphone permission denied.');
    }
    if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
      throw new Error('No microphone detected.');
    }
    throw new Error('Could not access microphone.');
  }

  const rawTrack = rawStream.getAudioTracks()[0];
  if (!rawTrack) {
    rawStream.getTracks().forEach((t) => t.stop());
    throw new Error('No audio input track available.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => undefined);
  }

  const source = ctx.createMediaStreamSource(rawStream);

  const highPass = ctx.createBiquadFilter();
  highPass.type = 'highpass';
  highPass.Q.value = 0.707;

  const lowPass = ctx.createBiquadFilter();
  lowPass.type = 'lowpass';
  lowPass.Q.value = 0.707;

  const compressor = ctx.createDynamicsCompressor();
  compressor.attack.value = 0.005;
  compressor.release.value = 0.16;
  compressor.knee.value = 18;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.4;

  const gateGain = ctx.createGain();
  gateGain.gain.value = settings.noiseGate ? 0 : 1;

  const destination = ctx.createMediaStreamDestination();
  const outputTrack = destination.stream.getAudioTracks()[0];

  source.connect(highPass);
  highPass.connect(lowPass);
  lowPass.connect(compressor);
  compressor.connect(analyser);
  analyser.connect(gateGain);
  gateGain.connect(destination);

  const applyDsp = (next: VoiceSettings) => {
    settings = next;
    const now = ctx.currentTime;
    const globallyMuted = !ignoreGlobalMute && !next.globalMicEnabled;
    if (outputTrack) outputTrack.enabled = !globallyMuted;

    highPass.frequency.setTargetAtTime(next.noiseSuppression ? 85 : 20, now, 0.02);
    lowPass.frequency.setTargetAtTime(next.noiseSuppression ? 7600 : 20000, now, 0.02);

    if (next.autoGainControl) {
      compressor.threshold.setTargetAtTime(-22, now, 0.02);
      compressor.ratio.setTargetAtTime(4, now, 0.02);
    } else {
      compressor.threshold.setTargetAtTime(0, now, 0.02);
      compressor.ratio.setTargetAtTime(1, now, 0.02);
    }

    if (globallyMuted) {
      gateGain.gain.setTargetAtTime(0, now, 0.015);
    } else if (!next.noiseGate) {
      gateGain.gain.setTargetAtTime(1, now, 0.02);
    }

    void rawTrack
      .applyConstraints({
        echoCancellation: next.echoCancellation,
        noiseSuppression: next.noiseSuppression,
        autoGainControl: next.autoGainControl,
      })
      .catch(() => undefined);
  };

  applyDsp(settings);

  const sampleBuffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
  let gateOpen = !settings.noiseGate;
  let lastAboveAt = 0;

  const meterTimer = window.setInterval(() => {
    const db = measureDb(analyser, sampleBuffer);
    const globallyMuted = !ignoreGlobalMute && !settings.globalMicEnabled;
    if (globallyMuted) {
      gateOpen = false;
      onLevel?.(db, false);
      return;
    }

    const nowMs = Date.now();
    const threshold = settings.noiseGateThresholdDb;
    const above = db >= threshold;
    if (above) lastAboveAt = nowMs;

    if (settings.noiseGate) {
      const shouldBeOpen = above || nowMs - lastAboveAt <= NOISE_GATE_HOLD_MS;
      if (shouldBeOpen !== gateOpen) {
        gateOpen = shouldBeOpen;
        gateGain.gain.setTargetAtTime(
          gateOpen ? 1 : 0,
          ctx.currentTime,
          gateOpen ? 0.015 : 0.055,
        );
      }
      onLevel?.(db, gateOpen);
    } else {
      onLevel?.(db, db >= -50);
    }
  }, METER_INTERVAL_MS);

  let stopped = false;

  return {
    track: outputTrack,
    stream: destination.stream,
    updateSettings: (next) => {
      if (!stopped) applyDsp(next);
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(meterTimer);
      rawStream.getTracks().forEach((t) => t.stop());
      destination.stream.getTracks().forEach((t) => t.stop());
      source.disconnect();
      highPass.disconnect();
      lowPass.disconnect();
      compressor.disconnect();
      analyser.disconnect();
      gateGain.disconnect();
      void ctx.close().catch(() => undefined);
    },
  };
}

interface RemotePeerEntry {
  key: string;
  username: string;
  polite: boolean;
  pc: RTCPeerConnection;
  sender: RTCRtpSender;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  audio: HTMLAudioElement | null;
  meterCtx: AudioContext | null;
  meterTimer: number | null;
  micOn: boolean;
  speaking: boolean;
  autoplayBlocked: boolean;
  connected: boolean;
}

/**
 * Unified WebRTC Voice Room supporting BOTH 1-1 user chats and multi-user group chats.
 * Uses Polite Peer Mesh negotiation and honors Global + Local Mic/Speaker settings live.
 */
export class VoiceRoomSession {
  private readonly roomKey: string;
  private readonly topic: string;
  private readonly meUsername: string;
  private readonly meLower: string;
  private readonly onChange: (snapshot: VoiceRoomSnapshot) => void;

  private transport: BroadcastTransport<SignalMessage> | null = null;
  private peers = new Map<string, RemotePeerEntry>();
  private mic: ProcessedMicHandle | null = null;
  private unsubscribeSettings: (() => void) | null = null;

  private micOn = false;
  private localSpeaking = false;
  private error: string | null = null;
  private disposed = false;

  constructor(
    roomKey: string,
    topic: string,
    meUsername: string,
    onChange: (snapshot: VoiceRoomSnapshot) => void,
  ) {
    this.roomKey = roomKey;
    this.topic = topic;
    this.meUsername = meUsername.trim();
    this.meLower = this.meUsername.toLowerCase();
    this.onChange = onChange;

    this.unsubscribeSettings = subscribeVoiceSettings((next) => {
      this.applySettings(next);
    });
  }

  getSnapshot(): VoiceRoomSnapshot {
    const remoteActivePeers: string[] = [];
    const remoteSpeakingPeers: string[] = [];
    let anyConnected = false;
    let anyAutoplayBlocked = false;

    for (const peer of this.peers.values()) {
      if (peer.micOn) remoteActivePeers.push(peer.username);
      if (peer.speaking) remoteSpeakingPeers.push(peer.username);
      if (peer.connected) anyConnected = true;
      if (peer.autoplayBlocked) anyAutoplayBlocked = true;
    }

    let status: VoiceConnectionStatus = 'idle';
    if (this.error) {
      status = 'error';
    } else if (anyConnected) {
      status = 'connected';
    } else if (this.micOn || this.peers.size > 0 || this.transport !== null) {
      status = 'connecting';
    }

    return {
      status,
      micOn: this.micOn,
      localSpeaking: this.localSpeaking && this.micOn && getVoiceSettings().globalMicEnabled,
      remoteMicOn: remoteActivePeers.length > 0,
      remoteSpeaking: remoteSpeakingPeers.length > 0,
      remoteActivePeers,
      remoteSpeakingPeers,
      autoplayBlocked: anyAutoplayBlocked,
      error: this.error,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.onChange(this.getSnapshot());
  }

  private isSpeakerAllowed(settings = getVoiceSettings()): boolean {
    return isEffectiveSpeakerEnabled(settings, this.roomKey);
  }

  private applySettings(settings: VoiceSettings): void {
    this.mic?.updateSettings(settings);
    const hear = this.isSpeakerAllowed(settings);
    for (const peer of this.peers.values()) {
      if (peer.audio) {
        peer.audio.muted = !hear;
        peer.audio.volume = Math.max(0, Math.min(1, settings.outputVolume));
        if (hear && peer.audio.srcObject) {
          void this.tryPlayPeerAudio(peer);
        }
      }
      if (!hear) peer.autoplayBlocked = false;
    }
    this.emit();
  }

  private ensureTransport(): void {
    if (this.transport || this.disposed) return;
    this.transport = createBroadcastTransport<SignalMessage>(
      this.topic,
      'signal',
      (msg) => {
        void this.handleSignal(msg);
      },
    );
  }

  private getOrCreatePeer(peerLower: string, peerUsername: string): RemotePeerEntry {
    const existing = this.peers.get(peerLower);
    if (existing) {
      if (peerUsername) existing.username = peerUsername;
      return existing;
    }

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const sender = transceiver.sender;
    if (this.mic) {
      void sender.replaceTrack(this.mic.track).catch(() => undefined);
    }

    const entry: RemotePeerEntry = {
      key: peerLower,
      username: peerUsername || peerLower,
      polite: this.meLower < peerLower,
      pc,
      sender,
      makingOffer: false,
      ignoreOffer: false,
      pendingCandidates: [],
      audio: null,
      meterCtx: null,
      meterTimer: null,
      micOn: false,
      speaking: false,
      autoplayBlocked: false,
      connected: false,
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && !this.disposed) {
        this.transport?.send({
          type: 'ice',
          from: this.meLower,
          to: peerLower,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.onnegotiationneeded = () => {
      void this.negotiatePeer(entry);
    };

    pc.onconnectionstatechange = () => {
      if (this.disposed) return;
      const state = pc.connectionState;
      entry.connected = state === 'connected';
      if (state === 'failed' || state === 'closed') {
        entry.speaking = false;
      }
      this.emit();
    };

    pc.ontrack = (event) => {
      if (this.disposed) return;
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.attachRemoteStream(entry, stream);
    };

    this.peers.set(peerLower, entry);
    return entry;
  }

  private attachRemoteStream(entry: RemotePeerEntry, stream: MediaStream): void {
    const settings = getVoiceSettings();
    const hear = this.isSpeakerAllowed(settings);
    if (!entry.audio) {
      const audio = new Audio();
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      entry.audio = audio;
    }
    entry.audio.srcObject = stream;
    entry.audio.muted = !hear;
    entry.audio.volume = Math.max(0, Math.min(1, settings.outputVolume));
    void this.tryPlayPeerAudio(entry);
    this.startRemoteMeter(entry, stream);
  }

  private async tryPlayPeerAudio(entry: RemotePeerEntry): Promise<void> {
    if (!entry.audio || this.disposed) return;
    if (!this.isSpeakerAllowed()) {
      entry.autoplayBlocked = false;
      this.emit();
      return;
    }
    try {
      await entry.audio.play();
      entry.autoplayBlocked = false;
    } catch {
      entry.autoplayBlocked = true;
    }
    this.emit();
  }

  async unlockPlayback(): Promise<void> {
    for (const peer of this.peers.values()) {
      await this.tryPlayPeerAudio(peer);
    }
  }

  private startRemoteMeter(entry: RemotePeerEntry, stream: MediaStream): void {
    this.stopRemoteMeter(entry);
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      entry.meterCtx = ctx;
      const buf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      entry.meterTimer = window.setInterval(() => {
        if (this.disposed) return;
        const db = measureDb(analyser, buf);
        const speaking = entry.micOn && db >= -52;
        if (speaking !== entry.speaking) {
          entry.speaking = speaking;
          this.emit();
        }
      }, 90);
    } catch {
      // Optional speaking ring
    }
  }

  private stopRemoteMeter(entry: RemotePeerEntry): void {
    if (entry.meterTimer !== null) {
      window.clearInterval(entry.meterTimer);
      entry.meterTimer = null;
    }
    if (entry.meterCtx) {
      void entry.meterCtx.close().catch(() => undefined);
      entry.meterCtx = null;
    }
  }

  private disposePeer(peerLower: string): void {
    const entry = this.peers.get(peerLower);
    if (!entry) return;
    this.stopRemoteMeter(entry);
    if (entry.audio) {
      entry.audio.pause();
      entry.audio.srcObject = null;
      entry.audio = null;
    }
    entry.pc.onicecandidate = null;
    entry.pc.onnegotiationneeded = null;
    entry.pc.onconnectionstatechange = null;
    entry.pc.ontrack = null;
    entry.pc.close();
    this.peers.delete(peerLower);
    this.emit();
  }

  private async negotiatePeer(
    entry: RemotePeerEntry,
    options?: { iceRestart?: boolean },
  ): Promise<void> {
    if (this.disposed || entry.makingOffer) return;
    try {
      entry.makingOffer = true;
      if (options?.iceRestart) {
        const offer = await entry.pc.createOffer({ iceRestart: true });
        if (this.disposed) return;
        await entry.pc.setLocalDescription(offer);
      } else {
        await entry.pc.setLocalDescription();
      }
      if (entry.pc.localDescription) {
        this.transport?.send({
          type: 'offer',
          from: this.meLower,
          fromDisplay: this.meUsername,
          to: entry.key,
          sdp: entry.pc.localDescription.toJSON(),
        });
      }
    } catch {
      // Glare handled by polite negotiation
    } finally {
      entry.makingOffer = false;
    }
  }

  private async handleSignal(msg: SignalMessage): Promise<void> {
    if (this.disposed || msg.from === this.meLower) return;
    if ('to' in msg && msg.to && msg.to !== this.meLower) return;

    if (msg.type === 'bye') {
      this.disposePeer(msg.from);
      return;
    }

    if (msg.type === 'mic-state') {
      const existing = this.peers.get(msg.from);
      if (existing) {
        existing.micOn = msg.micOn;
        existing.username = msg.fromDisplay || existing.username;
        if (!msg.micOn) existing.speaking = false;
        if (!msg.micOn && !this.micOn) {
          this.disposePeer(msg.from);
          return;
        }
        this.emit();
      } else if (msg.micOn && this.isSpeakerAllowed()) {
        const created = this.getOrCreatePeer(msg.from, msg.fromDisplay);
        created.micOn = true;
        if (!created.polite) void this.negotiatePeer(created, { iceRestart: true });
        this.emit();
      }
      return;
    }

    if (msg.type === 'hello') {
      const wantLink = this.micOn || (msg.micOn && this.isSpeakerAllowed());
      if (!wantLink) return;
      const entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      entry.micOn = msg.micOn;
      this.transport?.send({
        type: 'hello-ack',
        from: this.meLower,
        fromDisplay: this.meUsername,
        to: msg.from,
        micOn: this.micOn,
      });
      if (!entry.polite) {
        void this.negotiatePeer(entry, { iceRestart: true });
      }
      this.emit();
      return;
    }

    if (msg.type === 'hello-ack') {
      const wantLink = this.micOn || (msg.micOn && this.isSpeakerAllowed());
      if (!wantLink) return;
      const entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      entry.micOn = msg.micOn;
      if (!entry.polite) {
        void this.negotiatePeer(entry, { iceRestart: true });
      }
      this.emit();
      return;
    }

    if (msg.type === 'offer' || msg.type === 'answer') {
      const entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      const description = msg.sdp;
      const offerCollision =
        description.type === 'offer' &&
        (entry.makingOffer || entry.pc.signalingState !== 'stable');

      entry.ignoreOffer = !entry.polite && offerCollision;
      if (entry.ignoreOffer) return;

      try {
        await entry.pc.setRemoteDescription(description);
        await this.flushCandidates(entry);
        if (description.type === 'offer') {
          await entry.pc.setLocalDescription();
          if (entry.pc.localDescription) {
            this.transport?.send({
              type: 'answer',
              from: this.meLower,
              fromDisplay: this.meUsername,
              to: entry.key,
              sdp: entry.pc.localDescription.toJSON(),
            });
          }
        }
      } catch {
        // Transient glare
      }
      return;
    }

    if (msg.type === 'ice') {
      const entry = this.peers.get(msg.from);
      if (!entry || entry.ignoreOffer) return;
      if (!entry.pc.remoteDescription) {
        entry.pendingCandidates.push(msg.candidate);
        return;
      }
      try {
        await entry.pc.addIceCandidate(msg.candidate);
      } catch {
        // Ignore late ICE candidates
      }
    }
  }

  private async flushCandidates(entry: RemotePeerEntry): Promise<void> {
    while (entry.pendingCandidates.length > 0) {
      const next = entry.pendingCandidates.shift();
      if (next) {
        try {
          await entry.pc.addIceCandidate(next);
        } catch {
          // Ignore stale candidates
        }
      }
    }
  }

  /** Join this voice room in listen-only mode (no mic permission required). */
  joinListenOnly(knownRemoteUsername?: string): void {
    if (this.disposed) return;
    this.ensureTransport();
    if (knownRemoteUsername) {
      const peerLower = knownRemoteUsername.trim().toLowerCase();
      if (peerLower && peerLower !== this.meLower) {
        const entry = this.getOrCreatePeer(peerLower, knownRemoteUsername);
        entry.micOn = true;
      }
    }
    this.error = null;
    this.transport?.send({
      type: 'hello',
      from: this.meLower,
      fromDisplay: this.meUsername,
      micOn: this.micOn,
      ts: Date.now(),
    });
    this.emit();
  }

  /** Turn local filtered microphone ON for this room (user or group). */
  async enableMic(): Promise<string | null> {
    if (this.disposed) return 'Voice session closed.';
    if (this.micOn && this.mic) return null;

    this.error = null;
    this.emit();
    try {
      const mic = await createProcessedMic(getVoiceSettings(), (_db, speaking) => {
        if (speaking !== this.localSpeaking) {
          this.localSpeaking = speaking;
          this.emit();
        }
      });

      if (this.disposed) {
        mic.stop();
        return null;
      }

      this.mic = mic;
      this.micOn = true;
      this.ensureTransport();

      for (const peer of this.peers.values()) {
        await peer.sender.replaceTrack(mic.track).catch(() => undefined);
      }

      this.transport?.send({
        type: 'hello',
        from: this.meLower,
        fromDisplay: this.meUsername,
        micOn: true,
        ts: Date.now(),
      });
      this.transport?.send({
        type: 'mic-state',
        from: this.meLower,
        fromDisplay: this.meUsername,
        micOn: true,
      });
      this.emit();
      return null;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not start microphone.';
      this.micOn = false;
      this.localSpeaking = false;
      this.error = message;
      this.emit();
      return message;
    }
  }

  /** Turn local microphone OFF (releases hardware mic immediately). Keeps receiving if others talk. */
  async disableMic(): Promise<void> {
    if (this.mic) {
      this.mic.stop();
      this.mic = null;
    }
    this.micOn = false;
    this.localSpeaking = false;
    this.error = null;

    for (const peer of this.peers.values()) {
      await peer.sender.replaceTrack(null).catch(() => undefined);
    }

    this.transport?.send({
      type: 'mic-state',
      from: this.meLower,
      fromDisplay: this.meUsername,
      micOn: false,
    });

    if (!this.isSpeakerAllowed()) {
      for (const key of [...this.peers.keys()]) this.disposePeer(key);
    } else {
      for (const [key, peer] of [...this.peers.entries()]) {
        if (!peer.micOn) this.disposePeer(key);
      }
    }
    this.emit();
  }

  hasAnyActiveRemote(): boolean {
    for (const peer of this.peers.values()) {
      if (peer.micOn) return true;
    }
    return false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeSettings?.();
    this.unsubscribeSettings = null;
    if (this.mic) {
      this.mic.stop();
      this.mic = null;
    }
    this.micOn = false;
    this.localSpeaking = false;
    this.transport?.send({ type: 'bye', from: this.meLower });
    this.transport?.close();
    this.transport = null;
    for (const key of [...this.peers.keys()]) {
      this.disposePeer(key);
    }
  }
}
