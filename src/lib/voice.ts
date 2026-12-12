import { subscribeRealtimeTopic, publishRealtime } from '@/lib/backend';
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
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const NOISE_GATE_HOLD_MS = 280;
const METER_INTERVAL_MS = 35;
const HANDSHAKE_RETRY_MS = 2500;
const AUDIO_UNLOCK_TIMEOUT_MS = 350;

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
  /** Username of a remote peer actively sharing their screen (available even while stream connects). */
  remoteScreenSharer: string | null;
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
  remoteScreenSharer: null,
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
 * Lightweight Realtime Broadcast transport (uses the self-hosted SSE relay online,
 * with automatic BroadcastChannel fallback in backend.ts when offline).
 */
export function createBroadcastTransport<T>(
  topic: string,
  eventName: string,
  onPayload: (payload: T) => void,
): BroadcastTransport<T> {
  let closed = false;
  const queue: T[] = [];
  let subscribed = false;

  const unsubscribe = subscribeRealtimeTopic<T>(
    topic,
    eventName,
    (payload) => {
      if (!closed) onPayload(payload);
    },
    () => {
      subscribed = true;
      while (queue.length > 0) {
        const next = queue.shift();
        if (next !== undefined) {
          void publishRealtime(topic, eventName, next);
        }
      }
    },
  );

  return {
    send: (payload: T) => {
      if (closed) return;
      if (!subscribed) {
        queue.push(payload);
        if (queue.length > 40) queue.shift();
        void publishRealtime(topic, eventName, payload);
        return;
      }
      void publishRealtime(topic, eventName, payload);
    },
    close: () => {
      if (closed) return;
      closed = true;
      queue.length = 0;
      unsubscribe();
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
  const topic = ringTopic(targetUsername);
  let closed = false;
  return {
    notify: (event) => {
      if (!closed) void publishRealtime(topic, 'ring', event);
    },
    close: () => {
      closed = true;
    },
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
 * Compute linear power ratio concentrated inside the human vocal band (100Hz..3800Hz)
 * vs audible spectrum (60Hz..8000Hz). Uses true linear power from float dB bins so deep
 * male and soft voices are never falsely rejected by noise-floor scaling.
 */
function computeSpeechBandRatio(
  analyser: AnalyserNode,
  sampleRate: number,
  freqDbBuffer: Float32Array<ArrayBuffer>,
): number {
  analyser.getFloatFrequencyData(freqDbBuffer);
  const binHz = sampleRate / analyser.fftSize;
  let speechPower = 0;
  let totalPower = 0;
  for (let i = 1; i < freqDbBuffer.length; i += 1) {
    const hz = i * binHz;
    if (hz < 60 || hz > 8000) continue;
    const db = freqDbBuffer[i];
    if (!Number.isFinite(db) || db <= -110) continue;
    const power = Math.pow(10, db / 10);
    totalPower += power;
    if (hz >= 100 && hz <= 3800) speechPower += power;
  }
  if (totalPower <= 1e-12) return 0;
  return speechPower / totalPower;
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
 *  - Vocal band-shaping (95Hz HPF + 2.1kHz speech presence + 4.8kHz LPF when voice isolation is ON)
 *  - Input Mic Gain (0%..200% amplification) into a smooth DynamicsCompressor
 *  - True linear-power Spectral VAD + Noise Gate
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

  // Create & resume AudioContext eagerly inside the user gesture before awaiting getUserMedia.
  const AudioCtx = getAudioContextClass();
  const ctx = new AudioCtx();
  void ctx.resume().catch(() => undefined);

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
    void ctx.close().catch(() => undefined);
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
    void ctx.close().catch(() => undefined);
    throw new Error('No audio input track available.');
  }

  if (ctx.state === 'suspended') {
    await Promise.race([
      ctx.resume().catch(() => undefined),
      new Promise<void>((resolve) => window.setTimeout(resolve, AUDIO_UNLOCK_TIMEOUT_MS)),
    ]);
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
  analyser.smoothingTimeConstant = 0.3;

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

    const hpFreq = next.voiceIsolation ? 95 : next.noiseSuppression ? 80 : 20;
    const lpFreq = next.voiceIsolation ? 4800 : next.noiseSuppression ? 7600 : 20000;
    highPass.frequency.setTargetAtTime(hpFreq, now, 0.02);
    lowPass.frequency.setTargetAtTime(lpFreq, now, 0.02);
    speechPresence.gain.setTargetAtTime(next.voiceIsolation ? 2.2 : 0, now, 0.02);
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
  const freqDbBuffer = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4));
  let gateOpen = !settings.noiseGate;
  let lastSpeechAt = 0;

  const meterTimer = window.setInterval(() => {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const db = measureDb(analyser, sampleBuffer);
    const nowMs = Date.now();
    const threshold = settings.noiseGateThresholdDb;
    const loudEnough = db >= threshold;
    const speechRatio = settings.voiceIsolation
      ? computeSpeechBandRatio(analyser, ctx.sampleRate, freqDbBuffer)
      : 1;
    // True linear vocal energy check: opens cleanly on human speech while rejecting out-of-band hum/hiss.
    const speechDetected =
      loudEnough && (!settings.voiceIsolation || db >= threshold + 10 || speechRatio >= 0.25);

    if (speechDetected) lastSpeechAt = nowMs;

    if (settings.noiseGate) {
      const shouldBeOpen = speechDetected || nowMs - lastSpeechAt <= NOISE_GATE_HOLD_MS;
      if (shouldBeOpen !== gateOpen) {
        gateOpen = shouldBeOpen;
        gateGain.gain.setTargetAtTime(
          gateOpen ? 1 : 0,
          ctx.currentTime,
          gateOpen ? 0.012 : 0.06,
        );
      }
      onLevel?.(db, gateOpen);
    } else {
      onLevel?.(db, db >= -54);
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
        monitorGain.gain.setTargetAtTime(
          enabled ? Math.min(2, settings.outputVolume) : 0,
          ctx.currentTime,
          0.02,
        );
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

interface ProcessedScreenAudioHandle {
  track: MediaStreamTrack;
  setVolume: (volume: number) => void;
  setEnabled: (enabled: boolean) => void;
  stop: () => void;
}

/**
 * Isolated outgoing screen-share system audio gain chain (0%..200%).
 * Never mixes with the microphone and never loops back to the sharer's speakers.
 */
function createProcessedScreenAudio(
  rawAudioTrack: MediaStreamTrack,
  initialVolume: number,
): ProcessedScreenAudioHandle {
  let volume = Math.max(0, Math.min(2, initialVolume));
  let enabled = true;

  try {
    const AudioCtx = getAudioContextClass();
    const ctx = new AudioCtx();
    void ctx.resume().catch(() => undefined);

    const rawStream = new MediaStream([rawAudioTrack]);
    const source = ctx.createMediaStreamSource(rawStream);
    const gainNode = ctx.createGain();
    gainNode.gain.value = volume;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;

    const destination = ctx.createMediaStreamDestination();
    const outputTrack = destination.stream.getAudioTracks()[0];

    source.connect(gainNode);
    gainNode.connect(limiter);
    limiter.connect(destination);

    let stopped = false;
    const syncGain = () => {
      if (stopped) return;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      gainNode.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.02);
      outputTrack.enabled = enabled;
    };

    return {
      track: outputTrack,
      setVolume: (nextVol) => {
        volume = Math.max(0, Math.min(2, nextVol));
        syncGain();
      },
      setEnabled: (nextEnabled) => {
        enabled = nextEnabled;
        syncGain();
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        rawAudioTrack.stop();
        destination.stream.getTracks().forEach((t) => t.stop());
        source.disconnect();
        gainNode.disconnect();
        limiter.disconnect();
        void ctx.close().catch(() => undefined);
      },
    };
  } catch {
    return {
      track: rawAudioTrack,
      setVolume: () => undefined,
      setEnabled: (nextEnabled) => {
        enabled = nextEnabled;
        rawAudioTrack.enabled = enabled;
      },
      stop: () => {
        rawAudioTrack.stop();
      },
    };
  }
}

/**
 * Amplifiable WebRTC remote audio output supporting 0%..200%+ gain (via Web Audio GainNode
 * + safety limiter) while attaching a muted <audio> sink to keep Chromium WebRTC decoding alive.
 * Automatically unlocks on the first user gesture and never hangs when autoplay is blocked.
 */
interface AmplifiedAudioOutput {
  setGain: (gain: number) => void;
  unlock: () => Promise<boolean>;
  isRunning: () => boolean;
  measureDb: () => number;
  dispose: () => void;
}

function createAmplifiedRemoteAudio(
  stream: MediaStream,
  initialGain: number,
  onAutoUnlocked?: () => void,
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
  let gestureBound = false;

  const unbindGesture = () => {
    if (!gestureBound) return;
    gestureBound = false;
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
  };

  const onGesture = () => {
    if (disposed) {
      unbindGesture();
      return;
    }
    void unlock().then((ok) => {
      if (ok) {
        unbindGesture();
        onAutoUnlocked?.();
      }
    });
  };

  const bindGesture = () => {
    if (gestureBound || disposed) return;
    gestureBound = true;
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
  };

  const unlock = async (): Promise<boolean> => {
    if (disposed) return false;
    try {
      await Promise.race([
        sinkAudio.play().catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, AUDIO_UNLOCK_TIMEOUT_MS)),
      ]);
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume().catch(() => undefined),
          new Promise<void>((resolve) => window.setTimeout(resolve, AUDIO_UNLOCK_TIMEOUT_MS)),
        ]);
      }
      const running = ctx.state === 'running';
      if (running) unbindGesture();
      else bindGesture();
      return running;
    } catch {
      bindGesture();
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
      isRunning: () => !disposed && ctx.state === 'running',
      measureDb: () => (disposed ? -100 : measureDb(analyser, sampleBuf)),
      dispose: () => {
        if (disposed) return;
        disposed = true;
        unbindGesture();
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
  /** Polite peer (meLower < peerLower) acts as Answerer; Impolite peer acts as Offerer. */
  polite: boolean;
  pc: RTCPeerConnection;
  micTransceiver: RTCRtpTransceiver | null;
  screenVideoTransceiver: RTCRtpTransceiver | null;
  screenAudioTransceiver: RTCRtpTransceiver | null;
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
  iceRestartCount: number;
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
 * - Deterministic Offerer/Answerer 3-transceiver layout keeps Mic (#0), Screen Video (#1),
 *   and Screen System Audio (#2) cleanly aligned with zero SDP glare or duplicate transceivers.
 * - Supports 0%..200% amplification for self mic, per-user voice, sharer screen audio, and viewer screen audio.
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
  private localScreenAudio: ProcessedScreenAudioHandle | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private handshakeTimer: number | null = null;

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
    let remoteScreenSharer: string | null = null;
    let remoteScreen: RemoteScreenShare | null = null;

    for (const peer of this.peers.values()) {
      if (peer.micOn) remoteActivePeers.push(peer.username);
      if (peer.speaking && !this.outputSuppressed) remoteSpeakingPeers.push(peer.username);
      if (peer.connected) anyConnected = true;
      if (peer.autoplayBlocked) anyAutoplayBlocked = true;
      if (peer.screenActive) {
        if (!remoteScreenSharer) remoteScreenSharer = peer.username;
        if (peer.screenVideoStream && !remoteScreen) {
          remoteScreen = {
            from: peer.username,
            stream: peer.screenVideoStream,
            hasAudio: peer.screenHasAudio,
            sharerAudioEnabled: peer.screenAudioEnabled,
          };
        }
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
      remoteScreenSharer,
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
    this.localScreenAudio?.setVolume(settings.localScreenAudioVolume);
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
    this.ensureHandshakeLoop();
  }

  private sendHello(toPeer?: string): void {
    this.transport?.send({
      type: 'hello',
      from: this.meLower,
      fromDisplay: this.meUsername,
      ...(toPeer ? { to: toPeer } : {}),
      micOn: this.micOn,
      screenOn: this.screenSharing,
      screenHasAudio: this.screenHasAudio,
      screenAudioOn: this.screenAudioEnabled,
      ts: Date.now(),
    });
  }

  private ensureHandshakeLoop(): void {
    if (this.handshakeTimer !== null || this.disposed) return;
    this.handshakeTimer = window.setInterval(() => {
      if (this.disposed || !this.transport) return;

      let anyDisconnected = false;
      for (const peer of this.peers.values()) {
        if (peer.connected) continue;
        anyDisconnected = true;
        const iceState = peer.pc.iceConnectionState;
        if (!peer.polite) {
          if (!peer.makingOffer) {
            if (peer.pc.signalingState === 'have-local-offer' && peer.pc.localDescription) {
              // Resend pending offer in case peer missed it while subscribing to SSE.
              this.transport?.send({
                type: 'offer',
                from: this.meLower,
                fromDisplay: this.meUsername,
                to: peer.key,
                sdp: peer.pc.localDescription.toJSON(),
              });
            } else if (
              peer.pc.signalingState === 'stable' &&
              iceState !== 'checking' &&
              iceState !== 'connected' &&
              iceState !== 'completed'
            ) {
              void this.negotiatePeer(peer, { iceRestart: peer.pc.localDescription !== null });
            }
          }
        } else if (!peer.pc.remoteDescription) {
          // Polite answerer keeps nudging offerer until the initial SDP offer arrives.
          this.sendHello(peer.key);
        }
      }

      if (!anyDisconnected && (this.micOn || this.screenSharing) && this.peers.size === 0) {
        this.sendHello();
      }
    }, HANDSHAKE_RETRY_MS);
  }

  private async syncLocalTracksOnPeer(entry: RemotePeerEntry): Promise<void> {
    if (entry.micTransceiver) {
      if (entry.micTransceiver.direction !== 'sendrecv') {
        entry.micTransceiver.direction = 'sendrecv';
      }
      await entry.micTransceiver.sender
        .replaceTrack(this.micOn && this.mic ? this.mic.track : null)
        .catch(() => undefined);
    }
    if (entry.screenVideoTransceiver) {
      if (entry.screenVideoTransceiver.direction !== 'sendrecv') {
        entry.screenVideoTransceiver.direction = 'sendrecv';
      }
      await entry.screenVideoTransceiver.sender
        .replaceTrack(this.screenSharing ? this.localScreenVideoTrack : null)
        .catch(() => undefined);
    }
    if (entry.screenAudioTransceiver) {
      if (entry.screenAudioTransceiver.direction !== 'sendrecv') {
        entry.screenAudioTransceiver.direction = 'sendrecv';
      }
      await entry.screenAudioTransceiver.sender
        .replaceTrack(this.screenSharing && this.localScreenAudio ? this.localScreenAudio.track : null)
        .catch(() => undefined);
    }
  }

  private bindRemoteTransceivers(entry: RemotePeerEntry): void {
    const transceivers = entry.pc.getTransceivers();
    if (!entry.micTransceiver && transceivers[0]) {
      entry.micTransceiver = transceivers[0];
    }
    if (!entry.screenVideoTransceiver && transceivers[1]) {
      entry.screenVideoTransceiver = transceivers[1];
    }
    if (!entry.screenAudioTransceiver && transceivers[2]) {
      entry.screenAudioTransceiver = transceivers[2];
    }
  }

  private ensureRemoteScreenMediaFromTransceivers(entry: RemotePeerEntry): void {
    if (entry.screenVideoTransceiver && !entry.screenVideoStream) {
      const videoTrack = entry.screenVideoTransceiver.receiver.track;
      if (videoTrack) {
        entry.screenVideoStream = new MediaStream([videoTrack]);
      }
    }
    if (entry.screenAudioTransceiver && !entry.screenAudioOutput) {
      const audioTrack = entry.screenAudioTransceiver.receiver.track;
      if (audioTrack) {
        this.attachRemoteScreenAudio(entry, new MediaStream([audioTrack]));
      }
    }
  }

  private getOrCreatePeer(peerLower: string, peerUsername: string): RemotePeerEntry {
    const existing = this.peers.get(peerLower);
    if (existing) {
      if (peerUsername) existing.username = peerUsername;
      return existing;
    }

    const polite = this.meLower < peerLower;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    // Only the Offerer (!polite) creates the 3 fixed transceivers upfront; the Answerer (polite)
    // binds to the exact 3 remote transceivers created by setRemoteDescription(offer) so both
    // sides share identical mid 0=mic, 1=screenVideo, 2=screenAudio with zero duplication/glare.
    let micTransceiver: RTCRtpTransceiver | null = null;
    let screenVideoTransceiver: RTCRtpTransceiver | null = null;
    let screenAudioTransceiver: RTCRtpTransceiver | null = null;

    if (!polite) {
      micTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
      screenVideoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
      screenAudioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
    }

    const entry: RemotePeerEntry = {
      key: peerLower,
      username: peerUsername || peerLower,
      polite,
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
      iceRestartCount: 0,
    };

    if (!polite) {
      void this.syncLocalTracksOnPeer(entry);
    }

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

    const syncConnectionState = () => {
      if (this.disposed) return;
      const conn = pc.connectionState;
      const ice = pc.iceConnectionState;
      const nowConnected = conn === 'connected' || ice === 'connected' || ice === 'completed';
      entry.connected = nowConnected;
      if (nowConnected) {
        entry.iceRestartCount = 0;
        this.error = null;
      } else if (conn === 'failed' || ice === 'failed') {
        entry.speaking = false;
        if (!entry.polite && entry.iceRestartCount < 2) {
          entry.iceRestartCount += 1;
          void this.negotiatePeer(entry, { iceRestart: true });
        }
      } else if (conn === 'closed' || ice === 'closed') {
        entry.speaking = false;
      }
      this.emit();
    };

    pc.onconnectionstatechange = syncConnectionState;
    pc.oniceconnectionstatechange = syncConnectionState;

    pc.ontrack = (event) => {
      if (this.disposed) return;
      this.bindRemoteTransceivers(entry);
      const track = event.track;
      const stream = new MediaStream([track]);
      const transceivers = pc.getTransceivers();
      const idx = transceivers.indexOf(event.transceiver);

      if (
        event.transceiver === entry.screenVideoTransceiver ||
        idx === 1 ||
        track.kind === 'video'
      ) {
        entry.screenVideoStream = stream;
        this.emit();
        return;
      }

      if (event.transceiver === entry.screenAudioTransceiver || idx === 2) {
        this.attachRemoteScreenAudio(entry, stream);
        return;
      }

      // Transceiver #0: remote voice microphone track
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
    const { output, unlockedPromise } = createAmplifiedRemoteAudio(stream, gain, () => {
      if (this.disposed) return;
      entry.autoplayBlocked = false;
      this.emit();
    });
    entry.voiceOutput = output;

    void unlockedPromise.then((ok) => {
      if (this.disposed) return;
      if (!ok && this.canHearVoice()) {
        entry.autoplayBlocked = true;
        this.emit();
      } else if (ok && entry.autoplayBlocked) {
        entry.autoplayBlocked = false;
        this.emit();
      }
    });

    entry.voiceMeterTimer = window.setInterval(() => {
      if (this.disposed) return;
      const db = output.measureDb();
      const speaking = entry.micOn && db >= -54;
      if (speaking !== entry.speaking) {
        entry.speaking = speaking;
        this.emit();
      }
    }, 90);
  }

  private attachRemoteScreenAudio(entry: RemotePeerEntry, stream: MediaStream): void {
    entry.screenAudioOutput?.dispose();
    const gain = this.computeScreenAudioGain(entry);
    const { output, unlockedPromise } = createAmplifiedRemoteAudio(stream, gain, () => {
      if (this.disposed) return;
      entry.autoplayBlocked = false;
      this.emit();
    });
    entry.screenAudioOutput = output;

    void unlockedPromise.then((ok) => {
      if (this.disposed) return;
      if (!ok && gain > 0) {
        entry.autoplayBlocked = true;
        this.emit();
      } else if (ok && entry.autoplayBlocked) {
        entry.autoplayBlocked = false;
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
    entry.pc.oniceconnectionstatechange = null;
    entry.pc.ontrack = null;
    entry.pc.close();
    this.peers.delete(peerLower);
    this.emit();
  }

  private async negotiatePeer(
    entry: RemotePeerEntry,
    options?: { iceRestart?: boolean },
  ): Promise<void> {
    if (this.disposed || entry.makingOffer || entry.polite) return;
    try {
      entry.makingOffer = true;
      await this.syncLocalTracksOnPeer(entry);
      const offer = await entry.pc.createOffer({ iceRestart: Boolean(options?.iceRestart) });
      if (this.disposed) return;
      await entry.pc.setLocalDescription(offer);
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
      // Transient glare / closed peer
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
        existing.voiceOutput?.setGain(this.computePeerVoiceGain(existing.username));
        if (msg.micOn && existing.voiceOutput && this.canHearVoice() && !existing.voiceOutput.isRunning()) {
          void existing.voiceOutput.unlock().then((ok) => {
            if (!this.disposed && !ok) {
              existing.autoplayBlocked = true;
              this.emit();
            }
          });
        }
        this.emit();
      } else if (msg.micOn && this.canHearVoice()) {
        const created = this.getOrCreatePeer(msg.from, msg.fromDisplay);
        created.micOn = true;
        if (!created.polite) void this.negotiatePeer(created);
        else this.sendHello(created.key);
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
        if (msg.active) {
          this.ensureRemoteScreenMediaFromTransceivers(existing);
        }
        // Keep video/audio receivers attached across stop -> re-share cycles; simply mute audio gain when stopped!
        const nextScreenGain = this.computeScreenAudioGain(existing);
        existing.screenAudioOutput?.setGain(nextScreenGain);
        if (msg.active && nextScreenGain > 0 && existing.screenAudioOutput && !existing.screenAudioOutput.isRunning()) {
          void existing.screenAudioOutput.unlock().then((ok) => {
            if (!this.disposed && !ok) {
              existing.autoplayBlocked = true;
              this.emit();
            }
          });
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
        if (!created.polite) void this.negotiatePeer(created);
        else this.sendHello(created.key);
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
      if (msg.screenOn) this.ensureRemoteScreenMediaFromTransceivers(entry);
      entry.screenAudioOutput?.setGain(this.computeScreenAudioGain(entry));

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

      if (!entry.polite && !entry.connected) {
        void this.negotiatePeer(entry, { iceRestart: entry.pc.localDescription !== null });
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
      if (msg.screenOn) this.ensureRemoteScreenMediaFromTransceivers(entry);
      entry.screenAudioOutput?.setGain(this.computeScreenAudioGain(entry));

      if (!entry.polite && !entry.connected) {
        void this.negotiatePeer(entry, { iceRestart: entry.pc.localDescription !== null });
      }
      this.emit();
      return;
    }

    if (msg.type === 'offer' || msg.type === 'answer') {
      const entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      const description = msg.sdp;

      if (description.type === 'offer' && !entry.polite) {
        // Impolite peer is always the Offerer; ignore unexpected reverse offers.
        return;
      }

      if (description.type === 'answer' && entry.pc.signalingState !== 'have-local-offer') {
        return;
      }

      try {
        await entry.pc.setRemoteDescription(description);
        this.bindRemoteTransceivers(entry);
        await this.flushCandidates(entry);

        if (description.type === 'offer') {
          await this.syncLocalTracksOnPeer(entry);
          const answer = await entry.pc.createAnswer();
          if (this.disposed) return;
          await entry.pc.setLocalDescription(answer);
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
        // Transient SDP timing — handshake retry loop will recover automatically
      }
      return;
    }

    if (msg.type === 'ice') {
      const entry = this.peers.get(msg.from);
      if (!entry) return;
      if (!entry.pc.remoteDescription) {
        entry.pendingCandidates.push(msg.candidate);
        return;
      }
      try {
        await entry.pc.addIceCandidate(msg.candidate);
      } catch {
        // Ignore stale ICE candidates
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

  /** Join or refresh room as listener / viewer (no mic or screen permission needed). */
  joinListenOnly(knownRemoteUsername?: string, screenActive = false): void {
    this.ensurePeerListening(knownRemoteUsername, !screenActive, screenActive);
  }

  /** Ensure we are subscribed and handshaking with an active remote speaker or screen sharer. */
  ensurePeerListening(
    knownRemoteUsername?: string,
    micActive = false,
    screenActive = false,
  ): void {
    if (this.disposed) return;
    this.ensureTransport();
    let shouldNegotiate: RemotePeerEntry | null = null;
    if (knownRemoteUsername) {
      const peerLower = knownRemoteUsername.trim().toLowerCase();
      if (peerLower && peerLower !== this.meLower) {
        const entry = this.getOrCreatePeer(peerLower, knownRemoteUsername);
        if (micActive) entry.micOn = true;
        if (screenActive) {
          entry.screenActive = true;
          this.ensureRemoteScreenMediaFromTransceivers(entry);
        }
        if (!entry.connected) shouldNegotiate = entry;
      }
    }
    this.error = null;
    this.sendHello(shouldNegotiate?.key);
    if (shouldNegotiate && !shouldNegotiate.polite && !shouldNegotiate.makingOffer) {
      void this.negotiatePeer(shouldNegotiate);
    }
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
        await this.syncLocalTracksOnPeer(peer);
        if (!peer.polite && !peer.connected) {
          void this.negotiatePeer(peer);
        }
      }

      this.sendHello();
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
      if (peer.micTransceiver) {
        await peer.micTransceiver.sender.replaceTrack(null).catch(() => undefined);
      }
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
   * Start screen sharing with optional isolated system audio (0%..200% gain, NEVER from mic,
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

      const rawAudioTrack = stream.getAudioTracks()[0] ?? null;
      const settings = getVoiceSettings();
      const processedAudio = rawAudioTrack
        ? createProcessedScreenAudio(rawAudioTrack, settings.localScreenAudioVolume)
        : null;

      this.localScreenStream = stream;
      this.localScreenVideoTrack = videoTrack;
      this.localScreenAudio = processedAudio;
      this.screenSharing = true;
      this.screenHasAudio = Boolean(processedAudio);
      this.screenAudioEnabled = Boolean(processedAudio);

      videoTrack.onended = () => {
        void this.stopScreenShare();
      };

      this.ensureTransport();
      for (const peer of this.peers.values()) {
        await this.syncLocalTracksOnPeer(peer);
        if (!peer.polite && !peer.connected) {
          void this.negotiatePeer(peer);
        }
      }

      this.sendHello();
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
    if (this.localScreenAudio) {
      this.localScreenAudio.stop();
      this.localScreenAudio = null;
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
      if (peer.screenVideoTransceiver) {
        await peer.screenVideoTransceiver.sender.replaceTrack(null).catch(() => undefined);
      }
      if (peer.screenAudioTransceiver) {
        await peer.screenAudioTransceiver.sender.replaceTrack(null).catch(() => undefined);
      }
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
    if (!this.screenSharing || !this.localScreenAudio) return;
    this.screenAudioEnabled = !this.screenAudioEnabled;
    this.localScreenAudio.setEnabled(this.screenAudioEnabled);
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
    if (this.handshakeTimer !== null) {
      window.clearInterval(this.handshakeTimer);
      this.handshakeTimer = null;
    }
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
    if (this.localScreenAudio) {
      this.localScreenAudio.stop();
      this.localScreenAudio = null;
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
