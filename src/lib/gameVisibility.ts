import { useEffect, useState } from 'react';
import { backendFetchOrNull } from '@/lib/backend';
import { createGameStorage } from '@/lib/storage';

const storage = createGameStorage('hub');
const CACHE_KEY = 'hidden-games';

function readCachedIds(): string[] {
  const raw = storage.get<unknown>(CACHE_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

let hiddenIds: ReadonlySet<string> = new Set(readCachedIds());
let loaded = false;
let inflight: Promise<string[]> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getHiddenGameIds(): ReadonlySet<string> {
  return hiddenIds;
}

export function isGameHidden(gameId: string): boolean {
  return hiddenIds.has(gameId);
}

export function setHiddenGameIdsLocal(ids: readonly string[]): void {
  const clean = Array.from(new Set(ids.filter((v) => typeof v === 'string' && v.trim().length > 0)));
  hiddenIds = new Set(clean);
  loaded = true;
  storage.set(CACHE_KEY, clean);
  notify();
}

export async function loadHiddenGames(force = false): Promise<string[]> {
  if (loaded && !force) return Array.from(hiddenIds);
  if (inflight && !force) return inflight;

  const task = (async () => {
    const data = await backendFetchOrNull<{ hiddenGameIds?: unknown }>('/api/games/hidden');
    if (data && Array.isArray(data.hiddenGameIds)) {
      const clean = data.hiddenGameIds.filter((v): v is string => typeof v === 'string');
      setHiddenGameIdsLocal(clean);
      return clean;
    }
    loaded = true;
    notify();
    return Array.from(hiddenIds);
  })();

  inflight = task;
  task.finally(() => {
    if (inflight === task) inflight = null;
  });
  return task;
}

export function subscribeHiddenGames(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHiddenGameIds(): { hiddenIds: ReadonlySet<string>; loaded: boolean } {
  const [state, setState] = useState<{ hiddenIds: ReadonlySet<string>; loaded: boolean }>(() => ({
    hiddenIds,
    loaded,
  }));

  useEffect(() => {
    const unsubscribe = subscribeHiddenGames(() => {
      setState({ hiddenIds, loaded });
    });
    void loadHiddenGames();
    return unsubscribe;
  }, []);

  return state;
}
