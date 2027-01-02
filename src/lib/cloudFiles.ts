import { backendFetch, backendFetchOrNull, backendUrl } from '@/lib/backend';

export type CloudFileKind = 'tex' | 'md' | 'image' | 'other';
export type CloudFileSource = 'latex' | 'markdown' | 'upload';

export interface CloudRoot {
  key: string;
  label: string;
}

/** Return the key of the default root disk (`home`, or the first available root). */
export function defaultCloudRootKey(roots: readonly CloudRoot[]): string {
  return roots.find((r) => r.key === 'home')?.key ?? roots[0]?.key ?? 'home';
}

/** True when `rootKey` refers to the default root mount (`/root`). */
export function isDefaultCloudRoot(rootKey: string, roots: readonly CloudRoot[] = []): boolean {
  if (rootKey === 'home' || rootKey === 'root') return true;
  return roots.length > 0 && defaultCloudRootKey(roots) === rootKey;
}

/** Canonical mount path for a storage root: `/root` for default, `/<key>` for additional disks. */
export function cloudRootMountPath(rootKey: string, roots: readonly CloudRoot[] = []): string {
  return isDefaultCloudRoot(rootKey, roots) ? '/root' : `/${rootKey}`;
}

/** Build the full canonical path (`/root`, `/root/project`, `/<disk>/folder`). */
export function buildCloudFolderPath(
  folderById: Map<string, CloudFolderMeta>,
  folderId: string | null,
  rootKey: string,
  roots: readonly CloudRoot[] = [],
): string {
  const resolvedRootKey = (folderId ? folderById.get(folderId)?.rootKey : null) ?? rootKey;
  const mount = cloudRootMountPath(resolvedRootKey, roots);
  if (!folderId) return mount;
  const parts: string[] = [];
  const seen = new Set<string>();
  let cursor = folderById.get(folderId);
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    parts.unshift(cursor.name);
    cursor = cursor.parentId ? folderById.get(cursor.parentId) : undefined;
  }
  return parts.length > 0 ? `${mount}/${parts.join('/')}` : mount;
}

/**
 * Parse a user-entered cloud/workspace path:
 * - `""` or `"/"` -> `/root` (default root)
 * - `"/root/a/b"` -> default root, `["a", "b"]`
 * - `"/<diskKey>/a/b"` (or matching disk label) -> that disk, `["a", "b"]`
 * - `"/a/b"` (unknown first segment with leading slash) -> `/root`, `["a", "b"]`
 * - `"a/b"` (relative) -> `fallbackRootKey`, `["a", "b"]`
 */
export function parseCloudPathInput(
  raw: string,
  roots: readonly CloudRoot[],
  fallbackRootKey: string,
): { rootKey: string; pathParts: string[] } {
  const trimmed = raw.trim();
  const defaultKey = defaultCloudRootKey(roots);
  const leadingSlash = trimmed.startsWith('/');
  const parts = trimmed.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (parts.length === 0) {
    return { rootKey: defaultKey, pathParts: [] };
  }
  const firstLower = parts[0].toLowerCase();
  if (firstLower === 'root') {
    return { rootKey: defaultKey, pathParts: parts.slice(1) };
  }
  const matched = roots.find(
    (r) => r.key.toLowerCase() === firstLower || r.label.toLowerCase() === firstLower,
  );
  if (matched) {
    return { rootKey: matched.key, pathParts: parts.slice(1) };
  }
  return {
    rootKey: leadingSlash ? defaultKey : fallbackRootKey,
    pathParts: parts,
  };
}

export interface CloudShareMeta {
  token: string;
  permission: 'view' | 'edit';
}

export interface CloudFolderMeta {
  id: string;
  rootKey: string;
  parentId: string | null;
  name: string;
  template: string | null;
  createdAt: string;
  share: CloudShareMeta | null;
}

export interface CloudFileMeta {
  id: string;
  folderId: string | null;
  rootKey: string;
  name: string;
  kind: CloudFileKind;
  source: CloudFileSource;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
  share: CloudShareMeta | null;
}

export interface CloudFileDoc extends CloudFileMeta {
  content: string | null;
}

export interface CloudTree {
  folders: CloudFolderMeta[];
  files: CloudFileMeta[];
  quotaGb: number;
  usedGb: number;
  trashCount?: number;
}

