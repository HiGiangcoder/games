/**
 * Audio asset loader, celestial background-music manager, playlist/shuffle
 * support, and user audio settings.
 *
 * All sound effects and music tracks are CC0 1.0 (public domain) files served
 * from `/public/sounds`. No external services are used at runtime.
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

/** Context hint passed by AppShell (`hub` outside games, `game` inside a game). */
export type MusicTrack = 'hub' | 'game';

export type MusicTrackId =
  | 'sparkling-cosmic-dust'
  | 'moongate'
  | 'alone-with-the-stars'
  | 'celestial-peace'
  | 'mystical-piano'
  | 'celestial-harmony'
  | 'classic-arcade';

export interface MusicTrackMeta {
  id: MusicTrackId;
  title: string;
  artist: string;
  mood: string;
  duration: string;
  path: string;
  theme: 'astrology' | 'classic';
}

export const MUSIC_CATALOG: readonly MusicTrackMeta[] = [
  {
    id: 'sparkling-cosmic-dust',
    title: 'Sparkling Cosmic Dust',
    artist: 'Zane Little Music',
    mood: 'Dreamy shooting-star chimes · Default',
    duration: '1:24',
    path: '/sounds/music/sparkling-cosmic-dust.ogg',
    theme: 'astrology',
  },
  {
    id: 'moongate',
    title: 'Moongate',
    artist: 'Tsorthan Grove',
    mood: 'Mystical moonlit sanctuary & astral runes',
    duration: '2:54',
    path: '/sounds/music/moongate.ogg',
    theme: 'astrology',
  },
  {
    id: 'alone-with-the-stars',
    title: 'Alone with the Stars',
    artist: 'Tsorthan Grove',
    mood: 'Quiet night-sky stargazing ambience',
    duration: '1:25',
    path: '/sounds/music/alone-with-the-stars.ogg',
    theme: 'astrology',
  },
  {
    id: 'celestial-peace',
    title: 'Chamber of Celestial Peace',
    artist: 'Tsorthan Grove',
    mood: 'Tranquil starlight cathedral pad',
    duration: '3:33',
    path: '/sounds/music/celestial-peace.ogg',
    theme: 'astrology',
  },
  {
    id: 'mystical-piano',
    title: 'Mystical Piano',
    artist: 'Indieteur',
    mood: 'Ethereal midnight piano loop',
    duration: '1:35',
    path: '/sounds/music/mystical-piano.ogg',
    theme: 'astrology',
  },
  {
    id: 'celestial-harmony',
    title: 'Celestial Harmony',
    artist: 'vitalezzz',
    mood: 'Atmospheric cosmic synth pulse',
    duration: '3:10',
    path: '/sounds/music/celestial-harmony.ogg',
    theme: 'astrology',
  },
  {
    id: 'classic-arcade',
    title: 'Arcade Battle Loop',
    artist: 'OpenGameArt CC0',
    mood: 'Classic energetic arcade soundtrack',
    duration: '1:48',
    path: '/sounds/music/bg-loop.ogg',
    theme: 'classic',
  },
] as const;

export const DEFAULT_MUSIC_TRACK_ID: MusicTrackId = 'sparkling-cosmic-dust';

const MUSIC_BY_ID: Record<MusicTrackId, MusicTrackMeta> = Object.fromEntries(
  MUSIC_CATALOG.map((track) => [track.id, track]),
) as Record<MusicTrackId, MusicTrackMeta>;

const ASTROLOGY_TRACK_IDS: readonly MusicTrackId[] = MUSIC_CATALOG.filter(
  (t) => t.theme === 'astrology',
).map((t) => t.id);

export interface AudioSettings {
  musicVolume: number;
  sfxVolume: number;
  musicTrackId: MusicTrackId;
  musicShuffle: boolean;
}

const SETTINGS_GAME_ID = 'settings';
const SETTINGS_KEY = 'audio';
const DEFAULT_SETTINGS: AudioSettings = {
  musicVolume: 0.4,
  sfxVolume: 0.7,
  musicTrackId: DEFAULT_MUSIC_TRACK_ID,
  musicShuffle: false,
};
const CROSSFADE_MS = 450;

