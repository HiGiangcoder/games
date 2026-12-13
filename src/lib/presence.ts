/**
 * Real-time online user presence for ORZ Games.
 *
 * Online: uses self-hosted presence over /api + SSE.
 * Offline: falls back to BroadcastChannel + namespaced storage heartbeat so
 * multi-tab local sessions still track online counts and active accounts.
 */

import { backendFetch, subscribeRealtimeTopic } from '@/lib/backend';
import { createGameStorage } from '@/lib/storage';

export interface OnlineUserEntry {
  tabId: string;
  username: string | null;
  displayName: string | null;
  userId: string | null;
  avatar: string | null;
  route: string;
  activity: string;
  updatedAt: number;
}

export interface PresenceSnapshot {
  /** Total distinct visitors currently online (signed-in users deduplicated + active guest tabs). */
  totalOnline: number;
  /** Distinct signed-in users currently online (sorted by most recent activity). */
  onlineUsers: OnlineUserEntry[];
}

export interface PresenceSelfPayload {
  username: string | null;
  displayName: string | null;
  userId: string | null;
  avatar: string | null;
  route: string;
  activity: string;
}

const presenceStorage = createGameStorage('presence');
const LOCAL_TABS_KEY = 'active-tabs';
const LOCAL_HEARTBEAT_MS = 10_000;
const LOCAL_STALE_MS = 16_000;
const MAX_PRESENCE_AVATAR_LEN = 320;

function makeTabId(): string {
  return `tab_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

function compactAvatar(avatar: string | null | undefined): string | null {
  if (!avatar || typeof avatar !== 'string') return null;
  const trimmed = avatar.trim();
  if (!trimmed || trimmed.length > MAX_PRESENCE_AVATAR_LEN) return null;
  return trimmed;
}

function normalizeEntry(raw: unknown, fallbackKey: string): OnlineUserEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const tabId = typeof obj.tabId === 'string' && obj.tabId ? obj.tabId : fallbackKey;
  const rawUser = typeof obj.username === 'string' ? obj.username.trim() : '';
  const username = rawUser && rawUser.toLowerCase() !== 'unknown' ? rawUser : null;
  const displayName =
    typeof obj.displayName === 'string' && obj.displayName.trim() ? obj.displayName.trim() : null;
  const userId = typeof obj.userId === 'string' && obj.userId ? obj.userId : null;
  const avatar = compactAvatar(typeof obj.avatar === 'string' ? obj.avatar : null);
  const route = typeof obj.route === 'string' && obj.route ? obj.route : '/';
  const activity = typeof obj.activity === 'string' && obj.activity ? obj.activity : 'In Hub';
  const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now();
  return { tabId, username, displayName, userId, avatar, route, activity, updatedAt };
}

function aggregateEntries(entries: OnlineUserEntry[]): PresenceSnapshot {
  const byUser = new Map<string, OnlineUserEntry>();
  const guestTabs = new Set<string>();

  for (const entry of entries) {
    if (entry.username) {
      const lower = entry.username.toLowerCase();
      const prev = byUser.get(lower);
      if (!prev || entry.updatedAt >= prev.updatedAt) {
        byUser.set(lower, entry);
      }
    } else {
      guestTabs.add(entry.tabId);
    }
  }

  const onlineUsers = [...byUser.values()].sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return (a.username ?? '').localeCompare(b.username ?? '');
  });

  const totalOnline = Math.max(1, onlineUsers.length + guestTabs.size);
  return { totalOnline, onlineUsers };
}

const myTabId = makeTabId();
let currentSelf: OnlineUserEntry = {
  tabId: myTabId,
  username: null,
  displayName: null,
  userId: null,
  avatar: null,
  route: '/',
  activity: 'In Hub',
  updatedAt: Date.now(),
};

let snapshot: PresenceSnapshot = { totalOnline: 1, onlineUsers: [] };
const listeners = new Set<(next: PresenceSnapshot) => void>();

/**
 * Skip React re-renders when a presence heartbeat returns identical data.
 * `updatedAt` is deliberately excluded: it changes on every heartbeat even
 * though nothing the UI shows has changed.
 */
function presenceSignature(next: PresenceSnapshot): string {
  let sig = `${next.totalOnline}#`;
  for (const user of next.onlineUsers) {
    sig += `${user.tabId}|${user.username}|${user.displayName}|${user.userId}|${user.avatar}|${user.route}|${user.activity};`;
  }
  return sig;
}

let lastSignature = '';

let started = false;
let realtimeUnsubscribe: (() => void) | null = null;
let backendHeartbeatTimer: number | null = null;
let localBc: BroadcastChannel | null = null;
let heartbeatTimer: number | null = null;
let unloadBound = false;

function emitSnapshot(next: PresenceSnapshot): void {
  const signature = presenceSignature(next);
  if (signature === lastSignature) return;
  lastSignature = signature;
  snapshot = next;
  for (const listener of listeners) listener(next);
}

