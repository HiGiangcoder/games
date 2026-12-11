import { createGameStorage } from '@/lib/storage';
import { isOnlineEnabled, supabase } from '@/lib/supabase';

const authStorage = createGameStorage('auth');

export const GUEST_USERNAME = 'unknown';

interface AuthUser {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  role: 'user' | 'admin';
  isDisabled: boolean;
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

/** Supabase needs an email; derive a stable internal one from the username. */
function deriveEmail(username: string): string {
  return `${normalizeUsername(username)}@orz.games`;
}

function setLocalUser(username: string): void {
  authStorage.set('username', username.trim());
}

function clearLocalUser(): void {
  authStorage.remove('username');
  authStorage.remove('displayName');
  authStorage.remove('avatar');
}

async function upsertProfile(
  userId: string,
  username: string,
  displayName?: string | null,
  avatar?: string | null,
): Promise<boolean> {
  if (!supabase) return false;
  const row: Record<string, unknown> = {
    id: userId,
    username: normalizeUsername(username),
    updated_at: new Date().toISOString(),
  };
  if (displayName !== undefined) {
    row.display_name = displayName?.trim() ? displayName.trim() : null;
  }
  if (avatar !== undefined) {
    row.avatar_url = avatar?.trim() ? avatar.trim() : null;
  }
  const { error } = await supabase.from('profiles').upsert(row);
  return !error;
}

interface SessionProfileInfo {
  username: string;
  displayName: string | null;
  avatar: string | null;
  role: 'user' | 'admin';
  isDisabled: boolean;
}

function userMetaString(user: { user_metadata?: Record<string, unknown> }, key: string): string | null {
  const value = user.user_metadata?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function usernameFromSessionUser(
  user: { email?: string; user_metadata?: Record<string, unknown> },
): string | null {
  const fromMeta = userMetaString(user, 'username');
  if (fromMeta) return normalizeUsername(fromMeta);
  const fromEmail = user.email?.split('@')[0];
  if (fromEmail) return normalizeUsername(fromEmail);
  const stored = getAuthUsername();
  return stored ? normalizeUsername(stored) : null;
}

/**
 * Single source of truth for online identity: a Supabase session is only
 * usable once its matching `profiles` row exists. This runs on sign-in,
 * sign-up completion and session restore, so accounts created by older buggy
 * flows heal themselves instead of staying invisible to other users.
 */
async function ensureProfileForSession(user: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}): Promise<SessionProfileInfo | null> {
  if (!supabase) return null;
  const username = usernameFromSessionUser(user);
  if (!username) return null;

  const displayName =
    userMetaString(user, 'displayName') ??
    userMetaString(user, 'display_name') ??
    getStoredDisplayName();
  const avatar =
    userMetaString(user, 'avatar') ??
    userMetaString(user, 'avatar_url') ??
    getStoredAvatar();

  const { data: existing } = await supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url, role, is_disabled')
    .eq('id', user.id)
    .maybeSingle();

  if (existing) {
    const existingUsername = normalizeUsername(String(existing.username ?? username));
    if (existingUsername !== username) {
      await upsertProfile(user.id, existingUsername, displayName, avatar);
    }
    return {
      username: existingUsername,
      displayName:
        typeof existing.display_name === 'string' && existing.display_name.trim()
          ? existing.display_name.trim()
          : displayName,
      avatar:
        typeof existing.avatar_url === 'string' && existing.avatar_url.trim()
          ? existing.avatar_url.trim()
          : avatar,
      role: existing.role === 'admin' ? 'admin' : 'user',
      isDisabled: existing.is_disabled === true,
    };
  }

  const created = await upsertProfile(user.id, username, displayName, avatar);
  if (!created) return null;
  return { username, displayName, avatar, role: 'user', isDisabled: false };
}

function applyOnlineSession(userId: string, info: SessionProfileInfo): void {
  cachedUser = {
    id: userId,
    username: info.username,
    displayName: info.displayName,
    avatar: info.avatar,
    role: info.role,
    isDisabled: info.isDisabled,
  };
  setLocalUser(info.username);
  setStoredDisplayName(info.displayName);
  setStoredAvatar(info.avatar);
  recordLocalProfile(info.username, info.displayName, info.avatar);
  notify();
}

/** Wire Supabase auth state into the cached user + localStorage mirror. */
export function initAuth(): void {
  if (initialized || !supabase) return;
  initialized = true;

  const applySession = (user: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  } | null) => {
    if (!user) {
      cachedUser = null;
      clearLocalUser();
      notify();
      return;
    }
    void ensureProfileForSession(user).then((info) => {
      if (!info) {
        // Session exists but username/profile could not be resolved yet.
        // Keep the local mirror untouched and retry on the next auth event
        // instead of pretending to be a fully synced online user.
        notify();
        return;
      }
      applyOnlineSession(user.id, info);
    });
  };

