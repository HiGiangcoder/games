import { supabase } from '@/lib/supabase';
import { getAuthUsername, getCurrentUserId, resolveUserId } from '@/lib/auth';
import { recordAccessLogSafely } from '@/lib/chat';

export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  role: 'user' | 'admin';
  isDisabled: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AdminMessageRow {
  id: string;
  senderId: string | null;
  senderUsername: string;
  recipientId: string | null;
  recipientUsername: string;
  body: string;
  createdAt: string;
}

export interface AdminLogRow {
  id: string;
  userId: string | null;
  username: string | null;
  eventType: string;
  createdAt: string;
}

function requireOnline() {
  if (!supabase) throw new Error('Online admin database is not configured in this build.');
  return supabase;
}

function mapUserRow(row: Record<string, unknown>): AdminUserRow {
  return {
    id: String(row.id),
    username: String(row.username ?? ''),
    displayName:
      typeof row.display_name === 'string' && row.display_name.trim()
        ? row.display_name.trim()
        : null,
    avatar:
      typeof row.avatar_url === 'string' && row.avatar_url.trim()
        ? row.avatar_url.trim()
        : null,
    role: row.role === 'admin' ? 'admin' : 'user',
    isDisabled: row.is_disabled === true,
    disabledAt: typeof row.disabled_at === 'string' ? row.disabled_at : null,
    disabledReason:
      typeof row.disabled_reason === 'string' ? row.disabled_reason : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

async function audit(eventType: string, metadata: Record<string, unknown>) {
  await recordAccessLogSafely({
    userId: getCurrentUserId() ?? (await resolveUserId()),
    username: getAuthUsername(),
    eventType,
    metadata,
  });
}

export async function fetchAdminUsers(query = ''): Promise<AdminUserRow[]> {
  const db = requireOnline();
  let builder = db
    .from('profiles')
    .select('id, username, display_name, avatar_url, role, is_disabled, disabled_at, disabled_reason, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(300);
  const clean = query.trim();
  if (clean) {
    const escaped = clean.replace(/[\\%_]/g, '\\$&');
    builder = builder.or(`username.ilike.%${escaped}%,display_name.ilike.%${escaped}%`);
  }
  const { data, error } = await builder;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => mapUserRow(row as Record<string, unknown>));
}

export async function fetchAdminMessages(query = ''): Promise<AdminMessageRow[]> {
  const db = requireOnline();
  const clean = query.trim();
  let builder = db
    .from('chat_messages')
    .select('id, sender_id, sender_username, recipient_id, recipient_username, body, created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (clean) {
    const escaped = clean.replace(/[\\%_]/g, '\\$&');
    builder = builder.or(
      `sender_username.ilike.%${escaped}%,recipient_username.ilike.%${escaped}%,body.ilike.%${escaped}%`,
    );
  }
  const { data, error } = await builder;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      senderId: typeof r.sender_id === 'string' ? r.sender_id : null,
      senderUsername: String(r.sender_username ?? ''),
      recipientId: typeof r.recipient_id === 'string' ? r.recipient_id : null,
      recipientUsername: String(r.recipient_username ?? ''),
      body: String(r.body ?? ''),
      createdAt: String(r.created_at ?? ''),
    };
  });
}

export async function fetchAdminLogs(): Promise<AdminLogRow[]> {
  const db = requireOnline();
  const { data, error } = await db
    .from('access_logs')
    .select('id, user_id, username, event_type, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      userId: typeof r.user_id === 'string' ? r.user_id : null,
      username: typeof r.username === 'string' ? r.username : null,
      eventType: String(r.event_type ?? ''),
      createdAt: String(r.created_at ?? ''),
    };
  });
}

export async function setAdminUserDisabled(
  target: AdminUserRow,
  disabled: boolean,
  reason = '',
): Promise<void> {
  const db = requireOnline();
  if (target.id === getCurrentUserId()) {
    throw new Error('You cannot disable your own admin account.');
  }
  const { error } = await db
    .from('profiles')
    .update({
      is_disabled: disabled,
      disabled_at: disabled ? new Date().toISOString() : null,
      disabled_reason: disabled ? reason.trim() || null : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', target.id);
  if (error) throw new Error(error.message);
  await audit(disabled ? 'admin_disable_user' : 'admin_enable_user', {
    targetUserId: target.id,
    targetUsername: target.username,
  });
}

export async function setAdminUserRole(
  target: AdminUserRow,
  role: 'user' | 'admin',
): Promise<void> {
  const db = requireOnline();
  if (target.id === getCurrentUserId() && role !== 'admin') {
    throw new Error('You cannot demote your own admin account.');
  }
  const { error } = await db
    .from('profiles')
    .update({ role, updated_at: new Date().toISOString() })
    .eq('id', target.id);
  if (error) throw new Error(error.message);
  await audit('admin_set_role', {
    targetUserId: target.id,
    targetUsername: target.username,
    role,
  });
}

export async function deleteAdminProfile(target: AdminUserRow): Promise<void> {
  const db = requireOnline();
  if (target.id === getCurrentUserId()) {
    throw new Error('You cannot delete your own admin profile.');
  }
  const { error } = await db.from('profiles').delete().eq('id', target.id);
  if (error) throw new Error(error.message);
  await audit('admin_delete_profile', {
    targetUserId: target.id,
    targetUsername: target.username,
  });
}

export async function deleteAdminMessage(message: AdminMessageRow): Promise<void> {
  const db = requireOnline();
  const { error } = await db.from('chat_messages').delete().eq('id', message.id);
  if (error) throw new Error(error.message);
  await audit('admin_delete_message', {
    messageId: message.id,
    senderUsername: message.senderUsername,
    recipientUsername: message.recipientUsername,
  });
}
