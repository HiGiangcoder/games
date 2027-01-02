/**
 * Zero-config HTTP/SSE Voice Relay fallback (16 kHz mono 4-bit IMA-ADPCM).
 *
 * Used automatically when direct WebRTC P2P is blocked by strict NAT/firewall
 * (4G/Wi-Fi/VPN) and no TURN server is configured (or TURN also fails).
 * Audio stays pure Web Audio with zero new dependencies (~43 kbps active speech,
 * 0 kbps during silence via DTX).
 */

export const RELAY_SAMPLE_RATE = 16000;
export const RELAY_FRAME_SAMPLES = 1920; // 120 ms per frame @ 16 kHz

const AUDIO_UNLOCK_TIMEOUT_MS = 350;
const DTX_OPEN_THRESHOLD_DB = -60;
const DTX_HANGOVER_FRAMES = 3;
const MAX_DECODE_SAMPLES = 8000;
const HEADER_BYTES = 5;

const STEP_TABLE = new Int32Array([
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73,
  80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494,
  544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499,
  2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
  12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
]);

const INDEX_TABLE = new Int8Array([-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8]);

function clampInt16(value: number): number {
  if (value > 32767) return 32767;
  if (value < -32768) return -32768;
  return value;
}

function clampStepIndex(index: number): number {
  if (index < 0) return 0;
  if (index > 88) return 88;
  return index;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    const chunkSize = 0x4000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    if (typeof atob === 'function') {
      const binary = atob(base64);
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        out[i] = binary.charCodeAt(i);
      }
      return out;
    }
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } catch {
    return null;
  }
}

/**
 * Encode a mono Float32Array (`[-1, 1]`) into a self-contained base64 IMA-ADPCM frame.
 * Header (5 bytes): predictor Int16LE, stepIndex Uint8 (0), sampleCount Uint16LE.
 * Body: packed 4-bit nibbles for samples `1..sampleCount-1` (low nibble first).
 */
export function encodeImaAdpcmFrame(samples: Float32Array): string {
  const sampleCount = samples.length;
  if (sampleCount === 0) return '';

  const nibbleCount = Math.max(0, sampleCount - 1);
  const bodyBytes = (nibbleCount + 1) >> 1;
  const out = new Uint8Array(HEADER_BYTES + bodyBytes);

  const firstSample = samples[0];
  const clampedFirst = firstSample > 1 ? 1 : firstSample < -1 ? -1 : firstSample;
  let predictor = clampInt16(Math.round(clampedFirst * 32767));
  let stepIndex = 0;

  out[0] = predictor & 0xff;
  out[1] = (predictor >> 8) & 0xff;
  out[2] = stepIndex;
  out[3] = sampleCount & 0xff;
  out[4] = (sampleCount >> 8) & 0xff;

  let outByteIdx = HEADER_BYTES;
  let lowNibblePending = false;
  let pendingByte = 0;

  for (let i = 1; i < sampleCount; i += 1) {
    const raw = samples[i];
    const clamped = raw > 1 ? 1 : raw < -1 ? -1 : raw;
    const target = clampInt16(Math.round(clamped * 32767));

    const step = STEP_TABLE[stepIndex];
    let diff = target - predictor;
    let nibble = 0;
    if (diff < 0) {
      nibble = 8;
      diff = -diff;
    }

    let vpdiff = step >> 3;
    if (diff >= step) {
      nibble |= 4;
      diff -= step;
      vpdiff += step;
    }
    const halfStep = step >> 1;
    if (diff >= halfStep) {
      nibble |= 2;
      diff -= halfStep;
      vpdiff += halfStep;
    }
    const quarterStep = step >> 2;
    if (diff >= quarterStep) {
      nibble |= 1;
      vpdiff += quarterStep;
    }

    if (nibble & 8) predictor = clampInt16(predictor - vpdiff);
    else predictor = clampInt16(predictor + vpdiff);

    stepIndex = clampStepIndex(stepIndex + INDEX_TABLE[nibble]);

    if (!lowNibblePending) {
      pendingByte = nibble & 0x0f;
      lowNibblePending = true;
    } else {
      out[outByteIdx] = pendingByte | ((nibble & 0x0f) << 4);
      outByteIdx += 1;
      lowNibblePending = false;
    }
  }

  if (lowNibblePending) {
    out[outByteIdx] = pendingByte;
  }

  return bytesToBase64(out);
}

