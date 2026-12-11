import { backendFetch } from '@/lib/backend';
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

async function audit(eventType: string, metadata: Record<string, unknown>) {
  await recordAccessLogSafely({
    userId: getCurrentUserId() ?? (await resolveUserId()),
    username: getAuthUsername(),
    eventType,
    metadata,
  });
}

export async function fetchAdminUsers(query = ''): Promise<AdminUserRow[]> {
  const data = await backendFetch<{ users: AdminUserRow[] }>(`/api/admin/users?q=${encodeURIComponent(query.trim())}`);
  return data.users ?? [];
}

export async function fetchAdminMessages(query = ''): Promise<AdminMessageRow[]> {
  const data = await backendFetch<{ messages: AdminMessageRow[] }>(`/api/admin/messages?q=${encodeURIComponent(query.trim())}`);
  return data.messages ?? [];
}

export async function fetchAdminLogs(): Promise<AdminLogRow[]> {
  const data = await backendFetch<{ logs: AdminLogRow[] }>('/api/admin/logs');
  return data.logs ?? [];
}

export async function setAdminUserDisabled(
  target: AdminUserRow,
  disabled: boolean,
  reason = '',
): Promise<void> {
  if (target.id === getCurrentUserId()) {
    throw new Error('You cannot disable your own admin account.');
  }
  await backendFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ isDisabled: disabled, reason }),
  });
  await audit(disabled ? 'admin_disable_user' : 'admin_enable_user', {
    targetUserId: target.id,
    targetUsername: target.username,
  });
}

export async function setAdminUserRole(
  target: AdminUserRow,
  role: 'user' | 'admin',
): Promise<void> {
  if (target.id === getCurrentUserId() && role !== 'admin') {
    throw new Error('You cannot demote your own admin account.');
  }
  await backendFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
  await audit('admin_set_role', {
    targetUserId: target.id,
    targetUsername: target.username,
    role,
  });
}

export async function deleteAdminProfile(target: AdminUserRow): Promise<void> {
  if (target.id === getCurrentUserId()) {
    throw new Error('You cannot delete your own admin profile.');
  }
  await backendFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
  await audit('admin_delete_profile', {
    targetUserId: target.id,
    targetUsername: target.username,
  });
}

export async function deleteAdminMessage(message: AdminMessageRow): Promise<void> {
  await backendFetch(`/api/admin/messages/${encodeURIComponent(message.id)}`, { method: 'DELETE' });
  await audit('admin_delete_message', {
    messageId: message.id,
    senderUsername: message.senderUsername,
    recipientUsername: message.recipientUsername,
  });
}
