import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { createReadStream, mkdirSync } from 'node:fs';
import { appendFile, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  openDatabase,
  publicUser,
  mapChatMessage,
  mapChatAttachment,
  mapContentReport,
  mapDataRequest,
  mapMatch,
  mapInvite,
  normalizeTimestamp,
  nowIso,
  uid,
  safeJson,
  ENCRYPTED_BODY_PLACEHOLDER,
  messageAad,
  attachmentAad,
  reportAad,
  extractAttachmentId,
} from './db.mjs';
import {
  encryptMessageText,
  encryptReportSnapshot,
  encryptAttachmentFile,
  verifyEncryptedAttachmentFile,
  streamDecryptedAttachmentFile,
  getCryptoStatus,
} from './crypto.mjs';
import {
  normalizeUsername,
  validateUsername,
  validatePassword,
  registerUser,
  loginUser,
  createSession,
  destroySession,
  revokeOtherSessions,
  revokeAllUserSessions,
  pruneExpiredSessions,
  sessionCookie,
  clearCookie,
  getSessionToken,
  getSessionUser,
  findUserById,
  findUserByUsername,
  verifyPassword,
  hashPassword,
  httpError,
} from './auth.mjs';
import { RealtimeHub } from './realtime.mjs';
import { catchValue, UPGRADE_PRICES, BAIT_PACKS, CREATURE_PRICES } from './fishingData.mjs';

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_PATH = process.env.DATABASE_PATH || '/data/orz-games.sqlite';
const UPLOADS_DIR =
  process.env.UPLOADS_DIR ||
  (DATABASE_PATH === ':memory:' ? '/tmp/orz-games-uploads' : join(dirname(DATABASE_PATH), 'uploads'));
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024; // 100 MB per attachment
const UPLOAD_CHUNK_BYTES = 768 * 1024; // 768 KB chunks stay safely under stock Nginx 1m limit
const MAX_UPLOAD_CHUNK_BYTES = 900 * 1024;
const PENDING_UPLOAD_TTL_MS = 20 * 60 * 1000;
const ATTACHMENT_ID_RE = /^att_[a-z0-9]{6,40}$/i;
const SAFE_ROOM_ID_RE = /^[a-z0-9_-]{3,80}$/i;
const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const ALLOWED_REPORT_REASONS = new Set([
  'prohibited_content',
  'harassment',
  'scam_spam',
  'impersonation',
  'other',
]);
const RATE_LIMIT_AUTH_IP_MAX = Number(process.env.RATE_LIMIT_AUTH_IP_MAX || 40);
const RATE_LIMIT_AUTH_FAIL_MAX = Number(process.env.RATE_LIMIT_AUTH_FAIL_MAX || 10);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), payment=(), usb=()',
};

mkdirSync(UPLOADS_DIR, { recursive: true });

const db = openDatabase(DATABASE_PATH);
const hub = new RealtimeHub();
const presenceByTab = new Map();
const pendingUploads = new Map();
const rateLimitBuckets = new Map();

function getClientIp(req) {
  const cfIp = req?.headers?.['cf-connecting-ip'];
  const realIp = req?.headers?.['x-real-ip'];
  const forwarded = req?.headers?.['x-forwarded-for'];
  const raw =
    (typeof cfIp === 'string' && cfIp.trim()) ||
    (typeof realIp === 'string' && realIp.trim()) ||
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req?.socket?.remoteAddress ||
    '';
  const cleaned = String(raw).replace(/^::ffff:/, '').trim().slice(0, 64);
  return cleaned || null;
}

/**
 * In-memory sliding-window rate limiter.
 * Returns { allowed, retryAfterSeconds, count }.
 */
function consumeRateLimit(key, maxRequests, windowMs, { peekOnly = false } = {}) {
  const now = Date.now();
  const cutoff = now - windowMs;
  let timestamps = rateLimitBuckets.get(key);
  if (!timestamps) {
    timestamps = [];
    rateLimitBuckets.set(key, timestamps);
  }
  while (timestamps.length > 0 && timestamps[0] <= cutoff) {
    timestamps.shift();
  }
  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, retryAfterSeconds, count: timestamps.length };
  }
  if (!peekOnly) {
    timestamps.push(now);
  }
  return { allowed: true, retryAfterSeconds: 0, count: timestamps.length };
}

function clearRateLimit(key) {
  rateLimitBuckets.delete(key);
}

function cleanupRateLimits() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [key, timestamps] of rateLimitBuckets.entries()) {
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
    if (timestamps.length === 0) rateLimitBuckets.delete(key);
  }
}

function enforceRateLimit(key, maxRequests, windowMs, message) {
  const check = consumeRateLimit(key, maxRequests, windowMs);
  if (!check.allowed) {
    throw httpError(
      429,
      message || `Too many requests. Please try again in ${check.retryAfterSeconds}s.`,
      { retryAfter: check.retryAfterSeconds },
    );
  }
}

function sendJson(res, status, body, extraHeaders = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(text);
}

function sendError(res, error) {
  const status = Number(error?.status || 500);
  const message = status >= 500 ? 'Internal server error.' : String(error?.message || 'Request failed.');
  if (status >= 500) console.error(error);
  const extraHeaders =
    status === 429 && Number.isFinite(Number(error?.retryAfter))
      ? { 'Retry-After': String(Math.max(1, Math.round(Number(error.retryAfter)))) }
      : {};
  sendJson(res, status, { error: message }, extraHeaders);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw httpError(413, 'Request body is too large.');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw httpError(400, 'Request body must be valid JSON.');
  }
}

