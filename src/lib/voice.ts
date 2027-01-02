import { backendFetch, subscribeRealtimeTopic, publishRealtime } from '@/lib/backend';
import {
  createSpeechGateNode,
  tuneVoiceOpusSdp,
  type MicMeterSnapshot,
} from '@/lib/voiceDsp';
import {
  getUserVolume,
  getVoiceSettings,
  isLocalSpeakerEnabled,
  subscribeVoiceSettings,
  type VoiceSettings,
} from '@/lib/voiceSettings';
import {
  createVoiceRelayReceiver,
  createVoiceRelaySender,
  type VoiceRelayFrame,
  type VoiceRelayReceiver,
  type VoiceRelaySender,
} from '@/lib/voiceRelay';

export type { MicMeterSnapshot } from '@/lib/voiceDsp';

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function buildFallbackIceServers(): { iceServers: RTCIceServer[]; hasTurn: boolean } {
  const servers: RTCIceServer[] = [...DEFAULT_STUN_SERVERS];
  let hasTurn = false;
  const envUrls = String((import.meta.env.VITE_TURN_URLS as string | undefined) ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  const envUser = String((import.meta.env.VITE_TURN_USERNAME as string | undefined) ?? '').trim();
  const envCred = String((import.meta.env.VITE_TURN_CREDENTIAL as string | undefined) ?? '').trim();
  if (envUrls.length > 0 && envUser && envCred) {
    servers.push({ urls: envUrls, username: envUser, credential: envCred });
    hasTurn = true;
  }
  return { iceServers: servers, hasTurn };
}

const initialIceConfig = buildFallbackIceServers();
let cachedIceServers: RTCIceServer[] = initialIceConfig.iceServers;
let cachedHasTurn = initialIceConfig.hasTurn;
let iceConfigExpiresAt = 0;
let iceConfigInFlight: Promise<RTCIceServer[]> | null = null;

/**
 * Load STUN + optional TURN credentials from `/api/voice/ice-servers` (cached).
 * Never throws and caps latency at 2s so mic startup stays snappy even offline.
 */
export async function loadVoiceIceServers(forceRefresh = false): Promise<RTCIceServer[]> {
  if (!forceRefresh && Date.now() < iceConfigExpiresAt) {
    return cachedIceServers;
  }
  if (!forceRefresh && iceConfigInFlight) {
    return iceConfigInFlight;
  }
  const run = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 2000)
        : null;
    try {
      const data = await backendFetch<{
        iceServers?: RTCIceServer[];
        hasTurn?: boolean;
        ttlSeconds?: number;
      }>('/api/voice/ice-servers', controller ? { signal: controller.signal } : undefined);
      if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
        const serverHasTurn = Boolean(data.hasTurn);
        if (!serverHasTurn && initialIceConfig.hasTurn) {
          const fallbackTurns = initialIceConfig.iceServers.filter((s) => {
            const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
            return urls.some((u) => /^turns?:/i.test(u));
          });
          cachedIceServers = [...data.iceServers, ...fallbackTurns];
          cachedHasTurn = true;
        } else {
          cachedIceServers = data.iceServers;
          cachedHasTurn = serverHasTurn || initialIceConfig.hasTurn;
        }
        const ttlMs = Math.max(60_000, Math.min(10 * 60_000, Number(data.ttlSeconds || 600) * 500));
        iceConfigExpiresAt = Date.now() + ttlMs;
      }
    } catch {
      // Offline / dev fallback: keep built-in STUN (+ optional VITE_TURN_*).
      iceConfigExpiresAt = Date.now() + 60_000;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
      iceConfigInFlight = null;
    }
    return cachedIceServers;
  })();
  iceConfigInFlight = run;
  return run;
}

const HANDSHAKE_RETRY_MS = 2500;
const OFFER_RESEND_MIN_MS = 1800;
const ICE_RESTART_COOLDOWN_MS = 7000;
const CONNECT_TIMEOUT_MS = 16000;
const RELAY_FALLBACK_NO_TURN_MS = 7500;
const RELAY_FALLBACK_WITH_TURN_MS = 12000;
const CANDIDATE_REPLAY_INTERVAL_MS = 3000;
const MAX_RELAY_POST_IN_FLIGHT = 3;
const AUDIO_UNLOCK_TIMEOUT_MS = 350;

export function ensureIceServersReady(): Promise<void> {
  if (iceConfigExpiresAt !== 0) return Promise.resolve();
  return loadVoiceIceServers().then(() => undefined);
}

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
  /** Active voice transport path ('p2p' direct WebRTC, 'relay' HTTPS/SSE fallback, or 'none'). */
  transportMode: 'none' | 'p2p' | 'relay';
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
  transportMode: 'none',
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
  | { type: 'relay-mode'; from: string; fromDisplay: string; to: string; enabled: boolean }
  | { type: 'voice-audio'; from: string; seq: number; sr: number; data: string }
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

interface SinkTarget {
  setSinkId?: (sinkId: string) => Promise<void>;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
}

export interface AudioDeviceList {
  inputs: AudioDeviceOption[];
  outputs: AudioDeviceOption[];
  labelsUnlocked: boolean;
  supportsOutputSelection: boolean;
}

function supportsAudioContextSinkId(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const AudioCtx = getAudioContextClass();
    return Boolean(AudioCtx && typeof (AudioCtx.prototype as SinkTarget).setSinkId === 'function');
  } catch {
    return false;
  }
}

function supportsMediaElementSinkId(): boolean {
  if (typeof HTMLMediaElement === 'undefined') return false;
  return typeof (HTMLMediaElement.prototype as unknown as SinkTarget).setSinkId === 'function';
}

/** True when the browser allows routing voice/speaker playback to a specific output device. */
export function supportsAudioOutputSelection(): boolean {
  return supportsAudioContextSinkId() || supportsMediaElementSinkId();
}

async function applySinkIdToContextOrElement(
  ctx: AudioContext,
  fallbackAudio: HTMLAudioElement | null,
  deviceId: string,
): Promise<void> {
  const sinkId = deviceId && deviceId !== 'default' ? deviceId : '';
  const sinkCtx = ctx as unknown as SinkTarget;
  if (typeof sinkCtx.setSinkId === 'function') {
    await sinkCtx.setSinkId(sinkId).catch(() => undefined);
    return;
  }
  const sinkEl = fallbackAudio as unknown as SinkTarget | null;
  if (sinkEl && typeof sinkEl.setSinkId === 'function') {
    await sinkEl.setSinkId(sinkId).catch(() => undefined);
  }
}