function clampVolume(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function isValidTrackId(value: unknown): value is MusicTrackId {
  return typeof value === 'string' && value in MUSIC_BY_ID;
}

function loadSettings(): AudioSettings {
  const stored = readStorage<Partial<AudioSettings>>(SETTINGS_GAME_ID, SETTINGS_KEY, {});
  return {
    musicVolume: clampVolume(Number(stored.musicVolume), DEFAULT_SETTINGS.musicVolume),
    sfxVolume: clampVolume(Number(stored.sfxVolume), DEFAULT_SETTINGS.sfxVolume),
    musicTrackId: isValidTrackId(stored.musicTrackId)
      ? stored.musicTrackId
      : DEFAULT_SETTINGS.musicTrackId,
    musicShuffle: Boolean(stored.musicShuffle),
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

export function getMusicTrackMeta(id: MusicTrackId): MusicTrackMeta {
  return MUSIC_BY_ID[id] ?? MUSIC_BY_ID[DEFAULT_MUSIC_TRACK_ID];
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
  const prevTrack = currentPlayingId;
  const prevShuffle = settings.musicShuffle;
  commitSettings({ ...DEFAULT_SETTINGS });
  applyMusicVolume();
  if (musicStarted && (prevTrack !== DEFAULT_MUSIC_TRACK_ID || prevShuffle)) {
    playTrackById(DEFAULT_MUSIC_TRACK_ID);
  }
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
let currentPlayingId: MusicTrackId = settings.musicTrackId;
let musicStarted = false;
let shuffleBag: MusicTrackId[] = [];
const fadeTimers = new Set<number>();
const musicMuteSources = new Set<string>();
const musicMuteListeners = new Set<(muted: boolean) => void>();
const nowPlayingListeners = new Set<(trackId: MusicTrackId) => void>();

function notifyNowPlaying(id: MusicTrackId): void {
  currentPlayingId = id;
  for (const listener of nowPlayingListeners) listener(id);
}

export function getCurrentPlayingTrackId(): MusicTrackId {
  return currentPlayingId;
}

export function subscribeNowPlaying(listener: (trackId: MusicTrackId) => void): () => void {
  nowPlayingListeners.add(listener);
  return () => {
    nowPlayingListeners.delete(listener);
  };
}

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

/** Pick the next shuffled track without repeating until every celestial track has played. */
function pickNextShuffleTrack(excludeId: MusicTrackId): MusicTrackId {
  if (shuffleBag.length === 0) {
    const pool = [...ASTROLOGY_TRACK_IDS];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    shuffleBag = pool;
  }
  let idx = shuffleBag.findIndex((id) => id !== excludeId);
  if (idx < 0) idx = 0;
  const [picked] = shuffleBag.splice(idx, 1);
  return picked ?? DEFAULT_MUSIC_TRACK_ID;
}

function pickSequentialNextTrack(currentId: MusicTrackId): MusicTrackId {
  const idx = MUSIC_CATALOG.findIndex((item) => item.id === currentId);
  const next = MUSIC_CATALOG[(idx + 1) % MUSIC_CATALOG.length];
  return next ? next.id : DEFAULT_MUSIC_TRACK_ID;
}

function playTrackById(trackId: MusicTrackId): void {
  clearFadeTimers();
  const meta = getMusicTrackMeta(trackId);
  const old = musicEl;
  notifyNowPlaying(meta.id);

  if (old) {
    old.onended = null;
    fadeTo(old, old.volume, 0, CROSSFADE_MS, () => {
      old.pause();
      old.removeAttribute('src');
    });
  }

  const audio = new Audio(meta.path);
  audio.loop = !settings.musicShuffle;
  audio.volume = 0;
  audio.onended = () => {
    if (musicEl !== audio) return;
    if (settings.musicShuffle) {
      playTrackById(pickNextShuffleTrack(meta.id));
    }
  };
  musicEl = audio;
  audio.play().catch(() => {
    // Music starts on the first user gesture if autoplay is blocked.
  });
  fadeTo(audio, 0, effectiveMusicVolume(), CROSSFADE_MS);
}

/** Select a specific background music track (persists & plays immediately). */
export function setSelectedMusicTrack(trackId: MusicTrackId): void {
  if (!isValidTrackId(trackId)) return;
  commitSettings({ ...settings, musicTrackId: trackId });
  musicStarted = true;
  playTrackById(trackId);
}

/** Enable or disable Shuffle mode across the celestial soundtrack. */
export function setMusicShuffle(enabled: boolean): void {
  commitSettings({ ...settings, musicShuffle: enabled });
  if (musicEl) {
    musicEl.loop = !enabled;
  }
  if (enabled) {
    shuffleBag = [];
    if (!musicStarted) {
      musicStarted = true;
      playTrackById(pickNextShuffleTrack(currentPlayingId));
    }
  }
}

/** Skip immediately to the next track (random when Shuffle is ON, next in catalog otherwise). */
export function nextMusicTrack(): MusicTrackId {
  const nextId = settings.musicShuffle
    ? pickNextShuffleTrack(currentPlayingId)
    : pickSequentialNextTrack(currentPlayingId);
  if (!settings.musicShuffle) {
    commitSettings({ ...settings, musicTrackId: nextId });
  }
  musicStarted = true;
  playTrackById(nextId);
  return nextId;
}

/**
 * Retained for AppShell navigation hooks (`hub` outside games, `game` inside).
 * Respects the user's chosen celestial track or active shuffle session without jarring resets.
 */
export function setMusicTrack(_track: MusicTrack): void {
  // User-selected celestial track / shuffle playlist stays continuous across Hub & games.
}

/** Start the selected background music (idempotent; call after a user gesture). */
export function startMusic(): void {
  if (musicStarted) return;
  musicStarted = true;
  const initialId = settings.musicShuffle
    ? pickNextShuffleTrack(currentPlayingId)
    : settings.musicTrackId;
  playTrackById(initialId);
}

/** Stop the background music loop. */
export function stopMusic(): void {
  clearFadeTimers();
  if (musicEl) {
    musicEl.onended = null;
    musicEl.pause();
    musicEl.removeAttribute('src');
    musicEl = null;
  }
  musicStarted = false;
}
