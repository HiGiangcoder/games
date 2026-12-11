/**
 * Audio asset loader, background-music manager and user audio settings.
 *
 * Sound effects and background music are CC0-licensed files served from
 * `/public/sounds`. No external services are used at runtime.
 */

import { readStorage, writeStorage } from '@/lib/storage';

export type SfxName =
  | 'click'
  | 'select'
  | 'drop'
  | 'error'
  | 'confirmation'
  | 'back'
  | 'switch'
  | 'open'
  | 'close'
  | 'bong'
  | 'tick'
  | 'impactWood'
  | 'impactMetal'
  | 'impactSoft'
  | 'explosion'
  | 'laser'
  | 'boom'
  | 'collect'
  | 'metalClick'
  | 'start'
  | 'miss'
  | 'win'
  | 'gameover'
  | 'line'
  | 'tetris'
  | 'move'
  | 'rotate';

const SFX_PATHS: Record<SfxName, string> = {
  click: '/sounds/sfx/click.ogg',
  select: '/sounds/sfx/select.ogg',
  drop: '/sounds/sfx/drop.ogg',
  error: '/sounds/sfx/error.ogg',
  confirmation: '/sounds/sfx/confirmation.ogg',
  back: '/sounds/sfx/back.ogg',
  switch: '/sounds/sfx/switch.ogg',
  open: '/sounds/sfx/open.ogg',
  close: '/sounds/sfx/close.ogg',
  bong: '/sounds/sfx/bong.ogg',
  tick: '/sounds/sfx/tick.ogg',
  impactWood: '/sounds/sfx/impactWood.ogg',
  impactMetal: '/sounds/sfx/impactMetal.ogg',
  impactSoft: '/sounds/sfx/impactSoft.ogg',
  explosion: '/sounds/sfx/explosion.ogg',
  laser: '/sounds/sfx/laser.ogg',
  boom: '/sounds/sfx/boom.ogg',
  collect: '/sounds/sfx/collect.ogg',
  metalClick: '/sounds/sfx/metalClick.ogg',
  start: '/sounds/sfx/open.ogg',
  miss: '/sounds/sfx/error.ogg',
  win: '/sounds/sfx/confirmation.ogg',
  gameover: '/sounds/sfx/boom.ogg',
  line: '/sounds/sfx/collect.ogg',
  tetris: '/sounds/sfx/bong.ogg',
  move: '/sounds/sfx/tick.ogg',
  rotate: '/sounds/sfx/switch.ogg',
};

/** Which background loop is playing: soft hub music or in-game music. */
export type MusicTrack = 'hub' | 'game';

const MUSIC_PATHS: Record<MusicTrack, string> = {
  hub: '/sounds/music/hub-loop.ogg',
  game: '/sounds/music/bg-loop.ogg',
};

export interface AudioSettings {
  musicVolume: number;
  sfxVolume: number;
}

const SETTINGS_GAME_ID = 'settings';
const SETTINGS_KEY = 'audio';
const DEFAULT_SETTINGS: AudioSettings = { musicVolume: 0.4, sfxVolume: 0.7 };
const CROSSFADE_MS = 450;