/** Enumerate available microphones (`audioinput`) and speakers (`audiooutput`). */
export async function listAudioDevices(): Promise<AudioDeviceList> {
  const canPickOutput = supportsAudioOutputSelection();
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return {
      inputs: [],
      outputs: [],
      labelsUnlocked: false,
      supportsOutputSelection: canPickOutput,
    };
  }
  try {
    const raw = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceOption[] = [];
    const outputs: AudioDeviceOption[] = [];
    const seenInputs = new Set<string>();
    const seenOutputs = new Set<string>();
    let anyLabel = false;

    for (const dev of raw) {
      if (dev.kind !== 'audioinput' && dev.kind !== 'audiooutput') continue;
      const id = dev.deviceId?.trim() || '';
      // Skip browser pseudo-aliases since the UI already offers an explicit "System Default" option.
      if (!id || id === 'default' || id === 'communications') continue;
      const rawLabel = dev.label?.trim() || '';
      if (rawLabel) anyLabel = true;

      if (dev.kind === 'audioinput') {
        if (seenInputs.has(id)) continue;
        seenInputs.add(id);
        inputs.push({
          deviceId: id,
          label: rawLabel || `Microphone ${inputs.length + 1}`,
          kind: 'audioinput',
        });
      } else {
        if (seenOutputs.has(id)) continue;
        seenOutputs.add(id);
        outputs.push({
          deviceId: id,
          label: rawLabel || `Speaker ${outputs.length + 1}`,
          kind: 'audiooutput',
        });
      }
    }

    return {
      inputs,
      outputs,
      labelsUnlocked: anyLabel,
      supportsOutputSelection: canPickOutput,
    };
  } catch {
    return {
      inputs: [],
      outputs: [],
      labelsUnlocked: false,
      supportsOutputSelection: canPickOutput,
    };
  }
}

/**
 * Briefly request microphone permission so browsers expose real hardware device names
 * (e.g. headset / USB mic names), immediately release the stream, and re-enumerate.
 */
export async function unlockAudioDeviceLabels(): Promise<AudioDeviceList> {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const temp = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      temp.getTracks().forEach((track) => track.stop());
    } catch {
      // User denied or no mic available; still return whatever enumerateDevices exposes.
    }
  }
  return listAudioDevices();
}

/** Subscribe to hardware hot-plug / unplug events (`devicechange`). */
export function subscribeAudioDevices(onChange: () => void): () => void {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) {
    return () => undefined;
  }
  navigator.mediaDevices.addEventListener('devicechange', onChange);
  return () => {
    navigator.mediaDevices.removeEventListener('devicechange', onChange);
  };
}

/** Play a short, pleasant 2-note chime through the selected output device so users can verify it. */
export async function playTestSpeakerTone(outputDeviceId: string, volume = 1): Promise<void> {
  if (typeof window === 'undefined') return;
  const AudioCtx = getAudioContextClass();
  const ctx = new AudioCtx();
  const useElementSink = !supportsAudioContextSinkId() && supportsMediaElementSinkId();
  let sinkEl: HTMLAudioElement | null = null;
  let streamDest: MediaStreamAudioDestinationNode | null = null;

  try {
    if (useElementSink) {
      streamDest = ctx.createMediaStreamDestination();
      sinkEl = new Audio();
      sinkEl.srcObject = streamDest.stream;
      sinkEl.autoplay = true;
      sinkEl.setAttribute('playsinline', 'true');
      await applySinkIdToContextOrElement(ctx, sinkEl, outputDeviceId);
      await sinkEl.play().catch(() => undefined);
    } else {
      await applySinkIdToContextOrElement(ctx, null, outputDeviceId);
    }

    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }

    const master = ctx.createGain();
    const clampedVol = Math.max(0.05, Math.min(2, volume));
    master.gain.value = 0.22 * clampedVol;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.ratio.value = 10;

    master.connect(limiter);
    if (streamDest) limiter.connect(streamDest);
    else limiter.connect(ctx.destination);

    const now = ctx.currentTime + 0.02;
    const notes = [
      { freq: 523.25, start: now, dur: 0.19 }, // C5
      { freq: 783.99, start: now + 0.16, dur: 0.28 }, // G5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, note.start);
      env.gain.setValueAtTime(0.0001, note.start);
      env.gain.exponentialRampToValueAtTime(1, note.start + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, note.start + note.dur);
      osc.connect(env);
      env.connect(master);
      osc.start(note.start);
      osc.stop(note.start + note.dur + 0.02);
    }

    await new Promise<void>((resolve) => window.setTimeout(resolve, 560));
  } finally {
    if (sinkEl) {
      sinkEl.pause();
      sinkEl.srcObject = null;
    }
    streamDest?.stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => undefined);
  }
}

/**
 * Lightweight Realtime Broadcast transport (uses the self-hosted SSE relay online,
 * with automatic BroadcastChannel fallback in backend.ts when offline).
 */