export interface CloudTrashFolder {
  id: string;
  rootKey: string;
  parentId: string | null;
  name: string;
  template: string | null;
  deletedAt: string;
  originalPath: string;
  itemCount: number;
}

export interface CloudTrashFile {
  id: string;
  folderId: string | null;
  rootKey: string;
  name: string;
  kind: CloudFileKind;
  source: CloudFileSource;
  sizeBytes: number;
  deletedAt: string;
  originalPath: string;
}

export interface CloudTrashPayload {
  retentionDays: number;
  folders: CloudTrashFolder[];
  files: CloudTrashFile[];
}

export interface CloudShareResult {
  token: string;
  permission: 'view' | 'edit';
  url: string;
}

export interface SharedFolderPayload {
  permission: 'view' | 'edit';
  token: string;
  folder: {
    meta: { id: string; name: string; template: string | null; createdAt: string };
    folders: Array<{ id: string; parentId: string | null; name: string; template: string | null }>;
    files: CloudFileMeta[];
  };
  file?: CloudFileDoc;
}

export interface SharedFilePayload {
  permission: 'view' | 'edit';
  token: string;
  file: CloudFileDoc;
  folder?: never;
}

export function detectFileKind(name: string): CloudFileKind {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'tex') return 'tex';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'].includes(ext)) return 'image';
  return 'other';
}

/** Absolute URL of a file's raw content (images inline, others download). */
export function cloudRawUrl(id: string, shareToken?: string): string {
  const base = `/api/cloud/files/${encodeURIComponent(id)}/raw`;
  return shareToken ? `${base}?t=${encodeURIComponent(shareToken)}` : base;
}

export async function getCloudRoots(): Promise<CloudRoot[]> {
  const data = await backendFetchOrNull<{ roots: CloudRoot[] }>('/api/cloud/roots');
  return Array.isArray(data?.roots) ? data.roots : [];
}

export async function getCloudTree(): Promise<CloudTree | null> {
  return backendFetchOrNull<CloudTree>('/api/cloud/tree');
}