async function readBinary(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw httpError(413, 'Upload chunk is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sanitizeAttachmentFilename(raw) {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t\0]/g, ' ')
    .replace(/[\\/:"*?<>|]/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'file';
}

function normalizeMimeType(raw) {
  const base = String(raw || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  if (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(base) && base.length <= 100) return base;
  return 'application/octet-stream';
}

function asciiFallbackFilename(name) {
  const ascii = String(name || 'file')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_')
    .trim();
  return ascii || 'file';
}

function sanitizeAvatarValue(raw) {
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw httpError(400, 'Invalid avatar value.');
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 260_000) throw httpError(413, 'Avatar image is too large.');
  if (trimmed.startsWith('preset:')) {
    if (!/^preset:[a-z0-9_-]{1,32}$/i.test(trimmed)) throw httpError(400, 'Invalid avatar preset.');
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  throw httpError(400, 'Avatar must be a preset or a PNG/JPEG/WebP/GIF image.');
}

function cleanupPendingUploads() {
  const cutoff = Date.now() - PENDING_UPLOAD_TTL_MS;
  for (const [id, entry] of pendingUploads.entries()) {
    if (entry.updatedAt < cutoff) {
      pendingUploads.delete(id);
      void unlink(entry.partPath).catch(() => undefined);
    }
  }
}

function requireUser(req) {
  const user = getSessionUser(db, req);
  if (!user) throw httpError(401, 'Sign in required.');
  if (user.is_disabled === 1 || user.is_disabled === true) {
    throw httpError(403, 'This account has been disabled by an administrator.');
  }
  return user;
}

function optionalUser(req) {
  try {
    const user = getSessionUser(db, req);
    if (user && (user.is_disabled === 1 || user.is_disabled === true)) return null;
    return user ?? null;
  } catch {
    return null;
  }
}

function requireAdmin(req) {
  const user = requireUser(req);
  if (user.role !== 'admin') throw httpError(403, 'Admin access required.');
  return user;
}

function logAccess({ user, usernameOverride, eventType, metadata = {}, req }) {
  try {
    db.prepare(
      `INSERT INTO access_logs (id, user_id, username, event_type, ip_address, user_agent, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      uid('log'),
      user?.id ?? null,
      user?.username ?? usernameOverride ?? null,
      String(eventType || 'unknown').slice(0, 80),
      getClientIp(req),
      typeof req?.headers?.['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 300)
        : null,
      JSON.stringify(metadata),
    );
  } catch {
    // Audit logging must never break the user-facing request.
  }
}

function profileRowToClient(row) {
  return publicUser(row);
}

function findProfileByUsername(username) {
  return findUserByUsername(db, username);
}

// ── Fishing islands (host-run worlds, in-memory) ─────────────────────────────
// The "common island" is always open; private islands exist while their host's
// tab publishes heartbeats. If the host's tab goes away, every member is
// dropped (see islandTicker below) — and the host leaving explicitly closes it.
const COMMON_ISLAND_ID = 'orzy';
const ISLAND_MAX = 16;
const ISLAND_MEMBER_TTL_MS = 22_000;
const islands = new Map(); // islandId -> Map<userId, {username, role, seenAt}>
/** fishId claim map for contested catches: `${islandId}:${fishId}` -> {owner, at} */
const activeFights = new Map();
const FIGHT_CLAIM_TTL_MS = 30_000;

function ensureIsland(islandId) {
  let m = islands.get(islandId);
  if (!m) {
    m = new Map();
    islands.set(islandId, m);
  }
  return m;
}

function pruneIsland(islandId, now = Date.now()) {
  const m = islands.get(islandId);
  if (!m) return;
  for (const [uid, entry] of [...m.entries()]) {
    if (now - entry.seenAt > ISLAND_MEMBER_TTL_MS) m.delete(uid);
  }
}

function touchIslandMember(islandId, userId, username, role) {
  const m = ensureIsland(islandId);
  if (m.size >= ISLAND_MAX && !m.has(userId)) {
    throw httpError(409, 'This island is full (16 players). Try the common island.');
  }
  pruneIsland(islandId);
  m.set(userId, { username, role: role === 'host' ? 'host' : 'guest', seenAt: Date.now() });
}

/** Returns true when a tab still declares itself host for this island. */
function islandHostPresent(islandId, exceptUserId = null) {
  const m = islands.get(islandId);
  if (!m) return false;
  pruneIsland(islandId);
  for (const [uid, entry] of m.entries()) {
    if (uid === exceptUserId) continue;
    if (entry.role === 'host') return true;
  }
  return false;
}

/** Removes a member; returns true if that member was the host. */
function removeIslandMember(islandId, userId) {
  const m = islands.get(islandId);
  if (!m) return false;
  const entry = m.get(userId);
  if (!entry) return false;
  m.delete(userId);
  return entry.role === 'host';
}

function listIslands() {
  const out = [];
  for (const [islandId, m] of islands.entries()) {
    pruneIsland(islandId);
    if (islandId === COMMON_ISLAND_ID || m.size > 0) {
      out.push({ id: islandId, count: m.size, capacity: ISLAND_MAX });
    }
  }
  return out;
}

function closeIsland(islandId, reason) {
  const m = islands.get(islandId);
  if (!m || m.size === 0) return;
  const members = [...m.values()].map((e) => e.username);
  m.clear();
  hub.publish(`island:${islandId}`, 'island-closed', { islandId, reason, members });
}


function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function publishPresence() {
  const payload = presenceSnapshot();
  hub.publish('presence', 'presence', payload);
}

function cleanupPresence() {
  const cutoff = Date.now() - 20_000;
  for (const [tabId, entry] of presenceByTab.entries()) {
    if (entry.updatedAt < cutoff) presenceByTab.delete(tabId);
  }
}

function presenceSnapshot() {
  cleanupPresence();
  const byUsername = new Map();
  const guestTabs = new Set();
  for (const entry of presenceByTab.values()) {
    if (entry.username) {
      const key = entry.username.toLowerCase();
      const prev = byUsername.get(key);
      if (!prev || entry.updatedAt >= prev.updatedAt) byUsername.set(key, entry);
    } else {
      guestTabs.add(entry.tabId);
    }
  }
  const onlineUsers = [...byUsername.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    totalOnline: Math.max(1, onlineUsers.length + guestTabs.size),
    onlineUsers,
  };
}

/**
 * Topic-level access control for Server-Sent Events (SSE).
 * Default-deny allowlist so private DMs, group inboxes, invites, and voice channels
 * cannot be subscribed to by unauthenticated clients or unrelated users.
 */
function canSubscribeTopic(topic, user) {
  if (typeof topic !== 'string' || topic.length === 0 || topic.length > 200) return false;

  if (topic === 'presence') return true;

  if (topic.startsWith('match:') || topic.startsWith('match-p2p:') || topic.startsWith('match-live:')) {
    const matchId = topic.slice(topic.indexOf(':') + 1);
    return SAFE_ROOM_ID_RE.test(matchId);
  }

  if (topic.startsWith('echo-coop:') || topic.startsWith('echo-duel:')) {
    const roomId = topic.slice(topic.indexOf(':') + 1);
    return SAFE_ROOM_ID_RE.test(roomId);
  }

  // Fishing islands are public worlds for signed-in players (guests use the
  // local realtime fallback in the client).
  if (topic.startsWith('island:') || topic.startsWith('voice-island:')) {
    const roomId = topic.slice(topic.indexOf(':') + 1);
    return SAFE_ROOM_ID_RE.test(roomId);
  }

  // All remaining topics require an active signed-in session.
  if (!user) return false;
  const myId = String(user.id || '');
  const myUserLower = normalizeUsername(user.username || '');

  if (topic.startsWith('dm:')) {
    return topic.slice('dm:'.length) === myId;
  }

  if (topic.startsWith('chat-dm:')) {
    const target = topic.slice('chat-dm:'.length).toLowerCase();
    return target === myId.toLowerCase() || target === myUserLower;
  }

  if (topic.startsWith('group-inbox:')) {
    const target = normalizeUsername(topic.slice('group-inbox:'.length));
    return target === myUserLower;
  }

  if (topic.startsWith('invites:')) {
    const target = topic.slice('invites:'.length);
    return target === myId || normalizeUsername(target) === myUserLower;
  }

  if (topic.startsWith('friends:')) {
    const target = topic.slice('friends:'.length);
    return target === myId || normalizeUsername(target) === myUserLower;
  }

  if (topic.startsWith('voice-ring:')) {
    const target = normalizeUsername(topic.slice('voice-ring:'.length));
    return target === myUserLower;
  }

  if (topic.startsWith('voice-dm:')) {
    const rest = topic.slice('voice-dm:'.length);
    const parts = rest.split(':');
    if (parts.length !== 2) return false;
    return normalizeUsername(parts[0]) === myUserLower || normalizeUsername(parts[1]) === myUserLower;
  }

  if (topic.startsWith('voice-group:')) {
    const groupId = topic.slice('voice-group:'.length);
    return SAFE_ROOM_ID_RE.test(groupId);
  }

  return false;
}

/**
 * Topic-level access control for client-originated `/realtime/publish` relays.
 * Server-authoritative topics (`presence`, `match:*`, `dm:*`, `invites:*`) cannot be spoofed.
 */
function canPublishTopic(topic, user) {
  if (typeof topic !== 'string' || topic.length === 0 || topic.length > 200) {
    return { allowed: false, status: 400, message: 'Invalid realtime topic.' };
  }

  // Guest-friendly Echo Voyager voice rooms and live match P2P/fast-relay channels.
  if (
    topic.startsWith('echo-coop:') ||
    topic.startsWith('echo-duel:') ||
    topic.startsWith('match-p2p:') ||
    topic.startsWith('match-live:') ||
    topic.startsWith('island:') ||
    topic.startsWith('voice-island:')
  ) {
    const roomId = topic.slice(topic.indexOf(':') + 1);
    if (!SAFE_ROOM_ID_RE.test(roomId)) {
      return { allowed: false, status: 400, message: 'Invalid room id.' };
    }
    if (topic.startsWith('match-p2p:') || topic.startsWith('match-live:')) {
      const row = db
        .prepare('SELECT host_user_id, guest_user_id FROM matches WHERE id = ?')
        .get(roomId);
      if (
        row &&
        user &&
        row.host_user_id &&
        row.guest_user_id &&
        user.id !== row.host_user_id &&
        user.id !== row.guest_user_id &&
        user.role !== 'admin'
      ) {
        return { allowed: false, status: 403, message: 'Only participants of this match may relay.' };
      }
    }
    return { allowed: true };
  }

  // Server-authoritative topics are never writable directly by clients.
  if (
    topic === 'presence' ||
    topic.startsWith('match:') ||
    topic.startsWith('dm:') ||
    topic.startsWith('invites:')
  ) {
    return { allowed: false, status: 403, message: 'Clients cannot publish directly to this topic.' };
  }

  if (!user) {
    return { allowed: false, status: 401, message: 'Sign in required to publish realtime events.' };
  }

  const myUserLower = normalizeUsername(user.username || '');

  if (topic.startsWith('voice-dm:')) {
    const rest = topic.slice('voice-dm:'.length);
    const parts = rest.split(':');
    if (parts.length === 2 && (normalizeUsername(parts[0]) === myUserLower || normalizeUsername(parts[1]) === myUserLower)) {
      return { allowed: true };
    }
    return { allowed: false, status: 403, message: 'You are not a participant of this voice channel.' };
  }

  if (topic.startsWith('voice-group:')) {
    const groupId = topic.slice('voice-group:'.length);
    return SAFE_ROOM_ID_RE.test(groupId)
      ? { allowed: true }
      : { allowed: false, status: 400, message: 'Invalid group voice topic.' };
  }

  if (topic.startsWith('voice-ring:')) {
    const target = normalizeUsername(topic.slice('voice-ring:'.length));
    return target.length >= 3 && target.length <= 20
      ? { allowed: true }
      : { allowed: false, status: 400, message: 'Invalid voice ring target.' };
  }

  if (topic.startsWith('group-inbox:') || topic.startsWith('chat-dm:')) {
    const target = topic.slice(topic.indexOf(':') + 1).trim();
    return target.length > 0 && target.length <= 80
      ? { allowed: true }
      : { allowed: false, status: 400, message: 'Invalid chat relay topic.' };
  }

  return { allowed: false, status: 403, message: 'Publishing to this topic is not permitted.' };
}

function handleSse(req, res, topic) {
  const user = optionalUser(req);
  if (!canSubscribeTopic(topic, user)) {
    throw httpError(user ? 403 : 401, user ? 'Access denied for this realtime topic.' : 'Sign in required for this realtime topic.');
  }
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  hub.subscribe(topic, res);
}

function handleMultiplexSse(req, res, topics) {
  const user = optionalUser(req);
  const uniqueTopics = [...new Set(topics.filter((t) => typeof t === 'string' && t.length > 0 && t.length <= 200))].slice(0, 64);
  const allowed = uniqueTopics.filter((topic) => canSubscribeTopic(topic, user));
  const deniedCount = uniqueTopics.length - allowed.length;

  // Authenticated users must never request another user's private topics.
  if (user && deniedCount > 0) {
    throw httpError(403, 'One or more requested realtime topics are forbidden.');
  }
  // Unauthenticated requests with zero allowed topics are rejected with 401.
  if (!user && uniqueTopics.length > 0 && allowed.length === 0) {
    throw httpError(401, 'Sign in required for the requested realtime topic(s).');
  }

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  hub.subscribeMany(allowed, res);
}

function canAccessAttachment(user, attachmentRow) {
  if (!user || !attachmentRow) return false;
  if (user.role === 'admin') return true;
  if (attachmentRow.uploader_id === user.id) return true;
  const match = db
    .prepare(
      `SELECT 1 FROM chat_messages
       WHERE attachment_id = ? AND (sender_id = ? OR recipient_id = ?)
       LIMIT 1`,
    )
    .get(attachmentRow.id, user.id, user.id);
  return Boolean(match);
}

async function deleteMessageAndOrphanAttachment(row) {
  db.prepare('DELETE FROM chat_messages WHERE id = ?').run(row.id);
  if (row.attachment_id) {
    const remaining = db
      .prepare('SELECT 1 FROM chat_messages WHERE attachment_id = ? LIMIT 1')
      .get(row.attachment_id);
    if (!remaining) {
      db.prepare('DELETE FROM chat_attachments WHERE id = ?').run(row.attachment_id);
      await unlink(join(UPLOADS_DIR, row.attachment_id)).catch(() => undefined);
    }
  }
  if (row.recipient_id) hub.publish(`dm:${row.recipient_id}`, 'dm-delete', { id: row.id });
  if (row.sender_id) hub.publish(`dm:${row.sender_id}`, 'dm-delete', { id: row.id });
}

async function handleAuth(req, res, pathname, method) {
  if (pathname === '/api/auth/register') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const ip = getClientIp(req) || 'unknown';
    enforceRateLimit(
      `auth-ip:${ip}`,
      RATE_LIMIT_AUTH_IP_MAX,
      5 * 60 * 1000,
      'Too many authentication requests. Please wait a few minutes and try again.',
    );
    const body = await readJson(req);
    const avatar = body.avatar !== undefined ? sanitizeAvatarValue(body.avatar) : null;
    const user = registerUser(db, body.username, body.password, {
      displayName: body.displayName,
      avatar,
      privacyConsent: body.privacyConsent === true,
    });
    const token = createSession(db, user.id);
    logAccess({ user, eventType: 'auth_register', req });
    logAccess({
      user,
      eventType: 'auth_consent',
      req,
      metadata: { policyVersion: '2026-vn-pdpl', consentedAt: user.privacy_consent_at },
    });
    res.setHeader('Set-Cookie', sessionCookie(token, req));
    sendJson(res, 201, { user: profileRowToClient(user) });
    return true;
  }

  if (pathname === '/api/auth/login') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const ip = getClientIp(req) || 'unknown';
    enforceRateLimit(
      `auth-ip:${ip}`,
      RATE_LIMIT_AUTH_IP_MAX,
      5 * 60 * 1000,
      'Too many authentication requests. Please wait a few minutes and try again.',
    );
    const body = await readJson(req);
    const attemptedUser = normalizeUsername(body.username || '');
    const failKey = `auth-fail:${ip}:${attemptedUser || '_'}`;
    const failStatus = consumeRateLimit(failKey, RATE_LIMIT_AUTH_FAIL_MAX, 5 * 60 * 1000, {
      peekOnly: true,
    });
    if (!failStatus.allowed) {
      logAccess({
        usernameOverride: attemptedUser || null,
        eventType: 'rate_limit_blocked',
        req,
        metadata: { scope: 'auth_login' },
      });
      throw httpError(
        429,
        `Too many failed sign-in attempts. Try again in ${failStatus.retryAfterSeconds}s.`,
        { retryAfter: failStatus.retryAfterSeconds },
      );
    }

    let user;
    try {
      user = loginUser(db, body.username, body.password);
    } catch (err) {
      if (err?.status === 401) {
        consumeRateLimit(failKey, RATE_LIMIT_AUTH_FAIL_MAX, 5 * 60 * 1000);
        logAccess({
          usernameOverride: attemptedUser || null,
          eventType: 'auth_failed_login',
          req,
        });
      }
      throw err;
    }

    clearRateLimit(failKey);
    const token = createSession(db, user.id);
    logAccess({ user, eventType: 'auth_login', req });
    res.setHeader('Set-Cookie', sessionCookie(token, req));
    sendJson(res, 200, { user: profileRowToClient(user) });
    return true;
  }

  if (pathname === '/api/auth/logout') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = optionalUser(req);
    destroySession(db, getSessionToken(req));
    if (user) logAccess({ user, eventType: 'auth_logout', req });
    res.setHeader('Set-Cookie', clearCookie(req));
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/auth/me') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    sendJson(res, 200, { user: profileRowToClient(user) });
    return true;
  }

  if (pathname === '/api/auth/sessions/revoke-others') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const revokedCount = revokeOtherSessions(db, user.id, getSessionToken(req));
    logAccess({ user, eventType: 'sessions_revoked', req, metadata: { revokedCount } });
    sendJson(res, 200, { ok: true, revokedCount });
    return true;
  }

  if (pathname === '/api/auth/erasure-request') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    enforceRateLimit(
      `erasure:${user.id}`,
      5,
      60 * 60 * 1000,
      'Too many data requests in a short time. Please try again later.',
    );
    const body = await readJson(req);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!verifyPassword(password, user.password_salt, user.password_hash)) {
      throw httpError(401, 'Current password is incorrect.');
    }
    const requestType = body.requestType === 'withdraw_consent' ? 'withdraw_consent' : 'erasure';
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 400)
        : null;
    const anonymizeProfile = body.anonymizeProfile === true;

    const reqId = uid('dreq');
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO data_requests (id, user_id, username, request_type, reason, status, anonymized_profile, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).run(reqId, user.id, user.username, requestType, reason, anonymizeProfile ? 1 : 0, createdAt);

    if (anonymizeProfile) {
      db.prepare('UPDATE users SET display_name = NULL, avatar_url = NULL, updated_at = ? WHERE id = ?').run(
        createdAt,
        user.id,
      );
      revokeOtherSessions(db, user.id, getSessionToken(req));
    }

    logAccess({
      user,
      eventType: requestType === 'withdraw_consent' ? 'consent_withdrawn' : 'data_erasure_requested',
      req,
      metadata: { requestId: reqId, requestType, anonymizedProfile: anonymizeProfile },
    });

    const savedReq = db.prepare('SELECT * FROM data_requests WHERE id = ?').get(reqId);
    const freshUser = findUserById(db, user.id);
    sendJson(res, 201, {
      ok: true,
      request: mapDataRequest(savedReq),
      user: profileRowToClient(freshUser),
    });
    return true;
  }

  if (pathname === '/api/auth/profile') {
    if (method !== 'PATCH') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const body = await readJson(req);
    const updates = [];
    const values = [];
    let passwordChanged = false;

    if (typeof body.displayName === 'string') {
      const displayName = body.displayName.trim();
      if (displayName.length > 32) throw httpError(400, 'Display name must be 32 characters or less.');
      updates.push('display_name = ?');
      values.push(displayName || null);
    }
    if (body.avatar !== undefined) {
      const safeAvatar = sanitizeAvatarValue(body.avatar);
      updates.push('avatar_url = ?');
      values.push(safeAvatar);
    }
    if (typeof body.username === 'string') {
      const nextUsername = normalizeUsername(body.username);
      const validation = validateUsername(nextUsername);
      if (validation) throw httpError(400, validation);
      const taken = findUserByUsername(db, nextUsername);
      if (taken && taken.id !== user.id) throw httpError(409, 'That username is already taken.');
      updates.push('username = ?', 'username_lower = ?');
      values.push(nextUsername, nextUsername);
    }
    if (typeof body.currentPassword === 'string' && typeof body.newPassword === 'string') {
      if (!verifyPassword(body.currentPassword, user.password_salt, user.password_hash)) {
        throw httpError(401, 'Current password is incorrect.');
      }
      const pwErr = validatePassword(body.newPassword, { minLength: 6 });
      if (pwErr) throw httpError(400, pwErr);
      const { salt, hash } = hashPassword(body.newPassword);
      updates.push('password_salt = ?', 'password_hash = ?');
      values.push(salt, hash);
      passwordChanged = true;
    }
    if (updates.length === 0) throw httpError(400, 'Nothing to update.');
    values.push(nowIso(), user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`).run(...values);

    if (passwordChanged) {
      const revokedCount = revokeOtherSessions(db, user.id, getSessionToken(req));
      logAccess({
        user,
        eventType: 'password_changed',
        req,
        metadata: { revokedOtherSessions: revokedCount },
      });
    }

    const fresh = findUserById(db, user.id);
    sendJson(res, 200, { user: profileRowToClient(fresh) });
    return true;
  }

  return false;
}

async function handleProfiles(req, res, pathname, method, url) {
  if (pathname === '/api/profiles/search') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const q = (url.searchParams.get('q') || '').trim();
    const exclude = normalizeUsername(url.searchParams.get('exclude') || '');
    const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit') || 5)));
    if (q.length < 1) {
      sendJson(res, 200, { users: [] });
      return true;
    }
    const like = `%${escapeLike(normalizeUsername(q))}%`;
    const rows = db
      .prepare(
        `SELECT * FROM users WHERE is_disabled = 0 AND username_lower LIKE ? ESCAPE '\\'
         ORDER BY username ASC LIMIT ?`,
      )
      .all(like, limit + 5);
    const users = rows
      .map((row) => profileRowToClient(row))
      .filter((user) => normalizeUsername(user.username) !== exclude)
      .slice(0, limit);
    sendJson(res, 200, { users });
    return true;
  }

  const byUsername = pathname.match(/^\/api\/profiles\/by-username\/(.+)$/);
  if (byUsername) {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = findProfileByUsername(decodeURIComponent(byUsername[1]));
    if (!user || user.is_disabled === 1 || user.is_disabled === true) {
      throw httpError(404, 'User not found.');
    }
    sendJson(res, 200, { user: profileRowToClient(user) });
    return true;
  }

  return false;
}

async function handleChat(req, res, pathname, method, url) {
  if (pathname === '/api/chat/messages') {
    if (method === 'GET') {
      const user = requireUser(req);
      const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit') || 500)));
      const rows = db
        .prepare(
          `SELECT * FROM chat_messages
           WHERE sender_id = ? OR recipient_id = ?
           ORDER BY created_at DESC LIMIT ?`,
        )
        .all(user.id, user.id, limit);
      const messages = rows.map(mapChatMessage).reverse();
      sendJson(res, 200, { messages });
      return true;
    }
    if (method === 'POST') {
      const sender = requireUser(req);
      enforceRateLimit(
        `chat-msg:${sender.id}`,
        60,
        60 * 1000,
        'You are sending messages too quickly. Please slow down.',
      );
      const body = await readJson(req);
      const recipientUsername = normalizeUsername(body.toUsername || '');
      const recipient = body.toUserId
        ? findUserById(db, body.toUserId)
        : findProfileByUsername(recipientUsername);
      if (!recipient || recipient.is_disabled === 1 || recipient.is_disabled === true) {
        throw httpError(404, 'This player no longer exists, so online chat is unavailable.');
      }
      const text = String(body.body || '').trim();
      if (!text) throw httpError(400, 'Type a message first.');
      if (text.length > 1000) throw httpError(400, 'Messages are limited to 1000 characters.');

      const id = uid('msg');
      const createdAt = nowIso();
      const aad = messageAad(id, sender.id, recipient.id);
      const encryptedBody = encryptMessageText(text, aad);
      const attachmentId = extractAttachmentId(text);

      db.prepare(
        `INSERT INTO chat_messages
         (id, sender_id, sender_username, recipient_id, recipient_username, body, body_enc, attachment_id, retention_until, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 months'), ?)`,
      ).run(
        id,
        sender.id,
        sender.username,
        recipient.id,
        recipient.username,
        ENCRYPTED_BODY_PLACEHOLDER,
        encryptedBody,
        attachmentId,
        createdAt,
      );

      logAccess({
        user: sender,
        eventType: 'chat_message_sent',
        req,
        metadata: {
          messageId: id,
          recipientId: recipient.id,
          hasAttachment: Boolean(attachmentId),
        },
      });

      const message = {
        id,
        fromUserId: sender.id,
        fromUsername: sender.username,
        toUserId: recipient.id,
        toUsername: recipient.username,
        body: text,
        createdAt,
      };
      // DB first (source of truth, AES-256-GCM at rest), then instant fan-out to both sides.
      hub.publish(`dm:${recipient.id}`, 'dm', message);
      hub.publish(`dm:${sender.id}`, 'dm', message);
      hub.publish(`group-inbox:${recipient.username.toLowerCase()}`, 'group-message', message);
      sendJson(res, 201, { message });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  if (pathname === '/api/chat/reports') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const reporter = requireUser(req);
    enforceRateLimit(
      `report:${reporter.id}`,
      10,
      10 * 60 * 1000,
      'Too many reports submitted recently. Please wait before submitting another.',
    );
    const body = await readJson(req);
    const reason = String(body.reason || '').trim();
    if (!ALLOWED_REPORT_REASONS.has(reason)) {
      throw httpError(400, 'Please select a valid report reason.');
    }
    const details =
      typeof body.details === 'string' && body.details.trim()
        ? body.details.trim().slice(0, 500)
        : null;

    const messageId = typeof body.messageId === 'string' && body.messageId.trim() ? body.messageId.trim() : null;
    let targetUserId = null;
    let targetUsername =
      typeof body.targetUsername === 'string' && body.targetUsername.trim()
        ? normalizeUsername(body.targetUsername)
        : null;
    let snapshotPlain = null;

    if (messageId) {
      const msgRow = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(messageId);
      if (msgRow) {
        const isParticipant =
          msgRow.sender_id === reporter.id ||
          msgRow.recipient_id === reporter.id ||
          reporter.role === 'admin';
        if (!isParticipant) {
          throw httpError(403, 'You can only report messages from your own conversations.');
        }
        const mapped = mapChatMessage(msgRow);
        snapshotPlain = mapped.body;
        targetUserId = msgRow.sender_id ?? null;
        targetUsername = msgRow.sender_username ?? targetUsername;
      }
    } else if (targetUsername) {
      const target = findProfileByUsername(targetUsername);
      if (target) targetUserId = target.id;
    }

    const reportId = uid('rep');
    const createdAt = nowIso();
    const snapshotEnc = snapshotPlain
      ? encryptReportSnapshot(snapshotPlain, reportAad(reportId, reporter.id))
      : null;

    db.prepare(
      `INSERT INTO content_reports
       (id, reporter_id, reporter_username, message_id, target_user_id, target_username, reason, details, message_snapshot_enc, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    ).run(
      reportId,
      reporter.id,
      reporter.username,
      messageId,
      targetUserId,
      targetUsername,
      reason,
      details,
      snapshotEnc,
      createdAt,
    );

    logAccess({
      user: reporter,
      eventType: 'content_report_created',
      req,
      metadata: { reportId, messageId, targetUsername, reason },
    });

    const saved = db.prepare('SELECT * FROM content_reports WHERE id = ?').get(reportId);
    sendJson(res, 201, { report: mapContentReport(saved) });
    return true;
  }

  if (pathname === '/api/chat/export') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const msgRows = db
      .prepare(
        `SELECT * FROM chat_messages WHERE sender_id = ? OR recipient_id = ?
         ORDER BY created_at DESC LIMIT 50000`,
      )
      .all(user.id, user.id);
    const attRows = db
      .prepare(
        `SELECT * FROM chat_attachments WHERE uploader_id = ?
         ORDER BY created_at DESC LIMIT 5000`,
      )
      .all(user.id);
    const reqRows = db
      .prepare(
        `SELECT * FROM data_requests WHERE user_id = ?
         ORDER BY created_at DESC LIMIT 200`,
      )
      .all(user.id);

    logAccess({
      user,
      eventType: 'data_export',
      req,
      metadata: { directMessages: msgRows.length, attachments: attRows.length },
    });
    sendJson(res, 200, {
      exportedAt: nowIso(),
      username: user.username,
      userId: user.id,
      profile: profileRowToClient(user),
      storageSecurity: getCryptoStatus().algorithm,
      directMessages: msgRows.map(mapChatMessage).reverse(),
      groupMessages: [],
      attachments: attRows.map(mapChatAttachment),
      dataRequests: reqRows.map(mapDataRequest),
    });
    return true;
  }

  // ── Friendships ────────────────────────────────────────────────────────────
  if (pathname === '/api/friends' || pathname.startsWith('/api/friends/')) {
    const user = requireUser(req);

    const snapshotFor = (userId) => {
      const rows = db
        .prepare(
          `SELECT * FROM friendships
            WHERE requester_id = ? OR addressee_id = ?
            ORDER BY updated_at DESC`,
        )
        .all(userId, userId);
      const friends = [];
      const pendingIn = [];
      const pendingOut = [];
      for (const row of rows) {
        const iAmRequester = row.requester_id === userId;
        const entry = {
          id: row.id,
          userId: iAmRequester ? row.addressee_id : row.requester_id,
          username: iAmRequester ? row.addressee_username : row.requester_username,
          createdAt: row.created_at,
        };
        if (row.status === 'accepted') friends.push(entry);
        else if (iAmRequester) pendingOut.push(entry);
        else pendingIn.push(entry);
      }
      return { friends, pendingIn, pendingOut };
    };

    const notifyBoth = (otherId) => {
      hub.publish(`friends:${user.id}`, 'friends', snapshotFor(user.id));
      if (otherId && otherId !== user.id) {
        hub.publish(`friends:${otherId}`, 'friends', snapshotFor(otherId));
      }
    };

    if (pathname === '/api/friends') {
      if (method !== 'GET') throw httpError(405, 'Method not allowed.');
      sendJson(res, 200, snapshotFor(user.id));
      return true;
    }

    if (pathname === '/api/friends/request') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      enforceRateLimit(
        `friend-req:${user.id}`,
        20,
        10 * 60 * 1000,
        'Too many friend requests in a short time. Please wait a few minutes.',
      );
      const body = await readJson(req);
      const username = normalizeUsername(body.username || '');
      if (!username) throw httpError(400, 'Enter a username first.');
      const target = findProfileByUsername(username);
      if (!target || target.is_disabled === 1 || target.is_disabled === true) {
        throw httpError(404, 'That player does not exist.');
      }
      if (target.id === user.id) throw httpError(400, 'You cannot add yourself as a friend.');

      const existing = db
        .prepare(
          `SELECT * FROM friendships
            WHERE (requester_id = ? AND addressee_id = ?)
               OR (requester_id = ? AND addressee_id = ?)`,
        )
        .all(user.id, target.id, target.id, user.id);
      if (existing.length > 0) {
        const row = existing[0];
        if (row.status === 'accepted') {
          throw httpError(409, `You and ${target.username} are already friends.`);
        }
        if (row.requester_id === user.id) {
          throw httpError(409, `A request to ${target.username} is already pending.`);
        }
        // Reciprocal request: if they already asked us, accept automatically.
        db.prepare("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?").run(
          nowIso(),
          row.id,
        );
        notifyBoth(target.id);
        sendJson(res, 200, snapshotFor(user.id));
        return true;
      }

      const id = uid('frq');
      const createdAt = nowIso();
      db.prepare(
        `INSERT INTO friendships
         (id, requester_id, requester_username, addressee_id, addressee_username, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).run(id, user.id, user.username, target.id, target.username, createdAt, createdAt);

      notifyBoth(target.id);
      sendJson(res, 201, snapshotFor(user.id));
      return true;
    }

    const respondMatch = /^([^/]+)\/(accept|reject)$/.exec(pathname.slice('/api/friends/'.length));
    if (respondMatch) {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      const [, requestId, action] = respondMatch;
      const row = db.prepare('SELECT * FROM friendships WHERE id = ?').get(requestId);
      if (!row) throw httpError(404, 'That request no longer exists.');
      if (row.addressee_id !== user.id) throw httpError(403, 'That request was not sent to you.');
      if (row.status !== 'pending') throw httpError(409, 'That request is no longer pending.');

      if (action === 'reject') {
        db.prepare('DELETE FROM friendships WHERE id = ?').run(requestId);
      } else {
        db.prepare("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?").run(
          nowIso(),
          requestId,
        );
      }
      notifyBoth(row.requester_id);
      sendJson(res, 200, snapshotFor(user.id));
      return true;
    }

    if (method === 'DELETE') {
      const target = findProfileByUsername(normalizeUsername(pathname.slice('/api/friends/'.length)));
      if (!target) throw httpError(404, 'That player does not exist.');
      const info = db
        .prepare(
          `DELETE FROM friendships
            WHERE (status = 'accepted' AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)))
               OR (status = 'pending' AND requester_id = ? AND addressee_id = ?)`,
        )
        .run(user.id, target.id, target.id, user.id, user.id, target.id);
      if (info.changes === 0) throw httpError(404, 'No active friendship or outgoing request found.');
      notifyBoth(target.id);
      sendJson(res, 200, snapshotFor(user.id));
      return true;
    }

    throw httpError(404, 'Unknown friends endpoint.');
  }

  // ── Fishing Island: server profile + islands ─────────────────────────────
  if (pathname.startsWith('/api/fishing')) {
    const user = requireUser(req);
    const myId = String(user.id || '');

    const profileOf = (userId) => {
      let row = db.prepare('SELECT * FROM fishing_profiles WHERE user_id = ?').get(userId);
      if (!row) {
        db.prepare(
          `INSERT OR IGNORE INTO fishing_profiles (user_id, updated_at) VALUES (?, ?)`,
        ).run(userId, nowIso());
        row = db.prepare('SELECT * FROM fishing_profiles WHERE user_id = ?').get(userId);
      }
      return row;
    };

    const profilePayload = (userId) => {
      const row = profileOf(userId);
      return {
        coins: row.coins,
        inventory: {
          rodTier: row.rod_tier,
          lineTier: row.line_tier,
          hookTier: row.hook_tier,
          baitId: row.bait_id,
          baitStock: row.bait_stock,
        },
        dex: safeJson(row.dex_json, []),
        showcase: safeJson(row.showcase_json, []),
        appearance: safeJson(row.appearance_json, {}),
      };
    };

    // Islands are hosted by a live tab: membership = who has published a
    // recent heartbeat for that island. Host leave -> everyone is dropped.
    if (pathname === '/api/fishing/islands') {
      if (method !== 'GET') throw httpError(405, 'Method not allowed.');
      sendJson(res, 200, { commonId: COMMON_ISLAND_ID, capacity: ISLAND_MAX, islands: listIslands() });
      return true;
    }

    if (pathname === '/api/fishing/heartbeat') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      const body = await readJson(req);
      const islandId = String(body.islandId || '').trim();
      if (!SAFE_ROOM_ID_RE.test(islandId)) throw httpError(400, 'Invalid island id.');
      const role = body.role === 'host' ? 'host' : 'guest';
      touchIslandMember(islandId, myId, user.username, role);
      sendJson(res, 200, { islandId });
      return true;
    }

    if (pathname === '/api/fishing/leave') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      const body = await readJson(req);
      const islandId = String(body.islandId || '').trim();
      if (!SAFE_ROOM_ID_RE.test(islandId)) throw httpError(400, 'Invalid island id.');
      const wasHost = removeIslandMember(islandId, myId);
      if (wasHost) closeIsland(islandId, 'The host left the island.');
      sendJson(res, 200, { ok: true, closed: wasHost });
      return true;
    }

    if (pathname === '/api/fishing/profile') {
      if (method !== 'GET') throw httpError(405, 'Method not allowed.');
      sendJson(res, 200, profilePayload(myId));
      return true;
    }

    if (pathname === '/api/fishing/sell') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      enforceRateLimit(`fish-sell:${myId}`, 60, 60 * 1000, 'Selling too quickly. Slow down.');
      const body = await readJson(req);
      const items = Array.isArray(body.catches) ? body.catches.slice(0, 60) : [];
      let total = 0;
      let accepted = 0;
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const id = typeof item.creatureId === 'string' ? item.creatureId : '';
        if (!CREATURE_PRICES[id]) continue;
        total += catchValue(id, item.weightKg);
        accepted += 1;
      }
      if (accepted === 0) throw httpError(400, 'No valid catches to sell.');
      const row = profileOf(myId);
      db.prepare(
        `UPDATE fishing_profiles SET coins = coins + ?, updated_at = ? WHERE user_id = ?`,
      ).run(total, nowIso(), myId);
      logAccess({ user, eventType: 'fishing_sell', req, metadata: { accepted, total } });
      sendJson(res, 200, { ...profilePayload(myId), earned: total, sold: accepted });
      return true;
    }

    if (pathname === '/api/fishing/buy') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      enforceRateLimit(`fish-buy:${myId}`, 60, 60 * 1000, 'Buying too quickly. Slow down.');
      const body = await readJson(req);
      const item = typeof body.item === 'string' ? body.item : '';
      const row = profileOf(myId);

      const apply = (cost, mutate) => {
        if (row.coins < cost) throw httpError(402, `Not enough coins (need ${cost}).`);
        db.prepare(
          `UPDATE fishing_profiles SET coins = coins - ?, updated_at = ? WHERE user_id = ?`,
        ).run(cost, nowIso(), myId);
        mutate(row);
        logAccess({ user, eventType: 'fishing_buy', req, metadata: { item, cost } });
        sendJson(res, 200, profilePayload(myId));
      };

      if (item === 'bait') {
        const baitId = typeof body.baitId === 'string' ? body.baitId : '';
        const pack = BAIT_PACKS[baitId];
        if (!pack) throw httpError(400, 'Unknown bait pack.');
        apply(pack.price, (r) => {
          db.prepare(
            `UPDATE fishing_profiles SET bait_id = ?, bait_stock = bait_stock + ? WHERE user_id = ?`,
          ).run(baitId, pack.casts, myId);
          void r;
        });
        return true;
      }

      if (item === 'rod' || item === 'line' || item === 'hook') {
        const col = `${item}_tier`;
        const current = row[col];
        if (current >= 4) throw httpError(409, 'Already at max tier.');
        const price = UPGRADE_PRICES[current + 1];
        if (!Number.isFinite(price)) throw httpError(400, 'Unknown tier.');
        apply(price, () => {
          db.prepare(
            `UPDATE fishing_profiles SET ${col} = ? WHERE user_id = ?`,
          ).run(current + 1, myId);
        });
        return true;
      }

      throw httpError(400, 'Unknown item.');
    }

    if (pathname === '/api/fishing/appearance') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      const body = await readJson(req);
      const app = body.appearance && typeof body.appearance === 'object' ? body.appearance : {};
      const clean = {};
      for (const key of ['skin', 'hair', 'hairColor', 'shirt', 'pants', 'hat']) {
        const v = Number(app[key]);
        if (Number.isFinite(v) && v >= 0 && v < 100) clean[key] = Math.round(v);
      }
      db.prepare(
        `UPDATE fishing_profiles SET appearance_json = ?, updated_at = ? WHERE user_id = ?`,
      ).run(JSON.stringify(clean), nowIso(), myId);
      sendJson(res, 200, profilePayload(myId));
      return true;
    }

    // Showcase = relic ids the player keeps on the island shelf (max 6).
    if (pathname === '/api/fishing/showcase') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      const body = await readJson(req);
      const raw = Array.isArray(body.showcase) ? body.showcase : [];
      const clean = [];
      for (const id of raw) {
        if (typeof id === 'string' && CREATURE_PRICES[id] && !clean.includes(id)) clean.push(id);
        if (clean.length >= 6) break;
      }
      db.prepare(
        `UPDATE fishing_profiles SET showcase_json = ?, updated_at = ? WHERE user_id = ?`,
      ).run(JSON.stringify(clean), nowIso(), myId);
      sendJson(res, 200, profilePayload(myId));
      return true;
    }

    // Catch log: append newly caught species to the server fishdex (validated).
    if (pathname === '/api/fishing/catch-log') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      enforceRateLimit(`fish-catch:${myId}`, 120, 60 * 1000, 'Catching too quickly. Slow down.');
      const body = await readJson(req);
      const id = typeof body.creatureId === 'string' ? body.creatureId : '';
      if (!CREATURE_PRICES[id]) throw httpError(400, 'Unknown creature.');
      const row = profileOf(myId);
      const dex = safeJson(row.dex_json, []);
      if (!dex.includes(id)) {
        dex.push(id);
        db.prepare(
          `UPDATE fishing_profiles SET dex_json = ?, updated_at = ? WHERE user_id = ?`,
        ).run(JSON.stringify(dex.slice(-200)), nowIso(), myId);
      }
      sendJson(res, 200, profilePayload(myId));
      return true;
    }

    throw httpError(404, 'Unknown fishing endpoint.');
  }

  if (pathname === '/api/chat/attachments/init') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    enforceRateLimit(
      `att-init:${user.id}`,
      20,
      5 * 60 * 1000,
      'Too many file uploads in a short time. Please wait a few minutes.',
    );
    cleanupPendingUploads();
    const body = await readJson(req);
    const expectedSize = Number(body.size);
    if (!Number.isFinite(expectedSize) || expectedSize <= 0) {
      throw httpError(400, 'Cannot upload an empty file.');
    }
    if (expectedSize > MAX_ATTACHMENT_BYTES) {
      throw httpError(413, 'File exceeds the 100 MB limit.');
    }
    const filename = sanitizeAttachmentFilename(body.filename);
    const mimeType = normalizeMimeType(body.mimeType);
    const width =
      Number.isFinite(Number(body.width)) && Number(body.width) > 0
        ? Math.min(20000, Math.round(Number(body.width)))
        : null;
    const height =
      Number.isFinite(Number(body.height)) && Number(body.height) > 0
        ? Math.min(20000, Math.round(Number(body.height)))
        : null;

    const id = uid('att');
    const partPath = join(UPLOADS_DIR, `${id}.part`);
    const finalPath = join(UPLOADS_DIR, id);
    mkdirSync(UPLOADS_DIR, { recursive: true });
    await writeFile(partPath, Buffer.alloc(0), { mode: 0o600 });

    pendingUploads.set(id, {
      id,
      uploaderId: user.id,
      uploaderUsername: user.username,
      filename,
      mimeType,
      expectedSize: Math.round(expectedSize),
      receivedBytes: 0,
      width,
      height,
      partPath,
      finalPath,
      updatedAt: Date.now(),
    });

    sendJson(res, 201, {
      uploadId: id,
      chunkSize: UPLOAD_CHUNK_BYTES,
      maxBytes: MAX_ATTACHMENT_BYTES,
    });
    return true;
  }

  const chunkMatch = pathname.match(/^\/api\/chat\/attachments\/([^/]+)\/chunk$/);
  if (chunkMatch) {
    if (method !== 'PUT') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const id = decodeURIComponent(chunkMatch[1]);
    if (!ATTACHMENT_ID_RE.test(id)) throw httpError(400, 'Invalid attachment id.');
    const pending = pendingUploads.get(id);
    if (!pending || pending.uploaderId !== user.id) {
      throw httpError(404, 'Upload session expired. Please try again.');
    }
    const buf = await readBinary(req, MAX_UPLOAD_CHUNK_BYTES);
    if (buf.length === 0) throw httpError(400, 'Empty upload chunk.');
    if (pending.receivedBytes + buf.length > pending.expectedSize) {
      pendingUploads.delete(id);
      await unlink(pending.partPath).catch(() => undefined);
      throw httpError(413, 'Uploaded data exceeded declared file size.');
    }
    await appendFile(pending.partPath, buf);
    pending.receivedBytes += buf.length;
    pending.updatedAt = Date.now();
    sendJson(res, 200, {
      uploadId: id,
      receivedBytes: pending.receivedBytes,
      expectedSize: pending.expectedSize,
    });
    return true;
  }

  const completeMatch = pathname.match(/^\/api\/chat\/attachments\/([^/]+)\/complete$/);
  if (completeMatch) {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const id = decodeURIComponent(completeMatch[1]);
    if (!ATTACHMENT_ID_RE.test(id)) throw httpError(400, 'Invalid attachment id.');
    const pending = pendingUploads.get(id);
    if (!pending || pending.uploaderId !== user.id) {
      throw httpError(404, 'Upload session expired. Please try again.');
    }
    if (pending.receivedBytes !== pending.expectedSize) {
      pendingUploads.delete(id);
      await unlink(pending.partPath).catch(() => undefined);
      throw httpError(400, 'Incomplete file upload. Please try again.');
    }

    // Encrypt uploaded file at rest with AES-256-GCM before storing permanently.
    const { iv, tag } = await encryptAttachmentFile(
      pending.partPath,
      pending.finalPath,
      attachmentAad(pending.id, pending.uploaderId),
    );
    await unlink(pending.partPath).catch(() => undefined);
    pendingUploads.delete(id);

    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO chat_attachments
       (id, uploader_id, uploader_username, filename, mime_type, size_bytes, width, height, storage_path, enc_iv, enc_tag, retention_until, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 months'), ?)`,
    ).run(
      pending.id,
      pending.uploaderId,
      pending.uploaderUsername,
      pending.filename,
      pending.mimeType,
      pending.expectedSize,
      pending.width,
      pending.height,
      pending.finalPath,
      iv,
      tag,
      createdAt,
    );
    logAccess({
      user,
      eventType: 'chat_attachment_upload',
      req,
      metadata: { id: pending.id, size: pending.expectedSize, mimeType: pending.mimeType, encrypted: true },
    });
    const row = db.prepare('SELECT * FROM chat_attachments WHERE id = ?').get(pending.id);
    sendJson(res, 201, { attachment: mapChatAttachment(row) });
    return true;
  }

  const attachmentMatch = pathname.match(/^\/api\/chat\/attachments\/([^/]+)$/);
  if (attachmentMatch) {
    const id = decodeURIComponent(attachmentMatch[1]);
    if (!ATTACHMENT_ID_RE.test(id)) throw httpError(400, 'Invalid attachment id.');

    if (method === 'DELETE') {
      const user = requireUser(req);
      const pending = pendingUploads.get(id);
      if (pending && pending.uploaderId === user.id) {
        pendingUploads.delete(id);
        await unlink(pending.partPath).catch(() => undefined);
      }
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'GET') {
      const user = requireUser(req);
      const row = db.prepare('SELECT * FROM chat_attachments WHERE id = ?').get(id);
      if (!row) throw httpError(404, 'Attachment not found.');
      if (!canAccessAttachment(user, row)) {
        throw httpError(403, 'You do not have permission to access this attachment.');
      }

      const filePath = join(UPLOADS_DIR, id);
      let fileInfo;
      try {
        fileInfo = await stat(filePath);
      } catch {
        throw httpError(404, 'Attachment file is missing.');
      }

      const forceDownload = url.searchParams.get('download') === '1';
      const isSafeInlineImage = !forceDownload && SAFE_INLINE_IMAGE_MIMES.has(row.mime_type);
      const contentType = isSafeInlineImage ? row.mime_type : 'application/octet-stream';
      const dispositionType = isSafeInlineImage ? 'inline' : 'attachment';
      const fallbackName = asciiFallbackFilename(row.filename);
      const encodedName = encodeURIComponent(row.filename);

      if (row.enc_iv && row.enc_tag) {
        const aad = attachmentAad(row.id, row.uploader_id);
        try {
          // Pass 1: verify GCM authentication tag completely (~64 KB RAM) before releasing any bytes.
          await verifyEncryptedAttachmentFile(filePath, row.enc_iv, row.enc_tag, aad);
        } catch {
          throw httpError(500, 'Attachment integrity check failed.');
        }
        // AES-256-GCM is unpadded CTR mode: ciphertext size on disk equals exact plaintext size.
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': contentType,
          'Content-Length': fileInfo.size,
          'Content-Disposition': `${dispositionType}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
          'Content-Security-Policy': 'sandbox',
          'Cache-Control': 'private, max-age=300',
        });
        // Pass 2: stream decrypted bytes directly to response (~64 KB RAM, safe for 100 MB files).
        try {
          await streamDecryptedAttachmentFile(filePath, row.enc_iv, row.enc_tag, aad, res);
        } catch {
          if (!res.destroyed) res.destroy();
        }
        return true;
      }

      // Transparent fallback for legacy unencrypted files uploaded before encryption was enabled.
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': contentType,
        'Content-Length': fileInfo.size,
        'Content-Disposition': `${dispositionType}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'private, max-age=300',
      });
      const stream = createReadStream(filePath);
      stream.on('error', () => {
        if (!res.destroyed) res.destroy();
      });
      stream.pipe(res);
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  return false;
}

