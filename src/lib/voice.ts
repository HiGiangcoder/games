import { supabase } from '@/lib/supabase';
import {
  getUserVolume,
  getVoiceSettings,
  isLocalSpeakerEnabled,
  subscribeVoiceSettings,
  type VoiceSettings,
} from '@/lib/voiceSettings';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const NOISE_GATE_HOLD_MS = 230;
const METER_INTERVAL_MS = 35;

export type VoiceConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface RemoteScreenShare {
  from: string;
  stream: MediaStream;
  hasAudio: boolean;
  sharerAudioEnabled: boolean;
}

export interface VoiceRoomSnapshot {
  status: VoiceConnectionStatus;
  micOn: boolean;
  localSpeaking: boolean;
  remoteMicOn: boolean;
  remoteSpeaking: boolean;
  remoteActivePeers: string[];
  remoteSpeakingPeers: string[];
  /** True when another room currently holds exclusive voice focus so this room's audio is paused. */
  pausedByOtherRoom: boolean;
  /** Local screen sharing state. */
  screenSharing: boolean;
  screenHasAudio: boolean;
  screenAudioEnabled: boolean;
  localScreenStream: MediaStream | null;
  /** Remote screen share currently being received in this room. */
  remoteScreen: RemoteScreenShare | null;
  /** Viewer's own toggle for hearing remote screen share system audio (default ON). */
  remoteScreenAudioEnabled: boolean;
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
  pausedByOtherRoom: false,
  screenSharing: false,
  screenHasAudio: false,
  screenAudioEnabled: true,
  localScreenStream: null,
  remoteScreen: null,
  remoteScreenAudioEnabled: true,
  autoplayBlocked: false,
  error: null,
};

export interface VoiceRingEvent {
  roomKind: 'dm' | 'group';
  groupId?: string;
  groupName?: string;
  from: string;
  fromUserId: string | null;
  active: boolean;
  screenActive?: boolean;
  ts: number;
}

type SignalMessage =
  | {
      type: 'hello';
      from: string;
      fromDisplay: string;
      to?: string;
      micOn: boolean;
      screenOn: boolean;
      screenHasAudio: boolean;
      screenAudioOn: boolean;
      ts: number;
    }
  | {
      type: 'hello-ack';
      from: string;
      fromDisplay: string;
      to: string;
      micOn: boolean;
      screenOn: boolean;
      screenHasAudio: boolean;
      screenAudioOn: boolean;
    }
  | { type: 'mic-state'; from: string; fromDisplay: string; micOn: boolean }
  | {
      type: 'screen-state';
      from: string;
      fromDisplay: string;
      active: boolean;
      hasAudio: boolean;
      audioEnabled: boolean;
    }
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

function getAudioContextClass(): typeof AudioContext {
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  );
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

/**
 * Estimate whether current microphone energy is concentrated in the human vocal band (250Hz..3400Hz)
 * vs broadband music/rumble/high-frequency artifacts.
 */
function computeSpeechBandRatio(
  analyser: AnalyserNode,
  sampleRate: number,
  freqBuffer: Uint8Array<ArrayBuffer>,
): number {
  analyser.getByteFrequencyData(freqBuffer);
  const binHz = sampleRate / analyser.fftSize;
  let speechEnergy = 0;
  let totalEnergy = 0;
  for (let i = 1; i < freqBuffer.length; i += 1) {
    const hz = i * binHz;
    const mag = freqBuffer[i];
    const power = mag * mag;
    if (hz <= 8000) totalEnergy += power;
    if (hz >= 250 && hz <= 3400) speechEnergy += power;
  }
  if (totalEnergy <= 1) return 0;
  return speechEnergy / totalEnergy;
}

export interface ProcessedMicHandle {
  track: MediaStreamTrack;
  stream: MediaStream;
  updateSettings: (settings: VoiceSettings) => void;
  setMonitorLoopback: (enabled: boolean) => void;
  stop: () => void;
}

