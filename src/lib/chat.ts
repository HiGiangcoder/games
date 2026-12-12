import { backendFetch, backendUrl, publishRealtime, subscribeRealtimeTopic } from '@/lib/backend';
import { findLocalProfile, listLocalProfiles, resolveUserId, getCurrentUserId } from '@/lib/auth';
import { parseStickerMessage } from '@/lib/chatExpressions';
import { createGameStorage } from '@/lib/storage';
import { createBroadcastTransport } from '@/lib/voice';

/**
 * Chat messages are retained long-term: there is no TTL and no automatic
 * time-based deletion. Deletion only happens through a lawful/user-approved
 * process (see server retention notes).
 */
export const CHAT_MAX_LENGTH = 1000;
/** Soft local-cache cap for the offline fallback store (not a retention rule). */
const LOCAL_MESSAGE_CACHE_LIMIT = 2000;

export interface ChatPeer {
  username: string;
  userId?: string | null;
  displayName?: string | null;
  avatar?: string | null;
}

export interface SavedChatPeer {
  key: string;
  username: string;
  userId: string | null;
  displayName: string | null;
  avatar?: string | null;
  addedAt: string;
}

export interface ChatMessage {
  id: string;
  fromUserId: string | null;
  fromUsername: string;
  toUserId: string | null;
  toUsername: string;
  body: string;
  createdAt: string;
}

export interface GroupMember {
  username: string;
  userId: string | null;
}

export interface ChatGroup {
  id: string;
  name: string;
  createdBy: string;
  members: GroupMember[];
  createdAt: string;
  updatedAt: string;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  fromUserId: string | null;
  fromUsername: string;
  body: string;
  createdAt: string;
}

export type GroupInboxEvent =
  | { type: 'group-sync'; group: ChatGroup }
  | { type: 'group-message'; group: ChatGroup; message: GroupMessage };

export const GROUP_KEY_PREFIX = 'group:';
export const GROUP_ENVELOPE_PREFIX = '[[ORZ_GRP]]';
export const GROUP_MSG_MAX_LENGTH = 700;
export const ATTACHMENT_ENVELOPE_PREFIX = '[[ORZ_ATT]]';
export const INVITE_ENVELOPE_PREFIX = '[[ORZ_INV]]';
export const CHAT_ATTACHMENT_MAX_BYTES = 100 * 1024 * 1024;

export interface ChatGameInvite {
  gameId: string;
  matchId: string;
  inviteId?: string;
  gameTitle?: string;
}

export function encodeGameInviteMessage(invite: ChatGameInvite): string {
  const payload: Record<string, string> = {
    g: invite.gameId.trim().slice(0, 64),
    m: invite.matchId.trim().slice(0, 80),
  };
  if (invite.inviteId) payload.i = invite.inviteId.trim().slice(0, 80);
  if (invite.gameTitle) payload.t = invite.gameTitle.trim().slice(0, 60);
  return `${INVITE_ENVELOPE_PREFIX}${JSON.stringify(payload)}`;
}

/**
 * Parse either a structured `[[ORZ_INV]]` envelope OR a pasted same-app `/play/<gameId>?match=...`
 * invite link so both direct invites and copied invite URLs render as click-to-play cards in chat.
 */
export function parseGameInviteMessage(body: string): ChatGameInvite | null {
  const trimmed = body.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith(INVITE_ENVELOPE_PREFIX)) {
    try {
      const data = JSON.parse(trimmed.slice(INVITE_ENVELOPE_PREFIX.length)) as Record<
        string,
        unknown
      >;
      const gameId = typeof data?.g === 'string' ? data.g.trim() : '';
      const matchId = typeof data?.m === 'string' ? data.m.trim() : '';
      if (!gameId || !matchId) return null;
      return {
        gameId,
        matchId,
        inviteId: typeof data.i === 'string' && data.i.trim() ? data.i.trim() : undefined,
        gameTitle: typeof data.t === 'string' && data.t.trim() ? data.t.trim() : undefined,
      };
    } catch {
      return null;
    }
  }

  // Also detect a pasted same-app invite URL like https://.../play/battleship?match=match_xxx&mode=online
  if (/^(https?:\/\/[^\s]+|\/play\/[^\s]+)$/i.test(trimmed)) {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
      const parsed = new URL(trimmed, origin);
      if (typeof window !== 'undefined' && parsed.origin !== window.location.origin) {
        return null;
      }
      const matchPath = parsed.pathname.match(/^\/play\/([a-z0-9-]+)\/?$/i);
      const matchId = parsed.searchParams.get('match')?.trim() || '';
      if (matchPath && matchId) {
        return { gameId: matchPath[1], matchId };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
}

export interface ParsedChatContent {
  text: string;
  attachment: ChatAttachment | null;
}

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export function isSafeInlineImageMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  const clean = mime.split(';')[0].trim().toLowerCase();
  return SAFE_INLINE_IMAGE_MIMES.has(clean === 'image/jpg' ? 'image/jpeg' : clean);
}

