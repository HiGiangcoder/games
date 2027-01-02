import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  initCrypto,
  encryptMessageText,
  decryptMessageText,
  decryptReportSnapshot,
} from './crypto.mjs';

export const ENCRYPTED_BODY_PLACEHOLDER = '[enc]';

const ATTACHMENT_ID_RE = /^att_[a-z0-9]{6,40}$/i;
const ATTACHMENT_ENVELOPE_PREFIX = '[[ORZ_ATT]]';
const GROUP_ENVELOPE_PREFIX = '[[ORZ_GRP]]';

export function messageAad(id, senderId, recipientId) {
  return `msg:${id ?? ''}:${senderId ?? ''}:${recipientId ?? ''}`;
}

export function attachmentAad(id, uploaderId) {
  return `att:${id ?? ''}:${uploaderId ?? ''}`;
}

export function reportAad(id, reporterId) {
  return `report:${id ?? ''}:${reporterId ?? ''}`;
}

/**
 * Extract an attachment ID from either a direct `[[ORZ_ATT]]` message
 * or a group-wrapped `[[ORZ_GRP]]` message so attachment authorization
 * works reliably even when message bodies are encrypted at rest.
 */
export function extractAttachmentId(bodyText) {
  if (typeof bodyText !== 'string') return null;
  let candidate = bodyText.trim();
  if (candidate.startsWith(GROUP_ENVELOPE_PREFIX)) {
    try {
      const parsed = JSON.parse(candidate.slice(GROUP_ENVELOPE_PREFIX.length));
      if (parsed && parsed.t === 'm' && typeof parsed.b === 'string') {
        candidate = parsed.b.trim();
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }
  if (!candidate.startsWith(ATTACHMENT_ENVELOPE_PREFIX)) return null;
  try {
    const parsed = JSON.parse(candidate.slice(ATTACHMENT_ENVELOPE_PREFIX.length));
    const id = typeof parsed?.id === 'string' ? parsed.id.trim() : '';
    return ATTACHMENT_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migrateLegacyPlaintextMessages(db) {
  const legacyRows = db
    .prepare(
      `SELECT id, sender_id, recipient_id, body, created_at
       FROM chat_messages
       WHERE body_enc IS NULL AND body != ?`,
    )
    .all(ENCRYPTED_BODY_PLACEHOLDER);

  if (legacyRows.length === 0) return;

  const updateStmt = db.prepare(
    `UPDATE chat_messages
     SET body = ?,
         body_enc = ?,
         attachment_id = COALESCE(attachment_id, ?),
         retention_until = COALESCE(retention_until, datetime(created_at, '+24 months'))
     WHERE id = ?`,
  );

  db.exec('BEGIN');
  try {
    for (const row of legacyRows) {
      const aad = messageAad(row.id, row.sender_id, row.recipient_id);
      const encrypted = encryptMessageText(row.body, aad);
      const attachmentId = extractAttachmentId(row.body);
      updateStmt.run(ENCRYPTED_BODY_PLACEHOLDER, encrypted, attachmentId, row.id);
    }
    db.exec('COMMIT');
    console.log(`[orz-api] Encrypted ${legacyRows.length} legacy chat message(s) at rest (AES-256-GCM).`);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function openDatabase(path) {
  if (path && path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  initCrypto(path || ':memory:');

  const db = new DatabaseSync(path || ':memory:');
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      username_lower TEXT NOT NULL UNIQUE,
      display_name TEXT,
      avatar_url TEXT,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      is_disabled INTEGER NOT NULL DEFAULT 0,
      disabled_at TEXT,
      disabled_reason TEXT,
      privacy_consent_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      sender_id TEXT,
      sender_username TEXT NOT NULL,
      recipient_id TEXT,
      recipient_username TEXT NOT NULL,
      body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
      body_enc TEXT,
      attachment_id TEXT,
      retention_until TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS chat_messages_sender_idx ON chat_messages(sender_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS chat_messages_recipient_idx ON chat_messages(recipient_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS chat_attachments (
      id TEXT PRIMARY KEY,
      uploader_id TEXT NOT NULL,
      uploader_username TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      width INTEGER,
      height INTEGER,
      storage_path TEXT NOT NULL,
      enc_iv TEXT,
      enc_tag TEXT,
      retention_until TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS chat_attachments_uploader_idx ON chat_attachments(uploader_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS content_reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL,
      reporter_username TEXT NOT NULL,
      message_id TEXT,
      target_user_id TEXT,
      target_username TEXT,
      reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 80),
      details TEXT,
      message_snapshot_enc TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
      resolution_note TEXT,
      resolved_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS content_reports_status_idx ON content_reports(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS friendships (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL,
      requester_username TEXT NOT NULL,
      addressee_id TEXT NOT NULL,
      addressee_username TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx
      ON friendships (requester_id, addressee_id);
    CREATE INDEX IF NOT EXISTS friendships_addressee_idx
      ON friendships (addressee_id, status);

    CREATE TABLE IF NOT EXISTS fishing_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      coins INTEGER NOT NULL DEFAULT 0,
      rod_tier INTEGER NOT NULL DEFAULT 0 CHECK (rod_tier BETWEEN 0 AND 4),
      line_tier INTEGER NOT NULL DEFAULT 0 CHECK (line_tier BETWEEN 0 AND 4),
      hook_tier INTEGER NOT NULL DEFAULT 0 CHECK (hook_tier BETWEEN 0 AND 4),
      bait_id TEXT NOT NULL DEFAULT 'lure',
      bait_stock INTEGER NOT NULL DEFAULT 0,
      appearance_json TEXT NOT NULL DEFAULT '{}',
      dex_json TEXT NOT NULL DEFAULT '[]',
      showcase_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS data_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      request_type TEXT NOT NULL CHECK (request_type IN ('erasure', 'withdraw_consent')),
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'rejected')),
      anonymized_profile INTEGER NOT NULL DEFAULT 0,
      admin_note TEXT,
      handled_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      handled_at TEXT
    );
    CREATE INDEX IF NOT EXISTS data_requests_status_idx ON data_requests(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      game_id TEXT NOT NULL,
      host_user_id TEXT,
      host_username TEXT NOT NULL DEFAULT 'unknown',
      guest_user_id TEXT,
      guest_username TEXT,
      status TEXT NOT NULL DEFAULT 'waiting',
      state_json TEXT NOT NULL DEFAULT '{}',
      turn_user_id TEXT,
      winner_user_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY,
      game_id TEXT NOT NULL,
      from_user_id TEXT,
      from_username TEXT NOT NULL DEFAULT 'unknown',
      to_user_id TEXT,
      to_username TEXT,
      kind TEXT NOT NULL CHECK (kind IN ('username', 'link')),
      status TEXT NOT NULL DEFAULT 'pending',
      match_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS invites_to_user_idx ON invites(to_user_id, status);
    CREATE INDEX IF NOT EXISTS invites_to_username_idx ON invites(to_username, status);

    CREATE TABLE IF NOT EXISTS access_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      username TEXT,
      event_type TEXT NOT NULL CHECK (length(event_type) BETWEEN 1 AND 80),
      ip_address TEXT,
      user_agent TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      retention_until TEXT NOT NULL DEFAULT (datetime('now', '+12 months'))
    );
    CREATE INDEX IF NOT EXISTS access_logs_user_idx ON access_logs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS access_logs_retention_idx ON access_logs(retention_until);

    CREATE TABLE IF NOT EXISTS cloud_roots (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      path TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cloud_folders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      root_key TEXT NOT NULL,
      parent_id TEXT,
      name TEXT NOT NULL,
      template TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS cloud_folders_user_idx ON cloud_folders(user_id, root_key);

    CREATE TABLE IF NOT EXISTS cloud_files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      folder_id TEXT,
      root_key TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('tex', 'md', 'image', 'other')),
      source TEXT NOT NULL CHECK (source IN ('latex', 'markdown', 'upload')),
      content TEXT,
      storage_path TEXT,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS cloud_files_user_idx ON cloud_files(user_id, root_key, folder_id);

    CREATE TABLE IF NOT EXISTS cloud_shares (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      folder_id TEXT,
      file_id TEXT,
      permission TEXT NOT NULL CHECK (permission IN ('view', 'edit')),
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS cloud_shares_folder_idx ON cloud_shares(folder_id);
    CREATE INDEX IF NOT EXISTS cloud_shares_file_idx ON cloud_shares(file_id);

    CREATE TABLE IF NOT EXISTS ai_provider_config (
      provider TEXT PRIMARY KEY,
      account_id TEXT,
      token_enc TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS hidden_games (
      game_id TEXT PRIMARY KEY,
      hidden_by TEXT,
      hidden_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Idempotent schema upgrades for pre-existing production SQLite databases.
  ensureColumn(db, 'users', 'privacy_consent_at', 'TEXT');
  // Storage quota for the Cloud workspace: new accounts start at 0 GB and an
  // admin grants a specific amount (PATCH /api/admin/users/:id).
  ensureColumn(db, 'users', 'storage_quota_gb', 'REAL NOT NULL DEFAULT 0');
  // Cloudflare Workers AI access granted by an admin (admins always have access).
  ensureColumn(db, 'users', 'cf_ai_enabled', 'INTEGER NOT NULL DEFAULT 0');
  // Web Search AI tool (search.orzntg.id.vn) access granted by an admin.
  ensureColumn(db, 'users', 'search_ai_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'chat_messages', 'body_enc', 'TEXT');
  ensureColumn(db, 'chat_messages', 'attachment_id', 'TEXT');
  ensureColumn(db, 'chat_messages', 'retention_until', 'TEXT');
  ensureColumn(db, 'chat_attachments', 'enc_iv', 'TEXT');
  ensureColumn(db, 'chat_attachments', 'enc_tag', 'TEXT');
  ensureColumn(db, 'chat_attachments', 'retention_until', 'TEXT');
  ensureColumn(db, 'cloud_folders', 'deleted_at', 'TEXT');
  ensureColumn(db, 'cloud_files', 'deleted_at', 'TEXT');

  db.exec('CREATE INDEX IF NOT EXISTS chat_messages_att_idx ON chat_messages(attachment_id)');

  // Seed the default cloud root (admin can add more disks from AdminPage).
  const rootCount = db.prepare('SELECT COUNT(*) AS n FROM cloud_roots').get();
  if (!rootCount || rootCount.n === 0) {
    const defaultCloudPath =
      path === ':memory:' ? '/tmp/orz-games-cloud' : `${dirname(path)}/cloud`;
    mkdirSync(defaultCloudPath, { recursive: true });
    db.prepare(
      'INSERT INTO cloud_roots (id, key, label, path, enabled) VALUES (?, ?, ?, ?, 1)',
    ).run('root_home', 'home', 'Mặc định', defaultCloudPath);
  }

  // Encrypt any legacy plaintext messages at rest automatically on boot.
  migrateLegacyPlaintextMessages(db);

  // Prune expired sessions on startup.
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());

  return db;
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name ?? null,
    avatar: row.avatar_url ?? null,
    role: row.role === 'admin' ? 'admin' : 'user',
    isDisabled: row.is_disabled === 1 || row.is_disabled === true,
    disabledAt: row.disabled_at ?? null,
    disabledReason: row.disabled_reason ?? null,
    privacyConsentAt: row.privacy_consent_at ? normalizeTimestamp(row.privacy_consent_at) : null,
    storageQuotaGb: typeof row.storage_quota_gb === 'number' ? row.storage_quota_gb : 0,
    cfAiEnabled: row.cf_ai_enabled === 1 || row.cf_ai_enabled === true,
    searchAiEnabled: row.search_ai_enabled === 1 || row.search_ai_enabled === true,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export function mapChatMessage(row) {
  const aad = messageAad(row.id, row.sender_id, row.recipient_id);
  const body = row.body_enc ? decryptMessageText(row.body_enc, aad) : row.body;
  return {
    id: row.id,
    fromUserId: row.sender_id ?? null,
    fromUsername: row.sender_username,
    toUserId: row.recipient_id ?? null,
    toUsername: row.recipient_username,
    body,
    createdAt: normalizeTimestamp(row.created_at),
  };
}

export function mapChatAttachment(row) {
  return {
    id: row.id,
    uploaderId: row.uploader_id,
    uploaderUsername: row.uploader_username,
    name: row.filename,
    mime: row.mime_type,
    size: Number(row.size_bytes || 0),
    width: row.width != null ? Number(row.width) : undefined,
    height: row.height != null ? Number(row.height) : undefined,
    encrypted: Boolean(row.enc_iv && row.enc_tag),
    url: `/api/chat/attachments/${encodeURIComponent(row.id)}`,
    createdAt: normalizeTimestamp(row.created_at),
  };
}

export function mapContentReport(row) {
  const snapshot = row.message_snapshot_enc
    ? decryptReportSnapshot(row.message_snapshot_enc, reportAad(row.id, row.reporter_id))
    : null;
  return {
    id: row.id,
    reporterId: row.reporter_id,
    reporterUsername: row.reporter_username,
    messageId: row.message_id ?? null,
    targetUserId: row.target_user_id ?? null,
    targetUsername: row.target_username ?? null,
    reason: row.reason,
    details: row.details ?? null,
    messageSnapshot: snapshot,
    status: row.status,
    resolutionNote: row.resolution_note ?? null,
    resolvedBy: row.resolved_by ?? null,
    createdAt: normalizeTimestamp(row.created_at),
    resolvedAt: row.resolved_at ? normalizeTimestamp(row.resolved_at) : null,
  };
}

export function mapDataRequest(row) {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    requestType: row.request_type,
    reason: row.reason ?? null,
    status: row.status,
    anonymizedProfile: row.anonymized_profile === 1 || row.anonymized_profile === true,
    adminNote: row.admin_note ?? null,
    handledBy: row.handled_by ?? null,
    createdAt: normalizeTimestamp(row.created_at),
    handledAt: row.handled_at ? normalizeTimestamp(row.handled_at) : null,
  };
}

export function mapMatch(row) {
  return {
    id: row.id,
    gameId: row.game_id,
    hostUserId: row.host_user_id ?? null,
    hostUsername: row.host_username ?? 'unknown',
    guestUserId: row.guest_user_id ?? null,
    guestUsername: row.guest_username ?? null,
    status: row.status,
    state: safeJson(row.state_json, {}),
    turnUserId: row.turn_user_id ?? null,
    winnerUserId: row.winner_user_id ?? null,
    createdAt: normalizeTimestamp(row.created_at),
    updatedAt: normalizeTimestamp(row.updated_at),
  };
}

export function mapInvite(row) {
  return {
    id: row.id,
    gameId: row.game_id,
    fromUserId: row.from_user_id ?? null,
    fromUsername: row.from_username ?? 'unknown',
    toUserId: row.to_user_id ?? null,
    toUsername: row.to_username ?? null,
    kind: row.kind,
    status: row.status,
    matchId: row.match_id ?? null,
    createdAt: normalizeTimestamp(row.created_at),
    readAt: row.read_at ? normalizeTimestamp(row.read_at) : null,
  };
}

export function normalizeTimestamp(value) {
  if (!value) return new Date().toISOString();
  const text = String(value);
  return text.includes('T') ? text : `${text.replace(' ', 'T')}Z`;
}

export function safeJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

export function uid(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}