  supabase.auth.getSession().then(({ data }) => {
    if (data.session?.user) applySession(data.session.user);
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    applySession(session?.user ?? null);
  });
}

/**
 * Sign in with username + password. When online accounts are configured this
 * uses Supabase (auto-registering on first login); otherwise it keeps the
 * original local-only nickname behaviour. Returns an error or null.
 */
export async function signIn(username: string, password: string): Promise<string | null> {
  const nameError = validateUsername(username);
  if (nameError) return nameError;
  if (!password) return 'Please enter a password.';
  const name = username.trim();

  if (!isOnlineEnabled || !supabase) {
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
    };
    notify();
    return null;
  }

  const email = deriveEmail(name);
  const savedDisplayName = getStoredDisplayName();
  const savedAvatar = getStoredAvatar();
  const signedIn = await supabase.auth.signInWithPassword({ email, password });
  if (!signedIn.error && signedIn.data.session && signedIn.data.user) {
    const info = await ensureProfileForSession(signedIn.data.user);
    if (!info) {
      return 'Signed in, but your profile could not be synced. Please try again.';
    }
    applyOnlineSession(signedIn.data.user.id, info);
    return null;
  }

  if (signedIn.error && signedIn.error.message === 'Invalid login credentials') {
    // Either the account does not exist yet, or the password is wrong. Try to
    // create the account once; if creation succeeds but returns no session
    // (email confirmation enabled), do NOT fake a logged-in state.
    const signedUp = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username: normalizeUsername(name), displayName: savedDisplayName, avatar: savedAvatar } },
    });
    if (signedUp.error) {
      return signedUp.data.user
        ? 'Could not sign in. Please check your password.'
        : 'Could not create this account. Try another username.';
    }
    if (signedUp.data.session && signedUp.data.user) {
      const info = await ensureProfileForSession(signedUp.data.user);
      if (!info) return 'Created your account, but your profile could not be synced. Please sign in again.';
      applyOnlineSession(signedUp.data.user.id, info);
      return null;
    }
    const retry = await supabase.auth.signInWithPassword({ email, password });
    if (!retry.error && retry.data.session && retry.data.user) {
      const info = await ensureProfileForSession(retry.data.user);
      if (!info) return 'Signed in, but your profile could not be synced. Please try again.';
      applyOnlineSession(retry.data.user.id, info);
      return null;
    }
    return 'Account created, but this project requires email confirmation before sign-in. Disable email confirmation for @orz.games accounts in Supabase Auth, then try again.';
  }

  return signedIn.error
    ? `Could not sign in: ${signedIn.error.message}`
    : 'Could not sign in. Please try again.';
}

/** Sign out and clear the stored username. */
export async function signOutUser(): Promise<void> {
  clearLocalUser();
  cachedUser = null;
  if (supabase) {
    await supabase.auth.signOut().catch(() => undefined);
  }
  notify();
}

