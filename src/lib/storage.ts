const STORAGE_PREFIX = 'orz-games';
const HIGH_SCORE_KEY = 'high-score';

function buildKey(gameId: string, key: string): string {
  return `${STORAGE_PREFIX}:${gameId}:${key}`;
}

export function readStorage<T>(gameId: string, key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(buildKey(gameId, key));
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStorage<T>(gameId: string, key: string, value: T): void {
  try {
    window.localStorage.setItem(buildKey(gameId, key), JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-browsing errors gracefully
  }
}

export function removeStorage(gameId: string, key: string): void {
  try {
    window.localStorage.removeItem(buildKey(gameId, key));
  } catch {
    // Ignore storage errors gracefully
  }
}

export function getGameHighScore(gameId: string): number {
  const value = readStorage<number>(gameId, HIGH_SCORE_KEY, 0);
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Persists a new high score if it beats the stored value.
 * Returns `true` when a new personal best was set.
 */
export function saveGameHighScore(gameId: string, score: number): boolean {
  if (!Number.isFinite(score) || score <= 0) return false;
  const current = getGameHighScore(gameId);
  if (score > current) {
    writeStorage(gameId, HIGH_SCORE_KEY, score);
    return true;
  }
  return false;
}

export function createGameStorage(gameId: string) {
  return {
    get: <T,>(key: string, fallback: T) => readStorage<T>(gameId, key, fallback),
    set: <T,>(key: string, value: T) => writeStorage<T>(gameId, key, value),
    remove: (key: string) => removeStorage(gameId, key),
    getHighScore: () => getGameHighScore(gameId),
    saveHighScore: (score: number) => saveGameHighScore(gameId, score),
  };
}
