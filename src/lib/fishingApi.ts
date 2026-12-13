import { backendFetch } from './backend';

/**
 * REST client for the fishing island server API (profile / sell / buy /
 * islands). Guests simply never call this — the game keeps their save in
 * this game's own localStorage namespace instead.
 */

export interface FishingInventory {
  rodTier: number;
  lineTier: number;
  hookTier: number;
  baitId: string;
  baitStock: number;
}

export interface FishingProfile {
  coins: number;
  inventory: FishingInventory;
  dex: string[];
  showcase: string[];
  appearance: Record<string, number>;
}

export interface IslandSummary {
  id: string;
  count: number;
  capacity: number;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  return backendFetch<T>(path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

export function fetchFishingProfile(): Promise<FishingProfile> {
  return call<FishingProfile>('/api/fishing/profile');
}

export function sellCatches(
  catches: Array<{ creatureId: string; weightKg: number }>,
): Promise<FishingProfile & { earned: number; sold: number }> {
  return call<FishingProfile & { earned: number; sold: number }>('/api/fishing/sell', {
    method: 'POST',
    body: JSON.stringify({ catches }),
  });
}

export function buyFishingItem(item: 'rod' | 'line' | 'hook' | 'bait', baitId?: string): Promise<FishingProfile> {
  return call<FishingProfile>('/api/fishing/buy', {
    method: 'POST',
    body: JSON.stringify({ item, ...(baitId ? { baitId } : {}) }),
  });
}

export function saveAppearance(appearance: Record<string, number>): Promise<FishingProfile> {
  return call<FishingProfile>('/api/fishing/appearance', {
    method: 'POST',
    body: JSON.stringify({ appearance }),
  });
}

export function saveShowcase(showcase: string[]): Promise<FishingProfile> {
  return call<FishingProfile>('/api/fishing/showcase', {
    method: 'POST',
    body: JSON.stringify({ showcase }),
  });
}

export function logCatch(creatureId: string): Promise<FishingProfile> {
  return call<FishingProfile>('/api/fishing/catch-log', {
    method: 'POST',
    body: JSON.stringify({ creatureId }),
  });
}

export function fetchIslands(): Promise<{ commonId: string; capacity: number; islands: IslandSummary[] }> {
  return call('/api/fishing/islands');
}

export function heartbeatIsland(islandId: string, role: 'host' | 'guest'): Promise<{ islandId: string }> {
  return call('/api/fishing/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ islandId, role }),
  });
}

export function leaveIsland(islandId: string): Promise<{ ok: boolean; closed: boolean }> {
  return call('/api/fishing/leave', {
    method: 'POST',
    body: JSON.stringify({ islandId }),
  });
}