/**
 * Decode a self-contained base64 IMA-ADPCM frame back into mono Float32Array (`[-1, 1]`).
 * Returns `null` if the input is malformed or truncated.
 */
export function decodeImaAdpcmFrame(base64: string): Float32Array | null {
  if (!base64 || typeof base64 !== 'string') return null;
  const bytes = base64ToBytes(base64);
  if (!bytes || bytes.length < HEADER_BYTES) return null;

  let predictor = bytes[0] | (bytes[1] << 8);
  if (predictor & 0x8000) predictor -= 0x10000;
  let stepIndex = clampStepIndex(bytes[2]);
  const sampleCount = bytes[3] | (bytes[4] << 8);

  if (sampleCount < 1 || sampleCount > MAX_DECODE_SAMPLES) return null;
  const expectedBodyBytes = ((sampleCount - 1) + 1) >> 1;
  if (bytes.length < HEADER_BYTES + expectedBodyBytes) return null;

  const out = new Float32Array(sampleCount);
  out[0] = predictor / 32768;

  for (let i = 1; i < sampleCount; i += 1) {
    const nibbleIndex = i - 1;
    const packed = bytes[HEADER_BYTES + (nibbleIndex >> 1)];
    const nibble = (nibbleIndex & 1) === 0 ? packed & 0x0f : (packed >> 4) & 0x0f;

    const step = STEP_TABLE[stepIndex];
    let vpdiff = step >> 3;
    if (nibble & 4) vpdiff += step;
    if (nibble & 2) vpdiff += step >> 1;
    if (nibble & 1) vpdiff += step >> 2;

    if (nibble & 8) predictor = clampInt16(predictor - vpdiff);
    else predictor = clampInt16(predictor + vpdiff);

    stepIndex = clampStepIndex(stepIndex + INDEX_TABLE[nibble]);
    out[i] = predictor / 32768;
  }

  return out;
}

export interface VoiceRelayFrame {
  seq: number;
  sr: number;
  data: string;
}

export interface VoiceRelaySender {
  stop: () => void;
}

const RELAY_TAP_WORKLET_NAME = 'orz-voice-relay-tap';
const registeredTapContexts = new WeakSet<AudioContext>();

const RELAY_TAP_WORKLET_SOURCE = `
class OrzVoiceRelayTapProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetSr = opts.targetSampleRate || ${RELAY_SAMPLE_RATE};
    this.frameSize = opts.frameSize || ${RELAY_FRAME_SAMPLES};
    this.ratio = (sampleRate || 48000) / this.targetSr;
    this.phase = 0;
    this.prevSample = 0;
    this.hasPrev = false;
    this.buffer = new Float32Array(this.frameSize);
    this.writeIdx = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input || input.length === 0) return true;

    const len = input.length;
    const ratio = this.ratio;
    let phase = this.phase;
    let prev = this.hasPrev ? this.prevSample : input[0];

    while (phase < len) {
      const idx = Math.floor(phase);
      const frac = phase - idx;
      const s0 = idx === 0 ? prev : input[idx - 1];
      const s1 = input[idx];
      const sample = s0 + (s1 - s0) * frac;

      this.buffer[this.writeIdx] = sample;
      this.writeIdx += 1;
      if (this.writeIdx >= this.frameSize) {
        const chunk = this.buffer;
        this.port.postMessage(chunk, [chunk.buffer]);
        this.buffer = new Float32Array(this.frameSize);
        this.writeIdx = 0;
      }

      phase += ratio;
    }

    this.phase = phase - len;
    this.prevSample = input[len - 1];
    this.hasPrev = true;
    return true;
  }
}

registerProcessor('${RELAY_TAP_WORKLET_NAME}', OrzVoiceRelayTapProcessor);
`;

