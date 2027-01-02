import { backendFetch } from '@/lib/backend';
import { getCurrentUserId } from '@/lib/auth';
import { setHiddenGameIdsLocal } from '@/lib/gameVisibility';

export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  role: 'user' | 'admin';
  isDisabled: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  privacyConsentAt: string | null;
  /** Cloud workspace quota in GB; new accounts start at 0. */
  storageQuotaGb?: number;
  /** Whether admin granted this account access to shared Cloudflare Workers AI. */
  cfAiEnabled?: boolean;
  /** Whether admin granted this account access to shared Web Search AI (search.orzntg.id.vn). */
  searchAiEnabled?: boolean;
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

export interface AdminReportRow {
  id: string;
  reporterId: string;
  reporterUsername: string;
  messageId: string | null;
  targetUserId: string | null;
  targetUsername: string | null;
  reason: string;
  details: string | null;
  messageSnapshot: string | null;
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNote: string | null;
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminDataRequestRow {
  id: string;
  userId: string;
  username: string;
  requestType: 'erasure' | 'withdraw_consent';
  reason: string | null;
  status: 'pending' | 'completed' | 'rejected';
  anonymizedProfile: boolean;
  adminNote: string | null;
  handledBy: string | null;
  createdAt: string;
  handledAt: string | null;
}

export interface AdminLogRow {
  id: string;
  userId: string | null;
  username: string | null;
  eventType: string;
  ipAddress: string | null;
  retentionUntil: string | null;
  createdAt: string;
}

export async function fetchAdminUsers(query = ''): Promise<AdminUserRow[]> {
  const data = await backendFetch<{ users: AdminUserRow[] }>(
    `/api/admin/users?q=${encodeURIComponent(query.trim())}`,
  );
  return data.users ?? [];
}

export async function fetchAdminMessages(query = ''): Promise<AdminMessageRow[]> {
  const data = await backendFetch<{ messages: AdminMessageRow[] }>(
    `/api/admin/messages?q=${encodeURIComponent(query.trim())}`,
  );
  return data.messages ?? [];
}

export async function fetchAdminReports(): Promise<AdminReportRow[]> {
  const data = await backendFetch<{ reports: AdminReportRow[] }>('/api/admin/reports');
  return data.reports ?? [];
}

export async function fetchAdminDataRequests(): Promise<AdminDataRequestRow[]> {
  const data = await backendFetch<{ requests: AdminDataRequestRow[] }>('/api/admin/data-requests');
  return data.requests ?? [];
}

export interface AdminHiddenGameRow {
  gameId: string;
  hiddenBy: string | null;
  hiddenAt: string | null;
}

export async function fetchAdminHiddenGames(): Promise<{
  hiddenGameIds: string[];
  rows: AdminHiddenGameRow[];
}> {
  const data = await backendFetch<{
    hiddenGameIds?: string[];
    rows?: AdminHiddenGameRow[];
  }>('/api/admin/games/hidden');
  const hiddenGameIds = Array.isArray(data.hiddenGameIds) ? data.hiddenGameIds : [];
  setHiddenGameIdsLocal(hiddenGameIds);
  return {
    hiddenGameIds,
    rows: Array.isArray(data.rows) ? data.rows : [],
  };
}

export async function setAdminGameHidden(gameId: string, hidden: boolean): Promise<string[]> {
  const data = await backendFetch<{ hiddenGameIds?: string[] }>(
    `/api/admin/games/${encodeURIComponent(gameId)}/visibility`,
    {
      method: 'PUT',
      body: JSON.stringify({ hidden }),
    },
  );
  const next = Array.isArray(data.hiddenGameIds) ? data.hiddenGameIds : [];
  setHiddenGameIdsLocal(next);
  return next;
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
}

export async function setAdminUserStorageQuota(target: AdminUserRow, quotaGb: number): Promise<void> {
  if (!Number.isFinite(quotaGb) || quotaGb < 0) {
    throw new Error('Storage quota must be 0 GB or more.');
  }
  await backendFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ storageQuotaGb: quotaGb }),
  });
}

export async function setAdminUserCfAiEnabled(target: AdminUserRow, enabled: boolean): Promise<void> {
  await backendFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ cfAiEnabled: enabled }),
  });
}

export async function setAdminUserSearchAiEnabled(
  target: AdminUserRow,
  enabled: boolean,
): Promise<void> {
  await backendFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ searchAiEnabled: enabled }),
  });
}

