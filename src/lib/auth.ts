import { createGameStorage } from '@/lib/storage';
import { backendFetch, BackendRequestError } from '@/lib/backend';

const authStorage = createGameStorage('auth');

export const GUEST_USERNAME = 'unknown';

interface AuthUser {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  role: 'user' | 'admin';
  isDisabled: boolean;
  privacyConsentAt: string | null;
}

let cachedUser: AuthUser | null = null;
let initialized = false;
const listeners = new Set<(username: string | null) => void>();
const profileListeners = new Set<(profile: AuthProfile) => void>();

export interface AuthProfile {
  username: string | null;
  displayName: string | null;
  avatar: string | null;
  role: 'user' | 'admin';
  isDisabled: boolean;
  privacyConsentAt?: string | null;
}

export interface LocalProfileRecord {
  username: string;
  displayName: string | null;
  avatar: string | null;
}

const LOCAL_PROFILES_KEY = 'localProfiles';

function readLocalProfiles(): Record<string, LocalProfileRecord> {
  const raw = authStorage.get<Record<string, LocalProfileRecord>>(LOCAL_PROFILES_KEY, {});
  const map: Record<string, LocalProfileRecord> =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  const currentName = getAuthUsername();
  if (currentName) {
    const key = currentName.toLowerCase();
    if (!map[key]) {
      map[key] = {
        username: currentName,
        displayName: getStoredDisplayName(),
        avatar: getStoredAvatar(),
      };
      authStorage.set(LOCAL_PROFILES_KEY, map);
    }
  }
  return map;
}

function recordLocalProfile(
  username: string,
  displayName: string | null,
  avatar: string | null,
  previousUsername?: string | null,
): void {
  const clean = username.trim();
  if (!clean) return;
  const map = readLocalProfiles();
  if (previousUsername && previousUsername.trim().toLowerCase() !== clean.toLowerCase()) {
    delete map[previousUsername.trim().toLowerCase()];
  }
  map[clean.toLowerCase()] = { username: clean, displayName, avatar };
  authStorage.set(LOCAL_PROFILES_KEY, map);
}

/** List locally registered user profiles (used for offline username existence & search checks). */
export function listLocalProfiles(): LocalProfileRecord[] {
  return Object.values(readLocalProfiles());
}

/** Look up a locally registered user profile case-insensitively. */
export function findLocalProfile(username: string): LocalProfileRecord | null {
  const key = username.trim().toLowerCase();
  if (!key) return null;
  return readLocalProfiles()[key] ?? null;
}

