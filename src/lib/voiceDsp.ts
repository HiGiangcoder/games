import type { VoiceSettings } from '@/lib/voiceSettings';

export interface MicMeterSnapshot {
  /** Current speech-band input level in dBFS (-100..0). */
  db: number;
  /** Live estimated ambient room/fan noise floor in dBFS (-78..-28). */
  noiseFloorDb: number;
  /** Active opening threshold in dBFS (adaptive when autoSensitivity is ON, manual otherwise). */
  thresholdDb: number;
  /** True when voice gate is currently passing speech. */
  speaking: boolean;
  /** True briefly when an impulsive click/keyboard burst was rejected. */
  clickBlocked: boolean;
}

export interface SpeechGateHandle {
  inputNode: AudioNode;
  outputNode: AudioNode;
  updateSettings: (settings: VoiceSettings) => void;
  dispose: () => void;
}

const WORKLET_NAME = 'orz-speech-gate';
const registeredContexts = new WeakSet<AudioContext>();

/**
 * Self-contained AudioWorkletProcessor running off the main thread at 128-sample (~2.6ms) resolution:
 * - 12ms lookahead ring buffer so first syllables / consonants ("T", "P", "K", "Ch") are NEVER clipped
 * - Dual-band sidechain biquads separating human vocal band (110Hz..3200Hz) from high click/hiss (>3800Hz)
 * - Asymmetric adaptive ambient noise floor estimator (auto-tracks PC fans / AC without tracking speech)
 * - 4.5 dB Schmitt-trigger hysteresis to prevent gate chatter
 * - 16ms vocal-duration confirmation + crest/HF ratio classifier to reject mechanical keyboard & mouse clicks
 * - Sample-accurate exponential attack (3.5ms), hold (260ms), and smooth release (175ms)
 */
