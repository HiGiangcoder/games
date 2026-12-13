import { createGameStorage } from '@/lib/storage';
import { getAudioSettings } from '@/lib/audioAssets';

/**
 * Per-game volume preferences. Each game may remember its own music/SFX
 * levels (stored in that game's own namespace); unset games follow the hub's
 * global audio settings. Applied via `setGameAudioOverride` on entering a
 * game and cleared on leaving (see GamePage).
 */
export interface GameAudioPrefs {
  musicVolume: number;
  sfxVolume: number;
}

const PREFS_KEY = 'audio-override';

function clamp01(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

/** Saved per-game levels, or null when this game was never adjusted. */
export function loadGameAudioPrefs(gameId: string): GameAudioPrefs | null {
  const raw = createGameStorage(gameId).get<Partial<GameAudioPrefs> | null>(PREFS_KEY, null);
  if (!raw || typeof raw !== 'object') return null;
  const global = getAudioSettings();
  return {
    musicVolume: clamp01(raw.musicVolume, global.musicVolume),
    sfxVolume: clamp01(raw.sfxVolume, global.sfxVolume),
  };
}

export function saveGameAudioPrefs(gameId: string, prefs: GameAudioPrefs): void {
  createGameStorage(gameId).set(PREFS_KEY, {
    musicVolume: clamp01(prefs.musicVolume, 0),
    sfxVolume: clamp01(prefs.sfxVolume, 0),
  });
}

export function clearGameAudioPrefs(gameId: string): void {
  createGameStorage(gameId).remove(PREFS_KEY);
}
