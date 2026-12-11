import { supabase } from '@/lib/supabase';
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
// Local fallback (used when Supabase is not configured, and for guest links)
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
// Supabase-backed implementation
// ---------------------------------------------------------------------------

async function sbCreateMatch(gameId: string, initialState: Record<string, unknown>): Promise<MatchRow> {
  if (!supabase) return localCreateMatch(gameId, initialState);
  const userId = await resolveUserId();
  const { data, error } = await supabase
    .from('matches')
    .insert({
      game_id: gameId,
      host_user_id: userId,
      host_username: getAuthUsername() ?? 'unknown',
      status: 'waiting',
      state: initialState,
    })
    .select()
    .single();
  if (error || !data) return localCreateMatch(gameId, initialState);
  return mapMatch(data);
}

async function sbGetMatch(matchId: string): Promise<MatchRow | null> {
  if (!supabase) return localGetMatch(matchId);
  const { data, error } = await supabase.from('matches').select('*').eq('id', matchId).single();
  if (error || !data) return localGetMatch(matchId);
  return mapMatch(data);
}

async function sbJoinMatch(matchId: string, guestUsername: string): Promise<MatchRow | null> {
  if (!supabase) return localJoinMatch(matchId, guestUsername);
  const userId = await resolveUserId();
  const { data, error } = await supabase
    .from('matches')
    .update({
      guest_user_id: userId,
      guest_username: guestUsername,
      status: 'playing',
      updated_at: new Date().toISOString(),
    })
    .eq('id', matchId)
    .select()
    .single();
  if (error || !data) return localJoinMatch(matchId, guestUsername);
  return mapMatch(data);
}

async function sbUpdateMatchState(
  matchId: string,
  patch: { state?: Record<string, unknown>; turnUserId?: string | null; status?: MatchStatus; winnerUserId?: string | null },
): Promise<MatchRow | null> {
  if (!supabase) {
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
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.state) update.state = patch.state;
  if (patch.turnUserId !== undefined) update.turn_user_id = patch.turnUserId;
  if (patch.status) update.status = patch.status;
  if (patch.winnerUserId !== undefined) update.winner_user_id = patch.winnerUserId;
  const { data, error } = await supabase
    .from('matches')
    .update(update)
    .eq('id', matchId)
    .select()
    .single();
  if (error || !data) return null;
  return mapMatch(data);
}

async function sbCreateInvite(input: CreateInviteInput): Promise<Invite> {
  if (!supabase || input.kind === 'link') return localCreateInvite(input);
  const fromId = await resolveUserId();
  let toUserId: string | null = null;
  if (input.toUsername) {
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .eq('username', input.toUsername.trim())
      .maybeSingle();
    toUserId = data?.id ?? null;
  }
  const { data, error } = await supabase
    .from('invites')
    .insert({
      game_id: input.gameId,
      from_user_id: fromId,
      from_username: getAuthUsername() ?? 'unknown',
      to_user_id: toUserId,
      to_username: input.toUsername ?? null,
      kind: input.kind,
      status: 'pending',
      match_id: input.matchId ?? null,
    })
    .select()
    .single();
  if (error || !data) return localCreateInvite(input);
  return mapInvite(data);
}

async function sbListInvitesFor(username: string | null, userId: string | null): Promise<Invite[]> {
  if (!supabase) return localListInvitesFor(username);
  let query = supabase.from('invites').select('*').order('created_at', { ascending: false }).limit(50);
  if (userId) query = query.or(`to_user_id.eq.${userId},from_user_id.eq.${userId}`);
  else if (username) query = query.eq('to_username', username);
  const { data, error } = await query;
  if (error || !data) return localListInvitesFor(username);
  return data.map(mapInvite);
}