const SPEECH_GATE_WORKLET_SOURCE = `
class OrzSpeechGateProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const sr = sampleRate || 48000;
    const opts = (options && options.processorOptions) || {};

    this.noiseGate = opts.noiseGate !== false;
    this.autoSensitivity = opts.autoSensitivity !== false;
    this.voiceIsolation = opts.voiceIsolation !== false;
    this.clickSuppression = opts.clickSuppression !== false;
    this.filterStrength = typeof opts.noiseFilterStrength === 'number' ? Math.max(0, Math.min(100, opts.noiseFilterStrength)) / 100 : 0.75;
    this.manualThresholdDb = typeof opts.noiseGateThresholdDb === 'number' ? opts.noiseGateThresholdDb : -52;

    // 12ms lookahead delay buffer (~576 samples @ 48kHz)
    this.delayLen = Math.max(128, Math.round(sr * 0.012));
    this.ring = new Float32Array(this.delayLen);
    this.writeIdx = 0;

    // Precompute 2nd-order Butterworth sidechain biquads (Transposed Direct Form II)
    this.vHp = this.makeBiquad('highpass', 110, 0.707, sr);
    this.vLp = this.makeBiquad('lowpass', 3200, 0.707, sr);
    this.hHp = this.makeBiquad('highpass', 3800, 0.707, sr);

    // Sample-accurate envelope coefficients
    this.sr = sr;
    this.attackCoeff = 1 - Math.exp(-1 / Math.max(1, sr * 0.0035));
    this.releaseCoeff = 1 - Math.exp(-1 / Math.max(1, sr * 0.095));
    this.holdFramesMax = Math.max(1, Math.round((sr * 0.24) / 128));
    this.confirmFramesNeeded = Math.max(1, Math.round((sr * (0.008 + this.filterStrength * 0.011)) / 128));

    this.currentGain = this.noiseGate ? 0 : 1;
    this.gateOpen = !this.noiseGate;
    this.holdFrames = 0;
    this.confirmFrames = 0;
    this.noiseFloorDb = -64;
    this.floorBootstrapped = false;
    this.clickBlockedFrames = 0;
    this.meterBlocks = 0;
    this.meterIntervalBlocks = Math.max(1, Math.round((sr * 0.06) / 128));

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (typeof msg.noiseGate === 'boolean') this.noiseGate = msg.noiseGate;
      if (typeof msg.autoSensitivity === 'boolean') this.autoSensitivity = msg.autoSensitivity;
      if (typeof msg.voiceIsolation === 'boolean') this.voiceIsolation = msg.voiceIsolation;
      if (typeof msg.clickSuppression === 'boolean') this.clickSuppression = msg.clickSuppression;
      if (typeof msg.noiseFilterStrength === 'number') {
        this.filterStrength = Math.max(0, Math.min(100, msg.noiseFilterStrength)) / 100;
        this.confirmFramesNeeded = Math.max(1, Math.round((this.sr * (0.008 + this.filterStrength * 0.011)) / 128));
      }
      if (typeof msg.noiseGateThresholdDb === 'number') this.manualThresholdDb = msg.noiseGateThresholdDb;
    };
  }

  makeBiquad(type, freq, q, sr) {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    if (type === 'highpass') {
      b0 = (1 + cosW) / 2;
      b1 = -(1 + cosW);
      b2 = (1 + cosW) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
    } else {
      b0 = (1 - cosW) / 2;
      b1 = 1 - cosW;
      b2 = (1 - cosW) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
    }
    return {
      b0: b0 / a0,
      b1: b1 / a0,
      b2: b2 / a0,
      a1: a1 / a0,
      a2: a2 / a0,
      z1: 0,
      z2: 0,
    };
  }

  stepBiquad(f, x) {
    const y = f.b0 * x + f.z1;
    f.z1 = f.b1 * x - f.a1 * y + f.z2;
    f.z2 = f.b2 * x - f.a2 * y;
    return y;
  }

  process(inputs, outputs) {
    const input = inputs[0] && inputs[0][0];
    const output = outputs[0] && outputs[0][0];
    if (!output) return true;
    if (!input || input.length === 0) {
      output.fill(0);
      return true;
    }

    const n = input.length;
    let sumTotalSq = 0;
    let sumVocalSq = 0;
    let sumHighSq = 0;
    let peak = 0;

    // 1. Analyze current incoming block (ahead of the 12ms delayed output!)
    for (let i = 0; i < n; i += 1) {
      const x = input[i];
      const absX = x < 0 ? -x : x;
      if (absX > peak) peak = absX;
      sumTotalSq += x * x;

      const v1 = this.stepBiquad(this.vHp, x);
      const v = this.stepBiquad(this.vLp, v1);
      sumVocalSq += v * v;

      const h = this.stepBiquad(this.hHp, x);
      sumHighSq += h * h;
    }

    const totalRms = Math.sqrt(sumTotalSq / n);
    const vocalRms = Math.sqrt(sumVocalSq / n);
    const highRms = Math.sqrt(sumHighSq / n);

    const vocalDb = vocalRms > 1e-6 ? Math.max(-100, Math.min(0, 20 * Math.log10(vocalRms))) : -100;
    const totalDb = totalRms > 1e-6 ? Math.max(-100, Math.min(0, 20 * Math.log10(totalRms))) : -100;
    const displayDb = this.voiceIsolation ? vocalDb : totalDb;

    const totalEnergy = sumTotalSq + 1e-12;
    const vocalRatio = sumVocalSq / totalEnergy;
    const highRatio = sumHighSq / totalEnergy;
    const crest = totalRms > 1e-6 ? peak / totalRms : 0;

    // 2. Adaptive room/fan noise floor estimator (fast down, very slow up on steady non-speech)
    if (vocalDb > -96) {
      if (!this.floorBootstrapped) {
        this.noiseFloorDb = Math.max(-76, Math.min(-40, vocalDb));
        this.floorBootstrapped = true;
      } else if (vocalDb < this.noiseFloorDb) {
        this.noiseFloorDb += (vocalDb - this.noiseFloorDb) * 0.08;
      } else if (!this.gateOpen && vocalDb < this.noiseFloorDb + 9.5 && crest < 3.6) {
        this.noiseFloorDb += (vocalDb - this.noiseFloorDb) * 0.003;
      }
      if (this.noiseFloorDb < -76) this.noiseFloorDb = -76;
      if (this.noiseFloorDb > -32) this.noiseFloorDb = -32;
    }

    const s = this.filterStrength;
    const autoOpenDb = Math.max(-60, Math.min(-26, this.noiseFloorDb + (5.5 + s * 4.0)));
    const openDb = this.autoSensitivity ? autoOpenDb : this.manualThresholdDb;
    const closeDb = openDb - 4.5;

    // 3. Classify speech vs keyboard/mouse click transient vs out-of-band hum/music
    const hfClickLimit = 0.54 - s * 0.16;
    const crestLimit = 4.9 - s * 0.9;
    const minVocalRatio = 0.22 + s * 0.16;

    const isClickImpulse =
      this.clickSuppression &&
      totalDb > openDb - 2 &&
      (highRatio > hfClickLimit || (crest > crestLimit && vocalRatio < minVocalRatio + 0.14));

    const vocalDominant =
      !this.voiceIsolation ||
      vocalRatio >= minVocalRatio ||
      (vocalDb >= openDb + 11 && highRatio < hfClickLimit + 0.04);

    const activeThreshold = this.gateOpen ? closeDb : openDb;
    const speechFrame = displayDb >= activeThreshold && vocalDominant && !isClickImpulse;

    if (isClickImpulse && !this.gateOpen) {
      this.clickBlockedFrames = 14;
    } else if (this.clickBlockedFrames > 0) {
      this.clickBlockedFrames -= 1;
    }

    // 4. Gate state machine with 16ms speech confirmation (hidden by 12ms lookahead!) + 260ms hold
    if (!this.noiseGate) {
      this.gateOpen = true;
      this.confirmFrames = 0;
      this.holdFrames = 0;
    } else if (this.gateOpen) {
      if (speechFrame) {
        this.holdFrames = this.holdFramesMax;
      } else if (this.holdFrames > 0) {
        this.holdFrames -= 1;
      } else {
        this.gateOpen = false;
        this.confirmFrames = 0;
      }
    } else {
      if (speechFrame) {
        const strongVoice = vocalDb >= openDb + 12 && vocalRatio >= 0.55;
        this.confirmFrames += strongVoice ? 3 : 1;
        if (!this.clickSuppression || this.confirmFrames >= this.confirmFramesNeeded) {
          this.gateOpen = true;
          this.holdFrames = this.holdFramesMax;
          this.confirmFrames = 0;
        }
      } else if (this.confirmFrames > 0) {
        this.confirmFrames = Math.max(0, this.confirmFrames - 2);
      }
    }

    // 5. Write incoming audio to 12ms lookahead ring & render smoothly gated delayed output
    const targetGain = this.noiseGate ? (this.gateOpen ? 1 : 0) : 1;
    const coeff = targetGain > this.currentGain ? this.attackCoeff : this.releaseCoeff;
    const ring = this.ring;
    const delayLen = this.delayLen;
    let idx = this.writeIdx;
    let g = this.currentGain;

    for (let i = 0; i < n; i += 1) {
      const delayed = ring[idx];
      ring[idx] = input[i];
      idx += 1;
      if (idx >= delayLen) idx = 0;

      g += (targetGain - g) * coeff;
      if (g < 0.0005 && targetGain === 0) g = 0;
      output[i] = delayed * g;
    }

    this.writeIdx = idx;
    this.currentGain = g;

    // 6. Lightweight throttled UI meter report (~16 Hz)
    this.meterBlocks += 1;
    if (this.meterBlocks >= this.meterIntervalBlocks) {
      this.meterBlocks = 0;
      this.port.postMessage({
        db: displayDb,
        noiseFloorDb: this.noiseFloorDb,
        thresholdDb: openDb,
        speaking: this.noiseGate ? this.gateOpen : displayDb >= -54,
        clickBlocked: this.clickBlockedFrames > 0,
      });
    }

    return true;
  }
}

registerProcessor('${WORKLET_NAME}', OrzSpeechGateProcessor);
`;

