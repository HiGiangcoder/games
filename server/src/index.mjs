import { createServer } from 'node:http';
import { createReadStream, mkdirSync } from 'node:fs';
import { appendFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  openDatabase,
  publicUser,
  mapChatMessage,
  mapChatAttachment,
  mapMatch,
  mapInvite,
  normalizeTimestamp,
  safeJson,
  nowIso,
  uid,
} from './db.mjs';
import {
  normalizeUsername,
  validateUsername,
  registerOrLogin,
  createSession,
  destroySession,
  sessionCookie,
  clearCookie,
  parseCookies,
  getSessionUser,
  findUserById,
  findUserByUsername,
  verifyPassword,
  hashPassword,
  SESSION_COOKIE,
  httpError,
} from './auth.mjs';
import { RealtimeHub } from './realtime.mjs';

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_PATH = process.env.DATABASE_PATH || '/data/orz-games.sqlite';
const UPLOADS_DIR =
  DATABASE_PATH === ':memory:' ? '/tmp/orz-games-uploads' : join(dirname(DATABASE_PATH), 'uploads');
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB per attachment
const UPLOAD_CHUNK_BYTES = 512 * 1024; // 512 KB chunks stay well under stock Nginx 1m limit
const MAX_UPLOAD_CHUNK_BYTES = 700 * 1024;
const PENDING_UPLOAD_TTL_MS = 10 * 60 * 1000;
const ATTACHMENT_ID_RE = /^att_[a-z0-9]{6,40}$/i;
const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

mkdirSync(UPLOADS_DIR, { recursive: true });

