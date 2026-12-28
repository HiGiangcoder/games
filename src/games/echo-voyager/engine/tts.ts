import type { VoiceAccent } from './types';
import { holdVoiceAudio } from './audioBus';
import { getSampleAudio } from '../data/sampleAudio';

const ACCENT_LANG: Record<VoiceAccent, string> = {
  US: 'en-US',
  UK: 'en-GB',
  AU: 'en-AU',
};

const PREFERRED_NAMES: Record<VoiceAccent, string[]> = {
  US: [
    'Ava (Natural)',
    'Aria',
    'Jenny',
    'Ava',
    'Samantha',
    'Alex',
    'Allison',
    'Google US English',
  ],
  UK: [
    'Sonia (Natural)',
    'Libby',
    'Sonia',
    'Daniel',
    'Serena',
    'Kate',
    'Google UK English Female',
  ],
  AU: [
    'Natasha (Natural)',
    'Natasha',
    'Karen',
    'Lee',
    'Catherine',
    'Google UK English Female',
  ],
};

/** Name fragments that usually mean a higher-quality neural voice. */
const QUALITY_HINTS = ['natural', 'neural', 'premium', 'enhanced', 'siri'];
const CLOUD_HINTS = ['google', 'microsoft'];

let pendingFinish: (() => void) | null = null;
let activeRelease: (() => void) | null = null;
let activeAudio: HTMLAudioElement | null = null;
let voicesWarmed = false;
let visibilityHandler: (() => void) | null = null;
let playbackGen = 0;
const voiceCache = new Map<VoiceAccent, SpeechSynthesisVoice>();
let voicesPromise: Promise<SpeechSynthesisVoice[]> | null = null;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function scoreVoice(voice: SpeechSynthesisVoice, accent: VoiceAccent): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase().replace('_', '-');
  let score = 0;
  if (lang === ACCENT_LANG[accent].toLowerCase()) score += 60;
  else if (lang.startsWith('en-')) score += 20;
  else return -1;
  PREFERRED_NAMES[accent].forEach((preferred, index) => {
    if (name.includes(preferred.toLowerCase())) score += 40 - index * 3;
  });
  for (const hint of QUALITY_HINTS) if (name.includes(hint)) score += 18;
  for (const hint of CLOUD_HINTS) if (name.includes(hint)) score += 8;
  if (voice.localService) score += 4;
  if (voice.default) score += 2;
  return score;
}

function pickVoice(voices: SpeechSynthesisVoice[], accent: VoiceAccent): SpeechSynthesisVoice | null {
  const cached = voiceCache.get(accent);
  if (cached && voices.some((voice) => voice.voiceURI === cached.voiceURI)) return cached;
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const score = scoreVoice(voice, accent);
    if (score > bestScore) {
      best = voice;
      bestScore = score;
    }
  }
  if (best && bestScore > 0) {
    voiceCache.set(accent, best);
    return best;
  }
  return null;
}

/** Resolve the voice list, waiting once for `voiceschanged` on cold starts. */
function loadVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const current = synth.getVoices();
  if (current.length > 0) return Promise.resolve(current);
  if (voicesPromise) return voicesPromise;
  voicesPromise = new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      synth.removeEventListener('voiceschanged', done);
      resolve(synth.getVoices());
    };
    const timer = window.setTimeout(done, 900);
    synth.addEventListener('voiceschanged', done);
  });
  return voicesPromise;
}

export function warmUpVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || voicesWarmed) return;
  voicesWarmed = true;
  const synth = window.speechSynthesis;
  synth.getVoices();
  void loadVoices(synth).then((voices) => {
    // Warm the cache so the first spoken line does not scan the list.
    for (const accent of Object.keys(ACCENT_LANG) as VoiceAccent[]) pickVoice(voices, accent);
  });
  // Speech synthesis can drop queued work when the tab is hidden; resume on return.
  if (!visibilityHandler) {
    visibilityHandler = () => {
      if (!document.hidden && window.speechSynthesis.speaking) window.speechSynthesis.resume();
    };
    document.addEventListener('visibilitychange', visibilityHandler);
  }
}

export function speechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking(): void {
  playbackGen += 1;
  // Settle the active playback first so it cannot fall back to TTS afterwards.
  const finish = pendingFinish;
  pendingFinish = null;
  finish?.();
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export interface SpeakOptions {
  accent?: VoiceAccent;
  rate?: number;
  pitch?: number;
  /** Skip the pre-narrated clip and always use the browser voice. */
  preferTts?: boolean;
}

/** Group text into short utterances so prosody stays natural on long lines. */
function splitUtterances(text: string): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]*/g) ?? [text];
  const out: string[] = [];
  let buffer = '';
  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (buffer && (buffer.length + piece.length > 170 || buffer.split(/\s+/).length > 34)) {
      out.push(buffer);
      buffer = piece;
    } else {
      buffer = buffer ? `${buffer} ${piece}` : piece;
    }
  }
  if (buffer) out.push(buffer);
  return out.length > 0 ? out : [text];
}