async function ensureSpeechGateWorklet(ctx: AudioContext): Promise<boolean> {
  if (!ctx.audioWorklet || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  if (registeredContexts.has(ctx)) return true;

  const blob = new Blob([SPEECH_GATE_WORKLET_SOURCE], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  try {
    await ctx.audioWorklet.addModule(url);
    registeredContexts.add(ctx);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function measureRmsDb(buffer: Float32Array<ArrayBuffer>): { db: number; peak: number; rms: number } {
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const x = buffer[i];
    const ax = x < 0 ? -x : x;
    if (ax > peak) peak = ax;
    sumSq += x * x;
  }
  const rms = Math.sqrt(sumSq / buffer.length);
  const db = rms > 1e-6 ? Math.max(-100, Math.min(0, 20 * Math.log10(rms))) : -100;
  return { db, peak, rms };
}

function computeVocalAndHighRatios(
  analyser: AnalyserNode,
  sampleRate: number,
  freqDbBuffer: Float32Array<ArrayBuffer>,
): { vocalRatio: number; highRatio: number } {
  analyser.getFloatFrequencyData(freqDbBuffer);
  const binHz = sampleRate / analyser.fftSize;
  let vocalPower = 0;
  let highPower = 0;
  let totalPower = 0;
  for (let i = 1; i < freqDbBuffer.length; i += 1) {
    const hz = i * binHz;
    if (hz < 60 || hz > 9000) continue;
    const db = freqDbBuffer[i];
    if (!Number.isFinite(db) || db <= -110) continue;
    const power = Math.pow(10, db / 10);
    totalPower += power;
    if (hz >= 100 && hz <= 3400) vocalPower += power;
    else if (hz >= 3800) highPower += power;
  }
  if (totalPower <= 1e-12) return { vocalRatio: 0, highRatio: 0 };
  return {
    vocalRatio: vocalPower / totalPower,
    highRatio: highPower / totalPower,
  };
}

/**
 * Create the real-time adaptive speech gate node (AudioWorklet with 12ms lookahead when available,
 * falling back cleanly to a main-thread adaptive gate with DelayNode lookahead).
 */
export async function createSpeechGateNode(
  ctx: AudioContext,
  initialSettings: VoiceSettings,
  onMeter?: (meter: MicMeterSnapshot) => void,
): Promise<SpeechGateHandle> {
  const workletReady = await ensureSpeechGateWorklet(ctx);
  if (workletReady && typeof AudioWorkletNode !== 'undefined') {
    try {
      const node = new AudioWorkletNode(ctx, WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: {
          noiseGate: initialSettings.noiseGate,
          autoSensitivity: initialSettings.autoSensitivity,
          voiceIsolation: initialSettings.voiceIsolation,
          clickSuppression: initialSettings.clickSuppression,
          noiseFilterStrength: initialSettings.noiseFilterStrength,
          noiseGateThresholdDb: initialSettings.noiseGateThresholdDb,
        },
      });
      node.port.onmessage = (event: MessageEvent<MicMeterSnapshot>) => {
        if (event.data) onMeter?.(event.data);
      };
      return {
        inputNode: node,
        outputNode: node,
        updateSettings: (next) => {
          node.port.postMessage({
            noiseGate: next.noiseGate,
            autoSensitivity: next.autoSensitivity,
            voiceIsolation: next.voiceIsolation,
            clickSuppression: next.clickSuppression,
            noiseFilterStrength: next.noiseFilterStrength,
            noiseGateThresholdDb: next.noiseGateThresholdDb,
          });
        },
        dispose: () => {
          node.port.onmessage = null;
          node.disconnect();
        },
      };
    } catch {
      // Fall through to fallback DelayNode + AnalyserNode gate below.
    }
  }

  // Fallback path (still uses 12ms lookahead DelayNode + adaptive noise floor + hysteresis!)
  let settings = initialSettings;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.25;

  const lookahead = ctx.createDelay(0.05);
  lookahead.delayTime.value = 0.012;

  const gateGain = ctx.createGain();
  gateGain.gain.value = settings.noiseGate ? 0 : 1;

  analyser.connect(lookahead);
  lookahead.connect(gateGain);

  const sampleBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
  const freqBuf = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4));
  let gateOpen = !settings.noiseGate;
  let noiseFloorDb = -64;
  let floorBootstrapped = false;
  let lastSpeechAt = 0;

  const timer = window.setInterval(() => {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    analyser.getFloatTimeDomainData(sampleBuf);
    const { db, peak, rms } = measureRmsDb(sampleBuf);
    const { vocalRatio, highRatio } = computeVocalAndHighRatios(analyser, ctx.sampleRate, freqBuf);
    const crest = rms > 1e-6 ? peak / rms : 0;

    if (db > -96) {
      if (!floorBootstrapped) {
        noiseFloorDb = Math.max(-76, Math.min(-40, db));
        floorBootstrapped = true;
      } else if (db < noiseFloorDb) {
        noiseFloorDb += (db - noiseFloorDb) * 0.16;
      } else if (!gateOpen && db < noiseFloorDb + 9.5 && crest < 3.6) {
        noiseFloorDb += (db - noiseFloorDb) * 0.012;
      }
      noiseFloorDb = Math.max(-76, Math.min(-32, noiseFloorDb));
    }

    const s = Math.max(0, Math.min(100, settings.noiseFilterStrength)) / 100;
    const autoOpenDb = Math.max(-60, Math.min(-26, noiseFloorDb + (5.5 + s * 4.0)));
    const openDb = settings.autoSensitivity ? autoOpenDb : settings.noiseGateThresholdDb;
    const closeDb = openDb - 4.5;
    const hfClickLimit = 0.54 - s * 0.16;
    const crestLimit = 4.9 - s * 0.9;
    const minVocalRatio = 0.22 + s * 0.16;
    const isClick =
      settings.clickSuppression &&
      db > openDb - 2 &&
      (highRatio > hfClickLimit || (crest > crestLimit && vocalRatio < minVocalRatio + 0.14));
    const vocalOk = !settings.voiceIsolation || vocalRatio >= minVocalRatio || db >= openDb + 11;
    const speechFrame = db >= (gateOpen ? closeDb : openDb) && vocalOk && !isClick;

    const nowMs = Date.now();
    if (speechFrame) lastSpeechAt = nowMs;

    if (settings.noiseGate) {
      const shouldOpen = speechFrame || (gateOpen && nowMs - lastSpeechAt <= 260);
      if (shouldOpen !== gateOpen) {
        gateOpen = shouldOpen;
        gateGain.gain.setTargetAtTime(
          gateOpen ? 1 : 0,
          ctx.currentTime,
          gateOpen ? 0.004 : 0.055,
        );
      }
    } else if (!gateOpen) {
      gateOpen = true;
      gateGain.gain.setTargetAtTime(1, ctx.currentTime, 0.015);
    }

    onMeter?.({
      db,
      noiseFloorDb,
      thresholdDb: openDb,
      speaking: settings.noiseGate ? gateOpen : db >= -54,
      clickBlocked: isClick && !gateOpen,
    });
  }, 30);

  return {
    inputNode: analyser,
    outputNode: gateGain,
    updateSettings: (next) => {
      settings = next;
      if (!next.noiseGate) {
        gateOpen = true;
        gateGain.gain.setTargetAtTime(1, ctx.currentTime, 0.015);
      }
    },
    dispose: () => {
      window.clearInterval(timer);
      analyser.disconnect();
      lookahead.disconnect();
      gateGain.disconnect();
    },
  };
}

