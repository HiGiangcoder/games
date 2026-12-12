import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { publicUser, uid, nowIso } from './db.mjs';

export const SESSION_COOKIE = 'orz_session';
const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || 30);
const MAX_PASSWORD_LENGTH = 128;
const DUMMY_SALT = '00112233445566778899aabbccddeeff';

export function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase();
}

export function validateUsername(username) {
  const clean = String(username || '').trim();
  if (clean.length < 3 || clean.length > 20) return 'Username must be 3-20 characters.';
  if (!/^[a-zA-Z0-9_.-]+$/.test(clean)) return 'Username may only use letters, digits, _ . -';
  return null;
}

export function validatePassword(password, { minLength = 6 } = {}) {
  if (typeof password !== 'string' || password.length < minLength) {
    return `Password must be at least ${minLength} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be ${MAX_PASSWORD_LENGTH} characters or less.`;
  }
  return null;
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, expectedHash) {
  const pw = String(password || '');
  if (pw.length === 0 || pw.length > MAX_PASSWORD_LENGTH) return false;
  const actual = scryptSync(pw, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(db, userId) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    hashToken(token),
    userId,
    expiresAt,
  );
  return token;
}

export function destroySession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function revokeOtherSessions(db, userId, keepToken) {
  if (!userId) return 0;
  if (!keepToken) return revokeAllUserSessions(db, userId);
  const res = db
    .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
    .run(userId, hashToken(keepToken));
  return Number(res?.changes || 0);
}

export function revokeAllUserSessions(db, userId) {
  if (!userId) return 0;
  const res = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return Number(res?.changes || 0);
}

export function pruneExpiredSessions(db) {
  const res = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
  return Number(res?.changes || 0);
}

export function findUserByUsername(db, username) {
  return db.prepare('SELECT * FROM users WHERE username_lower = ?').get(normalizeUsername(username));
}

export function findUserById(db, id) {
  if (!id) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function isSecureRequest(req) {
  if (process.env.SESSION_COOKIE_SECURE === 'true') return true;
  if (process.env.SESSION_COOKIE_SECURE === 'false') return false;
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return proto.split(',')[0].trim() === 'https';
}

export function sessionCookie(token, req) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  const maxAge = SESSION_TTL_DAYS * 24 * 60 * 60;
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearCookie(req) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`;
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key) {
      try {
        out[key] = decodeURIComponent(rest.join('='));
      } catch {
        out[key] = rest.join('=');
      }
    }
  }
  return out;
}

export function getSessionToken(req) {
  return parseCookies(req)[SESSION_COOKIE] || null;
}

export function getSessionUser(db, req) {
  const token = getSessionToken(req);
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), nowIso());
  if (!row) return null;
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(
    nowIso(),
    hashToken(token),
  );
  return row;
}

export function registerUser(db, usernameInput, password, profile = {}) {
  const username = normalizeUsername(usernameInput);
  const validation = validateUsername(username);
  if (validation) throw httpError(400, validation);
  const pwErr = validatePassword(password, { minLength: 6 });
  if (pwErr) throw httpError(400, pwErr);
  if (profile.privacyConsent !== true) {
    throw httpError(
      400,
      'Please read and agree to the Privacy Policy & Terms before creating an account.',
    );
  }

  const existing = findUserByUsername(db, username);
  if (existing) {
    throw httpError(409, 'That username is already registered. Please switch to Login.');
  }

  const bootstrapAdmin =
    normalizeUsername(process.env.ADMIN_BOOTSTRAP_USERNAME || '') === username && username.length > 0;
  const { salt, hash } = hashPassword(password);
  const now = nowIso();
  const displayName =
    typeof profile.displayName === 'string' && profile.displayName.trim()
      ? profile.displayName.trim().slice(0, 32)
      : null;
  const avatar =
    typeof profile.avatar === 'string' && profile.avatar.trim()
      ? profile.avatar.trim().slice(0, 260_000)
      : null;

  db.prepare(
    `INSERT INTO users
     (id, username, username_lower, display_name, avatar_url, password_hash, password_salt, role, privacy_consent_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    uid('user'),
    username,
    username,
    displayName,
    avatar,
    hash,
    salt,
    bootstrapAdmin ? 'admin' : 'user',
    now,
    now,
    now,
  );
  return findUserByUsername(db, username);
}

export function loginUser(db, usernameInput, password) {
  const username = normalizeUsername(usernameInput);
  const validation = validateUsername(username);
  if (validation) throw httpError(400, validation);
  const pwErr = validatePassword(password, { minLength: 1 });
  if (pwErr) throw httpError(400, pwErr);

  let user = findUserByUsername(db, username);
  if (!user) {
    // Run scrypt even on unknown user so timing matches valid-user lookups.
    scryptSync(String(password), DUMMY_SALT, 64);
    throw httpError(401, 'Invalid username or password.');
  }

  if (!verifyPassword(password, user.password_salt, user.password_hash)) {
    throw httpError(401, 'Invalid username or password.');
  }

  const bootstrapAdmin =
    normalizeUsername(process.env.ADMIN_BOOTSTRAP_USERNAME || '') === username && username.length > 0;
  if (bootstrapAdmin && user.role !== 'admin') {
    db.prepare("UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?").run(nowIso(), user.id);
    user = findUserById(db, user.id);
  }

  if (user.is_disabled === 1 || user.is_disabled === true) {
    throw httpError(403, 'This account has been disabled by an administrator.');
  }
  return user;
}

export function toPublicProfile(user) {
  return publicUser(user);
}

export function httpError(status, message, extra = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, extra);
  return error;
}