async function ensureRelayTapWorklet(ctx: AudioContext): Promise<boolean> {
  if (!ctx.audioWorklet || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  if (registeredTapContexts.has(ctx)) return true;

  const blob = new Blob([RELAY_TAP_WORKLET_SOURCE], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  try {
    await ctx.audioWorklet.addModule(url);
    registeredTapContexts.add(ctx);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function computeRmsDb(samples: Float32Array): number {
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    sumSq += x * x;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  if (rms <= 1e-6) return -100;
  return Math.max(-100, Math.min(0, 20 * Math.log10(rms)));
}

/**
 * Tap an existing processed mic AudioNode inside the same AudioContext, downsample
 * to 16 kHz mono, apply DTX silence suppression, and emit base64 IMA-ADPCM frames.
 * Does NOT close `ctx` on `stop()`.
 */
export async function createVoiceRelaySender(
  ctx: AudioContext,
  sourceNode: AudioNode,
  onFrame: (frame: VoiceRelayFrame) => void,
  isSpeaking?: () => boolean,
): Promise<VoiceRelaySender> {
  let stopped = false;
  let seq = 0;
  let hangoverFrames = 0;

  const handleChunk = (chunk: Float32Array) => {
    if (stopped || chunk.length === 0) return;
    const db = computeRmsDb(chunk);
    const active = db > DTX_OPEN_THRESHOLD_DB || Boolean(isSpeaking?.());
    if (active) {
      hangoverFrames = DTX_HANGOVER_FRAMES;
    } else if (hangoverFrames > 0) {
      hangoverFrames -= 1;
    } else {
      return;
    }

    const encoded = encodeImaAdpcmFrame(chunk);
    if (!encoded) return;
    seq += 1;
    onFrame({ seq, sr: RELAY_SAMPLE_RATE, data: encoded });
  };

  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;
  silentGain.connect(ctx.destination);

  const workletOk = await ensureRelayTapWorklet(ctx);
  if (workletOk && typeof AudioWorkletNode !== 'undefined') {
    try {
      const workletNode = new AudioWorkletNode(ctx, RELAY_TAP_WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: {
          targetSampleRate: RELAY_SAMPLE_RATE,
          frameSize: RELAY_FRAME_SAMPLES,
        },
      });
      workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (event.data instanceof Float32Array) {
          handleChunk(event.data);
        }
      };
      sourceNode.connect(workletNode);
      workletNode.connect(silentGain);

      return {
        stop: () => {
          if (stopped) return;
          stopped = true;
          workletNode.port.onmessage = null;
          try {
            sourceNode.disconnect(workletNode);
          } catch {
            // Ignore if already disconnected
          }
          try {
            workletNode.disconnect();
          } catch {
            // Ignore
          }
          try {
            silentGain.disconnect();
          } catch {
            // Ignore
          }
        },
      };
    } catch {
      // Fall through to ScriptProcessorNode fallback below.
    }
  }

  // Fallback for environments without AudioWorklet support
  const ratio = (ctx.sampleRate || 48000) / RELAY_SAMPLE_RATE;
  let phase = 0;
  let prevSample = 0;
  let hasPrev = false;
  let buffer = new Float32Array(RELAY_FRAME_SAMPLES);
  let writeIdx = 0;

  const scriptNode = ctx.createScriptProcessor(2048, 1, 1);
  scriptNode.onaudioprocess = (event) => {
    if (stopped) return;
    const input = event.inputBuffer.getChannelData(0);
    const len = input.length;
    if (len === 0) return;

    const prev = hasPrev ? prevSample : input[0];
    while (phase < len) {
      const idx = Math.floor(phase);
      const frac = phase - idx;
      const s0 = idx === 0 ? prev : input[idx - 1];
      const s1 = input[idx];
      buffer[writeIdx] = s0 + (s1 - s0) * frac;
      writeIdx += 1;
      if (writeIdx >= RELAY_FRAME_SAMPLES) {
        const chunk = buffer;
        buffer = new Float32Array(RELAY_FRAME_SAMPLES);
        writeIdx = 0;
        handleChunk(chunk);
      }
      phase += ratio;
    }
    phase -= len;
    prevSample = input[len - 1];
    hasPrev = true;
  };

  sourceNode.connect(scriptNode);
  scriptNode.connect(silentGain);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      scriptNode.onaudioprocess = null;
      try {
        sourceNode.disconnect(scriptNode);
      } catch {
        // Ignore if already disconnected
      }
      try {
        scriptNode.disconnect();
      } catch {
        // Ignore
      }
      try {
        silentGain.disconnect();
      } catch {
        // Ignore
      }
    },
  };
}

interface SinkTarget {
  setSinkId?: (sinkId: string) => Promise<void>;
}

function getAudioContextClass(): typeof AudioContext {
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  );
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

