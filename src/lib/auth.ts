import { createGameStorage } from '@/lib/storage';
import { isOnlineEnabled, supabase } from '@/lib/supabase';

const authStorage = createGameStorage('auth');

export const GUEST_USERNAME = 'unknown';

interface AuthUser {
  id: string;
  username: string;
  displayName: string | null;
}

let cachedUser: AuthUser | null = null;
let initialized = false;
const listeners = new Set<(username: string | null) => void>();
const profileListeners = new Set<(profile: AuthProfile) => void>();

export interface AuthProfile {
  username: string | null;
  displayName: string | null;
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

function getProfileSnapshot(): AuthProfile {
  return {
    username: cachedUser?.username ?? getAuthUsername(),
    displayName: cachedUser?.displayName ?? getStoredDisplayName(),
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

export function validateDisplayName(displayName: string): string | null {
  const name = displayName.trim();
  if (name.length === 0) return 'Display name cannot be empty.';
  if (name.length > 32) return 'Display name must be 32 characters or less.';
  return null;
}

/** Supabase needs an email; derive a stable internal one from the username. */
function deriveEmail(username: string): string {
  return `${username.trim().toLowerCase()}@orz.games`;
}

function setLocalUser(username: string): void {
  authStorage.set('username', username.trim());
}

function clearLocalUser(): void {
  authStorage.remove('username');
  authStorage.remove('displayName');
}

async function upsertProfile(
  userId: string,
  username: string,
  displayName?: string | null,
): Promise<void> {
  if (!supabase) return;
  const row: { id: string; username: string; display_name?: string | null } = {
    id: userId,
    username: username.trim(),
  };
  if (displayName !== undefined) row.display_name = displayName?.trim() ? displayName.trim() : null;
  await supabase.from('profiles').upsert(row);
}

/** Wire Supabase auth state into the cached user + localStorage mirror. */
export function initAuth(): void {
  if (initialized || !supabase) return;
  initialized = true;

  const applySession = (userId: string | null, username: string | null, displayName: string | null = null) => {
    if (userId && username) {
      cachedUser = { id: userId, username, displayName: displayName ?? getStoredDisplayName() };
      setLocalUser(username);
      setStoredDisplayName(cachedUser.displayName);
    } else {
      cachedUser = null;
      clearLocalUser();
    }
    notify();
  };

  const resolveDisplayName = (user: { user_metadata?: Record<string, unknown> }): string | null => {
    const meta = user.user_metadata?.displayName ?? user.user_metadata?.display_name;
    return typeof meta === 'string' && meta.trim().length > 0 ? meta : getStoredDisplayName();
  };

  supabase.auth.getSession().then(({ data }) => {
    const user = data.session?.user;
    if (user) {
      const username =
        (user.user_metadata?.username as string | undefined) ??
        user.email?.split('@')[0] ??
        getAuthUsername();
      applySession(user.id, username ?? null, resolveDisplayName(user));
    }
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    if (!user) {
      applySession(null, null);
      return;
    }
    const username =
      (user.user_metadata?.username as string | undefined) ??
      user.email?.split('@')[0] ??
      getAuthUsername();
    applySession(user.id, username ?? null, resolveDisplayName(user));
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
    setLocalUser(name);
    await setLocalPasswordHash(password);
    cachedUser = { id: `local:${name.toLowerCase()}`, username: name, displayName: getStoredDisplayName() };
    notify();
    return null;
  }

  const email = deriveEmail(name);
  const savedDisplayName = getStoredDisplayName();
  const signedIn = await supabase.auth.signInWithPassword({ email, password });
  if (!signedIn.error && signedIn.data.user) {
    const metaName = signedIn.data.user.user_metadata?.displayName;
    const displayName = typeof metaName === 'string' && metaName.trim().length > 0 ? metaName : savedDisplayName;
    cachedUser = { id: signedIn.data.user.id, username: name, displayName };
    setLocalUser(name);
    setStoredDisplayName(displayName);
    await upsertProfile(signedIn.data.user.id, name, displayName);
    notify();
    return null;
  }

  // Account does not exist yet (or wrong password): try registering once.
  const signedUp = await supabase.auth.signUp({
    email,
    password,
    options: { data: { username: name } },
  });
  if (signedUp.error) {
    return signedUp.data.user
      ? 'Could not sign in. Please check your password.'
      : 'Could not create this account. Try another username.';
  }
  if (signedUp.data.user) {
    cachedUser = { id: signedUp.data.user.id, username: name, displayName: savedDisplayName };
    setLocalUser(name);
    setStoredDisplayName(savedDisplayName);
    await upsertProfile(signedUp.data.user.id, name, savedDisplayName);
  }
  notify();
  return null;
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
      cachedUser = { id: data.user.id, username, displayName: getStoredDisplayName() };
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

  if (!isOnlineEnabled || !supabase) {
    setLocalUser(name);
    cachedUser = { id: `local:${name.toLowerCase()}`, username: name, displayName };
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
    data: { username: name, displayName },
  });
  if (error) return `Could not change username: ${error.message}`;
  await upsertProfile(userId, name, displayName);
  cachedUser = { id: userId, username: name, displayName };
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
