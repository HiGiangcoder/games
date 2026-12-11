import { backendFetch, subscribeRealtimeTopic } from '@/lib/backend';
import { getAuthUsername, resolveUserId } from '@/lib/auth';
import { createGameStorage } from '@/lib/storage';

export type InviteKind = 'username' | 'link';
export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';
export type MatchStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';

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
  match.guestUsername = guestUsername;
  match.status = 'playing';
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
      body: JSON.stringify({ gameId, state: initialState }),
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
  } catch {
    return localJoinMatch(matchId, guestUsername);
  }
}

async function backendUpdateMatchState(
  matchId: string,
  patch: { state?: Record<string, unknown>; turnUserId?: string | null; status?: MatchStatus; winnerUserId?: string | null },
): Promise<MatchRow | null> {
  try {
    const data = await backendFetch<{ match: MatchRow }>(`/api/matches/${encodeURIComponent(matchId)}/state`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return data.match;
  } catch {
    const matches = readLocalMatches();
    const match = matches.find((m) => m.id === matchId);
    if (!match) return null;
    if (patch.state) match.state = patch.state;
    if (patch.turnUserId !== undefined) match.turnUserId = patch.turnUserId;
    if (patch.status) match.status = patch.status;
    if (patch.winnerUserId !== undefined) match.winnerUserId = patch.winnerUserId;
    match.updatedAt = new Date().toISOString();
    writeLocalMatches(matches);
    notifyLocalStorageChanged();
    return match;
  }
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

  void (async () => {
    const username = getAuthUsername();
    const userId = await resolveUserId();
    const topics = Array.from(new Set([userId, username].filter(Boolean).map((v) => `invites:${v}`)));
    for (const topic of topics) {
      const unsub = subscribeRealtimeTopic<unknown>(topic, 'invites', () => refresh());
      void unsub;
    }
  })();

  const onStorage = () => refresh();
  window.addEventListener('orz:multiplayer-changed', onStorage);
  window.addEventListener('storage', onStorage);

  return () => {
    disposed = true;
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
