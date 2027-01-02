import { createServer } from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { appendFile, copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, rmdir, stat, statfs, unlink, writeFile } from 'node:fs/promises';
import { cpus, freemem, hostname, loadavg, tmpdir, totalmem, uptime } from 'node:os';

let lastCpuStatSample = null;
const cloudSyncJobs = new Map();
const CLOUD_SYNC_JOB_TTL_MS = 30 * 60 * 1000;

function pruneCloudSyncJobs() {
  const now = Date.now();
  for (const [id, job] of cloudSyncJobs.entries()) {
    if (job.status !== 'running' && job.finishedAt) {
      const finishedMs = Date.parse(job.finishedAt);
      if (Number.isFinite(finishedMs) && now - finishedMs > CLOUD_SYNC_JOB_TTL_MS) {
        cloudSyncJobs.delete(id);
      }
    }
  }
  if (cloudSyncJobs.size > 30) {
    const finished = Array.from(cloudSyncJobs.entries())
      .filter(([, j]) => j.status !== 'running')
      .sort((a, b) => a[1].startedAt.localeCompare(b[1].startedAt));
    while (cloudSyncJobs.size > 30 && finished.length > 0) {
      const [oldId] = finished.shift();
      cloudSyncJobs.delete(oldId);
    }
  }
}
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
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
  decryptReportSnapshot,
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

  // Only reject the whole multiplexed stream when zero requested topics are permitted.
  // When some topics are allowed and others are stale/denied, subscribe to `allowed`
  // so the client's `ready` handler can notify denied listeners without breaking
  // active presence/chat/voice subscriptions on the shared connection.
  if (uniqueTopics.length > 0 && allowed.length === 0) {
    throw httpError(
      user ? 403 : 401,
      user
        ? 'Requested realtime topic(s) are forbidden.'
        : 'Sign in required for the requested realtime topic(s).',
    );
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

  if (pathname === '/api/cloud/quota') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    // New accounts start at 0 GB; a specific amount is granted by an admin.
    const user = optionalUser(req);
    const quotaGb =
      user && typeof user.storage_quota_gb === 'number' && Number.isFinite(user.storage_quota_gb)
        ? Math.max(0, user.storage_quota_gb)
        : 0;
    sendJson(res, 200, { quotaGb, usedGb: user ? cloudUsedGb(user.id) : 0 });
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
            `UPDATE fishing_profiles SET bait_id = ?, bait_stock = CASE WHEN bait_id = ? THEN bait_stock + ? ELSE ? END WHERE user_id = ?`,
          ).run(baitId, baitId, pack.casts, pack.casts, myId);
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
        const isColor = key === 'skin' || key === 'hairColor' || key === 'shirt' || key === 'pants';
        const maxVal = isColor ? 0xffffff : 99;
        if (Number.isFinite(v) && v >= 0 && v <= maxVal) clean[key] = Math.round(v);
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

// ── Cloud workspace (files, folders, roots, shares) ───────────────────────
// Text documents (.tex/.md) live in the DB `content` column; uploaded
// binaries live on disk under the admin-chosen root path. Folder/file names
// are DB-only metadata (never touched as filesystem paths), so there is no
// directory-traversal surface — on-disk paths are built from server ids.

const CLOUD_TEXT_MAX_BYTES = 2 * 1024 * 1024;
const CLOUD_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
const CLOUD_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;
const SHARE_TOKEN_RE = /^[a-zA-Z0-9_-]{16,80}$/;
const CLOUD_LATEX_ENGINES = new Set(['pdflatex', 'xelatex']);
const CLOUD_LATEX_TIMEOUT_MS = 60_000;
const CLOUD_LATEX_LOG_MAX_CHARS = 20_000;

function cloudTextBytes(text) {
  return Buffer.byteLength(text ?? '', 'utf8');
}

const agentBytesCache = new Map();

function defaultCloudRootRow() {
  return (
    db.prepare("SELECT * FROM cloud_roots WHERE key = 'home' AND enabled = 1").get() ||
    db.prepare('SELECT * FROM cloud_roots WHERE enabled = 1 ORDER BY created_at ASC LIMIT 1').get() ||
    null
  );
}

function agentBaseDirForUser(userId) {
  const root = defaultCloudRootRow();
  if (!root) return null;
  return join(root.path, userId, '_agent');
}

function measureDirBytesSync(dirPath, maxEntries = 40_000) {
  if (!dirPath || !existsSync(dirPath)) return 0;
  let total = 0;
  let visited = 0;
  const stack = [dirPath];
  while (stack.length > 0 && visited < maxEntries) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      visited += 1;
      if (visited > maxEntries) break;
      const full = join(cur, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile()) {
        try {
          total += lstatSync(full).size;
        } catch {
          // Ignore raced/deleted files.
        }
      }
    }
  }
  return total;
}

function invalidateAgentBytesCache(userId) {
  agentBytesCache.delete(userId);
}

function agentSandboxBytes(userId) {
  const cached = agentBytesCache.get(userId);
  if (cached && Date.now() - cached.at < 5000) return cached.bytes;
  const base = agentBaseDirForUser(userId);
  const bytes = base ? measureDirBytesSync(base) : 0;
  agentBytesCache.set(userId, { bytes, at: Date.now() });
  return bytes;
}

function cloudUsedBytes(userId) {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(size_bytes), 0) + COALESCE(SUM(CASE WHEN content IS NOT NULL THEN LENGTH(CAST(content AS BLOB)) ELSE 0 END), 0) AS used
       FROM cloud_files WHERE user_id = ?`,
    )
    .get(userId);
  return (Number(row?.used) || 0) + agentSandboxBytes(userId);
}

function cloudUsedGb(userId) {
  return cloudUsedBytes(userId) / 1024 ** 3;
}

function cloudQuotaBytes(user) {
  const gb = Number(user?.storage_quota_gb);
  return Number.isFinite(gb) && gb > 0 ? gb * 1024 ** 3 : 0;
}

function assertCloudQuota(userId, user, additionalBytes) {
  const used = cloudUsedBytes(userId);
  if (used + additionalBytes > cloudQuotaBytes(user)) {
    throw httpError(413, 'Exceeds storage quota. Ask an admin for more GB.');
  }
}

function cloudRootByKey(key) {
  return db.prepare('SELECT * FROM cloud_roots WHERE key = ?').get(key);
}

function requireCloudRoot(key) {
  if (typeof key !== 'string' || !key) throw httpError(400, 'A storage disk (root) is required.');
  const row = cloudRootByKey(key);
  if (!row || row.enabled !== 1) throw httpError(400, 'This disk is not available.');
  return row;
}

function cloudFileKind(name) {
  const ext = String(name || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'tex') return 'tex';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'].includes(ext)) return 'image';
  return 'other';
}

function sanitizeCloudName(raw, fallback) {
  const cleaned = String(raw || '')
    .replace(/[\\/<>:"|?*\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

function loadUserShareMaps(userId) {
  const rows = db
    .prepare(
      `SELECT folder_id, file_id, token, permission FROM cloud_shares
       WHERE created_by = ? AND revoked_at IS NULL
       ORDER BY created_at DESC`,
    )
    .all(userId);
  const folderShares = new Map();
  const fileShares = new Map();
  for (const s of rows) {
    if (s.folder_id && !folderShares.has(s.folder_id)) {
      folderShares.set(s.folder_id, { token: s.token, permission: s.permission });
    }
    if (s.file_id && !fileShares.has(s.file_id)) {
      fileShares.set(s.file_id, { token: s.token, permission: s.permission });
    }
  }
  return { folderShares, fileShares };
}

function mapCloudFolder(row, shareMap) {
  const share = shareMap
    ? shareMap.get(row.id) ?? null
    : (() => {
        const s = db
          .prepare(
            `SELECT token, permission FROM cloud_shares WHERE revoked_at IS NULL AND folder_id = ?
             ORDER BY created_at DESC LIMIT 1`,
          )
          .get(row.id);
        return s ? { token: s.token, permission: s.permission } : null;
      })();
  return {
    id: row.id,
    rootKey: row.root_key,
    parentId: row.parent_id ?? null,
    name: row.name,
    template: row.template ?? null,
    createdAt: normalizeTimestamp(row.created_at),
    share,
  };
}

function mapCloudFile(row, { includeContent = false, shareMap } = {}) {
  const share = shareMap
    ? shareMap.get(row.id) ?? null
    : (() => {
        const s = db
          .prepare(
            `SELECT token, permission FROM cloud_shares WHERE revoked_at IS NULL AND file_id = ?
             ORDER BY created_at DESC LIMIT 1`,
          )
          .get(row.id);
        return s ? { token: s.token, permission: s.permission } : null;
      })();
  const mapped = {
    id: row.id,
    folderId: row.folder_id ?? null,
    rootKey: row.root_key,
    name: row.name,
    kind: row.kind,
    source: row.source,
    sizeBytes: Number(row.size_bytes) || (row.content != null ? cloudTextBytes(row.content) : 0),
    createdAt: normalizeTimestamp(row.created_at),
    updatedAt: normalizeTimestamp(row.updated_at),
    share,
  };
  if (includeContent) mapped.content = row.content ?? null;
  return mapped;
}

const CLOUD_TRASH_TTL_DAYS = 30;

function cloudFolderDescendants(userId, folderId, { activeOnly = false } = {}) {
  const rows = db
    .prepare(
      activeOnly
        ? 'SELECT id, parent_id FROM cloud_folders WHERE user_id = ? AND deleted_at IS NULL'
        : 'SELECT id, parent_id FROM cloud_folders WHERE user_id = ?',
    )
    .all(userId);
  const childrenByParent = new Map();
  for (const row of rows) {
    if (!row.parent_id) continue;
    let list = childrenByParent.get(row.parent_id);
    if (!list) {
      list = [];
      childrenByParent.set(row.parent_id, list);
    }
    list.push(row.id);
  }
  const out = new Set([folderId]);
  const queue = [folderId];
  while (queue.length > 0) {
    const current = queue.shift();
    const children = childrenByParent.get(current);
    if (!children) continue;
    for (const childId of children) {
      if (!out.has(childId)) {
        out.add(childId);
        queue.push(childId);
      }
    }
  }
  return out;
}

async function permanentlyDeleteCloudFile(userId, file) {
  const rootRow = cloudRootByKey(file.root_key);
  if (rootRow) {
    if (file.storage_path) await unlink(cloudBinaryPath(rootRow, userId, file.id)).catch(() => undefined);
    if (file.kind === 'tex') await cleanupLatexCache(rootRow, userId, file.id);
  }
  db.prepare('DELETE FROM cloud_shares WHERE file_id = ?').run(file.id);
  db.prepare('DELETE FROM cloud_files WHERE id = ?').run(file.id);
}

async function permanentlyDeleteCloudFolder(userId, folderId) {
  const doomed = cloudFolderDescendants(userId, folderId);
  const fileRows = db
    .prepare('SELECT * FROM cloud_files WHERE user_id = ?')
    .all(userId)
    .filter((f) => f.folder_id && doomed.has(f.folder_id));
  for (const f of fileRows) {
    const rootRow = cloudRootByKey(f.root_key);
    if (rootRow) {
      if (f.storage_path) await unlink(cloudBinaryPath(rootRow, userId, f.id)).catch(() => undefined);
      if (f.kind === 'tex') await cleanupLatexCache(rootRow, userId, f.id);
    }
  }
  db.exec('BEGIN');
  try {
    const delFiles = db.prepare('DELETE FROM cloud_files WHERE id = ?');
    const delFileShares = db.prepare('DELETE FROM cloud_shares WHERE file_id = ?');
    for (const f of fileRows) {
      delFileShares.run(f.id);
      delFiles.run(f.id);
    }
    const delFolderShares = db.prepare('DELETE FROM cloud_shares WHERE folder_id = ?');
    const delFolder = db.prepare('DELETE FROM cloud_folders WHERE id = ?');
    for (const fid of doomed) {
      delFolderShares.run(fid);
      delFolder.run(fid);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { deletedFiles: fileRows.length, deletedFolders: doomed.size };
}

function softDeleteCloudFile(fileId) {
  const at = nowIso();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE cloud_files SET deleted_at = ? WHERE id = ?').run(at, fileId);
    db.prepare('UPDATE cloud_shares SET revoked_at = ? WHERE file_id = ? AND revoked_at IS NULL').run(at, fileId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function softDeleteCloudFolder(userId, folderId) {
  const at = nowIso();
  const doomed = cloudFolderDescendants(userId, folderId);
  const fileIds = db
    .prepare('SELECT id, folder_id FROM cloud_files WHERE user_id = ? AND deleted_at IS NULL')
    .all(userId)
    .filter((f) => f.folder_id && doomed.has(f.folder_id))
    .map((f) => f.id);
  db.exec('BEGIN');
  try {
    const trashFolder = db.prepare('UPDATE cloud_folders SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');
    const revokeFolderShare = db.prepare('UPDATE cloud_shares SET revoked_at = ? WHERE folder_id = ? AND revoked_at IS NULL');
    for (const fid of doomed) {
      trashFolder.run(at, fid);
      revokeFolderShare.run(at, fid);
    }
    const trashFile = db.prepare('UPDATE cloud_files SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');
    const revokeFileShare = db.prepare('UPDATE cloud_shares SET revoked_at = ? WHERE file_id = ? AND revoked_at IS NULL');
    for (const fileId of fileIds) {
      trashFile.run(at, fileId);
      revokeFileShare.run(at, fileId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function countUserTrashItems(userId) {
  const trashedFolderIds = new Set(
    db
      .prepare('SELECT id FROM cloud_folders WHERE user_id = ? AND deleted_at IS NOT NULL')
      .all(userId)
      .map((r) => r.id),
  );
  const topFolders = db
    .prepare('SELECT id, parent_id FROM cloud_folders WHERE user_id = ? AND deleted_at IS NOT NULL')
    .all(userId)
    .filter((f) => !f.parent_id || !trashedFolderIds.has(f.parent_id)).length;
  const topFiles = db
    .prepare('SELECT id, folder_id FROM cloud_files WHERE user_id = ? AND deleted_at IS NOT NULL')
    .all(userId)
    .filter((f) => !f.folder_id || !trashedFolderIds.has(f.folder_id)).length;
  return topFolders + topFiles;
}

function cloudOriginalPathFor(folderById, rootKey, folderId) {
  const mount = rootKey === 'home' || rootKey === 'root' ? '/root' : `/${rootKey}`;
  if (!folderId) return mount;
  const parts = [];
  const seen = new Set();
  let cur = folderId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const row = folderById.get(cur);
    if (!row) break;
    parts.unshift(row.name);
    cur = row.parent_id ?? null;
  }
  return parts.length > 0 ? `${mount}/${parts.join('/')}` : mount;
}

function nextRestoredFileName(userId, rootKey, folderId, baseName) {
  const existingNames = new Set(
    db
      .prepare(
        `SELECT lower(name) AS lname FROM cloud_files
         WHERE user_id = ? AND root_key = ? AND deleted_at IS NULL
           AND ${folderId ? 'folder_id = ?' : 'folder_id IS NULL'}`,
      )
      .all(...(folderId ? [userId, rootKey, folderId] : [userId, rootKey]))
      .map((r) => r.lname),
  );
  if (!existingNames.has(baseName.toLowerCase())) return baseName;
  const dot = baseName.lastIndexOf('.');
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const ext = dot > 0 ? baseName.slice(dot) : '';
  let candidate = `${stem} (restored)${ext}`;
  let idx = 2;
  while (existingNames.has(candidate.toLowerCase())) {
    candidate = `${stem} (restored ${idx})${ext}`;
    idx += 1;
  }
  return candidate;
}

async function pruneExpiredCloudTrash() {
  const cutoff = new Date(Date.now() - CLOUD_TRASH_TTL_DAYS * 86400 * 1000).toISOString();
  const expiredFolders = db
    .prepare('SELECT id, user_id FROM cloud_folders WHERE deleted_at IS NOT NULL AND deleted_at <= ?')
    .all(cutoff);
  for (const row of expiredFolders) {
    const stillExists = db.prepare('SELECT id FROM cloud_folders WHERE id = ?').get(row.id);
    if (stillExists) await permanentlyDeleteCloudFolder(row.user_id, row.id);
  }
  const expiredFiles = db
    .prepare('SELECT * FROM cloud_files WHERE deleted_at IS NOT NULL AND deleted_at <= ?')
    .all(cutoff);
  for (const file of expiredFiles) {
    await permanentlyDeleteCloudFile(file.user_id, file);
  }
}

function assertShareInScope(share, fileId) {
  if (share.file_id) {
    if (share.file_id !== fileId) return false;
    const f = db.prepare('SELECT id FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(fileId);
    return Boolean(f);
  }
  if (!share.folder_id) return false;
  const file = db.prepare('SELECT folder_id FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(fileId);
  if (!file || !file.folder_id) return false;
  const folder = db.prepare('SELECT user_id FROM cloud_folders WHERE id = ? AND deleted_at IS NULL').get(share.folder_id);
  if (!folder?.user_id) return false;
  return cloudFolderDescendants(folder.user_id, share.folder_id, { activeOnly: true }).has(file.folder_id);
}

function cloudBinaryPath(rootRow, userId, fileId) {
  return join(rootRow.path, userId, fileId);
}

function cloudLatexCachePath(rootRow, userId, fileId, engine) {
  return join(rootRow.path, userId, `${fileId}.${engine}.pdf`);
}

async function cleanupLatexCache(rootRow, userId, fileId) {
  if (!rootRow) return;
  const dir = join(rootRow.path, userId);
  await Promise.all([
    unlink(join(dir, `${fileId}.pdf`)).catch(() => undefined),
    unlink(join(dir, `${fileId}.pdflatex.pdf`)).catch(() => undefined),
    unlink(join(dir, `${fileId}.xelatex.pdf`)).catch(() => undefined),
  ]);
}

function runCloudProcess(command, args, cwd) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(command, args, {
      cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        // Keep TeX from writing into the user's HOME and cap its chatter.
        HOME: cwd,
        max_print_line: '1000',
      },
    });
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        resolve({ code: -1, stdout, stderr, timedOut: true });
      }
    }, CLOUD_LATEX_TIMEOUT_MS);
    const append = (current, chunk) => {
      const next = current + chunk.toString('utf8');
      return next.length > 200_000 ? next.slice(-200_000) : next;
    };
    child.stdout.on('data', (chunk) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}\n${error.message}`, timedOut: false });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, timedOut: false });
    });
  });
}

const TEX_AUX_EXTENSIONS = new Set([
  '.aux',
  '.log',
  '.out',
  '.toc',
  '.nav',
  '.snm',
  '.bbl',
  '.blg',
  '.fls',
  '.fdb_latexmk',
  '.synctex',
  '.vrb',
]);
const TEX_GRAPHIC_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.eps',
  '.bmp',
  '.ps',
  '.mps',
  '.jp2',
  '.ai',
];
const TEX_MAX_ASSET_BYTES = 25 * 1024 * 1024;

function safeCloudLatexName(name, fallback = 'main.tex') {
  const cleaned = sanitizeCloudName(name, fallback).replace(/[^A-Za-z0-9._-]/g, '_');
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback;
}

function normalizeLatexAssetKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function hintForLatexError(message) {
  const m = String(message ?? '');
  if (/File `([^']+)' not found|File '([^']+)' not found/i.test(m)) {
    return 'Kiểm tra lại tên file hoặc upload ảnh/file vào cùng thư mục dự án (hoặc xóa lệnh \\includegraphics nếu không dùng ảnh).';
  }
  if (/Undefined control sequence/i.test(m)) {
    return 'Lệnh LaTeX bị sai chính tả hoặc thiếu \\usepackage{...} ở phần khai báo preamble.';
  }
  if (/fontspec Error|cannot be found|not loadable/i.test(m)) {
    return 'Font chưa được cài trên máy chủ. Nên dùng DejaVu Sans, DejaVu Serif hoặc DejaVu Sans Mono.';
  }
  if (/Missing \$ inserted/i.test(m)) {
    return 'Có ký tự đặc biệt (_, ^, &, %) ngoài chế độ toán. Hãy escape (\\_, \\%, \\&) hoặc bọc trong $...$.';
  }
  if (/Unicode character/i.test(m)) {
    return 'Ký tự Unicode chưa được hỗ trợ ở pdflatex. Hãy chuyển sang engine xelatex hoặc thêm \\usepackage[utf8]{inputenc}\\usepackage[T5]{fontenc}.';
  }
  if (/ended by \\end\{|Emergency stop|Runaway argument|Missing \} inserted|Too many \}/i.test(m)) {
    return 'Kiểm tra lại cặp \\begin{...} / \\end{...} hoặc các dấu ngoặc nhọn { } bị thiếu/thừa.';
  }
  return undefined;
}

function extractLatexDiagnostics(logText) {
  const lines = String(logText ?? '').replace(/\r\n?/g, '\n').split('\n');
  const results = [];
  const seen = new Set();

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw.startsWith('! ')) continue;
    const message = raw.slice(2).trim();
    let lineNum = null;
    let context = undefined;

    for (let j = i + 1; j < Math.min(lines.length, i + 14); j += 1) {
      const next = lines[j];
      const lineMatch = /^l\.(\d+)\s?(.*)$/.exec(next);
      if (lineMatch) {
        lineNum = Number(lineMatch[1]);
        const snippet = lineMatch[2].trim();
        if (snippet) context = snippet.slice(0, 160);
        break;
      }
      if (next.trim().startsWith('! ')) break;
    }

    const dedupeKey = `${lineNum ?? ''}|${message}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const hint = hintForLatexError(message);
    results.push({
      line: lineNum,
      message,
      ...(context ? { context } : {}),
      ...(hint ? { hint } : {}),
    });
    if (results.length >= 8) break;
  }

  return results;
}

function buildLatexAssetIndex() {
  const exactPaths = new Set();
  const lowerPathMap = new Map();
  const lowerBaseMap = new Map();
  const lowerStemMap = new Map();
  const normBaseMap = new Map();
  const normStemMap = new Map();
  const svgMap = new Map();

  const register = (relPath) => {
    const posix = String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
    if (!posix) return;
    const lowerRel = posix.toLowerCase();
    const base = basename(posix);
    const lowerBase = base.toLowerCase();
    const ext = extname(lowerBase);
    const stem = ext ? lowerBase.slice(0, -ext.length) : lowerBase;
    const normBase = normalizeLatexAssetKey(base);
    const normStem = normalizeLatexAssetKey(stem);

    if (ext === '.svg') {
      if (!svgMap.has(lowerRel)) svgMap.set(lowerRel, posix);
      if (!svgMap.has(lowerBase)) svgMap.set(lowerBase, posix);
      if (!svgMap.has(stem)) svgMap.set(stem, posix);
      if (!svgMap.has(normStem)) svgMap.set(normStem, posix);
      return;
    }

    exactPaths.add(posix);
    if (!lowerPathMap.has(lowerRel)) lowerPathMap.set(lowerRel, posix);
    if (!lowerBaseMap.has(lowerBase)) lowerBaseMap.set(lowerBase, posix);
    if (!lowerStemMap.has(stem)) lowerStemMap.set(stem, posix);
    if (!normBaseMap.has(normBase)) normBaseMap.set(normBase, posix);
    if (!normStemMap.has(normStem)) normStemMap.set(normStem, posix);
  };

  const resolveImage = (rawTarget) => {
    const cleaned = String(rawTarget ?? '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/)+/, '');
    if (!cleaned) return null;

    const tryDirect = (candidate) => {
      if (exactPaths.has(candidate)) return candidate;
      const lower = lowerPathMap.get(candidate.toLowerCase());
      return lower ?? null;
    };

    const direct = tryDirect(cleaned);
    if (direct) return { rel: direct, isSvg: false };

    const targetExt = extname(cleaned).toLowerCase();
    if (!targetExt) {
      for (const ext of TEX_GRAPHIC_EXTENSIONS) {
        const hit = tryDirect(`${cleaned}${ext}`);
        if (hit) return { rel: hit, isSvg: false };
      }
    }

    const base = basename(cleaned);
    const lowerBase = base.toLowerCase();
    const baseHit = lowerBaseMap.get(lowerBase);
    if (baseHit) return { rel: baseHit, isSvg: false };

    if (!targetExt) {
      for (const ext of TEX_GRAPHIC_EXTENSIONS) {
        const hit = lowerBaseMap.get(`${lowerBase}${ext}`);
        if (hit) return { rel: hit, isSvg: false };
      }
    }

    const stem = targetExt ? lowerBase.slice(0, -targetExt.length) : lowerBase;
    const stemHit = lowerStemMap.get(stem);
    if (stemHit) return { rel: stemHit, isSvg: false };

    const normBaseHit = normBaseMap.get(normalizeLatexAssetKey(base));
    if (normBaseHit) return { rel: normBaseHit, isSvg: false };

    const normStemHit = normStemMap.get(normalizeLatexAssetKey(stem));
    if (normStemHit) return { rel: normStemHit, isSvg: false };

    const svgHit =
      svgMap.get(cleaned.toLowerCase()) ??
      svgMap.get(lowerBase) ??
      svgMap.get(stem) ??
      svgMap.get(normalizeLatexAssetKey(stem));
    if (svgHit) return { rel: svgHit, isSvg: true };

    return null;
  };

  return { register, resolveImage };
}

function buildFolderRelPathMap(userId, rootFolderId) {
  const relMap = new Map();
  relMap.set(rootFolderId, '');
  const descendants = cloudFolderDescendants(userId, rootFolderId);
  const rows = db
    .prepare('SELECT id, parent_id, name FROM cloud_folders WHERE user_id = ?')
    .all(userId)
    .filter((r) => descendants.has(r.id));
  const byId = new Map(rows.map((r) => [r.id, r]));

  for (const id of descendants) {
    if (id === rootFolderId) continue;
    const parts = [];
    const seen = new Set();
    let cursor = byId.get(id);
    while (cursor && cursor.id !== rootFolderId && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      parts.unshift(safeCloudLatexName(cursor.name, cursor.id));
      cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined;
    }
    relMap.set(id, parts.join('/'));
  }
  return relMap;
}

function protectLatexVerbatimAndComments(source) {
  const stash = [];
  const put = (value) => {
    const token = `\uE010${stash.length}\uE011`;
    stash.push(value);
    return token;
  };

  let s = String(source ?? '').replace(
    /\\begin\{(verbatim|Verbatim|lstlisting|minted)\}[\s\S]*?\\end\{\1\}/g,
    (m) => put(m),
  );

  // Protect unescaped % comments per line so commented-out \includegraphics are untouched.
  s = s
    .split('\n')
    .map((line) => {
      for (let i = 0; i < line.length; i += 1) {
        if (line[i] === '%') {
          let slashes = 0;
          for (let j = i - 1; j >= 0 && line[j] === '\\'; j -= 1) slashes += 1;
          if (slashes % 2 === 0) {
            return line.slice(0, i) + put(line.slice(i));
          }
        }
      }
      return line;
    })
    .join('\n');

  const restore = (text) =>
    String(text).replace(/\uE010(\d+)\uE011/g, (m, i) => stash[Number(i)] ?? m);

  return { masked: s, restore };
}

function makeMissingImageBox(label, kind = 'Missing image') {
  return `{\\setlength{\\fboxsep}{8pt}\\fbox{\\parbox{0.72\\linewidth}{\\centering\\footnotesize\\ttfamily [${kind}: ${escapeLatexText(label)}]}}}`;
}

function findMissingGraphicsInSource(source, assetIndex) {
  const { masked } = protectLatexVerbatimAndComments(source);
  const missing = [];
  const seen = new Set();
  const re = /\\includegraphics\*?(?:\[[^\]]*\])?\{([^}]+)\}/g;
  let match;
  while ((match = re.exec(masked)) !== null) {
    const rawTarget = match[1].trim();
    if (!rawTarget || rawTarget.includes('\\')) continue;
    if (/^https?:\/\//i.test(rawTarget) && !/\/api\/cloud\/files\/[A-Za-z0-9_-]+\/raw/i.test(rawTarget)) {
      continue;
    }
    const resolved = assetIndex.resolveImage(rawTarget);
    if (!resolved) {
      if (!seen.has(rawTarget)) {
        seen.add(rawTarget);
        missing.push(rawTarget);
      }
    } else if (resolved.isSvg) {
      if (!seen.has(rawTarget)) {
        seen.add(rawTarget);
        missing.push(`${rawTarget} (SVG không được TeX hỗ trợ)`);
      }
    }
  }
  return missing;
}

async function preprocessLatexSource(content, ctx) {
  const { userId, workdir, assetIndex, addWarning, materializedIds } = ctx;
  const { masked, restore } = protectLatexVerbatimAndComments(content);

  const materializeById = async (fileId) => {
    if (materializedIds.has(fileId)) return materializedIds.get(fileId);
    const row = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND user_id = ?').get(fileId, userId);
    if (!row) return null;
    const destName = safeCloudLatexName(row.name, row.id);
    const destPath = join(workdir, destName);
    if (row.content != null) {
      mkdirSync(dirname(destPath), { recursive: true });
      await writeFile(destPath, row.content, 'utf8');
      assetIndex.register(destName);
      materializedIds.set(fileId, destName);
      return destName;
    }
    const rootRow = cloudRootByKey(row.root_key);
    if (!rootRow) return null;
    const srcPath = cloudBinaryPath(rootRow, row.user_id, row.id);
    if (!existsSync(srcPath)) return null;
    const st = await stat(srcPath).catch(() => null);
    if (!st || st.size > TEX_MAX_ASSET_BYTES) return null;
    mkdirSync(dirname(destPath), { recursive: true });
    await copyFile(srcPath, destPath).catch(() => undefined);
    assetIndex.register(destName);
    materializedIds.set(fileId, destName);
    return destName;
  };

  // Resolve Cloud raw URLs inside \input, \include, \bibliography, \includegraphics
  let s = masked;
  const urlMatches = [];
  const cmdUrlRe =
    /\\(includegraphics\*?|input|include|bibliography)((?:\[[^\]]*\])?)\{([^}]*\/api\/cloud\/files\/([A-Za-z0-9_-]+)\/raw[^}]*)\}/g;
  let m;
  while ((m = cmdUrlRe.exec(s)) !== null) {
    urlMatches.push({ full: m[0], cmd: m[1], opts: m[2] ?? '', fileId: m[4] });
  }
  for (const hit of urlMatches) {
    const localName = await materializeById(hit.fileId);
    if (localName) {
      s = s.replace(hit.full, `\\${hit.cmd}${hit.opts}{${localName}}`);
    }
  }

  // Rewrite or replace \includegraphics targets
  s = s.replace(/\\includegraphics\*?(?:\[[^\]]*\])?\{([^}]+)\}/g, (full, rawTarget) => {
    const target = String(rawTarget).trim();
    if (!target || target.includes('\\')) return full;
    if (/^https?:\/\//i.test(target)) {
      addWarning(
        `Ảnh từ URL ngoài "${target}" không được TeX tải trực tiếp — đã thay tạm bằng khung giữ chỗ.`,
      );
      return makeMissingImageBox(target, 'External image');
    }
    const resolved = assetIndex.resolveImage(target);
    if (!resolved) {
      addWarning(
        `Thiếu ảnh "${target}" — đã thay tạm bằng khung giữ chỗ. Hãy upload ảnh vào thư mục dự án hoặc xóa/sửa lệnh \\includegraphics.`,
      );
      return makeMissingImageBox(target, 'Missing image');
    }
    if (resolved.isSvg) {
      addWarning(
        `Ảnh "${target}" ở định dạng SVG không được TeX hỗ trợ trực tiếp — đã thay tạm bằng khung giữ chỗ. Hãy dùng PNG/JPG/PDF.`,
      );
      return makeMissingImageBox(target, 'SVG not supported');
    }
    return full.replace(`{${rawTarget}}`, `{${resolved.rel}}`);
  });

  return restore(s);
}

