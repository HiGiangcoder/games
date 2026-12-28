import { getEffectiveVolumes, playSfx } from '@/lib/audioAssets';

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

let lastHoverAt = 0;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = getEffectiveVolumes().sfxVolume * 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

export function disposeAstralAudio(): void {
  if (ctx) {
    void ctx.close().catch(() => undefined);
    ctx = null;
    master = null;
  }
}

function tone(freq: number, startOffset: number, duration: number, type: OscillatorType, peak = 0.16) {
  const vol = getEffectiveVolumes().sfxVolume;
  if (vol <= 0) return;
  const audio = ensureContext();
  if (!audio || !master) return;
  master.gain.value = vol * 0.5;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  const t0 = audio.currentTime + startOffset;
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain).connect(master);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

export const astralSfx = {
  draw() {
    playSfx('select');
  },
  flip(reversed: boolean) {
    if (reversed) {
      tone(392, 0, 0.28, 'triangle', 0.12);
      tone(311.13, 0.08, 0.34, 'triangle', 0.1);
    } else {
      tone(523.25, 0, 0.24, 'triangle', 0.12);
      tone(659.25, 0.07, 0.3, 'triangle', 0.1);
    }
    playSfx('rotate');
  },
  place() {
    playSfx('drop');
    tone(880, 0, 0.18, 'sine', 0.08);
  },
  error() {
    playSfx('error');
  },
  comboStep(step: number) {
    const freq = PENTATONIC[Math.min(step, PENTATONIC.length - 1)];
    tone(freq, 0, 0.5, 'sine', 0.16);
    tone(freq * 2, 0.02, 0.35, 'triangle', 0.06);
  },
  eclipse() {
    tone(261.63, 0, 1.2, 'sine', 0.16);
    tone(392, 0.1, 1.1, 'sine', 0.12);
    tone(523.25, 0.2, 1.4, 'triangle', 0.1);
    playSfx('bong');
  },
  resolveGood() {
    playSfx('collect');
  },
  cascadeCard(step: number) {
    const freq = PENTATONIC[Math.min(step, PENTATONIC.length - 1)];
    tone(freq, 0, 0.34, 'sine', 0.13);
  },
  aspectBell(kind: string, step: number) {
    const base = PENTATONIC[Math.min(step + 2, PENTATONIC.length - 1)];
    if (kind === 'eclipse') {
      tone(261.63, 0, 1.2, 'sine', 0.16);
      tone(392, 0.1, 1.1, 'sine', 0.12);
      tone(523.25, 0.2, 1.4, 'triangle', 0.1);
      playSfx('bong');
      return;
    }
    if (kind === 'grandCross') {
      tone(base, 0, 1.1, 'sine', 0.16);
      tone(base * 1.5, 0.06, 0.9, 'triangle', 0.1);
      tone(base * 2, 0.12, 1.2, 'sine', 0.08);
      playSfx('bong');
      return;
    }
    tone(base, 0, 0.7, 'sine', 0.16);
    tone(base * 2, 0.05, 0.5, 'triangle', 0.09);
  },
  objectiveChime() {
    [0, 1, 2].forEach((i) => tone(PENTATONIC[i + 3], i * 0.07, 0.55, 'sine', 0.13));
    playSfx('confirmation');
  },
  voidWarning() {
    tone(196, 0, 0.5, 'sawtooth', 0.07);
    tone(155.56, 0.1, 0.55, 'sawtooth', 0.06);
    playSfx('error');
  },
  reroll() {
    [0, 1, 2, 3].forEach((i) => tone(PENTATONIC[7 - i], i * 0.04, 0.3, 'triangle', 0.1));
    playSfx('switch');
  },
  returnCard() {
    playSfx('back');
    tone(523.25, 0, 0.22, 'sine', 0.1);
  },
  /**
   * Hover feedback. Uses the CC0 pack already shipped in `public/sounds/sfx`
   * (`tick.ogg`) plus a very soft shimmer, throttled so sweeping across the hand
   * does not machine-gun.
   */
  hoverCard() {
    const now = performance.now();
    if (now - lastHoverAt < 110) return;
    lastHoverAt = now;
    playSfx('tick');
    if (ctx && ctx.state === 'running') {
      tone(1567.98, 0.01, 0.12, 'sine', 0.028);
      tone(2093.0, 0.03, 0.09, 'triangle', 0.018);
    }
  },
  win() {
    playSfx('win');
    [0, 1, 2, 3].forEach((i) => tone(PENTATONIC[i + 2], i * 0.09, 0.6, 'sine', 0.12));
  },
};