export async function createCloudFolder(body: {
  rootKey: string;
  parentId?: string | null;
  name: string;
  template?: string | null;
}): Promise<CloudFolderMeta> {
  const data = await backendFetch<{ folder: CloudFolderMeta }>('/api/cloud/folders', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return data.folder;
}

export async function deleteCloudFolder(
  id: string,
  options?: { permanent?: boolean },
): Promise<void> {
  const qs = options?.permanent ? '?permanent=1' : '';
  await backendFetch(`/api/cloud/folders/${encodeURIComponent(id)}${qs}`, { method: 'DELETE' });
}

export async function getCloudFile(id: string): Promise<CloudFileDoc> {
  const data = await backendFetch<{ file: CloudFileDoc }>(`/api/cloud/files/${encodeURIComponent(id)}`);
  return data.file;
}

export async function createCloudFile(body: {
  rootKey: string;
  folderId?: string | null;
  name: string;
  source: CloudFileSource;
  content?: string;
}): Promise<CloudFileDoc> {
  const data = await backendFetch<{ file: CloudFileDoc }>('/api/cloud/files', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return data.file;
}

export async function saveCloudFile(
  id: string,
  patch: { name?: string; content?: string },
): Promise<CloudFileDoc> {
  const data = await backendFetch<{ file: CloudFileDoc }>(`/api/cloud/files/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  return data.file;
}

export async function deleteCloudFile(
  id: string,
  options?: { permanent?: boolean },
): Promise<void> {
  const qs = options?.permanent ? '?permanent=1' : '';
  await backendFetch(`/api/cloud/files/${encodeURIComponent(id)}${qs}`, { method: 'DELETE' });
}

export async function getCloudTrash(): Promise<CloudTrashPayload> {
  return backendFetch<CloudTrashPayload>('/api/cloud/trash');
}

export async function restoreCloudTrashItem(
  type: 'file' | 'folder',
  id: string,
): Promise<{ ok: boolean; restoredToRoot?: boolean }> {
  return backendFetch<{ ok: boolean; restoredToRoot?: boolean }>('/api/cloud/trash/restore', {
    method: 'POST',
    body: JSON.stringify({ type, id }),
  });
}

export async function emptyCloudTrash(): Promise<{
  ok: boolean;
  deletedFiles: number;
  deletedFolders: number;
}> {
  return backendFetch<{ ok: boolean; deletedFiles: number; deletedFolders: number }>(
    '/api/cloud/trash/empty',
    { method: 'POST', body: JSON.stringify({}) },
  );
}

/** Upload a binary file (image etc.) as a raw request body. */
export async function uploadCloudFile(
  file: File,
  target: { rootKey: string; folderId?: string | null },
): Promise<CloudFileMeta> {
  const params = new URLSearchParams({ rootKey: target.rootKey, name: file.name });
  if (target.folderId) params.set('folderId', target.folderId);
  const data = await backendFetch<{ file: CloudFileMeta }>(`/api/cloud/files/upload?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  return data.file;
}

export async function shareCloudFile(id: string, permission: 'view' | 'edit'): Promise<CloudShareResult> {
  return backendFetch<CloudShareResult>(`/api/cloud/files/${encodeURIComponent(id)}/share`, {
    method: 'POST',
    body: JSON.stringify({ permission }),
  });
}

export async function shareCloudFolder(id: string, permission: 'view' | 'edit'): Promise<CloudShareResult> {
  return backendFetch<CloudShareResult>(`/api/cloud/folders/${encodeURIComponent(id)}/share`, {
    method: 'POST',
    body: JSON.stringify({ permission }),
  });
}

export async function revokeCloudShare(token: string): Promise<void> {
  await backendFetch(`/api/cloud/shares/${encodeURIComponent(token)}`, { method: 'DELETE' });
}

/** Public share view — no auth needed. */
export async function getCloudShare(token: string): Promise<SharedFolderPayload | SharedFilePayload> {
  return backendFetch<SharedFolderPayload | SharedFilePayload>(`/api/cloud/shares/${encodeURIComponent(token)}`);
}

/** Save through an edit share link. 401 → the caller should open the login modal. */
export async function saveSharedContent(token: string, fileId: string, content: string): Promise<void> {
  await backendFetch(`/api/cloud/shares/${encodeURIComponent(token)}`, {
    method: 'PUT',
    body: JSON.stringify({ fileId, content }),
  });
}

export type LatexEngine = 'pdflatex' | 'xelatex';

export interface LatexCompileDiagnostic {
  line: number | null;
  message: string;
  context?: string;
  hint?: string;
}

export interface LatexCompileResult {
  ok: boolean;
  engine: LatexEngine;
  actualEngine?: LatexEngine;
  warnings?: string[];
  errors?: LatexCompileDiagnostic[];
  log?: string;
  error?: string;
  pdfFile?: CloudFileMeta | null;
}

export interface MarkdownExportResult {
  ok: boolean;
  error?: string;
  log?: string;
  pdfFile?: CloudFileMeta | null;
}

/** Export a .md file to a real .pdf stored beside the source. */
export async function exportMarkdownPdf(id: string): Promise<MarkdownExportResult> {
  return backendFetch<MarkdownExportResult>(`/api/cloud/files/${encodeURIComponent(id)}/export-pdf`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/** URL of a .tex file's rendered PDF inside a public share (no login). */
export function sharePdfUrl(token: string, fileId: string, engine: LatexEngine = 'pdflatex'): string {
  const params = new URLSearchParams({ id: fileId, engine });
  return `/api/cloud/shares/${encodeURIComponent(token)}/pdf?${params.toString()}`;
}

async function fetchBlobObjectUrl(path: string, fallback: string): Promise<string> {
  const response = await fetch(backendUrl(path), { credentials: 'same-origin' });
  if (!response.ok) {
    let message = fallback;
    try {
      const parsed = (await response.json()) as { error?: string };
      if (parsed?.error) message = parsed.error;
    } catch {
      // Keep the generic message.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

/** Fetch a shared .tex PDF as a blob URL (never frame-blocked by headers). */
export async function fetchSharePdfObjectUrl(
  token: string,
  fileId: string,
  engine: LatexEngine = 'pdflatex',
): Promise<string> {
  return fetchBlobObjectUrl(sharePdfUrl(token, fileId, engine), 'Chưa tải được PDF đã chia sẻ.');
}

/** Fetch any shared file's raw bytes as a blob URL (PDF preview in a share). */
export async function fetchSharedRawObjectUrl(token: string, fileId: string): Promise<string> {
  return fetchBlobObjectUrl(cloudRawUrl(fileId, token), 'Chưa tải được file đã chia sẻ.');
}

/** Fetch a shared text file's source content (for editing in workspace). */
export async function fetchSharedTextContent(token: string, fileId: string): Promise<string> {
  const response = await fetch(backendUrl(cloudRawUrl(fileId, token)), {
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error(`Không tải được nội dung file (${response.status}).`);
  }
  return response.text();
}

/** Compile a .tex file inside an edit-shared folder/file. */
export async function compileSharedFile(
  token: string,
  fileId: string,
  engine: LatexEngine,
): Promise<LatexCompileResult> {
  return backendFetch<LatexCompileResult>(`/api/cloud/shares/${encodeURIComponent(token)}/compile`, {
    method: 'POST',
    body: JSON.stringify({ fileId, engine }),
  });
}

/** Fetch the latest cached PDF for a shared .tex file without re-compiling. Returns null if none exists. */
export async function fetchCachedSharePdfObjectUrl(
  token: string,
  fileId: string,
  engine: LatexEngine,
  version: string | number,
): Promise<string | null> {
  const params = new URLSearchParams({ id: fileId, engine, cached: '1', v: String(version) });
  const response = await fetch(
    backendUrl(`/api/cloud/shares/${encodeURIComponent(token)}/pdf?${params.toString()}`),
    { credentials: 'same-origin' },
  );
  if (response.status === 204 || !response.ok) return null;
  const blob = await response.blob();
  if (blob.size === 0) return null;
  return URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
}

/** Fetch the latest cached PDF for a .tex file without re-compiling. Returns null if none exists. */
export async function fetchCachedCloudPdfObjectUrl(
  id: string,
  engine: LatexEngine,
  version: string | number,
): Promise<string | null> {
  const params = new URLSearchParams({ engine, cached: '1', v: String(version) });
  const response = await fetch(
    backendUrl(`/api/cloud/files/${encodeURIComponent(id)}/pdf?${params.toString()}`),
    { credentials: 'same-origin' },
  );
  if (response.status === 204 || !response.ok) return null;
  const blob = await response.blob();
  if (blob.size === 0) return null;
  return URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
}

/** Compile a .tex file (and its project neighbours) with pdflatex/xelatex. */
export async function compileCloudFile(id: string, engine: LatexEngine): Promise<LatexCompileResult> {
  return backendFetch<LatexCompileResult>(`/api/cloud/files/${encodeURIComponent(id)}/compile`, {
    method: 'POST',
    body: JSON.stringify({ engine }),
  });
}

/**
 * Fetch the compiled PDF through the authenticated fetch path and return
 * an object URL for use in an <iframe src>. The raw /pdf endpoint sends
 * `X-Frame-Options: DENY` (and nginx adds its own `SAMEORIGIN` header on
 * proxied replies), so letting an iframe navigate straight to it would
 * be blocked by the browser. A blob URL created by this origin is never
 * frame-blocked.
 */
export async function fetchCloudPdfObjectUrl(
  id: string,
  engine: LatexEngine,
  version: string | number,
): Promise<string> {
  const params = new URLSearchParams({ engine, v: String(version) });
  const response = await fetch(
    backendUrl(`/api/cloud/files/${encodeURIComponent(id)}/pdf?${params.toString()}`),
    { credentials: 'same-origin' },
  );
  if (!response.ok) {
    let message = `Không tải được PDF (${response.status}).`;
    try {
      const parsed = (await response.json()) as { error?: string };
      if (parsed?.error) message = parsed.error;
    } catch {
      // Keep the generic message.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  return URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
}

/** URL of the compiled PDF, cache-busted by the file's updatedAt stamp. */
export function cloudPdfUrl(id: string, engine: LatexEngine, version: string | number): string {
  const params = new URLSearchParams({ engine, v: String(version) });
  return `/api/cloud/files/${encodeURIComponent(id)}/pdf?${params.toString()}`;
}
