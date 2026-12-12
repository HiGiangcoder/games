import { backendFetch, subscribeRealtimeTopic } from '@/lib/backend';
import { getAuthUsername, getCurrentUserId, resolveUserId } from '@/lib/auth';
import { createGameStorage } from '@/lib/storage';

export interface FriendEntry {
  /** Friendship row id — also the id of a pending request. */
  id: string;
  userId: string;
  username: string;
  createdAt?: string;
}

export interface FriendBundle {
  friends: FriendEntry[];
  pendingIn: FriendEntry[];
  pendingOut: FriendEntry[];
}

/** Where a DM room (keyed by lowercase username) stands with the signed-in user. */
export type FriendStatus = 'none' | 'pending-out' | 'pending-in' | 'friends';

export const EMPTY_FRIENDS: FriendBundle = { friends: [], pendingIn: [], pendingOut: [] };

const storage = createGameStorage('friends');
const BUNDLE_KEY = 'bundle';
const CHANGED_EVENT = 'orz:friends-changed';

const lower = (value: string) => value.trim().toLowerCase();

function scopedBundleKey(): string {
  const user = lower(getAuthUsername() ?? '');
  return user ? `${BUNDLE_KEY}:${user}` : BUNDLE_KEY;
}

function readLocal(): FriendBundle {
  const raw = storage.get<Partial<FriendBundle> | null>(scopedBundleKey(), null);
  if (!raw || typeof raw !== 'object') return { ...EMPTY_FRIENDS };
  return {
    friends: Array.isArray(raw.friends) ? raw.friends : [],
    pendingIn: Array.isArray(raw.pendingIn) ? raw.pendingIn : [],
    pendingOut: Array.isArray(raw.pendingOut) ? raw.pendingOut : [],
  };
}

function writeLocal(bundle: FriendBundle): FriendBundle {
  storage.set(scopedBundleKey(), bundle);
  window.dispatchEvent(new Event(CHANGED_EVENT));
  return bundle;
}

function normalizeBundle(raw: Partial<FriendBundle> | null | undefined): FriendBundle {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_FRIENDS };
  return {
    friends: Array.isArray(raw.friends) ? raw.friends : [],
    pendingIn: Array.isArray(raw.pendingIn) ? raw.pendingIn : [],
    pendingOut: Array.isArray(raw.pendingOut) ? raw.pendingOut : [],
  };
}

/** True when the two of you have accepted each other. */
export function areFriends(bundle: FriendBundle, username: string): boolean {
  return friendStatusOf(bundle, username) === 'friends';
}

export function friendStatusOf(bundle: FriendBundle, username: string): FriendStatus {
  const key = lower(username);
  if (!key) return 'none';
  if (bundle.friends.some((entry) => lower(entry.username) === key)) return 'friends';
  if (bundle.pendingIn.some((entry) => lower(entry.username) === key)) return 'pending-in';
  if (bundle.pendingOut.some((entry) => lower(entry.username) === key)) return 'pending-out';
  return 'none';
}

export async function fetchFriends(): Promise<FriendBundle> {
  if (!getAuthUsername()) return { ...EMPTY_FRIENDS };
  try {
    const data = await backendFetch<Partial<FriendBundle>>('/api/friends');
    const normalized = normalizeBundle(data);
    storage.set(scopedBundleKey(), normalized);
    return normalized;
  } catch {
    // Offline / no session: keep whatever we mirrored locally.
    return readLocal();
  }
}

export async function requestFriend(username: string): Promise<FriendBundle> {
  const data = await backendFetch<Partial<FriendBundle>>('/api/friends/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });
  return writeLocal(normalizeBundle(data));
}

export async function respondFriend(requestId: string, accept: boolean): Promise<FriendBundle> {
  const data = await backendFetch<Partial<FriendBundle>>(
    `/api/friends/${encodeURIComponent(requestId)}/${accept ? 'accept' : 'reject'}`,
    { method: 'POST' },
  );
  return writeLocal(normalizeBundle(data));
}

export async function unfriend(username: string): Promise<FriendBundle> {
  const data = await backendFetch<Partial<FriendBundle>>(
    `/api/friends/${encodeURIComponent(lower(username))}`,
    { method: 'DELETE' },
  );
  return writeLocal(normalizeBundle(data));
}

/** Cancel an outgoing pending friend request (same DELETE endpoint, scoped to requester on server). */
export async function cancelFriendRequest(username: string): Promise<FriendBundle> {
  return unfriend(username);
}

/**
 * Live updates for the signed-in user's friend list. Falls back to local
 * `storage` events so the list still moves when the realtime stream is down.
 */
export function subscribeFriends(onChange: (bundle: FriendBundle) => void): () => void {
  let unsubscribeTopic: (() => void) | null = null;
  let disposed = false;

  const handleLocal = () => {
    if (!disposed) onChange(readLocal());
  };
  window.addEventListener(CHANGED_EVENT, handleLocal);
  window.addEventListener('storage', handleLocal);

  void (async () => {
    const userId = getCurrentUserId() ?? (await resolveUserId());
    if (disposed || !userId) return;
    unsubscribeTopic = subscribeRealtimeTopic<Partial<FriendBundle>>(
      `friends:${userId}`,
      'friends',
      (payload) => {
        if (!disposed) onChange(normalizeBundle(payload));
      },
    );
  })();

  return () => {
    disposed = true;
    unsubscribeTopic?.();
    window.removeEventListener(CHANGED_EVENT, handleLocal);
    window.removeEventListener('storage', handleLocal);
  };
}