function publishMatch(matchId, preMapped = null, notifyInvites = true) {
  const mapped = preMapped ?? (() => {
    const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    return row ? mapMatch(row) : null;
  })();
  if (!mapped) return;
  hub.publish(`match:${matchId}`, 'match', mapped);
  if (!notifyInvites) return;
  if (mapped.hostUserId) hub.publish(`invites:${mapped.hostUserId}`, 'invites', mapped);
  if (mapped.guestUserId) hub.publish(`invites:${mapped.guestUserId}`, 'invites', mapped);
  if (mapped.hostUsername) hub.publish(`invites:${mapped.hostUsername}`, 'invites', mapped);
  if (mapped.guestUsername) hub.publish(`invites:${mapped.guestUsername}`, 'invites', mapped);
}

function publishInvite(invite) {
  if (invite.toUserId) hub.publish(`invites:${invite.toUserId}`, 'invites', invite);
  if (invite.toUsername) hub.publish(`invites:${invite.toUsername}`, 'invites', invite);
  if (invite.fromUserId) hub.publish(`invites:${invite.fromUserId}`, 'invites', invite);
}

async function handleMultiplayer(req, res, pathname, method, url) {
  if (pathname === '/api/matches') {
    if (method === 'POST') {
      const user = optionalUser(req);
      const body = await readJson(req);
      const id = uid('match');
      const now = nowIso();
      db.prepare(
        `INSERT INTO matches (id, game_id, host_user_id, host_username, guest_user_id, guest_username, status, state_json, turn_user_id, winner_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, NULL, 'waiting', ?, ?, NULL, ?, ?)`,
      ).run(
        id,
        String(body.gameId || '').slice(0, 64),
        user?.id ?? null,
        user?.username ?? String(body.hostUsername || 'unknown').slice(0, 32),
        JSON.stringify(body.state ?? {}),
        user?.id ?? null,
        now,
        now,
      );
      const match = mapMatch(db.prepare('SELECT * FROM matches WHERE id = ?').get(id));
      publishMatch(id);
      sendJson(res, 201, { match });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  const matchAction = pathname.match(/^\/api\/matches\/([^/]+)(?:\/(join|state))?$/);
  if (matchAction) {
    const matchId = decodeURIComponent(matchAction[1]);
    const action = matchAction[2] ?? null;
    if (method === 'GET' && !action) {
      const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!row) throw httpError(404, 'Match not found.');
      sendJson(res, 200, { match: mapMatch(row) });
      return true;
    }
    if (method === 'POST' && action === 'join') {
      const user = optionalUser(req);
      const body = await readJson(req).catch(() => ({}));
      const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!row) throw httpError(404, 'Match not found.');

      const callerUserId = user?.id ?? null;
      const callerUsername = user?.username ?? String(body.guestUsername || 'unknown').slice(0, 32);
      const callerLower = normalizeUsername(callerUsername);
      const hostLower = normalizeUsername(row.host_username || '');
      const guestLower = normalizeUsername(row.guest_username || '');

      const isHost =
        Boolean(callerUserId && row.host_user_id && callerUserId === row.host_user_id) ||
        Boolean(callerLower && callerLower !== 'unknown' && hostLower && callerLower === hostLower);

      // Host re-clicking an invite link MUST stay host and NEVER overwrite guest or reset state.
      if (isHost) {
        if (callerUserId && !row.host_user_id) {
          db.prepare('UPDATE matches SET host_user_id = ? WHERE id = ?').run(callerUserId, matchId);
        }
        const fresh = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
        sendJson(res, 200, { match: mapMatch(fresh), role: 'host' });
        return true;
      }

      const isExistingGuest =
        Boolean(callerUserId && row.guest_user_id && callerUserId === row.guest_user_id) ||
        Boolean(callerLower && callerLower !== 'unknown' && guestLower && callerLower === guestLower);

      // Existing guest re-clicking the link keeps their seat and original match status/state.
      if (isExistingGuest) {
        if (callerUserId && !row.guest_user_id) {
          db.prepare('UPDATE matches SET guest_user_id = ? WHERE id = ?').run(callerUserId, matchId);
        }
        const fresh = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
        sendJson(res, 200, { match: mapMatch(fresh), role: 'guest' });
        return true;
      }

      // Match already has a guest — block any 3rd player from hijacking the guest seat.
      if (row.guest_username) {
        throw httpError(409, 'This match already has two players.');
      }

      db.prepare(
        `UPDATE matches
         SET guest_user_id = COALESCE(?, guest_user_id),
             guest_username = ?,
             status = CASE WHEN status = 'waiting' THEN 'playing' ELSE status END,
             updated_at = ?
         WHERE id = ?`,
      ).run(callerUserId, callerUsername, nowIso(), matchId);
      const fresh = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      publishMatch(matchId);
      sendJson(res, 200, { match: mapMatch(fresh), role: 'guest' });
      return true;
    }
    if (method === 'PATCH' && action === 'state') {
      const user = optionalUser(req);
      const body = await readJson(req);
      const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!row) throw httpError(404, 'Match not found.');
      if (
        user &&
        row.host_user_id &&
        row.guest_user_id &&
        user.id !== row.host_user_id &&
        user.id !== row.guest_user_id &&
        user.role !== 'admin'
      ) {
        throw httpError(403, 'Only participants of this match can update its state.');
      }
      const currentState = (() => {
        try {
          const parsed = JSON.parse(row.state_json || '{}');
          return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch {
          return {};
        }
      })();

      let mergedState =
        body.state && typeof body.state === 'object' && !Array.isArray(body.state)
          ? { ...body.state }
          : { ...currentState };

      // Atomic server-side patches eliminate client GET -> PATCH double roundtrips & race clobbers.
      if (body.statePatch && typeof body.statePatch === 'object' && !Array.isArray(body.statePatch)) {
        mergedState = { ...mergedState, ...body.statePatch };
      }
      if (
        (body.playerRole === 'host' || body.playerRole === 'guest') &&
        body.playerState !== undefined
      ) {
        const prevPlayers =
          mergedState.players && typeof mergedState.players === 'object' && !Array.isArray(mergedState.players)
            ? mergedState.players
            : {};
        mergedState = {
          ...mergedState,
          players: { ...prevPlayers, [body.playerRole]: body.playerState },
        };
      }
      if (body.lobbyPatch && typeof body.lobbyPatch === 'object' && !Array.isArray(body.lobbyPatch)) {
        const prevLobby =
          mergedState.lobby && typeof mergedState.lobby === 'object' && !Array.isArray(mergedState.lobby)
            ? mergedState.lobby
            : {};
        const nextLobby = { ...prevLobby, ...body.lobbyPatch };
        if (body.lobbyPatch.ready && typeof body.lobbyPatch.ready === 'object') {
          nextLobby.ready = {
            ...(prevLobby.ready && typeof prevLobby.ready === 'object' ? prevLobby.ready : {}),
            ...body.lobbyPatch.ready,
          };
        }
        if (body.lobbyPatch.setupLocked && typeof body.lobbyPatch.setupLocked === 'object') {
          nextLobby.setupLocked = {
            ...(prevLobby.setupLocked && typeof prevLobby.setupLocked === 'object' ? prevLobby.setupLocked : {}),
            ...body.lobbyPatch.setupLocked,
          };
        }
        mergedState = { ...mergedState, lobby: nextLobby };
      }
      if (body.commitsPatch && typeof body.commitsPatch === 'object' && !Array.isArray(body.commitsPatch)) {
        const prevCommits =
          mergedState.commits && typeof mergedState.commits === 'object' && !Array.isArray(mergedState.commits)
            ? mergedState.commits
            : {};
        mergedState = { ...mergedState, commits: { ...prevCommits, ...body.commitsPatch } };
      }

      const nextStateJson = JSON.stringify(mergedState);
      const nextStatus = body.status ?? row.status;
      const nextTurnUserId = body.turnUserId !== undefined ? (body.turnUserId ?? null) : row.turn_user_id;
      const nextWinnerUserId = body.winnerUserId !== undefined ? (body.winnerUserId ?? null) : row.winner_user_id;
      const updatedAt = nowIso();

      db.prepare(
        `UPDATE matches SET
           state_json = ?,
           turn_user_id = ?,
           status = ?,
           winner_user_id = ?,
           updated_at = ?
         WHERE id = ?`,
      ).run(nextStateJson, nextTurnUserId, nextStatus, nextWinnerUserId, updatedAt, matchId);

      const fresh = {
        id: row.id,
        gameId: row.game_id,
        hostUserId: row.host_user_id ?? null,
        hostUsername: row.host_username ?? 'unknown',
        guestUserId: row.guest_user_id ?? null,
        guestUsername: row.guest_username ?? null,
        status: nextStatus,
        state: mergedState,
        turnUserId: nextTurnUserId,
        winnerUserId: nextWinnerUserId,
        createdAt: normalizeTimestamp(row.created_at),
        updatedAt,
      };
      publishMatch(matchId, fresh, nextStatus !== row.status);
      sendJson(res, 200, { match: fresh });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  if (pathname === '/api/invites') {
    if (method === 'POST') {
      const user = optionalUser(req);
      const body = await readJson(req);
      const toUsernameRaw = body.toUsername ? normalizeUsername(body.toUsername) : null;
      let toUserId = null;
      if (toUsernameRaw) {
        const target = findProfileByUsername(toUsernameRaw);
        if (target && !(target.is_disabled === 1 || target.is_disabled === true)) toUserId = target.id;
      }
      const id = uid('inv');
      const now = nowIso();
      db.prepare(
        `INSERT INTO invites (id, game_id, from_user_id, from_username, to_user_id, to_username, kind, status, match_id, created_at, read_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)`,
      ).run(
        id,
        String(body.gameId || '').slice(0, 64),
        user?.id ?? null,
        user?.username ?? String(body.fromUsername || 'unknown').slice(0, 32),
        toUserId,
        toUsernameRaw,
        body.kind === 'link' ? 'link' : 'username',
        body.matchId ?? null,
        now,
      );
      const invite = mapInvite(db.prepare('SELECT * FROM invites WHERE id = ?').get(id));
      publishInvite(invite);
      sendJson(res, 201, { invite });
      return true;
    }
    if (method === 'GET') {
      const user = optionalUser(req);
      let rows;
      if (user?.id) {
        rows = db
          .prepare(
            `SELECT * FROM invites WHERE to_user_id = ? OR from_user_id = ? ORDER BY created_at DESC LIMIT 50`,
          )
          .all(user.id, user.id);
      } else {
        // Guests only receive public link-based invites; private username invites require sign-in.
        rows = db.prepare(`SELECT * FROM invites WHERE kind = 'link' ORDER BY created_at DESC LIMIT 50`).all();
      }
      void url;
      sendJson(res, 200, { invites: rows.map(mapInvite) });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  const inviteAction = pathname.match(/^\/api\/invites\/([^/]+)$/);
  if (inviteAction && method === 'PATCH') {
    const body = await readJson(req);
    const id = decodeURIComponent(inviteAction[1]);
    const row = db.prepare('SELECT * FROM invites WHERE id = ?').get(id);
    if (!row) throw httpError(404, 'Invite not found.');
    db.prepare(
      `UPDATE invites SET status = COALESCE(?, status), match_id = COALESCE(?, match_id), read_at = COALESCE(?, read_at) WHERE id = ?`,
    ).run(body.status ?? null, body.matchId ?? null, body.readAt ?? null, id);
    const invite = mapInvite(db.prepare('SELECT * FROM invites WHERE id = ?').get(id));
    publishInvite(invite);
    sendJson(res, 200, { invite });
    return true;
  }

  return false;
}

async function handleAdmin(req, res, pathname, method, url) {
  if (!pathname.startsWith('/api/admin/')) return false;

  if (pathname === '/api/admin/users') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const q = normalizeUsername(url.searchParams.get('q') || '');
    let rows;
    if (q) {
      rows = db
        .prepare(
          `SELECT * FROM users
           WHERE username_lower LIKE ? ESCAPE '\\' OR lower(coalesce(display_name, '')) LIKE ? ESCAPE '\\'
           ORDER BY created_at DESC LIMIT 300`,
        )
        .all(`%${escapeLike(q)}%`, `%${escapeLike(q)}%`);
    } else {
      rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 300').all();
    }
    sendJson(res, 200, { users: rows.map((row) => profileRowToClient(row)) });
    return true;
  }

  const userAction = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (userAction) {
    const admin = requireAdmin(req);
    const targetId = decodeURIComponent(userAction[1]);
    const target = findUserById(db, targetId);
    if (!target) throw httpError(404, 'User not found.');
    if (method === 'PATCH') {
      const body = await readJson(req);
      const updates = [];
      const values = [];
      if (typeof body.isDisabled === 'boolean') {
        if (targetId === admin.id && body.isDisabled) {
          throw httpError(400, 'You cannot disable your own admin account.');
        }
        updates.push('is_disabled = ?', 'disabled_at = ?', 'disabled_reason = ?');
        values.push(
          body.isDisabled ? 1 : 0,
          body.isDisabled ? nowIso() : null,
          body.isDisabled ? (typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : null) : null,
        );
      }
      if (body.role === 'user' || body.role === 'admin') {
        if (targetId === admin.id && body.role !== 'admin') {
          throw httpError(400, 'You cannot demote your own admin account.');
        }
        updates.push('role = ?');
        values.push(body.role);
      }
      if (updates.length === 0) throw httpError(400, 'Nothing to update.');
      values.push(nowIso(), targetId);
      db.prepare(`UPDATE users SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`).run(...values);
      if (body.isDisabled === true) {
        revokeAllUserSessions(db, targetId);
      }
      logAccess({
        user: admin,
        eventType:
          body.isDisabled === true
            ? 'admin_disable_user'
            : body.isDisabled === false
              ? 'admin_enable_user'
              : 'admin_set_role',
        req,
        metadata: { targetUserId: targetId, targetUsername: target.username },
      });
      const fresh = findUserById(db, targetId);
      sendJson(res, 200, { user: profileRowToClient(fresh) });
      return true;
    }
    if (method === 'DELETE') {
      if (targetId === admin.id) throw httpError(400, 'You cannot delete your own admin profile.');
      db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
      logAccess({
        user: admin,
        eventType: 'admin_delete_profile',
        req,
        metadata: { targetUserId: targetId, targetUsername: target.username },
      });
      sendJson(res, 200, { ok: true });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  if (pathname === '/api/admin/messages') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const rows = db
      .prepare('SELECT * FROM chat_messages ORDER BY created_at DESC LIMIT ?')
      .all(q ? 1500 : 200);
    let decrypted = rows.map((row) => {
      const mapped = mapChatMessage(row);
      return {
        id: mapped.id,
        senderId: mapped.fromUserId,
        senderUsername: mapped.fromUsername,
        recipientId: mapped.toUserId,
        recipientUsername: mapped.toUsername,
        body: mapped.body,
        createdAt: mapped.createdAt,
      };
    });
    if (q) {
      decrypted = decrypted
        .filter(
          (m) =>
            m.senderUsername.toLowerCase().includes(q) ||
            m.recipientUsername.toLowerCase().includes(q) ||
            m.body.toLowerCase().includes(q),
        )
        .slice(0, 200);
    }
    sendJson(res, 200, { messages: decrypted });
    return true;
  }

  const messageAction = pathname.match(/^\/api\/admin\/messages\/([^/]+)$/);
  if (messageAction) {
    const admin = requireAdmin(req);
    if (method !== 'DELETE') throw httpError(405, 'Method not allowed.');
    const id = decodeURIComponent(messageAction[1]);
    const row = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(id);
    if (!row) throw httpError(404, 'Message not found.');
    await deleteMessageAndOrphanAttachment(row);
    logAccess({
      user: admin,
      eventType: 'admin_delete_message',
      req,
      metadata: {
        messageId: id,
        senderUsername: row.sender_username,
        recipientUsername: row.recipient_username,
      },
    });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/reports') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const rows = db
      .prepare(
        `SELECT * FROM content_reports
         ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 200`,
      )
      .all();
    sendJson(res, 200, { reports: rows.map(mapContentReport) });
    return true;
  }

  const reportAction = pathname.match(/^\/api\/admin\/reports\/([^/]+)$/);
  if (reportAction) {
    const admin = requireAdmin(req);
    if (method !== 'PATCH') throw httpError(405, 'Method not allowed.');
    const id = decodeURIComponent(reportAction[1]);
    const existing = db.prepare('SELECT * FROM content_reports WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Report not found.');
    const body = await readJson(req);
    const nextStatus = body.status === 'dismissed' ? 'dismissed' : 'resolved';
    const note =
      typeof body.resolutionNote === 'string' && body.resolutionNote.trim()
        ? body.resolutionNote.trim().slice(0, 300)
        : null;

    if (body.deleteMessage === true && existing.message_id) {
      const msgRow = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(existing.message_id);
      if (msgRow) {
        await deleteMessageAndOrphanAttachment(msgRow);
      }
    }

    const now = nowIso();
    db.prepare(
      `UPDATE content_reports
       SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = ?
       WHERE id = ?`,
    ).run(nextStatus, note, admin.username, now, id);

    logAccess({
      user: admin,
      eventType: 'admin_resolve_report',
      req,
      metadata: {
        reportId: id,
        status: nextStatus,
        deletedMessage: body.deleteMessage === true,
      },
    });

    const fresh = db.prepare('SELECT * FROM content_reports WHERE id = ?').get(id);
    sendJson(res, 200, { report: mapContentReport(fresh) });
    return true;
  }

  if (pathname === '/api/admin/data-requests') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const rows = db
      .prepare(
        `SELECT * FROM data_requests
         ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 200`,
      )
      .all();
    sendJson(res, 200, { requests: rows.map(mapDataRequest) });
    return true;
  }

  const dataReqAction = pathname.match(/^\/api\/admin\/data-requests\/([^/]+)$/);
  if (dataReqAction) {
    const admin = requireAdmin(req);
    if (method !== 'PATCH') throw httpError(405, 'Method not allowed.');
    const id = decodeURIComponent(dataReqAction[1]);
    const existing = db.prepare('SELECT * FROM data_requests WHERE id = ?').get(id);
    if (!existing) throw httpError(404, 'Data request not found.');
    const body = await readJson(req);
    const nextStatus = body.status === 'rejected' ? 'rejected' : 'completed';
    const note =
      typeof body.adminNote === 'string' && body.adminNote.trim()
        ? body.adminNote.trim().slice(0, 300)
        : null;
    const now = nowIso();
    db.prepare(
      `UPDATE data_requests
       SET status = ?, admin_note = ?, handled_by = ?, handled_at = ?
       WHERE id = ?`,
    ).run(nextStatus, note, admin.username, now, id);

    logAccess({
      user: admin,
      eventType: 'admin_handle_data_request',
      req,
      metadata: { requestId: id, status: nextStatus, targetUsername: existing.username },
    });

    const fresh = db.prepare('SELECT * FROM data_requests WHERE id = ?').get(id);
    sendJson(res, 200, { request: mapDataRequest(fresh) });
    return true;
  }

  if (pathname === '/api/admin/logs') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const rows = db
      .prepare(
        `SELECT id, user_id, username, event_type, ip_address, retention_until, created_at
         FROM access_logs ORDER BY created_at DESC LIMIT 150`,
      )
      .all();
    sendJson(res, 200, {
      logs: rows.map((row) => ({
        id: row.id,
        userId: row.user_id ?? null,
        username: row.username ?? null,
        eventType: row.event_type,
        ipAddress: row.ip_address ?? null,
        retentionUntil: row.retention_until ? normalizeTimestamp(row.retention_until) : null,
        createdAt: normalizeTimestamp(row.created_at),
      })),
    });
    return true;
  }

  return false;
}

async function handlePresence(req, res, pathname, method) {
  if (pathname === '/api/presence/heartbeat') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const sessionUser = optionalUser(req);
    const body = await readJson(req);
    const tabId = String(body.tabId || uid('tab')).slice(0, 80);
    // Authoritatively bind identity to the verified session cookie so guests cannot impersonate users.
    const entry = {
      tabId,
      username: sessionUser ? sessionUser.username : null,
      displayName: sessionUser ? (sessionUser.display_name ?? null) : null,
      userId: sessionUser ? sessionUser.id : null,
      avatar:
        sessionUser && typeof sessionUser.avatar_url === 'string' && sessionUser.avatar_url.length <= 320
          ? sessionUser.avatar_url
          : null,
      route: typeof body.route === 'string' ? body.route.slice(0, 120) : '/',
      activity: typeof body.activity === 'string' ? body.activity.slice(0, 80) : 'In Hub',
      updatedAt: Date.now(),
    };
    presenceByTab.set(tabId, entry);
    publishPresence();
    sendJson(res, 200, presenceSnapshot());
    return true;
  }
  if (pathname === '/api/presence/leave') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const body = await readJson(req).catch(() => ({}));
    if (body.tabId) presenceByTab.delete(String(body.tabId).slice(0, 80));
    publishPresence();
    sendJson(res, 200, presenceSnapshot());
    return true;
  }
  if (pathname === '/api/presence') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    sendJson(res, 200, presenceSnapshot());
    return true;
  }
  return false;
}