async function applySinkId(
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

export interface VoiceRelayReceiver {
  feedFrame: (seq: number, sr: number, base64Data: string) => void;
  setGain: (gain: number) => void;
  setOutputDevice: (deviceId: string) => void;
  unlock: () => Promise<boolean>;
  isRunning: () => boolean;
  measureDb: () => number;
  dispose: () => void;
}

/**
 * Playback engine for relayed IMA-ADPCM voice frames with an adaptive jitter buffer,
 * 0%..300% Web Audio gain + safety limiter, output device routing, and autoplay unlock.
 */
export function createVoiceRelayReceiver(
  initialGain: number,
  initialOutputDeviceId: string,
  onAutoUnlocked?: () => void,
): { output: VoiceRelayReceiver; unlockedPromise: Promise<boolean> } {
  const AudioCtx = getAudioContextClass();
  const ctx = new AudioCtx();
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

  gainNode.connect(analyser);
  gainNode.connect(limiter);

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
  void applySinkId(ctx, routedAudio, appliedOutputDeviceId);

  const sampleBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
  let disposed = false;
  let gestureBound = false;
  let lastSeq = -1;
  let nextPlayTime = 0;
  let lastFrameDb = -100;
  let lastFrameAt = 0;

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
      if (routedAudio) {
        await Promise.race([
          routedAudio.play().catch(() => undefined),
          new Promise<void>((resolve) => window.setTimeout(resolve, AUDIO_UNLOCK_TIMEOUT_MS)),
        ]);
      }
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
      feedFrame: (seq, sr, base64Data) => {
        if (disposed) return;
        if (lastSeq >= 0 && seq <= lastSeq && lastSeq - seq < 50) return;

        const samples = decodeImaAdpcmFrame(base64Data);
        if (!samples || samples.length === 0) return;
        lastSeq = seq;

        const validSr =
          Number.isFinite(sr) && sr >= 8000 && sr <= 48000 ? Math.round(sr) : RELAY_SAMPLE_RATE;

        lastFrameDb = computeRmsDb(samples);
        lastFrameAt = Date.now();

        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => undefined);
          bindGesture();
        }

        const now = ctx.currentTime;
        const resetBuffer = nextPlayTime < now + 0.015 || nextPlayTime > now + 0.45;
        if (resetBuffer) {
          nextPlayTime = now + 0.09;
          const fadeSamples = Math.min(samples.length, Math.max(16, Math.round(validSr * 0.003)));
          for (let i = 0; i < fadeSamples; i += 1) {
            samples[i] *= i / fadeSamples;
          }
        }

        try {
          const audioBuffer = ctx.createBuffer(1, samples.length, validSr);
          audioBuffer.getChannelData(0).set(samples);
          const source = ctx.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(gainNode);
          source.start(nextPlayTime);
          nextPlayTime += samples.length / validSr;
        } catch {
          // Ignore transient buffer scheduling errors
        }
      },
      setGain: (gain) => {
        if (disposed) return;
        const clamped = Math.max(0, Math.min(3, gain));
        gainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.02);
      },
      setOutputDevice: (deviceId) => {
        if (disposed || deviceId === appliedOutputDeviceId) return;
        appliedOutputDeviceId = deviceId;
        void applySinkId(ctx, routedAudio, appliedOutputDeviceId);
      },
      unlock,
      isRunning: () => !disposed && ctx.state === 'running',
      measureDb: () => {
        if (disposed) return -100;
        if (Date.now() - lastFrameAt > 350) return -100;
        analyser.getFloatTimeDomainData(sampleBuf);
        let sumSq = 0;
        for (let i = 0; i < sampleBuf.length; i += 1) {
          const s = sampleBuf[i];
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / sampleBuf.length);
        const analyserDb = rms > 1e-6 ? Math.max(-100, Math.min(0, 20 * Math.log10(rms))) : -100;
        return Math.max(analyserDb, lastFrameDb);
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        unbindGesture();
        if (routedAudio) {
          routedAudio.pause();
          routedAudio.srcObject = null;
        }
        routedDest?.stream.getTracks().forEach((t) => t.stop());
        gainNode.disconnect();
        analyser.disconnect();
        limiter.disconnect();
        void ctx.close().catch(() => undefined);
      },
    },
  };
}