function clampVolume(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function loadSettings(): AudioSettings {
  const stored = readStorage<Partial<AudioSettings>>(SETTINGS_GAME_ID, SETTINGS_KEY, {});
  return {
    musicVolume: clampVolume(Number(stored.musicVolume), DEFAULT_SETTINGS.musicVolume),
    sfxVolume: clampVolume(Number(stored.sfxVolume), DEFAULT_SETTINGS.sfxVolume),
  };
}

let settings: AudioSettings = loadSettings();
const settingsListeners = new Set<(next: AudioSettings) => void>();

export function getAudioSettings(): AudioSettings {
  return settings;
}

/** Subscribe to audio settings changes. Returns an unsubscribe function. */
export function subscribeAudioSettings(listener: (next: AudioSettings) => void): () => void {
  settingsListeners.add(listener);
  return () => settingsListeners.delete(listener);
}

function commitSettings(next: AudioSettings): void {
  settings = next;
  writeStorage(SETTINGS_GAME_ID, SETTINGS_KEY, next);
  for (const listener of settingsListeners) listener(next);
}

export function setMusicVolume(value: number): void {
  const musicVolume = clampVolume(value, settings.musicVolume);
  commitSettings({ ...settings, musicVolume });
  applyMusicVolume();
}

export function setSfxVolume(value: number): void {
  const sfxVolume = clampVolume(value, settings.sfxVolume);
  commitSettings({ ...settings, sfxVolume });
}

export function resetAudioSettings(): void {
  commitSettings({ ...DEFAULT_SETTINGS });
  applyMusicVolume();
}

const audioCache = new Map<SfxName, HTMLAudioElement>();

/** Play a short sound effect by name, at the user-configured SFX volume. */
export function playSfx(name: SfxName): void {
  const volume = settings.sfxVolume;
  if (volume <= 0) return;
  let audio = audioCache.get(name);
  if (!audio) {
    audio = new Audio(SFX_PATHS[name]);
    audio.preload = 'auto';
    audioCache.set(name, audio);
  }
  audio.volume = volume;
  audio.currentTime = 0;
  audio.play().catch(() => {
    // Autoplay may be blocked until the user interacts; ignore.
  });
}

let musicEl: HTMLAudioElement | null = null;
let currentTrack: MusicTrack | null = null;
let desiredTrack: MusicTrack = 'hub';
let musicStarted = false;
const fadeTimers = new Set<number>();
const musicMuteSources = new Set<string>();
const musicMuteListeners = new Set<(muted: boolean) => void>();

function effectiveMusicVolume(): number {
  return musicMuteSources.size > 0 ? 0 : settings.musicVolume;
}

export function isMusicAutoMuted(): boolean {
  return musicMuteSources.size > 0;
}

export function subscribeMusicAutoMuted(listener: (muted: boolean) => void): () => void {
  musicMuteListeners.add(listener);
  return () => {
    musicMuteListeners.delete(listener);
  };
}

/**
 * Temporarily mute background music while voice chat or mic check is active,
 * without overwriting the user's saved music volume setting.
 */
export function setMusicAutoMuted(source: string, muted: boolean): void {
  const wasMuted = musicMuteSources.size > 0;
  if (muted) musicMuteSources.add(source);
  else musicMuteSources.delete(source);
  const nowMuted = musicMuteSources.size > 0;
  if (wasMuted === nowMuted) return;

  for (const listener of musicMuteListeners) listener(nowMuted);
  if (!musicEl) return;
  clearFadeTimers();
  const target = effectiveMusicVolume();
  fadeTo(musicEl, musicEl.volume, target, nowMuted ? 160 : 300);
}

function clearFadeTimers(): void {
  for (const timer of fadeTimers) window.clearInterval(timer);
  fadeTimers.clear();
}

function applyMusicVolume(): void {
  if (musicEl) musicEl.volume = effectiveMusicVolume();
}

/** Fade an audio element to `to` over `durationMs`, calling `onDone` at the end. */
function fadeTo(
  audio: HTMLAudioElement,
  from: number,
  to: number,
  durationMs: number,
  onDone?: () => void,
): void {
  const steps = Math.max(1, Math.round(durationMs / 30));
  let step = 0;
  const timer = window.setInterval(() => {
    step += 1;
    const progress = Math.min(1, step / steps);
    audio.volume = from + (to - from) * progress;
    if (progress >= 1) {
      window.clearInterval(timer);
      fadeTimers.delete(timer);
      onDone?.();
    }
  }, 30);
  fadeTimers.add(timer);
}

function swapTrack(track: MusicTrack): void {
  clearFadeTimers();

  const old = musicEl;
  currentTrack = track;
  if (old) {
    fadeTo(old, old.volume, 0, CROSSFADE_MS, () => {
      old.pause();
      old.removeAttribute('src');
    });
  }

  const audio = new Audio(MUSIC_PATHS[track]);
  audio.loop = true;
  audio.volume = 0;
  musicEl = audio;
  audio.play().catch(() => {
    // Music starts on the first user gesture if autoplay is blocked.
  });
  fadeTo(audio, 0, effectiveMusicVolume(), CROSSFADE_MS);
}

/**
 * Select the background loop that should play (`hub` outside games, `game`
 * inside). Safe to call before playback is unlocked: the choice is remembered
 * and used when `startMusic` runs.
 */
export function setMusicTrack(track: MusicTrack): void {
  desiredTrack = track;
  if (!musicStarted || currentTrack === track) return;
  swapTrack(track);
}

/** Start the selected background loop (idempotent; call after a user gesture). */
export function startMusic(): void {
  if (musicStarted) return;
  musicStarted = true;
  swapTrack(desiredTrack);
}

/** Stop the background music loop. */
export function stopMusic(): void {
  clearFadeTimers();
  if (musicEl) {
    musicEl.pause();
    musicEl.removeAttribute('src');
    musicEl = null;
  }
  currentTrack = null;
  musicStarted = false;
}