function getStoredDisplayName(): string | null {
  const value = authStorage.get<string | null>('displayName', null);
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function setStoredDisplayName(displayName: string | null): void {
  if (displayName && displayName.trim().length > 0) {
    authStorage.set('displayName', displayName.trim());
  } else {
    authStorage.remove('displayName');
  }
}

function getStoredAvatar(): string | null {
  const value = authStorage.get<string | null>('avatar', null);
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function setStoredAvatar(avatar: string | null): void {
  if (avatar && avatar.trim().length > 0) {
    authStorage.set('avatar', avatar.trim());
  } else {
    authStorage.remove('avatar');
  }
}

function getProfileSnapshot(): AuthProfile {
  return {
    username: cachedUser?.username ?? getAuthUsername(),
    displayName: cachedUser?.displayName ?? getStoredDisplayName(),
    avatar: cachedUser?.avatar ?? getStoredAvatar(),
    role: cachedUser?.role ?? 'user',
    isDisabled: cachedUser?.isDisabled ?? false,
    privacyConsentAt: cachedUser?.privacyConsentAt ?? null,
  };
}

function notifyProfile(): void {
  const snapshot = getProfileSnapshot();
  for (const listener of profileListeners) listener(snapshot);
}

function notify(): void {
  const username = cachedUser?.username ?? getAuthUsername();
  for (const listener of listeners) listener(username);
  notifyProfile();
}

/** Read the optional stored username (null when signed out). */
export function getAuthUsername(): string | null {
  const value = authStorage.get<string | null>('username', null);
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

export function getCurrentUserId(): string | null {
  return cachedUser?.id ?? null;
}

/** Current profile snapshot (username + optional display name). */
export function getProfile(): AuthProfile {
  return getProfileSnapshot();
}

/** Display name if set, otherwise the username, otherwise "unknown". */
export function getDisplayName(): string {
  const profile = getProfileSnapshot();
  return profile.displayName ?? profile.username ?? GUEST_USERNAME;
}

export function subscribeAuth(listener: (username: string | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribe to profile (username + display name) changes. */
export function subscribeProfile(listener: (profile: AuthProfile) => void): () => void {
  profileListeners.add(listener);
  listener(getProfileSnapshot());
  return () => {
    profileListeners.delete(listener);
  };
}

export function validateUsername(username: string): string | null {
  const name = username.trim();
  if (name.length < 3 || name.length > 20) return 'Username must be 3-20 characters.';
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) return 'Username may only use letters, digits, _ . -';
  return null;
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function isAdminProfile(profile: AuthProfile | null | undefined): boolean {
  return Boolean(profile && profile.role === 'admin');
}

export function getIsAdmin(): boolean {
  return cachedUser?.role === 'admin';
}

export function getIsDisabled(): boolean {
  return Boolean(cachedUser?.isDisabled);
}

export function validateDisplayName(displayName: string): string | null {
  const name = displayName.trim();
  if (name.length === 0) return 'Display name cannot be empty.';
  if (name.length > 32) return 'Display name must be 32 characters or less.';
  return null;
}

function setLocalUser(username: string): void {
  authStorage.set('username', username.trim());
}

function clearLocalUser(): void {
  authStorage.remove('username');
  authStorage.remove('displayName');
  authStorage.remove('avatar');
}

interface SessionProfileInfo {
  username: string;
  displayName: string | null;
  avatar: string | null;
  role: 'user' | 'admin';
  isDisabled: boolean;
  privacyConsentAt: string | null;
}

interface ServerUserPayload {
  id: string;
  username: string;
  displayName?: string | null;
  avatar?: string | null;
  role?: string;
  isDisabled?: boolean;
  privacyConsentAt?: string | null;
}

function profileInfoFromServerUser(user: Omit<ServerUserPayload, 'id'>): SessionProfileInfo {
  return {
    username: normalizeUsername(user.username),
    displayName: user.displayName ?? null,
    avatar: user.avatar ?? null,
    role: user.role === 'admin' ? 'admin' : 'user',
    isDisabled: user.isDisabled === true,
    privacyConsentAt: user.privacyConsentAt ?? null,
  };
}

function applyOnlineSession(userId: string, info: SessionProfileInfo): void {
  cachedUser = {
    id: userId,
    username: info.username,
    displayName: info.displayName,
    avatar: info.avatar,
    role: info.role,
    isDisabled: info.isDisabled,
    privacyConsentAt: info.privacyConsentAt,
  };
  setLocalUser(info.username);
  setStoredDisplayName(info.displayName);
  setStoredAvatar(info.avatar);
  recordLocalProfile(info.username, info.displayName, info.avatar);
  notify();
}

/** Restore the self-hosted backend session (cookie) into the local mirror. */
export function initAuth(): void {
  if (initialized) return;
  initialized = true;
  void (async () => {
    try {
      const data = await backendFetch<{ user: { id: string; username: string; displayName?: string | null; avatar?: string | null; role?: string; isDisabled?: boolean } }>('/api/auth/me');
      if (data.user?.id) {
        applyOnlineSession(data.user.id, profileInfoFromServerUser(data.user));
      }
    } catch {
      // 401/no backend in local dev: keep the offline local mirror as-is.
    }
  })();
}

/**
 * Sign in to an existing account with username + password.
 */
export async function signIn(username: string, password: string): Promise<string | null> {
  const nameError = validateUsername(username);
  if (nameError) return nameError;
  if (!password) return 'Please enter a password.';
  if (password.length > 128) return 'Password must be 128 characters or less.';
  const name = username.trim();

  if ((import.meta.env.VITE_FORCE_LOCAL_AUTH as string | undefined) === '1') {
    const existingProfile = findLocalProfile(name);
    const displayName = existingProfile?.displayName ?? getStoredDisplayName();
    const avatar = existingProfile?.avatar ?? getStoredAvatar();
    setLocalUser(name);
    setStoredDisplayName(displayName);
    setStoredAvatar(avatar);
    recordLocalProfile(name, displayName, avatar);
    await setLocalPasswordHash(password);
    cachedUser = {
      id: `local:${normalizeUsername(name)}`,
      username: normalizeUsername(name),
      displayName,
      avatar,
      role: 'user',
      isDisabled: false,
      privacyConsentAt: new Date().toISOString(),
    };
    notify();
    return null;
  }

  try {
    const data = await backendFetch<{ user: ServerUserPayload }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: normalizeUsername(name), password }),
    });
    const sessionUser = data.user;
    if (!sessionUser?.id) return 'Signed in, but your profile could not be synced. Please try again.';
    applyOnlineSession(sessionUser.id, profileInfoFromServerUser(sessionUser));
    return null;
  } catch (error) {
    if (error instanceof BackendRequestError) return error.message;
    return 'Could not reach the server. Please try again.';
  }
}

/**
 * Create a new account after explicit informed consent to the Privacy Policy
 * (Vietnam PDPL 91/2025/QH15 Art. 9).
 */
export async function registerAccount(
  username: string,
  password: string,
  privacyConsent: boolean,
): Promise<string | null> {
  const nameError = validateUsername(username);
  if (nameError) return nameError;
  if (!password || password.length < 6) return 'Password must be at least 6 characters.';
  if (password.length > 128) return 'Password must be 128 characters or less.';
  if (!privacyConsent) {
    return 'Please read and agree to the Privacy Policy before creating an account.';
  }
  const name = username.trim();

  if ((import.meta.env.VITE_FORCE_LOCAL_AUTH as string | undefined) === '1') {
    if (findLocalProfile(name)) return 'That username is already registered. Please switch to Login.';
    const displayName = getStoredDisplayName();
    const avatar = getStoredAvatar();
    setLocalUser(name);
    setStoredDisplayName(displayName);
    setStoredAvatar(avatar);
    recordLocalProfile(name, displayName, avatar);
    await setLocalPasswordHash(password);
    cachedUser = {
      id: `local:${normalizeUsername(name)}`,
      username: normalizeUsername(name),
      displayName,
      avatar,
      role: 'user',
      isDisabled: false,
      privacyConsentAt: new Date().toISOString(),
    };
    notify();
    return null;
  }

  const savedDisplayName = getStoredDisplayName();
  const savedAvatar = getStoredAvatar();
  try {
    const data = await backendFetch<{ user: ServerUserPayload }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: normalizeUsername(name),
        password,
        displayName: savedDisplayName,
        avatar: savedAvatar,
        privacyConsent: true,
      }),
    });
    const sessionUser = data.user;
    if (!sessionUser?.id) return 'Account created, but your profile could not be synced. Please try again.';
    applyOnlineSession(sessionUser.id, profileInfoFromServerUser(sessionUser));
    return null;
  } catch (error) {
    if (error instanceof BackendRequestError) return error.message;
    return 'Could not reach the server. Please try again.';
  }
}