export function getPresenceSnapshot(): PresenceSnapshot {
  return snapshot;
}

export function subscribePresence(listener: (next: PresenceSnapshot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readLocalTabs(): Record<string, OnlineUserEntry> {
  const raw = presenceStorage.get<Record<string, unknown>>(LOCAL_TABS_KEY, {});
  const now = Date.now();
  const clean: Record<string, OnlineUserEntry> = {};
  if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw)) {
      const entry = normalizeEntry(value, key);
      if (entry && now - entry.updatedAt <= LOCAL_STALE_MS) {
        clean[entry.tabId] = entry;
      }
    }
  }
  return clean;
}

function syncLocalTabs(includeSelf = true): void {
  const tabs = readLocalTabs();
  if (includeSelf) {
    currentSelf = { ...currentSelf, updatedAt: Date.now() };
    tabs[myTabId] = currentSelf;
  } else {
    delete tabs[myTabId];
  }
  presenceStorage.set(LOCAL_TABS_KEY, tabs);
  emitSnapshot(aggregateEntries(Object.values(tabs)));
  try {
    localBc?.postMessage({ type: 'sync' });
  } catch {
    // Channel closed
  }
}

function readBackendPresence(): void {
  void backendFetch<PresenceSnapshot>('/api/presence')
    .then((snap) => {
      if (snap && typeof snap.totalOnline === 'number') emitSnapshot(snap);
    })
    .catch(() => undefined);
}

function trackSelfOnline(): void {
  currentSelf = { ...currentSelf, updatedAt: Date.now() };
  void backendFetch('/api/presence/heartbeat', {
    method: 'POST',
    body: JSON.stringify(currentSelf),
  }).catch(() => {
    // Backend unreachable (local dev): fall back to same-browser tabs.
    syncLocalTabs(true);
  });
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key && !event.key.includes(LOCAL_TABS_KEY)) return;
  const tabs = readLocalTabs();
  if (!tabs[myTabId]) tabs[myTabId] = currentSelf;
  emitSnapshot(aggregateEntries(Object.values(tabs)));
}

function handleUnload(): void {
  stopPresence();
}

export function startPresence(initial: PresenceSelfPayload): void {
  currentSelf = {
    tabId: myTabId,
    username: initial.username,
    displayName: initial.displayName,
    userId: initial.userId,
    avatar: compactAvatar(initial.avatar),
    route: initial.route,
    activity: initial.activity,
    updatedAt: Date.now(),
  };

  if (started) {
    trackSelfOnline();
    return;
  }
  started = true;

  if (!unloadBound) {
    unloadBound = true;
    window.addEventListener('beforeunload', handleUnload);
  }

  emitSnapshot(aggregateEntries([currentSelf]));
  realtimeUnsubscribe = subscribeRealtimeTopic<PresenceSnapshot>('presence', 'presence', (snap) => {
    if (snap && typeof snap.totalOnline === 'number') emitSnapshot(snap);
  });
  trackSelfOnline();
  backendHeartbeatTimer = window.setInterval(trackSelfOnline, LOCAL_HEARTBEAT_MS);
  readBackendPresence();
  return;

  if (typeof BroadcastChannel !== 'undefined') {
    localBc = new BroadcastChannel('orz:online-presence');
    (localBc as BroadcastChannel).onmessage = () => {
      const tabs = readLocalTabs();
      if (!tabs[myTabId]) tabs[myTabId] = currentSelf;
      emitSnapshot(aggregateEntries(Object.values(tabs)));
    };
  }
  window.addEventListener('storage', handleStorageEvent);
  syncLocalTabs(true);
  heartbeatTimer = window.setInterval(() => syncLocalTabs(true), LOCAL_HEARTBEAT_MS);
}

export function updatePresence(patch: Partial<PresenceSelfPayload>): void {
  currentSelf = {
    ...currentSelf,
    ...patch,
    avatar:
      patch.avatar !== undefined ? compactAvatar(patch.avatar) : currentSelf.avatar,
    updatedAt: Date.now(),
  };
  if (started) trackSelfOnline();
}

export function stopPresence(): void {
  if (!started) return;
  started = false;
  if (unloadBound) {
    unloadBound = false;
    window.removeEventListener('beforeunload', handleUnload);
  }
  if (realtimeUnsubscribe) {
    realtimeUnsubscribe();
    realtimeUnsubscribe = null;
  }
  if (backendHeartbeatTimer !== null) {
    window.clearInterval(backendHeartbeatTimer);
    backendHeartbeatTimer = null;
  }
  void backendFetch('/api/presence/leave', { method: 'POST', body: JSON.stringify({ tabId: myTabId }) }).catch(() => undefined);
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  window.removeEventListener('storage', handleStorageEvent);
  if (localBc) {
    syncLocalTabs(false);
    localBc.close();
    localBc = null;
  } else {
    syncLocalTabs(false);
  }
}