const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

async function buildVoiceIceServers(user) {
  const iceServers = [...DEFAULT_STUN_SERVERS];
  let hasTurn = false;
  const ttlSeconds = Math.max(300, Math.min(86400, Number(process.env.TURN_TTL_SECONDS || 43200)));

  const turnUrls = String(process.env.TURN_URLS || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  if (turnUrls.length > 0) {
    const turnSecret = String(process.env.TURN_SECRET || '').trim();
    const staticUser = String(process.env.TURN_USERNAME || '').trim();
    const staticPass = String(process.env.TURN_CREDENTIAL || '').trim();

    if (turnSecret) {
      const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
      const username = `${expiry}:${user?.username || 'orz'}`;
      const credential = createHmac('sha1', turnSecret).update(username).digest('base64');
      iceServers.push({ urls: turnUrls, username, credential });
      hasTurn = true;
    } else if (staticUser && staticPass) {
      iceServers.push({ urls: turnUrls, username: staticUser, credential: staticPass });
      hasTurn = true;
    }
  }

  // Optional Cloudflare Calls TURN dynamic credential generation.
  const cfKeyId = String(process.env.CLOUDFLARE_TURN_TOKEN_ID || '').trim();
  const cfApiToken = String(process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (!hasTurn && cfKeyId && cfApiToken) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const cfRes = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfApiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: ttlSeconds }),
          signal: controller.signal,
        },
      );
      clearTimeout(timeout);
      if (cfRes.ok) {
        const data = await cfRes.json();
        const generated = Array.isArray(data?.iceServers)
          ? data.iceServers
          : data?.iceServers
            ? [data.iceServers]
            : [];
        if (generated.length > 0) {
          iceServers.push(...generated);
          hasTurn = true;
        }
      }
    } catch {
      // Fall back gracefully to STUN if Cloudflare TURN API is unreachable.
    }
  }

  return { iceServers, hasTurn, ttlSeconds };
}

