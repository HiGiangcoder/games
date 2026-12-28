import type { CaptureResult, SpeechCapabilities, VoiceAccent } from './types';

interface RecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface RecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: RecognitionAlternativeLike;
}

interface RecognitionResultListLike {
  length: number;
  [index: number]: RecognitionResultLike;
}

interface RecognitionEventLike {
  resultIndex: number;
  results: RecognitionResultListLike;
}

interface RecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: RecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type RecognitionConstructor = new () => SpeechRecognitionLike;

interface WindowWithRecognition {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
}

function getRecognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const candidate = window as unknown as WindowWithRecognition;
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export function getSpeechCapabilities(): SpeechCapabilities {
  return {
    recognition: getRecognitionConstructor() !== null,
    recorder: typeof MediaRecorder !== 'undefined',
    audio: Boolean(getAudioContextClass() && navigator.mediaDevices?.getUserMedia),
  };
}

export interface CaptureCallbacks {
  onTranscript?: (text: string, isFinal: boolean) => void;
  onLevel?: (rms: number, speaking: boolean) => void;
  onSpeechStart?: () => void;
  onError?: (message: string) => void;
}

export interface CaptureOptions {
  accent: VoiceAccent;
  /** Milliseconds already elapsed since the prompt appeared (used by Speed Signal). */
  reactionOffsetMs?: number;
}

const ACCENT_LANG: Record<VoiceAccent, string> = {
  US: 'en-US',
  UK: 'en-GB',
  AU: 'en-AU',
};

const METER_INTERVAL_MS = 50;
const SPEECH_THRESHOLD = 0.012;

function friendlyMicError(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone permission was denied. Allow mic access in your browser, then try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was detected. Connect one, then try again.';
  }
  if (name === 'NotReadableError') {
    return 'Your microphone is busy in another app. Close it and try again.';
  }
  return 'Could not access your microphone.';
}

function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return options.find((type) => MediaRecorder.isTypeSupported(type));
}

/**
 * Captures one speaking turn:
 *  - Layer 1: Web Speech API interim/final transcripts (when available).
 *  - Layer 2: Web Audio RMS envelope, pauses, speaking time and loudness.
 *  - MediaRecorder clip kept only in RAM for the "Hear Yourself" button.
 *
 * Every resource is released in stop()/abort(); no audio ever leaves the device.
 */
export class SpeechCapture {
  private accent: VoiceAccent = 'US';
  private callbacks: CaptureCallbacks = {};
  private active = false;
  private manualStop = false;
  private startedAt = 0;
  private reactionOffsetMs = 0;

  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private highPass: BiquadFilterNode | null = null;
  private lowPass: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleBuffer = new Float32Array(0);

  private recorder: MediaRecorder | null = null;
  private recorderMime: string | null = null;
  private chunks: BlobPart[] = [];

  private recognition: SpeechRecognitionLike | null = null;
  private recognitionActive = false;
  private recognitionRestarts = 0;
  private finalTranscript = '';
  private interimTranscript = '';
  private confidence = 0;

  private meterTimer: number | null = null;
  private envelope: number[] = [];
  private speakingMs = 0;
  private pauses = 0;
  private firstSoundAt: number | null = null;
  private lastSpeechAt = 0;
  private silenceStartedAt: number | null = null;
  private peakRms = 0;
  private rmsTotal = 0;
  private rmsSamples = 0;

  async start(callbacks: CaptureCallbacks, options: CaptureOptions): Promise<SpeechCapabilities> {
    if (this.active) return getSpeechCapabilities();
    this.callbacks = callbacks;
    this.accent = options.accent;
    this.reactionOffsetMs = options.reactionOffsetMs ?? 0;
    this.active = true;
    this.manualStop = false;
    this.finalTranscript = '';
    this.interimTranscript = '';
    this.confidence = 0;
    this.envelope = [];
    this.speakingMs = 0;
    this.pauses = 0;
    this.firstSoundAt = null;
    this.lastSpeechAt = 0;
    this.silenceStartedAt = null;
    this.peakRms = 0;
    this.rmsTotal = 0;
    this.rmsSamples = 0;
    this.chunks = [];
    this.recognitionActive = false;
    this.recognitionRestarts = 0;
    this.startedAt = performance.now();

    const AudioCtx = getAudioContextClass();
    if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) {
      this.active = false;
      throw new Error('Voice capture is not supported in this browser.');
    }

