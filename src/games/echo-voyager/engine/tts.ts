import type { VoiceAccent } from './types';
import { holdVoiceAudio } from './audioBus';

const ACCENT_LANG: Record<VoiceAccent, string> = {
  US: 'en-US',
  UK: 'en-GB',
  AU: 'en-AU',
};

const PREFERRED_NAMES: Record<VoiceAccent, string[]> = {
  US: ['Samantha', 'Alex', 'Ava', 'Allison', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny'],
  UK: ['Daniel', 'Serena', 'Kate', 'Google UK English Female', 'Microsoft Sonia', 'Microsoft Libby'],
  AU: ['Karen', 'Lee', 'Catherine', 'Google UK English Female', 'Microsoft Natasha'],
};

let pendingFinish: (() => void) | null = null;
let activeRelease: (() => void) | null = null;
let voicesWarmed = false;

function pickVoice(voices: SpeechSynthesisVoice[], accent: VoiceAccent): SpeechSynthesisVoice | null {
  const lang = ACCENT_LANG[accent];
  const exact = voices.filter((voice) => voice.lang.toLowerCase().replace('_', '-') === lang.toLowerCase());
  if (exact.length === 0) {
    const fallback = voices.filter((voice) => voice.lang.toLowerCase().startsWith('en'));
    return fallback[0] ?? null;
  }
  const names = PREFERRED_NAMES[accent].map((name) => name.toLowerCase());
  const preferred = exact.find((voice) => names.some((name) => voice.name.toLowerCase().includes(name)));
  return preferred ?? exact[0];
}

export function warmUpVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || voicesWarmed) return;
  voicesWarmed = true;
  window.speechSynthesis.getVoices();
}

export function speechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const finish = pendingFinish;
  pendingFinish = null;
  finish?.();
}

export interface SpeakOptions {
  accent?: VoiceAccent;
  rate?: number;
  pitch?: number;
}

/**
 * Speak a native model sentence. Returns a promise that resolves when playback
 * ends (or immediately with a safe timeout if the browser never fires onend).
 */
export function speakText(text: string, options: SpeakOptions = {}): Promise<void> {
  if (!speechSynthesisSupported() || !text.trim()) return Promise.resolve();
  const synth = window.speechSynthesis;
  stopSpeaking();

  const accent = options.accent ?? 'US';
  const rate = Math.min(1.4, Math.max(0.55, options.rate ?? 1));
  const release = holdVoiceAudio();
  activeRelease = release;

  return new Promise<void>((resolve) => {
    let settled = false;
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

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = ACCENT_LANG[accent];
    utterance.rate = rate;
    utterance.pitch = options.pitch ?? 1;
    utterance.volume = 1;
    const voices = synth.getVoices();
    const voice = pickVoice(voices, accent);
    if (voice) utterance.voice = voice;

    utterance.onend = finish;
    utterance.onerror = finish;
    pendingFinish = finish;

    timeout = window.setTimeout(finish, Math.max(3500, (text.length * 95) / rate + 1800));

    try {
      synth.resume();
      synth.speak(utterance);
    } catch {
      finish();
    }
  });
}

/** Release any resources when the game unmounts. */
export function disposeTts(): void {
  stopSpeaking();
  activeRelease?.();
  activeRelease = null;
}
