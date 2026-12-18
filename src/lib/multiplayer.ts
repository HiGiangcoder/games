import { backendFetch, BackendRequestError, subscribeRealtimeTopic } from '@/lib/backend';
import { getAuthUsername, resolveUserId } from '@/lib/auth';
import { createGameStorage } from '@/lib/storage';

export type InviteKind = 'username' | 'link';
export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';
export type MatchStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';
export type MatchParticipantRole = 'host' | 'guest';

export interface Invite {
  id: string;
  gameId: string;
  fromUserId: string | null;
  fromUsername: string;
  toUserId: string | null;
  toUsername: string | null;
  kind: InviteKind;
  status: InviteStatus;
  matchId: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface MatchRow {
  id: string;
  gameId: string;
  hostUserId: string | null;
  hostUsername: string;
  guestUserId: string | null;
  guestUsername: string | null;
  status: MatchStatus;
  state: Record<string, unknown>;
  turnUserId: string | null;
  winnerUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInviteInput {
  gameId: string;
  kind: InviteKind;
  toUsername?: string;
  matchId?: string | null;
}

const localStorage = createGameStorage('multiplayer');

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

/** Build the public join link for a match / invite. */
export function buildInviteLink(gameId: string, matchId: string, origin = window.location.origin): string {
  return `${origin}/play/${gameId}?match=${encodeURIComponent(matchId)}&mode=online`;
}

/** Parse ?match= and ?mode=online from the current URL. */
export function parseMatchParams(search = window.location.search): { matchId: string | null; mode: string | null } {
  const params = new URLSearchParams(search);
  return { matchId: params.get('match'), mode: params.get('mode') };
}

// ---------------------------------------------------------------------------
// Local fallback (used when the backend is not configured, and for guest links)
// ---------------------------------------------------------------------------

function readLocalInvites(): Invite[] {
  return localStorage.get<Invite[]>('invites', []);
}

function writeLocalInvites(invites: Invite[]): void {
  localStorage.set('invites', invites);
}

function readLocalMatches(): MatchRow[] {
  return localStorage.get<MatchRow[]>('matches', []);
}

function writeLocalMatches(matches: MatchRow[]): void {
  localStorage.set('matches', matches);
}

function localCreateInvite(input: CreateInviteInput): Invite {
  const invite: Invite = {
    id: uid('inv'),
    gameId: input.gameId,
    fromUserId: null,
    fromUsername: getAuthUsername() ?? 'unknown',
    toUserId: null,
    toUsername: input.toUsername ?? null,
    kind: input.kind,
    status: 'pending',
    matchId: input.matchId ?? null,
    createdAt: new Date().toISOString(),
    readAt: null,
  };
  writeLocalInvites([invite, ...readLocalInvites()]);
  return invite;
}

function localCreateMatch(gameId: string, initialState: Record<string, unknown>): MatchRow {
  const match: MatchRow = {
    id: uid('match'),
    gameId,
    hostUserId: null,
    hostUsername: getAuthUsername() ?? 'unknown',
    guestUserId: null,
    guestUsername: null,
    status: 'waiting',
    state: initialState,
    turnUserId: null,
    winnerUserId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  writeLocalMatches([match, ...readLocalMatches()]);
  return match;
}

function localGetMatch(matchId: string): MatchRow | null {
  return readLocalMatches().find((m) => m.id === matchId) ?? null;
}

function localJoinMatch(matchId: string, guestUsername: string): MatchRow | null {
  const matches = readLocalMatches();
  const match = matches.find((m) => m.id === matchId);
  if (!match) return null;
  const callerLower = guestUsername.trim().toLowerCase();
  const hostLower = (match.hostUsername || '').trim().toLowerCase();
  const existingGuestLower = (match.guestUsername || '').trim().toLowerCase();

  // Never let host overwrite guest or overwrite an existing guest seat.
  if (callerLower && callerLower !== 'unknown' && callerLower === hostLower) {
    return match;
  }
  if (match.guestUsername) {
    if (callerLower && callerLower !== 'unknown' && callerLower === existingGuestLower) {
      return match;
    }
    return null;
  }
  match.guestUsername = guestUsername;
  if (match.status === 'waiting') match.status = 'playing';
  match.updatedAt = new Date().toISOString();
  writeLocalMatches(matches);
  return match;
}

function localListInvitesFor(username: string | null): Invite[] {
  return readLocalInvites().filter(
    (invite) => (username != null && invite.toUsername === username) || invite.kind === 'link',
  );
}

function localUpdateInvite(id: string, patch: Partial<Invite>): Invite | null {
  const invites = readLocalInvites();
  const invite = invites.find((i) => i.id === id);
  if (!invite) return null;
  Object.assign(invite, patch);
  writeLocalInvites(invites);
  return invite;
}

function notifyLocalStorageChanged(): void {
  window.dispatchEvent(new Event('orz:multiplayer-changed'));
}

// ---------------------------------------------------------------------------
// Self-hosted backend implementation (same-origin /api via nginx on the VPS)
// ---------------------------------------------------------------------------

async function backendCreateMatch(gameId: string, initialState: Record<string, unknown>): Promise<MatchRow> {
  try {
    const data = await backendFetch<{ match: MatchRow }>('/api/matches', {
      method: 'POST',
      body: JSON.stringify({
        gameId,
        hostUsername: getAuthUsername() ?? 'unknown',
        state: initialState,
      }),
    });
    return data.match;
  } catch {
    return localCreateMatch(gameId, initialState);
  }
}

async function backendGetMatch(matchId: string): Promise<MatchRow | null> {
  try {
    const data = await backendFetch<{ match: MatchRow }>(`/api/matches/${encodeURIComponent(matchId)}`);
    return data.match;
  } catch {
    return localGetMatch(matchId);
  }
}

async function backendJoinMatch(matchId: string, guestUsername: string): Promise<MatchRow | null> {
  try {
    const data = await backendFetch<{ match: MatchRow }>(`/api/matches/${encodeURIComponent(matchId)}/join`, {
      method: 'POST',
      body: JSON.stringify({ guestUsername }),
    });
    return data.match;
  } catch (err) {
    if (err instanceof BackendRequestError && (err.status === 404 || err.status === 409 || err.status === 403)) {
      return null;
    }
    return localJoinMatch(matchId, guestUsername);
  }
}

export interface MatchStateUpdatePatch {
  /** Full state replacement (legacy). Prefer atomic patch fields below to avoid GET+PATCH roundtrips. */
  state?: Record<string, unknown>;
  /** Atomic shallow merge into top-level `state` keys on the server (1 single PATCH, zero GET). */
  statePatch?: Record<string, unknown>;
  /** Atomic merge into `state.players[playerRole]` without clobbering the opponent's snapshot. */
  playerRole?: MatchParticipantRole;
  playerState?: unknown;
  /** Atomic merge into `state.lobby` (including nested `ready` / `setupLocked`). */
  lobbyPatch?: Record<string, unknown>;
  /** Atomic merge into `state.commits`. */
  commitsPatch?: Record<string, unknown>;
  turnUserId?: string | null;
  status?: MatchStatus;
  winnerUserId?: string | null;
}

function applyLocalMatchPatch(
  base: Record<string, unknown>,
  patch: MatchStateUpdatePatch,
): Record<string, unknown> {
  let merged: Record<string, unknown> = patch.state ? { ...patch.state } : { ...base };
  if (patch.statePatch) {
    merged = { ...merged, ...patch.statePatch };
  }
  if (patch.playerRole && patch.playerState !== undefined) {
    const prevPlayers =
      merged.players && typeof merged.players === 'object' && !Array.isArray(merged.players)
        ? (merged.players as Record<string, unknown>)
        : {};
    merged = {
      ...merged,
      players: { ...prevPlayers, [patch.playerRole]: patch.playerState },
    };
  }
  if (patch.lobbyPatch) {
    const prevLobby =
      merged.lobby && typeof merged.lobby === 'object' && !Array.isArray(merged.lobby)
        ? (merged.lobby as Record<string, unknown>)
        : {};
    const nextLobby: Record<string, unknown> = { ...prevLobby, ...patch.lobbyPatch };
    if (patch.lobbyPatch.ready && typeof patch.lobbyPatch.ready === 'object') {
      nextLobby.ready = {
        ...(prevLobby.ready && typeof prevLobby.ready === 'object' ? (prevLobby.ready as Record<string, unknown>) : {}),
        ...(patch.lobbyPatch.ready as Record<string, unknown>),
      };
    }
    if (patch.lobbyPatch.setupLocked && typeof patch.lobbyPatch.setupLocked === 'object') {
      nextLobby.setupLocked = {
        ...(prevLobby.setupLocked && typeof prevLobby.setupLocked === 'object'
          ? (prevLobby.setupLocked as Record<string, unknown>)
          : {}),
        ...(patch.lobbyPatch.setupLocked as Record<string, unknown>),
      };
    }
    merged = { ...merged, lobby: nextLobby };
  }
  if (patch.commitsPatch) {
    const prevCommits =
      merged.commits && typeof merged.commits === 'object' && !Array.isArray(merged.commits)
        ? (merged.commits as Record<string, unknown>)
        : {};
    merged = { ...merged, commits: { ...prevCommits, ...patch.commitsPatch } };
  }
  return merged;
}

async function backendUpdateMatchState(
  matchId: string,
  patch: MatchStateUpdatePatch,
): Promise<MatchRow | null> {
  try {
    const data = await backendFetch<{ match: MatchRow }>(`/api/matches/${encodeURIComponent(matchId)}/state`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return data.match;
  } catch (err) {
    if (err instanceof BackendRequestError && (err.status === 403 || err.status === 404)) {
      return null;
    }
    const matches = readLocalMatches();
    const match = matches.find((m) => m.id === matchId);
    if (!match) return null;
    match.state = applyLocalMatchPatch(match.state ?? {}, patch);
    if (patch.turnUserId !== undefined) match.turnUserId = patch.turnUserId;
    if (patch.status) match.status = patch.status;
    if (patch.winnerUserId !== undefined) match.winnerUserId = patch.winnerUserId;
    match.updatedAt = new Date().toISOString();
    writeLocalMatches(matches);
    notifyLocalStorageChanged();
    return match;
  }
}

const coalescedPatchInFlight = new Set<string>();
const coalescedPatchQueue = new Map<string, { matchId: string; patch: MatchStateUpdatePatch }>();

/**
 * Latest-only coalesced `PATCH /api/matches/:id/state` so periodic checkpoints NEVER stack
 * multiple concurrent HTTP requests or clog the browser's connection pool.
 */
export function coalescedUpdateMatchState(
  matchId: string,
  channelKey: string,
  patch: MatchStateUpdatePatch,
): void {
  const bucket = `${matchId}:${channelKey}`;
  coalescedPatchQueue.set(bucket, { matchId, patch });
  if (coalescedPatchInFlight.has(bucket)) return;

  const drain = () => {
    const item = coalescedPatchQueue.get(bucket);
    if (!item) return;
    coalescedPatchQueue.delete(bucket);
    coalescedPatchInFlight.add(bucket);
    void backendUpdateMatchState(item.matchId, item.patch).finally(() => {
      coalescedPatchInFlight.delete(bucket);
      if (coalescedPatchQueue.has(bucket)) drain();
    });
  };
  drain();
}

async function backendCreateInvite(input: CreateInviteInput): Promise<Invite> {
  if (input.kind === 'link') return localCreateInvite(input);
  try {
    const data = await backendFetch<{ invite: Invite }>('/api/invites', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data.invite;
  } catch {
    return localCreateInvite(input);
  }
}

async function backendListInvitesFor(username: string | null, userId: string | null): Promise<Invite[]> {
  try {
    const query = username ? `?username=${encodeURIComponent(username)}` : '';
    const data = await backendFetch<{ invites: Invite[] }>(`/api/invites${query}`);
    void userId;
    return data.invites ?? [];
  } catch {
    return localListInvitesFor(username);
  }
}

async function backendUpdateInvite(id: string, patch: Partial<Invite>): Promise<Invite | null> {
  try {
    const data = await backendFetch<{ invite: Invite }>(`/api/invites/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return data.invite;
  } catch {
    const updated = localUpdateInvite(id, patch);
    notifyLocalStorageChanged();
    return updated;
  }
}



// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const createMatch = backendCreateMatch;
export const getMatch = backendGetMatch;
export const joinMatch = backendJoinMatch;
export const updateMatchState = backendUpdateMatchState;
export const createInvite = backendCreateInvite;
export const listInvitesFor = backendListInvitesFor;
export const updateInvite = backendUpdateInvite;

/**
 * Resolve the caller's authoritative role in a match.
 * Always keeps host as 'host' and existing guest as 'guest' across repeated link opens,
 * never demoting host to guest after a guest has joined.
 */
export function resolveMatchRole(
  match: MatchRow,
  myUserId: string | null,
  myUsername: string | null,
): MatchParticipantRole | 'full' | null {
  const meLower = myUsername ? myUsername.trim().toLowerCase() : '';
  const hostLower = (match.hostUsername || '').trim().toLowerCase();
  const guestLower = (match.guestUsername || '').trim().toLowerCase();

  if (myUserId && match.hostUserId && myUserId === match.hostUserId) return 'host';
  if (myUserId && match.guestUserId && myUserId === match.guestUserId) return 'guest';

  if (meLower && meLower !== 'unknown') {
    if (hostLower && meLower === hostLower) return 'host';
    if (guestLower && meLower === guestLower) return 'guest';
  }

  if (!match.guestUsername) return null;
  return 'full';
}

/**
 * Safely enter or rejoin a match from an invite link or chat card.
 * - Host (A) clicking again ALWAYS rejoins as 'host' with original state untouched.
 * - Guest (B) clicking again ALWAYS rejoins as 'guest' with original state untouched.
 * - First non-host visitor claims the open 'guest' seat.
 * - Unrelated 3rd users cannot hijack A or B's seat.
 */
export async function enterMatchAsParticipant(
  matchId: string,
  fallbackName?: string,
): Promise<{ match?: MatchRow; role?: MatchParticipantRole; error?: string }> {
  const myId = await resolveUserId();
  const myName = getAuthUsername() ?? fallbackName ?? 'unknown';
  const existing = await getMatch(matchId);
  if (!existing) {
    return {
      error: 'This match link is invalid or expired. Create a new invite from the 1v1 panel.',
    };
  }

  const resolved = resolveMatchRole(existing, myId, myName);
  if (resolved === 'host') {
    return { match: existing, role: 'host' };
  }
  if (resolved === 'guest') {
    return { match: existing, role: 'guest' };
  }
  if (resolved === 'full') {
    return { error: 'This match already has two players. Create a new invite to start a new game.' };
  }

  const joined = await joinMatch(matchId, myName);
  if (!joined) {
    return { error: 'This match is already full or expired. Create a new invite to play.' };
  }

  const afterRole = resolveMatchRole(joined, myId, myName);
  if (afterRole === 'host') return { match: joined, role: 'host' };
  if (afterRole === 'guest') return { match: joined, role: 'guest' };
  if (!myId && myName === 'unknown' && joined.guestUsername === 'unknown') {
    return { match: joined, role: 'guest' };
  }
  return { error: 'This match already has two players. Create a new invite to start a new game.' };
}

/**
 * Subscribe to realtime changes for a match. Falls back to polling local
 * storage events when the backend is unavailable.
 */
export function subscribeToMatch(
  matchId: string,
  onChange: (match: MatchRow) => void,
): () => void {
  let disposed = false;
  const handleLocal = () => {
    const match = localGetMatch(matchId);
    if (match && !disposed) onChange(match);
  };
  const unsubscribe = subscribeRealtimeTopic<MatchRow>(`match:${matchId}`, 'match', (match) => {
    if (!disposed) onChange(match);
  });
  window.addEventListener('orz:multiplayer-changed', handleLocal);
  window.addEventListener('storage', handleLocal);
  return () => {
    disposed = true;
    unsubscribe();
    window.removeEventListener('orz:multiplayer-changed', handleLocal);
    window.removeEventListener('storage', handleLocal);
  };
}

/**
 * Subscribe to invite notifications for the current user. The callback fires
 * with the unread count and the latest invites. Uses the self-hosted backend when
 * available, plus local-storage events for the fallback path.
 */
export function subscribeToInvites(
  onChange: (invites: Invite[]) => void,
): () => void {
  let disposed = false;

  const refresh = () => {
    if (disposed) return;
    void (async () => {
      const username = getAuthUsername();
      const userId = await resolveUserId();
      const invites = await backendListInvitesFor(username, userId);
      if (!disposed) onChange(invites);
    })();
  };

  refresh();

  const unsubs: Array<() => void> = [];

  void (async () => {
    const username = getAuthUsername();
    const userId = await resolveUserId();
    if (disposed) return;
    const topics = Array.from(new Set([userId, username].filter(Boolean).map((v) => `invites:${v}`)));
    for (const topic of topics) {
      unsubs.push(subscribeRealtimeTopic<unknown>(topic, 'invites', () => refresh()));
    }
  })();

  const onStorage = () => refresh();
  window.addEventListener('orz:multiplayer-changed', onStorage);
  window.addEventListener('storage', onStorage);

  return () => {
    disposed = true;
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    window.removeEventListener('orz:multiplayer-changed', onStorage);
    window.removeEventListener('storage', onStorage);
  };
}

export function countUnread(invites: Invite[], username: string | null): number {
  return invites.filter(
    (invite) =>
      invite.status === 'pending' &&
      !invite.readAt &&
      (invite.toUsername === username || invite.kind === 'link'),
  ).length;
}