function hasFontspecWithoutGuard(source) {
  const { masked } = protectLatexVerbatimAndComments(source);
  const usesFontspec =
    /\\usepackage(?:\[[^\]]*\])?\{[^}]*\b(?:fontspec|xeCJK|polyglossia)\b[^}]*\}|\\(?:setmainfont|setsansfont|setmonofont)\b/.test(
      masked,
    );
  if (!usesFontspec) return false;
  const hasGuard = /\\if(?:PDFTeX|pdfTeX|xetex|XeTeX|luatex|LuaTeX)\b/.test(masked);
  return !hasGuard;
}

function hasT5FontencWithoutFontspec(source) {
  const { masked } = protectLatexVerbatimAndComments(source);
  const hasT5 = /\\usepackage\[[^\]]*\bT5\b[^\]]*\]\{fontenc\}/.test(masked);
  const hasFontspec = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bfontspec\b[^}]*\}/.test(masked);
  return hasT5 && !hasFontspec;
}

function substituteUnavailableFonts(source) {
  const SAFE_FONT_RE = /^(?:DejaVu|Liberation|Latin Modern|lmr|lmss|lmtt|FreeSerif|FreeSans|FreeMono)/i;
  const replaced = new Set();
  const { masked, restore } = protectLatexVerbatimAndComments(source);

  const replaceFontArg = (src, cmdRegex, fallbackFont) =>
    src.replace(cmdRegex, (full, prefix, opts, fontName) => {
      const trimmed = String(fontName ?? '').trim();
      if (!trimmed || trimmed.includes('\\') || SAFE_FONT_RE.test(trimmed)) return full;
      replaced.add(`${trimmed} → ${fallbackFont}`);
      return `${prefix}${opts ?? ''}{${fallbackFont}}`;
    });

  let s = masked;
  s = replaceFontArg(s, /(\\setmainfont)(\s*(?:\[[^\]]*\])?\s*)\{([^}]+)\}/g, 'DejaVu Serif');
  s = replaceFontArg(s, /(\\setsansfont)(\s*(?:\[[^\]]*\])?\s*)\{([^}]+)\}/g, 'DejaVu Sans');
  s = replaceFontArg(s, /(\\setmonofont)(\s*(?:\[[^\]]*\])?\s*)\{([^}]+)\}/g, 'DejaVu Sans Mono');
  s = replaceFontArg(s, /(\\fontspec)(\s*(?:\[[^\]]*\])?\s*)\{([^}]+)\}/g, 'DejaVu Sans');
  s = replaceFontArg(
    s,
    /(\\newfontfamily\s*\\[A-Za-z@]+)(\s*(?:\[[^\]]*\])?\s*)\{([^}]+)\}/g,
    'DejaVu Sans',
  );

  return { source: restore(s), replaced: Array.from(replaced) };
}

function convertPdflatexPreambleToXelatex(source) {
  const { masked, restore } = protectLatexVerbatimAndComments(source);
  let s = masked;
  s = s.replace(/\\usepackage(?:\[[^\]]*\])?\{inputenc\}\s*\n?/g, '');
  s = s.replace(/\\usepackage\[[^\]]*\bT5\b[^\]]*\]\{fontenc\}\s*\n?/g, '');
  if (!/\\usepackage(?:\[[^\]]*\])?\{[^}]*\bfontspec\b[^}]*\}/.test(s)) {
    const inject =
      '\\usepackage{fontspec}\n\\setmainfont{DejaVu Serif}\n\\setsansfont{DejaVu Sans}\n\\setmonofont{DejaVu Sans Mono}\n';
    if (/\\begin\{document\}/.test(s)) {
      s = s.replace(/\\begin\{document\}/, `${inject}\\begin{document}`);
    } else {
      s = `${inject}${s}`;
    }
  }
  return restore(s);
}

/** `main.tex`/`note.md` -> `main.pdf`/`note.pdf` (same folder, same base name). */
function pdfNameFor(name) {
  const clean = sanitizeCloudName(name, 'document.pdf');
  const replaced = clean.replace(/\.(tex|md|markdown)$/i, '.pdf');
  const withExt = replaced === clean ? `${clean}.pdf` : replaced;
  return withExt === '.pdf' ? 'document.pdf' : withExt;
}

function findSiblingByName(sourceFile, name) {
  return db
    .prepare(
      `SELECT * FROM cloud_files
       WHERE user_id = ? AND root_key = ? AND deleted_at IS NULL
         AND ${sourceFile.folder_id ? 'folder_id = ?' : 'folder_id IS NULL'}
         AND lower(name) = lower(?)`,
    )
    .all(
      ...(sourceFile.folder_id
        ? [sourceFile.user_id, sourceFile.root_key, sourceFile.folder_id, name]
        : [sourceFile.user_id, sourceFile.root_key, name]),
    )
    .find((row) => row.id !== sourceFile.id);
}

/**
 * Persist a freshly rendered PDF as a real cloud file next to its source
 * document (same folder/root, base name swapped to .pdf). An existing
 * sibling PDF is overwritten in place so re-compiles do not pile up copies.
 * Returns the mapped file meta, or null when it cannot be stored (quota,
 * missing disk) — callers treat storage as best-effort so a quota error
 * never turns a successful compile into a failure.
 */
async function storePdfBesideSource(sourceFile, pdf) {
  const owner = findUserById(db, sourceFile.user_id);
  const rootRow = owner ? cloudRootByKey(sourceFile.root_key) : null;
  if (!owner || !rootRow) return null;
  let targetName = pdfNameFor(sourceFile.name);
  let existing = findSiblingByName(sourceFile, targetName);
  if (existing && existing.content != null) {
    // A text document already owns that name; pick the next free -2, -3, ...
    let n = 2;
    let candidate = targetName;
    while (findSiblingByName(sourceFile, candidate)) {
      candidate = targetName.replace(/\.pdf$/i, `-${n}.pdf`);
      n += 1;
    }
    targetName = candidate;
    existing = null;
  }
  const delta = pdf.length - (existing ? Number(existing.size_bytes) || 0 : 0);
  if (delta > 0) assertCloudQuota(owner.id, owner, delta);
  const dir = join(rootRow.path, owner.id);
  mkdirSync(dir, { recursive: true });
  if (existing) {
    const path = cloudBinaryPath(rootRow, owner.id, existing.id);
    await writeFile(path, pdf, { mode: 0o600 });
    db.prepare(
      `UPDATE cloud_files
       SET content = NULL, storage_path = ?, size_bytes = ?, kind = 'other', source = 'upload', updated_at = ?
       WHERE id = ?`,
    ).run(path, pdf.length, nowIso(), existing.id);
    return mapCloudFile(db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(existing.id));
  }
  const id = uid('cfile');
  const path = join(dir, id);
  await writeFile(path, pdf, { mode: 0o600 });
  db.prepare(
    `INSERT INTO cloud_files (id, user_id, folder_id, root_key, name, kind, source, content, storage_path, size_bytes)
     VALUES (?, ?, ?, ?, ?, 'other', 'upload', NULL, ?, ?)`,
  ).run(id, owner.id, sourceFile.folder_id ?? null, sourceFile.root_key, targetName, path, pdf.length);
  return mapCloudFile(db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(id));
}

function escapeLatexText(text) {
  return String(text)
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/\$/g, '\\$')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

