import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import {
  chmodSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const ENC_PREFIX = 'enc:v1:';
const IV_BYTES = 12;

let messageKey = null;
let attachmentKey = null;
let reportKey = null;
let keySource = 'uninitialized';

function parseRawKey(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  try {
    const b64 = Buffer.from(trimmed, 'base64');
    if (b64.length === 32) return b64;
  } catch {
    // Fall through to passphrase HKDF derivation.
  }
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(trimmed, 'utf8'), 'orz-games-env-key-v1', 'master-key', 32),
  );
}

function deriveSubkeys(masterKey) {
  messageKey = Buffer.from(
    hkdfSync('sha256', masterKey, 'orz-games-subkey-v1', 'chat-messages-aes256gcm', 32),
  );
  attachmentKey = Buffer.from(
    hkdfSync('sha256', masterKey, 'orz-games-subkey-v1', 'chat-attachments-aes256gcm', 32),
  );
  reportKey = Buffer.from(
    hkdfSync('sha256', masterKey, 'orz-games-subkey-v1', 'content-reports-aes256gcm', 32),
  );
}

/**
 * Initialize AES-256-GCM subkeys for data-at-rest encryption.
 * Priority:
 * 1. `DATA_ENCRYPTION_KEY` environment variable (recommended in production)
 * 2. Persistent 0600 key file next to the SQLite database (`.orz-master.key`)
 * 3. Ephemeral random key for `:memory:` databases (tests)
 */
export function initCrypto(databasePath) {
  const envKey = parseRawKey(process.env.DATA_ENCRYPTION_KEY);
  if (envKey) {
    deriveSubkeys(envKey);
    keySource = 'env';
    return keySource;
  }

  if (databasePath && databasePath !== ':memory:') {
    const dir = dirname(databasePath);
    mkdirSync(dir, { recursive: true });
    const keyFile = join(dir, '.orz-master.key');
    if (existsSync(keyFile)) {
      const stored = parseRawKey(readFileSync(keyFile, 'utf8'));
      if (stored) {
        deriveSubkeys(stored);
        keySource = 'keyfile';
        return keySource;
      }
    }
    const generated = randomBytes(32);
    writeFileSync(keyFile, `${generated.toString('hex')}\n`, { mode: 0o600 });
    try {
      chmodSync(keyFile, 0o600);
    } catch {
      // Ignore chmod errors on non-POSIX filesystems.
    }
    deriveSubkeys(generated);
    keySource = 'keyfile-created';
    console.warn(
      `[orz-api] Generated local data-at-rest key at ${keyFile} (0600). Set DATA_ENCRYPTION_KEY in production for portable backups.`,
    );
    return keySource;
  }

  deriveSubkeys(randomBytes(32));
  keySource = 'ephemeral';
  return keySource;
}

export function getCryptoStatus() {
  return {
    initialized: Boolean(messageKey && attachmentKey && reportKey),
    algorithm: 'AES-256-GCM',
    keySource,
  };
}

function ensureKeys() {
  if (!messageKey || !attachmentKey || !reportKey) {
    initCrypto(':memory:');
  }
}

function encryptWithKey(key, plaintext, aad = '') {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  if (aad) cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

function decryptWithKey(key, stored, aad = '') {
  if (stored == null) return '';
  const text = String(stored);
  if (!text.startsWith(ENC_PREFIX)) return text;
  const parts = text.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3) return '[Encrypted content unavailable]';
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return '[Encrypted content unavailable]';
  }
}

export function isEncryptedEnvelope(value) {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

export function encryptMessageText(plaintext, aad = '') {
  ensureKeys();
  return encryptWithKey(messageKey, plaintext, aad);
}

export function decryptMessageText(stored, aad = '') {
  ensureKeys();
  return decryptWithKey(messageKey, stored, aad);
}

export function encryptReportSnapshot(plaintext, aad = '') {
  ensureKeys();
  return encryptWithKey(reportKey, plaintext, aad);
}

export function decryptReportSnapshot(stored, aad = '') {
  ensureKeys();
  return decryptWithKey(reportKey, stored, aad);
}

/**
 * Stream-encrypt a completed upload file onto disk with AES-256-GCM + AAD.
 */
export async function encryptAttachmentFile(sourcePath, destPath, aad = '') {
  ensureKeys();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', attachmentKey, iv);
  if (aad) cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  await pipeline(createReadStream(sourcePath), cipher, createWriteStream(destPath, { mode: 0o600 }));
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64url'),
    tag: tag.toString('base64url'),
  };
}

/**
 * Verify GCM authentication tag completely in streaming chunks (~64 KB RAM, safe for 100 MB files)
 * BEFORE sending a single plaintext byte to the client.
 */
export async function verifyEncryptedAttachmentFile(filePath, ivB64, tagB64, aad = '') {
  ensureKeys();
  const iv = Buffer.from(String(ivB64), 'base64url');
  const tag = Buffer.from(String(tagB64), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', attachmentKey, iv);
  if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(tag);
  const sink = new Writable({
    write(_chunk, _encoding, cb) {
      cb();
    },
  });
  await pipeline(createReadStream(filePath), decipher, sink);
}

/**
 * Stream-decrypt an already-verified AES-256-GCM encrypted file (~64 KB RAM) straight to an HTTP response.
 */
export async function streamDecryptedAttachmentFile(filePath, ivB64, tagB64, aad, destStream) {
  ensureKeys();
  const iv = Buffer.from(String(ivB64), 'base64url');
  const tag = Buffer.from(String(tagB64), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', attachmentKey, iv);
  if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(tag);
  await pipeline(createReadStream(filePath), decipher, destStream);
}

/**
 * Verify GCM authentication tag completely BEFORE returning decrypted attachment bytes (small-file helper).
 */
export async function decryptAttachmentFile(filePath, ivB64, tagB64, aad = '') {
  ensureKeys();
  const ciphertext = await readFile(filePath);
  const iv = Buffer.from(String(ivB64), 'base64url');
  const tag = Buffer.from(String(tagB64), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', attachmentKey, iv);
  if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