/**
 * Tune WebRTC Opus SDP parameters for crisp, resilient voice chat:
 * - useinbandfec=1 (packet-loss resilience on Wi-Fi/mobile)
 * - usedtx=1 (discontinuous transmission during silence: lower bandwidth & background hiss)
 * - maxaveragebitrate=48000 (clean wideband speech)
 */
export function tuneVoiceOpusSdp(sdp: string | undefined): string | undefined {
  if (!sdp) return sdp;
  const lines = sdp.split('\r\n');
  const opusPayloads = new Set<string>();
  for (const line of lines) {
    const match = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
    if (match) opusPayloads.add(match[1]);
  }
  if (opusPayloads.size === 0) return sdp;

  const ensureParam = (fmtp: string, key: string, value: string): string => {
    const re = new RegExp(`(^|;|\\s)${key}=[^;\\s]+`, 'i');
    if (re.test(fmtp)) return fmtp.replace(re, `$1${key}=${value}`);
    return `${fmtp};${key}=${value}`;
  };

  let inFirstAudio = false;
  let audioSectionIndex = 0;

  return lines
    .map((line) => {
      if (line.startsWith('m=')) {
        if (line.startsWith('m=audio')) {
          audioSectionIndex += 1;
          // Mid 0 (first audio section) is the microphone; mid 2 (second audio section) is screen music/system audio.
          inFirstAudio = audioSectionIndex === 1;
        } else {
          inFirstAudio = false;
        }
        return line;
      }
      if (!inFirstAudio) return line;
      const fmtpMatch = line.match(/^a=fmtp:(\d+)\s+(.*)$/);
      if (!fmtpMatch || !opusPayloads.has(fmtpMatch[1])) return line;
      let params = fmtpMatch[2];
      params = ensureParam(params, 'useinbandfec', '1');
      params = ensureParam(params, 'usedtx', '1');
      params = ensureParam(params, 'maxaveragebitrate', '48000');
      return `a=fmtp:${fmtpMatch[1]} ${params}`;
    })
    .join('\r\n');
}