/**
 * Acquire the physical microphone and process it through a Discord-style speech-only DSP chain:
 *  - Hardware AEC + Noise Suppression + AGC (prevents system/YouTube audio bleed)
 *  - Vocal band-shaping (110Hz HPF + 2.1kHz speech presence + 4.4kHz LPF when voice isolation is ON)
 *  - Input Mic Gain (0%..200% amplification) into a smooth DynamicsCompressor
 *  - Spectral Speech-Formant VAD + Noise Gate (mutes ambient noise/music between spoken phrases)
 *  - Optional self-monitoring loopback for Check Mic in Settings
 */
export async function createProcessedMic(
  initialSettings: VoiceSettings,
  onLevel?: (db: number, speaking: boolean) => void,
  options?: { monitorLoopback?: boolean },
): Promise<ProcessedMicHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Your browser does not support microphone capture.');
  }

  let settings = initialSettings;
  let monitorOn = Boolean(options?.monitorLoopback);
  let rawStream: MediaStream;

  try {
    rawStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: settings.echoCancellation || settings.voiceIsolation,
        noiseSuppression: settings.noiseSuppression || settings.voiceIsolation,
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

  const AudioCtx = getAudioContextClass();
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => undefined);
  }

  const source = ctx.createMediaStreamSource(rawStream);

  const highPass = ctx.createBiquadFilter();
  highPass.type = 'highpass';
  highPass.Q.value = 0.707;

  const speechPresence = ctx.createBiquadFilter();
  speechPresence.type = 'peaking';
  speechPresence.frequency.value = 2100;
  speechPresence.Q.value = 1.0;

  const lowPass = ctx.createBiquadFilter();
  lowPass.type = 'lowpass';
  lowPass.Q.value = 0.707;

  // 0%..200% microphone input gain
  const micGain = ctx.createGain();

  const compressor = ctx.createDynamicsCompressor();
  compressor.attack.value = 0.004;
  compressor.release.value = 0.15;
  compressor.knee.value = 16;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.35;

  const gateGain = ctx.createGain();
  gateGain.gain.value = settings.noiseGate ? 0 : 1;

  const destination = ctx.createMediaStreamDestination();
  const outputTrack = destination.stream.getAudioTracks()[0];

  // Optional loopback monitor for Settings -> Test Mic (hear your own voice!)
  const monitorGain = ctx.createGain();
  monitorGain.gain.value = monitorOn ? Math.min(2, settings.outputVolume) : 0;

  source.connect(highPass);
  highPass.connect(speechPresence);
  speechPresence.connect(lowPass);
  lowPass.connect(micGain);
  micGain.connect(compressor);
  compressor.connect(analyser);
  analyser.connect(gateGain);
  gateGain.connect(destination);
  gateGain.connect(monitorGain);
  monitorGain.connect(ctx.destination);

  const applyDsp = (next: VoiceSettings) => {
    settings = next;
    const now = ctx.currentTime;

    const hpFreq = next.voiceIsolation ? 110 : next.noiseSuppression ? 85 : 20;
    const lpFreq = next.voiceIsolation ? 4400 : next.noiseSuppression ? 7600 : 20000;
    highPass.frequency.setTargetAtTime(hpFreq, now, 0.02);
    lowPass.frequency.setTargetAtTime(lpFreq, now, 0.02);
    speechPresence.gain.setTargetAtTime(next.voiceIsolation ? 2.5 : 0, now, 0.02);
    micGain.gain.setTargetAtTime(Math.max(0, Math.min(2, next.micVolume)), now, 0.02);

    if (next.autoGainControl || next.micVolume > 1) {
      compressor.threshold.setTargetAtTime(-20, now, 0.02);
      compressor.ratio.setTargetAtTime(4, now, 0.02);
    } else {
      compressor.threshold.setTargetAtTime(-2, now, 0.02);
      compressor.ratio.setTargetAtTime(1.5, now, 0.02);
    }

    if (!next.noiseGate) {
      gateGain.gain.setTargetAtTime(1, now, 0.02);
    }

    monitorGain.gain.setTargetAtTime(monitorOn ? Math.min(2, next.outputVolume) : 0, now, 0.02);

    void rawTrack
      .applyConstraints({
        echoCancellation: next.echoCancellation || next.voiceIsolation,
        noiseSuppression: next.noiseSuppression || next.voiceIsolation,
        autoGainControl: next.autoGainControl,
      })
      .catch(() => undefined);
  };

  applyDsp(settings);

  const sampleBuffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
  const freqBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  let gateOpen = !settings.noiseGate;
  let lastSpeechAt = 0;

  const meterTimer = window.setInterval(() => {
    const db = measureDb(analyser, sampleBuffer);
    const nowMs = Date.now();
    const threshold = settings.noiseGateThresholdDb;
    const loudEnough = db >= threshold;
    const speechRatio = settings.voiceIsolation
      ? computeSpeechBandRatio(analyser, ctx.sampleRate, freqBuffer)
      : 1;
    // Allow loud speech directly, or require vocal-band dominance near the threshold to reject music/bleed.
    const speechDetected =
      loudEnough && (!settings.voiceIsolation || db >= threshold + 14 || speechRatio >= 0.4);

    if (speechDetected) lastSpeechAt = nowMs;

    if (settings.noiseGate) {
      const shouldBeOpen = speechDetected || nowMs - lastSpeechAt <= NOISE_GATE_HOLD_MS;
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
    setMonitorLoopback: (enabled) => {
      monitorOn = enabled;
      if (!stopped) {
        if (enabled && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
        monitorGain.gain.setTargetAtTime(enabled ? Math.min(2, settings.outputVolume) : 0, ctx.currentTime, 0.02);
      }
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(meterTimer);
      rawStream.getTracks().forEach((t) => t.stop());
      destination.stream.getTracks().forEach((t) => t.stop());
      source.disconnect();
      highPass.disconnect();
      speechPresence.disconnect();
      lowPass.disconnect();
      micGain.disconnect();
      compressor.disconnect();
      analyser.disconnect();
      gateGain.disconnect();
      monitorGain.disconnect();
      void ctx.close().catch(() => undefined);
    },
  };
}

/**
 * Amplifiable WebRTC remote audio output supporting 0%..200%+ gain (via Web Audio GainNode
 * + safety limiter) while attaching a muted <audio> sink to keep Chromium WebRTC decoding alive.
 */
interface AmplifiedAudioOutput {
  setGain: (gain: number) => void;
  unlock: () => Promise<boolean>;
  measureDb: () => number;
  dispose: () => void;
}

function createAmplifiedRemoteAudio(
  stream: MediaStream,
  initialGain: number,
): { output: AmplifiedAudioOutput; unlockedPromise: Promise<boolean> } {
  const sinkAudio = new Audio();
  sinkAudio.srcObject = stream;
  sinkAudio.muted = true; // Web Audio handles output so we can amplify cleanly past 100% up to 200%!
  sinkAudio.autoplay = true;
  sinkAudio.setAttribute('playsinline', 'true');

  const AudioCtx = getAudioContextClass();
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const gainNode = ctx.createGain();
  gainNode.gain.value = Math.max(0, Math.min(3, initialGain));

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;

  source.connect(analyser);
  source.connect(gainNode);
  gainNode.connect(limiter);
  limiter.connect(ctx.destination);

  const sampleBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
  let disposed = false;

  const unlock = async (): Promise<boolean> => {
    if (disposed) return false;
    try {
      await sinkAudio.play().catch(() => undefined);
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      return ctx.state === 'running';
    } catch {
      return false;
    }
  };

  const unlockedPromise = unlock();

  return {
    unlockedPromise,
    output: {
      setGain: (gain) => {
        if (disposed) return;
        const clamped = Math.max(0, Math.min(3, gain));
        gainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.02);
      },
      unlock,
      measureDb: () => (disposed ? -100 : measureDb(analyser, sampleBuf)),
      dispose: () => {
        if (disposed) return;
        disposed = true;
        sinkAudio.pause();
        sinkAudio.srcObject = null;
        source.disconnect();
        analyser.disconnect();
        gainNode.disconnect();
        limiter.disconnect();
        void ctx.close().catch(() => undefined);
      },
    },
  };
}

interface RemotePeerEntry {
  key: string;
  username: string;
  polite: boolean;
  pc: RTCPeerConnection;
  micTransceiver: RTCRtpTransceiver;
  screenVideoTransceiver: RTCRtpTransceiver;
  screenAudioTransceiver: RTCRtpTransceiver;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  voiceOutput: AmplifiedAudioOutput | null;
  voiceMeterTimer: number | null;
  screenVideoStream: MediaStream | null;
  screenAudioOutput: AmplifiedAudioOutput | null;
  micOn: boolean;
  speaking: boolean;
  screenActive: boolean;
  screenHasAudio: boolean;
  screenAudioEnabled: boolean;
  autoplayBlocked: boolean;
  connected: boolean;
}

/**
 * Extended DisplayMediaStreamOptions supporting Chromium screen-share audio isolation hints
 * (excludes capturing this web app's own tab audio to avoid feedback loops).
 */
interface ExtendedDisplayMediaOptions extends DisplayMediaStreamOptions {
  selfBrowserSurface?: 'include' | 'exclude';
  surfaceSwitching?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
}

/**
 * Unified WebRTC Voice + Screen Share Room supporting BOTH 1-1 DM and multi-user Group rooms.
 * - Separate transceivers keep Voice Mic (speech-only) and Screen Share System Audio 100% isolated.
 * - Supports 0%..200% amplification for self mic, per-user voice volume, and screen system audio.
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
  private localScreenStream: MediaStream | null = null;
  private localScreenVideoTrack: MediaStreamTrack | null = null;
  private localScreenAudioTrack: MediaStreamTrack | null = null;
  private unsubscribeSettings: (() => void) | null = null;

  private micOn = false;
  private localSpeaking = false;
  private screenSharing = false;
  private screenHasAudio = false;
  private screenAudioEnabled = true;
  private remoteScreenAudioEnabled = true;
  private outputSuppressed = false;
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
    let remoteScreen: RemoteScreenShare | null = null;

    for (const peer of this.peers.values()) {
      if (peer.micOn) remoteActivePeers.push(peer.username);
      if (peer.speaking && !this.outputSuppressed) remoteSpeakingPeers.push(peer.username);
      if (peer.connected) anyConnected = true;
      if (peer.autoplayBlocked) anyAutoplayBlocked = true;
      if (peer.screenActive && peer.screenVideoStream && !remoteScreen) {
        remoteScreen = {
          from: peer.username,
          stream: peer.screenVideoStream,
          hasAudio: peer.screenHasAudio,
          sharerAudioEnabled: peer.screenAudioEnabled,
        };
      }
    }

    let status: VoiceConnectionStatus = 'idle';
    if (this.error) {
      status = 'error';
    } else if (anyConnected) {
      status = 'connected';
    } else if (this.micOn || this.screenSharing || this.peers.size > 0 || this.transport !== null) {
      status = 'connecting';
    }

    return {
      status,
      micOn: this.micOn,
      localSpeaking: this.localSpeaking && this.micOn,
      remoteMicOn: remoteActivePeers.length > 0,
      remoteSpeaking: remoteSpeakingPeers.length > 0,
      remoteActivePeers,
      remoteSpeakingPeers,
      pausedByOtherRoom: this.outputSuppressed,
      screenSharing: this.screenSharing,
      screenHasAudio: this.screenHasAudio,
      screenAudioEnabled: this.screenAudioEnabled,
      localScreenStream: this.localScreenStream,
      remoteScreen,
      remoteScreenAudioEnabled: this.remoteScreenAudioEnabled,
      autoplayBlocked: anyAutoplayBlocked,
      error: this.error,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.onChange(this.getSnapshot());
  }

  private canHearVoice(settings = getVoiceSettings()): boolean {
    return !this.outputSuppressed && isLocalSpeakerEnabled(settings, this.roomKey);
  }

  private computePeerVoiceGain(peerUsername: string, settings = getVoiceSettings()): number {
    if (!this.canHearVoice(settings)) return 0;
    return settings.outputVolume * getUserVolume(settings, peerUsername);
  }

  private computeScreenAudioGain(peer: RemotePeerEntry, settings = getVoiceSettings()): number {
    if (!this.remoteScreenAudioEnabled || !peer.screenAudioEnabled || !peer.screenActive) return 0;
    return settings.screenAudioVolume;
  }

  /** Pause/resume incoming voice output when another room holds exclusive voice focus. */
  setOutputSuppressed(suppressed: boolean): void {
    if (this.outputSuppressed === suppressed) return;
    this.outputSuppressed = suppressed;
    this.applySettings(getVoiceSettings());
  }

  private applySettings(settings: VoiceSettings): void {
    this.mic?.updateSettings(settings);
    for (const peer of this.peers.values()) {
      peer.voiceOutput?.setGain(this.computePeerVoiceGain(peer.username, settings));
      peer.screenAudioOutput?.setGain(this.computeScreenAudioGain(peer, settings));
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
    // Fixed 3-transceiver layout keeps Mic Audio (#0), Screen Video (#1), and Screen System Audio (#2) cleanly isolated!
    const micTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const screenVideoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
    const screenAudioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });

    if (this.mic) {
      void micTransceiver.sender.replaceTrack(this.mic.track).catch(() => undefined);
    }
    if (this.localScreenVideoTrack) {
      void screenVideoTransceiver.sender.replaceTrack(this.localScreenVideoTrack).catch(() => undefined);
    }
    if (this.localScreenAudioTrack) {
      void screenAudioTransceiver.sender.replaceTrack(this.localScreenAudioTrack).catch(() => undefined);
    }

    const entry: RemotePeerEntry = {
      key: peerLower,
      username: peerUsername || peerLower,
      polite: this.meLower < peerLower,
      pc,
      micTransceiver,
      screenVideoTransceiver,
      screenAudioTransceiver,
      makingOffer: false,
      ignoreOffer: false,
      pendingCandidates: [],
      voiceOutput: null,
      voiceMeterTimer: null,
      screenVideoStream: null,
      screenAudioOutput: null,
      micOn: false,
      speaking: false,
      screenActive: false,
      screenHasAudio: false,
      screenAudioEnabled: true,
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
      const track = event.track;
      const stream = new MediaStream([track]);

      if (event.transceiver === entry.screenVideoTransceiver || track.kind === 'video') {
        entry.screenVideoStream = stream;
        this.emit();
        return;
      }

      if (event.transceiver === entry.screenAudioTransceiver) {
        this.attachRemoteScreenAudio(entry, stream);
        return;
      }

      // Default / Transceiver #0: remote voice microphone track
      this.attachRemoteVoice(entry, stream);
    };

    this.peers.set(peerLower, entry);
    return entry;
  }

  private attachRemoteVoice(entry: RemotePeerEntry, stream: MediaStream): void {
    if (entry.voiceMeterTimer !== null) {
      window.clearInterval(entry.voiceMeterTimer);
      entry.voiceMeterTimer = null;
    }
    entry.voiceOutput?.dispose();

    const gain = this.computePeerVoiceGain(entry.username);
    const { output, unlockedPromise } = createAmplifiedRemoteAudio(stream, gain);
    entry.voiceOutput = output;

    void unlockedPromise.then((ok) => {
      if (this.disposed) return;
      if (!ok && this.canHearVoice()) {
        entry.autoplayBlocked = true;
        this.emit();
      }
    });

    entry.voiceMeterTimer = window.setInterval(() => {
      if (this.disposed) return;
      const db = output.measureDb();
      const speaking = entry.micOn && db >= -52;
      if (speaking !== entry.speaking) {
        entry.speaking = speaking;
        this.emit();
      }
    }, 90);
  }

  private attachRemoteScreenAudio(entry: RemotePeerEntry, stream: MediaStream): void {
    entry.screenAudioOutput?.dispose();
    const gain = this.computeScreenAudioGain(entry);
    const { output, unlockedPromise } = createAmplifiedRemoteAudio(stream, gain);
    entry.screenAudioOutput = output;

    void unlockedPromise.then((ok) => {
      if (this.disposed) return;
      if (!ok && gain > 0) {
        entry.autoplayBlocked = true;
        this.emit();
      }
    });
  }

  async unlockPlayback(): Promise<void> {
    for (const peer of this.peers.values()) {
      const okVoice = peer.voiceOutput ? await peer.voiceOutput.unlock() : true;
      const okScreen = peer.screenAudioOutput ? await peer.screenAudioOutput.unlock() : true;
      peer.autoplayBlocked = !(okVoice && okScreen);
    }
    this.emit();
  }

  private disposePeer(peerLower: string): void {
    const entry = this.peers.get(peerLower);
    if (!entry) return;
    if (entry.voiceMeterTimer !== null) {
      window.clearInterval(entry.voiceMeterTimer);
      entry.voiceMeterTimer = null;
    }
    entry.voiceOutput?.dispose();
    entry.screenAudioOutput?.dispose();
    entry.screenVideoStream = null;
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
        if (!msg.micOn && !existing.screenActive && !this.micOn && !this.screenSharing) {
          this.disposePeer(msg.from);
          return;
        }
        this.emit();
      } else if (msg.micOn && this.canHearVoice()) {
        const created = this.getOrCreatePeer(msg.from, msg.fromDisplay);
        created.micOn = true;
        if (!created.polite) void this.negotiatePeer(created, { iceRestart: true });
        this.emit();
      }
      return;
    }

    if (msg.type === 'screen-state') {
      const existing = this.peers.get(msg.from);
      if (existing) {
        existing.screenActive = msg.active;
        existing.screenHasAudio = msg.hasAudio;
        existing.screenAudioEnabled = msg.audioEnabled;
        if (!msg.active) {
          existing.screenVideoStream = null;
          existing.screenAudioOutput?.dispose();
          existing.screenAudioOutput = null;
        } else {
          existing.screenAudioOutput?.setGain(this.computeScreenAudioGain(existing));
        }
        if (!existing.micOn && !existing.screenActive && !this.micOn && !this.screenSharing) {
          this.disposePeer(msg.from);
          return;
        }
        this.emit();
      } else if (msg.active) {
        const created = this.getOrCreatePeer(msg.from, msg.fromDisplay);
        created.screenActive = true;
        created.screenHasAudio = msg.hasAudio;
        created.screenAudioEnabled = msg.audioEnabled;
        if (!created.polite) void this.negotiatePeer(created, { iceRestart: true });
        this.emit();
      }
      return;
    }

    if (msg.type === 'hello') {
      const wantLink =
        this.micOn ||
        this.screenSharing ||
        msg.screenOn ||
        (msg.micOn && this.canHearVoice());
      if (!wantLink) return;
      const entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      entry.micOn = msg.micOn;
      entry.screenActive = msg.screenOn;
      entry.screenHasAudio = msg.screenHasAudio;
      entry.screenAudioEnabled = msg.screenAudioOn;
      this.transport?.send({
        type: 'hello-ack',
        from: this.meLower,
        fromDisplay: this.meUsername,
        to: msg.from,
        micOn: this.micOn,
        screenOn: this.screenSharing,
        screenHasAudio: this.screenHasAudio,
        screenAudioOn: this.screenAudioEnabled,
      });
      if (!entry.polite) {
        void this.negotiatePeer(entry, { iceRestart: true });
      }
      this.emit();
      return;
    }

    if (msg.type === 'hello-ack') {
      const wantLink =
        this.micOn ||
        this.screenSharing ||
        msg.screenOn ||
        (msg.micOn && this.canHearVoice());
      if (!wantLink) return;
      const entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      entry.micOn = msg.micOn;
      entry.screenActive = msg.screenOn;
      entry.screenHasAudio = msg.screenHasAudio;
      entry.screenAudioEnabled = msg.screenAudioOn;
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

  /** Join room as listener / viewer (no mic or screen permission needed). */
  joinListenOnly(knownRemoteUsername?: string, screenActive = false): void {
    if (this.disposed) return;
    this.ensureTransport();
    if (knownRemoteUsername) {
      const peerLower = knownRemoteUsername.trim().toLowerCase();
      if (peerLower && peerLower !== this.meLower) {
        const entry = this.getOrCreatePeer(peerLower, knownRemoteUsername);
        if (screenActive) entry.screenActive = true;
        else entry.micOn = true;
      }
    }
    this.error = null;
    this.transport?.send({
      type: 'hello',
      from: this.meLower,
      fromDisplay: this.meUsername,
      micOn: this.micOn,
      screenOn: this.screenSharing,
      screenHasAudio: this.screenHasAudio,
      screenAudioOn: this.screenAudioEnabled,
      ts: Date.now(),
    });
    this.emit();
  }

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
        await peer.micTransceiver.sender.replaceTrack(mic.track).catch(() => undefined);
      }

      this.transport?.send({
        type: 'hello',
        from: this.meLower,
        fromDisplay: this.meUsername,
        micOn: true,
        screenOn: this.screenSharing,
        screenHasAudio: this.screenHasAudio,
        screenAudioOn: this.screenAudioEnabled,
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

  async disableMic(): Promise<void> {
    if (this.mic) {
      this.mic.stop();
      this.mic = null;
    }
    this.micOn = false;
    this.localSpeaking = false;
    this.error = null;

    for (const peer of this.peers.values()) {
      await peer.micTransceiver.sender.replaceTrack(null).catch(() => undefined);
    }

    this.transport?.send({
      type: 'mic-state',
      from: this.meLower,
      fromDisplay: this.meUsername,
      micOn: false,
    });

    if (!this.screenSharing) {
      for (const [key, peer] of [...this.peers.entries()]) {
        if (!peer.screenActive && (!peer.micOn || !this.canHearVoice())) {
          this.disposePeer(key);
        }
      }
    }
    this.emit();
  }

  /**
   * Start screen sharing with optional isolated system audio (NEVER from the microphone,
   * and excludes this web tab by default to avoid self-web audio feedback).
   */
  async startScreenShare(): Promise<string | null> {
    if (this.disposed) return 'Session closed.';
    if (this.screenSharing && this.localScreenStream) return null;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      const msg = 'Screen sharing is not supported in this browser.';
      this.error = msg;
      this.emit();
      return msg;
    }

    this.error = null;
    try {
      const options: ExtendedDisplayMediaOptions = {
        video: {
          frameRate: { ideal: 24, max: 30 },
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
        systemAudio: 'include',
      };

      const stream = await navigator.mediaDevices.getDisplayMedia(options);
      if (this.disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return null;
      }

      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        stream.getTracks().forEach((t) => t.stop());
        return 'No screen video track selected.';
      }

      const audioTrack = stream.getAudioTracks()[0] ?? null;
      this.localScreenStream = stream;
      this.localScreenVideoTrack = videoTrack;
      this.localScreenAudioTrack = audioTrack;
      this.screenSharing = true;
      this.screenHasAudio = Boolean(audioTrack);
      this.screenAudioEnabled = Boolean(audioTrack);

      videoTrack.onended = () => {
        void this.stopScreenShare();
      };

      this.ensureTransport();
      for (const peer of this.peers.values()) {
        await peer.screenVideoTransceiver.sender.replaceTrack(videoTrack).catch(() => undefined);
        if (audioTrack) {
          await peer.screenAudioTransceiver.sender.replaceTrack(audioTrack).catch(() => undefined);
        }
      }

      this.transport?.send({
        type: 'hello',
        from: this.meLower,
        fromDisplay: this.meUsername,
        micOn: this.micOn,
        screenOn: true,
        screenHasAudio: this.screenHasAudio,
        screenAudioOn: this.screenAudioEnabled,
        ts: Date.now(),
      });
      this.transport?.send({
        type: 'screen-state',
        from: this.meLower,
        fromDisplay: this.meUsername,
        active: true,
        hasAudio: this.screenHasAudio,
        audioEnabled: this.screenAudioEnabled,
      });

      this.emit();
      return null;
    } catch (err) {
      const domErr = err as { name?: string };
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'AbortError') {
        return null; // User cancelled screen picker quietly
      }
      const msg = err instanceof Error ? err.message : 'Could not start screen share.';
      this.error = msg;
      this.emit();
      return msg;
    }
  }

  async stopScreenShare(): Promise<void> {
    if (this.localScreenVideoTrack) {
      this.localScreenVideoTrack.onended = null;
      this.localScreenVideoTrack.stop();
      this.localScreenVideoTrack = null;
    }
    if (this.localScreenAudioTrack) {
      this.localScreenAudioTrack.stop();
      this.localScreenAudioTrack = null;
    }
    if (this.localScreenStream) {
      this.localScreenStream.getTracks().forEach((t) => t.stop());
      this.localScreenStream = null;
    }

    const wasSharing = this.screenSharing;
    this.screenSharing = false;
    this.screenHasAudio = false;
    this.screenAudioEnabled = false;

    for (const peer of this.peers.values()) {
      await peer.screenVideoTransceiver.sender.replaceTrack(null).catch(() => undefined);
      await peer.screenAudioTransceiver.sender.replaceTrack(null).catch(() => undefined);
    }

    if (wasSharing) {
      this.transport?.send({
        type: 'screen-state',
        from: this.meLower,
        fromDisplay: this.meUsername,
        active: false,
        hasAudio: false,
        audioEnabled: false,
      });
    }

    if (!this.micOn) {
      for (const [key, peer] of [...this.peers.entries()]) {
        if (!peer.screenActive && (!peer.micOn || !this.canHearVoice())) {
          this.disposePeer(key);
        }
      }
    }
    this.emit();
  }

  /** Sharer toggles ONLY the system audio track of their screen share (independent from mic). */
  toggleLocalScreenAudio(): void {
    if (!this.screenSharing || !this.localScreenAudioTrack) return;
    this.screenAudioEnabled = !this.screenAudioEnabled;
    this.localScreenAudioTrack.enabled = this.screenAudioEnabled;
    this.transport?.send({
      type: 'screen-state',
      from: this.meLower,
      fromDisplay: this.meUsername,
      active: true,
      hasAudio: true,
      audioEnabled: this.screenAudioEnabled,
    });
    this.emit();
  }

  /** Viewer toggles hearing the remote screen share's system audio (independent from voice speaker). */
  toggleRemoteScreenAudio(): void {
    this.remoteScreenAudioEnabled = !this.remoteScreenAudioEnabled;
    const settings = getVoiceSettings();
    for (const peer of this.peers.values()) {
      peer.screenAudioOutput?.setGain(this.computeScreenAudioGain(peer, settings));
      if (this.remoteScreenAudioEnabled) {
        void peer.screenAudioOutput?.unlock();
      }
    }
    this.emit();
  }

  hasAnyActiveRemote(): boolean {
    for (const peer of this.peers.values()) {
      if (peer.micOn || peer.screenActive) return true;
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
    if (this.localScreenVideoTrack) {
      this.localScreenVideoTrack.onended = null;
      this.localScreenVideoTrack.stop();
      this.localScreenVideoTrack = null;
    }
    if (this.localScreenAudioTrack) {
      this.localScreenAudioTrack.stop();
      this.localScreenAudioTrack = null;
    }
    if (this.localScreenStream) {
      this.localScreenStream.getTracks().forEach((t) => t.stop());
      this.localScreenStream = null;
    }
    this.micOn = false;
    this.localSpeaking = false;
    this.screenSharing = false;
    this.transport?.send({ type: 'bye', from: this.meLower });
    this.transport?.close();
    this.transport = null;
    for (const key of [...this.peers.keys()]) {
      this.disposePeer(key);
    }
  }
}