export function chatAttachmentUrl(id: string, download = false): string {
  const base = `/api/chat/attachments/${encodeURIComponent(id)}`;
  return backendUrl(download ? `${base}?download=1` : base);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function encodeAttachmentMessage(
  attachment: ChatAttachment,
  caption = '',
  maxLength = CHAT_MAX_LENGTH,
): string {
  const cleanCaption = caption.trim();
  const build = (nameLimit: number, captionLimit: number) => {
    const payload: Record<string, unknown> = {
      id: attachment.id,
      n: attachment.name.slice(0, nameLimit),
      m: attachment.mime.slice(0, 80),
      s: Math.max(0, Math.round(attachment.size)),
    };
    if (attachment.width && attachment.height) {
      payload.w = Math.round(attachment.width);
      payload.h = Math.round(attachment.height);
    }
    if (captionLimit > 0 && cleanCaption) {
      payload.c = cleanCaption.slice(0, captionLimit);
    }
    return `${ATTACHMENT_ENVELOPE_PREFIX}${JSON.stringify(payload)}`;
  };

  let encoded = build(120, cleanCaption.length);
  if (encoded.length <= maxLength) return encoded;

  // Trim caption first, then filename if needed, so the DB length check never rejects the message.
  const baseWithoutCaption = build(80, 0);
  const captionBudget = Math.max(0, maxLength - baseWithoutCaption.length - 12);
  encoded = build(80, captionBudget);
  if (encoded.length <= maxLength) return encoded;
  return build(48, 0);
}

export function parseChatContent(body: string): ParsedChatContent {
  if (!body.startsWith(ATTACHMENT_ENVELOPE_PREFIX)) {
    return { text: body, attachment: null };
  }
  try {
    const data = JSON.parse(body.slice(ATTACHMENT_ENVELOPE_PREFIX.length)) as Record<
      string,
      unknown
    >;
    if (!data || typeof data !== 'object') return { text: body, attachment: null };
    const id = typeof data.id === 'string' ? data.id.trim() : '';
    const name = typeof data.n === 'string' && data.n.trim() ? data.n.trim() : 'file';
    const mime =
      typeof data.m === 'string' && data.m.trim() ? data.m.trim() : 'application/octet-stream';
    const size = typeof data.s === 'number' && Number.isFinite(data.s) ? data.s : 0;
    if (!id) return { text: body, attachment: null };
    const width =
      typeof data.w === 'number' && Number.isFinite(data.w) && data.w > 0 ? data.w : undefined;
    const height =
      typeof data.h === 'number' && Number.isFinite(data.h) && data.h > 0 ? data.h : undefined;
    const text = typeof data.c === 'string' ? data.c : '';
    return {
      text,
      attachment: { id, name, mime, size, width, height },
    };
  } catch {
    return { text: body, attachment: null };
  }
}

export function formatChatPreview(body: string): string {
  const invite = parseGameInviteMessage(body);
  if (invite) {
    return `🎮 Invited to play ${invite.gameTitle ?? invite.gameId}`;
  }
  const sticker = parseStickerMessage(body);
  if (sticker) {
    return `${sticker.emoji} ${sticker.label}`;
  }
  const { text, attachment } = parseChatContent(body);
  const cleanText = text.replace(/\s+/g, ' ').trim();
  if (!attachment) return cleanText;
  if (isSafeInlineImageMime(attachment.mime)) {
    return cleanText ? `🖼️ ${cleanText}` : `🖼️ ${attachment.name}`;
  }
  return cleanText ? `📎 ${attachment.name} · ${cleanText}` : `📎 ${attachment.name}`;
}

async function readImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  if (!isSafeInlineImageMime(file.type)) return null;
  if (file.size > 30 * 1024 * 1024) return null;
  if (typeof window === 'undefined') return null;
  const objectUrl = URL.createObjectURL(file);
  try {
    const dims = await new Promise<{ width: number; height: number } | null>((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve(
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? { width: img.naturalWidth, height: img.naturalHeight }
            : null,
        );
      img.onerror = () => resolve(null);
      img.src = objectUrl;
    });
    return dims;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Upload an image or file attachment (up to 100 MB) in <= 768 KB binary chunks
 * (safe behind stock Nginx 1m limit).
 */
export async function uploadChatAttachment(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ attachment?: ChatAttachment; error?: string }> {
  if (!file || file.size <= 0) {
    return { error: 'Cannot send an empty file.' };
  }
  if (file.size > CHAT_ATTACHMENT_MAX_BYTES) {
    return {
      error: `File is too large (max ${formatFileSize(CHAT_ATTACHMENT_MAX_BYTES)}).`,
    };
  }

  let uploadId: string | null = null;
  try {
    onProgress?.(2);
    const dims = await readImageDimensions(file);
    const init = await backendFetch<{
      uploadId: string;
      chunkSize: number;
      maxBytes: number;
    }>('/api/chat/attachments/init', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name || 'file',
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        width: dims?.width,
        height: dims?.height,
      }),
    });

    uploadId = init.uploadId;
    const chunkSize = Math.max(64 * 1024, Math.min(768 * 1024, init.chunkSize || 512 * 1024));
    let offset = 0;
    while (offset < file.size) {
      const end = Math.min(file.size, offset + chunkSize);
      const slice = file.slice(offset, end);
      const buffer = await slice.arrayBuffer();
      await backendFetch(`/api/chat/attachments/${encodeURIComponent(uploadId)}/chunk`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buffer,
        timeoutMs: 45_000,
      });
      offset = end;
      const pct = Math.min(96, Math.max(5, Math.round((offset / file.size) * 95)));
      onProgress?.(pct);
    }

    const done = await backendFetch<{ attachment: ChatAttachment }>(
      `/api/chat/attachments/${encodeURIComponent(uploadId)}/complete`,
      { method: 'POST', timeoutMs: 60_000 },
    );
    uploadId = null;
    onProgress?.(100);
    return { attachment: done.attachment };
  } catch (err) {
    if (uploadId) {
      void backendFetch(`/api/chat/attachments/${encodeURIComponent(uploadId)}`, {
        method: 'DELETE',
      }).catch(() => undefined);
    }
    const message =
      err instanceof Error ? err.message : 'Could not upload file. Please try again.';
    return { error: message };
  }
}