    const ctx = new AudioCtx();
    this.ctx = ctx;
    void ctx.resume().catch(() => undefined);

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
    } catch (error) {
      await this.teardown();
      throw new Error(friendlyMicError(error));
    }

    if (!this.active) {
      await this.teardown();
      return getSpeechCapabilities();
    }

    this.source = ctx.createMediaStreamSource(this.stream);
    this.highPass = ctx.createBiquadFilter();
    this.highPass.type = 'highpass';
    this.highPass.frequency.value = 90;
    this.lowPass = ctx.createBiquadFilter();
    this.lowPass.type = 'lowpass';
    this.lowPass.frequency.value = 5200;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.25;
    this.source.connect(this.highPass);
    this.highPass.connect(this.lowPass);
    this.lowPass.connect(this.analyser);
    this.sampleBuffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));

    this.startRecorder();
    this.startRecognition();
    this.startMeter();

    return getSpeechCapabilities();
  }

  private startRecorder(): void {
    if (typeof MediaRecorder === 'undefined' || !this.stream) return;
    try {
      const mime = pickRecorderMime();
      this.recorderMime = mime ?? null;
      this.recorder = mime ? new MediaRecorder(this.stream, { mimeType: mime }) : new MediaRecorder(this.stream);
      this.recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) this.chunks.push(event.data);
      };
      this.recorder.start(250);
    } catch {
      this.recorder = null;
      this.recorderMime = null;
    }
  }

  private startRecognition(): void {
    const Ctor = getRecognitionConstructor();
    if (!Ctor) return;
    try {
      const recognition = new Ctor();
      this.recognition = recognition;
      recognition.lang = ACCENT_LANG[this.accent];
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const alternative = result[0];
          if (!alternative) continue;
          if (result.isFinal) {
            this.finalTranscript = `${this.finalTranscript} ${alternative.transcript}`.trim();
            if (Number.isFinite(alternative.confidence)) {
              this.confidence = Math.max(this.confidence, alternative.confidence);
            }
          } else {
            interim = `${interim} ${alternative.transcript}`.trim();
          }
        }
        this.interimTranscript = interim;
        const combined = `${this.finalTranscript} ${this.interimTranscript}`.trim();
        this.callbacks.onTranscript?.(combined, interim.length === 0);
      };

      recognition.onerror = (event) => {
        if (event.error === 'no-speech' || event.error === 'aborted') return;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          this.recognitionActive = false;
          this.callbacks.onError?.(
            'Speech recognition was blocked. Your voice is still recorded, so you can use Studio mode.',
          );
        }
      };

      recognition.onend = () => {
        if (!this.active || this.manualStop) return;
        if (this.recognitionRestarts < 4) {
          this.recognitionRestarts += 1;
          window.setTimeout(() => {
            if (!this.active || this.manualStop) return;
            try {
              recognition.start();
            } catch {
              // Ignore rapid restart errors; audio capture continues.
            }
          }, 120);
        }
      };

      recognition.start();
      this.recognitionActive = true;
    } catch {
      this.recognition = null;
      this.recognitionActive = false;
    }
  }

  private startMeter(): void {
    if (this.meterTimer !== null) window.clearInterval(this.meterTimer);
    this.meterTimer = window.setInterval(() => this.sampleLevel(), METER_INTERVAL_MS);
  }

  private sampleLevel(): void {
    if (!this.active || !this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.sampleBuffer);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < this.sampleBuffer.length; i += 1) {
      const value = this.sampleBuffer[i];
      sum += value * value;
      const abs = Math.abs(value);
      if (abs > peak) peak = abs;
    }
    const rms = Math.sqrt(sum / this.sampleBuffer.length);
    const now = performance.now();
    const speaking = rms >= SPEECH_THRESHOLD;

    this.envelope.push(rms);
    if (this.envelope.length > 2400) this.envelope.shift();
    this.rmsTotal += rms;
    this.rmsSamples += 1;
    if (peak > this.peakRms) this.peakRms = peak;

    if (speaking) {
      if (this.firstSoundAt === null) {
        this.firstSoundAt = now;
        this.callbacks.onSpeechStart?.();
      }
      if (this.silenceStartedAt !== null) {
        const gap = now - this.silenceStartedAt;
        if (gap >= 900) this.pauses += 1;
        this.silenceStartedAt = null;
      }
      this.lastSpeechAt = now;
      this.speakingMs += METER_INTERVAL_MS;
    } else if (this.lastSpeechAt > 0 && this.silenceStartedAt === null) {
      this.silenceStartedAt = now;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    this.callbacks.onLevel?.(rms, speaking);
  }

  getLiveLevel(): number {
    const last = this.envelope[this.envelope.length - 1] ?? 0;
    return Math.min(1, last * 7);
  }

  isActive(): boolean {
    return this.active;
  }

  private buildBlob(): Blob | null {
    if (this.chunks.length === 0) return null;
    try {
      return new Blob(this.chunks, { type: this.recorderMime ?? 'audio/webm' });
    } catch {
      return null;
    }
  }

  private stopRecorder(): Promise<Blob | null> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') {
      const blob = this.buildBlob();
      this.recorder = null;
      return Promise.resolve(blob);
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        this.recorder = null;
        resolve(this.buildBlob());
      };
      recorder.addEventListener('stop', finish, { once: true });
      try {
        recorder.stop();
      } catch {
        finish();
      }
      window.setTimeout(finish, 700);
    });
  }

  async stop(): Promise<CaptureResult> {
    if (!this.active) {
      return this.emptyResult();
    }
    this.active = false;
    this.manualStop = true;
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }

    const durationMs = performance.now() - this.startedAt;

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Already ended.
      }
      // Give the recogniser a moment to deliver its final result.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 280));
    }

    const blob = await this.stopRecorder();
    const transcript = `${this.finalTranscript} ${this.interimTranscript}`.replace(/\s+/g, ' ').trim();
    const avgRms = this.rmsSamples > 0 ? this.rmsTotal / this.rmsSamples : 0;
    const reactionMs = this.firstSoundAt === null
      ? null
      : Math.round(this.firstSoundAt - this.startedAt + this.reactionOffsetMs);

    await this.teardown();

    return {
      transcript,
      confidence: this.confidence,
      durationMs,
      reactionMs,
      metrics: {
        envelope: [...this.envelope],
        avgRms,
        peakRms: this.peakRms,
        pauses: this.pauses,
        speakingMs: this.speakingMs,
        durationMs,
      },
      blob,
      hasAsr: this.recognitionActive,
    };
  }

  private emptyResult(): CaptureResult {
    return {
      transcript: '',
      confidence: 0,
      durationMs: 0,
      reactionMs: null,
      metrics: {
        envelope: [],
        avgRms: 0,
        peakRms: 0,
        pauses: 0,
        speakingMs: 0,
        durationMs: 0,
      },
      blob: null,
      hasAsr: false,
    };
  }

  private async teardown(): Promise<void> {
    this.active = false;
    this.manualStop = true;
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    if (this.recognition) {
      this.recognition.onresult = null;
      this.recognition.onerror = null;
      this.recognition.onend = null;
      try {
        this.recognition.abort();
      } catch {
        // Already stopped.
      }
      this.recognition = null;
      this.recognitionActive = false;
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Already stopped.
      }
    }
    this.recorder = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.source?.disconnect();
    this.highPass?.disconnect();
    this.lowPass?.disconnect();
    this.analyser?.disconnect();
    this.source = null;
    this.highPass = null;
    this.lowPass = null;
    this.analyser = null;
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      try {
        await ctx.close();
      } catch {
        // Context may already be closed.
      }
    }
  }

  /** Hard cancel without waiting for a final transcript. */
  abort(): void {
    void this.teardown();
  }
}