export interface AdminSearchAiStatus {
  allowed: boolean;
  configured: boolean;
  source: 'env' | 'db' | null;
  keyHint: string | null;
  endpoint: string;
}

export async function fetchAdminSearchAiStatus(): Promise<AdminSearchAiStatus> {
  return backendFetch<AdminSearchAiStatus>('/api/ai/search/status');
}

export async function saveAdminSearchAiConfig(apiKey: string): Promise<AdminSearchAiStatus> {
  await backendFetch('/api/ai/search/config', {
    method: 'PUT',
    body: JSON.stringify({ apiKey }),
  });
  return fetchAdminSearchAiStatus();
}

export interface AdminCloudRootStats {
  activeFolders: number;
  trashedFolders: number;
  activeFiles: number;
  trashedFiles: number;
  totalBytes: number;
}

export interface AdminCloudRoot {
  id: string;
  key: string;
  label: string;
  path: string;
  enabled: boolean;
  createdAt: string | null;
  stats?: AdminCloudRootStats;
}

export interface AdminCloudRootUserSummary {
  userId: string;
  username: string;
  displayName: string;
  activeFolders: number;
  trashedFolders: number;
  activeFiles: number;
  trashedFiles: number;
  totalBytes: number;
}

export interface AdminCloudRootFolderItem {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  name: string;
  path: string;
  trashed: boolean;
  deletedAt: string | null;
  updatedAt: string | null;
}

export interface AdminCloudRootFileItem {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  name: string;
  kind: string;
  path: string;
  sizeBytes: number;
  trashed: boolean;
  deletedAt: string | null;
  updatedAt: string | null;
}

export interface AdminCloudRootItemsResponse {
  root: AdminCloudRoot;
  summary: AdminCloudRootStats & { userCount: number };
  byUser: AdminCloudRootUserSummary[];
  folders: AdminCloudRootFolderItem[];
  files: AdminCloudRootFileItem[];
  truncated: boolean;
}

export interface AdminCloudRootVerification {
  ok: boolean;
  requestedPath: string;
  resolvedPath: string | null;
  existedBefore: boolean;
  checks: {
    validPath: boolean;
    directoryReady: boolean;
    writeOk: boolean;
    readBackOk: boolean;
    deleteOk: boolean;
  };
  latencyMs: number;
  mount: {
    mountPoint: string | null;
    fsType: string | null;
    device: string | null;
    isContainerEphemeral: boolean;
    sameMountAsDefault: boolean;
  };
  space: {
    totalGb: number | null;
    freeGb: number | null;
    availableGb: number | null;
  };
  warnings: string[];
  error: string | null;
}

export async function fetchAdminCloudRoots(): Promise<AdminCloudRoot[]> {
  const data = await backendFetch<{ roots: AdminCloudRoot[] }>('/api/admin/cloud-roots');
  return data.roots ?? [];
}

