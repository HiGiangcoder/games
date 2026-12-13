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
  | 'classic-arcade'
  | 'cozy-puzzle-title'
  | 'cozy-puzzle-in-game-2'
  | 'cozy-puzzle-in-game-3'
  | 'keep-your-dream-alive'
  | 'chiploop'
  | 'fusion-jazz'
  | 'emotional-piano';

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
  {
    id: 'cozy-puzzle-title',
    title: 'Cozy Puzzle Title',
    artist: 'MintoDog',
    mood: 'Warm puzzle title loop · flute & brass',
    duration: '1:01',
    path: '/sounds/music/cozy-puzzle-title.ogg',
    theme: 'classic',
  },
  {
    id: 'cozy-puzzle-in-game-2',
    title: 'Cozy Puzzle In-Game 2',
    artist: 'MintoDog',
    mood: 'Relaxed puzzle stage loop · piano & brass',
    duration: '2:08',
    path: '/sounds/music/cozy-puzzle-in-game-2.ogg',
    theme: 'classic',
  },
  {
    id: 'cozy-puzzle-in-game-3',
    title: 'Cozy Puzzle In-Game 3',
    artist: 'MintoDog',
    mood: 'Upbeat puzzle stage loop · guitar & mallet',
    duration: '2:04',
    path: '/sounds/music/cozy-puzzle-in-game-3.ogg',
    theme: 'classic',
  },
  {
    id: 'keep-your-dream-alive',
    title: 'Keep Your Dream Alive!',
    artist: 'congusbongus',
    mood: 'Upbeat seamless chiptune loop',
    duration: '1:13',
    path: '/sounds/music/keep-your-dream-alive.ogg',
    theme: 'classic',
  },
  {
    id: 'chiploop',
    title: 'Chiploop',
    artist: 'iamoneabe',
    mood: 'Simple little chiptune loop',
    duration: '2:05',
    path: '/sounds/music/chiploop.ogg',
    theme: 'classic',
  },
  {
    id: 'fusion-jazz',
    title: '(Basically Not) Fusion Jazz',
    artist: 'Spring Spring',
    mood: 'Short chill fusion-jazz loop',
    duration: '4:06',
    path: '/sounds/music/fusion-jazz.ogg',
    theme: 'astrology',
  },
  {
    id: 'emotional-piano',
    title: 'Emotional Piano Loop',
    artist: 'extenz',
    mood: 'Sad, tense piano loop',
    duration: '0:28',
    path: '/sounds/music/emotional-piano.ogg',
    theme: 'astrology',
  },
] as const;

export const DEFAULT_MUSIC_TRACK_ID: MusicTrackId = 'sparkling-cosmic-dust';

const MUSIC_BY_ID: Record<MusicTrackId, MusicTrackMeta> = Object.fromEntries(
  MUSIC_CATALOG.map((track) => [track.id, track]),
) as Record<MusicTrackId, MusicTrackMeta>;