export type ParsedGroupEnvelope =
  | { kind: 'sync'; group: ChatGroup }
  | { kind: 'message'; group: ChatGroup | null; message: GroupMessage };

export function groupKeyOf(groupId: string): string {
  return `${GROUP_KEY_PREFIX}${groupId}`;
}

export function isGroupKey(key: string): boolean {
  return key.startsWith(GROUP_KEY_PREFIX);
}

export function groupIdFromKey(key: string): string {
  return key.startsWith(GROUP_KEY_PREFIX) ? key.slice(GROUP_KEY_PREFIX.length) : key;
}

const chatStorage = createGameStorage('chat');
const LOCAL_MESSAGES_KEY = 'messages';
const LOCAL_GROUP_MESSAGES_KEY = 'group-messages';
const READS_KEY = 'reads';
const PEERS_PREFIX = 'peers:';
const HIDDEN_PREFIX = 'hidden:';
const GROUPS_PREFIX = 'groups:';
const FRIEND_GROUPS_PREFIX = 'friend-groups:';

function uid(): string {
  return `msg_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}


/** Normalize user input for a chat target (trims spaces and leading "@" symbols). */
export function normalizeChatUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').trim();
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

function readLocalMessages(): ChatMessage[] {
  return readLocalRaw();
}

/**
 * Keep the offline cache bounded without applying a retention/TTL rule.
 * Online history is authoritative; this only trims the browser-local mirror.
 */
function trimLocalCache(messages: ChatMessage[]): ChatMessage[] {
  if (messages.length <= LOCAL_MESSAGE_CACHE_LIMIT) return messages;
  const trimmed = messages.slice(messages.length - LOCAL_MESSAGE_CACHE_LIMIT);
  chatStorage.set(LOCAL_MESSAGES_KEY, trimmed);
  return trimmed;
}

/**
 * Strictly check whether a user with `rawUsername` exists (case-insensitively).
 * Online: queries the self-hosted backend profiles API. Offline: checks locally registered profiles.
 * Returns the canonical ChatPeer if found, or `null` if the user does NOT exist.
 */
export async function verifyExistingUser(rawUsername: string): Promise<ChatPeer | null> {
  const username = normalizeChatUsername(rawUsername);
  if (!isChattableName(username)) return null;

  if (!getCurrentUserId()) {
    const local = findLocalProfile(username);
    if (!local) return null;
    return {
      username: local.username,
      userId: `local:${local.username.toLowerCase()}`,
      displayName: local.displayName,
      avatar: local.avatar,
    };
  }

  try {
    const data = await backendFetch<{ user: { id: string; username: string; displayName?: string | null; avatar?: string | null; isDisabled?: boolean } | null }>(
      `/api/profiles/by-username/${encodeURIComponent(username)}`,
    );
    const user = data.user;
    if (!user || user.isDisabled === true) return null;
    return {
      username: user.username,
      userId: user.id,
      displayName: user.displayName ?? null,
      avatar: user.avatar ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Resolve a username (case-insensitively) to its profile id, canonical username,
 * display name and avatar. Returns `userId: null` if not found.
 */
export async function resolveChatPeer(peer: ChatPeer): Promise<ChatPeer | null> {
  const username = normalizeChatUsername(peer.username ?? '');
  if (!isChattableName(username)) return null;
  if (peer.userId && peer.avatar !== undefined) {
    return {
      username,
      userId: peer.userId,
      displayName: peer.displayName ?? null,
      avatar: peer.avatar ?? null,
    };
  }

  const verified = await verifyExistingUser(username);
  if (verified) return verified;

  return {
    username,
    userId: peer.userId ?? null,
    displayName: peer.displayName ?? null,
    avatar: peer.avatar ?? null,
  };
}

/**
 * Search existing registered users starting with or containing `rawQuery`.
 * Online queries the self-hosted backend profiles API; offline searches locally registered accounts.
 */
export async function searchChatPeers(
  rawQuery: string,
  excludeUsername?: string | null,
  limit = 5,
): Promise<ChatPeer[]> {
  const query = normalizeChatUsername(rawQuery);
  if (query.length < 1) return [];
  const excluded = excludeUsername?.trim().toLowerCase() ?? null;
  const qLower = query.toLowerCase();

  if (!getCurrentUserId()) {
    return listLocalProfiles()
      .filter((profile) => {
        const lower = profile.username.toLowerCase();
        if (!isChattableName(profile.username)) return false;
        if (excluded && lower === excluded) return false;
        return lower.includes(qLower);
      })
      .sort((a, b) => {
        const aStarts = a.username.toLowerCase().startsWith(qLower) ? 0 : 1;
        const bStarts = b.username.toLowerCase().startsWith(qLower) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return a.username.localeCompare(b.username);
      })
      .slice(0, limit)
      .map((profile) => ({
        username: profile.username,
        userId: `local:${profile.username.toLowerCase()}`,
        displayName: profile.displayName,
        avatar: profile.avatar,
      }));
  }

  try {
    const data = await backendFetch<{ users: Array<{ id: string; username: string; displayName?: string | null; avatar?: string | null; isDisabled?: boolean }> }>(
      `/api/profiles/search?q=${encodeURIComponent(query)}&exclude=${encodeURIComponent(excludeUsername ?? '')}&limit=${limit}`,
    );
    return (data.users ?? [])
      .filter((row) => row.isDisabled !== true && isChattableName(row.username))
      .map((row) => ({
        username: row.username,
        userId: row.id,
        displayName: row.displayName ?? null,
        avatar: row.avatar ?? null,
      }));
  } catch {
    return [];
  }

}

/**
 * Load the current user's retained messages. Online this is scoped by RLS to
 * participant rows with no time-based filtering; offline it reads the local
 * fallback store as-is.
 */
export async function listMyMessages(
  meUsername: string,
  meUserId: string | null,
): Promise<ChatMessage[]> {
  if (!meUserId) {
    return readLocalMessages().filter((message) => isParticipant(message, meUsername));
  }
  try {
    const data = await backendFetch<{ messages: ChatMessage[] }>(`/api/chat/messages?limit=500`);
    return data.messages ?? [];
  } catch {
    return readLocalMessages().filter((message) => isParticipant(message, meUsername));
  }
}

export function dmInboxTopic(userIdOrUsername: string): string {
  return `chat-dm:${userIdOrUsername.trim().toLowerCase()}`;
}

/**
 * Best-effort instant DM wake-up over Realtime Broadcast (send-only; does not open SSE).
 */
export function broadcastDirectMessage(message: ChatMessage): void {
  const recipientKey = message.toUserId ?? message.toUsername.trim().toLowerCase();
  if (!recipientKey) return;
  void publishRealtime(dmInboxTopic(recipientKey), 'dm', message);
}

/** Send a message; returns the row to render, or a user-facing error. */
export async function sendChatMessage(
  peer: ChatPeer,
  body: string,
  meUsername: string,
  meUserId: string | null,
): Promise<{ message?: ChatMessage; error?: string }> {
  void meUserId;
  const text = body.trim();
  if (!text) return { error: 'Type a message first.' };
  if (text.length > CHAT_MAX_LENGTH) {
    return { error: `Messages are limited to ${CHAT_MAX_LENGTH} characters.` };
  }
  const username = normalizeChatUsername(peer.username ?? '');
  if (!isChattableName(username)) return { error: 'You cannot chat with this player.' };

  try {
    const resolved = await resolveChatPeer({ username, userId: peer.userId });
    if (!resolved?.userId) {
      return { error: 'This player is not signed in yet, so online chat is unavailable.' };
    }
    const data = await backendFetch<{ message: ChatMessage }>('/api/chat/messages', {
      method: 'POST',
      body: JSON.stringify({ toUserId: resolved.userId, toUsername: resolved.username, body: text }),
    });
    return { message: data.message };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not send the message. Please try again.';
    return { error: message };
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
  };
  writeLocal(trimLocalCache([...readLocalMessages(), message]));
  return { message };
}

/**
 * Subscribe to incoming messages for the current user. Online uses the self-hosted backend
 * (participant-scoped); offline listens to local-storage events.
 */
export function subscribeToChat(
  meUsername: string,
  onMessage: (message: ChatMessage) => void,
): () => void {
  let disposed = false;
  let dmUnsubscribe: (() => void) | null = null;
  const meLower = meUsername.toLowerCase();
  let known = new Set(readLocalMessages().map((message) => message.id));

  const handleLocal = () => {
    if (disposed) return;
    const all = readLocalMessages();
    for (const message of all) {
      if (!known.has(message.id) && message.toUsername.toLowerCase() === meLower) {
        onMessage(message);
      }
    }
    known = new Set(all.map((message) => message.id));
  };

  void (async () => {
    const userId = getCurrentUserId() ?? (await resolveUserId());
    if (disposed || !userId) {
      if (!disposed) {
        window.addEventListener('orz:chat-changed', handleLocal);
        window.addEventListener('storage', handleLocal);
      }
      return;
    }
    dmUnsubscribe = subscribeRealtimeTopic<ChatMessage>(`dm:${userId}`, 'dm', (message) => {
      if (!disposed) onMessage(message);
    });
  })();

  return () => {
    disposed = true;
    dmUnsubscribe?.();
    window.removeEventListener('orz:chat-changed', handleLocal);
    window.removeEventListener('storage', handleLocal);
  };
}

export interface PersonalDataExport {
  exportedAt: string;
  username: string;
  userId: string | null;
  profile?: Record<string, unknown>;
  storageSecurity?: string;
  directMessages: ChatMessage[];
  groupMessages: GroupMessage[];
  attachments?: ChatAttachment[];
  dataRequests?: Record<string, unknown>[];
}

export type ReportReason =
  | 'prohibited_content'
  | 'harassment'
  | 'scam_spam'
  | 'impersonation'
  | 'other';

export const REPORT_REASON_OPTIONS: readonly { value: ReportReason; label: string }[] = [
  { value: 'prohibited_content', label: 'Prohibited content (VN Cybersecurity Law Art. 8)' },
  { value: 'harassment', label: 'Harassment / Hate / Abuse' },
  { value: 'scam_spam', label: 'Scam / Phishing / Spam' },
  { value: 'impersonation', label: 'Impersonation / Fake account' },
  { value: 'other', label: 'Other violation' },
];

/**
 * Submit a violation report for a chat message or user (VN Cybersecurity Law Art. 8 & Decree 147/2024).
 */
export async function reportChatContent(input: {
  messageId?: string;
  targetUsername?: string;
  reason: ReportReason;
  details?: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    await backendFetch('/api/chat/reports', {
      method: 'POST',
      body: JSON.stringify({
        messageId: input.messageId,
        targetUsername: input.targetUsername,
        reason: input.reason,
        details: input.details?.trim() || undefined,
      }),
    });
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Could not submit report. Please try again.',
    };
  }
}

/**
 * Export the signed-in user's own retained chat history, attachments metadata,
 * profile info, and data requests for the data-rights flow in Settings.
 */
export async function exportMyChatData(
  meUsername: string,
  meUserId: string | null,
): Promise<PersonalDataExport> {
  const localGroupMessages = readGroupMessages().filter(
    (message) => message.fromUsername.toLowerCase() === meUsername.trim().toLowerCase(),
  );

  if (meUserId && !meUserId.startsWith('local:')) {
    try {
      const serverExport = await backendFetch<PersonalDataExport>('/api/chat/export');
      return {
        ...serverExport,
        groupMessages:
          serverExport.groupMessages && serverExport.groupMessages.length > 0
            ? serverExport.groupMessages
            : localGroupMessages,
      };
    } catch {
      // Fall back to local cache if server export fails offline.
    }
  }

  const directMessages = await listMyMessages(meUsername, meUserId);
  return {
    exportedAt: new Date().toISOString(),
    username: meUsername,
    userId: meUserId,
    directMessages,
    groupMessages: localGroupMessages,
  };
}

/**
 * Best-effort audit write for data-rights and account events. The table is
 * append-only for authenticated writers and readable only by service_role
 * failures never block the user-facing flow.
 */
export async function recordAccessLogSafely(input: {
  userId: string | null;
  username: string | null;
  eventType: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await backendFetch('/api/access-logs', {
      method: 'POST',
      body: JSON.stringify({ eventType: input.eventType, metadata: input.metadata ?? {} }),
    });
  } catch {
    // Audit logging is best-effort from the browser client; the authoritative
    // infrastructure logs live with the hosting providers.
  }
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

/** Per-user list of started 1-1 chat peers (keeps newly opened chats visible before first message). */
function peersStorageKey(meUsername: string): string {
  return `${PEERS_PREFIX}${meUsername.trim().toLowerCase()}`;
}

export function getSavedPeers(meUsername: string): SavedChatPeer[] {
  const value = chatStorage.get<SavedChatPeer[]>(peersStorageKey(meUsername), []);
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is SavedChatPeer =>
      Boolean(item && typeof item.key === 'string' && typeof item.username === 'string'),
  );
}

export function saveChatPeer(meUsername: string, peer: ChatPeer): SavedChatPeer[] {
  const username = normalizeChatUsername(peer.username);
  if (!isChattableName(username)) return getSavedPeers(meUsername);
  const key = username.toLowerCase();
  if (key === meUsername.trim().toLowerCase()) return getSavedPeers(meUsername);

  const current = getSavedPeers(meUsername);
  const existing = current.find((item) => item.key === key);
  const updated: SavedChatPeer = {
    key,
    username,
    userId: peer.userId ?? existing?.userId ?? null,
    displayName: peer.displayName ?? existing?.displayName ?? null,
    avatar: peer.avatar !== undefined ? peer.avatar : (existing?.avatar ?? null),
    addedAt: existing?.addedAt ?? new Date().toISOString(),
  };

  const next = [updated, ...current.filter((item) => item.key !== key)].slice(0, 50);
  chatStorage.set(peersStorageKey(meUsername), next);
  return next;
}

export function removeSavedPeer(meUsername: string, peerKey: string): SavedChatPeer[] {
  const next = getSavedPeers(meUsername).filter((item) => item.key !== peerKey);
  chatStorage.set(peersStorageKey(meUsername), next);
  return next;
}

/** Per-user map of removed recent peers (peerKey -> ISO timestamp when removed). */
function hiddenStorageKey(meUsername: string): string {
  return `${HIDDEN_PREFIX}${meUsername.trim().toLowerCase()}`;
}

export function getHiddenPeers(meUsername: string): Record<string, string> {
  const value = chatStorage.get<Record<string, string>>(hiddenStorageKey(meUsername), {});
  return value && typeof value === 'object' ? value : {};
}

export function hideChatPeer(
  meUsername: string,
  peerKey: string,
  at = new Date().toISOString(),
): Record<string, string> {
  const next = { ...getHiddenPeers(meUsername), [peerKey]: at };
  chatStorage.set(hiddenStorageKey(meUsername), next);
  return next;
}

export function unhideChatPeer(meUsername: string, peerKey: string): Record<string, string> {
  const current = getHiddenPeers(meUsername);
  if (!(peerKey in current)) return current;
  const next = { ...current };
  delete next[peerKey];
  chatStorage.set(hiddenStorageKey(meUsername), next);
  return next;
}

// ---------------------------------------------------------------------------
// Group chat storage & realtime inbox delivery (retained messages)
// ---------------------------------------------------------------------------

function groupUid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

function groupsStorageKey(meUsername: string): string {
  return `${GROUPS_PREFIX}${meUsername.trim().toLowerCase()}`;
}

export function getSavedGroups(meUsername: string): ChatGroup[] {
  const raw = chatStorage.get<ChatGroup[]>(groupsStorageKey(meUsername), []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (g): g is ChatGroup =>
      Boolean(g && typeof g.id === 'string' && typeof g.name === 'string' && Array.isArray(g.members)),
  );
}

export function upsertSavedGroup(meUsername: string, group: ChatGroup): ChatGroup[] {
  const current = getSavedGroups(meUsername);
  const existing = current.find((g) => g.id === group.id);
  const mergedMembersMap = new Map<string, GroupMember>();
  for (const m of existing?.members ?? []) {
    mergedMembersMap.set(m.username.toLowerCase(), m);
  }
  for (const m of group.members) {
    const prev = mergedMembersMap.get(m.username.toLowerCase());
    mergedMembersMap.set(m.username.toLowerCase(), {
      username: m.username,
      userId: m.userId ?? prev?.userId ?? null,
    });
  }
  const merged: ChatGroup = {
    ...group,
    members: [...mergedMembersMap.values()],
    updatedAt:
      existing && existing.updatedAt > group.updatedAt ? existing.updatedAt : group.updatedAt,
  };
  const next = [merged, ...current.filter((g) => g.id !== group.id)].slice(0, 40);
  chatStorage.set(groupsStorageKey(meUsername), next);
  return next;
}

export function removeSavedGroup(meUsername: string, groupId: string): ChatGroup[] {
  const next = getSavedGroups(meUsername).filter((g) => g.id !== groupId);
  chatStorage.set(groupsStorageKey(meUsername), next);
  return next;
}

function friendGroupsStorageKey(meUsername: string): string {
  return `${FRIEND_GROUPS_PREFIX}${meUsername.trim().toLowerCase()}`;
}

/** Per-user list of group IDs added to the Friends tab (invited groups default to Recent until added). */
export function getFriendGroupIds(meUsername: string): string[] {
  const raw = chatStorage.get<string[]>(friendGroupsStorageKey(meUsername), []);
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))];
}

export function addFriendGroupId(meUsername: string, groupId: string): string[] {
  const current = getFriendGroupIds(meUsername);
  if (current.includes(groupId)) return current;
  const next = [groupId, ...current];
  chatStorage.set(friendGroupsStorageKey(meUsername), next);
  return next;
}

export function removeFriendGroupId(meUsername: string, groupId: string): string[] {
  const next = getFriendGroupIds(meUsername).filter((id) => id !== groupId);
  chatStorage.set(friendGroupsStorageKey(meUsername), next);
  return next;
}

export function readGroupMessages(allowedGroupIds?: Set<string>): GroupMessage[] {
  const raw = chatStorage.get<GroupMessage[]>(LOCAL_GROUP_MESSAGES_KEY, []);
  const arr = (Array.isArray(raw) ? raw : []).filter(
    (msg): msg is GroupMessage => Boolean(msg && typeof msg.id === 'string'),
  );
  if (!allowedGroupIds) return arr;
  return arr.filter((msg) => allowedGroupIds.has(msg.groupId));
}

export function saveGroupMessageLocal(message: GroupMessage): GroupMessage[] {
  const current = readGroupMessages();
  if (current.some((item) => item.id === message.id)) return current;
  const next = [...current, message].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  chatStorage.set(LOCAL_GROUP_MESSAGES_KEY, next);
  return next;
}

export function createChatGroupRecord(
  name: string,
  creator: GroupMember,
  members: GroupMember[],
): ChatGroup {
  const now = new Date().toISOString();
  const unique = new Map<string, GroupMember>();
  unique.set(creator.username.toLowerCase(), creator);
  for (const m of members) {
    const clean = normalizeChatUsername(m.username);
    if (!isChattableName(clean)) continue;
    const key = clean.toLowerCase();
    if (!unique.has(key)) unique.set(key, { username: clean, userId: m.userId ?? null });
  }
  return {
    id: groupUid('grp'),
    name: name.trim().slice(0, 32),
    createdBy: creator.username,
    members: [...unique.values()],
    createdAt: now,
    updatedAt: now,
  };
}

export function createGroupMessageRecord(
  groupId: string,
  body: string,
  fromUsername: string,
  fromUserId: string | null,
): GroupMessage {
  const createdAt = new Date();
  return {
    id: groupUid('gmsg'),
    groupId,
    fromUserId,
    fromUsername,
    body: body.trim(),
    createdAt: createdAt.toISOString(),
  };
}

/** Parse a `[[ORZ_GRP]]` control envelope stored in `chat_messages` (returns null for normal 1-1 DMs). */
export function parseGroupEnvelope(rawMessage: ChatMessage): ParsedGroupEnvelope | null {
  if (!rawMessage.body.startsWith(GROUP_ENVELOPE_PREFIX)) return null;
  try {
    const data = JSON.parse(rawMessage.body.slice(GROUP_ENVELOPE_PREFIX.length)) as Record<string, unknown>;
    if (!data || typeof data !== 'object') return null;

    if (data.t === 's') {
      const id = typeof data.id === 'string' ? data.id : '';
      const name = typeof data.n === 'string' ? data.n.trim() : '';
      const rawMembers = Array.isArray(data.m) ? data.m : [];
      if (!id || !name || rawMembers.length === 0) return null;
      const fromLower = rawMessage.fromUsername.toLowerCase();
      const toLower = rawMessage.toUsername.toLowerCase();
      const members: GroupMember[] = rawMembers
        .filter((u): u is string => typeof u === 'string' && isChattableName(u))
        .map((username) => {
          const clean = username.trim();
          const lower = clean.toLowerCase();
          return {
            username: clean,
            userId:
              lower === fromLower
                ? rawMessage.fromUserId
                : lower === toLower
                  ? rawMessage.toUserId
                  : null,
          };
        });
      if (members.length === 0) return null;
      const createdAt = typeof data.at === 'string' ? data.at : rawMessage.createdAt;
      const createdBy =
        typeof data.by === 'string' && data.by.trim() ? data.by.trim() : rawMessage.fromUsername;
      return {
        kind: 'sync',
        group: {
          id,
          name,
          createdBy,
          members,
          createdAt,
          updatedAt: rawMessage.createdAt,
        },
      };
    }

    if (data.t === 'm') {
      const gid = typeof data.gid === 'string' ? data.gid : '';
      const msgId = typeof data.id === 'string' ? data.id : rawMessage.id;
      const body = typeof data.b === 'string' ? data.b : '';
      if (!gid || !body) return null;

      let group: ChatGroup | null = null;
      if (typeof data.n === 'string' && data.n.trim() && Array.isArray(data.m)) {
        const fromLower = rawMessage.fromUsername.toLowerCase();
        const toLower = rawMessage.toUsername.toLowerCase();
        const members: GroupMember[] = data.m
          .filter((u): u is string => typeof u === 'string' && isChattableName(u))
          .map((username) => {
            const clean = username.trim();
            const lower = clean.toLowerCase();
            return {
              username: clean,
              userId:
                lower === fromLower
                  ? rawMessage.fromUserId
                  : lower === toLower
                    ? rawMessage.toUserId
                    : null,
            };
          });
        if (members.length > 0) {
          group = {
            id: gid,
            name: data.n.trim(),
            createdBy: rawMessage.fromUsername,
            members,
            createdAt: rawMessage.createdAt,
            updatedAt: rawMessage.createdAt,
          };
        }
      }

      return {
        kind: 'message',
        group,
        message: {
          id: msgId,
          groupId: gid,
          fromUserId: rawMessage.fromUserId,
          fromUsername: rawMessage.fromUsername,
          body,
          createdAt: rawMessage.createdAt,
        },
      };
    }
  } catch {
    return null;
  }
  return null;
}

function encodeGroupSyncEnvelope(group: ChatGroup): string {
  const full = `${GROUP_ENVELOPE_PREFIX}${JSON.stringify({
    t: 's' as const,
    id: group.id,
    n: group.name.slice(0, 32),
    by: group.createdBy,
    at: group.createdAt,
    m: group.members.map((m) => m.username),
  })}`;
  if (full.length <= CHAT_MAX_LENGTH) return full;

  // Fallback for very large groups: trim optional metadata so row always obeys DB length check.
  const members: string[] = [];
  for (const m of group.members) {
    const candidate = `${GROUP_ENVELOPE_PREFIX}${JSON.stringify({
      t: 's' as const,
      id: group.id,
      n: group.name.slice(0, 32),
      m: [...members, m.username],
    })}`;
    if (candidate.length > CHAT_MAX_LENGTH) break;
    members.push(m.username);
  }
  return `${GROUP_ENVELOPE_PREFIX}${JSON.stringify({
    t: 's' as const,
    id: group.id,
    n: group.name.slice(0, 32),
    m: members,
  })}`;
}

function encodeGroupMessageEnvelope(group: ChatGroup, message: GroupMessage): string {
  const full = `${GROUP_ENVELOPE_PREFIX}${JSON.stringify({
    t: 'm' as const,
    gid: group.id,
    n: group.name.slice(0, 32),
    m: group.members.map((m) => m.username),
    id: message.id,
    b: message.body,
  })}`;
  if (full.length <= CHAT_MAX_LENGTH) return full;

  return `${GROUP_ENVELOPE_PREFIX}${JSON.stringify({
    t: 'm' as const,
    gid: group.id,
    id: message.id,
    b: message.body.slice(0, GROUP_MSG_MAX_LENGTH),
  })}`;
}

/**
 * Persist and deliver a group sync (creation or member addition) to every other member
 * via BOTH `chat_messages` (retained + realtime postgres_changes, works even
 * when the added user logs in later!) AND live Broadcast fallback.
 */
export async function deliverGroupSync(
  group: ChatGroup,
  meUsername: string,
  meUserId: string | null,
): Promise<void> {
  const meLower = meUsername.trim().toLowerCase();
  const envelope = encodeGroupSyncEnvelope(group);
  const targets = group.members.filter((m) => m.username.trim().toLowerCase() !== meLower);

  await Promise.all(
    targets.map(async (member) => {
      await sendChatMessage(
        { username: member.username, userId: member.userId },
        envelope,
        meUsername,
        meUserId,
      ).catch(() => undefined);
    }),
  );

  // Also broadcast for immediate sub-100ms delivery in case realtime DB listener is warming up.
  broadcastToGroupMembers(group, { type: 'group-sync', group }, meUsername);
}

/**
 * Persist and deliver a group message to every other member via BOTH `chat_messages`
 * (retained + realtime) AND live Broadcast.
 */
export async function deliverGroupMessage(
  group: ChatGroup,
  message: GroupMessage,
  meUsername: string,
  meUserId: string | null,
): Promise<void> {
  const meLower = meUsername.trim().toLowerCase();
  const envelope = encodeGroupMessageEnvelope(group, message);
  const targets = group.members.filter((m) => m.username.trim().toLowerCase() !== meLower);

  await Promise.all(
    targets.map(async (member) => {
      await sendChatMessage(
        { username: member.username, userId: member.userId },
        envelope,
        meUsername,
        meUserId,
      ).catch(() => undefined);
    }),
  );

  broadcastToGroupMembers(group, { type: 'group-message', group, message }, meUsername);
}

function groupInboxTopic(username: string): string {
  return `group-inbox:${username.trim().toLowerCase()}`;
}

/** Subscribe to real-time group invitations, member updates, and group messages for `meUsername`. */
export function subscribeGroupInbox(
  meUsername: string,
  onEvent: (event: GroupInboxEvent) => void,
): () => void {
  const transport = createBroadcastTransport<GroupInboxEvent>(
    groupInboxTopic(meUsername),
    'group',
    onEvent,
  );
  return () => transport.close();
}

/** Deliver a group sync or group message event to every other member's live inbox channel (send-only). */
export function broadcastToGroupMembers(
  group: ChatGroup,
  event: GroupInboxEvent,
  excludeUsername?: string | null,
): void {
  const excluded = excludeUsername?.trim().toLowerCase() ?? null;
  for (const member of group.members) {
    const lower = member.username.trim().toLowerCase();
    if (!lower || lower === excluded) continue;
    void publishRealtime(groupInboxTopic(member.username), 'group', event);
  }
}