export async function verifyAdminCloudRoot(input: {
  path?: string;
  rootId?: string;
}): Promise<AdminCloudRootVerification> {
  const data = await backendFetch<{ verification: AdminCloudRootVerification }>(
    '/api/admin/cloud-roots/verify',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return data.verification;
}

export async function createAdminCloudRoot(body: {
  key: string;
  label: string;
  path: string;
  allowEphemeral?: boolean;
}): Promise<{ root: AdminCloudRoot; verification?: AdminCloudRootVerification }> {
  const data = await backendFetch<{
    root: AdminCloudRoot;
    verification?: AdminCloudRootVerification;
  }>('/api/admin/cloud-roots', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return data;
}

export async function updateAdminCloudRoot(
  id: string,
  patch: { label?: string; enabled?: boolean; path?: string; allowEphemeral?: boolean },
): Promise<{ root: AdminCloudRoot; verification?: AdminCloudRootVerification }> {
  const data = await backendFetch<{
    root: AdminCloudRoot;
    verification?: AdminCloudRootVerification;
  }>(`/api/admin/cloud-roots/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data;
}

export async function fetchAdminCloudRootItems(
  id: string,
): Promise<AdminCloudRootItemsResponse> {
  return backendFetch<AdminCloudRootItemsResponse>(
    `/api/admin/cloud-roots/${encodeURIComponent(id)}/items`,
  );
}

export async function purgeAdminCloudRootTrash(
  id: string,
): Promise<{ ok: boolean; purgedFolders: number; purgedFiles: number }> {
  return backendFetch<{ ok: boolean; purgedFolders: number; purgedFiles: number }>(
    `/api/admin/cloud-roots/${encodeURIComponent(id)}/purge-trash`,
    { method: 'POST' },
  );
}

export async function deleteAdminCloudRoot(
  id: string,
  options?: { force?: boolean; confirmKey?: string },
): Promise<{ ok: boolean; purgedFolders?: number; purgedFiles?: number }> {
  const qs = options?.force
    ? `?force=1&confirmKey=${encodeURIComponent(options.confirmKey ?? '')}`
    : '';
  return backendFetch<{ ok: boolean; purgedFolders?: number; purgedFiles?: number }>(
    `/api/admin/cloud-roots/${encodeURIComponent(id)}${qs}`,
    { method: 'DELETE' },
  );
}

export interface AdminDiscoveredMount {
  path: string;
  suggestedKey: string;
  suggestedLabel: string;
  fsType: string;
  device: string;
  readOnly: boolean;
  totalGb: number | null;
  availableGb: number | null;
  alreadyAdded: boolean;
  existingKey: string | null;
  containsDefaultRoot: boolean;
}

export interface AdminDiscoveredMountsResponse {
  inDocker: boolean;
  mounts: AdminDiscoveredMount[];
}

export interface AdminCloudImportResult {
  ok: boolean;
  mode: 'copy' | 'move';
  sourcePath: string;
  targetUser: string;
  targetRootKey: string;
  foldersCreated: number;
  filesImported: number;
  filesUpdated: number;
  filesSkipped: number;
  filesRenamed?: number;
  filesCopied?: number;
  bytesTransferred: number;
  errors: string[];
}

export interface AdminCloudExportResult {
  ok: boolean;
  mode: 'copy' | 'move';
  destPath: string;
  sourceUser: string;
  sourceRootKey: string;
  foldersCreated: number;
  filesExported: number;
  filesSkipped: number;
  filesRenamed?: number;
  filesCopied?: number;
  bytesTransferred: number;
  errors: string[];
}

export async function fetchAdminDiscoveredMounts(): Promise<AdminDiscoveredMountsResponse> {
  return backendFetch<AdminDiscoveredMountsResponse>('/api/admin/cloud-roots/discovered');
}

export interface AdminCloudSyncJob {
  id: string;
  kind: 'import' | 'export';
  status: 'running' | 'done' | 'error';
  phase: 'scanning' | 'transferring' | 'pruning' | 'done' | 'error';
  mode: 'copy' | 'move';
  sourcePath: string;
  destPath: string;
  username: string;
  rootKey: string;
  totalFiles: number;
  processedFiles: number;
  currentFile: string | null;
  foldersCreated: number;
  filesImported: number;
  filesUpdated: number;
  filesExported: number;
  filesSkipped: number;
  filesRenamed: number;
  filesCopied: number;
  bytesTransferred: number;
  errors: string[];
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export async function startAdminCloudImportJob(body: {
  sourcePath: string;
  targetUserId: string;
  targetRootKey: string;
  targetFolderPath?: string;
  mode: 'copy' | 'move';
  conflict: 'skip' | 'overwrite';
  ignoreQuota?: boolean;
}): Promise<AdminCloudSyncJob> {
  const data = await backendFetch<{ job: AdminCloudSyncJob }>('/api/admin/cloud-sync/import', {
    method: 'POST',
    body: JSON.stringify({ ...body, async: true }),
  });
  return data.job;
}

export async function startAdminCloudExportJob(body: {
  sourceUserId: string;
  sourceRootKey: string;
  sourceFolderPath?: string;
  destPath: string;
  mode: 'copy' | 'move';
  conflict: 'skip' | 'overwrite';
  allowEphemeral?: boolean;
}): Promise<AdminCloudSyncJob> {
  const data = await backendFetch<{ job: AdminCloudSyncJob }>('/api/admin/cloud-sync/export', {
    method: 'POST',
    body: JSON.stringify({ ...body, async: true }),
  });
  return data.job;
}

export async function fetchAdminCloudSyncJob(jobId: string): Promise<AdminCloudSyncJob> {
  const data = await backendFetch<{ job: AdminCloudSyncJob }>(
    `/api/admin/cloud-sync/jobs/${encodeURIComponent(jobId)}`,
  );
  return data.job;
}

export async function fetchAdminCloudSyncJobs(): Promise<AdminCloudSyncJob[]> {
  const data = await backendFetch<{ jobs: AdminCloudSyncJob[] }>('/api/admin/cloud-sync/jobs');
  return data.jobs ?? [];
}

export async function importAdminCloudFromDisk(body: {
  sourcePath: string;
  targetUserId: string;
  targetRootKey: string;
  targetFolderPath?: string;
  mode: 'copy' | 'move';
  conflict: 'skip' | 'overwrite';
  ignoreQuota?: boolean;
}): Promise<AdminCloudImportResult> {
  return backendFetch<AdminCloudImportResult>('/api/admin/cloud-sync/import', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function exportAdminCloudToDisk(body: {
  sourceUserId: string;
  sourceRootKey: string;
  sourceFolderPath?: string;
  destPath: string;
  mode: 'copy' | 'move';
  conflict: 'skip' | 'overwrite';
  allowEphemeral?: boolean;
}): Promise<AdminCloudExportResult> {
  return backendFetch<AdminCloudExportResult>('/api/admin/cloud-sync/export', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function deleteAdminProfile(target: AdminUserRow): Promise<void> {
  if (target.id === getCurrentUserId()) {
    throw new Error('You cannot delete your own admin profile.');
  }
  await backendFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
}

export async function deleteAdminMessage(message: AdminMessageRow): Promise<void> {
  await backendFetch(`/api/admin/messages/${encodeURIComponent(message.id)}`, {
    method: 'DELETE',
  });
}

export async function resolveAdminReport(
  reportId: string,
  status: 'resolved' | 'dismissed',
  options: { deleteMessage?: boolean; resolutionNote?: string } = {},
): Promise<void> {
  await backendFetch(`/api/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status,
      deleteMessage: options.deleteMessage === true,
      resolutionNote: options.resolutionNote,
    }),
  });
}