async function handleVoice(req, res, pathname, method) {
  if (pathname !== '/api/voice/ice-servers') return false;
  if (method !== 'GET') throw httpError(405, 'Method not allowed.');
  const user = optionalUser(req);
  const ip = getClientIp(req) || 'unknown';
  enforceRateLimit(`voice-ice:${user?.id ?? ip}`, 30, 60 * 1000, 'Too many ICE config requests.');
  const config = await buildVoiceIceServers(user);
  sendJson(res, 200, config);
  return true;
}

async function handleRealtimePublish(req, res, pathname, method) {
  if (pathname !== '/realtime/publish') return false;
  if (method !== 'POST') throw httpError(405, 'Method not allowed.');
  const user = optionalUser(req);
  const ip = getClientIp(req) || 'unknown';
  enforceRateLimit(
    `rt-pub:${user?.id ?? ip}`,
    user ? 1200 : 600,
    60 * 1000,
    'Realtime relay rate limit exceeded.',
  );
  const body = await readJson(req);
  const topic = String(body.topic || '');
  const eventName = String(body.eventName || 'message').slice(0, 60);
  const check = canPublishTopic(topic, user);
  if (!check.allowed) {
    throw httpError(check.status || 403, check.message || 'Forbidden realtime topic.');
  }

  // Fishing: when several anglers hook the same fish, the server decides who
  // keeps it — first claim wins, everyone else just sees "this spot is busy".
  if (topic.startsWith('island:') && eventName === 'fight-start') {
    const islandId = topic.slice('island:'.length);
    const fishId = String(body.payload?.fishId ?? '');
    if (!fishId || fishId.length > 80) throw httpError(400, 'fight-start requires a fishId.');
    const claimer = user ? String(user.id) : `ip:${ip}`;
    const key = `${islandId}:${fishId}`;
    const now = Date.now();
    const existing = activeFights.get(key);
    if (existing && now - existing.at < FIGHT_CLAIM_TTL_MS) {
      hub.publish(topic, 'fight-result', { fishId, winner: existing.owner, accepted: existing.owner === claimer });
      sendJson(res, 202, { ok: true, accepted: existing.owner === claimer });
      return true;
    }
    activeFights.set(key, { owner: claimer, at: now });
    hub.publish(topic, 'fight-result', { fishId, winner: claimer, accepted: true });
    sendJson(res, 202, { ok: true, accepted: true });
    return true;
  }

  hub.publish(topic, eventName, body.payload ?? null);
  sendJson(res, 202, { ok: true });
  return true;
}