/** Revoke all other active sessions for this account except the current device. */
export async function revokeOtherSessions(): Promise<{ revokedCount?: number; error?: string }> {
  if ((import.meta.env.VITE_FORCE_LOCAL_AUTH as string | undefined) === '1') {
    return { revokedCount: 0 };
  }
  try {
    const data = await backendFetch<{ ok: boolean; revokedCount: number }>(
      '/api/auth/sessions/revoke-others',
      { method: 'POST' },
    );
    return { revokedCount: data.revokedCount ?? 0 };
  } catch (error) {
    if (error instanceof BackendRequestError) return { error: error.message };
    return { error: 'Could not reach the server. Please try again.' };
  }
}

export type DataSubjectRequestType = 'erasure' | 'withdraw_consent';

/** Submit a password-verified data erasure or consent-withdrawal request. */
export async function submitDataSubjectRequest(input: {
  password: string;
  requestType: DataSubjectRequestType;
  reason?: string;
  anonymizeProfile?: boolean;
}): Promise<{ requestId?: string; error?: string }> {
  if (!input.password) return { error: 'Enter your current password to confirm this request.' };

  if ((import.meta.env.VITE_FORCE_LOCAL_AUTH as string | undefined) === '1') {
    if (!(await checkLocalPassword(input.password))) return { error: 'Current password is incorrect.' };
    return { requestId: `local_${Date.now()}` };
  }

  try {
    const data = await backendFetch<{
      ok: boolean;
      request?: { id: string };
      user?: ServerUserPayload;
    }>('/api/auth/erasure-request', {
      method: 'POST',
      body: JSON.stringify({
        password: input.password,
        requestType: input.requestType,
        reason: input.reason?.trim() || undefined,
        anonymizeProfile: input.anonymizeProfile === true,
      }),
    });
    if (data.user?.id) {
      applyOnlineSession(data.user.id, profileInfoFromServerUser(data.user));
    }
    return { requestId: data.request?.id };
  } catch (error) {
    if (error instanceof BackendRequestError) return { error: error.message };
    return { error: 'Could not submit your request. Please try again.' };
  }
}

/** Sign out and clear the stored username. */
export async function signOutUser(): Promise<void> {
  clearLocalUser();
  cachedUser = null;
  try {
    await backendFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // Already signed out / offline: local state is cleared either way.
  }
  notify();
}

/** Resolve the current user id, refreshing from the backend when needed. */
export async function resolveUserId(): Promise<string | null> {
  if (cachedUser) return cachedUser.id;
  try {
    const data = await backendFetch<{ user: { id: string; username: string; displayName?: string | null; avatar?: string | null; role?: string; isDisabled?: boolean } }>('/api/auth/me');
    const sessionUser = data.user;
    if (sessionUser && sessionUser.id) {
      const resolvedId = sessionUser.id;
      applyOnlineSession(resolvedId, profileInfoFromServerUser(sessionUser));
      return resolvedId;
    }
  } catch {
    return null;
  }
  return null;
}