const db = openDatabase(DATABASE_PATH);
const hub = new RealtimeHub();
const presenceByTab = new Map();
const pendingUploads = new Map();

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function sendError(res, error) {
  const status = Number(error?.status || 500);
  const message = status >= 500 ? 'Internal server error.' : String(error?.message || 'Request failed.');
  if (status >= 500) console.error(error);
  sendJson(res, status, { error: message });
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
    return JSON.parse(text);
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

function logAccess({ user, eventType, metadata = {}, req }) {
  try {
    db.prepare(
      `INSERT INTO access_logs (id, user_id, username, event_type, ip_address, user_agent, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      uid('log'),
      user?.id ?? null,
      user?.username ?? null,
      eventType,
      req?.socket?.remoteAddress ?? null,
      req?.headers?.['user-agent'] ?? null,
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

function handleSse(req, res, topic) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  hub.subscribe(topic, res);
}

function handleMultiplexSse(req, res, topics) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  hub.subscribeMany(topics, res);
}

function currentUserFromToken(req) {
  return optionalUser(req);
}

async function handleAuth(req, res, pathname, method) {
  if (pathname === '/api/auth/register' || pathname === '/api/auth/login') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const body = await readJson(req);
    const user = registerOrLogin(db, body.username, body.password, {
      displayName: body.displayName,
      avatar: body.avatar,
    });
    const token = createSession(db, user.id);
    logAccess({ user, eventType: 'auth_login', req });
    res.setHeader('Set-Cookie', sessionCookie(token));
    sendJson(res, 200, { user: profileRowToClient(user) });
    return true;
  }

  if (pathname === '/api/auth/logout') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    destroySession(db, parseCookies(req)[SESSION_COOKIE]);
    res.setHeader('Set-Cookie', clearCookie());
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/auth/me') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = getSessionUser(db, req);
    if (!user) throw httpError(401, 'Not signed in.');
    sendJson(res, 200, { user: profileRowToClient(user) });
    return true;
  }

  if (pathname === '/api/auth/profile') {
    if (method !== 'PATCH') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const body = await readJson(req);
    const updates = [];
    const values = [];
    if (typeof body.displayName === 'string') {
      const displayName = body.displayName.trim();
      if (displayName.length > 32) throw httpError(400, 'Display name must be 32 characters or less.');
      updates.push('display_name = ?');
      values.push(displayName || null);
    }
    if (typeof body.avatar === 'string' || body.avatar === null) {
      updates.push('avatar_url = ?');
      values.push(typeof body.avatar === 'string' && body.avatar.trim() ? body.avatar.trim() : null);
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
      if (body.newPassword.length < 6) throw httpError(400, 'New password must be at least 6 characters.');
      const { salt, hash } = hashPassword(body.newPassword);
      updates.push('password_salt = ?', 'password_hash = ?');
      values.push(salt, hash);
      logAccess({ user, eventType: 'password_changed', req });
    }
    if (updates.length === 0) throw httpError(400, 'Nothing to update.');
    values.push(nowIso(), user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`).run(...values);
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

function fanOutChatMessage(message) {
  if (message.toUserId) {
    hub.publish(`dm:${message.toUserId}`, 'dm', message);
  }
  hub.publish(`chat-dm:${message.toUserId ?? message.toUsername}`, 'dm', message);
  if (message.fromUserId) {
    hub.publish(`dm:${message.fromUserId}`, 'dm', message);
  }
  // Group inbox fan-out for envelope messages is handled by the topic name
  // below in the POST handler (username topics), matching the old transport.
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
      const body = await readJson(req);
      const recipientUsername = normalizeUsername(body.toUsername || '');
      const recipient = body.toUserId ? findUserById(db, body.toUserId) : findProfileByUsername(recipientUsername);
      if (!recipient || recipient.is_disabled === 1 || recipient.is_disabled === true) {
        throw httpError(404, 'This player no longer exists, so online chat is unavailable.');
      }
      const text = String(body.body || '').trim();
      if (!text) throw httpError(400, 'Type a message first.');
      if (text.length > 1000) throw httpError(400, 'Messages are limited to 1000 characters.');
      const id = uid('msg');
      const createdAt = nowIso();
      db.prepare(
        `INSERT INTO chat_messages (id, sender_id, sender_username, recipient_id, recipient_username, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, sender.id, sender.username, recipient.id, recipient.username, text, createdAt);
      const message = {
        id,
        fromUserId: sender.id,
        fromUsername: sender.username,
        toUserId: recipient.id,
        toUsername: recipient.username,
        body: text,
        createdAt,
      };
      // DB first (source of truth), then instant fan-out to both sides.
      hub.publish(`dm:${recipient.id}`, 'dm', message);
      hub.publish(`dm:${sender.id}`, 'dm', message);
      hub.publish(`group-inbox:${recipient.username.toLowerCase()}`, 'group-message', message);
      sendJson(res, 201, { message });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  if (pathname === '/api/chat/export') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    const rows = db
      .prepare(
        `SELECT * FROM chat_messages WHERE sender_id = ? OR recipient_id = ?
         ORDER BY created_at DESC LIMIT 500`,
      )
      .all(user.id, user.id);
    logAccess({ user, eventType: 'data_export', req, metadata: { directMessages: rows.length } });
    sendJson(res, 200, {
      exportedAt: nowIso(),
      username: user.username,
      userId: user.id,
      directMessages: rows.map(mapChatMessage).reverse(),
      groupMessages: [],
    });
    return true;
  }

  if (pathname === '/api/chat/attachments/init') {
    if (method !== 'POST') throw httpError(405, 'Method not allowed.');
    const user = requireUser(req);
    cleanupPendingUploads();
    const body = await readJson(req);
    const expectedSize = Number(body.size);
    if (!Number.isFinite(expectedSize) || expectedSize <= 0) {
      throw httpError(400, 'Cannot upload an empty file.');
    }
    if (expectedSize > MAX_ATTACHMENT_BYTES) {
      throw httpError(413, 'File exceeds the 10 MB limit.');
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
    await writeFile(partPath, Buffer.alloc(0));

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
    await rename(pending.partPath, pending.finalPath);
    pendingUploads.delete(id);
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO chat_attachments
       (id, uploader_id, uploader_username, filename, mime_type, size_bytes, width, height, storage_path, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      createdAt,
    );
    logAccess({
      user,
      eventType: 'chat_attachment_upload',
      req,
      metadata: { id: pending.id, size: pending.expectedSize, mimeType: pending.mimeType },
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
      requireUser(req);
      const row = db.prepare('SELECT * FROM chat_attachments WHERE id = ?').get(id);
      if (!row) throw httpError(404, 'Attachment not found.');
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

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': fileInfo.size,
        'Content-Disposition': `${dispositionType}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'private, max-age=31536000, immutable',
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

function publishMatch(matchId) {
  const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!row) return;
  const mapped = mapMatch(row);
  hub.publish(`match:${matchId}`, 'match', mapped);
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
        String(body.gameId || ''),
        user?.id ?? null,
        user?.username ?? body.hostUsername ?? 'unknown',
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
      const guestUsername = user?.username ?? body.guestUsername ?? 'unknown';
      db.prepare(
        `UPDATE matches SET guest_user_id = COALESCE(?, guest_user_id), guest_username = ?, status = 'playing', updated_at = ? WHERE id = ?`,
      ).run(user?.id ?? null, guestUsername, nowIso(), matchId);
      const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!row) throw httpError(404, 'Match not found.');
      publishMatch(matchId);
      sendJson(res, 200, { match: mapMatch(row) });
      return true;
    }
    if (method === 'PATCH' && action === 'state') {
      const body = await readJson(req);
      const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!row) throw httpError(404, 'Match not found.');
      const nextState = body.state && typeof body.state === 'object' ? JSON.stringify(body.state) : row.state_json;
      db.prepare(
        `UPDATE matches SET
           state_json = ?,
           turn_user_id = CASE WHEN ? THEN ? ELSE turn_user_id END,
           status = COALESCE(?, status),
           winner_user_id = CASE WHEN ? THEN ? ELSE winner_user_id END,
           updated_at = ?
         WHERE id = ?`,
      ).run(
        nextState,
        body.turnUserId !== undefined ? 1 : 0,
        body.turnUserId ?? null,
        body.status ?? null,
        body.winnerUserId !== undefined ? 1 : 0,
        body.winnerUserId ?? null,
        nowIso(),
        matchId,
      );
      const fresh = mapMatch(db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId));
      publishMatch(matchId);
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
        String(body.gameId || ''),
        user?.id ?? null,
        user?.username ?? body.fromUsername ?? 'unknown',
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
      const usernameParam = url.searchParams.get('username');
      const username = usernameParam ? normalizeUsername(usernameParam) : null;
      let rows;
      if (user?.id) {
        rows = db
          .prepare(
            `SELECT * FROM invites WHERE to_user_id = ? OR from_user_id = ? ORDER BY created_at DESC LIMIT 50`,
          )
          .all(user.id, user.id);
      } else if (username) {
        rows = db
          .prepare(
            `SELECT * FROM invites WHERE lower(to_username) = ? OR kind = 'link' ORDER BY created_at DESC LIMIT 50`,
          )
          .all(username);
      } else {
        rows = db.prepare(`SELECT * FROM invites WHERE kind = 'link' ORDER BY created_at DESC LIMIT 50`).all();
      }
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
      rows = db.prepare('SELECT * FROM users WHERE username_lower LIKE ? OR lower(coalesce(display_name, \'\')) LIKE ? ORDER BY created_at DESC LIMIT 300').all(`%${escapeLike(q)}%`, `%${escapeLike(q)}%`);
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
        updates.push('is_disabled = ?', 'disabled_at = ?', 'disabled_reason = ?');
        values.push(body.isDisabled ? 1 : 0, body.isDisabled ? nowIso() : null, body.isDisabled ? (body.reason || null) : null);
      }
      if (body.role === 'user' || body.role === 'admin') {
        if (targetId === admin.id && body.role !== 'admin') throw httpError(400, 'You cannot demote your own admin account.');
        updates.push('role = ?');
        values.push(body.role);
      }
      if (updates.length === 0) throw httpError(400, 'Nothing to update.');
      values.push(nowIso(), targetId);
      db.prepare(`UPDATE users SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`).run(...values);
      logAccess({ user: admin, eventType: body.isDisabled === true ? 'admin_disable_user' : body.isDisabled === false ? 'admin_enable_user' : 'admin_set_role', req, metadata: { targetUserId: targetId, targetUsername: target.username } });
      const fresh = findUserById(db, targetId);
      sendJson(res, 200, { user: profileRowToClient(fresh) });
      return true;
    }
    if (method === 'DELETE') {
      if (targetId === admin.id) throw httpError(400, 'You cannot delete your own admin profile.');
      db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
      logAccess({ user: admin, eventType: 'admin_delete_profile', req, metadata: { targetUserId: targetId, targetUsername: target.username } });
      sendJson(res, 200, { ok: true });
      return true;
    }
    throw httpError(405, 'Method not allowed.');
  }

  if (pathname === '/api/admin/messages') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const q = (url.searchParams.get('q') || '').trim();
    let rows;
    if (q) {
      const like = `%${escapeLike(q)}%`;
      rows = db
        .prepare(
          `SELECT * FROM chat_messages
           WHERE sender_username LIKE ? ESCAPE '\\' OR recipient_username LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\'
           ORDER BY created_at DESC LIMIT 200`,
        )
        .all(like, like, like);
    } else {
      rows = db.prepare('SELECT * FROM chat_messages ORDER BY created_at DESC LIMIT 200').all();
    }
    sendJson(res, 200, { messages: rows.map(mapChatMessage) });
    return true;
  }

  const messageAction = pathname.match(/^\/api\/admin\/messages\/([^/]+)$/);
  if (messageAction) {
    const admin = requireAdmin(req);
    if (method !== 'DELETE') throw httpError(405, 'Method not allowed.');
    const id = decodeURIComponent(messageAction[1]);
    const row = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(id);
    if (!row) throw httpError(404, 'Message not found.');
    db.prepare('DELETE FROM chat_messages WHERE id = ?').run(id);
    logAccess({ user: admin, eventType: 'admin_delete_message', req, metadata: { messageId: id, senderUsername: row.sender_username, recipientUsername: row.recipient_username } });
    hub.publish(`dm:${row.recipient_id}`, 'dm-delete', { id });
    hub.publish(`dm:${row.sender_id}`, 'dm-delete', { id });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/logs') {
    if (method !== 'GET') throw httpError(405, 'Method not allowed.');
    requireAdmin(req);
    const rows = db
      .prepare('SELECT id, user_id, username, event_type, created_at FROM access_logs ORDER BY created_at DESC LIMIT 100')
      .all();
    sendJson(res, 200, {
      logs: rows.map((row) => ({
        id: row.id,
        userId: row.user_id ?? null,
        username: row.username ?? null,
        eventType: row.event_type,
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
    const body = await readJson(req);
    const tabId = String(body.tabId || uid('tab'));
    const entry = {
      tabId,
      username: body.username && String(body.username).toLowerCase() !== 'unknown' ? String(body.username) : null,
      displayName: typeof body.displayName === 'string' ? body.displayName : null,
      userId: typeof body.userId === 'string' ? body.userId : null,
      avatar: typeof body.avatar === 'string' && body.avatar.length <= 320 ? body.avatar : null,
      route: typeof body.route === 'string' ? body.route : '/',
      activity: typeof body.activity === 'string' ? body.activity : 'In Hub',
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
    if (body.tabId) presenceByTab.delete(String(body.tabId));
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

async function handleRealtimePublish(req, res, pathname, method) {
  if (pathname !== '/realtime/publish') return false;
  if (method !== 'POST') throw httpError(405, 'Method not allowed.');
  const user = optionalUser(req);
  const body = await readJson(req);
  const topic = String(body.topic || '');
  const eventName = String(body.eventName || 'message');
  if (!topic || topic.length > 200) throw httpError(400, 'Invalid realtime topic.');
  hub.publish(topic, eventName, body.payload ?? null);
  void user;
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
  logAccess({ user, eventType, req, metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {} });
  sendJson(res, 201, { ok: true });
  return true;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    if (pathname === '/healthz' || pathname === '/api/health') {
      sendJson(res, 200, { ok: true, service: 'orz-api' });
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
  console.log(`orz-api listening on ${HOST}:${PORT} (db=${DATABASE_PATH})`);
});