/** Inline Markdown (code, math, images, links, emphasis, strikethrough) -> LaTeX fragment. */
function inlineMdToLatex(text, imageMap = null) {
  const stash = [];
  const put = (value) => {
    const token = '\uE000' + stash.length + '\uE001';
    stash.push(value);
    return token;
  };
  let s = String(text);
  // Stash inline code spans BEFORE math so code like `$HOME` is not misparsed as math.
  s = s.replace(/`([^`\n]+)`/g, (_m, g) => put('\\texttt{' + escapeLatexText(g) + '}'));
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_m, g) => put('\\[' + g + '\\]'));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_m, g) => put('\\[' + g + '\\]'));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_m, g) => put('\\(' + g + '\\)'));
  s = s.replace(/\$([^$\n]+?)\$/g, (m, g) => {
    const trimmed = g.trim();
    if (!trimmed) return m;
    const hasMathSignal = /[\\^_{}=<>+\-*/|()]/.test(trimmed);
    const padded = /^\s|\s$/.test(g);
    if (padded && !hasMathSignal) return m;
    const looksLikeCurrency =
      /^[0-9]/.test(trimmed) && /\s+[A-Za-z]{2,}/.test(trimmed) && !/[\\^_{}=<>]/.test(trimmed);
    if (looksLikeCurrency) return m;
    return put('\\(' + trimmed + '\\)');
  });
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, rawUrl) => {
    const cleanTarget = String(rawUrl || '').trim();
    if (imageMap && !/^https?:\/\//i.test(cleanTarget)) {
      const localName = imageMap.get(basename(cleanTarget).toLowerCase());
      if (localName) {
        return put(`\\begin{center}\\includegraphics[width=0.9\\linewidth,keepaspectratio]{${localName}}\\end{center}`);
      }
    }
    return put(alt ? '\\textit{' + escapeLatexText(alt) + '}' : '');
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) =>
    put(
      '\\href{' +
        String(url).replace(/[#%{}]/g, (c) => '\\' + c) +
        '}{' +
        escapeLatexText(label) +
        '}',
    ),
  );
  // Stash emphasis / strikethrough before escaping so `_` and `~` in delimiters
  // are not turned into `\_` / `\textasciitilde{}` first, while snake_case
  // identifiers (e.g. foo_bar_baz) remain plain escaped text.
  s = s
    .replace(/\*\*([^\n*]+?)\*\*/g, (_m, g) => put('\\textbf{' + escapeLatexText(g) + '}'))
    .replace(/(^|[^\w])__([^\n_]+?)__(?=[^\w]|$)/g, (_m, pre, g) => pre + put('\\textbf{' + escapeLatexText(g) + '}'))
    .replace(/\*([^\n*]+?)\*/g, (_m, g) => put('\\textit{' + escapeLatexText(g) + '}'))
    .replace(/(^|[^\w])_([^\n_]+?)_(?=[^\w]|$)/g, (_m, pre, g) => pre + put('\\textit{' + escapeLatexText(g) + '}'))
    .replace(/~~([^\n~]+?)~~/g, (_m, g) => put('\\sout{' + escapeLatexText(g) + '}'));
  s = escapeLatexText(s);
  return s.replace(/\uE000(\d+)\uE001/g, (m, i) => stash[Number(i)] ?? m);
}

const MD_LATEX_MATH_ENV_RE =
  /^\s*\\begin\{(equation\*?|align\*?|aligned|gather\*?|gathered|multline\*?|eqnarray\*?|split|cases|rcases|dcases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|array|CD)\}/;

/**
 * Render a Markdown document to a print-ready LaTeX body (headings,
 * paragraphs, lists, fenced code, blockquotes, GFM booktabs tables,
 * math delimiters & top-level math environments, local sibling images).
 */
function markdownToLatexBody(markdown, imageMap = null) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  let startLine = 0;
  // Skip optional leading YAML frontmatter (`---` ... `---`).
  if (lines.length >= 3 && lines[0].trim() === '---') {
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i].trim() === '---') {
        startLine = i + 1;
        break;
      }
    }
  }

  const out = [];
  let para = [];
  let quoteLines = [];
  let listType = null;
  const flushPara = () => {
    if (para.length) {
      out.push(`${inlineMdToLatex(para.join(' '), imageMap)}\n`);
      para = [];
    }
  };
  const flushQuote = () => {
    if (quoteLines.length) {
      out.push('\\begin{quote}', `${inlineMdToLatex(quoteLines.join(' '), imageMap)}`, '\\end{quote}', '');
      quoteLines = [];
    }
  };
  const closeList = () => {
    if (listType) {
      out.push(listType === 'enumerate' ? '\\end{enumerate}' : '\\end{itemize}', '');
      listType = null;
    }
  };
  const isSeparatorRow = (line) => /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-');
  const splitCells = (line) =>
    line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+|~~~+)/);
    if (fence) {
      flushPara();
      flushQuote();
      closeList();
      const marker = fence[1][0];
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(marker.repeat(3))) {
        code.push(lines[i]);
        i += 1;
      }
      out.push(
        '\\begin{verbatim}',
        ...code.map((c) => c.replace(/\\end\{verbatim\}/g, '')),
        '\\end{verbatim}',
        '',
      );
      continue;
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      flushPara();
      flushQuote();
      closeList();
      const mathLines = [];
      i += 1;
      while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i])) {
        mathLines.push(lines[i]);
        i += 1;
      }
      if (mathLines.length > 0) {
        out.push('\\[', ...mathLines, '\\]', '');
      }
      continue;
    }
    const envMatch = MD_LATEX_MATH_ENV_RE.exec(line);
    if (envMatch) {
      flushPara();
      flushQuote();
      closeList();
      const envName = envMatch[1];
      const endTag = `\\end{${envName}}`;
      const envLines = [line];
      while (!line.includes(endTag) && i + 1 < lines.length) {
        i += 1;
        envLines.push(lines[i]);
        if (lines[i].includes(endTag)) break;
      }
      out.push(...envLines, '');
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushPara();
      flushQuote();
      closeList();
      const level = heading[1].length;
      const cmd =
        level === 1 ? 'section*' : level === 2 ? 'subsection*' : level === 3 ? 'subsubsection*' : 'paragraph*';
      out.push(`\\${cmd}{${inlineMdToLatex(heading[2].trim(), imageMap)}}`, '');
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara();
      flushQuote();
      closeList();
      out.push('\\bigskip\\noindent\\rule{\\textwidth}{0.4pt}\\bigskip', '');
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
      flushPara();
      flushQuote();
      closeList();
      const headerCells = splitCells(line);
      const sepCells = splitCells(lines[i + 1]);
      const colAlign = headerCells.map((_h, idx) => {
        const spec = sepCells[idx] ?? '';
        const left = spec.startsWith(':');
        const right = spec.endsWith(':');
        if (left && right) return 'c';
        if (right) return 'r';
        return 'l';
      });
      const colCount = Math.max(1, headerCells.length);
      const bodyRows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(splitCells(lines[i]));
        i += 1;
      }
      i -= 1;
      const padRow = (cells) => {
        const outCells = [];
        for (let c = 0; c < colCount; c += 1) {
          outCells.push(inlineMdToLatex(cells[c] ?? '', imageMap));
        }
        return outCells;
      };
      out.push(
        '\\begin{center}',
        `\\begin{tabular}{${colAlign.join('')}}`,
        '\\toprule',
        `${padRow(headerCells).map((c) => `\\textbf{${c}}`).join(' & ')} \\\\`,
        '\\midrule',
        ...bodyRows.map((r) => `${padRow(r).join(' & ')} \\\\`),
        '\\bottomrule',
        '\\end{tabular}',
        '\\end{center}',
        '',
      );
      continue;
    }
    const quoteMatch = line.match(/^\s*>\s?(.*)$/);
    if (quoteMatch) {
      flushPara();
      closeList();
      if (quoteMatch[1].trim()) quoteLines.push(quoteMatch[1].trim());
      continue;
    }
    const unordered = line.match(/^\s*[-*+]\s+(.*)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (unordered || ordered) {
      flushPara();
      flushQuote();
      const wanted = ordered ? 'enumerate' : 'itemize';
      if (listType !== wanted) {
        closeList();
        out.push(`\\begin{${wanted}}`);
        listType = wanted;
      }
      const item = (unordered?.[1] ?? ordered?.[1] ?? '').replace(/^\[[ xX]\]\s+/, '');
      out.push(`\\item ${inlineMdToLatex(item, imageMap)}`);
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushQuote();
      closeList();
      continue;
    }
    flushQuote();
    closeList();
    para.push(line.trim());
  }
  flushPara();
  flushQuote();
  closeList();
  return out.join('\n');
}

async function runCloudMarkdownPdf(file) {
  const workdir = await mkdtemp(join(tmpdir(), 'orz-mdpdf-'));
  try {
    // Copy sibling image assets from the same Cloud folder so ![alt](img.png) renders.
    const imageMap = new Map();
    if (file.folder_id) {
      const siblingRows = db
        .prepare('SELECT * FROM cloud_files WHERE user_id = ? AND folder_id = ? AND deleted_at IS NULL ORDER BY name ASC')
        .all(file.user_id, file.folder_id);
      for (const row of siblingRows) {
        if (row.id === file.id || row.kind !== 'image' || !row.storage_path) continue;
        const rootRow = cloudRootByKey(row.root_key);
        if (!rootRow) continue;
        const srcPath = cloudBinaryPath(rootRow, row.user_id, row.id);
        if (!existsSync(srcPath)) continue;
        const safeName = safeCloudLatexName(row.name, row.id);
        await copyFile(srcPath, join(workdir, safeName)).catch(() => undefined);
        imageMap.set(row.name.toLowerCase(), safeName);
        imageMap.set(safeName.toLowerCase(), safeName);
      }
    }

    const title = file.name.replace(/\.(md|markdown)$/i, '') || 'document';
    const preamble = [
      '\\documentclass[11pt]{article}',
      '\\usepackage[margin=2.2cm]{geometry}',
      '\\usepackage{amsmath,amssymb,mathtools,amsthm}',
      '\\usepackage{booktabs,array}',
      '\\usepackage[normalem]{ulem}',
      '\\usepackage[colorlinks=true,urlcolor=blue]{hyperref}',
      '\\usepackage{xcolor}',
      '\\usepackage{graphicx}',
    ].join('\n');
    const xeFontLines = [
      '\\usepackage{fontspec}',
      '\\setmainfont{DejaVu Serif}',
      '\\setsansfont{DejaVu Sans}',
      '\\setmonofont{DejaVu Sans Mono}',
    ].join('\n');
    const body = markdownToLatexBody(file.content ?? '', imageMap);
    const makeDoc = (fontLines) =>
      `${preamble}\n${fontLines}\n\\title{${escapeLatexText(title)}}\n\\author{}\n\\date{}\n\\begin{document}\n\\maketitle\n${body}\n\\end{document}\n`;

    await writeFile(join(workdir, 'main.tex'), makeDoc(xeFontLines), 'utf8');
    const xeArgs = ['-interaction=nonstopmode', '-halt-on-error', '-output-directory=' + workdir, 'main.tex'];
    let result = await runCloudProcess('xelatex', xeArgs, workdir);
    if (result.code !== 0) {
      // Fall back to pdflatex (with Vietnamese T5 encoding) where xelatex/fonts are absent.
      await writeFile(join(workdir, 'main.tex'), makeDoc('\\usepackage[utf8]{inputenc}\n\\usepackage[T5]{fontenc}'), 'utf8');
      result = await runCloudProcess('pdflatex', xeArgs, workdir);
    }
    const pdfPath = join(workdir, 'main.pdf');
    if (result.code === 0 && existsSync(pdfPath)) {
      return { ok: true, pdf: await readFile(pdfPath) };
    }
    let log = '';
    const logPath = join(workdir, 'main.log');
    if (existsSync(logPath)) {
      try {
        log = readFileSync(logPath, 'utf8');
      } catch {
        log = '';
      }
    }
    const combined = [log, result.stdout, result.stderr].filter(Boolean).join('\n');
    return {
      ok: false,
      error: result.timedOut ? 'Export timed out after 60 seconds.' : 'Không xuất được PDF từ Markdown.',
      log: combined.length > CLOUD_LATEX_LOG_MAX_CHARS ? combined.slice(-CLOUD_LATEX_LOG_MAX_CHARS) : combined || 'No compiler log was produced.',
    };
  } finally {
    await rm(workdir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Fresh-enough sibling PDF bytes for a .tex file, or null. */
async function siblingPdfBuffer(file) {
  const sibling = findSiblingByName(file, pdfNameFor(file.name));
  if (!sibling || sibling.content != null) return null;
  const siblingMs = Date.parse(sibling.updated_at || '');
  const sourceMs = Date.parse(file.updated_at || '');
  if (Number.isFinite(siblingMs) && Number.isFinite(sourceMs) && siblingMs < sourceMs) return null;
  const rootRow = cloudRootByKey(sibling.root_key);
  if (!rootRow) return null;
  const path = cloudBinaryPath(rootRow, sibling.user_id, sibling.id);
  if (!existsSync(path)) return null;
  return readFile(path);
}

function sendPdfBuffer(res, pdf, filename) {
  res.writeHead(200, {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'geolocation=(), payment=(), usb=()',
    'Content-Type': 'application/pdf',
    'Content-Length': pdf.length,
    'Content-Disposition': `inline; filename="${asciiFallbackFilename(filename)}"`,
    'Content-Security-Policy': "frame-ancestors 'self'; default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=300',
  });
  res.end(pdf);
}

async function runCloudLatex(file, requestedEngine) {
  const workdir = await mkdtemp(join(tmpdir(), 'orz-latex-'));
  const warnings = [];
  const warnSet = new Set();
  const addWarning = (msg) => {
    if (!msg || warnSet.has(msg)) return;
    warnSet.add(msg);
    warnings.push(msg);
  };

  try {
    const jobBase =
      basename(file.name).replace(/\.tex$/i, '').replace(/[^A-Za-z0-9_-]/g, '_') || 'main';
    const mainName = `${jobBase}.tex`;
    const mainPdfLower = `${jobBase}.pdf`.toLowerCase();
    const assetIndex = buildLatexAssetIndex();
    const materializedIds = new Map([[file.id, mainName]]);
    const siblingTexFiles = [];

    const writeAssetFile = async (row, relPath) => {
      if (row.id === file.id) return;
      const posixRel = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '');
      if (!posixRel) return;
      // Never copy a stale output PDF or TeX auxiliary files into workdir.
      if (posixRel.toLowerCase() === mainPdfLower) return;
      const ext = extname(posixRel).toLowerCase();
      if (TEX_AUX_EXTENSIONS.has(ext)) return;

      const destPath = join(workdir, posixRel);
      if (row.content != null) {
        mkdirSync(dirname(destPath), { recursive: true });
        await writeFile(destPath, row.content, 'utf8');
        assetIndex.register(posixRel);
        materializedIds.set(row.id, posixRel);
        if (ext === '.tex') siblingTexFiles.push({ path: destPath, content: row.content });
        return;
      }

      const rootRow = cloudRootByKey(row.root_key);
      if (!rootRow) return;
      const source = cloudBinaryPath(rootRow, row.user_id, row.id);
      if (!existsSync(source)) return;
      const st = await stat(source).catch(() => null);
      if (!st || st.size > TEX_MAX_ASSET_BYTES) {
        if (st && st.size > TEX_MAX_ASSET_BYTES) {
          addWarning(`Bỏ qua file tài nguyên quá lớn (>25 MB): "${row.name}".`);
        }
        return;
      }
      mkdirSync(dirname(destPath), { recursive: true });
      await copyFile(source, destPath).catch(() => undefined);
      assetIndex.register(posixRel);
      materializedIds.set(row.id, posixRel);
    };

    if (file.folder_id) {
      const folderRelMap = buildFolderRelPathMap(file.user_id, file.folder_id);
      const rows = db
        .prepare('SELECT * FROM cloud_files WHERE user_id = ? AND deleted_at IS NULL ORDER BY name ASC')
        .all(file.user_id)
        .filter((r) => r.folder_id && folderRelMap.has(r.folder_id));
      for (const row of rows) {
        const folderRel = folderRelMap.get(row.folder_id) || '';
        const safeName = safeCloudLatexName(row.name, row.id);
        const relPath = folderRel ? `${folderRel}/${safeName}` : safeName;
        await writeAssetFile(row, relPath);
      }
    } else {
      const rows = db
        .prepare(
          'SELECT * FROM cloud_files WHERE user_id = ? AND root_key = ? AND folder_id IS NULL AND deleted_at IS NULL ORDER BY name ASC',
        )
        .all(file.user_id, file.root_key);
      for (const row of rows) {
        await writeAssetFile(row, safeCloudLatexName(row.name, row.id));
      }
    }

    const preprocessCtx = {
      userId: file.user_id,
      workdir,
      assetIndex,
      addWarning,
      materializedIds,
    };

    // Preprocess sibling .tex files too (only temp copies in workdir).
    for (const sib of siblingTexFiles) {
      const processedSib = await preprocessLatexSource(sib.content, preprocessCtx);
      if (processedSib !== sib.content) {
        await writeFile(sib.path, processedSib, 'utf8');
      }
    }

    let mainSource = await preprocessLatexSource(file.content ?? '', preprocessCtx);
    const mainPath = join(workdir, mainName);
    await writeFile(mainPath, mainSource, 'utf8');

    const args = [`-interaction=nonstopmode`, `-halt-on-error`, `-output-directory=${workdir}`, mainName];
    let actualEngine = requestedEngine;

    // Pre-check: if pdflatex was requested on an unguarded fontspec/XeTeX document, switch early.
    if (actualEngine === 'pdflatex' && hasFontspecWithoutGuard(mainSource)) {
      actualEngine = 'xelatex';
      addWarning('Tài liệu sử dụng fontspec/XeTeX nên hệ thống tự chuyển sang xelatex.');
    }

    const readLogAndCombined = (procRes) => {
      const logPath = join(workdir, `${jobBase}.log`);
      let logText = '';
      if (existsSync(logPath)) {
        try {
          logText = readFileSync(logPath, 'utf8');
        } catch {
          logText = '';
        }
      }
      const parts = [];
      if (logText.trim()) parts.push(logText);
      else if (procRes.stdout?.trim()) parts.push(procRes.stdout);
      if (procRes.stderr?.trim()) parts.push(procRes.stderr);
      return parts.join('\n');
    };

    let result = await runCloudProcess(actualEngine, args, workdir);
    let combined = readLogAndCombined(result);

    // Recovery 1: missing system font under xelatex -> substitute with DejaVu family.
    if (
      result.code !== 0 &&
      !result.timedOut &&
      actualEngine === 'xelatex' &&
      /cannot be found|Package fontspec Error|Font .* not loadable/i.test(combined)
    ) {
      const sub = substituteUnavailableFonts(mainSource);
      if (sub.replaced.length > 0) {
        mainSource = sub.source;
        await writeFile(mainPath, mainSource, 'utf8');
        addWarning(
          `Một số font chưa được cài trên máy chủ nên đã tự thay thế: ${sub.replaced.join(', ')}.`,
        );
        result = await runCloudProcess('xelatex', args, workdir);
        combined = readLogAndCombined(result);
      }
    }

    // Recovery 2: pdflatex failed on Unicode / fontspec -> switch to xelatex with DejaVu fonts.
    if (
      result.code !== 0 &&
      !result.timedOut &&
      actualEngine === 'pdflatex' &&
      /cannot-use-pdftex|Fatal fontspec error|Unicode character|Package fontspec Error/i.test(combined)
    ) {
      actualEngine = 'xelatex';
      mainSource = convertPdflatexPreambleToXelatex(mainSource);
      await writeFile(mainPath, mainSource, 'utf8');
      addWarning('pdfLaTeX gặp lỗi Unicode/fontspec — hệ thống tự chuyển sang xelatex (font DejaVu).');
      result = await runCloudProcess('xelatex', args, workdir);
      combined = readLogAndCombined(result);
    }

    // Recovery 3: xelatex failed on legacy T5 fontenc without fontspec -> switch to pdflatex.
    if (
      result.code !== 0 &&
      !result.timedOut &&
      actualEngine === 'xelatex' &&
      hasT5FontencWithoutFontspec(mainSource)
    ) {
      actualEngine = 'pdflatex';
      addWarning('Tài liệu dùng bảng mã T5/pdflatex — hệ thống tự chuyển sang pdflatex.');
      result = await runCloudProcess('pdflatex', args, workdir);
      combined = readLogAndCombined(result);
    }

    // Run bibtex (best-effort) + follow-up passes so \ref, \cite, TOC settle cleanly.
    if (result.code === 0 && !result.timedOut) {
      const auxPath = join(workdir, `${jobBase}.aux`);
      const needsBibtex =
        existsSync(auxPath) && /\\bibdata\{/.test(readFileSync(auxPath, 'utf8'));
      if (needsBibtex) {
        await runCloudProcess('bibtex', [jobBase], workdir);
        const pass2 = await runCloudProcess(actualEngine, args, workdir);
        if (pass2.code === 0 && !pass2.timedOut) {
          result = await runCloudProcess(actualEngine, args, workdir);
        } else {
          result = pass2;
        }
      } else {
        result = await runCloudProcess(actualEngine, args, workdir);
      }
      combined = readLogAndCombined(result);
    }

    const pdfPath = join(workdir, `${jobBase}.pdf`);
    if (result.code === 0 && existsSync(pdfPath)) {
      const pdf = await readFile(pdfPath);
      return {
        ok: true,
        engine: requestedEngine,
        actualEngine,
        pdf,
        warnings,
      };
    }

    const trimmed =
      combined.length > CLOUD_LATEX_LOG_MAX_CHARS
        ? combined.slice(-CLOUD_LATEX_LOG_MAX_CHARS)
        : combined;
    const errors = extractLatexDiagnostics(combined);
    return {
      ok: false,
      engine: requestedEngine,
      actualEngine,
      error: result.timedOut
        ? 'Compilation timed out after 60 seconds.'
        : result.code === 0
          ? 'Tài liệu không tạo ra trang PDF nào (nội dung đang trống). Thêm nội dung giữa \\begin{document} và \\end{document} rồi compile lại.'
          : 'LaTeX compilation failed.',
      errors,
      warnings,
      log: trimmed || 'No compiler log was produced.',
    };
  } finally {
    await rm(workdir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Return the most recently modified compiled PDF buffer for a .tex file
 * without triggering a new compile. Checks sibling `<base>.pdf` and both
 * engine cache files so reopening a document shows its latest build even
 * if the compiler auto-switched engines.
 */
async function loadLatestCachedPdf(file, preferredEngine = 'pdflatex') {
  const rootRow = cloudRootByKey(file.root_key);
  if (!rootRow) return null;
  const otherEngine = preferredEngine === 'xelatex' ? 'pdflatex' : 'xelatex';
  const candidatePaths = [];

  const sibling = findSiblingByName(file, pdfNameFor(file.name));
  if (sibling && sibling.content == null) {
    candidatePaths.push(cloudBinaryPath(rootRow, file.user_id, sibling.id));
  }
  candidatePaths.push(cloudLatexCachePath(rootRow, file.user_id, file.id, preferredEngine));
  candidatePaths.push(cloudLatexCachePath(rootRow, file.user_id, file.id, otherEngine));

  let bestPath = null;
  let bestMtime = -1;
  for (const p of candidatePaths) {
    if (!p || !existsSync(p)) continue;
    try {
      const info = await stat(p);
      if (info.size > 0 && info.mtimeMs > bestMtime) {
        bestMtime = info.mtimeMs;
        bestPath = p;
      }
    } catch {
      // Ignore unreadable candidates.
    }
  }
  if (!bestPath) return null;
  try {
    return await readFile(bestPath);
  } catch {
    return null;
  }
}

async function handleCloud(req, res, pathname, method, url) {
  // ---- public share view (no auth required) -------------------------------
  const shareViewMatch = pathname.match(/^\/api\/cloud\/shares\/([^/]+)(\/(pdf|compile))?$/);
  if (shareViewMatch && (method === 'GET' || method === 'PUT' || method === 'POST')) {
    const token = decodeURIComponent(shareViewMatch[1]);
    const shareSub = shareViewMatch[3] || null;
    if (!SHARE_TOKEN_RE.test(token)) throw httpError(400, 'Invalid share link.');
    const share = db
      .prepare('SELECT * FROM cloud_shares WHERE token = ? AND revoked_at IS NULL')
      .get(token);
    if (!share) throw httpError(404, 'This share link is no longer active.');
    if (method === 'GET' && !shareSub) {
      const payload = { permission: share.permission, token };
      if (share.folder_id) {
        const folder = db.prepare('SELECT * FROM cloud_folders WHERE id = ? AND deleted_at IS NULL').get(share.folder_id);
        if (!folder) throw httpError(404, 'Shared folder not found.');
        const ids = cloudFolderDescendants(folder.user_id, folder.id, { activeOnly: true });
        const files = db
          .prepare('SELECT * FROM cloud_files WHERE user_id = ? AND deleted_at IS NULL ORDER BY name ASC')
          .all(folder.user_id)
          .filter((f) => f.folder_id && ids.has(f.folder_id));
        const folders = db
          .prepare('SELECT * FROM cloud_folders WHERE user_id = ? AND deleted_at IS NULL ORDER BY name ASC')
          .all(folder.user_id)
          .filter((f) => ids.has(f.id));
        const { fileShares } = loadUserShareMaps(folder.user_id);
        payload.folder = {
          meta: {
            id: folder.id,
            name: folder.name,
            template: folder.template ?? null,
            createdAt: normalizeTimestamp(folder.created_at),
          },
          folders: folders.map((f) => ({
            id: f.id,
            parentId: f.parent_id ?? null,
            name: f.name,
            template: f.template ?? null,
          })),
          files: files.map((f) => mapCloudFile(f, { shareMap: fileShares })),
        };
      } else if (share.file_id) {
        const file = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(share.file_id);
        if (!file) throw httpError(404, 'Shared file not found.');
        payload.file = mapCloudFile(file, { includeContent: file.content != null });
      } else {
        throw httpError(404, 'This share link is no longer active.');
      }
      sendJson(res, 200, payload);
      return true;
    }
    if (method === 'GET' && shareSub === 'pdf') {
      // Rendered PDF for a .tex file inside this share (view or edit link).
      const fileId = url.searchParams.get('id') || '';
      if (!CLOUD_ID_RE.test(fileId)) throw httpError(400, 'Invalid file id.');
      if (!assertShareInScope(share, fileId)) {
        throw httpError(403, 'This file is not part of the shared folder.');
      }
      const file = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(fileId);
      if (!file || file.kind !== 'tex' || file.content == null) {
        throw httpError(404, 'No rendered PDF for this file.');
      }
      const engine = url.searchParams.get('engine') === 'xelatex' ? 'xelatex' : 'pdflatex';
      if (url.searchParams.get('cached') === '1') {
        const cached = await loadLatestCachedPdf(file, engine);
        if (!cached) {
          res.writeHead(204, SECURITY_HEADERS);
          res.end();
          return true;
        }
        sendPdfBuffer(res, cached, pdfNameFor(file.name));
        return true;
      }
      const rootRow = cloudRootByKey(file.root_key);
      const cachePath = rootRow ? cloudLatexCachePath(rootRow, file.user_id, file.id, engine) : null;
      let pdf = null;
      if (cachePath && existsSync(cachePath)) {
        try {
          const cacheStat = await stat(cachePath);
          const updatedMs = Date.parse(file.updated_at || '');
          if (!Number.isFinite(updatedMs) || cacheStat.mtimeMs >= updatedMs) {
            pdf = await readFile(cachePath);
          }
        } catch {
          pdf = null;
        }
      }
      if (!pdf) {
        pdf = await siblingPdfBuffer(file).catch(() => null);
      }
      if (!pdf) {
        enforceRateLimit(
          `cloud-share-latex:${getClientIp(req)}`,
          10,
          5 * 60 * 1000,
          'Too many PDF renders in a short time. Please wait a few minutes.',
        );
        const result = await runCloudLatex(file, engine);
        if (!result.ok) {
          sendJson(res, 422, { ok: false, engine, error: result.error, log: result.log });
          return true;
        }
        pdf = result.pdf;
        if (cachePath) {
          mkdirSync(join(rootRow.path, file.user_id), { recursive: true });
          await writeFile(cachePath, pdf, { mode: 0o600 }).catch(() => undefined);
        }
        try {
          await storePdfBesideSource(file, pdf);
        } catch {
          // Best-effort; the preview below still works.
        }
      }
      sendPdfBuffer(res, pdf, pdfNameFor(file.name));
      return true;
    }
    if (method === 'POST' && shareSub === 'compile') {
      const editor = requireUser(req);
      if (share.permission !== 'edit') {
        throw httpError(403, 'This link is view-only.');
      }
      const body = await readJson(req);
      const fileId = typeof body.fileId === 'string' ? body.fileId : '';
      const engine = body.engine === 'xelatex' ? 'xelatex' : body.engine === 'pdflatex' ? 'pdflatex' : null;
      if (!CLOUD_ID_RE.test(fileId)) throw httpError(400, 'Invalid file id.');
      if (!engine || !CLOUD_LATEX_ENGINES.has(engine)) {
        throw httpError(400, 'Engine must be pdflatex or xelatex.');
      }
      if (!assertShareInScope(share, fileId)) {
        throw httpError(403, 'This file is not part of the shared folder.');
      }
      const rawFile = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(fileId);
      if (!rawFile) throw httpError(404, 'File not found.');
      const file = await ensureTextFileContent(rawFile);
      if (file.kind !== 'tex' || file.content == null) {
        throw httpError(400, 'Only .tex documents can be compiled.');
      }
      enforceRateLimit(
        `cloud-share-latex-compile:${editor.id}`,
        30,
        5 * 60 * 1000,
        'Too many compilations in a short time. Please wait a few minutes.',
      );
      const result = await runCloudLatex(file, engine);
      if (!result.ok) {
        sendJson(res, 200, {
          ok: false,
          engine,
          actualEngine: result.actualEngine,
          error: result.error,
          errors: result.errors,
          warnings: result.warnings,
          log: result.log,
        });
        return true;
      }
      const rootRow = cloudRootByKey(file.root_key);
      if (rootRow) {
        const dir = join(rootRow.path, file.user_id);
        mkdirSync(dir, { recursive: true });
        await writeFile(cloudLatexCachePath(rootRow, file.user_id, fileId, engine), result.pdf, { mode: 0o600 }).catch(
          () => undefined,
        );
      }
      let pdfFile = null;
      try {
        pdfFile = await storePdfBesideSource(file, result.pdf);
      } catch {
        pdfFile = null;
      }
      sendJson(res, 200, {
        ok: true,
        engine,
        actualEngine: result.actualEngine,
        warnings: result.warnings,
        pdfFile,
      });
      return true;
    }
    if (method !== 'PUT' || shareSub) {
      throw httpError(405, 'Method not allowed.');
    }
    // PUT: editing through a share link requires being signed in.
    const editor = requireUser(req);
    if (share.permission !== 'edit') {
      throw httpError(403, 'This link is view-only.');
    }
    const body = await readJson(req);
    const fileId = typeof body.fileId === 'string' ? body.fileId : '';
    const content = typeof body.content === 'string' ? body.content : null;
    if (!CLOUD_ID_RE.test(fileId) || content == null) throw httpError(400, 'Invalid save payload.');
    if (!assertShareInScope(share, fileId)) {
      throw httpError(403, 'This file is not part of the shared folder.');
    }
    const file = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(fileId);
    if (!file || file.content == null) throw httpError(400, 'Only text documents can be edited.');
    if (cloudTextBytes(content) > CLOUD_TEXT_MAX_BYTES) {
      throw httpError(413, 'Document is too large (2 MB limit).');
    }
    const owner = findUserById(db, share.created_by);
    if (!owner) throw httpError(404, 'Share owner not found.');
    const delta = cloudTextBytes(content) - cloudTextBytes(file.content);
    if (delta > 0) assertCloudQuota(owner.id, owner, delta);
    const updatedAt = nowIso();
    db.prepare('UPDATE cloud_files SET content = ?, updated_at = ? WHERE id = ?').run(
      content,
      updatedAt,
      fileId,
    );
    sendJson(res, 200, { ok: true, updatedAt });
    return true;
  }

  if (!pathname.startsWith('/api/cloud/')) return false;

  // ---- raw file download/preview (owner OR valid ?t=<shareToken>) ----------
  // Must live BEFORE requireUser(req) so public share links (/s/:token) can
  // stream images, media, PDFs, and shared folder text files without login.
  const rawMatch = pathname.match(/^\/api\/cloud\/files\/([^/]+)\/raw$/);
  if (rawMatch) {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const id = decodeURIComponent(rawMatch[1]);
    if (!CLOUD_ID_RE.test(id)) throw httpError(400, 'Invalid file id.');
    const file = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!file) throw httpError(404, 'File not found.');
    const viewer = optionalUser(req);
    const isOwner = viewer && viewer.id === file.user_id;
    const shareToken = url.searchParams.get('t');
    if (!isOwner && !shareToken) {
      throw httpError(403, 'You do not have permission to access this file.');
    }
    if (!isOwner) {
      if (!SHARE_TOKEN_RE.test(shareToken)) {
        throw httpError(403, 'You do not have permission to access this file.');
      }
      const share = db
        .prepare('SELECT * FROM cloud_shares WHERE token = ? AND revoked_at IS NULL')
        .get(shareToken);
      if (!share || !assertShareInScope(share, id)) {
        throw httpError(403, 'You do not have permission to access this file.');
      }
    }
    const forceDownload = url.searchParams.get('download') === '1';
    if (file.content != null) {
      const buf = Buffer.from(file.content, 'utf8');
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': file.kind === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
        'Content-Length': buf.length,
        'Content-Disposition': `${forceDownload ? 'attachment' : 'inline'}; filename="${asciiFallbackFilename(file.name)}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'private, max-age=300',
      });
      res.end(buf);
      return true;
    }
    const rootRow = cloudRootByKey(file.root_key);
    if (!rootRow) throw httpError(404, 'Disk not available.');
    const filePath = cloudBinaryPath(rootRow, file.user_id, id);
    let fileInfo;
    try {
      fileInfo = await stat(filePath);
    } catch {
      throw httpError(404, 'File is missing on disk.');
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const mimes = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
      webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif',
      pdf: 'application/pdf',
      mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
      mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
      flac: 'audio/flac',
      txt: 'text/plain; charset=utf-8', log: 'text/plain; charset=utf-8',
      json: 'application/json; charset=utf-8',
      html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
      js: 'text/javascript; charset=utf-8', csv: 'text/csv; charset=utf-8',
    };
    const inline = !forceDownload && Boolean(mimes[ext]);
    // Honour a single byte-range so <video>/<audio> can seek instead of
    // having to download the whole file first.
    let start = 0;
    let end = Math.max(0, fileInfo.size - 1);
    let isPartial = false;
    const range = req.headers.range;
    const rangeMatch = typeof range === 'string' && fileInfo.size > 0 ? range.match(/^bytes=(\d*)-(\d*)$/) : null;
    if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
      if (rangeMatch[1]) {
        start = Number(rangeMatch[1]);
        end = rangeMatch[2] ? Number(rangeMatch[2]) : fileInfo.size - 1;
      } else {
        const suffix = Number(rangeMatch[2]);
        start = Math.max(0, fileInfo.size - suffix);
        end = fileInfo.size - 1;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileInfo.size || end < start) {
        res.writeHead(416, {
          ...SECURITY_HEADERS,
          'Content-Range': `bytes */${fileInfo.size}`,
        });
        res.end();
        return true;
      }
      end = Math.min(end, fileInfo.size - 1);
      isPartial = true;
    }
    res.writeHead(isPartial ? 206 : 200, {
      ...SECURITY_HEADERS,
      'Content-Type': inline ? mimes[ext] : 'application/octet-stream',
      'Content-Length': fileInfo.size === 0 ? 0 : end - start + 1,
      ...(isPartial ? { 'Content-Range': `bytes ${start}-${end}/${fileInfo.size}` } : {}),
      'Accept-Ranges': 'bytes',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${asciiFallbackFilename(file.name)}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'Content-Security-Policy': 'sandbox',
      'Cache-Control': 'private, max-age=300',
    });
    if (fileInfo.size === 0) {
      res.end();
      return true;
    }
    const stream = createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.destroyed) res.destroy();
    });
    stream.pipe(res);
    return true;
  }

  // ---- roots ---------------------------------------------------------------
  if (pathname === '/api/cloud/roots') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireUser(req);
    const rows = db
      .prepare('SELECT key, label, enabled FROM cloud_roots ORDER BY created_at ASC')
      .all()
      .filter((r) => r.enabled === 1)
      .map((r) => ({ key: r.key, label: r.label }));
    sendJson(res, 200, { roots: rows });
    return true;
  }

  const user = requireUser(req);

  if (pathname === '/api/cloud/tree') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const { folderShares, fileShares } = loadUserShareMaps(user.id);
    const folders = db
      .prepare('SELECT * FROM cloud_folders WHERE user_id = ? AND deleted_at IS NULL ORDER BY name ASC')
      .all(user.id)
      .map((row) => mapCloudFolder(row, folderShares));
    const files = db
      .prepare('SELECT * FROM cloud_files WHERE user_id = ? AND deleted_at IS NULL ORDER BY name ASC')
      .all(user.id)
      .map((f) => mapCloudFile(f, { shareMap: fileShares }));
    sendJson(res, 200, {
      folders,
      files,
      quotaGb: Number(user.storage_quota_gb) || 0,
      usedGb: cloudUsedGb(user.id),
      trashCount: countUserTrashItems(user.id),
    });
    return true;
  }

  // ---- trash (soft-deleted folders & files, zero disk duplication) ---------
  if (pathname === '/api/cloud/trash') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const allFolders = db.prepare('SELECT * FROM cloud_folders WHERE user_id = ?').all(user.id);
    const folderById = new Map(allFolders.map((f) => [f.id, f]));
    const trashedFolderIds = new Set(allFolders.filter((f) => f.deleted_at != null).map((f) => f.id));
    const allFiles = db.prepare('SELECT * FROM cloud_files WHERE user_id = ? AND deleted_at IS NOT NULL').all(user.id);

    const topFolders = allFolders
      .filter((f) => f.deleted_at != null && (!f.parent_id || !trashedFolderIds.has(f.parent_id)))
      .map((f) => {
        const desc = cloudFolderDescendants(user.id, f.id);
        const itemCount = allFiles.filter((fi) => fi.folder_id && desc.has(fi.folder_id)).length;
        return {
          id: f.id,
          rootKey: f.root_key,
          parentId: f.parent_id ?? null,
          name: f.name,
          template: f.template ?? null,
          deletedAt: normalizeTimestamp(f.deleted_at),
          originalPath: cloudOriginalPathFor(folderById, f.root_key, f.parent_id ?? null),
          itemCount,
        };
      })
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

    const topFiles = allFiles
      .filter((f) => !f.folder_id || !trashedFolderIds.has(f.folder_id))
      .map((f) => ({
        id: f.id,
        folderId: f.folder_id ?? null,
        rootKey: f.root_key,
        name: f.name,
        kind: f.kind,
        source: f.source,
        sizeBytes: Number(f.size_bytes) || (f.content != null ? cloudTextBytes(f.content) : 0),
        deletedAt: normalizeTimestamp(f.deleted_at),
        originalPath: cloudOriginalPathFor(folderById, f.root_key, f.folder_id ?? null),
      }))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

    sendJson(res, 200, {
      retentionDays: CLOUD_TRASH_TTL_DAYS,
      folders: topFolders,
      files: topFiles,
    });
    return true;
  }

  if (pathname === '/api/cloud/trash/restore') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const body = await readJson(req);
    const type = body.type === 'folder' ? 'folder' : body.type === 'file' ? 'file' : null;
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!type || !CLOUD_ID_RE.test(id)) throw httpError(400, 'Invalid restore payload.');

    if (type === 'file') {
      const file = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(id);
      if (!file || file.user_id !== user.id || file.deleted_at == null) {
        throw httpError(404, 'File not found in trash.');
      }
      let targetFolderId = file.folder_id ?? null;
      let restoredToRoot = false;
      if (targetFolderId) {
        const parent = db
          .prepare('SELECT id FROM cloud_folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
          .get(targetFolderId, user.id);
        if (!parent) {
          targetFolderId = null;
          restoredToRoot = true;
        }
      }
      const nextName = nextRestoredFileName(user.id, file.root_key, targetFolderId, file.name);
      db.prepare(
        'UPDATE cloud_files SET folder_id = ?, name = ?, deleted_at = NULL, updated_at = ? WHERE id = ?',
      ).run(targetFolderId, nextName, nowIso(), file.id);
      sendJson(res, 200, { ok: true, restoredToRoot, name: nextName });
      return true;
    }

    const folder = db.prepare('SELECT * FROM cloud_folders WHERE id = ?').get(id);
    if (!folder || folder.user_id !== user.id || folder.deleted_at == null) {
      throw httpError(404, 'Folder not found in trash.');
    }
    let targetParentId = folder.parent_id ?? null;
    let restoredToRoot = false;
    if (targetParentId) {
      const parent = db
        .prepare('SELECT id FROM cloud_folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
        .get(targetParentId, user.id);
      if (!parent) {
        targetParentId = null;
        restoredToRoot = true;
      }
    }
    const desc = cloudFolderDescendants(user.id, folder.id);
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE cloud_folders SET parent_id = ?, deleted_at = NULL WHERE id = ?').run(
        targetParentId,
        folder.id,
      );
      const restoreFolder = db.prepare('UPDATE cloud_folders SET deleted_at = NULL WHERE id = ?');
      const restoreFilesInFolder = db.prepare(
        'UPDATE cloud_files SET deleted_at = NULL WHERE user_id = ? AND folder_id = ?',
      );
      for (const fid of desc) {
        if (fid !== folder.id) restoreFolder.run(fid);
        restoreFilesInFolder.run(user.id, fid);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    sendJson(res, 200, { ok: true, restoredToRoot });
    return true;
  }

  if (pathname === '/api/cloud/trash/empty') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const trashedFiles = db
      .prepare('SELECT * FROM cloud_files WHERE user_id = ? AND deleted_at IS NOT NULL')
      .all(user.id);
    const trashedFolders = db
      .prepare('SELECT id FROM cloud_folders WHERE user_id = ? AND deleted_at IS NOT NULL')
      .all(user.id);
    for (const file of trashedFiles) {
      await permanentlyDeleteCloudFile(user.id, file);
    }
    for (const folder of trashedFolders) {
      db.prepare('DELETE FROM cloud_shares WHERE folder_id = ?').run(folder.id);
      db.prepare('DELETE FROM cloud_folders WHERE id = ?').run(folder.id);
    }
    sendJson(res, 200, {
      ok: true,
      deletedFiles: trashedFiles.length,
      deletedFolders: trashedFolders.length,
    });
    return true;
  }

  // ---- folders -------------------------------------------------------------
  if (pathname === '/api/cloud/folders') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const body = await readJson(req);
    const root = requireCloudRoot(typeof body.rootKey === 'string' ? body.rootKey : '');
    let parentId = null;
    if (body.parentId) {
      if (typeof body.parentId !== 'string' || !CLOUD_ID_RE.test(body.parentId)) {
        throw httpError(400, 'Invalid parent folder.');
      }
      const parent = db.prepare('SELECT * FROM cloud_folders WHERE id = ? AND deleted_at IS NULL').get(body.parentId);
      if (!parent || parent.user_id !== user.id) throw httpError(404, 'Parent folder not found.');
      parentId = parent.id;
    }
    const name = sanitizeCloudName(body.name, 'Thư mục');
    const template = body.template === 'md-project' ? 'md-project' : null;
    mkdirSync(join(root.path, user.id), { recursive: true });
    const id = uid('cfld');
    db.prepare(
      'INSERT INTO cloud_folders (id, user_id, root_key, parent_id, name, template) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, user.id, root.key, parentId, name, template);
    const folder = db.prepare('SELECT * FROM cloud_folders WHERE id = ?').get(id);
    sendJson(res, 201, { folder: mapCloudFolder(folder) });
    return true;
  }

  const folderDeleteMatch = pathname.match(/^\/api\/cloud\/folders\/([^/]+)$/);
  if (folderDeleteMatch) {
    if (method !== 'DELETE') throw httpError(405, 'Method not allowed.');
    const id = decodeURIComponent(folderDeleteMatch[1]);
    if (!CLOUD_ID_RE.test(id)) throw httpError(400, 'Invalid folder id.');
    const folder = db.prepare('SELECT * FROM cloud_folders WHERE id = ?').get(id);
    if (!folder || folder.user_id !== user.id) throw httpError(404, 'Folder not found.');
    const permanent = url.searchParams.get('permanent') === '1' || folder.deleted_at != null;
    if (permanent) {
      await permanentlyDeleteCloudFolder(user.id, id);
      sendJson(res, 200, { ok: true, permanent: true });
      return true;
    }
    softDeleteCloudFolder(user.id, id);
    sendJson(res, 200, { ok: true, trashed: true });
    return true;
  }

  // ---- files ---------------------------------------------------------------
  async function ensureTextFileContent(file) {
    if (!file || (file.kind !== 'md' && file.kind !== 'tex')) return file;
    if (file.content != null || !file.storage_path) return file;
    try {
      const buf = await readFile(file.storage_path);
      if (buf.length > CLOUD_TEXT_MAX_BYTES) return file;
      const text = buf.toString('utf8').replace(/^\uFEFF/, '');
      db.prepare(
        'UPDATE cloud_files SET content = ?, storage_path = NULL, size_bytes = 0 WHERE id = ?',
      ).run(text, file.id);
      await unlink(file.storage_path).catch(() => undefined);
      return db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(file.id) || { ...file, content: text, storage_path: null, size_bytes: 0 };
    } catch {
      return file;
    }
  }

  if (pathname === '/api/cloud/files/upload') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const folderIdParam = url.searchParams.get('folderId');
    const root = requireCloudRoot(url.searchParams.get('rootKey') || '');
    if (folderIdParam) {
      if (!CLOUD_ID_RE.test(folderIdParam)) throw httpError(400, 'Invalid folder.');
      const folder = db.prepare('SELECT * FROM cloud_folders WHERE id = ? AND deleted_at IS NULL').get(folderIdParam);
      if (!folder || folder.user_id !== user.id) throw httpError(404, 'Folder not found.');
    }
    const name = sanitizeCloudName(url.searchParams.get('name'), 'file');
    const kind = cloudFileKind(name);
    const buf = await readBinary(req, CLOUD_UPLOAD_MAX_BYTES);
    if (buf.length === 0) throw httpError(400, 'Cannot upload an empty file.');
    assertCloudQuota(user.id, user, buf.length);
    const id = uid('cfile');
    if ((kind === 'md' || kind === 'tex') && buf.length <= CLOUD_TEXT_MAX_BYTES) {
      const textContent = buf.toString('utf8').replace(/^\uFEFF/, '');
      db.prepare(
        `INSERT INTO cloud_files (id, user_id, folder_id, root_key, name, kind, source, content, storage_path, size_bytes)
         VALUES (?, ?, ?, ?, ?, ?, 'upload', ?, NULL, 0)`,
      ).run(id, user.id, folderIdParam || null, root.key, name, kind, textContent);
      const file = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(id);
      sendJson(res, 201, { file: mapCloudFile(file, { includeContent: true }) });
      return true;
    }
    const dir = join(root.path, user.id);
    mkdirSync(dir, { recursive: true });
    const storagePath = join(dir, id);
    await writeFile(storagePath, buf, { mode: 0o600 });
    db.prepare(
      `INSERT INTO cloud_files (id, user_id, folder_id, root_key, name, kind, source, content, storage_path, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?, 'upload', NULL, ?, ?)`,
    ).run(id, user.id, folderIdParam || null, root.key, name, kind, storagePath, buf.length);
    const file = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(id);
    sendJson(res, 201, { file: mapCloudFile(file) });
    return true;
  }

  if (pathname === '/api/cloud/files') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const body = await readJson(req);
    const root = requireCloudRoot(typeof body.rootKey === 'string' ? body.rootKey : '');
    let folderId = null;
    if (body.folderId) {
      if (typeof body.folderId !== 'string' || !CLOUD_ID_RE.test(body.folderId)) {
        throw httpError(400, 'Invalid folder.');
      }
      const folder = db.prepare('SELECT * FROM cloud_folders WHERE id = ? AND deleted_at IS NULL').get(body.folderId);
      if (!folder || folder.user_id !== user.id) throw httpError(404, 'Folder not found.');
      folderId = folder.id;
    }
    const name = sanitizeCloudName(body.name, 'untitled');
    const kind = cloudFileKind(name);
    if (kind !== 'tex' && kind !== 'md') {
      throw httpError(400, 'Only .tex and .md documents can be created here. Use upload for other files.');
    }
    const source = body.source === 'markdown' ? 'markdown' : 'latex';
    const content = typeof body.content === 'string' ? body.content : '';
    if (cloudTextBytes(content) > CLOUD_TEXT_MAX_BYTES) {
      throw httpError(413, 'Document is too large (2 MB limit).');
    }
    assertCloudQuota(user.id, user, cloudTextBytes(content));
    const id = uid('cfile');
    db.prepare(
      `INSERT INTO cloud_files (id, user_id, folder_id, root_key, name, kind, source, content, storage_path, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0)`,
    ).run(id, user.id, folderId, root.key, name, kind, source, content);
    const file = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(id);
    sendJson(res, 201, { file: mapCloudFile(file, { includeContent: true }) });
    return true;
  }

  const fileMatch = pathname.match(/^\/api\/cloud\/files\/([^/]+)(\/(share|compile|pdf|export-pdf))?$/);
  if (fileMatch) {
    const id = decodeURIComponent(fileMatch[1]);
    if (!CLOUD_ID_RE.test(id)) throw httpError(400, 'Invalid file id.');
    const sub = fileMatch[3] || null;

    if (sub === 'compile') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      const rawFile = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(id);
      if (!rawFile || rawFile.user_id !== user.id) throw httpError(404, 'File not found.');
      const file = await ensureTextFileContent(rawFile);
      if (file.kind !== 'tex' || file.content == null) {
        throw httpError(400, 'Only .tex documents can be compiled.');
      }
      const body = await readJson(req);
      const engine = body.engine === 'xelatex' ? 'xelatex' : body.engine === 'pdflatex' ? 'pdflatex' : null;
      if (!engine || !CLOUD_LATEX_ENGINES.has(engine)) {
        throw httpError(400, 'Engine must be pdflatex or xelatex.');
      }
      enforceRateLimit(
        `cloud-latex-compile:${user.id}`,
        30,
        5 * 60 * 1000,
        'Too many compilations in a short time. Please wait a few minutes.',
      );
      const result = await runCloudLatex(file, engine);
      if (!result.ok) {
        sendJson(res, 200, {
          ok: false,
          engine,
          actualEngine: result.actualEngine,
          error: result.error,
          errors: result.errors,
          warnings: result.warnings,
          log: result.log,
        });
        return true;
      }
      // Cache the freshly built PDF beside the binary store keyed by requested engine;
      // the pdf endpoint re-compiles lazily if this copy is absent or stale.
      const rootRow = cloudRootByKey(file.root_key);
      if (rootRow) {
        const dir = join(rootRow.path, file.user_id);
        mkdirSync(dir, { recursive: true });
        await writeFile(cloudLatexCachePath(rootRow, file.user_id, id, engine), result.pdf, { mode: 0o600 }).catch(
          () => undefined,
        );
      }
      // A successful compile also leaves a real PDF file beside the .tex
      // source (same folder/root, same base name) so it shows up in the
      // workspace sidebar and in Cloud like any uploaded file. Storage is
      // best-effort: a quota error must not fail an otherwise good build.
      let pdfFile = null;
      try {
        pdfFile = await storePdfBesideSource(file, result.pdf);
      } catch {
        pdfFile = null;
      }
      sendJson(res, 200, {
        ok: true,
        engine,
        actualEngine: result.actualEngine,
        warnings: result.warnings,
        pdfFile,
      });
      return true;
    }

    if (sub === 'export-pdf') {
      if (method !== 'POST') throw httpError(405, 'Method not allowed.');
      const rawFile = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(id);
      if (!rawFile || rawFile.user_id !== user.id) throw httpError(404, 'File not found.');
      const file = await ensureTextFileContent(rawFile);
      if (file.kind !== 'md' || file.content == null) {
        throw httpError(400, 'Only .md documents can be exported to PDF.');
      }
      enforceRateLimit(
        `cloud-markdown-export:${user.id}`,
        12,
        5 * 60 * 1000,
        'Too many PDF exports in a short time. Please wait a few minutes.',
      );
      const result = await runCloudMarkdownPdf(file);
      if (!result.ok) {
        sendJson(res, 200, { ok: false, error: result.error, log: result.log });
        return true;
      }
      let pdfFile = null;
      try {
        pdfFile = await storePdfBesideSource(file, result.pdf);
      } catch {
        pdfFile = null;
      }
      sendJson(res, 200, { ok: true, pdfFile });
      return true;
    }

    if (sub === 'pdf') {
      if (method !== 'GET') throw httpError(405, 'Method not allowed.');
      const rawFile = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(id);
      if (!rawFile || rawFile.user_id !== user.id) throw httpError(404, 'File not found.');
      const file = await ensureTextFileContent(rawFile);
      if (file.kind !== 'tex' || file.content == null) {
        throw httpError(400, 'Only .tex documents can be compiled.');
      }
      const engine = url.searchParams.get('engine') === 'xelatex' ? 'xelatex' : 'pdflatex';
      if (url.searchParams.get('cached') === '1') {
        const cached = await loadLatestCachedPdf(file, engine);
        if (!cached) {
          res.writeHead(204, SECURITY_HEADERS);
          res.end();
          return true;
        }
        sendPdfBuffer(res, cached, pdfNameFor(file.name));
        return true;
      }
      const rootRow = cloudRootByKey(file.root_key);
      const cachePath = rootRow ? cloudLatexCachePath(rootRow, file.user_id, id, engine) : null;
      let pdf = null;
      if (cachePath && existsSync(cachePath)) {
        try {
          const cacheStat = await stat(cachePath);
          const updatedMs = Date.parse(file.updated_at || '');
          if (!Number.isFinite(updatedMs) || cacheStat.mtimeMs >= updatedMs) {
            pdf = await readFile(cachePath);
          }
        } catch {
          pdf = null;
        }
      }
      if (!pdf) {
        const result = await runCloudLatex(file, engine);
        if (!result.ok) {
          sendJson(res, 422, { ok: false, engine, error: result.error, log: result.log });
          return true;
        }
        pdf = result.pdf;
        if (cachePath) {
          mkdirSync(join(rootRow.path, file.user_id), { recursive: true });
          await writeFile(cachePath, pdf, { mode: 0o600 }).catch(() => undefined);
        }
        try {
          await storePdfBesideSource(file, pdf);
        } catch {
          // Preview already succeeded; the sibling file is best-effort.
        }
      }
      sendPdfBuffer(res, pdf, pdfNameFor(file.name));
      return true;
    }

    if (sub === 'share') {
      if (method === 'POST') {
        const file = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND deleted_at IS NULL').get(id);
        if (!file || file.user_id !== user.id) throw httpError(404, 'File not found.');
        const body = await readJson(req);
        const permission = body.permission === 'edit' ? 'edit' : 'view';
        const existing = db
          .prepare('SELECT * FROM cloud_shares WHERE file_id = ? AND revoked_at IS NULL')
          .get(id);
        if (existing) {
          db.prepare('UPDATE cloud_shares SET permission = ? WHERE id = ?').run(permission, existing.id);
          sendJson(res, 200, { token: existing.token, permission, url: `/s/${existing.token}` });
          return true;
        }
        const token = uid('shr') + uid('shr');
        const shareId = uid('cshr');
        db.prepare(
          'INSERT INTO cloud_shares (id, token, folder_id, file_id, permission, created_by) VALUES (?, ?, NULL, ?, ?, ?)',
        ).run(shareId, token, id, permission, user.id);
        sendJson(res, 201, { token, permission, url: `/s/${token}` });
        return true;
      }
      throw httpError(405, 'Method not allowed.');
    }

    const rawFile = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(id);
    if (!rawFile || rawFile.user_id !== user.id) throw httpError(404, 'File not found.');
    if (method === 'DELETE') {
      const permanent = url.searchParams.get('permanent') === '1' || rawFile.deleted_at != null;
      if (permanent) {
        await permanentlyDeleteCloudFile(user.id, rawFile);
        sendJson(res, 200, { ok: true, permanent: true });
        return true;
      }
      softDeleteCloudFile(id);
      sendJson(res, 200, { ok: true, trashed: true });
      return true;
    }
    if (rawFile.deleted_at != null) throw httpError(404, 'File is in trash.');
    const file = await ensureTextFileContent(rawFile);
    if (method === 'GET') {
      sendJson(res, 200, { file: mapCloudFile(file, { includeContent: true }) });
      return true;
    }
    if (method === 'PUT') {
      const body = await readJson(req);
      const updates = [];
      const values = [];
      let delta = 0;
      if (typeof body.content === 'string') {
        if (file.content == null) throw httpError(400, 'Only text documents can be edited.');
        if (cloudTextBytes(body.content) > CLOUD_TEXT_MAX_BYTES) {
          throw httpError(413, 'Document is too large (2 MB limit).');
        }
        delta = cloudTextBytes(body.content) - cloudTextBytes(file.content);
        updates.push('content = ?');
        values.push(body.content);
      }
      if (typeof body.name === 'string' && body.name.trim()) {
        updates.push('name = ?', 'kind = ?');
        const nextName = sanitizeCloudName(body.name, file.name);
        const clash = db
          .prepare(
            `SELECT id FROM cloud_files
             WHERE user_id = ? AND id != ? AND root_key = ? AND deleted_at IS NULL
               AND ${file.folder_id ? 'folder_id = ?' : 'folder_id IS NULL'}
               AND lower(name) = lower(?)`,
          )
          .get(...(file.folder_id ? [user.id, id, file.root_key, file.folder_id, nextName] : [user.id, id, file.root_key, nextName]));
        if (clash) throw httpError(409, `Đã có file tên "${nextName}" trong thư mục này.`);
        values.push(nextName, cloudFileKind(nextName));
      }
      if (updates.length === 0) throw httpError(400, 'Nothing to update.');
      if (delta > 0) assertCloudQuota(user.id, user, delta);
      updates.push('updated_at = ?');
      values.push(nowIso(), id);
      db.prepare(`UPDATE cloud_files SET ${updates.join(', ')} WHERE id = ?`).run(...values);
      const fresh = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(id);
      sendJson(res, 200, { file: mapCloudFile(fresh, { includeContent: true }) });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  // ---- folder shares -------------------------------------------------------
  const folderShareMatch = pathname.match(/^\/api\/cloud\/folders\/([^/]+)\/share$/);
  if (folderShareMatch) {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const id = decodeURIComponent(folderShareMatch[1]);
    if (!CLOUD_ID_RE.test(id)) throw httpError(400, 'Invalid folder id.');
    const folder = db.prepare('SELECT * FROM cloud_folders WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!folder || folder.user_id !== user.id) throw httpError(404, 'Folder not found.');
    const body = await readJson(req);
    const permission = body.permission === 'edit' ? 'edit' : 'view';
    const existing = db
      .prepare('SELECT * FROM cloud_shares WHERE folder_id = ? AND revoked_at IS NULL')
      .get(id);
    if (existing) {
      db.prepare('UPDATE cloud_shares SET permission = ? WHERE id = ?').run(permission, existing.id);
      sendJson(res, 200, { token: existing.token, permission, url: `/s/${existing.token}` });
      return true;
    }
    const token = uid('shr') + uid('shr');
    const shareId = uid('cshr');
    db.prepare(
      'INSERT INTO cloud_shares (id, token, folder_id, file_id, permission, created_by) VALUES (?, ?, ?, NULL, ?, ?)',
    ).run(shareId, token, id, permission, user.id);
    sendJson(res, 201, { token, permission, url: `/s/${token}` });
    return true;
  }

  const shareRevokeMatch = pathname.match(/^\/api\/cloud\/shares\/([^/]+)$/);
  if (shareRevokeMatch && method === 'DELETE') {
    const token = decodeURIComponent(shareRevokeMatch[1]);
    const share = db.prepare('SELECT * FROM cloud_shares WHERE token = ?').get(token);
    if (!share || share.created_by !== user.id) throw httpError(404, 'Share not found.');
    db.prepare('UPDATE cloud_shares SET revoked_at = ? WHERE token = ?').run(nowIso(), token);
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

const GAME_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function listHiddenGameIds() {
  return db
    .prepare('SELECT game_id FROM hidden_games ORDER BY game_id ASC')
    .all()
    .map((r) => r.game_id);
}

async function handleGamesConfig(req, res, pathname, method) {
  if (pathname === '/api/games/hidden') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    sendJson(res, 200, { hiddenGameIds: listHiddenGameIds() });
    return true;
  }
  return false;
}

async function handleAdmin(req, res, pathname, method, url) {
  if (!pathname.startsWith('/api/admin/')) return false;

  if (pathname === '/api/admin/games/hidden') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const rows = db
      .prepare('SELECT game_id, hidden_by, hidden_at FROM hidden_games ORDER BY game_id ASC')
      .all();
    sendJson(res, 200, {
      hiddenGameIds: rows.map((r) => r.game_id),
      rows: rows.map((r) => ({
        gameId: r.game_id,
        hiddenBy: r.hidden_by ?? null,
        hiddenAt: r.hidden_at ? normalizeTimestamp(r.hidden_at) : null,
      })),
    });
    return true;
  }

  const gameVisAction = pathname.match(/^\/api\/admin\/games\/([^/]+)\/visibility$/);
  if (gameVisAction) {
    if (method !== 'PUT') throw httpError(405, 'Method not allowed.');
    const admin = requireAdmin(req);
    const gameId = decodeURIComponent(gameVisAction[1]).trim().toLowerCase();
    if (!gameId || gameId.length > 64 || !GAME_SLUG_RE.test(gameId)) {
      throw httpError(400, 'Invalid game id.');
    }
    const body = await readJson(req);
    const hidden = Boolean(body.hidden);
    if (hidden) {
      db.prepare(
        `INSERT OR REPLACE INTO hidden_games (game_id, hidden_by, hidden_at)
         VALUES (?, ?, ?)`,
      ).run(gameId, admin.username, nowIso());
    } else {
      db.prepare('DELETE FROM hidden_games WHERE game_id = ?').run(gameId);
    }
    logAccess({
      user: admin,
      eventType: hidden ? 'admin_hide_game' : 'admin_show_game',
      req,
      metadata: { gameId, hidden },
    });
    sendJson(res, 200, {
      ok: true,
      gameId,
      hidden,
      hiddenGameIds: listHiddenGameIds(),
    });
    return true;
  }

  if (pathname === '/api/admin/voice/turn-config') {
    if (method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, getVoiceTurnStatus());
      return true;
    }
    if (method === 'PUT') {
      const admin = requireAdmin(req);
      const body = await readJson(req);
      if (body.clear === true) {
        db.prepare('DELETE FROM ai_provider_config WHERE provider = ?').run('voice_turn');
        logAccess({ user: admin, eventType: 'admin_clear_turn_config', req });
        sendJson(res, 200, { ok: true, ...getVoiceTurnStatus() });
        return true;
      }

      const mode = String(body.mode || '').trim();
      let payload = null;
      let summary = '';

      if (mode === 'cloudflare') {
        const cfTokenId = String(body.cfTokenId || '').trim();
        const cfApiToken = String(body.cfApiToken || '').trim();
        if (!cfTokenId && !cfApiToken) {
          db.prepare('DELETE FROM ai_provider_config WHERE provider = ?').run('voice_turn');
          logAccess({ user: admin, eventType: 'admin_clear_turn_config', req });
          sendJson(res, 200, { ok: true, ...getVoiceTurnStatus() });
          return true;
        }
        if (cfTokenId.length < 6 || cfTokenId.length > 160 || cfApiToken.length < 10 || cfApiToken.length > 512) {
          throw httpError(400, 'Cloudflare TURN Token ID hoặc API Token không hợp lệ.');
        }
        const testServers = await fetchCloudflareTurnIceServers(cfTokenId, cfApiToken, 3600, true);
        if (!testServers || testServers.length === 0) {
          throw httpError(400, 'Không thể tạo credentials từ Cloudflare Calls TURN API. Hãy kiểm tra lại Token ID và API Token.');
        }
        payload = { mode: 'cloudflare', cfTokenId, cfApiToken };
        summary = `Cloudflare (${cfTokenId.slice(0, 6)}…${cfTokenId.slice(-4)})`;
      } else if (mode === 'static' || mode === 'secret') {
        const rawUrls = String(body.turnUrls || '').trim();
        const turnUrls = rawUrls
          .split(',')
          .map((u) => u.trim())
          .filter(Boolean);
        if (turnUrls.length === 0) {
          db.prepare('DELETE FROM ai_provider_config WHERE provider = ?').run('voice_turn');
          logAccess({ user: admin, eventType: 'admin_clear_turn_config', req });
          sendJson(res, 200, { ok: true, ...getVoiceTurnStatus() });
          return true;
        }
        if (!turnUrls.every((u) => /^turns?:\/\/?[^\s]+/i.test(u))) {
          throw httpError(400, 'TURN URLs phải bắt đầu bằng turn: hoặc turns: (phân cách bằng dấu phẩy).');
        }
        if (mode === 'static') {
          const username = String(body.username || '').trim();
          const credential = String(body.credential || '').trim();
          if (!username || !credential) {
            throw httpError(400, 'Cần nhập đầy đủ Username và Credential cho TURN static.');
          }
          payload = { mode: 'static', turnUrls, username, credential };
          summary = turnUrls[0];
        } else {
          const secret = String(body.secret || '').trim();
          if (secret.length < 6 || secret.length > 512) {
            throw httpError(400, 'Shared Secret của TURN không hợp lệ.');
          }
          payload = { mode: 'secret', turnUrls, secret };
          summary = turnUrls[0];
        }
      } else {
        throw httpError(400, 'Chế độ TURN không hợp lệ (cloudflare | static | secret).');
      }

      const tokenEnc = encryptReportSnapshot(JSON.stringify(payload), 'voice:turn:config');
      db.prepare(
        `INSERT INTO ai_provider_config (provider, account_id, token_enc, updated_by, updated_at)
         VALUES ('voice_turn', ?, ?, ?, ?)
         ON CONFLICT(provider) DO UPDATE SET
           account_id = excluded.account_id,
           token_enc = excluded.token_enc,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
      ).run(summary.slice(0, 160), tokenEnc, admin.id, nowIso());
      logAccess({
        user: admin,
        eventType: 'admin_save_turn_config',
        req,
        metadata: { mode, summary: summary.slice(0, 120) },
      });
      sendJson(res, 200, { ok: true, ...getVoiceTurnStatus() });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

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
      if (typeof body.storageQuotaGb === 'number' && Number.isFinite(body.storageQuotaGb)) {
        updates.push('storage_quota_gb = ?');
        values.push(Math.max(0, Math.min(1_000_000, body.storageQuotaGb)));
      }
      if (typeof body.cfAiEnabled === 'boolean') {
        updates.push('cf_ai_enabled = ?');
        values.push(body.cfAiEnabled ? 1 : 0);
      }
      if (typeof body.searchAiEnabled === 'boolean') {
        updates.push('search_ai_enabled = ?');
        values.push(body.searchAiEnabled ? 1 : 0);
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
          typeof body.storageQuotaGb === 'number'
            ? 'admin_set_storage_quota'
            : typeof body.cfAiEnabled === 'boolean'
              ? 'admin_set_cf_ai'
              : typeof body.searchAiEnabled === 'boolean'
                ? 'admin_set_search_ai'
                : body.isDisabled === true
                  ? 'admin_disable_user'
                  : body.isDisabled === false
                    ? 'admin_enable_user'
                    : 'admin_set_role',
        req,
        metadata: {
          targetUserId: targetId,
          targetUsername: target.username,
          ...(typeof body.storageQuotaGb === 'number'
            ? { storageQuotaGb: body.storageQuotaGb }
            : {}),
          ...(typeof body.cfAiEnabled === 'boolean' ? { cfAiEnabled: body.cfAiEnabled } : {}),
          ...(typeof body.searchAiEnabled === 'boolean'
            ? { searchAiEnabled: body.searchAiEnabled }
            : {}),
        },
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

  const BLOCKED_CLOUD_ROOT_PATHS = new Set([
    '/',
    '/proc',
    '/sys',
    '/dev',
    '/etc',
    '/usr',
    '/bin',
    '/sbin',
    '/lib',
    '/lib64',
    '/boot',
    '/run',
  ]);

  function findMountInfo(targetPath) {
    try {
      const raw = readFileSync('/proc/mounts', 'utf8');
      let best = null;
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        const parts = line.split(/\s+/);
        if (parts.length < 3) continue;
        const device = parts[0];
        const mountPoint = parts[1].replace(/\\040/g, ' ').replace(/\\011/g, '\t').replace(/\\134/g, '\\');
        const fsType = parts[2];
        const matches =
          mountPoint === '/' ||
          targetPath === mountPoint ||
          targetPath.startsWith(mountPoint.endsWith('/') ? mountPoint : `${mountPoint}/`);
        if (!matches) continue;
        if (!best || mountPoint.length > best.mountPoint.length) {
          best = { device, mountPoint, fsType };
        }
      }
      return best;
    } catch {
      return null;
    }
  }

  async function verifyCloudRootPath(rawPath, options = {}) {
    const cleanupCreatedDir = Boolean(options.cleanupCreatedDir);
    const excludeRootId = options.excludeRootId ?? null;
    const requestedPath = String(rawPath ?? '').trim();
    const startedAt = Date.now();
    const warnings = [];
    const checks = {
      validPath: false,
      directoryReady: false,
      writeOk: false,
      readBackOk: false,
      deleteOk: false,
    };
    const mount = {
      mountPoint: null,
      fsType: null,
      device: null,
      isContainerEphemeral: false,
      sameMountAsDefault: false,
    };
    const space = {
      totalGb: null,
      freeGb: null,
      availableGb: null,
    };

    const fail = (error, extra = {}) => ({
      ok: false,
      requestedPath,
      resolvedPath: extra.resolvedPath ?? null,
      existedBefore: Boolean(extra.existedBefore),
      checks,
      latencyMs: Date.now() - startedAt,
      mount,
      space,
      warnings,
      error,
    });

    if (!requestedPath || !requestedPath.startsWith('/') || requestedPath.includes('\0')) {
      return fail('Đường dẫn phải là đường dẫn tuyệt đối bắt đầu bằng "/".');
    }
    if (requestedPath.split('/').includes('..')) {
      return fail('Đường dẫn không được chứa thành phần "..".');
    }
    const normalized = resolve(requestedPath);
    if (BLOCKED_CLOUD_ROOT_PATHS.has(normalized)) {
      return fail(`Không được phép dùng thư mục hệ thống "${normalized}" làm ổ cứng Cloud.`);
    }
    for (const sysPrefix of ['/proc/', '/sys/', '/dev/', '/etc/', '/usr/', '/bin/', '/sbin/', '/boot/']) {
      if (normalized.startsWith(sysPrefix)) {
        return fail(`Không được phép dùng thư mục hệ thống "${normalized}" làm ổ cứng Cloud.`);
      }
    }
    checks.validPath = true;

    const existedBefore = existsSync(normalized);
    const createdAncestors = [];
    if (!existedBefore) {
      let cursor = normalized;
      while (cursor !== '/' && !existsSync(cursor)) {
        createdAncestors.push(cursor);
        const parent = dirname(cursor);
        if (parent === cursor) break;
        cursor = parent;
      }
    }

    const rollbackCreatedDirs = async () => {
      for (const dirPath of createdAncestors) {
        try {
          await rmdir(dirPath);
        } catch {
          // Stop removing once a directory is non-empty or cannot be removed.
          break;
        }
      }
    };

    let resolvedPath = null;
    try {
      if (existedBefore) {
        const info = await stat(normalized);
        if (!info.isDirectory()) {
          return fail(`"${normalized}" đang là một tệp, không phải thư mục.`);
        }
      } else {
        await mkdir(normalized, { recursive: true });
      }
      resolvedPath = await realpath(normalized);
      checks.directoryReady = true;
    } catch (err) {
      await rollbackCreatedDirs();
      return fail(
        `Không thể truy cập hoặc tạo thư mục "${normalized}": ${err instanceof Error ? err.message : String(err)}`,
        { existedBefore },
      );
    }

    // Detect duplicate canonical path already registered by another cloud root.
    const existingRoots = db.prepare('SELECT id, key, label, path FROM cloud_roots').all();
    for (const row of existingRoots) {
      if (excludeRootId && row.id === excludeRootId) continue;
      let otherResolved = row.path;
      try {
        otherResolved = await realpath(row.path);
      } catch {
        otherResolved = resolve(row.path);
      }
      if (otherResolved === resolvedPath) {
        if (!existedBefore) await rollbackCreatedDirs();
        return fail(
          `Đường dẫn "${resolvedPath}" trùng với ổ đã tồn tại "${row.key}" (${row.label}).`,
          { resolvedPath, existedBefore },
        );
      }
    }

    // Perform real write -> read-back -> size-check -> delete I/O probe inside a nested folder.
    const nonce = randomBytes(8).toString('hex');
    const probeDir = join(resolvedPath, `.orz-verify-${nonce}`);
    const probeFile = join(probeDir, 'probe.txt');
    const payload = `orz-cloud-verify:${nonce}:${Date.now()}`;
    const expectedBytes = Buffer.byteLength(payload, 'utf8');

    try {
      await mkdir(probeDir, { recursive: false });
      await writeFile(probeFile, payload, { encoding: 'utf8', mode: 0o600 });
      checks.writeOk = true;

      const readBack = await readFile(probeFile, 'utf8');
      const probeStat = await stat(probeFile);
      if (readBack !== payload || probeStat.size !== expectedBytes) {
        return fail('Dữ liệu đọc lại không khớp với dữ liệu đã ghi thử.', {
          resolvedPath,
          existedBefore,
        });
      }
      checks.readBackOk = true;

      await unlink(probeFile);
      await rmdir(probeDir);
      checks.deleteOk = true;
    } catch (err) {
      await rm(probeDir, { recursive: true, force: true }).catch(() => undefined);
      if (!existedBefore) await rollbackCreatedDirs();
      return fail(
        `Kiểm tra ghi/đọc/xóa thất bại tại "${resolvedPath}": ${err instanceof Error ? err.message : String(err)}`,
        { resolvedPath, existedBefore },
      );
    }

    const latencyMs = Date.now() - startedAt;

    // Inspect mount point and filesystem type.
    const mountInfo = findMountInfo(resolvedPath);
    if (mountInfo) {
      mount.mountPoint = mountInfo.mountPoint;
      mount.fsType = mountInfo.fsType;
      mount.device = mountInfo.device;
    }
    const inDocker = existsSync('/.dockerenv');
    mount.isContainerEphemeral = Boolean(
      inDocker && (mount.mountPoint === '/' || mount.fsType === 'overlay' || mount.fsType === 'tmpfs'),
    );
    if (mount.isContainerEphemeral) {
      warnings.push(
        `Đường dẫn "${resolvedPath}" đang nằm trên hệ thống tệp tạm của Docker container (${mount.fsType || 'overlay'} tại "${mount.mountPoint || '/'}"), KHÔNG phải ổ cứng host được mount. Dữ liệu sẽ mất khi rebuild/recreate container. Hãy mount đường dẫn này qua volumes trong docker-compose.yml trước.`,
      );
    }

    const defaultRoot = db
      .prepare("SELECT path FROM cloud_roots WHERE key = 'home' ORDER BY created_at ASC LIMIT 1")
      .get();
    if (defaultRoot?.path && mount.mountPoint) {
      try {
        const defaultResolved = await realpath(defaultRoot.path);
        const defaultMount = findMountInfo(defaultResolved);
        if (defaultMount?.mountPoint && defaultMount.mountPoint === mount.mountPoint) {
          mount.sameMountAsDefault = true;
          if (!mount.isContainerEphemeral) {
            warnings.push(
              `Lưu ý: ổ này dùng chung phân vùng (${mount.mountPoint}) với ổ gốc mặc định (/root).`,
            );
          }
        }
      } catch {
        // Ignore if default root cannot be resolved.
      }
    }

    // Inspect free space via statfs.
    try {
      const s = await statfs(resolvedPath);
      const bsize = Number(s.bsize);
      const round2 = (n) => Math.round((n / 1e9) * 100) / 100;
      space.totalGb = round2(Number(s.blocks) * bsize);
      space.freeGb = round2(Number(s.bfree) * bsize);
      space.availableGb = round2(Number(s.bavail) * bsize);
      if (space.availableGb < 1) {
        warnings.push(`Dung lượng trống rất thấp: chỉ còn ${space.availableGb.toFixed(2)} GB.`);
      }
    } catch {
      // Ignore if statfs is unsupported on this filesystem.
    }

    if (cleanupCreatedDir && !existedBefore) {
      await rollbackCreatedDirs();
    }

    return {
      ok: true,
      requestedPath,
      resolvedPath,
      existedBefore,
      checks,
      latencyMs,
      mount,
      space,
      warnings,
      error: null,
    };
  }

  const SKIP_FS_TYPES = new Set([
    'proc', 'sysfs', 'tmpfs', 'devtmpfs', 'devpts', 'cgroup', 'cgroup2',
    'mqueue', 'overlay', 'squashfs', 'nsfs', 'autofs', 'securityfs',
    'pstore', 'bpf', 'tracefs', 'debugfs', 'hugetlbfs', 'rpc_pipefs',
    'fusectl', 'configfs', 'efivarfs', 'ramfs', 'binfmt_misc',
    'fuse.portal', 'fuse.gvfsd-fuse',
  ]);
  const SKIP_MOUNT_POINTS = new Set([
    '/', '/boot', '/boot/efi', '/proc', '/sys', '/dev', '/run',
    '/etc', '/usr', '/var', '/lib', '/lib64', '/snap',
  ]);
  const SYNC_MAX_BINARY_BYTES = 500 * 1024 * 1024;

  function sanitizeSuggestedKey(rawName, usedKeys) {
    let base = String(rawName || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    if (!base || base === 'root') base = 'disk';
    let candidate = base;
    let idx = 2;
    while (usedKeys.has(candidate) || candidate === 'root') {
      candidate = `${base.slice(0, 24)}-${idx}`;
      idx += 1;
    }
    return candidate;
  }

  async function discoverMountedCloudDisks() {
    const inDocker = existsSync('/.dockerenv');
    const existingRows = db.prepare('SELECT id, key, label, path FROM cloud_roots').all();
    const resolvedRoots = [];
    for (const row of existingRows) {
      let rp = resolve(row.path);
      try {
        rp = await realpath(row.path);
      } catch {
        // Keep normalized fallback path
      }
      resolvedRoots.push({ ...row, resolvedPath: rp });
    }
    const usedKeys = new Set(existingRows.map((r) => String(r.key || '').toLowerCase()));
    const defaultRoot = resolvedRoots.find((r) => r.key === 'home') ?? resolvedRoots[0] ?? null;

    let raw = '';
    try {
      raw = readFileSync('/proc/mounts', 'utf8');
    } catch {
      return { inDocker, mounts: [] };
    }

    const seen = new Set();
    const mounts = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      const parts = line.split(/\s+/);
      if (parts.length < 4) continue;
      const device = parts[0];
      const mountPoint = parts[1].replace(/\\040/g, ' ').replace(/\\011/g, '\t').replace(/\\134/g, '\\');
      const fsType = parts[2];
      const opts = parts[3] || '';

      if (SKIP_FS_TYPES.has(fsType)) continue;
      if (SKIP_MOUNT_POINTS.has(mountPoint)) continue;
      if (
        mountPoint.startsWith('/proc/') ||
        mountPoint.startsWith('/sys/') ||
        mountPoint.startsWith('/dev/') ||
        mountPoint.startsWith('/etc/') ||
        mountPoint.startsWith('/snap/') ||
        (mountPoint.startsWith('/run/') && !mountPoint.startsWith('/run/media/'))
      ) {
        continue;
      }
      if (!inDocker) {
        const interesting =
          mountPoint.startsWith('/mnt/') ||
          mountPoint.startsWith('/media/') ||
          mountPoint.startsWith('/run/media/') ||
          mountPoint.startsWith('/disks/') ||
          mountPoint.startsWith('/storage/') ||
          mountPoint === '/data' ||
          mountPoint.startsWith('/data/');
        if (!interesting) continue;
      }

      let resolvedMount = mountPoint;
      try {
        const info = await stat(mountPoint);
        if (!info.isDirectory()) continue;
        resolvedMount = await realpath(mountPoint);
      } catch {
        continue;
      }
      if (seen.has(resolvedMount)) continue;
      seen.add(resolvedMount);

      let totalGb = null;
      let availableGb = null;
      try {
        const s = await statfs(resolvedMount);
        const bsize = Number(s.bsize);
        totalGb = Math.round(((Number(s.blocks) * bsize) / 1e9) * 100) / 100;
        availableGb = Math.round(((Number(s.bavail) * bsize) / 1e9) * 100) / 100;
      } catch {
        // Ignore statfs failures
      }

      const exactMatch = resolvedRoots.find((r) => r.resolvedPath === resolvedMount) ?? null;
      const containsDefaultRoot = Boolean(
        defaultRoot &&
          (defaultRoot.resolvedPath === resolvedMount ||
            defaultRoot.resolvedPath.startsWith(
              resolvedMount.endsWith('/') ? resolvedMount : `${resolvedMount}/`,
            )),
      );
      const readOnly = opts.split(',').includes('ro');
      const suggestedKey = exactMatch
        ? exactMatch.key
        : sanitizeSuggestedKey(basename(mountPoint), usedKeys);
      const suggestedLabel = exactMatch
        ? exactMatch.label
        : `Ổ ${basename(mountPoint) || 'disk'}`;

      mounts.push({
        path: resolvedMount,
        suggestedKey,
        suggestedLabel,
        fsType,
        device,
        readOnly,
        totalGb,
        availableGb,
        alreadyAdded: Boolean(exactMatch),
        existingKey: exactMatch?.key ?? null,
        containsDefaultRoot,
      });
    }

    mounts.sort((a, b) => Number(a.alreadyAdded) - Number(b.alreadyAdded) || a.path.localeCompare(b.path));
    return { inDocker, mounts };
  }

  async function validateSyncDiskPath(
    rawPath,
    { mustExist = false, allowInsideRegisteredRoot = false, allowRootExact = false } = {},
  ) {
    const clean = String(rawPath ?? '').trim();
    if (!clean || !clean.startsWith('/') || clean.includes('\0')) {
      throw httpError(400, 'Đường dẫn phải là đường dẫn tuyệt đối bắt đầu bằng "/".');
    }
    if (clean.split('/').includes('..')) {
      throw httpError(400, 'Đường dẫn không được chứa thành phần "..".');
    }
    const normalized = resolve(clean);
    if (BLOCKED_CLOUD_ROOT_PATHS.has(normalized)) {
      throw httpError(400, `Không được phép thao tác với thư mục hệ thống "${normalized}".`);
    }
    for (const sysPrefix of ['/proc/', '/sys/', '/dev/', '/etc/', '/usr/', '/bin/', '/sbin/', '/boot/']) {
      if (normalized.startsWith(sysPrefix)) {
        throw httpError(400, `Không được phép thao tác với thư mục hệ thống "${normalized}".`);
      }
    }
    let resolved = normalized;
    if (existsSync(normalized)) {
      resolved = await realpath(normalized);
    } else if (mustExist) {
      throw httpError(404, `Không tìm thấy đường dẫn "${normalized}".`);
    }
    const rootsList = db.prepare('SELECT key, path FROM cloud_roots').all();
    const internalUserIds = new Set(db.prepare('SELECT id FROM users').all().map((u) => u.id));
    for (const row of rootsList) {
      let rootReal = resolve(row.path);
      try {
        rootReal = await realpath(row.path);
      } catch {
        // keep resolved fallback
      }
      const prefix = rootReal.endsWith('/') ? rootReal : `${rootReal}/`;
      if (resolved === rootReal) {
        if (!allowRootExact) {
          throw httpError(
            400,
            `Không được chọn trực tiếp thư mục gốc của ổ "${row.key}" (${rootReal}). Hãy chọn một thư mục con (vd ${rootReal}/Export).`,
          );
        }
      } else if (resolved.startsWith(prefix)) {
        const firstSeg = resolved.slice(prefix.length).split('/')[0];
        if (internalUserIds.has(firstSeg)) {
          throw httpError(
            400,
            `Không được thao tác trực tiếp bên trong thư mục dữ liệu nội bộ của user "${firstSeg}" trên ổ "${row.key}".`,
          );
        }
        if (!allowInsideRegisteredRoot) {
          throw httpError(
            400,
            `Không được thao tác trực tiếp bên trong ổ "${row.key}" (${rootReal}).`,
          );
        }
      }
    }
    return resolved;
  }

  function parseSyncCloudSegments(rawFolderPath, rootKey) {
    const trimmed = String(rawFolderPath ?? '').trim().replace(/^\/+|\/+$/g, '');
    if (!trimmed) return [];
    const parts = trimmed
      .split('/')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const firstLower = parts[0].toLowerCase();
      if (firstLower === 'root' && (rootKey === 'home' || rootKey === 'root')) {
        parts.shift();
      } else if (firstLower === String(rootKey).toLowerCase()) {
        parts.shift();
      }
    }
    return parts.map((p) => sanitizeCloudName(p, 'folder'));
  }

  function ensureCloudFolderChain(userId, rootKey, startFolderId, segments) {
    let parentId = startFolderId ?? null;
    let created = 0;
    for (const rawSeg of segments) {
      const name = sanitizeCloudName(rawSeg, 'folder');
      const existing = db
        .prepare(
          `SELECT id FROM cloud_folders
           WHERE user_id = ? AND root_key = ? AND deleted_at IS NULL
             AND ${parentId ? 'parent_id = ?' : 'parent_id IS NULL'}
             AND lower(name) = lower(?)`,
        )
        .get(...(parentId ? [userId, rootKey, parentId, name] : [userId, rootKey, name]));
      if (existing) {
        parentId = existing.id;
        continue;
      }
      const id = uid('cfld');
      db.prepare(
        'INSERT INTO cloud_folders (id, user_id, root_key, parent_id, name, template) VALUES (?, ?, ?, ?, ?, NULL)',
      ).run(id, userId, rootKey, parentId, name);
      parentId = id;
      created += 1;
    }
    return { folderId: parentId, created };
  }

  async function transferBinaryFile(srcPath, destPath, { mode, expectedSize, maxCopyBytes = null }) {
    if (mode === 'move') {
      try {
        await rename(srcPath, destPath);
        const movedStat = await stat(destPath);
        return { method: 'rename', size: movedStat.size };
      } catch (err) {
        if (!err || err.code !== 'EXDEV') throw err;
        if (maxCopyBytes != null && expectedSize > maxCopyBytes) {
          throw new Error(
            `vượt giới hạn ${Math.round(maxCopyBytes / 1024 / 1024)} MB khi sao chép giữa 2 ổ/mount khác nhau.`,
          );
        }
      }
    }
    if (maxCopyBytes != null && expectedSize > maxCopyBytes) {
      throw new Error(`vượt giới hạn ${Math.round(maxCopyBytes / 1024 / 1024)} MB.`);
    }
    await copyFile(srcPath, destPath);
    const copiedStat = await stat(destPath);
    if (copiedStat.size !== expectedSize) {
      await unlink(destPath).catch(() => undefined);
      throw new Error('kích thước sau copy không khớp.');
    }
    return { method: 'copy', size: copiedStat.size };
  }

  async function importDiskToUserCloud({
    sourcePath,
    targetUserId,
    targetRootKey,
    targetFolderPath = '',
    mode = 'copy',
    conflict = 'skip',
    ignoreQuota = false,
    onProgress = null,
  }) {
    const targetUser = findUserById(db, targetUserId);
    if (!targetUser) throw httpError(404, 'Không tìm thấy user đích.');
    const rootRow = requireCloudRoot(targetRootKey);
    const resolvedSource = await validateSyncDiskPath(sourcePath, {
      mustExist: true,
      allowInsideRegisteredRoot: true,
      allowRootExact: true,
    });
    const srcStat = await stat(resolvedSource);
    const baseSegments = parseSyncCloudSegments(targetFolderPath, rootRow.key);
    const baseChain = ensureCloudFolderChain(targetUser.id, rootRow.key, null, baseSegments);

    const userDir = join(rootRow.path, targetUser.id);
    mkdirSync(userDir, { recursive: true });
    const resolvedUserDir = await realpath(userDir).catch(() => resolve(userDir));
    const internalUserIds = new Set(db.prepare('SELECT id FROM users').all().map((u) => u.id));
    const registeredRootReals = new Set();
    for (const row of db.prepare('SELECT path FROM cloud_roots').all()) {
      try {
        registeredRootReals.add(await realpath(row.path));
      } catch {
        registeredRootReals.add(resolve(row.path));
      }
    }

    let foldersCreated = baseChain.created;
    let filesImported = 0;
    let filesUpdated = 0;
    let filesSkipped = 0;
    let filesRenamed = 0;
    let filesCopied = 0;
    let bytesTransferred = 0;
    let processedFiles = 0;
    const errors = [];
    const createdSubDirsToPrune = [];

    onProgress?.({ phase: 'scanning', totalFiles: 0, processedFiles: 0, currentFile: null });

    const queue = [];
    if (srcStat.isFile()) {
      queue.push({ fullPath: resolvedSource, folderId: baseChain.folderId, fileName: basename(resolvedSource) });
    } else if (srcStat.isDirectory()) {
      const walk = async (dirPath, folderId) => {
        const isAtRegisteredRoot = registeredRootReals.has(dirPath);
        const entries = await readdir(dirPath, { withFileTypes: true });
        for (const ent of entries) {
          if (ent.name.startsWith('.orz-verify-')) continue;
          if (ent.isSymbolicLink()) continue;
          const childFull = join(dirPath, ent.name);
          if (ent.isDirectory()) {
            if (childFull === resolvedUserDir || (isAtRegisteredRoot && internalUserIds.has(ent.name))) {
              continue;
            }
            const sub = ensureCloudFolderChain(targetUser.id, rootRow.key, folderId, [ent.name]);
            foldersCreated += sub.created;
            createdSubDirsToPrune.push(childFull);
            await walk(childFull, sub.folderId);
          } else if (ent.isFile()) {
            queue.push({ fullPath: childFull, folderId, fileName: ent.name });
            if (queue.length % 200 === 0) {
              onProgress?.({ phase: 'scanning', totalFiles: queue.length, foldersCreated });
            }
          }
        }
      };
      await walk(resolvedSource, baseChain.folderId);
    } else {
      throw httpError(400, 'Đường dẫn nguồn phải là tệp hoặc thư mục.');
    }

    onProgress?.({
      phase: 'transferring',
      totalFiles: queue.length,
      processedFiles: 0,
      foldersCreated,
      currentFile: null,
    });

    for (const item of queue) {
      processedFiles += 1;
      try {
        const fStat = await stat(item.fullPath);
        const name = sanitizeCloudName(item.fileName, 'file');
        const kind = cloudFileKind(name);
        const existing = db
          .prepare(
            `SELECT * FROM cloud_files
             WHERE user_id = ? AND root_key = ? AND deleted_at IS NULL
               AND ${item.folderId ? 'folder_id = ?' : 'folder_id IS NULL'}
               AND lower(name) = lower(?)`,
          )
          .get(
            ...(item.folderId
              ? [targetUser.id, rootRow.key, item.folderId, name]
              : [targetUser.id, rootRow.key, name]),
          );
        if (existing && conflict === 'skip') {
          filesSkipped += 1;
          onProgress?.({
            phase: 'transferring',
            totalFiles: queue.length,
            processedFiles,
            currentFile: item.fileName,
            foldersCreated,
            filesImported,
            filesUpdated,
            filesSkipped,
            filesRenamed,
            filesCopied,
            bytesTransferred,
            errors: errors.slice(0, 50),
          });
          continue;
        }

        const isText = (kind === 'tex' || kind === 'md') && fStat.size <= CLOUD_TEXT_MAX_BYTES;
        let transferMethod = 'text';

        if (isText) {
          const text = (await readFile(item.fullPath, 'utf8')).replace(/^\uFEFF/, '');
          const textBytes = cloudTextBytes(text);
          const prevBytes = existing
            ? Number(existing.size_bytes) || (existing.content != null ? cloudTextBytes(existing.content) : 0)
            : 0;
          if (!ignoreQuota && textBytes > prevBytes) {
            assertCloudQuota(targetUser.id, targetUser, textBytes - prevBytes);
          }
          if (existing) {
            if (existing.storage_path) {
              await unlink(cloudBinaryPath(rootRow, targetUser.id, existing.id)).catch(() => undefined);
            }
            db.prepare(
              `UPDATE cloud_files
               SET name = ?, kind = ?, source = ?, content = ?, storage_path = NULL, size_bytes = 0, updated_at = ?
               WHERE id = ?`,
            ).run(name, kind, kind === 'md' ? 'markdown' : 'latex', text, nowIso(), existing.id);
            filesUpdated += 1;
          } else {
            const id = uid('cfile');
            db.prepare(
              `INSERT INTO cloud_files (id, user_id, folder_id, root_key, name, kind, source, content, storage_path, size_bytes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0)`,
            ).run(id, targetUser.id, item.folderId, rootRow.key, name, kind, kind === 'md' ? 'markdown' : 'latex', text);
            filesImported += 1;
          }
          filesCopied += 1;
          bytesTransferred += textBytes;
        } else {
          const prevBytes = existing
            ? Number(existing.size_bytes) || (existing.content != null ? cloudTextBytes(existing.content) : 0)
            : 0;
          if (!ignoreQuota && fStat.size > prevBytes) {
            assertCloudQuota(targetUser.id, targetUser, fStat.size - prevBytes);
          }
          const fileId = existing ? existing.id : uid('cfile');
          const destBinaryPath = join(userDir, fileId);
          const transferred = await transferBinaryFile(item.fullPath, destBinaryPath, {
            mode,
            expectedSize: fStat.size,
            maxCopyBytes: SYNC_MAX_BINARY_BYTES,
          });
          transferMethod = transferred.method;
          try {
            if (existing) {
              db.prepare(
                `UPDATE cloud_files
                 SET name = ?, kind = ?, source = 'upload', content = NULL, storage_path = ?, size_bytes = ?, updated_at = ?
                 WHERE id = ?`,
              ).run(name, kind, destBinaryPath, transferred.size, nowIso(), existing.id);
              filesUpdated += 1;
            } else {
              db.prepare(
                `INSERT INTO cloud_files (id, user_id, folder_id, root_key, name, kind, source, content, storage_path, size_bytes)
                 VALUES (?, ?, ?, ?, ?, ?, 'upload', NULL, ?, ?)`,
              ).run(fileId, targetUser.id, item.folderId, rootRow.key, name, kind, destBinaryPath, transferred.size);
              filesImported += 1;
            }
          } catch (dbErr) {
            if (transferMethod === 'rename' && !existing) {
              await rename(destBinaryPath, item.fullPath).catch(() => undefined);
            } else if (transferMethod === 'copy' && !existing) {
              await unlink(destBinaryPath).catch(() => undefined);
            }
            throw dbErr;
          }
          if (transferMethod === 'rename') filesRenamed += 1;
          else filesCopied += 1;
          bytesTransferred += transferred.size;
        }

        if (mode === 'move' && transferMethod !== 'rename') {
          await unlink(item.fullPath);
        }
      } catch (err) {
        errors.push(`${item.fileName}: ${err instanceof Error ? err.message : String(err)}`);
      }
      onProgress?.({
        phase: 'transferring',
        totalFiles: queue.length,
        processedFiles,
        currentFile: item.fileName,
        foldersCreated,
        filesImported,
        filesUpdated,
        filesSkipped,
        filesRenamed,
        filesCopied,
        bytesTransferred,
        errors: errors.slice(0, 50),
      });
    }

    if (mode === 'move' && srcStat.isDirectory() && errors.length === 0 && filesSkipped === 0) {
      onProgress?.({ phase: 'pruning', currentFile: null });
      for (const dirPath of createdSubDirsToPrune.reverse()) {
        await rmdir(dirPath).catch(() => undefined);
      }
    }

    return {
      ok: errors.length === 0,
      mode,
      sourcePath: resolvedSource,
      targetUser: targetUser.username,
      targetRootKey: rootRow.key,
      foldersCreated,
      filesImported,
      filesUpdated,
      filesSkipped,
      filesRenamed,
      filesCopied,
      bytesTransferred,
      errors,
    };
  }

  async function exportUserCloudToDisk({
    sourceUserId,
    sourceRootKey,
    sourceFolderPath = '',
    destPath,
    mode = 'copy',
    conflict = 'skip',
    allowEphemeral = false,
    onProgress = null,
  }) {
    onProgress?.({ phase: 'scanning', totalFiles: 0, processedFiles: 0, currentFile: null });
    const sourceUser = findUserById(db, sourceUserId);
    if (!sourceUser) throw httpError(404, 'Không tìm thấy user nguồn.');
    const rootRow = cloudRootByKey(sourceRootKey);
    if (!rootRow) throw httpError(404, 'Không tìm thấy ổ cứng Cloud nguồn.');

    await validateSyncDiskPath(destPath, {
      mustExist: false,
      allowInsideRegisteredRoot: true,
      allowRootExact: false,
    });
    const verification = await verifyCloudRootPath(destPath, { cleanupCreatedDir: false });
    if (!verification.ok) {
      throw httpError(400, verification.error || 'Đích xuất dữ liệu không hợp lệ hoặc không ghi được.');
    }
    if (verification.mount.isContainerEphemeral && !allowEphemeral) {
      throw httpError(
        400,
        verification.warnings[0] ||
          'Đường dẫn đích đang nằm trên filesystem tạm của Docker container. Hãy mount volume host trước.',
      );
    }
    const resolvedDest = verification.resolvedPath || resolve(destPath);

    const allFolders = db
      .prepare('SELECT * FROM cloud_folders WHERE user_id = ? AND root_key = ? AND deleted_at IS NULL')
      .all(sourceUser.id, rootRow.key);
    const folderById = new Map(allFolders.map((f) => [f.id, f]));

    const segments = parseSyncCloudSegments(sourceFolderPath, rootRow.key);
    let startFolderId = null;
    for (const seg of segments) {
      const hit = allFolders.find(
        (f) =>
          (f.parent_id ?? null) === startFolderId &&
          String(f.name).toLowerCase() === seg.toLowerCase(),
      );
      if (!hit) {
        throw httpError(404, `Không tìm thấy thư mục "${seg}" trong Cloud của @${sourceUser.username}.`);
      }
      startFolderId = hit.id;
    }

    const allowedFolderIds = new Set();
    if (startFolderId) {
      allowedFolderIds.add(startFolderId);
      let grew = true;
      while (grew) {
        grew = false;
        for (const f of allFolders) {
          if (f.parent_id && allowedFolderIds.has(f.parent_id) && !allowedFolderIds.has(f.id)) {
            allowedFolderIds.add(f.id);
            grew = true;
          }
        }
      }
    }

    const relFolderParts = (folderId) => {
      const parts = [];
      const seen = new Set();
      let cur = folderId;
      while (cur && cur !== startFolderId && !seen.has(cur)) {
        seen.add(cur);
        const row = folderById.get(cur);
        if (!row) break;
        parts.unshift(sanitizeCloudName(row.name, 'folder'));
        cur = row.parent_id ?? null;
      }
      return parts;
    };

    const allFiles = db
      .prepare('SELECT * FROM cloud_files WHERE user_id = ? AND root_key = ? AND deleted_at IS NULL')
      .all(sourceUser.id, rootRow.key)
      .filter((f) => (startFolderId ? f.folder_id && allowedFolderIds.has(f.folder_id) : true));

    let foldersCreated = 0;
    let filesExported = 0;
    let filesSkipped = 0;
    let filesRenamed = 0;
    let filesCopied = 0;
    let bytesTransferred = 0;
    let processedFiles = 0;
    const errors = [];

    onProgress?.({
      phase: 'transferring',
      totalFiles: allFiles.length,
      processedFiles: 0,
      currentFile: null,
    });

    for (const file of allFiles) {
      processedFiles += 1;
      try {
        const subParts = relFolderParts(file.folder_id);
        const outDir = subParts.length > 0 ? join(resolvedDest, ...subParts) : resolvedDest;
        if (!existsSync(outDir)) {
          await mkdir(outDir, { recursive: true });
          foldersCreated += 1;
        }
        const safeName = sanitizeCloudName(file.name, 'file');
        const outPath = join(outDir, safeName);
        if (existsSync(outPath) && conflict === 'skip') {
          filesSkipped += 1;
          onProgress?.({
            phase: 'transferring',
            totalFiles: allFiles.length,
            processedFiles,
            currentFile: file.name,
            foldersCreated,
            filesExported,
            filesSkipped,
            filesRenamed,
            filesCopied,
            bytesTransferred,
            errors: errors.slice(0, 50),
          });
          continue;
        }

        let expectedSize = 0;
        let transferMethod = 'text';
        let srcBinaryPath = null;
        if (file.content != null) {
          const buf = Buffer.from(file.content, 'utf8');
          expectedSize = buf.length;
          await writeFile(outPath, buf, { mode: 0o644 });
          const outStat = await stat(outPath);
          if (outStat.size !== expectedSize) {
            errors.push(`${file.name}: kích thước xuất ra không khớp.`);
            continue;
          }
          filesCopied += 1;
          bytesTransferred += outStat.size;
        } else {
          srcBinaryPath = cloudBinaryPath(rootRow, sourceUser.id, file.id);
          if (!existsSync(srcBinaryPath)) {
            errors.push(`${file.name}: không tìm thấy tệp nhị phân trên ổ nguồn.`);
            continue;
          }
          const sInfo = await stat(srcBinaryPath);
          const transferred = await transferBinaryFile(srcBinaryPath, outPath, {
            mode,
            expectedSize: sInfo.size,
            maxCopyBytes: null,
          });
          transferMethod = transferred.method;
          expectedSize = transferred.size;
          if (transferMethod === 'rename') filesRenamed += 1;
          else filesCopied += 1;
          bytesTransferred += expectedSize;
        }

        filesExported += 1;

        if (mode === 'move') {
          try {
            db.prepare('DELETE FROM cloud_shares WHERE file_id = ?').run(file.id);
            db.prepare('DELETE FROM cloud_files WHERE id = ?').run(file.id);
          } catch (dbErr) {
            if (transferMethod === 'rename' && srcBinaryPath) {
              await rename(outPath, srcBinaryPath).catch(() => undefined);
            }
            throw dbErr;
          }
          if (file.storage_path && srcBinaryPath && transferMethod !== 'rename') {
            await unlink(srcBinaryPath).catch(() => undefined);
          }
          if (file.kind === 'tex') {
            await cleanupLatexCache(rootRow, sourceUser.id, file.id);
          }
        }
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
      onProgress?.({
        phase: 'transferring',
        totalFiles: allFiles.length,
        processedFiles,
        currentFile: file.name,
        foldersCreated,
        filesExported,
        filesSkipped,
        filesRenamed,
        filesCopied,
        bytesTransferred,
        errors: errors.slice(0, 50),
      });
    }

    if (mode === 'move') {
      onProgress?.({ phase: 'pruning', currentFile: null });
      const candidates = allFolders.filter((f) => (startFolderId ? allowedFolderIds.has(f.id) : true));
      // Sort deepest first by parent chain length
      const depthOf = (id) => relFolderParts(id).length;
      candidates.sort((a, b) => depthOf(b.id) - depthOf(a.id));
      for (const folder of candidates) {
        const hasChildFolders = db
          .prepare('SELECT 1 FROM cloud_folders WHERE parent_id = ? LIMIT 1')
          .get(folder.id);
        const hasFiles = db
          .prepare('SELECT 1 FROM cloud_files WHERE folder_id = ? LIMIT 1')
          .get(folder.id);
        if (!hasChildFolders && !hasFiles) {
          db.prepare('DELETE FROM cloud_shares WHERE folder_id = ?').run(folder.id);
          db.prepare('DELETE FROM cloud_folders WHERE id = ?').run(folder.id);
        }
      }
    }

    return {
      ok: errors.length === 0,
      mode,
      destPath: resolvedDest,
      sourceUser: sourceUser.username,
      sourceRootKey: rootRow.key,
      foldersCreated,
      filesExported,
      filesSkipped,
      filesRenamed,
      filesCopied,
      bytesTransferred,
      errors,
    };
  }

  function readProcStatCpu() {
    try {
      const raw = readFileSync('/proc/stat', 'utf8');
      const firstLine = raw.split('\n')[0] || '';
      if (!firstLine.startsWith('cpu ')) return null;
      const parts = firstLine
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((v) => Number(v) || 0);
      if (parts.length < 4) return null;
      const idle = (parts[3] || 0) + (parts[4] || 0); // idle + iowait
      const total = parts.reduce((sum, v) => sum + v, 0);
      return { total, idle };
    } catch {
      return null;
    }
  }

  async function sampleCpuUsage() {
    const curr = readProcStatCpu();
    if (!curr) return null;
    const now = Date.now();
    if (lastCpuStatSample && now - lastCpuStatSample.at < 60_000 && curr.total > lastCpuStatSample.total) {
      const dTotal = curr.total - lastCpuStatSample.total;
      const dIdle = curr.idle - lastCpuStatSample.idle;
      lastCpuStatSample = { ...curr, at: now };
      return Math.max(0, Math.min(100, Math.round(((dTotal - dIdle) / dTotal) * 1000) / 10));
    }
    await new Promise((r) => setTimeout(r, 120));
    const curr2 = readProcStatCpu();
    if (!curr2 || curr2.total <= curr.total) {
      lastCpuStatSample = { ...curr, at: Date.now() };
      return null;
    }
    const dTotal = curr2.total - curr.total;
    const dIdle = curr2.idle - curr.idle;
    lastCpuStatSample = { ...curr2, at: Date.now() };
    return Math.max(0, Math.min(100, Math.round(((dTotal - dIdle) / dTotal) * 1000) / 10));
  }

  function readServerTemperatures() {
    const sensors = [];
    const seen = new Set();

    const classifyKind = (name, label) => {
      const hay = `${name} ${label}`;
      if (/coretemp|k10temp|zenpower|cpu_thermal|x86_pkg_temp|package|tctl|tdie|core\s*\d+/i.test(hay)) {
        return 'cpu';
      }
      if (/nvme|drivetemp|sata|hdd|ssd/i.test(hay)) {
        return 'disk';
      }
      return 'system';
    };

    const parseTempC = (rawStr) => {
      const n = Number(String(rawStr || '').trim());
      if (!Number.isFinite(n)) return null;
      const c = Math.abs(n) >= 1000 ? n / 1000 : n;
      if (c <= -20 || c >= 150 || c === 0) return null;
      return Math.round(c * 10) / 10;
    };

    const hwmonRoot = '/sys/class/hwmon';
    try {
      if (existsSync(hwmonRoot)) {
        for (const entry of readdirSync(hwmonRoot)) {
          const dir = join(hwmonRoot, entry);
          let chipName = entry;
          try {
            chipName = readFileSync(join(dir, 'name'), 'utf8').trim() || entry;
          } catch {
            // keep folder name
          }
          let files = [];
          try {
            files = readdirSync(dir);
          } catch {
            continue;
          }
          const inputs = files
            .filter((f) => /^temp\d+_input$/.test(f))
            .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
          for (const inputFile of inputs) {
            const idx = inputFile.match(/^temp(\d+)_input$/)[1];
            let tempC = null;
            try {
              tempC = parseTempC(readFileSync(join(dir, inputFile), 'utf8'));
            } catch {
              continue;
            }
            if (tempC == null) continue;
            let label = '';
            try {
              label = readFileSync(join(dir, `temp${idx}_label`), 'utf8').trim();
            } catch {
              label = '';
            }
            let highC = null;
            try {
              highC = parseTempC(readFileSync(join(dir, `temp${idx}_max`), 'utf8'));
            } catch {
              highC = null;
            }
            let critC = null;
            try {
              critC = parseTempC(readFileSync(join(dir, `temp${idx}_crit`), 'utf8'));
            } catch {
              critC = null;
            }
            const displayLabel = label ? `${chipName} · ${label}` : `${chipName} #${idx}`;
            const dedupKey = `${chipName.toLowerCase()}:${(label || idx).toLowerCase()}`;
            if (seen.has(dedupKey)) continue;
            seen.add(dedupKey);
            sensors.push({
              id: `${entry}-temp${idx}`,
              source: chipName,
              label: displayLabel,
              kind: classifyKind(chipName, label),
              tempC,
              highC,
              critC,
            });
          }
        }
      }
    } catch {
      // Ignore hwmon scan errors
    }

    const thermalRoot = '/sys/class/thermal';
    try {
      if (existsSync(thermalRoot)) {
        const hwmonEmpty = sensors.length === 0;
        const existingSources = new Set(sensors.map((s) => s.source.toLowerCase()));
        for (const entry of readdirSync(thermalRoot)) {
          if (!entry.startsWith('thermal_zone')) continue;
          const dir = join(thermalRoot, entry);
          let zoneType = entry;
          try {
            zoneType = readFileSync(join(dir, 'type'), 'utf8').trim() || entry;
          } catch {
            // keep folder name
          }
          if (!hwmonEmpty) {
            if (existingSources.has(zoneType.toLowerCase())) continue;
            if (/x86_pkg_temp/i.test(zoneType) && sensors.some((s) => s.kind === 'cpu')) continue;
            if (/acpitz/i.test(zoneType) && existingSources.has('acpitz')) continue;
          }
          let tempC = null;
          try {
            tempC = parseTempC(readFileSync(join(dir, 'temp'), 'utf8'));
          } catch {
            continue;
          }
          if (tempC == null) continue;
          const dedupKey = `zone:${zoneType.toLowerCase()}:${entry}`;
          if (seen.has(dedupKey)) continue;
          seen.add(dedupKey);
          sensors.push({
            id: entry,
            source: zoneType,
            label: zoneType,
            kind: classifyKind(zoneType, zoneType),
            tempC,
            highC: null,
            critC: null,
          });
        }
      }
    } catch {
      // Ignore thermal_zone scan errors
    }

    const kindRank = { cpu: 0, disk: 1, system: 2 };
    sensors.sort((a, b) => {
      if (kindRank[a.kind] !== kindRank[b.kind]) return kindRank[a.kind] - kindRank[b.kind];
      const aPkg = /package|tctl|tdie|x86_pkg_temp/i.test(a.label) ? 0 : 1;
      const bPkg = /package|tctl|tdie|x86_pkg_temp/i.test(b.label) ? 0 : 1;
      if (aPkg !== bPkg) return aPkg - bPkg;
      return b.tempC - a.tempC;
    });

    const trimmed = sensors.slice(0, 16);
    const cpuSensors = trimmed.filter((s) => s.kind === 'cpu');
    const pkgSensor = cpuSensors.find((s) => /package|tctl|tdie|x86_pkg_temp|cpu/i.test(s.label));
    const cpuTempC = pkgSensor
      ? pkgSensor.tempC
      : cpuSensors.length > 0
        ? Math.max(...cpuSensors.map((s) => s.tempC))
        : trimmed.length > 0
          ? trimmed[0].tempC
          : null;
    const maxTempC = trimmed.length > 0 ? Math.max(...trimmed.map((s) => s.tempC)) : null;
    return { cpuTempC, maxTempC, sensors: trimmed };
  }

  function readServerMemory() {
    const info = {};
    try {
      const raw = readFileSync('/proc/meminfo', 'utf8');
      for (const line of raw.split('\n')) {
        const m = line.match(/^([A-Za-z0-9_()]+):\s+(\d+)\s*kB/i);
        if (m) info[m[1]] = Number(m[2]) * 1024;
      }
    } catch {
      // Fallback to node:os below
    }
    const totalBytes = info.MemTotal || totalmem();
    const availableBytes =
      info.MemAvailable != null
        ? info.MemAvailable
        : info.MemFree != null
          ? info.MemFree + (info.Buffers || 0) + (info.Cached || 0)
          : freemem();
    const usedBytes = Math.max(0, totalBytes - availableBytes);
    const usedPercent = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : 0;
    const swapTotalBytes = info.SwapTotal || 0;
    const swapFreeBytes = info.SwapFree || 0;
    const swapUsedBytes = Math.max(0, swapTotalBytes - swapFreeBytes);
    const swapUsedPercent =
      swapTotalBytes > 0 ? Math.round((swapUsedBytes / swapTotalBytes) * 1000) / 10 : 0;
    return {
      totalBytes,
      availableBytes,
      usedBytes,
      usedPercent,
      swapTotalBytes,
      swapUsedBytes,
      swapUsedPercent,
      processRssBytes: process.memoryUsage().rss,
    };
  }

  async function readServerDisks(inDocker) {
    const disks = [];
    const coveredPaths = new Set();
    const rootRows = db.prepare('SELECT * FROM cloud_roots ORDER BY created_at ASC').all();

    const inspectFsPath = async (targetPath) => {
      try {
        const s = await statfs(targetPath);
        const bsize = Number(s.bsize);
        const totalBytes = Math.max(0, Number(s.blocks) * bsize);
        const availableBytes = Math.max(0, Number(s.bavail) * bsize);
        const freeBytes = Math.max(0, Number(s.bfree) * bsize);
        const usedBytes = Math.max(0, totalBytes - freeBytes);
        const usedPercent =
          totalBytes > 0 ? Math.round(((totalBytes - availableBytes) / totalBytes) * 1000) / 10 : 0;
        return { online: true, totalBytes, availableBytes, usedBytes, usedPercent };
      } catch {
        return { online: false, totalBytes: 0, availableBytes: 0, usedBytes: 0, usedPercent: 0 };
      }
    };

    const computeDiskStatus = ({ online, usedPercent, availableBytes, isContainerEphemeral }) => {
      if (!online) return 'offline';
      if (usedPercent >= 90 || availableBytes < 1e9) return 'critical';
      if (usedPercent >= 80 || isContainerEphemeral) return 'warn';
      return 'ok';
    };

    for (const row of rootRows) {
      let rp = resolve(row.path);
      try {
        rp = await realpath(row.path);
      } catch {
        // Keep normalized fallback
      }
      coveredPaths.add(rp);
      const mountInfo = findMountInfo(rp);
      if (mountInfo?.mountPoint) coveredPaths.add(mountInfo.mountPoint);
      const fsStat = await inspectFsPath(rp);
      const isContainerEphemeral = Boolean(
        inDocker && mountInfo?.fsType === 'overlay' && mountInfo?.mountPoint === '/',
      );
      const mountLabel = row.key === 'home' ? '/root' : `/${row.key}`;
      disks.push({
        id: `cloud-${row.id}`,
        name: `${mountLabel} · ${row.label}`,
        path: rp,
        device: mountInfo?.device ?? null,
        fsType: mountInfo?.fsType ?? null,
        isCloudRoot: true,
        cloudKey: row.key,
        enabled: row.enabled === 1,
        readOnly: false,
        isContainerEphemeral,
        ...fsStat,
        status: computeDiskStatus({ ...fsStat, isContainerEphemeral }),
      });
    }

    try {
      const discovered = await discoverMountedCloudDisks();
      for (const m of discovered.mounts) {
        if (coveredPaths.has(m.path) || m.alreadyAdded) continue;
        coveredPaths.add(m.path);
        const fsStat = await inspectFsPath(m.path);
        disks.push({
          id: `mount-${m.path}`,
          name: m.suggestedLabel,
          path: m.path,
          device: m.device || null,
          fsType: m.fsType || null,
          isCloudRoot: false,
          cloudKey: null,
          enabled: true,
          readOnly: Boolean(m.readOnly),
          isContainerEphemeral: false,
          ...fsStat,
          status: computeDiskStatus({ ...fsStat, isContainerEphemeral: false }),
        });
      }
    } catch {
      // Ignore discovery errors
    }

    if (!coveredPaths.has('/')) {
      const rootMount = findMountInfo('/');
      const fsStat = await inspectFsPath('/');
      if (fsStat.online) {
        disks.push({
          id: 'sys-root',
          name: 'Hệ thống (/)',
          path: '/',
          device: rootMount?.device ?? null,
          fsType: rootMount?.fsType ?? null,
          isCloudRoot: false,
          cloudKey: null,
          enabled: true,
          readOnly: false,
          isContainerEphemeral: false,
          ...fsStat,
          status: computeDiskStatus({ ...fsStat, isContainerEphemeral: false }),
        });
      }
    }

    return disks;
  }

  async function collectServerHealth() {
    const inDocker = existsSync('/.dockerenv');
    const cpuList = cpus();
    const [usagePercent, disks] = await Promise.all([
      sampleCpuUsage(),
      readServerDisks(inDocker),
    ]);
    const cpu = {
      usagePercent,
      cores: cpuList.length,
      model: cpuList[0]?.model?.trim() || 'Unknown CPU',
      speedMhz: cpuList[0]?.speed || null,
      loadAvg: loadavg().map((n) => Math.round(n * 100) / 100),
    };
    const temperatures = readServerTemperatures();
    const memory = readServerMemory();

    let hostUptimeSec = Math.floor(uptime());
    try {
      const rawUp = readFileSync('/proc/uptime', 'utf8').trim();
      const firstNum = Number(rawUp.split(/\s+/)[0]);
      if (Number.isFinite(firstNum) && firstNum >= 0) hostUptimeSec = Math.floor(firstNum);
    } catch {
      // fallback to os.uptime()
    }

    const hasCritDisk = disks.some((d) => d.status === 'offline' || d.status === 'critical');
    const hasWarnDisk = disks.some((d) => d.status === 'warn');
    let overall = 'ok';
    if (
      hasCritDisk ||
      (cpu.usagePercent ?? 0) >= 95 ||
      memory.usedPercent >= 95 ||
      (temperatures.cpuTempC ?? 0) >= 85
    ) {
      overall = 'critical';
    } else if (
      hasWarnDisk ||
      (cpu.usagePercent ?? 0) >= 80 ||
      memory.usedPercent >= 85 ||
      (temperatures.cpuTempC ?? 0) >= 75
    ) {
      overall = 'warn';
    }

    return {
      overall,
      collectedAt: nowIso(),
      system: {
        hostname: hostname(),
        platform: `${process.platform} ${process.arch}`,
        nodeVersion: process.version,
        inDocker,
        hostUptimeSec,
        apiUptimeSec: Math.floor(process.uptime()),
      },
      cpu,
      temperatures,
      memory,
      disks,
    };
  }

  if (pathname === '/api/admin/server-health') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const health = await collectServerHealth();
    sendJson(res, 200, health);
    return true;
  }

  if (pathname === '/api/admin/cloud-roots/discovered') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const result = await discoverMountedCloudDisks();
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/admin/cloud-sync/jobs') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    pruneCloudSyncJobs();
    const jobs = Array.from(cloudSyncJobs.values())
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, 10);
    sendJson(res, 200, { jobs });
    return true;
  }

  const syncJobMatch = pathname.match(/^\/api\/admin\/cloud-sync\/jobs\/([^/]+)$/);
  if (syncJobMatch) {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const jobId = decodeURIComponent(syncJobMatch[1]);
    const job = cloudSyncJobs.get(jobId);
    if (!job) throw httpError(404, 'Không tìm thấy tác vụ đồng bộ.');
    sendJson(res, 200, { job });
    return true;
  }

  if (pathname === '/api/admin/cloud-sync/import') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const admin = requireAdmin(req);
    const body = await readJson(req);
    const mode = body.mode === 'move' ? 'move' : 'copy';
    const conflict = body.conflict === 'overwrite' ? 'overwrite' : 'skip';
    const ignoreQuota = body.ignoreQuota === true;
    const sourcePath = String(body.sourcePath || '');
    const targetUserId = String(body.targetUserId || '');
    const targetRootKey = String(body.targetRootKey || '');
    const targetFolderPath = String(body.targetFolderPath || '');

    if (body.async === true) {
      const targetUser = findUserById(db, targetUserId);
      if (!targetUser) throw httpError(404, 'Không tìm thấy user đích.');
      const rootRow = requireCloudRoot(targetRootKey);
      const resolvedSource = await validateSyncDiskPath(sourcePath, {
        mustExist: true,
        allowInsideRegisteredRoot: true,
        allowRootExact: true,
      });
      pruneCloudSyncJobs();
      const job = {
        id: uid('syncjob'),
        kind: 'import',
        status: 'running',
        phase: 'scanning',
        mode,
        sourcePath: resolvedSource,
        destPath: rootRow.key === 'home' ? '/root' : `/${rootRow.key}`,
        username: targetUser.username,
        rootKey: rootRow.key,
        totalFiles: 0,
        processedFiles: 0,
        currentFile: null,
        foldersCreated: 0,
        filesImported: 0,
        filesUpdated: 0,
        filesExported: 0,
        filesSkipped: 0,
        filesRenamed: 0,
        filesCopied: 0,
        bytesTransferred: 0,
        errors: [],
        error: null,
        startedAt: nowIso(),
        finishedAt: null,
      };
      cloudSyncJobs.set(job.id, job);
      void (async () => {
        try {
          const result = await importDiskToUserCloud({
            sourcePath: resolvedSource,
            targetUserId,
            targetRootKey,
            targetFolderPath,
            mode,
            conflict,
            ignoreQuota,
            onProgress: (patch) => Object.assign(job, patch),
          });
          Object.assign(job, {
            status: 'done',
            phase: 'done',
            currentFile: null,
            foldersCreated: result.foldersCreated,
            filesImported: result.filesImported,
            filesUpdated: result.filesUpdated,
            filesSkipped: result.filesSkipped,
            filesRenamed: result.filesRenamed,
            filesCopied: result.filesCopied,
            bytesTransferred: result.bytesTransferred,
            errors: result.errors,
            finishedAt: nowIso(),
          });
          logAccess({
            user: admin,
            eventType: 'admin_cloud_import',
            req,
            metadata: {
              targetUserId,
              targetRootKey: result.targetRootKey,
              sourcePath: result.sourcePath,
              mode: result.mode,
              filesImported: result.filesImported,
              filesUpdated: result.filesUpdated,
              filesSkipped: result.filesSkipped,
              filesRenamed: result.filesRenamed,
              filesCopied: result.filesCopied,
              bytesTransferred: result.bytesTransferred,
            },
          });
        } catch (err) {
          job.status = 'error';
          job.phase = 'error';
          job.currentFile = null;
          job.error = err instanceof Error ? err.message : String(err);
          job.finishedAt = nowIso();
        }
      })();
      sendJson(res, 202, { job });
      return true;
    }

    const result = await importDiskToUserCloud({
      sourcePath,
      targetUserId,
      targetRootKey,
      targetFolderPath,
      mode,
      conflict,
      ignoreQuota,
    });
    logAccess({
      user: admin,
      eventType: 'admin_cloud_import',
      req,
      metadata: {
        targetUserId,
        targetRootKey: result.targetRootKey,
        sourcePath: result.sourcePath,
        mode: result.mode,
        filesImported: result.filesImported,
        filesUpdated: result.filesUpdated,
        filesSkipped: result.filesSkipped,
        bytesTransferred: result.bytesTransferred,
      },
    });
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/admin/cloud-sync/export') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const admin = requireAdmin(req);
    const body = await readJson(req);
    const mode = body.mode === 'move' ? 'move' : 'copy';
    const conflict = body.conflict === 'overwrite' ? 'overwrite' : 'skip';
    const allowEphemeral = body.allowEphemeral === true;
    const sourceUserId = String(body.sourceUserId || '');
    const sourceRootKey = String(body.sourceRootKey || '');
    const sourceFolderPath = String(body.sourceFolderPath || '');
    const destPath = String(body.destPath || '');

    if (body.async === true) {
      const sourceUser = findUserById(db, sourceUserId);
      if (!sourceUser) throw httpError(404, 'Không tìm thấy user nguồn.');
      const rootRow = cloudRootByKey(sourceRootKey);
      if (!rootRow) throw httpError(404, 'Không tìm thấy ổ cứng Cloud nguồn.');
      await validateSyncDiskPath(destPath, {
        mustExist: false,
        allowInsideRegisteredRoot: true,
        allowRootExact: false,
      });
      const verification = await verifyCloudRootPath(destPath, { cleanupCreatedDir: false });
      if (!verification.ok) {
        throw httpError(400, verification.error || 'Đích xuất dữ liệu không hợp lệ hoặc không ghi được.');
      }
      if (verification.mount.isContainerEphemeral && !allowEphemeral) {
        throw httpError(
          400,
          verification.warnings[0] ||
            'Đường dẫn đích đang nằm trên filesystem tạm của Docker container. Hãy mount volume host trước.',
        );
      }
      const resolvedDest = verification.resolvedPath || resolve(destPath);
      pruneCloudSyncJobs();
      const job = {
        id: uid('syncjob'),
        kind: 'export',
        status: 'running',
        phase: 'scanning',
        mode,
        sourcePath: rootRow.key === 'home' ? '/root' : `/${rootRow.key}`,
        destPath: resolvedDest,
        username: sourceUser.username,
        rootKey: rootRow.key,
        totalFiles: 0,
        processedFiles: 0,
        currentFile: null,
        foldersCreated: 0,
        filesImported: 0,
        filesUpdated: 0,
        filesExported: 0,
        filesSkipped: 0,
        filesRenamed: 0,
        filesCopied: 0,
        bytesTransferred: 0,
        errors: [],
        error: null,
        startedAt: nowIso(),
        finishedAt: null,
      };
      cloudSyncJobs.set(job.id, job);
      void (async () => {
        try {
          const result = await exportUserCloudToDisk({
            sourceUserId,
            sourceRootKey,
            sourceFolderPath,
            destPath: resolvedDest,
            mode,
            conflict,
            allowEphemeral,
            onProgress: (patch) => Object.assign(job, patch),
          });
          Object.assign(job, {
            status: 'done',
            phase: 'done',
            currentFile: null,
            foldersCreated: result.foldersCreated,
            filesExported: result.filesExported,
            filesSkipped: result.filesSkipped,
            filesRenamed: result.filesRenamed,
            filesCopied: result.filesCopied,
            bytesTransferred: result.bytesTransferred,
            errors: result.errors,
            finishedAt: nowIso(),
          });
          logAccess({
            user: admin,
            eventType: 'admin_cloud_export',
            req,
            metadata: {
              sourceUserId,
              sourceRootKey: result.sourceRootKey,
              destPath: result.destPath,
              mode: result.mode,
              filesExported: result.filesExported,
              filesSkipped: result.filesSkipped,
              filesRenamed: result.filesRenamed,
              filesCopied: result.filesCopied,
              bytesTransferred: result.bytesTransferred,
            },
          });
        } catch (err) {
          job.status = 'error';
          job.phase = 'error';
          job.currentFile = null;
          job.error = err instanceof Error ? err.message : String(err);
          job.finishedAt = nowIso();
        }
      })();
      sendJson(res, 202, { job });
      return true;
    }

    const result = await exportUserCloudToDisk({
      sourceUserId,
      sourceRootKey,
      sourceFolderPath,
      destPath,
      mode,
      conflict,
      allowEphemeral,
    });
    logAccess({
      user: admin,
      eventType: 'admin_cloud_export',
      req,
      metadata: {
        sourceUserId,
        sourceRootKey: result.sourceRootKey,
        destPath: result.destPath,
        mode: result.mode,
        filesExported: result.filesExported,
        filesSkipped: result.filesSkipped,
        bytesTransferred: result.bytesTransferred,
      },
    });
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/admin/cloud-roots/verify') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const body = await readJson(req);
    if (typeof body.rootId === 'string' && body.rootId.trim()) {
      const existing = db.prepare('SELECT * FROM cloud_roots WHERE id = ?').get(body.rootId.trim());
      if (!existing) throw httpError(404, 'Disk not found.');
      const verification = await verifyCloudRootPath(existing.path, {
        cleanupCreatedDir: false,
        excludeRootId: existing.id,
      });
      sendJson(res, 200, { verification });
      return true;
    }
    const pathToTest = typeof body.path === 'string' ? body.path.trim() : '';
    const verification = await verifyCloudRootPath(pathToTest, {
      cleanupCreatedDir: true,
    });
    sendJson(res, 200, { verification });
    return true;
  }

  const emptyCloudRootStats = () => ({
    activeFolders: 0,
    trashedFolders: 0,
    activeFiles: 0,
    trashedFiles: 0,
    totalBytes: 0,
  });

  const getCloudRootStatsMap = () => {
    const map = new Map();
    const ensure = (key) => {
      let entry = map.get(key);
      if (!entry) {
        entry = emptyCloudRootStats();
        map.set(key, entry);
      }
      return entry;
    };
    const folderRows = db
      .prepare(
        `SELECT root_key,
           SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS active_folders,
           SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trashed_folders
         FROM cloud_folders
         GROUP BY root_key`,
      )
      .all();
    for (const r of folderRows) {
      const entry = ensure(r.root_key);
      entry.activeFolders = Number(r.active_folders) || 0;
      entry.trashedFolders = Number(r.trashed_folders) || 0;
    }
    const fileRows = db
      .prepare(
        `SELECT root_key,
           SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS active_files,
           SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trashed_files,
           COALESCE(SUM(size_bytes), 0) + COALESCE(SUM(CASE WHEN content IS NOT NULL THEN LENGTH(CAST(content AS BLOB)) ELSE 0 END), 0) AS total_bytes
         FROM cloud_files
         GROUP BY root_key`,
      )
      .all();
    for (const r of fileRows) {
      const entry = ensure(r.root_key);
      entry.activeFiles = Number(r.active_files) || 0;
      entry.trashedFiles = Number(r.trashed_files) || 0;
      entry.totalBytes = Number(r.total_bytes) || 0;
    }
    return map;
  };

  const getSingleCloudRootStats = (rootKey) => {
    const fRow = db
      .prepare(
        `SELECT
           SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS active_folders,
           SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trashed_folders
         FROM cloud_folders WHERE root_key = ?`,
      )
      .get(rootKey);
    const fileRow = db
      .prepare(
        `SELECT
           SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS active_files,
           SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trashed_files,
           COALESCE(SUM(size_bytes), 0) + COALESCE(SUM(CASE WHEN content IS NOT NULL THEN LENGTH(CAST(content AS BLOB)) ELSE 0 END), 0) AS total_bytes
         FROM cloud_files WHERE root_key = ?`,
      )
      .get(rootKey);
    return {
      activeFolders: Number(fRow?.active_folders) || 0,
      trashedFolders: Number(fRow?.trashed_folders) || 0,
      activeFiles: Number(fileRow?.active_files) || 0,
      trashedFiles: Number(fileRow?.trashed_files) || 0,
      totalBytes: Number(fileRow?.total_bytes) || 0,
    };
  };

  const mapCloudRootRow = (row, statsMap) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    path: row.path,
    enabled: row.enabled === 1,
    createdAt: normalizeTimestamp(row.created_at),
    stats: statsMap ? statsMap.get(row.key) ?? emptyCloudRootStats() : getSingleCloudRootStats(row.key),
  });

  const cloudRootItemsMatch = pathname.match(/^\/api\/admin\/cloud-roots\/([^/]+)\/items$/);
  if (cloudRootItemsMatch) {
    requireAdmin(req);
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const rootId = decodeURIComponent(cloudRootItemsMatch[1]);
    const existing = db.prepare('SELECT * FROM cloud_roots WHERE id = ?').get(rootId);
    if (!existing) throw httpError(404, 'Disk not found.');

    const mountPrefix = existing.key === 'home' ? '/root' : `/${existing.key}`;
    const folderRows = db
      .prepare(
        `SELECT f.id, f.user_id, f.parent_id, f.name, f.deleted_at, f.updated_at,
                u.username, u.display_name
         FROM cloud_folders f
         LEFT JOIN users u ON u.id = f.user_id
         WHERE f.root_key = ?
         ORDER BY (f.deleted_at IS NOT NULL) ASC, lower(f.name) ASC`,
      )
      .all(existing.key);
    const fileRows = db
      .prepare(
        `SELECT f.id, f.user_id, f.folder_id, f.name, f.kind, f.deleted_at, f.updated_at,
                CASE WHEN f.storage_path IS NOT NULL THEN COALESCE(f.size_bytes, 0)
                     ELSE COALESCE(LENGTH(CAST(f.content AS BLOB)), 0) END AS computed_bytes,
                u.username, u.display_name
         FROM cloud_files f
         LEFT JOIN users u ON u.id = f.user_id
         WHERE f.root_key = ?
         ORDER BY (f.deleted_at IS NOT NULL) ASC, lower(f.name) ASC`,
      )
      .all(existing.key);

    const folderById = new Map(folderRows.map((f) => [f.id, f]));
    const folderPathCache = new Map();
    const resolveFolderPath = (folderId) => {
      if (!folderId) return mountPrefix;
      if (folderPathCache.has(folderId)) return folderPathCache.get(folderId);
      const parts = [];
      const visited = new Set();
      let curr = folderById.get(folderId);
      let orphan = false;
      while (curr) {
        if (visited.has(curr.id)) {
          orphan = true;
          break;
        }
        visited.add(curr.id);
        parts.unshift(curr.name);
        if (!curr.parent_id) break;
        const next = folderById.get(curr.parent_id);
        if (!next) {
          orphan = true;
          break;
        }
        curr = next;
      }
      const resolved = orphan
        ? `${mountPrefix}/(thư mục đã mất)${parts.length ? `/${parts.join('/')}` : ''}`
        : `${mountPrefix}${parts.length ? `/${parts.join('/')}` : ''}`;
      folderPathCache.set(folderId, resolved);
      return resolved;
    };

    let activeFolders = 0;
    let trashedFolders = 0;
    let activeFiles = 0;
    let trashedFiles = 0;
    let totalBytes = 0;
    const byUserMap = new Map();
    const ensureUser = (userId, username, displayName) => {
      let entry = byUserMap.get(userId);
      if (!entry) {
        entry = {
          userId,
          username: username || userId,
          displayName: displayName || username || userId,
          activeFolders: 0,
          trashedFolders: 0,
          activeFiles: 0,
          trashedFiles: 0,
          totalBytes: 0,
        };
        byUserMap.set(userId, entry);
      }
      return entry;
    };

    const folderItems = folderRows.map((f) => {
      const trashed = Boolean(f.deleted_at);
      const uEntry = ensureUser(f.user_id, f.username, f.display_name);
      if (trashed) {
        trashedFolders += 1;
        uEntry.trashedFolders += 1;
      } else {
        activeFolders += 1;
        uEntry.activeFolders += 1;
      }
      return {
        id: f.id,
        userId: f.user_id,
        username: f.username || f.user_id,
        displayName: f.display_name || f.username || f.user_id,
        name: f.name,
        path: resolveFolderPath(f.id),
        trashed,
        deletedAt: normalizeTimestamp(f.deleted_at),
        updatedAt: normalizeTimestamp(f.updated_at),
      };
    });

    const fileItems = fileRows.map((f) => {
      const trashed = Boolean(f.deleted_at);
      const sizeBytes = Number(f.computed_bytes) || 0;
      const uEntry = ensureUser(f.user_id, f.username, f.display_name);
      totalBytes += sizeBytes;
      uEntry.totalBytes += sizeBytes;
      if (trashed) {
        trashedFiles += 1;
        uEntry.trashedFiles += 1;
      } else {
        activeFiles += 1;
        uEntry.activeFiles += 1;
      }
      let filePath;
      if (!f.folder_id) {
        filePath = `${mountPrefix}/${f.name}`;
      } else if (!folderById.has(f.folder_id)) {
        filePath = `${mountPrefix}/(thư mục đã mất)/${f.name}`;
      } else {
        filePath = `${resolveFolderPath(f.folder_id)}/${f.name}`;
      }
      return {
        id: f.id,
        userId: f.user_id,
        username: f.username || f.user_id,
        displayName: f.display_name || f.username || f.user_id,
        name: f.name,
        kind: f.kind || 'file',
        path: filePath,
        sizeBytes,
        trashed,
        deletedAt: normalizeTimestamp(f.deleted_at),
        updatedAt: normalizeTimestamp(f.updated_at),
      };
    });

    const sortByTrashThenPath = (a, b) => {
      if (a.trashed !== b.trashed) return a.trashed ? 1 : -1;
      return a.path.localeCompare(b.path, 'vi', { sensitivity: 'base' });
    };
    folderItems.sort(sortByTrashThenPath);
    fileItems.sort(sortByTrashThenPath);

    const byUser = Array.from(byUserMap.values()).sort(
      (a, b) =>
        b.activeFiles +
        b.activeFolders +
        b.trashedFiles +
        b.trashedFolders -
        (a.activeFiles + a.activeFolders + a.trashedFiles + a.trashedFolders),
    );

    const MAX_PREVIEW_ITEMS = 200;
    const truncated = folderItems.length > MAX_PREVIEW_ITEMS || fileItems.length > MAX_PREVIEW_ITEMS;

    sendJson(res, 200, {
      root: mapCloudRootRow(existing),
      summary: {
        activeFolders,
        trashedFolders,
        activeFiles,
        trashedFiles,
        totalBytes,
        userCount: byUser.length,
      },
      byUser,
      folders: folderItems.slice(0, MAX_PREVIEW_ITEMS),
      files: fileItems.slice(0, MAX_PREVIEW_ITEMS),
      truncated,
    });
    return true;
  }

  const cloudRootPurgeTrashMatch = pathname.match(/^\/api\/admin\/cloud-roots\/([^/]+)\/purge-trash$/);
  if (cloudRootPurgeTrashMatch) {
    const admin = requireAdmin(req);
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const rootId = decodeURIComponent(cloudRootPurgeTrashMatch[1]);
    const existing = db.prepare('SELECT * FROM cloud_roots WHERE id = ?').get(rootId);
    if (!existing) throw httpError(404, 'Disk not found.');

    const trashedFiles = db
      .prepare('SELECT * FROM cloud_files WHERE root_key = ? AND deleted_at IS NOT NULL')
      .all(existing.key);
    const trashedFolders = db
      .prepare('SELECT id FROM cloud_folders WHERE root_key = ? AND deleted_at IS NOT NULL')
      .all(existing.key);

    for (const f of trashedFiles) {
      if (f.storage_path) await unlink(cloudBinaryPath(existing, f.user_id, f.id)).catch(() => undefined);
      if (f.kind === 'tex') await cleanupLatexCache(existing, f.user_id, f.id);
    }

    let purgedFolders = 0;
    db.exec('BEGIN');
    try {
      const delFileShare = db.prepare('DELETE FROM cloud_shares WHERE file_id = ?');
      const delFile = db.prepare('DELETE FROM cloud_files WHERE id = ?');
      for (const f of trashedFiles) {
        delFileShare.run(f.id);
        delFile.run(f.id);
      }

      const activeFolderParents = new Set(
        db
          .prepare('SELECT DISTINCT parent_id FROM cloud_folders WHERE root_key = ? AND deleted_at IS NULL AND parent_id IS NOT NULL')
          .all(existing.key)
          .map((r) => r.parent_id),
      );
      const activeFileParents = new Set(
        db
          .prepare('SELECT DISTINCT folder_id FROM cloud_files WHERE root_key = ? AND deleted_at IS NULL AND folder_id IS NOT NULL')
          .all(existing.key)
          .map((r) => r.folder_id),
      );
      const delFolderShare = db.prepare('DELETE FROM cloud_shares WHERE folder_id = ?');
      const delFolder = db.prepare('DELETE FROM cloud_folders WHERE id = ?');
      for (const fld of trashedFolders) {
        if (activeFolderParents.has(fld.id) || activeFileParents.has(fld.id)) continue;
        delFolderShare.run(fld.id);
        delFolder.run(fld.id);
        purgedFolders += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    logAccess({
      user: admin,
      eventType: 'admin_purge_cloud_root_trash',
      req,
      metadata: {
        rootId,
        rootKey: existing.key,
        purgedFolders,
        purgedFiles: trashedFiles.length,
      },
    });
    sendJson(res, 200, { ok: true, purgedFolders, purgedFiles: trashedFiles.length });
    return true;
  }

  const cloudRootsMatch = pathname.match(/^\/api\/admin\/cloud-roots(?:\/([^/]+))?$/);
  if (cloudRootsMatch) {
    const admin = requireAdmin(req);
    const rootId = cloudRootsMatch[1] ? decodeURIComponent(cloudRootsMatch[1]) : null;
    const mapRoot = mapCloudRootRow;
    if (!rootId) {
      if (method === 'GET') {
        const statsMap = getCloudRootStatsMap();
        const rows = db
          .prepare('SELECT * FROM cloud_roots ORDER BY created_at ASC')
          .all()
          .map((row) => mapRoot(row, statsMap));
        sendJson(res, 200, { roots: rows });
        return true;
      }
      if (method === 'POST') {
        const body = await readJson(req);
        const key = typeof body.key === 'string' ? body.key.trim().toLowerCase() : '';
        const label = typeof body.label === 'string' ? body.label.trim().slice(0, 60) : '';
        const rootPath = typeof body.path === 'string' ? body.path.trim() : '';
        if (!/^[a-z0-9_-]{1,32}$/.test(key)) throw httpError(400, 'Key must be 1-32 lowercase letters, digits, _ or -.');
        if (key === 'root') throw httpError(400, 'Key "root" được dành riêng cho ổ gốc mặc định (/root).');
        if (!label) throw httpError(400, 'Label is required.');
        if (!rootPath.startsWith('/')) throw httpError(400, 'Path must be absolute.');
        if (cloudRootByKey(key)) throw httpError(409, 'A disk with this key already exists.');
        const verification = await verifyCloudRootPath(rootPath, { cleanupCreatedDir: false });
        if (!verification.ok) {
          sendJson(res, 400, {
            error: verification.error || 'Không thể xác minh vị trí lưu trữ.',
            verification,
          });
          return true;
        }
        if (verification.mount.isContainerEphemeral && body.allowEphemeral !== true) {
          if (!verification.existedBefore && verification.resolvedPath) {
            await rmdir(verification.resolvedPath).catch(() => undefined);
          }
          sendJson(res, 400, {
            error:
              verification.warnings[0] ||
              'Đường dẫn chưa được mount từ ổ cứng máy chủ vào Docker container.',
            code: 'EPHEMERAL_CONTAINER_FS',
            verification,
          });
          return true;
        }
        const canonicalPath = verification.resolvedPath || rootPath;
        const id = uid('root');
        db.prepare('INSERT INTO cloud_roots (id, key, label, path, enabled) VALUES (?, ?, ?, ?, 1)').run(
          id,
          key,
          label,
          canonicalPath,
        );
        logAccess({
          user: admin,
          eventType: 'admin_create_cloud_root',
          req,
          metadata: {
            rootKey: key,
            rootPath: canonicalPath,
            fsType: verification.mount.fsType,
            mountPoint: verification.mount.mountPoint,
            availableGb: verification.space.availableGb,
            latencyMs: verification.latencyMs,
          },
        });
        const fresh = db.prepare('SELECT * FROM cloud_roots WHERE id = ?').get(id);
        sendJson(res, 201, { root: mapRoot(fresh), verification });
        return true;
      }
      throw httpError(405, 'Method not allowed.');
    }
    const existing = db.prepare('SELECT * FROM cloud_roots WHERE id = ?').get(rootId);
    if (!existing) throw httpError(404, 'Disk not found.');
    if (method === 'PATCH') {
      const body = await readJson(req);
      const updates = [];
      const values = [];
      let verification = null;
      if (typeof body.label === 'string' && body.label.trim()) {
        updates.push('label = ?');
        values.push(body.label.trim().slice(0, 60));
      }
      if (typeof body.enabled === 'boolean') {
        updates.push('enabled = ?');
        values.push(body.enabled ? 1 : 0);
      }
      if (typeof body.path === 'string' && body.path.trim()) {
        const nextPath = body.path.trim();
        if (!nextPath.startsWith('/')) throw httpError(400, 'Path must be absolute.');
        verification = await verifyCloudRootPath(nextPath, {
          cleanupCreatedDir: false,
          excludeRootId: rootId,
        });
        if (!verification.ok) {
          sendJson(res, 400, {
            error: verification.error || 'Không thể xác minh vị trí lưu trữ mới.',
            verification,
          });
          return true;
        }
        if (verification.mount.isContainerEphemeral && body.allowEphemeral !== true) {
          if (!verification.existedBefore && verification.resolvedPath) {
            await rmdir(verification.resolvedPath).catch(() => undefined);
          }
          sendJson(res, 400, {
            error:
              verification.warnings[0] ||
              'Đường dẫn chưa được mount từ ổ cứng máy chủ vào Docker container.',
            code: 'EPHEMERAL_CONTAINER_FS',
            verification,
          });
          return true;
        }
        updates.push('path = ?');
        values.push(verification.resolvedPath || nextPath);
      }
      if (updates.length === 0) throw httpError(400, 'Nothing to update.');
      values.push(rootId);
      db.prepare(`UPDATE cloud_roots SET ${updates.join(', ')} WHERE id = ?`).run(...values);
      logAccess({
        user: admin,
        eventType: 'admin_update_cloud_root',
        req,
        metadata: {
          rootId,
          rootKey: existing.key,
          ...body,
          ...(verification
            ? {
                fsType: verification.mount.fsType,
                mountPoint: verification.mount.mountPoint,
                availableGb: verification.space.availableGb,
              }
            : {}),
        },
      });
      const fresh = db.prepare('SELECT * FROM cloud_roots WHERE id = ?').get(rootId);
      sendJson(res, 200, { root: mapRoot(fresh), ...(verification ? { verification } : {}) });
      return true;
    }
    if (method === 'DELETE') {
      if (existing.key === 'home') {
        throw httpError(400, 'Không thể xóa ổ gốc mặc định (/root).');
      }
      const force = url.searchParams.get('force') === '1';
      const confirmKey = (url.searchParams.get('confirmKey') || '').trim().toLowerCase();
      const mountPath = `/${existing.key}`;
      const stats = getSingleCloudRootStats(existing.key);
      const totalFolders = stats.activeFolders + stats.trashedFolders;
      const totalFiles = stats.activeFiles + stats.trashedFiles;
      const totalTrashed = stats.trashedFolders + stats.trashedFiles;

      if (!force) {
        if (totalFolders > 0 || totalFiles > 0) {
          const trashNote =
            totalTrashed > 0
              ? ` (trong đó ${stats.trashedFolders} thư mục, ${stats.trashedFiles} tệp đang nằm trong Thùng rác)`
              : '';
          throw httpError(
            400,
            `Ổ "${mountPath}" vẫn còn ${totalFolders} thư mục, ${totalFiles} tệp${trashNote}. Bấm "📂 Xem dữ liệu" để kiểm tra, dọn thùng rác hoặc dùng "Dọn sạch & Xóa ổ".`,
          );
        }
        db.prepare('DELETE FROM cloud_roots WHERE id = ?').run(rootId);
        logAccess({
          user: admin,
          eventType: 'admin_delete_cloud_root',
          req,
          metadata: { rootId, rootKey: existing.key, force: false, purgedFolders: 0, purgedFiles: 0 },
        });
        sendJson(res, 200, { ok: true, purgedFolders: 0, purgedFiles: 0 });
        return true;
      }

      if (confirmKey !== existing.key.toLowerCase()) {
        throw httpError(400, 'Mã xác nhận tên ổ không khớp.');
      }

      const files = db.prepare('SELECT * FROM cloud_files WHERE root_key = ?').all(existing.key);
      const folders = db.prepare('SELECT id FROM cloud_folders WHERE root_key = ?').all(existing.key);

      for (const f of files) {
        if (f.storage_path) await unlink(cloudBinaryPath(existing, f.user_id, f.id)).catch(() => undefined);
        if (f.kind === 'tex') await cleanupLatexCache(existing, f.user_id, f.id);
      }

      db.exec('BEGIN');
      try {
        const delFileShare = db.prepare('DELETE FROM cloud_shares WHERE file_id = ?');
        for (const f of files) {
          delFileShare.run(f.id);
        }
        const delFolderShare = db.prepare('DELETE FROM cloud_shares WHERE folder_id = ?');
        for (const fld of folders) {
          delFolderShare.run(fld.id);
        }
        db.prepare('DELETE FROM cloud_files WHERE root_key = ?').run(existing.key);
        db.prepare('DELETE FROM cloud_folders WHERE root_key = ?').run(existing.key);
        db.prepare('DELETE FROM cloud_roots WHERE id = ?').run(rootId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      logAccess({
        user: admin,
        eventType: 'admin_delete_cloud_root',
        req,
        metadata: {
          rootId,
          rootKey: existing.key,
          force: true,
          purgedFolders: folders.length,
          purgedFiles: files.length,
        },
      });
      sendJson(res, 200, { ok: true, purgedFolders: folders.length, purgedFiles: files.length });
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

function parseTurnUrls(raw) {
  return String(raw || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
}

function resolveVoiceTurnDbConfig() {
  try {
    const row = db
      .prepare('SELECT account_id, token_enc FROM ai_provider_config WHERE provider = ?')
      .get('voice_turn');
    if (!row?.token_enc) return null;
    const raw = decryptReportSnapshot(row.token_enc, 'voice:turn:config');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return { ...parsed, summary: row.account_id || null };
  } catch {
    return null;
  }
}

function getVoiceTurnStatus() {
  const envUrls = parseTurnUrls(process.env.TURN_URLS);
  const envSecret = String(process.env.TURN_SECRET || '').trim();
  const envStaticUser = String(process.env.TURN_USERNAME || '').trim();
  const envStaticPass = String(process.env.TURN_CREDENTIAL || '').trim();
  if (envUrls.length > 0 && envSecret) {
    return { configured: true, source: 'env', mode: 'secret', summary: envUrls[0] };
  }
  if (envUrls.length > 0 && envStaticUser && envStaticPass) {
    return { configured: true, source: 'env', mode: 'static', summary: envUrls[0] };
  }
  const envCfKeyId = String(process.env.CLOUDFLARE_TURN_TOKEN_ID || '').trim();
  const envCfToken = String(process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (envCfKeyId && envCfToken) {
    return {
      configured: true,
      source: 'env',
      mode: 'cloudflare',
      summary: `Cloudflare (${envCfKeyId.slice(0, 6)}…${envCfKeyId.slice(-4)})`,
    };
  }
  const dbCfg = resolveVoiceTurnDbConfig();
  if (dbCfg) {
    if (dbCfg.mode === 'cloudflare' && dbCfg.cfTokenId && dbCfg.cfApiToken) {
      return {
        configured: true,
        source: 'db',
        mode: 'cloudflare',
        summary:
          dbCfg.summary ||
          `Cloudflare (${String(dbCfg.cfTokenId).slice(0, 6)}…${String(dbCfg.cfTokenId).slice(-4)})`,
      };
    }
    if (dbCfg.mode === 'static' && Array.isArray(dbCfg.turnUrls) && dbCfg.turnUrls.length > 0 && dbCfg.username && dbCfg.credential) {
      return {
        configured: true,
        source: 'db',
        mode: 'static',
        summary: dbCfg.summary || dbCfg.turnUrls[0],
      };
    }
    if (dbCfg.mode === 'secret' && Array.isArray(dbCfg.turnUrls) && dbCfg.turnUrls.length > 0 && dbCfg.secret) {
      return {
        configured: true,
        source: 'db',
        mode: 'secret',
        summary: dbCfg.summary || dbCfg.turnUrls[0],
      };
    }
  }
  return { configured: false, source: null, mode: null, summary: null };
}

async function fetchCloudflareTurnIceServers(keyId, apiToken, ttlSeconds, throwOnError = false) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const cfRes = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: ttlSeconds }),
        signal: controller.signal,
      },
    );
    if (!cfRes.ok) {
      if (throwOnError) {
        const text = await cfRes.text().catch(() => '');
        throw httpError(
          400,
          `Cloudflare TURN API từ chối (${cfRes.status})${text ? `: ${text.slice(0, 120)}` : ''}`,
        );
      }
      return [];
    }
    const data = await cfRes.json();
    const generated = Array.isArray(data?.iceServers)
      ? data.iceServers
      : data?.iceServers
        ? [data.iceServers]
        : [];
    return generated;
  } catch (err) {
    if (throwOnError) {
      if (err?.status) throw err;
      throw httpError(400, 'Không thể kết nối tới Cloudflare TURN API.');
    }
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function buildVoiceIceServers(user) {
  const iceServers = [...DEFAULT_STUN_SERVERS];
  let hasTurn = false;
  const ttlSeconds = Math.max(300, Math.min(86400, Number(process.env.TURN_TTL_SECONDS || 43200)));

  const turnUrls = parseTurnUrls(process.env.TURN_URLS);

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

  // Optional Cloudflare Calls TURN dynamic credential generation (env).
  const cfKeyId = String(process.env.CLOUDFLARE_TURN_TOKEN_ID || '').trim();
  const cfApiToken = String(process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (!hasTurn && cfKeyId && cfApiToken) {
    const generated = await fetchCloudflareTurnIceServers(cfKeyId, cfApiToken, ttlSeconds);
    if (generated.length > 0) {
      iceServers.push(...generated);
      hasTurn = true;
    }
  }

  // Optional DB-persisted TURN configuration set from Admin Panel.
  if (!hasTurn) {
    const dbCfg = resolveVoiceTurnDbConfig();
    if (dbCfg?.mode === 'secret' && Array.isArray(dbCfg.turnUrls) && dbCfg.turnUrls.length > 0 && dbCfg.secret) {
      const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
      const username = `${expiry}:${user?.username || 'orz'}`;
      const credential = createHmac('sha1', String(dbCfg.secret)).update(username).digest('base64');
      iceServers.push({ urls: dbCfg.turnUrls, username, credential });
      hasTurn = true;
    } else if (
      dbCfg?.mode === 'static' &&
      Array.isArray(dbCfg.turnUrls) &&
      dbCfg.turnUrls.length > 0 &&
      dbCfg.username &&
      dbCfg.credential
    ) {
      iceServers.push({
        urls: dbCfg.turnUrls,
        username: String(dbCfg.username),
        credential: String(dbCfg.credential),
      });
      hasTurn = true;
    } else if (dbCfg?.mode === 'cloudflare' && dbCfg.cfTokenId && dbCfg.cfApiToken) {
      const generated = await fetchCloudflareTurnIceServers(
        String(dbCfg.cfTokenId),
        String(dbCfg.cfApiToken),
        ttlSeconds,
      );
      if (generated.length > 0) {
        iceServers.push(...generated);
        hasTurn = true;
      }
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
  const body = await readJson(req);
  const topic = String(body.topic || '');
  const eventName = String(body.eventName || 'message').slice(0, 60);
  const isVoiceAudio =
    (topic.startsWith('voice-dm:') || topic.startsWith('voice-group:')) &&
    eventName === 'signal' &&
    Boolean(body.payload) &&
    typeof body.payload === 'object' &&
    body.payload.type === 'voice-audio';

  if (isVoiceAudio) {
    enforceRateLimit(
      `rt-voice-audio:${user?.id ?? ip}`,
      user ? 1500 : 600,
      60 * 1000,
      'Voice relay rate limit exceeded.',
    );
    if (
      typeof body.payload.data !== 'string' ||
      body.payload.data.length === 0 ||
      body.payload.data.length > 4096
    ) {
      throw httpError(400, 'Invalid voice audio relay frame.');
    }
  } else {
    enforceRateLimit(
      `rt-pub:${user?.id ?? ip}`,
      user ? 1200 : 600,
      60 * 1000,
      'Realtime relay rate limit exceeded.',
    );
  }

  const check = canPublishTopic(topic, user);
  if (!check.allowed) {
    throw httpError(check.status || 403, check.message || 'Forbidden realtime topic.');
  }

  if (isVoiceAudio && hub.subscriberCount(topic) <= 1) {
    sendJson(res, 202, { ok: true, skipped: true });
    return true;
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
      hub.publish(topic, 'fight-result', {
        fishId,
        winner: existing.owner,
        claimer,
        accepted: existing.owner === claimer,
      });
      sendJson(res, 202, { ok: true, accepted: existing.owner === claimer });
      return true;
    }
    activeFights.set(key, { owner: claimer, at: now });
    hub.publish(topic, 'fight-result', { fishId, winner: claimer, claimer, accepted: true });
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
    void pruneExpiredCloudTrash().catch(() => undefined);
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

const CF_AI_MODELS = [
  { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3 70B Instruct (Fast FP8)' },
  { id: '@cf/meta/llama-3.1-8b-instruct', label: 'Llama 3.1 8B Instruct (Siêu tiết kiệm Neurons)' },
  { id: '@cf/qwen/qwen2.5-coder-32b-instruct', label: 'Qwen 2.5 Coder 32B Instruct' },
  { id: '@cf/google/gemma-3-12b-it', label: 'Gemma 3 12B IT' },
  { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', label: 'Mistral Small 3.1 24B Instruct' },
];
const CF_MODEL_RE = /^@cf\/[a-zA-Z0-9._/-]{2,120}$/;
const CF_ACCOUNT_RE = /^[a-fA-F0-9]{16,64}$/;

function resolveCloudflareAiConfig() {
  const envAccount = String(process.env.CF_ACCOUNT_ID || '').trim();
  const envToken = String(process.env.CF_API_TOKEN || '').trim();
  if (envAccount && envToken) {
    return { accountId: envAccount, apiToken: envToken, source: 'env' };
  }
  const row = db.prepare('SELECT account_id, token_enc FROM ai_provider_config WHERE provider = ?').get('cloudflare');
  if (row?.account_id && row?.token_enc) {
    try {
      const token = decryptReportSnapshot(row.token_enc, 'ai:cloudflare:token');
      if (token) return { accountId: row.account_id, apiToken: token, source: 'db' };
    } catch {
      return null;
    }
  }
  return null;
}

async function handleAi(req, res, pathname, method) {
  if (!pathname.startsWith('/api/ai/')) return false;

  if (pathname === '/api/ai/cloudflare/status') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const isAdminUser = user.role === 'admin';
    const allowed = isAdminUser || user.cf_ai_enabled === 1 || user.cf_ai_enabled === true;
    if (!allowed) {
      sendJson(res, 200, {
        allowed: false,
        configured: false,
        source: null,
        accountIdHint: null,
        models: [],
      });
      return true;
    }
    const cfg = resolveCloudflareAiConfig();
    sendJson(res, 200, {
      allowed: true,
      configured: Boolean(cfg),
      source: isAdminUser ? (cfg?.source ?? null) : null,
      accountIdHint: isAdminUser && cfg ? `${cfg.accountId.slice(0, 4)}…${cfg.accountId.slice(-4)}` : null,
      models: CF_AI_MODELS,
    });
    return true;
  }

  if (pathname === '/api/ai/cloudflare/config') {
    if (method !== 'PUT') throw httpError(405, 'Method not allowed.');
    const admin = requireAdmin(req);
    const body = await readJson(req);
    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const apiToken = typeof body.apiToken === 'string' ? body.apiToken.trim() : '';
    if (!accountId && !apiToken) {
      db.prepare('DELETE FROM ai_provider_config WHERE provider = ?').run('cloudflare');
      sendJson(res, 200, { ok: true, configured: false });
      return true;
    }
    if (!CF_ACCOUNT_RE.test(accountId)) {
      throw httpError(400, 'Cloudflare Account ID không hợp lệ (cần chuỗi hex 32 ký tự).');
    }
    if (apiToken.length < 16 || apiToken.length > 256) {
      throw httpError(400, 'Cloudflare API Token không hợp lệ.');
    }
    const tokenEnc = encryptReportSnapshot(apiToken, 'ai:cloudflare:token');
    db.prepare(
      `INSERT INTO ai_provider_config (provider, account_id, token_enc, updated_by, updated_at)
       VALUES ('cloudflare', ?, ?, ?, ?)
       ON CONFLICT(provider) DO UPDATE SET
         account_id = excluded.account_id,
         token_enc = excluded.token_enc,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
    ).run(accountId, tokenEnc, admin.id, nowIso());
    sendJson(res, 200, {
      ok: true,
      configured: true,
      source: 'db',
      accountIdHint: `${accountId.slice(0, 4)}…${accountId.slice(-4)}`,
    });
    return true;
  }

  if (pathname === '/api/ai/cloudflare/chat') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const allowed = user.role === 'admin' || user.cf_ai_enabled === 1 || user.cf_ai_enabled === true;
    if (!allowed) {
      throw httpError(403, 'Tài khoản chưa được Admin cấp quyền dùng Cloudflare Workers AI.');
    }
    enforceRateLimit(
      `ai-cf-chat:${user.id}`,
      40,
      5 * 60 * 1000,
      'Quá nhiều yêu cầu AI trong thời gian ngắn. Thử lại sau vài phút.',
    );
    const cfg = resolveCloudflareAiConfig();
    if (!cfg) {
      throw httpError(
        400,
        'Cloudflare Workers AI chưa được cấu hình. Hãy nhập CF_ACCOUNT_ID và CF_API_TOKEN trong mục cài đặt Admin (hoặc .env server).',
      );
    }
    const body = await readJson(req);
    const model =
      typeof body.model === 'string' && body.model.trim()
        ? body.model.trim()
        : CF_AI_MODELS[0].id;
    if (!CF_MODEL_RE.test(model)) {
      throw httpError(400, 'Model Cloudflare Workers AI không hợp lệ (phải bắt đầu bằng @cf/).');
    }
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    if (rawMessages.length === 0 || rawMessages.length > 60) {
      throw httpError(400, 'Danh sách tin nhắn không hợp lệ (1–60 tin nhắn).');
    }
    const messages = [];
    let totalChars = 0;
    for (const m of rawMessages) {
      const role = m?.role === 'system' || m?.role === 'assistant' ? m.role : 'user';
      const content = typeof m?.content === 'string' ? m.content.trim() : '';
      if (!content) continue;
      totalChars += content.length;
      if (totalChars > 120_000) {
        throw httpError(413, 'Nội dung hội thoại quá dài.');
      }
      messages.push({ role, content });
    }
    if (messages.length === 0) throw httpError(400, 'Tin nhắn trống.');
    const tempNum = Number(body.temperature);
    const temperature = Number.isFinite(tempNum) ? Math.max(0, Math.min(2, tempNum)) : 0.7;
    const maxNum = Number(body.maxTokens);
    const maxTokens = Number.isFinite(maxNum) ? Math.max(64, Math.min(8192, Math.round(maxNum))) : 4096;

    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/ai/run/${model}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    let upstream;
    try {
      upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      throw httpError(504, isAbort ? 'Cloudflare Workers AI phản hồi quá thời gian (60s).' : 'Không thể kết nối tới Cloudflare Workers AI.');
    }
    clearTimeout(timer);

    let parsed = null;
    try {
      parsed = await upstream.json();
    } catch {
      parsed = null;
    }
    if (!upstream.ok || parsed?.success === false) {
      const cfMsg =
        parsed?.errors?.[0]?.message ||
        parsed?.error ||
        `Cloudflare Workers AI lỗi (${upstream.status}).`;
      throw httpError(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502, cfMsg);
    }

    const result = parsed?.result ?? parsed;
    const reply =
      typeof result?.response === 'string'
        ? result.response
        : typeof result?.choices?.[0]?.message?.content === 'string'
          ? result.choices[0].message.content
          : '';
    if (!reply) {
      throw httpError(502, 'Cloudflare Workers AI không trả về nội dung.');
    }
    sendJson(res, 200, {
      ok: true,
      reply,
      model,
      usage: result?.usage ?? null,
    });
    return true;
  }

  // ---- Search AI (search.orzntg.id.vn) -------------------------------------
  const ORZ_SEARCH_ENDPOINT = 'https://search.orzntg.id.vn/search';

  function resolveSearchAiConfig() {
    const envKey = String(process.env.ORZ_SEARCH_API_KEY || '').trim();
    if (envKey) {
      return { apiKey: envKey, endpoint: ORZ_SEARCH_ENDPOINT, source: 'env' };
    }
    const row = db
      .prepare('SELECT account_id, token_enc FROM ai_provider_config WHERE provider = ?')
      .get('search');
    if (row?.token_enc) {
      try {
        const key = decryptReportSnapshot(row.token_enc, 'ai:search:token');
        if (key) {
          return {
            apiKey: key,
            endpoint: row.account_id || ORZ_SEARCH_ENDPOINT,
            source: 'db',
          };
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  async function runOrzWebSearch(query, limit = 6) {
    const q = String(query || '').trim();
    if (!q) throw httpError(400, 'Từ khóa tìm kiếm không được để trống.');
    const cfg = resolveSearchAiConfig();
    if (!cfg) {
      throw httpError(
        400,
        'Search API chưa được cấu hình. Hãy nhập Search API Key trong trang quản trị Admin.',
      );
    }
    const searchUrl = new URL(cfg.endpoint);
    searchUrl.searchParams.set('q', q);
    searchUrl.searchParams.set('format', 'json');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let upstream;
    try {
      upstream = await fetch(searchUrl.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      throw httpError(
        504,
        isAbort ? 'Tìm kiếm web quá thời gian (15s).' : 'Không thể kết nối tới dịch vụ tìm kiếm.',
      );
    }
    clearTimeout(timer);

    const parsed = await upstream.json().catch(() => null);
    if (!upstream.ok || !parsed) {
      throw httpError(
        upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
        parsed?.error || `Search API lỗi (${upstream.status}).`,
      );
    }
    const maxItems = Math.max(1, Math.min(12, Number(limit) || 6));
    const rawList = Array.isArray(parsed.results)
      ? parsed.results
      : Array.isArray(parsed.data)
        ? parsed.data
        : [];
    const results = rawList.slice(0, maxItems).map((item) => ({
      title: String(item?.title || item?.url || '').slice(0, 200),
      url: String(item?.url || '').slice(0, 500),
      snippet: String(item?.content || item?.snippet || item?.description || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 420),
      engine: item?.engine ? String(item.engine) : undefined,
    }));
    return {
      query: q,
      totalReturned: results.length,
      results,
    };
  }

  if (pathname === '/api/ai/search/status') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const isAdminUser = user.role === 'admin';
    const allowed = isAdminUser || user.search_ai_enabled === 1 || user.search_ai_enabled === true;
    const cfg = resolveSearchAiConfig();
    sendJson(res, 200, {
      allowed,
      configured: Boolean(cfg),
      source: isAdminUser ? (cfg?.source ?? null) : null,
      keyHint: isAdminUser && cfg ? `${cfg.apiKey.slice(0, 4)}…${cfg.apiKey.slice(-4)}` : null,
      endpoint: ORZ_SEARCH_ENDPOINT,
    });
    return true;
  }

  if (pathname === '/api/ai/search/config') {
    if (method !== 'PUT') throw httpError(405, 'Method not allowed.');
    const admin = requireAdmin(req);
    const body = await readJson(req);
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey) {
      db.prepare('DELETE FROM ai_provider_config WHERE provider = ?').run('search');
      sendJson(res, 200, { ok: true, configured: false });
      return true;
    }
    if (apiKey.length < 4 || apiKey.length > 512) {
      throw httpError(400, 'Search API Key không hợp lệ.');
    }
    const tokenEnc = encryptReportSnapshot(apiKey, 'ai:search:token');
    db.prepare(
      `INSERT INTO ai_provider_config (provider, account_id, token_enc, updated_by, updated_at)
       VALUES ('search', ?, ?, ?, ?)
       ON CONFLICT(provider) DO UPDATE SET
         account_id = excluded.account_id,
         token_enc = excluded.token_enc,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
    ).run(ORZ_SEARCH_ENDPOINT, tokenEnc, admin.id, nowIso());
    sendJson(res, 200, {
      ok: true,
      configured: true,
      source: 'db',
      keyHint: `${apiKey.slice(0, 4)}…${apiKey.slice(-4)}`,
      endpoint: ORZ_SEARCH_ENDPOINT,
    });
    return true;
  }

  if (pathname === '/api/ai/agent/search') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const allowed =
      user.role === 'admin' || user.search_ai_enabled === 1 || user.search_ai_enabled === true;
    if (!allowed) {
      throw httpError(403, 'Tài khoản chưa được Admin cấp quyền dùng Web Search AI.');
    }
    enforceRateLimit(
      `ai-agent-search:${user.id}`,
      30,
      5 * 60 * 1000,
      'Quá nhiều yêu cầu tìm kiếm trong thời gian ngắn. Thử lại sau vài phút.',
    );
    const body = await readJson(req);
    const out = await runOrzWebSearch(body.query, body.limit);
    sendJson(res, 200, { ok: true, ...out });
    return true;
  }

  // ---- Sandboxed AI Agent Workspace & Python venv --------------------------
  const AGENT_MAX_FILE_BYTES = 2 * 1024 * 1024;
  const AGENT_READ_MAX_CHARS = 32_000;
  const AGENT_OUTPUT_MAX_BYTES = 32_000;
  const AGENT_PIP_PKG_RE =
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}(?:\[[a-zA-Z0-9,._-]+\])?(?:[<>=!~]+[a-zA-Z0-9.*+_,-]+)*$/;

  function ensureAgentDirs(userId) {
    const baseDir = agentBaseDirForUser(userId);
    if (!baseDir) throw httpError(500, 'Chưa có ổ lưu trữ Cloud nào hoạt động.');
    const workspaceDir = join(baseDir, 'workspace');
    const venvDir = join(baseDir, 'venv');
    const tmpDir = join(workspaceDir, '.tmp');
    mkdirSync(workspaceDir, { recursive: true, mode: 0o700 });
    mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
    return { baseDir, workspaceDir, venvDir, tmpDir };
  }

  function resolveWorkspacePath(workspaceDir, rawPath = '') {
    const cleaned = String(rawPath ?? '')
      .replace(/\\/g, '/')
      .trim()
      .replace(/^\/+/, '');
    if (cleaned.includes('\0')) throw httpError(400, 'Đường dẫn không hợp lệ.');
    const rootResolved = resolve(workspaceDir);
    const target = cleaned ? resolve(rootResolved, cleaned) : rootResolved;
    if (target !== rootResolved && !target.startsWith(rootResolved + sep)) {
      throw httpError(403, 'Không được truy cập ngoài thư mục workspace của tài khoản.');
    }
    const rel = relative(rootResolved, target).replace(/\\/g, '/');
    if (rel === '.tmp' || rel.startsWith('.tmp/')) {
      throw httpError(403, 'Thư mục .tmp là vùng tạm nội bộ.');
    }
    return { abs: target, rel: rel || '.' };
  }

  function buildAgentEnv(workspaceDir, venvDir, tmpDir) {
    return {
      PATH: `${join(venvDir, 'bin')}:/usr/local/bin:/usr/bin:/bin`,
      HOME: workspaceDir,
      TMPDIR: tmpDir,
      VIRTUAL_ENV: venvDir,
      PYTHONDONTWRITEBYTECODE: '1',
      PYTHONUNBUFFERED: '1',
      NODE_ENV: 'development',
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
    };
  }

  function spawnSandboxed(cmd, args, { cwd, env, timeoutMs = 20_000, maxOutputBytes = AGENT_OUTPUT_MAX_BYTES }) {
    return new Promise((resolvePromise) => {
      const startedAt = Date.now();
      let stdout = '';
      let stderr = '';
      let outBytes = 0;
      let errBytes = 0;
      let truncated = false;
      let timedOut = false;

      const child = spawn(cmd, args, {
        cwd,
        env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore if already exited.
        }
      }, timeoutMs);

      child.stdout?.on('data', (chunk) => {
        if (outBytes >= maxOutputBytes) {
          truncated = true;
          return;
        }
        const slice = chunk.subarray(0, maxOutputBytes - outBytes);
        outBytes += slice.length;
        stdout += slice.toString('utf8');
        if (slice.length < chunk.length) truncated = true;
      });

      child.stderr?.on('data', (chunk) => {
        if (errBytes >= maxOutputBytes) {
          truncated = true;
          return;
        }
        const slice = chunk.subarray(0, maxOutputBytes - errBytes);
        errBytes += slice.length;
        stderr += slice.toString('utf8');
        if (slice.length < chunk.length) truncated = true;
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        resolvePromise({
          exitCode: -1,
          stdout,
          stderr: `${stderr}\n${err.message}`.trim(),
          timedOut,
          truncated,
          durationMs: Date.now() - startedAt,
        });
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        resolvePromise({
          exitCode: typeof code === 'number' ? code : -1,
          stdout,
          stderr,
          timedOut,
          truncated,
          durationMs: Date.now() - startedAt,
        });
      });
    });
  }

  function listWorkspaceFilesSync(workspaceDir, subDir = '', maxItems = 200) {
    const { abs: startAbs } = resolveWorkspacePath(workspaceDir, subDir);
    if (!existsSync(startAbs)) return [];
    const results = [];
    const stack = [startAbs];
    while (stack.length > 0 && results.length < maxItems) {
      const cur = stack.pop();
      let entries;
      try {
        entries = readdirSync(cur, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (results.length >= maxItems) break;
        if (ent.name === '.tmp' || ent.name === '__pycache__') continue;
        if (ent.isSymbolicLink()) continue;
        const full = join(cur, ent.name);
        const rel = relative(workspaceDir, full).replace(/\\/g, '/');
        if (ent.isDirectory()) {
          results.push({ path: rel, isDir: true, sizeBytes: 0 });
          stack.push(full);
        } else if (ent.isFile()) {
          let sizeBytes = 0;
          try {
            sizeBytes = lstatSync(full).size;
          } catch {
            sizeBytes = 0;
          }
          results.push({ path: rel, isDir: false, sizeBytes });
        }
      }
    }
    return results.sort((a, b) => a.path.localeCompare(b.path));
  }

  async function ensureUserVenv(user, dirs) {
    const pyBin = join(dirs.venvDir, 'bin', 'python');
    if (existsSync(pyBin)) return pyBin;
    // Check that the user has enough Cloud quota for a fresh Python virtual environment (~25 MB).
    assertCloudQuota(user.id, user, 25 * 1024 * 1024);
    const resVenv = await spawnSandboxed('python3', ['-m', 'venv', dirs.venvDir], {
      cwd: dirs.workspaceDir,
      env: {
        PATH: '/usr/local/bin:/usr/bin:/bin',
        HOME: dirs.workspaceDir,
        TMPDIR: dirs.tmpDir,
        LANG: 'C.UTF-8',
      },
      timeoutMs: 60_000,
    });
    invalidateAgentBytesCache(user.id);
    if (resVenv.exitCode !== 0 || !existsSync(pyBin)) {
      await rm(dirs.venvDir, { recursive: true, force: true }).catch(() => undefined);
      invalidateAgentBytesCache(user.id);
      throw httpError(
        500,
        `Không thể khởi tạo Python venv: ${resVenv.stderr || resVenv.stdout || 'python3-venv chưa sẵn sàng trên server.'}`,
      );
    }
    if (cloudUsedBytes(user.id) > cloudQuotaBytes(user)) {
      await rm(dirs.venvDir, { recursive: true, force: true }).catch(() => undefined);
      invalidateAgentBytesCache(user.id);
      throw httpError(413, 'Khởi tạo Python venv vượt quá dung lượng Cloud quota của bạn.');
    }
    return pyBin;
  }

  if (pathname === '/api/ai/agent/status') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const baseDir = agentBaseDirForUser(user.id);
    const workspaceDir = baseDir ? join(baseDir, 'workspace') : null;
    const venvDir = baseDir ? join(baseDir, 'venv') : null;
    const workspaceBytes = workspaceDir && existsSync(workspaceDir) ? measureDirBytesSync(workspaceDir) : 0;
    const venvBytes = venvDir && existsSync(venvDir) ? measureDirBytesSync(venvDir) : 0;
    const quotaGb = Number(user.storage_quota_gb) || 0;
    const usedGb = cloudUsedGb(user.id);
    const hasVenv = Boolean(venvDir && existsSync(join(venvDir, 'bin', 'python')));
    const searchAllowed =
      user.role === 'admin' || user.search_ai_enabled === 1 || user.search_ai_enabled === true;
    const searchConfigured = Boolean(resolveSearchAiConfig());
    const files = workspaceDir && existsSync(workspaceDir) ? listWorkspaceFilesSync(workspaceDir) : [];

    sendJson(res, 200, {
      ready: quotaGb > 0,
      quotaGb,
      usedGb,
      workspaceBytes,
      venvBytes,
      totalAgentBytes: workspaceBytes + venvBytes,
      hasVenv,
      searchAllowed,
      searchConfigured,
      files,
    });
    return true;
  }

  if (pathname === '/api/ai/agent/sandbox') {
    if (method !== 'DELETE') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const target = url.searchParams.get('target') === 'venv' ? 'venv' : 'all';
    const baseDir = agentBaseDirForUser(user.id);
    if (baseDir && existsSync(baseDir)) {
      if (target === 'venv') {
        await rm(join(baseDir, 'venv'), { recursive: true, force: true }).catch(() => undefined);
      } else {
        await rm(baseDir, { recursive: true, force: true }).catch(() => undefined);
      }
      invalidateAgentBytesCache(user.id);
    }
    sendJson(res, 200, {
      ok: true,
      target,
      usedGb: cloudUsedGb(user.id),
      quotaGb: Number(user.storage_quota_gb) || 0,
    });
    return true;
  }

  if (pathname === '/api/ai/agent/file') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const rawPath = url.searchParams.get('path') || '';
    if (!rawPath.trim()) throw httpError(400, 'Thiếu tham số path.');
    const baseDir = agentBaseDirForUser(user.id);
    if (!baseDir) throw httpError(404, 'Không tìm thấy workspace.');
    const workspaceDir = join(baseDir, 'workspace');
    if (!existsSync(workspaceDir)) throw httpError(404, 'Không tìm thấy workspace.');
    const { abs, rel } = resolveWorkspacePath(workspaceDir, rawPath);
    if (rel === '.' || !existsSync(abs) || !lstatSync(abs).isFile()) {
      throw httpError(404, `Không tìm thấy file "${rel}".`);
    }
    const fileStat = lstatSync(abs);
    const fileName = basename(abs).replace(/["\r\n]/g, '_');
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    const mime =
      ext === 'tex' || ext === 'md' || ext === 'txt' || ext === 'py' || ext === 'js' || ext === 'mjs' || ext === 'ts' || ext === 'json' || ext === 'csv'
        ? 'text/plain; charset=utf-8'
        : ext === 'pdf'
          ? 'application/pdf'
          : ext === 'png'
            ? 'image/png'
            : ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : ext === 'svg'
                ? 'image/svg+xml'
                : 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': String(fileStat.size),
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'X-Content-Type-Options': 'nosniff',
    });
    const stream = createReadStream(abs);
    stream.on('error', () => {
      if (!res.destroyed) res.destroy();
    });
    stream.pipe(res);
    return true;
  }

  if (pathname === '/api/ai/agent/exec') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    enforceRateLimit(
      `ai-agent-exec:${user.id}`,
      60,
      5 * 60 * 1000,
      'Agent gọi quá nhiều công cụ trong thời gian ngắn. Thử lại sau vài phút.',
    );

    const body = await readJson(req);
    const tool = typeof body.tool === 'string' ? body.tool.trim() : '';
    const args = body.args && typeof body.args === 'object' ? body.args : {};

    // Web search does not require disk quota, only Admin permission.
    if (tool === 'web_search') {
      const allowed =
        user.role === 'admin' || user.search_ai_enabled === 1 || user.search_ai_enabled === true;
      if (!allowed) {
        sendJson(res, 200, {
          ok: false,
          tool,
          error: 'Tài khoản chưa được Admin cấp quyền dùng công cụ Web Search.',
        });
        return true;
      }
      try {
        const result = await runOrzWebSearch(args.query, args.limit);
        sendJson(res, 200, { ok: true, tool, result });
      } catch (err) {
        sendJson(res, 200, {
          ok: false,
          tool,
          error: err instanceof Error ? err.message : 'Tìm kiếm web thất bại.',
        });
      }
      return true;
    }

    if (cloudQuotaBytes(user) <= 0) {
      sendJson(res, 200, {
        ok: false,
        tool,
        error: 'Tài khoản chưa được cấp dung lượng Cloud (0 GB). Hãy nhờ Admin cấp dung lượng để chạy Agent Sandbox.',
      });
      return true;
    }

    const dirs = ensureAgentDirs(user.id);

    try {
      if (tool === 'list_files') {
        const files = listWorkspaceFilesSync(dirs.workspaceDir, typeof args.path === 'string' ? args.path : '');
        sendJson(res, 200, {
          ok: true,
          tool,
          result: { files, count: files.length },
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      if (tool === 'read_file') {
        const { abs, rel } = resolveWorkspacePath(dirs.workspaceDir, args.path);
        if (!existsSync(abs) || lstatSync(abs).isDirectory()) {
          throw httpError(404, `Không tìm thấy file "${rel}".`);
        }
        const fileStat = lstatSync(abs);
        if (fileStat.size > AGENT_MAX_FILE_BYTES) {
          throw httpError(413, 'File quá lớn để đọc trực tiếp (>2 MB).');
        }
        const raw = await readFile(abs, 'utf8');
        const lines = raw.split(/\r?\n/);
        const startLine = Math.max(1, Number(args.start_line) || 1);
        const endLine = Math.min(lines.length, Number(args.end_line) || lines.length);
        const sliced = lines.slice(startLine - 1, endLine).join('\n');
        const truncated = sliced.length > AGENT_READ_MAX_CHARS;
        sendJson(res, 200, {
          ok: true,
          tool,
          result: {
            path: rel,
            totalLines: lines.length,
            startLine,
            endLine,
            truncated,
            content: truncated ? sliced.slice(0, AGENT_READ_MAX_CHARS) + '\n...[truncated]' : sliced,
          },
        });
        return true;
      }

      if (tool === 'write_file') {
        if (typeof args.path !== 'string' || !args.path.trim()) {
          throw httpError(400, 'Thiếu tham số path.');
        }
        const content = typeof args.content === 'string' ? args.content : '';
        const nextBytes = Buffer.byteLength(content, 'utf8');
        if (nextBytes > AGENT_MAX_FILE_BYTES) {
          throw httpError(413, 'File vượt quá giới hạn 2 MB.');
        }
        const { abs, rel } = resolveWorkspacePath(dirs.workspaceDir, args.path);
        if (rel === '.') throw httpError(400, 'Đường dẫn file không hợp lệ.');
        const prevBytes = existsSync(abs) && lstatSync(abs).isFile() ? lstatSync(abs).size : 0;
        const delta = Math.max(0, nextBytes - prevBytes);
        if (delta > 0) assertCloudQuota(user.id, user, delta);
        mkdirSync(dirname(abs), { recursive: true, mode: 0o700 });
        await writeFile(abs, content, { encoding: 'utf8', mode: 0o600 });
        invalidateAgentBytesCache(user.id);
        sendJson(res, 200, {
          ok: true,
          tool,
          result: { path: rel, sizeBytes: nextBytes },
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      if (tool === 'save_to_cloud') {
        const rawName = typeof args.name === 'string' ? args.name.trim() : '';
        if (!rawName) throw httpError(400, 'Thiếu tham số name (tên file .tex hoặc .md).');
        const safeName = sanitizeCloudName(rawName, 'document.tex');
        const kind = cloudFileKind(safeName);
        if (kind !== 'tex' && kind !== 'md') {
          throw httpError(400, 'save_to_cloud chỉ hỗ trợ file .tex hoặc .md.');
        }
        const content = typeof args.content === 'string' ? args.content : '';
        const nextBytes = cloudTextBytes(content);
        if (nextBytes > CLOUD_TEXT_MAX_BYTES) {
          throw httpError(413, 'Tài liệu vượt quá giới hạn 2 MB.');
        }
        const rootRow = defaultCloudRootRow();
        if (!rootRow) throw httpError(500, 'Chưa có ổ lưu trữ Cloud nào hoạt động.');

        // Optionally find or create nested folder(s) under the default Cloud root.
        let folderId = null;
        if (typeof args.folder === 'string' && args.folder.trim()) {
          const parts = args.folder
            .replace(/\\/g, '/')
            .split('/')
            .map((p) => p.trim())
            .filter((p) => p && p !== '.' && p !== '..')
            .slice(0, 6);
          for (const part of parts) {
            const safeFolderName = sanitizeCloudName(part, 'folder');
            const existingFolder = db
              .prepare(
                `SELECT * FROM cloud_folders
                 WHERE user_id = ? AND root_key = ?
                   AND ${folderId ? 'parent_id = ?' : 'parent_id IS NULL'}
                   AND lower(name) = lower(?)`,
              )
              .get(
                ...(folderId
                  ? [user.id, rootRow.key, folderId, safeFolderName]
                  : [user.id, rootRow.key, safeFolderName]),
              );
            if (existingFolder) {
              folderId = existingFolder.id;
            } else {
              const newFolderId = uid('cfld');
              mkdirSync(join(rootRow.path, user.id), { recursive: true });
              const template = kind === 'md' ? 'md-project' : null;
              db.prepare(
                'INSERT INTO cloud_folders (id, user_id, root_key, parent_id, name, template) VALUES (?, ?, ?, ?, ?, ?)',
              ).run(newFolderId, user.id, rootRow.key, folderId, safeFolderName, template);
              folderId = newFolderId;
            }
          }
        }

        const existingFile = db
          .prepare(
            `SELECT * FROM cloud_files
             WHERE user_id = ? AND root_key = ?
               AND ${folderId ? 'folder_id = ?' : 'folder_id IS NULL'}
               AND lower(name) = lower(?)`,
          )
          .get(
            ...(folderId
              ? [user.id, rootRow.key, folderId, safeName]
              : [user.id, rootRow.key, safeName]),
          );

        const prevBytes = existingFile ? cloudTextBytes(existingFile.content) : 0;
        const delta = Math.max(0, nextBytes - prevBytes);
        if (delta > 0) assertCloudQuota(user.id, user, delta);

        const source = kind === 'md' ? 'markdown' : 'latex';
        let fileRow;
        if (existingFile) {
          db.prepare(
            'UPDATE cloud_files SET name = ?, kind = ?, content = ?, storage_path = NULL, size_bytes = 0, updated_at = ? WHERE id = ?',
          ).run(safeName, kind, content, nowIso(), existingFile.id);
          fileRow = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(existingFile.id);
        } else {
          const newId = uid('cfile');
          db.prepare(
            `INSERT INTO cloud_files (id, user_id, folder_id, root_key, name, kind, source, content, storage_path, size_bytes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0)`,
          ).run(newId, user.id, folderId, rootRow.key, safeName, kind, source, content);
          fileRow = db.prepare('SELECT * FROM cloud_files WHERE id = ?').get(newId);
        }

        // Best-effort mirror inside the Agent sandbox workspace so run_python/list_files can see it too.
        try {
          const { abs, rel } = resolveWorkspacePath(dirs.workspaceDir, safeName);
          if (rel !== '.' && cloudUsedBytes(user.id) + nextBytes <= cloudQuotaBytes(user)) {
            mkdirSync(dirname(abs), { recursive: true, mode: 0o700 });
            await writeFile(abs, content, { encoding: 'utf8', mode: 0o600 });
            invalidateAgentBytesCache(user.id);
          }
        } catch {
          // Ignore mirror failure; primary Cloud file is already saved.
        }

        // Check for missing \includegraphics assets when saving .tex so the AI notices immediately.
        const texWarnings = [];
        if (kind === 'tex') {
          const idx = buildLatexAssetIndex();
          if (folderId) {
            const folderRelMap = buildFolderRelPathMap(user.id, folderId);
            const siblings = db
              .prepare('SELECT name, folder_id FROM cloud_files WHERE user_id = ?')
              .all(user.id)
              .filter((r) => r.folder_id && folderRelMap.has(r.folder_id));
            for (const sib of siblings) {
              const relDir = folderRelMap.get(sib.folder_id) || '';
              const safeSib = safeCloudLatexName(sib.name, 'asset');
              idx.register(relDir ? `${relDir}/${safeSib}` : safeSib);
            }
          } else {
            const siblings = db
              .prepare('SELECT name FROM cloud_files WHERE user_id = ? AND root_key = ? AND folder_id IS NULL')
              .all(user.id, rootRow.key);
            for (const sib of siblings) {
              idx.register(safeCloudLatexName(sib.name, 'asset'));
            }
          }
          const missing = findMissingGraphicsInSource(content, idx);
          if (missing.length > 0) {
            texWarnings.push(
              `Thiếu ảnh được tham chiếu trong \\includegraphics: ${missing.join(', ')}. Hãy thay bằng sơ đồ TikZ hoặc xóa lệnh \\includegraphics.`,
            );
          }
        }

        const openUrl =
          kind === 'tex'
            ? folderId
              ? `/latex/${folderId}?file=${fileRow.id}`
              : `/latex?file=${fileRow.id}`
            : folderId
              ? `/markdown/p/${folderId}?file=${fileRow.id}`
              : `/markdown/${fileRow.id}`;

        sendJson(res, 200, {
          ok: true,
          tool,
          result: {
            fileId: fileRow.id,
            name: fileRow.name,
            kind,
            folderId,
            url: openUrl,
            sizeBytes: nextBytes,
            ...(texWarnings.length > 0 ? { warnings: texWarnings } : {}),
          },
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      if (tool === 'compile_latex') {
        const engine = args.engine === 'pdflatex' ? 'pdflatex' : 'xelatex';
        let fileRow = null;
        if (typeof args.fileId === 'string' && CLOUD_ID_RE.test(args.fileId.trim())) {
          const found = db.prepare('SELECT * FROM cloud_files WHERE id = ? AND user_id = ?').get(args.fileId.trim(), user.id);
          if (found && found.kind === 'tex') fileRow = found;
        }
        if (!fileRow && typeof args.name === 'string' && args.name.trim()) {
          const safeName = sanitizeCloudName(args.name.trim(), 'main.tex');
          if (typeof args.folder === 'string' && args.folder.trim()) {
            const rootRow = defaultCloudRootRow();
            if (rootRow) {
              const parts = args.folder
                .replace(/\\/g, '/')
                .split('/')
                .map((p) => p.trim())
                .filter((p) => p && p !== '.' && p !== '..')
                .slice(0, 6);
              let fid = null;
              let matchedAll = true;
              for (const part of parts) {
                const sf = sanitizeCloudName(part, 'folder');
                const f = db
                  .prepare(
                    `SELECT id FROM cloud_folders
                     WHERE user_id = ? AND root_key = ?
                       AND ${fid ? 'parent_id = ?' : 'parent_id IS NULL'}
                       AND lower(name) = lower(?)`,
                  )
                  .get(...(fid ? [user.id, rootRow.key, fid, sf] : [user.id, rootRow.key, sf]));
                if (!f) {
                  matchedAll = false;
                  break;
                }
                fid = f.id;
              }
              if (matchedAll) {
                fileRow = db
                  .prepare(
                    `SELECT * FROM cloud_files
                     WHERE user_id = ? AND root_key = ?
                       AND ${fid ? 'folder_id = ?' : 'folder_id IS NULL'}
                       AND lower(name) = lower(?) AND kind = 'tex'`,
                  )
                  .get(...(fid ? [user.id, rootRow.key, fid, safeName] : [user.id, rootRow.key, safeName]));
              }
            }
          }
          if (!fileRow) {
            fileRow = db
              .prepare(
                "SELECT * FROM cloud_files WHERE user_id = ? AND lower(name) = lower(?) AND kind = 'tex' ORDER BY updated_at DESC LIMIT 1",
              )
              .get(user.id, safeName);
          }
        }
        if (!fileRow) {
          throw httpError(404, 'Không tìm thấy file .tex để biên dịch.');
        }
        const texFile = await ensureTextFileContent(fileRow);
        if (!texFile || texFile.kind !== 'tex' || texFile.content == null) {
          throw httpError(400, 'File được chọn không phải là tài liệu .tex.');
        }

        const result = await runCloudLatex(texFile, engine);
        const openUrl = texFile.folder_id
          ? `/latex/${texFile.folder_id}?file=${texFile.id}`
          : `/latex?file=${texFile.id}`;

        if (!result.ok) {
          sendJson(res, 200, {
            ok: false,
            tool,
            error: result.error,
            result: {
              ok: false,
              engine,
              actualEngine: result.actualEngine,
              warnings: result.warnings,
              errors: result.errors,
              url: openUrl,
              logSnippet: String(result.log ?? '').slice(-2500),
            },
          });
          return true;
        }

        const rootRow = cloudRootByKey(texFile.root_key);
        if (rootRow) {
          const dir = join(rootRow.path, texFile.user_id);
          mkdirSync(dir, { recursive: true });
          await writeFile(cloudLatexCachePath(rootRow, texFile.user_id, texFile.id, engine), result.pdf, {
            mode: 0o600,
          }).catch(() => undefined);
        }
        let pdfFile = null;
        try {
          pdfFile = await storePdfBesideSource(texFile, result.pdf);
        } catch {
          pdfFile = null;
        }

        sendJson(res, 200, {
          ok: true,
          tool,
          result: {
            ok: true,
            engine,
            actualEngine: result.actualEngine,
            warnings: result.warnings,
            pdfFile: pdfFile ? { id: pdfFile.id, name: pdfFile.name } : null,
            url: openUrl,
          },
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      if (tool === 'edit_file') {
        const { abs, rel } = resolveWorkspacePath(dirs.workspaceDir, args.path);
        if (!existsSync(abs) || !lstatSync(abs).isFile()) {
          throw httpError(404, `Không tìm thấy file "${rel}".`);
        }
        const target = typeof args.target === 'string' ? args.target : '';
        const replacement = typeof args.replacement === 'string' ? args.replacement : '';
        if (!target) throw httpError(400, 'Thiếu nội dung target cần thay thế.');
        const original = await readFile(abs, 'utf8');
        if (!original.includes(target)) {
          throw httpError(400, `Không tìm thấy đoạn target khớp chính xác trong "${rel}".`);
        }
        const updated = original.split(target).join(replacement);
        const nextBytes = Buffer.byteLength(updated, 'utf8');
        if (nextBytes > AGENT_MAX_FILE_BYTES) {
          throw httpError(413, 'File vượt quá giới hạn 2 MB.');
        }
        const delta = Math.max(0, nextBytes - Buffer.byteLength(original, 'utf8'));
        if (delta > 0) assertCloudQuota(user.id, user, delta);
        await writeFile(abs, updated, { encoding: 'utf8', mode: 0o600 });
        invalidateAgentBytesCache(user.id);
        sendJson(res, 200, {
          ok: true,
          tool,
          result: { path: rel, sizeBytes: nextBytes },
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      if (tool === 'delete_file') {
        const { abs, rel } = resolveWorkspacePath(dirs.workspaceDir, args.path);
        if (rel === '.') throw httpError(400, 'Không thể xóa thư mục gốc workspace.');
        if (!existsSync(abs)) throw httpError(404, `Không tìm thấy "${rel}".`);
        await rm(abs, { recursive: true, force: true });
        invalidateAgentBytesCache(user.id);
        sendJson(res, 200, {
          ok: true,
          tool,
          result: { deleted: rel },
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      if (tool === 'run_python') {
        const pyBin = await ensureUserVenv(user, dirs);
        const env = buildAgentEnv(dirs.workspaceDir, dirs.venvDir, dirs.tmpDir);
        const extraArgs = Array.isArray(args.args)
          ? args.args.slice(0, 16).map((a) => String(a))
          : [];
        let cmdArgs;
        let tempScript = null;
        if (typeof args.path === 'string' && args.path.trim()) {
          const { abs, rel } = resolveWorkspacePath(dirs.workspaceDir, args.path);
          if (!existsSync(abs) || !lstatSync(abs).isFile()) {
            throw httpError(404, `Không tìm thấy script "${rel}".`);
          }
          cmdArgs = [abs, ...extraArgs];
        } else if (typeof args.code === 'string' && args.code.trim()) {
          tempScript = join(dirs.tmpDir, `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.py`);
          await writeFile(tempScript, args.code, { encoding: 'utf8', mode: 0o600 });
          cmdArgs = [tempScript, ...extraArgs];
        } else {
          throw httpError(400, 'Cần truyền path (file .py) hoặc code để chạy Python.');
        }

        const runRes = await spawnSandboxed(pyBin, cmdArgs, {
          cwd: dirs.workspaceDir,
          env,
          timeoutMs: 20_000,
        });
        if (tempScript) await unlink(tempScript).catch(() => undefined);
        invalidateAgentBytesCache(user.id);
        const overQuota = cloudUsedBytes(user.id) > cloudQuotaBytes(user);
        sendJson(res, 200, {
          ok: runRes.exitCode === 0 && !runRes.timedOut,
          tool,
          result: {
            ...runRes,
            ...(overQuota
              ? { warning: 'Dung lượng workspace/venv đã vượt quá Cloud quota. Hãy xóa bớt file hoặc reset venv.' }
              : {}),
          },
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      if (tool === 'pip_install') {
        const rawPkgs = Array.isArray(args.packages)
          ? args.packages
          : typeof args.packages === 'string'
            ? args.packages.split(/\s+/).filter(Boolean)
            : [];
        const pkgs = rawPkgs.map((p) => String(p).trim()).filter(Boolean);
        if (pkgs.length === 0 || pkgs.length > 8) {
          throw httpError(400, 'Cần truyền từ 1 đến 8 tên gói Python hợp lệ.');
        }
        for (const p of pkgs) {
          if (!AGENT_PIP_PKG_RE.test(p)) {
            throw httpError(400, `Tên gói không hợp lệ: "${p}".`);
          }
        }
        assertCloudQuota(user.id, user, 10 * 1024 * 1024);
        await ensureUserVenv(user, dirs);
        const pipBin = join(dirs.venvDir, 'bin', 'pip');
        const env = buildAgentEnv(dirs.workspaceDir, dirs.venvDir, dirs.tmpDir);
        const runRes = await spawnSandboxed(
          pipBin,
          ['install', '--no-cache-dir', '--disable-pip-version-check', ...pkgs],
          {
            cwd: dirs.workspaceDir,
            env,
            timeoutMs: 90_000,
          },
        );
        invalidateAgentBytesCache(user.id);
        const usedBytesNow = cloudUsedBytes(user.id);
        const overQuota = usedBytesNow > cloudQuotaBytes(user);
        sendJson(res, 200, {
          ok: runRes.exitCode === 0 && !runRes.timedOut && !overQuota,
          tool,
          result: {
            packages: pkgs,
            ...runRes,
            ...(overQuota
              ? {
                  warning:
                    'Cài gói xong nhưng dung lượng venv đã vượt quá Cloud quota của bạn. Hãy gỡ bớt gói hoặc reset venv.',
                }
              : {}),
          },
          usedGb: usedBytesNow / 1024 ** 3,
        });
        return true;
      }

      if (tool === 'run_node') {
        const env = buildAgentEnv(dirs.workspaceDir, dirs.venvDir, dirs.tmpDir);
        const extraArgs = Array.isArray(args.args)
          ? args.args.slice(0, 16).map((a) => String(a))
          : [];
        let cmdArgs;
        let tempScript = null;
        if (typeof args.path === 'string' && args.path.trim()) {
          const { abs, rel } = resolveWorkspacePath(dirs.workspaceDir, args.path);
          if (!existsSync(abs) || !lstatSync(abs).isFile()) {
            throw httpError(404, `Không tìm thấy script "${rel}".`);
          }
          cmdArgs = [abs, ...extraArgs];
        } else if (typeof args.code === 'string' && args.code.trim()) {
          tempScript = join(dirs.tmpDir, `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.mjs`);
          await writeFile(tempScript, args.code, { encoding: 'utf8', mode: 0o600 });
          cmdArgs = [tempScript, ...extraArgs];
        } else {
          throw httpError(400, 'Cần truyền path (file .js/.mjs) hoặc code để chạy Node.js.');
        }

        const runRes = await spawnSandboxed(process.execPath, cmdArgs, {
          cwd: dirs.workspaceDir,
          env,
          timeoutMs: 20_000,
        });
        if (tempScript) await unlink(tempScript).catch(() => undefined);
        invalidateAgentBytesCache(user.id);
        sendJson(res, 200, {
          ok: runRes.exitCode === 0 && !runRes.timedOut,
          tool,
          result: runRes,
          usedGb: cloudUsedGb(user.id),
        });
        return true;
      }

      throw httpError(400, `Công cụ không được hỗ trợ: "${tool}".`);
    } catch (err) {
      sendJson(res, 200, {
        ok: false,
        tool,
        error: err instanceof Error ? err.message : 'Thực thi công cụ thất bại.',
        usedGb: cloudUsedGb(user.id),
      });
      return true;
    }
  }

  return false;
}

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
      (await handleCloud(req, res, pathname, method, url)) ||
      (await handleAi(req, res, pathname, method)) ||
      (await handleChat(req, res, pathname, method, url)) ||
      (await handleMultiplayer(req, res, pathname, method, url)) ||
      (await handleGamesConfig(req, res, pathname, method)) ||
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