async function handleAccessLogs(req, res, pathname, method) {
  if (pathname !== '/api/access-logs') return false;
  if (method !== 'POST') throw httpError(405, 'Method not allowed.');
  const user = requireUser(req);
  const body = await readJson(req);
  const eventType = String(body.eventType || '').slice(0, 80);
  if (!eventType) throw httpError(400, 'eventType is required.');
  logAccess({
    user,
    eventType,
    req,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  });
  sendJson(res, 201, { ok: true });
  return true;
}

const maintenanceTimer = setInterval(() => {
  try {
    pruneExpiredSessions(db);
    cleanupPendingUploads();
    cleanupRateLimits();
    // Host-run fishing islands collapse when the host's tab stops heartbeating.
    for (const islandId of [...islands.keys()]) {
      if (islandId === COMMON_ISLAND_ID) continue;
      pruneIsland(islandId);
      if (!islandHostPresent(islandId)) {
        closeIsland(islandId, 'The host left the island.');
      }
    }
  } catch {
    // Periodic maintenance errors must not crash the server.
  }
}, 15 * 60 * 1000);
maintenanceTimer.unref?.();

// Faster sweep for host islands so members are kicked within ~25s of a closed tab.
const islandTicker = setInterval(() => {
  try {
    for (const islandId of [...islands.keys()]) {
      if (islandId === COMMON_ISLAND_ID) continue;
      pruneIsland(islandId);
      if (!islandHostPresent(islandId)) closeIsland(islandId, 'The host left the island.');
    }
    const cutoff = Date.now() - FIGHT_CLAIM_TTL_MS;
    for (const [key, entry] of [...activeFights.entries()]) {
      if (entry.at < cutoff) activeFights.delete(key);
    }
  } catch {
    // ignore
  }
}, 10 * 1000);
islandTicker.unref?.();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    if (pathname === '/healthz' || pathname === '/api/health') {
      sendJson(res, 200, { ok: true, service: 'orz-api', crypto: getCryptoStatus().algorithm });
      return;
    }

    if (pathname === '/realtime/publish') {
      await handleRealtimePublish(req, res, pathname, method);
      return;
    }

    if (pathname === '/realtime/stream') {
      if (method !== 'GET') throw httpError(405, 'Method not allowed.');
      const topics = url.searchParams.getAll('t').filter(Boolean);
      handleMultiplexSse(req, res, topics);
      return;
    }

    if (pathname.startsWith('/realtime/')) {
      if (method !== 'GET') throw httpError(405, 'Method not allowed.');
      const topic = decodeURIComponent(pathname.slice('/realtime/'.length));
      if (!topic) throw httpError(400, 'Realtime topic is required.');
      handleSse(req, res, topic);
      return;
    }

    if (
      (await handleAuth(req, res, pathname, method)) ||
      (await handleProfiles(req, res, pathname, method, url)) ||
      (await handleChat(req, res, pathname, method, url)) ||
      (await handleMultiplayer(req, res, pathname, method, url)) ||
      (await handleAdmin(req, res, pathname, method, url)) ||
      (await handlePresence(req, res, pathname, method)) ||
      (await handleVoice(req, res, pathname, method)) ||
      (await handleAccessLogs(req, res, pathname, method))
    ) {
      return;
    }

    throw httpError(404, 'Not found.');
  } catch (error) {
    if (!res.headersSent) sendError(res, error);
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  const cryptoInfo = getCryptoStatus();
  console.log(
    `orz-api listening on ${HOST}:${PORT} (db=${DATABASE_PATH}, encryption=${cryptoInfo.algorithm}:${cryptoInfo.keySource})`,
  );
});
