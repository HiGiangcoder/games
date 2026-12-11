import { supabase } from '@/lib/supabase';
import { resolveUserId } from '@/lib/auth';
import { createGameStorage } from '@/lib/storage';

/** Every chat message is removed 24 hours after it was sent. */
export const CHAT_TTL_MS = 24 * 60 * 60 * 1000;
export const CHAT_MAX_LENGTH = 1000;

export interface ChatPeer {
  username: string;
  userId?: string | null;
}

export interface ChatMessage {
  id: string;
  fromUserId: string | null;
  fromUsername: string;
  toUserId: string | null;
  toUsername: string;
  body: string;
  createdAt: string;
  expiresAt: string;
}

const chatStorage = createGameStorage('chat');
const LOCAL_MESSAGES_KEY = 'messages';
const READS_KEY = 'reads';

function uid(): string {
  return `msg_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

function isExpired(message: ChatMessage): boolean {
  return new Date(message.expiresAt).getTime() <= Date.now();
}

/** A peer is chattable when we have a real username (not the anonymous guest). */
export function isChattableName(username: string | null | undefined): username is string {
  const name = username?.trim();
  return Boolean(name && name.toLowerCase() !== 'unknown');
}

function isParticipant(message: ChatMessage, username: string): boolean {
  const me = username.toLowerCase();
  return (
    message.fromUsername.toLowerCase() === me || message.toUsername.toLowerCase() === me
  );
}

function readLocalRaw(): ChatMessage[] {
  const value = chatStorage.get<ChatMessage[]>(LOCAL_MESSAGES_KEY, []);
  return Array.isArray(value) ? value : [];
}

function writeLocal(messages: ChatMessage[]): void {
  chatStorage.set(LOCAL_MESSAGES_KEY, messages);
  window.dispatchEvent(new Event('orz:chat-changed'));
}

function pruneLocal(messages: ChatMessage[]): ChatMessage[] {
  const fresh = messages.filter((message) => !isExpired(message));
  if (fresh.length !== messages.length) chatStorage.set(LOCAL_MESSAGES_KEY, fresh);
  return fresh;
}

function mapMessage(row: Record<string, unknown>): ChatMessage {
  return {
    id: String(row.id),
    fromUserId: (row.sender_id as string | null) ?? null,
    fromUsername: String(row.sender_username ?? 'unknown'),
    toUserId: (row.recipient_id as string | null) ?? null,
    toUsername: String(row.recipient_username ?? 'unknown'),
    body: String(row.body ?? ''),
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
  };
}

/** Hard-delete expired rows this user is allowed to see (best-effort). */
function purgeExpiredOnline(): void {
  if (!supabase) return;
  void supabase
    .from('chat_messages')
    .delete()
    .lt('expires_at', new Date().toISOString())
    .then(
      () => undefined,
      () => undefined,
    );
}

/** Resolve a username to its Supabase user id (null when the player is a guest). */
export async function resolveChatPeer(peer: ChatPeer): Promise<ChatPeer | null> {
  const username = peer.username?.trim();
  if (!isChattableName(username)) return null;
  if (peer.userId) return { username, userId: peer.userId };
  if (!supabase) return { username, userId: null };
  const { data } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', username)
    .maybeSingle();
  return { username, userId: (data?.id as string | undefined) ?? null };
}

/**
 * Load the current user's recent messages. Online this is scoped by RLS to
 * participant rows; offline it reads the 24h local fallback store.
 */
export async function listMyMessages(
  meUsername: string,
  meUserId: string | null,
): Promise<ChatMessage[]> {
  if (!supabase) {
    return pruneLocal(readLocalRaw()).filter((message) => isParticipant(message, meUsername));
  }
  if (!meUserId) return [];
  purgeExpiredOnline();
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .or(`sender_id.eq.${meUserId},recipient_id.eq.${meUserId}`)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: true })
    .limit(500);
  if (error || !data) return [];
  return data.map((row) => mapMessage(row as Record<string, unknown>));
}

/** Send a message; returns the row to render, or a user-facing error. */
export async function sendChatMessage(
  peer: ChatPeer,
  body: string,
  meUsername: string,
  meUserId: string | null,
): Promise<{ message?: ChatMessage; error?: string }> {
  const text = body.trim();
  if (!text) return { error: 'Type a message first.' };
  if (text.length > CHAT_MAX_LENGTH) {
    return { error: `Messages are limited to ${CHAT_MAX_LENGTH} characters.` };
  }
  const username = peer.username?.trim();
  if (!isChattableName(username)) return { error: 'You cannot chat with this player.' };

  if (supabase) {
    if (!meUserId) return { error: 'Sign in to send chat messages.' };
    purgeExpiredOnline();
    const resolved = await resolveChatPeer({ username, userId: peer.userId });
    if (!resolved?.userId) {
      return { error: 'This player is not signed in yet, so online chat is unavailable.' };
    }
    const { data, error } = await supabase
      .from('chat_messages')
      .insert({
        sender_id: meUserId,
        sender_username: meUsername,
        recipient_id: resolved.userId,
        recipient_username: resolved.username,
        body: text,
      })
      .select()
      .single();
    if (error || !data) return { error: 'Could not send the message. Please try again.' };
    return { message: mapMessage(data as Record<string, unknown>) };
  }

  const createdAt = new Date();
  const message: ChatMessage = {
    id: uid(),
    fromUserId: null,
    fromUsername: meUsername,
    toUserId: null,
    toUsername: username,
    body: text,
    createdAt: createdAt.toISOString(),
    expiresAt: new Date(createdAt.getTime() + CHAT_TTL_MS).toISOString(),
  };
  writeLocal([...pruneLocal(readLocalRaw()), message]);
  return { message };
}

/**
 * Subscribe to incoming messages for the current user. Online uses Supabase
 * Realtime (RLS-scoped); offline listens to local-storage events.
 */
export function subscribeToChat(
  meUsername: string,
  onMessage: (message: ChatMessage) => void,
): () => void {
  let disposed = false;
  let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  const meLower = meUsername.toLowerCase();
  let known = new Set(pruneLocal(readLocalRaw()).map((message) => message.id));

  const handleLocal = () => {
    if (disposed) return;
    const all = pruneLocal(readLocalRaw());
    for (const message of all) {
      if (!known.has(message.id) && message.toUsername.toLowerCase() === meLower) {
        onMessage(message);
      }
    }
    known = new Set(all.map((message) => message.id));
  };

  if (supabase) {
    void resolveUserId().then((userId) => {
      if (disposed || !userId || !supabase) return;
      const handleInsert = (payload: { new: Record<string, unknown> }) => {
        if (disposed) return;
        const message = mapMessage(payload.new);
        if (!isExpired(message)) onMessage(message);
      };
      channel = supabase
        .channel(`chat:${userId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'chat_messages',
            filter: `recipient_id=eq.${userId}`,
          },
          handleInsert,
        )
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'chat_messages',
            filter: `sender_id=eq.${userId}`,
          },
          handleInsert,
        )
        .subscribe();
    });
  } else {
    window.addEventListener('orz:chat-changed', handleLocal);
    window.addEventListener('storage', handleLocal);
  }

  return () => {
    disposed = true;
    window.removeEventListener('orz:chat-changed', handleLocal);
    window.removeEventListener('storage', handleLocal);
    if (channel && supabase) void supabase.removeChannel(channel);
  };
}

/** Last-read timestamps per peer (lowercase username), persisted locally. */
export function getReadMap(): Record<string, string> {
  const value = chatStorage.get<Record<string, string>>(READS_KEY, {});
  return value && typeof value === 'object' ? value : {};
}

export function setReadMark(peerKey: string, at = new Date().toISOString()): void {
  const reads = getReadMap();
  reads[peerKey] = at;
  chatStorage.set(READS_KEY, reads);
}