/** Track pool for hub shuffle: every catalog track except the classic arcade loop. */
const HUB_SHUFFLE_TRACK_IDS: readonly MusicTrackId[] = MUSIC_CATALOG.filter(
  (t) => t.id !== 'classic-arcade',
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
  // Hub music is on by default, but quiet: 25% until the user raises it.
  musicVolume: 0.25,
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

/** Play a short sound effect by name, at the effective (per-game aware) SFX volume. */
export function playSfx(name: SfxName): void {
  const volume = gameAudioOverride?.sfxVolume ?? settings.sfxVolume;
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

/**
 * Per-game volume override. Entering a game applies that game's saved levels
 * on top of the hub settings; leaving restores the hub levels. This is
 * ephemeral playback state only — it is never written to the global settings.
 */
export interface GameAudioOverride {
  musicVolume?: number;
  sfxVolume?: number;
}

let gameAudioOverride: GameAudioOverride | null = null;

export function setGameAudioOverride(override: GameAudioOverride | null): void {
  gameAudioOverride = override
    ? {
        musicVolume:
          override.musicVolume !== undefined
            ? clampVolume(override.musicVolume, settings.musicVolume)
            : undefined,
        sfxVolume:
          override.sfxVolume !== undefined
            ? clampVolume(override.sfxVolume, settings.sfxVolume)
            : undefined,
      }
    : null;
  if (musicEl) {
    // Per-element fades: this only retargets the current element's fade.
    fadeTo(musicEl, musicEl.volume, effectiveMusicVolume(), 150);
  }
}

/** Volumes actually heard right now (per-game override wins over hub settings). */
export function getEffectiveVolumes(): { musicVolume: number; sfxVolume: number } {
  return {
    musicVolume: gameAudioOverride?.musicVolume ?? settings.musicVolume,
    sfxVolume: gameAudioOverride?.sfxVolume ?? settings.sfxVolume,
  };
}

function effectiveMusicVolume(): number {
  if (musicMuteSources.size > 0) return 0;
  return gameAudioOverride?.musicVolume ?? settings.musicVolume;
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
  // Per-element fade: retargets only the current element.
  const target = effectiveMusicVolume();
  fadeTo(musicEl, musicEl.volume, target, nowMuted ? 160 : 300);
}

function applyMusicVolume(): void {
  if (musicEl) musicEl.volume = effectiveMusicVolume();
}

/** Fades run per element: starting a new fade on an element cancels its old one. */
const fadeTimersByAudio = new Map<HTMLAudioElement, number>();

function cancelFade(audio: HTMLAudioElement): void {
  const timer = fadeTimersByAudio.get(audio);
  if (timer !== undefined) {
    window.clearInterval(timer);
    fadeTimersByAudio.delete(audio);
  }
}

/** Fade an audio element to `to` over `durationMs`, calling `onDone` at the end. */
function fadeTo(
  audio: HTMLAudioElement,
  from: number,
  to: number,
  durationMs: number,
  onDone?: () => void,
): void {
  cancelFade(audio);
  const steps = Math.max(1, Math.round(durationMs / 30));
  let step = 0;
  const timer = window.setInterval(() => {
    step += 1;
    const progress = Math.min(1, step / steps);
    audio.volume = from + (to - from) * progress;
    if (progress >= 1) {
      window.clearInterval(timer);
      if (fadeTimersByAudio.get(audio) === timer) fadeTimersByAudio.delete(audio);
      onDone?.();
    }
  }, 30);
  fadeTimersByAudio.set(audio, timer);
}

/**
 * Where music is coming from right now. The hub plays the user's selected
 * track (or hub shuffle); a game with its own `music:` playlist in config
 * plays that playlist instead; a game without one keeps the hub soundtrack
 * (at that game's own volume level).
 */
export type MusicContext =
  | { kind: 'hub' }
  | { kind: 'game'; gameId: string; playlist: MusicTrackId[] };

let musicContext: MusicContext = { kind: 'hub' };
let contextBag: MusicTrackId[] = [];

function sanitizePlaylist(ids: readonly string[] | undefined): MusicTrackId[] {
  if (!ids) return [];
  const out: MusicTrackId[] = [];
  for (const id of ids) {
    if (isValidTrackId(id) && !out.includes(id)) out.push(id);
    if (out.length >= 4) break;
  }
  return out;
}

function activePlaylist(): MusicTrackId[] | null {
  return musicContext.kind === 'game' && musicContext.playlist.length > 0
    ? musicContext.playlist
    : null;
}

/** Tracks eligible to play in the current context, in draw order. */
function currentPool(): MusicTrackId[] {
  const playlist = activePlaylist();
  if (playlist) return playlist;
  return settings.musicShuffle ? [...HUB_SHUFFLE_TRACK_IDS] : [settings.musicTrackId];
}

function shuffledPool(pool: readonly MusicTrackId[]): MusicTrackId[] {
  const bag = [...pool];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

/** Next track from a pool without repeating until the pool is exhausted. */
function drawNext(pool: readonly MusicTrackId[], excludeId: MusicTrackId): MusicTrackId {
  if (pool.length === 0) return DEFAULT_MUSIC_TRACK_ID;
  if (pool.length === 1) return pool[0];
  if (contextBag.length === 0) contextBag = shuffledPool(pool);
  let idx = contextBag.findIndex((id) => id !== excludeId);
  if (idx < 0) idx = 0;
  const [picked] = contextBag.splice(idx, 1);
  return picked ?? pool[0];
}

function refreshLoopMode(): void {
  if (!musicEl) return;
  const pool = currentPool();
  musicEl.loop = pool.length <= 1;
  musicEl.onended = pool.length > 1 ? handleTrackEnded : null;
}

function handleTrackEnded(): void {
  if (!musicStarted) return;
  const pool = currentPool();
  if (pool.length <= 1) return;
  playTrackById(drawNext(pool, currentPlayingId));
}

/**
 * Switch the music context (hub ⇄ a specific game). Crossfades to a track
 * from the new context's pool; keeps the current track if it already belongs
 * to that pool. Before the first user gesture it only records intent —
 * `startMusic()` picks it up later (autoplay policy).
 */
export function setMusicContext(ctx: MusicContext): void {
  const next: MusicContext =
    ctx.kind === 'game'
      ? { kind: 'game', gameId: ctx.gameId, playlist: sanitizePlaylist(ctx.playlist) }
      : { kind: 'hub' };
  const signature = (c: MusicContext) =>
    c.kind === 'hub' ? 'hub' : `game:${c.gameId}:${c.playlist.join(',')}`;
  if (signature(next) === signature(musicContext)) return;

  musicContext = next;
  contextBag = [];
  if (!musicStarted) return;

  const pool = currentPool();
  if (musicEl && pool.includes(currentPlayingId)) {
    refreshLoopMode();
    return;
  }
  playTrackById(drawNext(pool, currentPlayingId));
}

function playTrackById(trackId: MusicTrackId): void {
  const meta = getMusicTrackMeta(trackId);
  const old = musicEl;
  notifyNowPlaying(meta.id);

  if (old) {
    // Retired track: stop it NOW. It must never keep sounding on its own —
    // a later fade (e.g. per-game volume override) cancelling this fade-out
    // must not leave the old track playing alongside the new one.
    old.onended = null;
    cancelFade(old);
    old.pause();
    old.removeAttribute('src');
    old.load();
  }

  const audio = new Audio(meta.path);
  const pool = currentPool();
  audio.loop = pool.length <= 1;
  audio.volume = 0;
  audio.onended = pool.length > 1 ? handleTrackEnded : null;
  musicEl = audio;
  audio.play().catch(() => {
    // Music starts on the first user gesture if autoplay is blocked.
  });
  fadeTo(audio, 0, effectiveMusicVolume(), CROSSFADE_MS);
}

/** Select a specific hub track (persists & plays immediately when in hub context). */
export function setSelectedMusicTrack(trackId: MusicTrackId): void {
  if (!isValidTrackId(trackId)) return;
  commitSettings({ ...settings, musicTrackId: trackId });
  musicStarted = true;
  // Inside a game with its own playlist the hub choice must not hijack the
  // game's soundtrack; it simply becomes the hub track for when we return.
  if (!activePlaylist()) {
    contextBag = [];
    playTrackById(trackId);
  }
}

/** Enable or disable Shuffle mode across the hub soundtrack. */
export function setMusicShuffle(enabled: boolean): void {
  commitSettings({ ...settings, musicShuffle: enabled });
  contextBag = [];
  if (!activePlaylist()) {
    refreshLoopMode();
    if (enabled && !musicStarted) {
      musicStarted = true;
      playTrackById(drawNext(currentPool(), currentPlayingId));
    }
  }
}

/** Skip to the next track in the current context's pool. */
export function nextMusicTrack(): MusicTrackId {
  const pool = currentPool();
  const nextId = drawNext(pool, currentPlayingId);
  // Only persist hub selections made in hub context.
  if (!activePlaylist() && !settings.musicShuffle) {
    commitSettings({ ...settings, musicTrackId: nextId });
  }
  musicStarted = true;
  playTrackById(nextId);
  return nextId;
}

/**
 * Retained for AppShell navigation hooks. Context is now driven explicitly by
 * `setMusicContext` (hub vs a specific game); this tracks the legacy
 * hub/game hint for any remaining callers.
 */
export function setMusicTrack(track: MusicTrack): void {
  if (track === 'hub') setMusicContext({ kind: 'hub' });
}

/** Start the background music for the current context (idempotent; call after a user gesture). */
export function startMusic(): void {
  if (musicStarted) return;
  musicStarted = true;
  const pool = currentPool();
  playTrackById(settings.musicShuffle && pool.length > 1 ? drawNext(pool, currentPlayingId) : pool[0] ?? currentPlayingId);
}

/** Stop the background music loop. */
export function stopMusic(): void {
  if (musicEl) {
    cancelFade(musicEl);
    musicEl.onended = null;
    musicEl.pause();
    musicEl.removeAttribute('src');
    musicEl.load();
    musicEl = null;
  }
  musicStarted = false;
}