export function createBroadcastTransport<T>(
  topic: string,
  eventName: string,
  onPayload: (payload: T) => void,
  onDenied?: () => void,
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
    () => {
      if (!closed) onDenied?.();
    },
  );

  return {
    send: (payload: T) => {
      if (closed) return;
      if (!subscribed) {
        queue.push(payload);
        if (queue.length > 40) queue.shift();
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

interface ExtendedAudioConstraints extends MediaTrackConstraints {
  voiceIsolation?: boolean;
}

export interface ProcessedMicHandle {
  track: MediaStreamTrack;
  stream: MediaStream;
  audioContext: AudioContext;
  outputNode: AudioNode;
  updateSettings: (settings: VoiceSettings) => void;
  setMonitorLoopback: (enabled: boolean) => void;
  stop: () => void;
}

/**
 * Acquire the physical microphone and process it through a broadcast-grade speech DSP chain:
 *  - Native OS/hardware voiceIsolation + AEC + Noise Suppression + AGC
 *  - Steep 4th-order 85Hz HPF (24 dB/oct rumble & hum cut), 280Hz de-mud cut, 2.6kHz presence, 9.5kHz LPF
 *  - Input Mic Gain (0%..200% amplification) into a smooth DynamicsCompressor
 *  - Off-main-thread AudioWorklet with 12ms lookahead (zero clipped consonants), adaptive room noise floor,
 *    4.5 dB hysteresis, and mechanical keyboard / mouse click rejection
 *  - Opus speech contentHint + optional routed loopback monitor for Settings -> Check Mic
 */
export async function createProcessedMic(
  initialSettings: VoiceSettings,
  onLevel?: (db: number, speaking: boolean, meter?: MicMeterSnapshot) => void,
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

  const audioConstraints: ExtendedAudioConstraints = {
    ...(settings.inputDeviceId ? { deviceId: { ideal: settings.inputDeviceId } } : {}),
    echoCancellation: settings.echoCancellation || settings.voiceIsolation,
    noiseSuppression: settings.noiseSuppression || settings.voiceIsolation,
    autoGainControl: settings.autoGainControl,
    voiceIsolation: settings.voiceIsolation,
    channelCount: 1,
    sampleRate: { ideal: 48000 },
  };

  try {
    rawStream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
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

  // Cascaded 4th-order Linkwitz-Riley high-pass (24 dB/oct): removes 50/60Hz hum, AC & desk thumps
  const highPassA = ctx.createBiquadFilter();
  highPassA.type = 'highpass';
  highPassA.Q.value = 0.707;

  const highPassB = ctx.createBiquadFilter();
  highPassB.type = 'highpass';
  highPassB.Q.value = 0.707;

  // Subtle de-mud cut removes boxy room resonance
  const deMud = ctx.createBiquadFilter();
  deMud.type = 'peaking';
  deMud.frequency.value = 280;
  deMud.Q.value = 1.2;

  // Gentle vocal clarity presence boost
  const speechPresence = ctx.createBiquadFilter();
  speechPresence.type = 'peaking';
  speechPresence.frequency.value = 2600;
  speechPresence.Q.value = 0.9;

  // Natural air-preserving LPF (9.5kHz cuts hiss/whine without muffled phone tone)
  const lowPass = ctx.createBiquadFilter();
  lowPass.type = 'lowpass';
  lowPass.Q.value = 0.707;

  // 0%..200% microphone input gain
  const micGain = ctx.createGain();

  const compressor = ctx.createDynamicsCompressor();
  compressor.attack.value = 0.005;
  compressor.release.value = 0.14;
  compressor.knee.value = 18;

  const speechGate = await createSpeechGateNode(ctx, settings, (meter) => {
    onLevel?.(meter.db, meter.speaking, meter);
  });

  const destination = ctx.createMediaStreamDestination();
  const outputTrack = destination.stream.getAudioTracks()[0];
  if (outputTrack && 'contentHint' in outputTrack) {
    try {
      outputTrack.contentHint = 'speech';
    } catch {
      // Ignore on browsers where contentHint is read-only
    }
  }

  // Optional loopback monitor for Settings -> Check Mic (routed to chosen output device!)
  const monitorGain = ctx.createGain();
  monitorGain.gain.value = monitorOn ? Math.min(2, settings.outputVolume) : 0;

  const useElementMonitorSink = !supportsAudioContextSinkId() && supportsMediaElementSinkId();
  let monitorStreamDest: MediaStreamAudioDestinationNode | null = null;
  let monitorAudioEl: HTMLAudioElement | null = null;

  source.connect(highPassA);
  highPassA.connect(highPassB);
  highPassB.connect(deMud);
  deMud.connect(speechPresence);
  speechPresence.connect(lowPass);
  lowPass.connect(micGain);
  micGain.connect(compressor);
  compressor.connect(speechGate.inputNode);
  speechGate.outputNode.connect(destination);
  speechGate.outputNode.connect(monitorGain);

  if (useElementMonitorSink) {
    monitorStreamDest = ctx.createMediaStreamDestination();
    monitorGain.connect(monitorStreamDest);
    monitorAudioEl = new Audio();
    monitorAudioEl.srcObject = monitorStreamDest.stream;
    monitorAudioEl.autoplay = true;
    monitorAudioEl.setAttribute('playsinline', 'true');
    if (monitorOn) void monitorAudioEl.play().catch(() => undefined);
  } else {
    monitorGain.connect(ctx.destination);
  }

  let appliedOutputDeviceId = settings.outputDeviceId;
  void applySinkIdToContextOrElement(ctx, monitorAudioEl, appliedOutputDeviceId);

  const applyDsp = (next: VoiceSettings) => {
    settings = next;
    const now = ctx.currentTime;

    const strength = Math.max(0, Math.min(100, next.noiseFilterStrength)) / 100;
    const hpFreq = next.voiceIsolation
      ? 60 + strength * 35
      : next.noiseSuppression
        ? 55 + strength * 24
        : 20;
    const lpFreq = next.voiceIsolation
      ? 14000 - strength * 6000
      : next.noiseSuppression
        ? 15500 - strength * 4500
        : 20000;
    highPassA.frequency.setTargetAtTime(hpFreq, now, 0.02);
    highPassB.frequency.setTargetAtTime(hpFreq, now, 0.02);
    deMud.gain.setTargetAtTime(next.voiceIsolation ? -(0.8 + strength * 1.6) : 0, now, 0.02);
    speechPresence.gain.setTargetAtTime(next.voiceIsolation ? 1.0 + strength * 1.6 : 0, now, 0.02);
    lowPass.frequency.setTargetAtTime(lpFreq, now, 0.02);
    micGain.gain.setTargetAtTime(Math.max(0, Math.min(2, next.micVolume)), now, 0.02);

    if (next.autoGainControl || next.micVolume > 1) {
      compressor.threshold.setTargetAtTime(-20, now, 0.02);
      compressor.ratio.setTargetAtTime(3.6, now, 0.02);
    } else {
      compressor.threshold.setTargetAtTime(-2, now, 0.02);
      compressor.ratio.setTargetAtTime(1.5, now, 0.02);
    }

    speechGate.updateSettings(next);
    monitorGain.gain.setTargetAtTime(monitorOn ? Math.min(2, next.outputVolume) : 0, now, 0.02);

    if (next.outputDeviceId !== appliedOutputDeviceId) {
      appliedOutputDeviceId = next.outputDeviceId;
      void applySinkIdToContextOrElement(ctx, monitorAudioEl, appliedOutputDeviceId);
    }

    const updatedConstraints: ExtendedAudioConstraints = {
      echoCancellation: next.echoCancellation || next.voiceIsolation,
      noiseSuppression: next.noiseSuppression || next.voiceIsolation,
      autoGainControl: next.autoGainControl,
      voiceIsolation: next.voiceIsolation,
    };
    void rawTrack.applyConstraints(updatedConstraints).catch(() => undefined);
  };

  applyDsp(settings);

  let stopped = false;

  return {
    track: outputTrack,
    stream: destination.stream,
    audioContext: ctx,
    outputNode: speechGate.outputNode,
    updateSettings: (next) => {
      if (!stopped) applyDsp(next);
    },
    setMonitorLoopback: (enabled) => {
      monitorOn = enabled;
      if (!stopped) {
        if (enabled && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
        if (enabled && monitorAudioEl) void monitorAudioEl.play().catch(() => undefined);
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
      speechGate.dispose();
      if (monitorAudioEl) {
        monitorAudioEl.pause();
        monitorAudioEl.srcObject = null;
      }
      monitorStreamDest?.stream.getTracks().forEach((t) => t.stop());
      rawStream.getTracks().forEach((t) => t.stop());
      destination.stream.getTracks().forEach((t) => t.stop());
      source.disconnect();
      highPassA.disconnect();
      highPassB.disconnect();
      deMud.disconnect();
      speechPresence.disconnect();
      lowPass.disconnect();
      micGain.disconnect();
      compressor.disconnect();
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
    if (outputTrack && 'contentHint' in outputTrack) {
      try {
        outputTrack.contentHint = 'music';
      } catch {
        // Ignore on browsers where contentHint is read-only
      }
    }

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
  setOutputDevice: (deviceId: string) => void;
  unlock: () => Promise<boolean>;
  isRunning: () => boolean;
  measureDb: () => number;
  dispose: () => void;
}

function createAmplifiedRemoteAudio(
  stream: MediaStream,
  initialGain: number,
  initialOutputDeviceId: string,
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

  // Use AudioContext.setSinkId on Chromium 110+; fall back to routed <audio> element when only HTMLMediaElement.setSinkId exists.
  const useElementOutputSink = !supportsAudioContextSinkId() && supportsMediaElementSinkId();
  let routedDest: MediaStreamAudioDestinationNode | null = null;
  let routedAudio: HTMLAudioElement | null = null;

  if (useElementOutputSink) {
    routedDest = ctx.createMediaStreamDestination();
    limiter.connect(routedDest);
    routedAudio = new Audio();
    routedAudio.srcObject = routedDest.stream;
    routedAudio.autoplay = true;
    routedAudio.setAttribute('playsinline', 'true');
  } else {
    limiter.connect(ctx.destination);
  }

  let appliedOutputDeviceId = initialOutputDeviceId;
  void applySinkIdToContextOrElement(ctx, routedAudio, appliedOutputDeviceId);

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
        Promise.all([
          sinkAudio.play().catch(() => undefined),
          routedAudio ? routedAudio.play().catch(() => undefined) : Promise.resolve(),
        ]),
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
      setOutputDevice: (deviceId) => {
        if (disposed || deviceId === appliedOutputDeviceId) return;
        appliedOutputDeviceId = deviceId;
        void applySinkIdToContextOrElement(ctx, routedAudio, appliedOutputDeviceId);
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
        if (routedAudio) {
          routedAudio.pause();
          routedAudio.srcObject = null;
        }
        routedDest?.stream.getTracks().forEach((t) => t.stop());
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
  localCandidates: RTCIceCandidateInit[];
  voiceOutput: AmplifiedAudioOutput | null;
  voiceMeterTimer: number | null;
  relayOutput: VoiceRelayReceiver | null;
  relayMeterTimer: number | null;
  relayActive: boolean;
  pcConnected: boolean;
  addedRemoteCandidates: Set<string>;
  lastCandidateReplayAt: number;
  failedSince: number;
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
  connectingSince: number;
  lastOfferSentAt: number;
  lastIceRestartAt: number;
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
  private peerSignalQueue = new Map<string, Promise<void>>();
  private earlyIceByPeer = new Map<string, RTCIceCandidateInit[]>();
  private mic: ProcessedMicHandle | null = null;
  private relaySender: VoiceRelaySender | null = null;
  private relaySenderStarting = false;
  private relayPostsInFlight = 0;
  private localScreenStream: MediaStream | null = null;
  private localScreenVideoTrack: MediaStreamTrack | null = null;
  private localScreenAudio: ProcessedScreenAudioHandle | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private handshakeTimer: number | null = null;

  private micOn = false;
  private activeInputDeviceId = '';
  private switchingMic = false;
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
    void loadVoiceIceServers();
  }

  getSnapshot(): VoiceRoomSnapshot {
    const remoteActivePeers: string[] = [];
    const remoteSpeakingPeers: string[] = [];
    let anyPcConnected = false;
    let anyRelayActive = false;
    let anyAutoplayBlocked = false;
    let remoteScreenSharer: string | null = null;
    let remoteScreen: RemoteScreenShare | null = null;

    for (const peer of this.peers.values()) {
      if (peer.micOn) remoteActivePeers.push(peer.username);
      if (peer.speaking && !this.outputSuppressed) remoteSpeakingPeers.push(peer.username);
      if (peer.pcConnected) anyPcConnected = true;
      if (peer.relayActive) anyRelayActive = true;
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

    const anyConnected = anyPcConnected || anyRelayActive;
    const transportMode: 'none' | 'p2p' | 'relay' = anyPcConnected
      ? 'p2p'
      : anyRelayActive
        ? 'relay'
        : 'none';

    let status: VoiceConnectionStatus = 'idle';
    if (anyConnected) {
      status = 'connected';
    } else if (this.error) {
      status = 'error';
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
      transportMode,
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
      const gain = this.computePeerVoiceGain(peer.username, settings);
      peer.voiceOutput?.setGain(gain);
      peer.voiceOutput?.setOutputDevice(settings.outputDeviceId);
      peer.relayOutput?.setGain(gain);
      peer.relayOutput?.setOutputDevice(settings.outputDeviceId);
      peer.screenAudioOutput?.setGain(this.computeScreenAudioGain(peer, settings));
      peer.screenAudioOutput?.setOutputDevice(settings.outputDeviceId);
    }
    if (this.micOn && !this.switchingMic && settings.inputDeviceId !== this.activeInputDeviceId) {
      void this.switchActiveMic(settings);
    }
    this.emit();
  }

  /** Seamlessly hot-swap the active microphone device mid-call without dropping WebRTC peers. */
  private async switchActiveMic(settings: VoiceSettings): Promise<void> {
    if (this.disposed || !this.micOn || this.switchingMic) return;
    this.switchingMic = true;
    const requestedDeviceId = settings.inputDeviceId;
    try {
      const nextMic = await createProcessedMic(settings, (_db, speaking) => {
        if (speaking !== this.localSpeaking) {
          this.localSpeaking = speaking;
          this.emit();
        }
      });
      if (this.disposed || !this.micOn) {
        nextMic.stop();
        return;
      }
      const prevMic = this.mic;
      this.mic = nextMic;
      this.activeInputDeviceId = requestedDeviceId;
      this.stopRelaySender();
      this.syncRelaySender();
      for (const peer of this.peers.values()) {
        await this.syncLocalTracksOnPeer(peer);
      }
      prevMic?.stop();
      this.error = null;
      this.emit();
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Could not switch microphone.';
      this.emit();
    } finally {
      this.switchingMic = false;
      const latest = getVoiceSettings();
      if (!this.disposed && this.micOn && latest.inputDeviceId !== this.activeInputDeviceId) {
        void this.switchActiveMic(latest);
      }
    }
  }

  private ensureTransport(): void {
    if (this.transport || this.disposed) return;
    this.transport = createBroadcastTransport<SignalMessage>(
      this.topic,
      'signal',
      (msg) => {
        if (msg.type === 'voice-audio') {
          // Fast-path audio frames synchronously so they are never blocked behind SDP/ICE ops.
          this.handleVoiceAudio(msg);
          return;
        }
        const key = msg.from || '*';
        const prev = this.peerSignalQueue.get(key) ?? Promise.resolve();
        const next = prev
          .catch(() => undefined)
          .then(() => this.handleSignal(msg));
        this.peerSignalQueue.set(key, next);
      },
      () => {
        if (this.disposed) return;
        this.error = 'Voice signaling requires an active sign-in session. Please sign in again.';
        this.emit();
      },
    );
    this.ensureHandshakeLoop();
  }

  private replayLocalCandidates(entry: RemotePeerEntry): void {
    if (!this.transport || entry.localCandidates.length === 0) return;
    for (const candidate of entry.localCandidates) {
      this.transport.send({
        type: 'ice',
        from: this.meLower,
        to: entry.key,
        candidate,
      });
    }
  }

  private resendPendingOffer(entry: RemotePeerEntry): void {
    if (!entry.pc.localDescription || entry.pc.signalingState !== 'have-local-offer') return;
    const now = Date.now();
    if (now - entry.lastOfferSentAt < OFFER_RESEND_MIN_MS) return;
    entry.lastOfferSentAt = now;
    this.transport?.send({
      type: 'offer',
      from: this.meLower,
      fromDisplay: this.meUsername,
      to: entry.key,
      sdp: entry.pc.localDescription.toJSON(),
    });
    this.replayLocalCandidates(entry);
  }

  private buildConnectionFailureMessage(peer: RemotePeerEntry): string {
    if (!peer.pc.remoteDescription) {
      return 'Could not complete voice handshake with peer. Ask them to reload or check sign-in.';
    }
    if (!cachedHasTurn) {
      return 'Direct P2P voice is blocked by NAT/firewall (4G/Wi-Fi/VPN). Try same Wi-Fi or enable a TURN server.';
    }
    return 'Voice connection timed out due to network/firewall restrictions. Click Retry.';
  }

  private async setLocalDescriptionSafe(
    pc: RTCPeerConnection,
    desc: RTCSessionDescriptionInit,
  ): Promise<void> {
    const tuned: RTCSessionDescriptionInit = {
      type: desc.type,
      sdp: tuneVoiceOpusSdp(desc.sdp),
    };
    try {
      await pc.setLocalDescription(tuned);
    } catch {
      // Fallback to unmodified browser SDP if Opus fmtp tuning is rejected by this client.
      await pc.setLocalDescription(desc);
    }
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

      const now = Date.now();
      let anyDisconnected = false;
      for (const peer of this.peers.values()) {
        if (peer.pcConnected) continue;
        anyDisconnected = true;
        const iceState = peer.pc.iceConnectionState;
        const elapsed = now - peer.connectingSince;

        if (peer.relayActive) {
          // Voice is live via HTTPS/SSE relay! Only warn if screen share video is still waiting.
          if (
            (this.screenSharing || peer.screenActive) &&
            elapsed >= CONNECT_TIMEOUT_MS &&
            !this.error
          ) {
            this.error =
              'Voice is connected via server relay, but screen share video needs same Wi-Fi or a TURN server.';
            this.emit();
          }
          continue;
        }

        if (
          peer.pc.signalingState === 'stable' &&
          peer.pc.remoteDescription &&
          peer.localCandidates.length > 0 &&
          now - peer.lastCandidateReplayAt >= CANDIDATE_REPLAY_INTERVAL_MS
        ) {
          peer.lastCandidateReplayAt = now;
          this.replayLocalCandidates(peer);
        }

        if (!peer.polite) {
          if (!peer.makingOffer) {
            if (peer.pc.signalingState === 'have-local-offer' && peer.pc.localDescription) {
              if (!peer.pc.remoteDescription && elapsed >= 7500 && peer.iceRestartCount === 0) {
                // If initial offer went unanswered for >7.5s, issue a fresh ICE-restart offer.
                peer.iceRestartCount += 1;
                void this.negotiatePeer(peer, { iceRestart: true });
              } else {
                // Gently resend pending offer + gathered candidates without restarting ICE!
                this.resendPendingOffer(peer);
              }
            } else if (peer.pc.signalingState === 'stable' && !peer.pc.localDescription) {
              void this.negotiatePeer(peer, { iceRestart: false });
            } else if (
              (iceState === 'failed' || (iceState === 'disconnected' && elapsed > 8000)) &&
              peer.iceRestartCount < 1 &&
              now - peer.lastIceRestartAt >= ICE_RESTART_COOLDOWN_MS
            ) {
              peer.iceRestartCount += 1;
              void this.negotiatePeer(peer, { iceRestart: true });
            }
          }
        } else if (!peer.pc.remoteDescription) {
          // Polite answerer keeps nudging offerer until the initial SDP offer arrives.
          this.sendHello(peer.key);
        }

        // Automatically switch to zero-config Server Voice Relay when P2P cannot traverse NAT/firewall.
        if (peer.pc.remoteDescription) {
          const relayThreshold = cachedHasTurn
            ? RELAY_FALLBACK_WITH_TURN_MS
            : RELAY_FALLBACK_NO_TURN_MS;
          if (
            elapsed >= relayThreshold ||
            (peer.failedSince > 0 && now - peer.failedSince >= 3000)
          ) {
            this.activateRelayForPeer(peer, true);
            continue;
          }
        }

        // Only surface a handshake error when signaling genuinely never received a response.
        if (!this.error && !peer.pc.remoteDescription && elapsed >= CONNECT_TIMEOUT_MS) {
          this.error = this.buildConnectionFailureMessage(peer);
          this.emit();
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
    const pc = new RTCPeerConnection({ iceServers: cachedIceServers });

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

    const earlyCandidates = this.earlyIceByPeer.get(peerLower) ?? [];
    this.earlyIceByPeer.delete(peerLower);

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
      pendingCandidates: earlyCandidates,
      localCandidates: [],
      voiceOutput: null,
      voiceMeterTimer: null,
      relayOutput: null,
      relayMeterTimer: null,
      relayActive: false,
      pcConnected: false,
      addedRemoteCandidates: new Set<string>(),
      lastCandidateReplayAt: 0,
      failedSince: 0,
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
      connectingSince: Date.now(),
      lastOfferSentAt: 0,
      lastIceRestartAt: 0,
    };

    if (!polite) {
      void this.syncLocalTracksOnPeer(entry);
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && !this.disposed) {
        const json = event.candidate.toJSON();
        if (entry.localCandidates.length < 40) {
          entry.localCandidates.push(json);
        }
        this.transport?.send({
          type: 'ice',
          from: this.meLower,
          to: peerLower,
          candidate: json,
        });
      }
    };

    const syncConnectionState = () => {
      if (this.disposed) return;
      const conn = pc.connectionState;
      const ice = pc.iceConnectionState;
      const nowPcConnected = conn === 'connected' || ice === 'connected' || ice === 'completed';
      entry.pcConnected = nowPcConnected;
      entry.connected = nowPcConnected || entry.relayActive;
      if (nowPcConnected) {
        entry.iceRestartCount = 0;
        entry.failedSince = 0;
        entry.connectingSince = Date.now();
        this.error = null;
        if (entry.relayActive) {
          // Seamless upgrade back to direct WebRTC P2P when connection recovers.
          this.deactivateRelayForPeer(entry, true);
        }
      } else if (conn === 'failed' || ice === 'failed') {
        entry.speaking = false;
        const now = Date.now();
        if (!entry.failedSince) entry.failedSince = now;
        if (
          !entry.polite &&
          entry.iceRestartCount < 1 &&
          now - entry.lastIceRestartAt >= ICE_RESTART_COOLDOWN_MS
        ) {
          entry.iceRestartCount += 1;
          entry.connectingSince = now;
          void this.negotiatePeer(entry, { iceRestart: true });
        } else if (!cachedHasTurn || entry.iceRestartCount >= 1 || (entry.polite && now - entry.failedSince >= 3000)) {
          this.activateRelayForPeer(entry, true);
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

    const settings = getVoiceSettings();
    const gain = this.computePeerVoiceGain(entry.username, settings);
    const { output, unlockedPromise } = createAmplifiedRemoteAudio(
      stream,
      gain,
      settings.outputDeviceId,
      () => {
        if (this.disposed) return;
        entry.autoplayBlocked = false;
        this.emit();
      },
    );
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
    const settings = getVoiceSettings();
    const gain = this.computeScreenAudioGain(entry, settings);
    const { output, unlockedPromise } = createAmplifiedRemoteAudio(
      stream,
      gain,
      settings.outputDeviceId,
      () => {
        if (this.disposed) return;
        entry.autoplayBlocked = false;
        this.emit();
      },
    );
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

  private ensureRelayOutput(entry: RemotePeerEntry): VoiceRelayReceiver {
    if (entry.relayOutput) return entry.relayOutput;
    const settings = getVoiceSettings();
    const gain = this.computePeerVoiceGain(entry.username, settings);
    const { output, unlockedPromise } = createVoiceRelayReceiver(
      gain,
      settings.outputDeviceId,
      () => {
        if (this.disposed) return;
        entry.autoplayBlocked = false;
        this.emit();
      },
    );
    entry.relayOutput = output;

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

    if (entry.relayMeterTimer !== null) {
      window.clearInterval(entry.relayMeterTimer);
    }
    entry.relayMeterTimer = window.setInterval(() => {
      if (this.disposed || !entry.relayOutput) return;
      const db = entry.relayOutput.measureDb();
      const speaking = entry.micOn && db >= -54;
      if (speaking !== entry.speaking) {
        entry.speaking = speaking;
        this.emit();
      }
    }, 90);

    return output;
  }

  private handleVoiceAudio(msg: Extract<SignalMessage, { type: 'voice-audio' }>): void {
    if (this.disposed || msg.from === this.meLower) return;
    const entry = this.peers.get(msg.from);
    if (!entry) return;
    // Ignore relay frames when direct WebRTC P2P is connected to avoid duplicate audio in groups.
    if (entry.pcConnected) return;
    if (!entry.relayActive) {
      this.activateRelayForPeer(entry, false);
    }
    if (!this.canHearVoice()) return;
    const output = this.ensureRelayOutput(entry);
    output.feedFrame(msg.seq, msg.sr, msg.data);
  }

  private activateRelayForPeer(entry: RemotePeerEntry, notifyPeer: boolean): void {
    if (this.disposed || entry.pcConnected) return;
    const wasActive = entry.relayActive;
    entry.relayActive = true;
    entry.connected = true;
    entry.failedSince = 0;

    if (!this.screenSharing && !entry.screenActive) {
      this.error = null;
    } else if (this.error && this.error.includes('Direct P2P voice is blocked')) {
      this.error = null;
    }

    if (entry.micOn || this.canHearVoice()) {
      this.ensureRelayOutput(entry);
    }

    if (notifyPeer && !wasActive) {
      this.transport?.send({
        type: 'relay-mode',
        from: this.meLower,
        fromDisplay: this.meUsername,
        to: entry.key,
        enabled: true,
      });
    }

    this.syncRelaySender();
    this.emit();
  }

  private deactivateRelayForPeer(entry: RemotePeerEntry, notifyPeer: boolean): void {
    if (entry.relayMeterTimer !== null) {
      window.clearInterval(entry.relayMeterTimer);
      entry.relayMeterTimer = null;
    }
    entry.relayOutput?.dispose();
    entry.relayOutput = null;

    const wasActive = entry.relayActive;
    entry.relayActive = false;
    entry.connected = entry.pcConnected;

    if (notifyPeer && wasActive) {
      this.transport?.send({
        type: 'relay-mode',
        from: this.meLower,
        fromDisplay: this.meUsername,
        to: entry.key,
        enabled: false,
      });
    }

    this.syncRelaySender();
  }

  private needsRelaySender(): boolean {
    if (!this.micOn || !this.mic) return false;
    for (const peer of this.peers.values()) {
      if (peer.relayActive && !peer.pcConnected) return true;
    }
    return false;
  }

  private stopRelaySender(): void {
    if (this.relaySender) {
      this.relaySender.stop();
      this.relaySender = null;
    }
  }

  private syncRelaySender(): void {
    if (!this.needsRelaySender()) {
      this.stopRelaySender();
      return;
    }
    if (this.relaySender || this.relaySenderStarting || !this.mic) return;
    const micHandle = this.mic;
    this.relaySenderStarting = true;
    void createVoiceRelaySender(
      micHandle.audioContext,
      micHandle.outputNode,
      (frame) => this.sendVoiceAudioFrame(frame),
      () => this.localSpeaking,
    )
      .then((sender) => {
        if (this.disposed || this.mic !== micHandle || !this.needsRelaySender()) {
          sender.stop();
          return;
        }
        this.relaySender = sender;
      })
      .catch(() => undefined)
      .finally(() => {
        this.relaySenderStarting = false;
      });
  }

  private sendVoiceAudioFrame(frame: VoiceRelayFrame): void {
    if (
      this.disposed ||
      !this.micOn ||
      !this.transport ||
      this.relayPostsInFlight >= MAX_RELAY_POST_IN_FLIGHT
    ) {
      return;
    }
    this.relayPostsInFlight += 1;
    void publishRealtime(
      this.topic,
      'signal',
      {
        type: 'voice-audio',
        from: this.meLower,
        seq: frame.seq,
        sr: frame.sr,
        data: frame.data,
      },
      { timeoutMs: 3000 },
    ).finally(() => {
      this.relayPostsInFlight = Math.max(0, this.relayPostsInFlight - 1);
    });
  }

  async unlockPlayback(): Promise<void> {
    for (const peer of this.peers.values()) {
      const okVoice = peer.voiceOutput ? await peer.voiceOutput.unlock() : true;
      const okRelay = peer.relayOutput ? await peer.relayOutput.unlock() : true;
      const okScreen = peer.screenAudioOutput ? await peer.screenAudioOutput.unlock() : true;
      peer.autoplayBlocked = !(okVoice && okRelay && okScreen);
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
    if (entry.relayMeterTimer !== null) {
      window.clearInterval(entry.relayMeterTimer);
      entry.relayMeterTimer = null;
    }
    entry.voiceOutput?.dispose();
    entry.relayOutput?.dispose();
    entry.relayOutput = null;
    entry.screenAudioOutput?.dispose();
    entry.screenVideoStream = null;
    entry.pc.onicecandidate = null;
    entry.pc.onnegotiationneeded = null;
    entry.pc.onconnectionstatechange = null;
    entry.pc.oniceconnectionstatechange = null;
    entry.pc.ontrack = null;
    entry.pc.close();
    this.peers.delete(peerLower);
    this.peerSignalQueue.delete(peerLower);
    this.syncRelaySender();
    this.emit();
  }

  private async negotiatePeer(
    entry: RemotePeerEntry,
    options?: { iceRestart?: boolean },
  ): Promise<void> {
    if (this.disposed || entry.makingOffer || entry.polite) return;
    try {
      entry.makingOffer = true;
      const isRestart = Boolean(options?.iceRestart);
      if (isRestart) {
        entry.lastIceRestartAt = Date.now();
        entry.localCandidates = [];
      } else if (!entry.pc.localDescription) {
        entry.localCandidates = [];
      }
      await this.syncLocalTracksOnPeer(entry);
      const offer = await entry.pc.createOffer({ iceRestart: isRestart });
      if (this.disposed) return;
      await this.setLocalDescriptionSafe(entry.pc, offer);
      if (entry.pc.localDescription) {
        entry.lastOfferSentAt = Date.now();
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

  /**
   * Respond to a peer hello/hello-ack without killing an in-progress ICE check.
   */
  private advanceNegotiationFromHello(entry: RemotePeerEntry): void {
    if (entry.polite || entry.connected || entry.makingOffer) return;
    const sigState = entry.pc.signalingState;
    const iceState = entry.pc.iceConnectionState;

    if (sigState === 'have-local-offer' && entry.pc.localDescription) {
      this.resendPendingOffer(entry);
      return;
    }
    if (sigState === 'stable' && !entry.pc.localDescription) {
      void this.negotiatePeer(entry, { iceRestart: false });
      return;
    }
    if (iceState === 'checking' || iceState === 'connected' || iceState === 'completed') {
      // Never interrupt an active ICE connectivity check!
      return;
    }
    if (
      (iceState === 'failed' || iceState === 'disconnected') &&
      entry.iceRestartCount < 2 &&
      Date.now() - entry.lastIceRestartAt >= ICE_RESTART_COOLDOWN_MS
    ) {
      entry.iceRestartCount += 1;
      void this.negotiatePeer(entry, { iceRestart: true });
    }
  }

  private async handleSignal(msg: SignalMessage): Promise<void> {
    if (this.disposed || msg.from === this.meLower) return;
    if ('to' in msg && msg.to && msg.to !== this.meLower) return;

    if (msg.type === 'voice-audio') {
      this.handleVoiceAudio(msg);
      return;
    }

    if (msg.type === 'relay-mode') {
      const entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      if (msg.enabled) {
        if (!entry.pcConnected) {
          this.activateRelayForPeer(entry, false);
        }
      } else {
        this.deactivateRelayForPeer(entry, false);
        this.emit();
      }
      return;
    }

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
        existing.relayOutput?.setGain(this.computePeerVoiceGain(existing.username));
        if (msg.micOn && existing.voiceOutput && this.canHearVoice() && !existing.voiceOutput.isRunning()) {
          void existing.voiceOutput.unlock().then((ok) => {
            if (!this.disposed && !ok) {
              existing.autoplayBlocked = true;
              this.emit();
            }
          });
        }
        if (msg.micOn && existing.relayOutput && this.canHearVoice() && !existing.relayOutput.isRunning()) {
          void existing.relayOutput.unlock().then((ok) => {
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

      this.advanceNegotiationFromHello(entry);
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

      this.advanceNegotiationFromHello(entry);
      this.emit();
      return;
    }

    if (msg.type === 'offer' || msg.type === 'answer') {
      let entry = this.getOrCreatePeer(msg.from, msg.fromDisplay);
      const description = msg.sdp;

      if (description.type === 'offer' && !entry.polite) {
        // Impolite peer is always the Offerer; ignore unexpected reverse offers.
        return;
      }

      if (description.type === 'answer' && entry.pc.signalingState !== 'have-local-offer') {
        return;
      }

      // Duplicate resent offer while we already have a matching answer ready:
      // just re-deliver our answer + local ICE candidates without mutating PC state.
      if (
        description.type === 'offer' &&
        entry.pc.signalingState === 'stable' &&
        entry.pc.localDescription?.type === 'answer' &&
        entry.pc.remoteDescription?.sdp === description.sdp
      ) {
        this.transport?.send({
          type: 'answer',
          from: this.meLower,
          fromDisplay: this.meUsername,
          to: entry.key,
          sdp: entry.pc.localDescription.toJSON(),
        });
        this.replayLocalCandidates(entry);
        return;
      }

      const applyDescription = async (target: RemotePeerEntry): Promise<void> => {
        if (description.type === 'offer' && target.pc.signalingState === 'have-local-offer') {
          await target.pc.setLocalDescription({ type: 'rollback' });
        }
        await target.pc.setRemoteDescription(description);
        this.bindRemoteTransceivers(target);
        await this.flushCandidates(target);

        if (description.type === 'offer') {
          await this.syncLocalTracksOnPeer(target);
          const answer = await target.pc.createAnswer();
          if (this.disposed) return;
          await this.setLocalDescriptionSafe(target.pc, answer);
          if (target.pc.localDescription) {
            this.transport?.send({
              type: 'answer',
              from: this.meLower,
              fromDisplay: this.meUsername,
              to: target.key,
              sdp: target.pc.localDescription.toJSON(),
            });
            // Also re-deliver any already-gathered candidates in case Offerer missed earlier trickle.
            this.replayLocalCandidates(target);
          }
        } else {
          // Offerer just got answer: re-deliver gathered local candidates so Answerer never misses early ICE!
          this.replayLocalCandidates(target);
        }
      };

      try {
        await applyDescription(entry);
      } catch {
        // If an incoming offer hit a stale/closed PC state on the Answerer, rebuild PC once and retry.
        if (description.type === 'offer' && !this.disposed) {
          const prevMeta = {
            username: entry.username,
            micOn: entry.micOn,
            screenActive: entry.screenActive,
            screenHasAudio: entry.screenHasAudio,
            screenAudioEnabled: entry.screenAudioEnabled,
          };
          this.disposePeer(msg.from);
          entry = this.getOrCreatePeer(msg.from, prevMeta.username);
          entry.micOn = prevMeta.micOn;
          entry.screenActive = prevMeta.screenActive;
          entry.screenHasAudio = prevMeta.screenHasAudio;
          entry.screenAudioEnabled = prevMeta.screenAudioEnabled;
          try {
            await applyDescription(entry);
          } catch {
            // Transient SDP timing — handshake retry loop will recover automatically
          }
        }
      }
      return;
    }

    if (msg.type === 'ice') {
      const entry = this.peers.get(msg.from);
      if (!entry) {
        const queued = this.earlyIceByPeer.get(msg.from) ?? [];
        if (queued.length < 40) {
          queued.push(msg.candidate);
          this.earlyIceByPeer.set(msg.from, queued);
        }
        return;
      }
      const candKey = msg.candidate?.candidate || '';
      if (candKey && entry.addedRemoteCandidates.has(candKey)) {
        return;
      }
      if (!entry.pc.remoteDescription) {
        if (entry.pendingCandidates.length < 60) {
          entry.pendingCandidates.push(msg.candidate);
        }
        return;
      }
      try {
        await entry.pc.addIceCandidate(msg.candidate);
        if (candKey) entry.addedRemoteCandidates.add(candKey);
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }

  private async flushCandidates(entry: RemotePeerEntry): Promise<void> {
    while (entry.pendingCandidates.length > 0) {
      const next = entry.pendingCandidates.shift();
      if (next) {
        const candKey = next.candidate || '';
        if (candKey && entry.addedRemoteCandidates.has(candKey)) continue;
        try {
          await entry.pc.addIceCandidate(next);
          if (candKey) entry.addedRemoteCandidates.add(candKey);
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
    void loadVoiceIceServers();
    this.ensureTransport();

    if (knownRemoteUsername) {
      const peerLower = knownRemoteUsername.trim().toLowerCase();
      if (peerLower && peerLower !== this.meLower) {
        if (iceConfigExpiresAt === 0 && !this.peers.has(peerLower)) {
          // Warm ICE/TURN config before constructing a brand-new RTCPeerConnection.
          void ensureIceServersReady().then(() => {
            if (!this.disposed) {
              this.ensurePeerListening(knownRemoteUsername, micActive, screenActive);
            }
          });
          this.emit();
          return;
        }
        const alreadyTracked = this.peers.get(peerLower);
        if (alreadyTracked) {
          if (micActive) alreadyTracked.micOn = true;
          if (screenActive) {
            alreadyTracked.screenActive = true;
            this.ensureRemoteScreenMediaFromTransceivers(alreadyTracked);
          }
          // Do NOT disturb an active or in-progress WebRTC handshake on periodic ring heartbeats!
          const inFlight =
            alreadyTracked.connected ||
            alreadyTracked.makingOffer ||
            alreadyTracked.pc.localDescription !== null ||
            alreadyTracked.pc.remoteDescription !== null ||
            alreadyTracked.pc.iceConnectionState === 'checking';
          if (inFlight) {
            this.emit();
            return;
          }
          this.sendHello(alreadyTracked.key);
          if (!alreadyTracked.polite) {
            void this.negotiatePeer(alreadyTracked, { iceRestart: false });
          }
          this.emit();
          return;
        }

        const entry = this.getOrCreatePeer(peerLower, knownRemoteUsername);
        if (micActive) entry.micOn = true;
        if (screenActive) {
          entry.screenActive = true;
          this.ensureRemoteScreenMediaFromTransceivers(entry);
        }
        this.error = null;
        this.sendHello(entry.key);
        if (!entry.polite && !entry.makingOffer) {
          void this.negotiatePeer(entry, { iceRestart: false });
        }
        this.emit();
        return;
      }
    }

    if (this.peers.size === 0) {
      this.error = null;
      this.sendHello();
      this.emit();
    }
  }

  /** Manually rebuild failed/timed-out WebRTC peer connections with fresh ICE/TURN config. */
  async retryConnection(): Promise<void> {
    if (this.disposed) return;
    this.error = null;
    await loadVoiceIceServers(true);
    if (this.disposed) return;
    this.ensureTransport();

    const targets = [...this.peers.values()].map((p) => ({
      username: p.username,
      key: p.key,
      micOn: p.micOn,
      screenActive: p.screenActive,
      pcConnected: p.pcConnected,
    }));

    for (const target of targets) {
      if (target.pcConnected) continue;
      this.disposePeer(target.key);
      const rebuilt = this.getOrCreatePeer(target.key, target.username);
      rebuilt.micOn = target.micOn;
      rebuilt.screenActive = target.screenActive;
      this.sendHello(rebuilt.key);
      if (!rebuilt.polite) {
        void this.negotiatePeer(rebuilt, { iceRestart: false });
      }
    }

    if (targets.length === 0) {
      this.sendHello();
    }
    this.emit();
  }

  async enableMic(): Promise<string | null> {
    if (this.disposed) return 'Voice session closed.';
    if (this.micOn && this.mic) return null;

    this.error = null;
    this.emit();
    try {
      const [mic] = await Promise.all([
        createProcessedMic(getVoiceSettings(), (_db, speaking) => {
          if (speaking !== this.localSpeaking) {
            this.localSpeaking = speaking;
            this.emit();
          }
        }),
        loadVoiceIceServers(),
      ]);
      const initialVoiceSettings = getVoiceSettings();

      if (this.disposed) {
        mic.stop();
        return null;
      }

      this.mic = mic;
      this.activeInputDeviceId = initialVoiceSettings.inputDeviceId;
      this.micOn = true;
      this.ensureTransport();

      for (const peer of this.peers.values()) {
        await this.syncLocalTracksOnPeer(peer);
        this.advanceNegotiationFromHello(peer);
      }
      this.syncRelaySender();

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
    this.stopRelaySender();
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

      await loadVoiceIceServers();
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
        this.advanceNegotiationFromHello(peer);
      }
      this.syncRelaySender();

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
    this.stopRelaySender();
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
    this.earlyIceByPeer.clear();
    this.peerSignalQueue.clear();
    for (const key of [...this.peers.keys()]) {
      this.disposePeer(key);
    }
  }
}