type ClipOutcome = 'ended' | 'failed' | 'aborted';

/** Play a pre-narrated clip and report how it ended. */
function playClip(url: string, rate: number): Promise<ClipOutcome> {
  if (typeof Audio === 'undefined') return Promise.resolve('failed');
  const release = holdVoiceAudio();
  activeRelease = release;

  return new Promise<ClipOutcome>((resolve) => {
    const audio = new Audio(url);
    activeAudio = audio;
    audio.preload = 'auto';
    audio.playbackRate = clamp(rate, 0.75, 1.3);
    audio.preservesPitch = true;
    let settled = false;
    let cancelled = false;
    let timeout = 0;

    const finish = (outcome: ClipOutcome) => {
      if (settled) return;
      settled = true;
      if (timeout) window.clearTimeout(timeout);
      audio.onloadedmetadata = null;
      audio.onended = null;
      audio.onerror = null;
      if (pendingFinish === cancel) pendingFinish = null;
      if (activeAudio === audio) activeAudio = null;
      if (activeRelease === release) activeRelease = null;
      release();
      resolve(cancelled ? 'aborted' : outcome);
    };

    // Let `stopSpeaking()` cut a clip short instead of waiting for it to end.
    const cancel = () => {
      cancelled = true;
      finish('aborted');
    };

    const armTimeout = (seconds: number) => {
      if (timeout) window.clearTimeout(timeout);
      timeout = window.setTimeout(() => finish('failed'), Math.max(2600, (seconds / audio.playbackRate) * 1000 + 1800));
    };

    pendingFinish = cancel;
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) armTimeout(audio.duration);
    };
    audio.onended = () => finish('ended');
    audio.onerror = () => finish('failed');
    armTimeout(12);
    audio.play().catch(() => finish('failed'));
  });
}

/** Browser speech synthesis fallback for lines without a narrated clip. */
function speakWithSynth(
  text: string,
  accent: VoiceAccent,
  rate: number,
  pitch: number,
): Promise<void> {
  if (!speechSynthesisSupported()) return Promise.resolve();
  const synth = window.speechSynthesis;
  const chunks = splitUtterances(text);
  const release = holdVoiceAudio();
  activeRelease = release;

  return new Promise<void>((resolve) => {
    let settled = false;
    let chunkIndex = 0;
    let timeout = 0;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timeout) window.clearTimeout(timeout);
      if (pendingFinish === finish) pendingFinish = null;
      if (activeRelease === release) activeRelease = null;
      release();
      resolve();
    };

    const speakChunk = (voices: SpeechSynthesisVoice[]) => {
      if (settled) return;
      const chunk = chunks[chunkIndex];
      if (!chunk) {
        finish();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = ACCENT_LANG[accent];
      utterance.rate = rate;
      utterance.pitch = pitch;
      utterance.volume = 1;
      const voice = pickVoice(voices, accent);
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        if (settled) return;
        if (timeout) window.clearTimeout(timeout);
        chunkIndex += 1;
        // Small breath between sentences keeps long monologues human.
        window.setTimeout(() => speakChunk(voices), chunks.length > 1 ? 120 : 0);
      };
      utterance.onerror = finish;
      pendingFinish = finish;
      if (timeout) window.clearTimeout(timeout);
      timeout = window.setTimeout(
        finish,
        Math.max(3200, ((chunk.length * 95) / rate) + 1800),
      );
      try {
        synth.speak(utterance);
      } catch {
        finish();
      }
    };

    // Register before the voice lookup so a stop during warm-up still cancels.
    pendingFinish = finish;
    void loadVoices(synth).then((voices) => {
      if (settled) return;
      try {
        synth.resume();
      } catch {
        // Some browsers throw when the queue is empty; speaking still works.
      }
      speakChunk(voices);
    });
  });
}

/**
 * Speak a native model sentence: pre-narrated neural audio when available,
 * otherwise the best matching browser voice.
 *
 * Returns a promise that resolves when playback ends (or immediately with a
 * safe timeout if the browser never fires `onend`).
 */
export function speakText(text: string, options: SpeakOptions = {}): Promise<void> {
  const line = text.trim();
  if (!line) return Promise.resolve();
  const accent = options.accent ?? 'US';
  const rate = clamp(options.rate ?? 1, 0.55, 1.4);
  const pitch = options.pitch ?? 1;
  stopSpeaking();
  const gen = playbackGen;

  const clip = options.preferTts ? null : getSampleAudio(line, accent);
  if (clip) {
    return playClip(clip, rate).then((outcome) => {
      if (gen !== playbackGen || outcome !== 'failed') return undefined;
      return speakWithSynth(line, accent, rate, pitch);
    });
  }
  return speakWithSynth(line, accent, rate, pitch);
}

/** Release any resources when the game unmounts. */
export function disposeTts(): void {
  stopSpeaking();
  activeRelease?.();
  activeRelease = null;
  if (visibilityHandler && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = null;
  }
  voicesWarmed = false;
}