export async function handleAdminDataRequest(
  requestId: string,
  status: 'completed' | 'rejected',
  adminNote?: string,
): Promise<void> {
  await backendFetch(`/api/admin/data-requests/${encodeURIComponent(requestId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, adminNote }),
  });
}

export interface AdminVoiceTurnStatus {
  configured: boolean;
  source: 'env' | 'db' | null;
  mode: 'cloudflare' | 'static' | 'secret' | null;
  summary: string | null;
}

export type AdminVoiceTurnConfigPayload =
  | { clear: true }
  | { mode: 'cloudflare'; cfTokenId: string; cfApiToken: string }
  | { mode: 'static'; turnUrls: string; username: string; credential: string }
  | { mode: 'secret'; turnUrls: string; secret: string };

export async function fetchAdminVoiceTurnStatus(): Promise<AdminVoiceTurnStatus> {
  return backendFetch<AdminVoiceTurnStatus>('/api/admin/voice/turn-config');
}

export async function saveAdminVoiceTurnConfig(
  payload: AdminVoiceTurnConfigPayload,
): Promise<AdminVoiceTurnStatus> {
  return backendFetch<AdminVoiceTurnStatus>('/api/admin/voice/turn-config', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export interface AdminServerTempSensor {
  id: string;
  source: string;
  label: string;
  kind: 'cpu' | 'disk' | 'system';
  tempC: number;
  highC: number | null;
  critC: number | null;
}

export interface AdminServerDiskStatus {
  id: string;
  name: string;
  path: string;
  device: string | null;
  fsType: string | null;
  isCloudRoot: boolean;
  cloudKey: string | null;
  enabled: boolean;
  readOnly: boolean;
  isContainerEphemeral: boolean;
  online: boolean;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPercent: number;
  status: 'ok' | 'warn' | 'critical' | 'offline';
}

export interface AdminServerHealth {
  overall: 'ok' | 'warn' | 'critical';
  collectedAt: string;
  system: {
    hostname: string;
    platform: string;
    nodeVersion: string;
    inDocker: boolean;
    hostUptimeSec: number;
    apiUptimeSec: number;
  };
  cpu: {
    usagePercent: number | null;
    cores: number;
    model: string;
    speedMhz: number | null;
    loadAvg: number[];
  };
  temperatures: {
    cpuTempC: number | null;
    maxTempC: number | null;
    sensors: AdminServerTempSensor[];
  };
  memory: {
    totalBytes: number;
    availableBytes: number;
    usedBytes: number;
    usedPercent: number;
    swapTotalBytes: number;
    swapUsedBytes: number;
    swapUsedPercent: number;
    processRssBytes: number;
  };
  disks: AdminServerDiskStatus[];
}

export async function fetchAdminServerHealth(): Promise<AdminServerHealth> {
  return backendFetch<AdminServerHealth>('/api/admin/server-health');
}
