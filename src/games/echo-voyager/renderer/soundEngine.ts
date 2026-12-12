let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (ctx) return ctx;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  ctx = new AudioCtx();
  master = ctx.createGain();
  master.gain.value = 0.32;
  master.connect(ctx.destination);
  return ctx;
}

export function unlockAudioEngine(): void {
  const context = getContext();
  if (context && context.state === 'suspended') {
    void context.resume().catch(() => undefined);
  }
}

function tone(
  frequency: number,
  duration: number,
  type: OscillatorType,
  gainValue: number,
  delay = 0,
): void {
  const context = getContext();
  if (!context || !master) return;
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  const start = context.currentTime + delay;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(master);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880];

export function playWordChime(index: number): void {
  const freq = PENTATONIC[index % PENTATONIC.length];
  tone(freq, 0.18, 'sine', 0.16);
  tone(freq * 2, 0.12, 'triangle', 0.04);
}

export function playStreakChord(level: number): void {
  const root = PENTATONIC[Math.min(PENTATONIC.length - 1, level % PENTATONIC.length)];
  const ratios = [1, 1.25, 1.5, 2];
  ratios.forEach((ratio, index) => {
    tone(root * ratio, 0.42 + index * 0.05, index % 2 === 0 ? 'sine' : 'triangle', 0.11, index * 0.045);
  });
}

export function playMissTick(): void {
  tone(196, 0.16, 'triangle', 0.08);
  tone(146.8, 0.22, 'sine', 0.06, 0.05);
}

export function playUiClick(): void {
  tone(660, 0.06, 'square', 0.03);
}

export function playRadioTune(): void {
  const context = getContext();
  if (!context || !master) return;
  const duration = 0.7;
  const buffer = context.createBuffer(1, context.sampleRate * duration, context.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < channel.length; i += 1) {
    const fade = 1 - i / channel.length;
    channel[i] = (Math.random() * 2 - 1) * 0.14 * fade;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1400;
  filter.Q.value = 0.8;
  const gain = context.createGain();
  gain.gain.value = 0.22;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  source.start();
  tone(523.25, 0.3, 'sine', 0.06, 0.42);
  tone(659.25, 0.4, 'sine', 0.06, 0.6);
}

export function disposeAudioEngine(): void {
  if (ctx) {
    const context = ctx;
    ctx = null;
    master = null;
    void context.close().catch(() => undefined);
  }
}