async function sbUpdateInvite(id: string, patch: Partial<Invite>): Promise<Invite | null> {
  if (!supabase) {
    const updated = localUpdateInvite(id, patch);
    notifyLocalStorageChanged();
    return updated;
  }
  const update: Record<string, unknown> = {};
  if (patch.status) update.status = patch.status;
  if (patch.matchId !== undefined) update.match_id = patch.matchId;
  if (patch.readAt !== undefined) update.read_at = patch.readAt;
  const { data, error } = await supabase
    .from('invites')
    .update(update)
    .eq('id', id)
    .select()
    .single();
  if (error || !data) return localUpdateInvite(id, patch);
  return mapInvite(data);
}

function mapMatch(row: Record<string, unknown>): MatchRow {
  return {
    id: String(row.id),
    gameId: String(row.game_id),
    hostUserId: (row.host_user_id as string | null) ?? null,
    hostUsername: String(row.host_username ?? 'unknown'),
    guestUserId: (row.guest_user_id as string | null) ?? null,
    guestUsername: (row.guest_username as string | null) ?? null,
    status: row.status as MatchStatus,
    state: (row.state as Record<string, unknown>) ?? {},
    turnUserId: (row.turn_user_id as string | null) ?? null,
    winnerUserId: (row.winner_user_id as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapInvite(row: Record<string, unknown>): Invite {
  return {
    id: String(row.id),
    gameId: String(row.game_id),
    fromUserId: (row.from_user_id as string | null) ?? null,
    fromUsername: String(row.from_username ?? 'unknown'),
    toUserId: (row.to_user_id as string | null) ?? null,
    toUsername: (row.to_username as string | null) ?? null,
    kind: row.kind as InviteKind,
    status: row.status as InviteStatus,
    matchId: (row.match_id as string | null) ?? null,
    createdAt: String(row.created_at),
    readAt: (row.read_at as string | null) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const createMatch = sbCreateMatch;
export const getMatch = sbGetMatch;
export const joinMatch = sbJoinMatch;
export const updateMatchState = sbUpdateMatchState;
export const createInvite = sbCreateInvite;
export const listInvitesFor = sbListInvitesFor;
export const updateInvite = sbUpdateInvite;

/**
 * Subscribe to realtime changes for a match. Falls back to polling local
 * storage events when Supabase is unavailable.
 */
export function subscribeToMatch(
  matchId: string,
  onChange: (match: MatchRow) => void,
): () => void {
  let disposed = false;
  let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

  const handleLocal = () => {
    const match = localGetMatch(matchId);
    if (match && !disposed) onChange(match);
  };

  if (supabase) {
    channel = supabase
      .channel(`match:${matchId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'matches', filter: `id=eq.${matchId}` },
        (payload) => {
          if (!disposed) onChange(mapMatch(payload.new as Record<string, unknown>));
        },
      )
      .subscribe();
  }

  window.addEventListener('orz:multiplayer-changed', handleLocal);
  window.addEventListener('storage', handleLocal);

  return () => {
    disposed = true;
    window.removeEventListener('orz:multiplayer-changed', handleLocal);
    window.removeEventListener('storage', handleLocal);
    if (channel && supabase) void supabase.removeChannel(channel);
  };
}

/**
 * Subscribe to invite notifications for the current user. The callback fires
 * with the unread count and the latest invites. Uses Supabase Realtime when
 * available, plus local-storage events for the fallback path.
 */
export function subscribeToInvites(
  onChange: (invites: Invite[]) => void,
): () => void {
  let disposed = false;
  let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

  const refresh = () => {
    if (disposed) return;
    void (async () => {
      const username = getAuthUsername();
      const userId = await resolveUserId();
      const invites = await sbListInvitesFor(username, userId);
      if (!disposed) onChange(invites);
    })();
  };

  refresh();

  if (supabase) {
    channel = supabase
      .channel('invites:inbox')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'invites' },
        () => refresh(),
      )
      .subscribe();
  }

  const onStorage = () => refresh();
  window.addEventListener('orz:multiplayer-changed', onStorage);
  window.addEventListener('storage', onStorage);

  return () => {
    disposed = true;
    window.removeEventListener('orz:multiplayer-changed', onStorage);
    window.removeEventListener('storage', onStorage);
    if (channel && supabase) void supabase.removeChannel(channel);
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
