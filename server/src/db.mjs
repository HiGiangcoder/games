import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDatabase(path) {
  if (path && path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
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
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS chat_attachments_uploader_idx ON chat_attachments(uploader_id, created_at DESC);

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
  `);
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
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export function mapChatMessage(row) {
  return {
    id: row.id,
    fromUserId: row.sender_id ?? null,
    fromUsername: row.sender_username,
    toUserId: row.recipient_id ?? null,
    toUsername: row.recipient_username,
    body: row.body,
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
    url: `/api/chat/attachments/${encodeURIComponent(row.id)}`,
    createdAt: normalizeTimestamp(row.created_at),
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