/** Resolve the current user id, refreshing from Supabase when needed. */
export async function resolveUserId(): Promise<string | null> {
  if (cachedUser) return cachedUser.id;
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    const username =
      (data.user.user_metadata?.username as string | undefined) ?? getAuthUsername();
    if (username) {
      const info = await ensureProfileForSession(data.user);
      if (!info) return null;
      cachedUser = {
        id: data.user.id,
        username: info.username,
        displayName: info.displayName,
        avatar: info.avatar,
        role: info.role,
        isDisabled: info.isDisabled,
      };
      return cachedUser.id;
    }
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
  if (supabase && isOnlineEnabled) {
    const userId = await resolveUserId();
    if (userId) {
      await supabase.auth.updateUser({ data: { username, displayName: name } });
      await upsertProfile(userId, username, name);
    }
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
  if (supabase && isOnlineEnabled) {
    const userId = await resolveUserId();
    if (userId) {
      const displayName = cachedUser?.displayName ?? getStoredDisplayName();
      await supabase.auth.updateUser({ data: { username, displayName, avatar: clean } }).catch(() => undefined);
      await upsertProfile(userId, username, displayName, clean).catch(() => undefined);
    }
  }
  notify();
  return null;
}

/**
 * Change the username (the login id). Online this also moves the derived
 * internal email, so the Supabase project must have email confirmation off
 * (the derived @orz.games address cannot receive mail). Returns error or null.
 */
export async function updateUsername(newUsername: string): Promise<string | null> {
  const err = validateUsername(newUsername);
  if (err) return err;
  const name = newUsername.trim();
  const current = cachedUser?.username ?? getAuthUsername();
  if (!current) return 'Please sign in first.';
  if (name.toLowerCase() === current.toLowerCase()) return 'That is already your username.';
  const displayName = cachedUser?.displayName ?? getStoredDisplayName();
  const avatar = cachedUser?.avatar ?? getStoredAvatar();

  if (!isOnlineEnabled || !supabase) {
    if (findLocalProfile(name)) return 'That username is already taken.';
    setLocalUser(name);
    recordLocalProfile(name, displayName, avatar, current);
    cachedUser = { id: `local:${normalizeUsername(name)}`, username: normalizeUsername(name), displayName, avatar, role: cachedUser?.role ?? 'user', isDisabled: cachedUser?.isDisabled ?? false };
    notify();
    return null;
  }

  const userId = await resolveUserId();
  if (!userId) return 'Please sign in again, then try changing your username.';
  const { data: taken } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', name)
    .neq('id', userId)
    .maybeSingle();
  if (taken) return 'That username is already taken.';
  const { error } = await supabase.auth.updateUser({
    email: deriveEmail(name),
    data: { username: name, displayName, avatar },
  });
  if (error) return `Could not change username: ${error.message}`;
  const ok = await upsertProfile(userId, name, displayName, avatar);
  if (!ok) return 'Username changed in auth, but your public profile could not be updated.';
  cachedUser = { id: userId, username: normalizeUsername(name), displayName, avatar, role: cachedUser?.role ?? 'user', isDisabled: cachedUser?.isDisabled ?? false };
  setLocalUser(name);
  notify();
  return null;
}

/** Change password. Online re-verifies the current password first. Returns error or null. */
export async function updatePassword(currentPassword: string, newPassword: string): Promise<string | null> {
  if (!currentPassword) return 'Please enter your current password.';
  if (newPassword.length < 6) return 'New password must be at least 6 characters.';
  const username = getAuthUsername();
  if (!username) return 'Please sign in first.';

  if (!isOnlineEnabled || !supabase) {
    if (!(await checkLocalPassword(currentPassword))) return 'Current password is incorrect.';
    await setLocalPasswordHash(newPassword);
    return null;
  }

  const verify = await supabase.auth.signInWithPassword({
    email: deriveEmail(username),
    password: currentPassword,
  });
  if (verify.error) return 'Current password is incorrect.';
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) return `Could not change password: ${error.message}`;
  return null;
}