async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(`orz-games:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function setLocalPasswordHash(password: string): Promise<void> {
  authStorage.set('passwordHash', await hashPassword(password));
}

async function checkLocalPassword(password: string): Promise<boolean> {
  const stored = authStorage.get<string | null>('passwordHash', null);
  if (!stored) return true;
  return stored === (await hashPassword(password));
}

/** Update the display name (shown in header/invites; username stays the login id). */
export async function updateDisplayName(displayName: string): Promise<string | null> {
  const err = validateDisplayName(displayName);
  if (err) return err;
  const name = displayName.trim();
  const username = cachedUser?.username ?? getAuthUsername();
  if (!username) return 'Please sign in first.';
  setStoredDisplayName(name);
  if (cachedUser) cachedUser = { ...cachedUser, displayName: name };
  recordLocalProfile(username, name, cachedUser?.avatar ?? getStoredAvatar());
  try {
    const data = await backendFetch<{ user: { id: string; username: string; displayName?: string | null; avatar?: string | null; role?: string; isDisabled?: boolean } }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ displayName: name }),
    });
    if (data.user?.id) applyOnlineSession(data.user.id, profileInfoFromServerUser(data.user));
  } catch (error) {
    if (error instanceof BackendRequestError) return error.message;
  }
  notify();
  return null;
}

/** Update the user's avatar (preset id or compressed image data URL; null resets to default initial). */
export async function updateAvatar(avatar: string | null): Promise<string | null> {
  const username = cachedUser?.username ?? getAuthUsername();
  if (!username) return 'Please sign in first.';
  const clean = avatar?.trim() ? avatar.trim() : null;
  setStoredAvatar(clean);
  if (cachedUser) cachedUser = { ...cachedUser, avatar: clean };
  recordLocalProfile(username, cachedUser?.displayName ?? getStoredDisplayName(), clean);
  try {
    const data = await backendFetch<{ user: { id: string; username: string; displayName?: string | null; avatar?: string | null; role?: string; isDisabled?: boolean } }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ avatar: clean }),
    });
    if (data.user?.id) applyOnlineSession(data.user.id, profileInfoFromServerUser(data.user));
  } catch {
    // Local avatar mirror already updated; server sync will retry next change.
  }
  notify();
  return null;
}

/**
 * Change the username (the login id) on the self-hosted backend. The server
 * checks uniqueness and updates the profile/session atomically; the local
 * mirror is only updated after the server confirms.
 */
export async function updateUsername(newUsername: string): Promise<string | null> {
  const err = validateUsername(newUsername);
  if (err) return err;
  const name = normalizeUsername(newUsername);
  const current = cachedUser?.username ?? getAuthUsername();
  if (!current) return 'Please sign in first.';
  if (name === normalizeUsername(current)) return 'That is already your username.';

  if ((import.meta.env.VITE_FORCE_LOCAL_AUTH as string | undefined) === '1') {
    if (findLocalProfile(name)) return 'That username is already taken.';
    setLocalUser(name);
    recordLocalProfile(name, cachedUser?.displayName ?? getStoredDisplayName(), cachedUser?.avatar ?? getStoredAvatar(), current);
    cachedUser = { id: `local:${name}`, username: name, displayName: cachedUser?.displayName ?? getStoredDisplayName(), avatar: cachedUser?.avatar ?? getStoredAvatar(), role: cachedUser?.role ?? 'user', isDisabled: cachedUser?.isDisabled ?? false, privacyConsentAt: cachedUser?.privacyConsentAt ?? null };
    notify();
    return null;
  }

  try {
    const data = await backendFetch<{ user: { id: string; username: string; displayName?: string | null; avatar?: string | null; role?: string; isDisabled?: boolean } }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ username: name }),
    });
    if (data.user?.id) applyOnlineSession(data.user.id, profileInfoFromServerUser(data.user));
    return null;
  } catch (error) {
    if (error instanceof BackendRequestError) return error.message;
    return 'Could not reach the server. Please try again.';
  }
}

/** Change password. Online re-verifies the current password on the server. */
export async function updatePassword(currentPassword: string, newPassword: string): Promise<string | null> {
  if (!currentPassword) return 'Please enter your current password.';
  if (newPassword.length < 6) return 'New password must be at least 6 characters.';
  const username = getAuthUsername();
  if (!username) return 'Please sign in first.';

  if ((import.meta.env.VITE_FORCE_LOCAL_AUTH as string | undefined) === '1') {
    if (!(await checkLocalPassword(currentPassword))) return 'Current password is incorrect.';
    await setLocalPasswordHash(newPassword);
    return null;
  }

  try {
    await backendFetch('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    return null;
  } catch (error) {
    if (error instanceof BackendRequestError) return error.message;
    return 'Could not reach the server. Please try again.';
  }
}
