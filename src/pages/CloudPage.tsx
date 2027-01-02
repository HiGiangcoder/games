import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  buildCloudFolderPath,
  cloudRawUrl,
  cloudRootMountPath,
  createCloudFolder,
  deleteCloudFile,
  deleteCloudFolder,
  emptyCloudTrash,
  getCloudRoots,
  getCloudTrash,
  getCloudTree,
  isDefaultCloudRoot,
  restoreCloudTrashItem,
  revokeCloudShare,
  shareCloudFile,
  shareCloudFolder,
  uploadCloudFile,
  type CloudFileMeta,
  type CloudFolderMeta,
  type CloudRoot,
  type CloudTrashPayload,
} from '@/lib/cloudFiles';
import { createGameStorage } from '@/lib/storage';
import './CloudPage.css';

const cloudUi = createGameStorage('cloud');

const ROOT_ID = 'root';
const TRASH_ID = '__trash__';

function descendantIds(nodes: CloudFolderMeta[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) {
      if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
        out.add(n.id);
        grew = true;
      }
    }
  }
  return out;
}

interface TreeBranchProps {
  parentId: string | null;
  depth: number;
  childrenByParent: Map<string | null, CloudFolderMeta[]>;
  expanded: Set<string>;
  currentId: string;
  onEnter: (id: string) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

function TreeBranch({ parentId, depth, childrenByParent, expanded, currentId, onEnter, onToggle, onDelete }: TreeBranchProps) {
  const children = childrenByParent.get(parentId) ?? [];
  if (children.length === 0) return null;
  return (
    <ul className="cloud-tree-branch" style={{ paddingLeft: depth === 0 ? 0 : 14 }}>
      {children.map((node) => (
        <li key={node.id}>
          <div className={`cloud-tree-node ${currentId === node.id ? 'is-current' : ''}`}>
            <button
              type="button"
              className="cloud-tree-caret"
              aria-label={expanded.has(node.id) ? 'Collapse' : 'Expand'}
              onClick={() => onToggle(node.id)}
            >
              {expanded.has(node.id) ? '▾' : '▸'}
            </button>
            <button type="button" className="cloud-tree-name" onClick={() => onEnter(node.id)}>
              {node.template === 'md-project' ? '🧩' : '📁'} {node.name}
            </button>
            <button type="button" className="cloud-tree-del" title="Delete folder" onClick={() => onDelete(node.id)}>
              ✕
            </button>
          </div>
          {expanded.has(node.id) && (
            <TreeBranch
              parentId={node.id}
              depth={depth + 1}
              childrenByParent={childrenByParent}
              expanded={expanded}
              currentId={currentId}
              onEnter={onEnter}
              onToggle={onToggle}
              onDelete={onDelete}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function extOf(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? '';
}

const VIDEO_EXTS = new Set(['mp4', 'webm', 'ogv', 'mov']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac']);
const TEXT_EXTS = new Set([
  'txt', 'log', 'json', 'csv', 'html', 'css', 'js', 'ts', 'yml', 'yaml', 'xml',
]);

function fileIcon(file: CloudFileMeta): string {
  const ext = extOf(file.name);
  if (file.source === 'latex') return '📄';
  if (file.source === 'markdown') return '📝';
  if (file.kind === 'image' || ext === 'svg') return '🖼️';
  if (VIDEO_EXTS.has(ext)) return '🎬';
  if (AUDIO_EXTS.has(ext)) return '🎵';
  if (ext === 'pdf') return '📕';
  if (TEXT_EXTS.has(ext)) return '📃';
  return '📦';
}

type ShareTargetKey =
  | { type: 'file'; id: string }
  | { type: 'folder'; id: string };

type ShareTarget =
  | { type: 'file'; file: CloudFileMeta }
  | { type: 'folder'; folder: CloudFolderMeta };

function shareOf(target: ShareTarget) {
  return target.type === 'file' ? target.file.share : target.folder.share;
}

function shareFullUrl(token: string): string {
  return `${window.location.origin}/s/${token}`;
}

function CloudViewer({ file, onClose }: { file: CloudFileMeta; onClose: () => void }) {
  const ext = extOf(file.name);
  const [text, setText] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setText(null);
    setPdfUrl(null);
    setError(null);
    if (TEXT_EXTS.has(ext) || file.kind === 'tex' || file.kind === 'md') {
      void fetch(cloudRawUrl(file.id), { credentials: 'same-origin' })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.text();
        })
        .then((body) => {
          if (!cancelled) setText(body);
        })
        .catch(() => {
          if (!cancelled) setError('Không tải được nội dung file.');
        });
    } else if (ext === 'pdf') {
      void fetch(cloudRawUrl(file.id), { credentials: 'same-origin' })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.blob();
        })
        .then((blob) => {
          objectUrl = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
          if (!cancelled) setPdfUrl(objectUrl);
        })
        .catch(() => {
          if (!cancelled) setError('Không tải được PDF.');
        });
    }
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id, ext, file.kind]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const raw = cloudRawUrl(file.id);

  return (
    <div className="cloud-viewer-backdrop" role="dialog" aria-modal="true" aria-label={file.name} onClick={onClose}>
      <div className="cloud-viewer" onClick={(e) => e.stopPropagation()}>
        <div className="cloud-viewer-head">
          <strong title={file.name}>{file.name}</strong>
          <span className="cloud-viewer-actions">
            <a className="btn" href={`${raw}?download=1`} download={file.name}>
              Tải xuống
            </a>
            <button type="button" className="btn" onClick={onClose} aria-label="Đóng">
              ✕
            </button>
          </span>
        </div>
        <div className="cloud-viewer-body">
          {file.kind === 'image' || ext === 'svg' ? (
            <img className="cloud-viewer-media" src={raw} alt={file.name} />
          ) : VIDEO_EXTS.has(ext) ? (
            <video className="cloud-viewer-media" src={raw} controls playsInline preload="metadata" />
          ) : AUDIO_EXTS.has(ext) ? (
            <audio className="cloud-viewer-audio" src={raw} controls preload="metadata" />
          ) : ext === 'pdf' ? (
            pdfUrl ? (
              <iframe className="cloud-viewer-pdf" title={file.name} src={pdfUrl} />
            ) : error ? (
              <p className="cloud-viewer-note">{error}</p>
            ) : (
              <p className="cloud-viewer-note">Đang tải PDF…</p>
            )
          ) : TEXT_EXTS.has(ext) || file.kind === 'tex' || file.kind === 'md' ? (
            text == null ? (
              <p className="cloud-viewer-note">{error ?? 'Đang tải…'}</p>
            ) : (
              <pre className="cloud-viewer-text">{text}</pre>
            )
          ) : (
            <div className="cloud-viewer-note">
              <p>Không xem trực tiếp được loại file này.</p>
              <a className="btn" href={`${raw}?download=1`} download={file.name}>
                Tải xuống {file.name}
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Cloud workspace: the single manager for every file in the hub — LaTeX
 * projects, Markdown documents, chat attachments, and direct uploads.
 * Auth and quota granting reuse the header account + AdminPage.
 */
export default function CloudPage() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [roots, setRoots] = useState<CloudRoot[]>([]);
  const [activeRootKey, setActiveRootKey] = useState<string | null>(() => cloudUi.get<string | null>('rootKey', null));
  const [nodes, setNodes] = useState<CloudFolderMeta[]>([]);
  const [files, setFiles] = useState<CloudFileMeta[]>([]);
  const [quotaGb, setQuotaGb] = useState(0);
  const [usedGb, setUsedGb] = useState(0);
  const [currentId, setCurrentId] = useState<string>(ROOT_ID);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([ROOT_ID]));
  const [newFolderName, setNewFolderName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [shareTargetKey, setShareTargetKey] = useState<ShareTargetKey | null>(null);
  const [sharePermission, setSharePermission] = useState<'view' | 'edit'>('view');
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [viewFile, setViewFile] = useState<CloudFileMeta | null>(null);
  const [trashCount, setTrashCount] = useState(0);
  const [trashData, setTrashData] = useState<CloudTrashPayload | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Cloud Storage — ORZ Games';
  }, []);

  const loadTrash = useCallback(async () => {
    const data = await getCloudTrash();
    setTrashData(data);
    setTrashCount(data.folders.length + data.files.length);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tree, rootList] = await Promise.all([getCloudTree(), getCloudRoots()]);
      setRoots(rootList);
      if (tree) {
        setNodes(tree.folders);
        setFiles(tree.files);
        setQuotaGb(tree.quotaGb);
        setUsedGb(tree.usedGb);
        if (typeof tree.trashCount === 'number') setTrashCount(tree.trashCount);
        setActiveRootKey((prev) => {
          const stored = cloudUi.get<string | null>('rootKey', null);
          const pick =
            (prev && rootList.some((r) => r.key === prev) && prev) ||
            (stored && rootList.some((r) => r.key === stored) && stored) ||
            rootList[0]?.key ||
            null;
          if (pick) cloudUi.set('rootKey', pick);
          return pick;
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentId !== TRASH_ID) return;
    void loadTrash().catch((err) =>
      setError(err instanceof Error ? err.message : 'Không tải được thùng rác.'),
    );
  }, [currentId, loadTrash]);

  useEffect(() => {
    void loadAll().catch((err) => setError(err instanceof Error ? err.message : 'Failed to load cloud.'));
  }, [loadAll]);

  const rootKey = activeRootKey ?? roots[0]?.key ?? null;
  const folderById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, CloudFolderMeta[]>();
    for (const n of nodes) {
      if (rootKey && n.rootKey !== rootKey) continue;
      const key = n.parentId ?? null;
      const list = map.get(key);
      if (list) list.push(n);
      else map.set(key, [n]);
    }
    return map;
  }, [nodes, rootKey]);
  const currentFolder = currentId !== ROOT_ID ? folderById.get(currentId) ?? null : null;
  const usedPct = quotaGb > 0 ? Math.min(100, (usedGb / quotaGb) * 100) : 0;
  const currentPath = useMemo(
    () =>
      buildCloudFolderPath(
        folderById,
        currentId === ROOT_ID ? null : currentId,
        rootKey ?? 'home',
        roots,
      ),
    [folderById, currentId, rootKey, roots],
  );
  const currentChildren = childrenByParent.get(currentId === ROOT_ID ? null : currentId) ?? [];
  const currentFiles = useMemo(
    () =>
      files.filter(
        (f) =>
          (currentFolder ? f.folderId === currentFolder.id : f.folderId == null) &&
          (!rootKey || f.rootKey === rootKey),
      ),
    [files, currentFolder, rootKey],
  );
  const shareTarget: ShareTarget | null = useMemo(() => {
    if (!shareTargetKey) return null;
    if (shareTargetKey.type === 'file') {
      const file = files.find((f) => f.id === shareTargetKey.id);
      return file ? { type: 'file', file } : null;
    }
    const folder = folderById.get(shareTargetKey.id);
    return folder ? { type: 'folder', folder } : null;
  }, [shareTargetKey, files, folderById]);

  const enterFolder = (id: string) => {
    setCurrentId(id);
    setExpanded((prev) => new Set(prev).add(id));
  };

  const toggleFolder = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const createFolder = async () => {
    const clean = newFolderName.trim();
    if (!clean || !rootKey) return;
    setError(null);
    try {
      const folder = await createCloudFolder({
        rootKey,
        parentId: currentFolder?.id ?? null,
        name: clean,
        template: null,
      });
      setNodes((prev) => [...prev, folder]);
      setExpanded((prev) => new Set(prev).add(currentFolder?.id ?? ROOT_ID));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tạo thư mục thất bại.');
    } finally {
      setNewFolderName('');
    }
  };

  const deleteFolder = async (id: string, permanent = false) => {
    const target = nodes.find((n) => n.id === id);
    if (!target) return;
    if (
      permanent &&
      !window.confirm(`Xóa VĨNH VIỄN thư mục "${target.name}" và toàn bộ bên trong? Không thể khôi phục.`)
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await deleteCloudFolder(id, { permanent });
      const doomed = descendantIds(nodes, id);
      setNodes((prev) => prev.filter((n) => !doomed.has(n.id)));
      setFiles((prev) => prev.filter((f) => !(f.folderId && doomed.has(f.folderId))));
      if (doomed.has(currentId)) setCurrentId(ROOT_ID);
      await loadAll();
      setNotice(
        permanent
          ? `Đã xóa vĩnh viễn "${target.name}".`
          : `Đã chuyển "${target.name}" vào thùng rác.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa thư mục thất bại.');
    }
  };

  const uploadFiles = useCallback(
    async (list: FileList | File[] | null) => {
      if (!list || list.length === 0 || !rootKey) return;
      setBusy(true);
      setError(null);
      let uploaded = 0;
      try {
        for (const file of Array.from(list)) {
          await uploadCloudFile(file, {
            rootKey,
            folderId: currentFolder?.id ?? null,
          });
          uploaded += 1;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload thất bại.');
      } finally {
        if (uploaded > 0) {
          await loadAll().catch(() => undefined);
        }
        setBusy(false);
      }
    },
    [currentFolder, loadAll, rootKey],
  );

  const deleteFile = async (file: CloudFileMeta, permanent = false) => {
    if (
      permanent &&
      !window.confirm(`Xóa VĨNH VIỄN file "${file.name}"? Không thể khôi phục.`)
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await deleteCloudFile(file.id, { permanent });
      await loadAll();
      setNotice(
        permanent
          ? `Đã xóa vĩnh viễn "${file.name}".`
          : `Đã chuyển "${file.name}" vào thùng rác.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa file thất bại.');
    }
  };

  const restoreTrashItem = async (type: 'file' | 'folder', id: string, name: string) => {
    setTrashBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await restoreCloudTrashItem(type, id);
      await Promise.all([loadAll(), loadTrash()]);
      setNotice(
        res.restoredToRoot
          ? `Đã khôi phục "${name}" về thư mục gốc.`
          : `Đã khôi phục "${name}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Khôi phục thất bại.');
    } finally {
      setTrashBusy(false);
    }
  };

  const purgeTrashItem = async (type: 'file' | 'folder', id: string, name: string) => {
    if (!window.confirm(`Xóa VĨNH VIỄN "${name}"? Không thể khôi phục.`)) return;
    setTrashBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (type === 'folder') await deleteCloudFolder(id, { permanent: true });
      else await deleteCloudFile(id, { permanent: true });
      await Promise.all([loadAll(), loadTrash()]);
      setNotice(`Đã xóa vĩnh viễn "${name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa vĩnh viễn thất bại.');
    } finally {
      setTrashBusy(false);
    }
  };

  const handleEmptyTrash = async () => {
    if (!window.confirm('Dọn sạch toàn bộ thùng rác? Tất cả sẽ bị xóa vĩnh viễn.')) return;
    setTrashBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await emptyCloudTrash();
      await Promise.all([loadAll(), loadTrash()]);
      setNotice(`Đã dọn sạch thùng rác (${res.deletedFolders} thư mục, ${res.deletedFiles} file).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể dọn sạch thùng rác.');
    } finally {
      setTrashBusy(false);
    }
  };

  const openSharePanel = (target: ShareTarget) => {
    setError(null);
    setShareNotice(null);
    const existing = shareOf(target);
    setSharePermission(existing?.permission ?? 'view');
    setShareTargetKey(
      target.type === 'file'
        ? { type: 'file', id: target.file.id }
        : { type: 'folder', id: target.folder.id },
    );
  };

  const applyShareMeta = (target: ShareTarget, share: { token: string; permission: 'view' | 'edit' } | null) => {
    if (target.type === 'file') {
      setFiles((prev) => prev.map((f) => (f.id === target.file.id ? { ...f, share } : f)));
    } else {
      setNodes((prev) => prev.map((n) => (n.id === target.folder.id ? { ...n, share } : n)));
    }
  };

  const createShare = async () => {
    if (!shareTarget) return;
    setShareBusy(true);
    setShareNotice(null);
    setError(null);
    try {
      const result =
        shareTarget.type === 'file'
          ? await shareCloudFile(shareTarget.file.id, sharePermission)
          : await shareCloudFolder(shareTarget.folder.id, sharePermission);
      const fullUrl = shareFullUrl(result.token);
      applyShareMeta(shareTarget, { token: result.token, permission: result.permission });
      try {
        await navigator.clipboard.writeText(fullUrl);
        setShareNotice(`Đã copy link chia sẻ: ${fullUrl}`);
      } catch {
        setShareNotice(`Đã tạo link nhưng trình duyệt chặn tự copy. Copy tay: ${fullUrl}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tạo link chia sẻ thất bại.');
    } finally {
      setShareBusy(false);
    }
  };

  const revokeShare = async () => {
    if (!shareTarget) return;
    const current = shareOf(shareTarget);
    if (!current) return;
    if (!window.confirm('Tắt chia sẻ? Link hiện tại sẽ ngừng hoạt động.')) return;
    setShareBusy(true);
    setShareNotice(null);
    setError(null);
    try {
      await revokeCloudShare(current.token);
      applyShareMeta(shareTarget, null);
      setShareNotice('Đã tắt chia sẻ. Link cũ sẽ không mở được nữa.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tắt chia sẻ thất bại.');
    } finally {
      setShareBusy(false);
    }
  };

  const openFile = (file: CloudFileMeta) => {
    if (file.kind === 'tex') {
      const q = `?file=${encodeURIComponent(file.id)}`;
      navigate(file.folderId ? `/latex/${file.folderId}${q}` : `/latex${q}`);
    } else if (file.kind === 'md') {
      const folder = file.folderId ? folderById.get(file.folderId) : null;
      if (folder?.template === 'md-project') navigate(`/markdown/p/${folder.id}`);
      else navigate(`/markdown/${file.id}`);
    } else {
      setViewFile(file);
    }
  };


  return (
    <main className="cloud-page">
      {roots.length > 1 && (
        <div className="cloud-roots-bar" role="tablist" aria-label="Ổ cứng">
          <span className="cloud-roots-label">Ổ cứng</span>
          {roots.map((r) => (
            <button
              key={r.key}
              type="button"
              role="tab"
              aria-selected={rootKey === r.key}
              className={`btn cloud-root-chip ${rootKey === r.key ? 'btn-primary' : ''}`}
              onClick={() => {
                setActiveRootKey(r.key);
                cloudUi.set('rootKey', r.key);
                setCurrentId(ROOT_ID);
              }}
            >
              {cloudRootMountPath(r.key, roots)}
              {r.label && r.label.toLowerCase() !== r.key.toLowerCase() && !isDefaultCloudRoot(r.key, roots)
                ? ` · ${r.label}`
                : ''}
            </button>
          ))}
        </div>
      )}

      <section className="cloud-quota" aria-label="Storage quota">
        <div className="cloud-quota-head">
          <span className="cloud-quota-label">Storage</span>
          <span className="cloud-quota-value">
            {usedGb.toFixed(2)} GB / {quotaGb.toFixed(2)} GB
          </span>
        </div>
        <div
          className="cloud-quota-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={quotaGb}
          aria-valuenow={usedGb}
        >
          <span className="cloud-quota-fill" style={{ width: `${usedPct}%` }} />
        </div>
        <p className="cloud-quota-note">Dung lượng được quản trị viên cấp cho tài khoản của bạn.</p>
      </section>

      {error && (
        <div className="cloud-error" role="alert">
          <span>{error}</span>
          <button type="button" className="cloud-error-x" aria-label="Đóng thông báo lỗi" onClick={() => setError(null)}>
            ✕
          </button>
        </div>
      )}
      {notice && (
        <div className="cloud-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="cloud-error-x" aria-label="Đóng thông báo" onClick={() => setNotice(null)}>
            ✕
          </button>
        </div>
      )}

      <section
        className={`cloud-dropzone ${dragOver ? 'is-over' : ''}`}
        aria-label="Upload"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragOver(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void uploadFiles(e.dataTransfer.files);
        }}
      >
        <p className="cloud-dropzone-main">{busy ? 'Đang tải lên…' : 'Kéo thả file vào đây'}</p>
        <p className="cloud-dropzone-sub">hoặc</p>
        <button type="button" className="btn" disabled={busy} onClick={() => fileInputRef.current?.click()}>
          Chọn file
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void uploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <span className="cloud-dropzone-hint">File sẽ được tải vào thư mục đang chọn và được kiểm tra theo hạn mức dung lượng.</span>
      </section>

      <div className="cloud-layout">
        <aside className="cloud-tree-panel" aria-label="Thư mục">
          <div className="cloud-panel-head">
            <h2>Thư mục</h2>
          </div>
          <div className="cloud-new-folder">
            <input
              type="text"
              className="cloud-new-folder-input"
              placeholder="Tên thư mục…"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void createFolder();
                }
              }}
              aria-label="New folder name"
            />
            <button type="button" className="btn" onClick={() => void createFolder()}>
              Thêm
            </button>
          </div>
          <div className="cloud-tree">
            <div className={`cloud-tree-node cloud-tree-root ${currentId === ROOT_ID ? 'is-current' : ''}`}>
              <span className="cloud-tree-caret" aria-hidden="true">
                ▾
              </span>
              <button type="button" className="cloud-tree-name" onClick={() => enterFolder(ROOT_ID)}>
                {isDefaultCloudRoot(rootKey ?? 'home', roots) ? '🗄' : '💾'}{' '}
                <strong>{cloudRootMountPath(rootKey ?? 'home', roots)}</strong>
              </button>
            </div>
            <TreeBranch
              parentId={null}
              depth={0}
              childrenByParent={childrenByParent}
              expanded={expanded}
              currentId={currentId}
              onEnter={enterFolder}
              onToggle={toggleFolder}
              onDelete={(id) => void deleteFolder(id)}
            />
          </div>
          <button
            type="button"
            className={`cloud-trash-nav ${currentId === TRASH_ID ? 'is-current' : ''}`}
            onClick={() => setCurrentId(TRASH_ID)}
          >
            <span>🗑️ Thùng rác</span>
            {trashCount > 0 && <span className="cloud-trash-pill">{trashCount}</span>}
          </button>
        </aside>

        <section className="cloud-files-panel" aria-label="Files">
          {currentId === TRASH_ID ? (
            <>
              <div className="cloud-files-toolbar">
                <span className="cloud-path">🗑️ Thùng rác</span>
                <span className="cloud-count">
                  Tự động xóa vĩnh viễn sau {trashData?.retentionDays ?? 30} ngày
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={trashBusy}
                  onClick={() => void loadTrash()}
                >
                  Làm mới
                </button>
                <button
                  type="button"
                  className="btn cloud-file-del"
                  disabled={trashBusy || ((trashData?.folders.length ?? 0) === 0 && (trashData?.files.length ?? 0) === 0)}
                  onClick={() => void handleEmptyTrash()}
                >
                  Dọn sạch thùng rác
                </button>
              </div>
              <div className="cloud-files-list">
                {!trashData || (trashData.folders.length === 0 && trashData.files.length === 0) ? (
                  <div className="cloud-empty">
                    <span aria-hidden="true">🗑️</span>
                    <strong>Thùng rác trống</strong>
                    <p>Các file và thư mục bị xóa sẽ nằm ở đây trước khi bị xóa vĩnh viễn.</p>
                  </div>
                ) : (
                  <>
                    {trashData.folders.map((folder) => (
                      <div key={folder.id} className="cloud-file-row">
                        <span className="cloud-file-open">
                          {folder.template === 'md-project' ? '🧩' : '📁'} {folder.name}
                        </span>
                        <span className="cloud-file-meta">
                          {folder.originalPath} · {folder.itemCount} file
                        </span>
                        <button
                          type="button"
                          className="btn cloud-row-share"
                          disabled={trashBusy}
                          onClick={() => void restoreTrashItem('folder', folder.id, folder.name)}
                        >
                          ↩ Khôi phục
                        </button>
                        <button
                          type="button"
                          className="btn cloud-file-del"
                          disabled={trashBusy}
                          onClick={() => void purgeTrashItem('folder', folder.id, folder.name)}
                        >
                          Xóa vĩnh viễn
                        </button>
                      </div>
                    ))}
                    {trashData.files.map((file) => (
                      <div key={file.id} className="cloud-file-row">
                        <span className="cloud-file-open">
                          {file.kind === 'tex' ? '📄' : file.kind === 'md' ? '📝' : file.kind === 'image' ? '🖼️' : '📦'} {file.name}
                        </span>
                        <span className="cloud-file-meta">
                          {file.originalPath} · {formatBytes(file.sizeBytes)}
                        </span>
                        <button
                          type="button"
                          className="btn cloud-row-share"
                          disabled={trashBusy}
                          onClick={() => void restoreTrashItem('file', file.id, file.name)}
                        >
                          ↩ Khôi phục
                        </button>
                        <button
                          type="button"
                          className="btn cloud-file-del"
                          disabled={trashBusy}
                          onClick={() => void purgeTrashItem('file', file.id, file.name)}
                        >
                          Xóa vĩnh viễn
                        </button>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </>
          ) : (
          <>
          <div className="cloud-files-toolbar">
            <span className="cloud-path" title={currentPath}>{currentPath}</span>
            <span className="cloud-count">{currentChildren.length} thư mục · {currentFiles.length} file</span>
            <button type="button" className="btn" onClick={() => navigate('/latex')} title="Mở workspace LaTeX">
              + LaTeX
            </button>
            <button type="button" className="btn" onClick={() => navigate('/markdown')} title="Mở workspace Markdown">
              + Markdown
            </button>
            <button type="button" className="btn" disabled={loading} onClick={() => void loadAll().catch((err) => setError(err instanceof Error ? err.message : 'Không thể làm mới.'))}>
              {loading ? 'Đang tải…' : 'Làm mới'}
            </button>
          </div>
          <div className="cloud-files-list">
            {loading ? (
              <div className="cloud-empty">
                <span aria-hidden="true">⏳</span>
                <strong>Đang tải dữ liệu cloud…</strong>
                <p>Vui lòng chờ trong giây lát.</p>
              </div>
            ) : currentChildren.length === 0 && currentFiles.length === 0 ? (
              <div className="cloud-empty">
                <span aria-hidden="true">📂</span>
                <strong>Thư mục trống</strong>
                <p>
                  Tải file lên tại đây, hoặc tạo tài liệu từ chế độ LaTeX / Markdown. File sẽ xuất hiện trong đúng thư mục đang chọn.
                </p>
              </div>
            ) : (
              <>
                {currentChildren.map((folder) => (
                  <div key={folder.id} className="cloud-folder-row">
                    <button type="button" className="cloud-folder-enter" onClick={() => enterFolder(folder.id)}>
                      <span aria-hidden="true">{folder.template === 'md-project' ? '🧩' : '📁'}</span> {folder.name}
                    </button>
                    <button
                      type="button"
                      className="btn cloud-row-share"
                      title={folder.share ? `Đang chia sẻ (${folder.share.permission === 'edit' ? 'sửa' : 'chỉ xem'})` : 'Chia sẻ thư mục'}
                      onClick={() => openSharePanel({ type: 'folder', folder })}
                    >
                      {folder.share ? '🔗 Đã share' : '📤 Share'}
                    </button>
                    <button
                      type="button"
                      className="btn cloud-folder-del"
                      title="Delete folder"
                      onClick={() => void deleteFolder(folder.id)}
                    >
                      Xóa
                    </button>
                  </div>
                ))}
                {currentFiles.map((file) => (
                  <div key={file.id} className="cloud-file-row">
                    <button type="button" className="cloud-file-open" onClick={() => openFile(file)}>
                      <span aria-hidden="true">{fileIcon(file)}</span> {file.name}
                    </button>
                    <span className="cloud-file-meta">{formatBytes(file.sizeBytes)}</span>
                    <span className="cloud-file-source">
                      {file.source === 'latex' ? 'LaTeX' : file.source === 'markdown' ? 'Markdown' : 'Upload'}
                    </span>
                    {file.share && (
                      <span className="cloud-file-shared" title={`Đang chia sẻ: ${file.share.permission === 'edit' ? 'được sửa' : 'chỉ xem'}`}>
                        🔗 {file.share.permission === 'edit' ? 'sửa' : 'xem'}
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn cloud-row-share"
                      title={file.share ? 'Quản lý chia sẻ file này' : 'Chia sẻ file này'}
                      onClick={() => openSharePanel({ type: 'file', file })}
                    >
                      📤 Share
                    </button>
                    <button
                      type="button"
                      className="btn cloud-file-del"
                      title="Delete file"
                      onClick={() => void deleteFile(file)}
                    >
                      Xóa
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
          </>
          )}
        </section>
      </div>

      {shareTarget && (
        <section className="cloud-share-panel" aria-label="Chia sẻ">
          <div className="cloud-share-head">
            <strong>
              Chia sẻ {shareTarget.type === 'file' ? `file ${shareTarget.file.name}` : `thư mục ${shareTarget.folder.name}`}
            </strong>
            <button type="button" className="btn" onClick={() => setShareTargetKey(null)} aria-label="Đóng panel chia sẻ">
              ✕
            </button>
          </div>
          <label className="cloud-share-perm">
            <input
              type="radio"
              name="cloud-share-perm"
              checked={sharePermission === 'view'}
              onChange={() => setSharePermission('view')}
            />{' '}
            👁 Chỉ xem (không cần đăng nhập)
          </label>
          <label className="cloud-share-perm">
            <input
              type="radio"
              name="cloud-share-perm"
              checked={sharePermission === 'edit'}
              onChange={() => setSharePermission('edit')}
            />{' '}
            ✏️ Được sửa (cần đăng nhập khi lưu)
          </label>
          {shareOf(shareTarget) ? (
            <>
              <input
                className="cloud-share-url"
                readOnly
                value={shareFullUrl(shareOf(shareTarget)!.token)}
                onFocus={(e) => e.target.select()}
                aria-label="Link chia sẻ"
              />
              <p className="cloud-share-note">
                Đang ở quyền: {shareOf(shareTarget)!.permission === 'edit' ? 'được sửa' : 'chỉ xem'}.
                Bấm Tạo &amp; share ở quyền khác sẽ giữ nguyên link, chỉ đổi quyền.
              </p>
              <span className="cloud-share-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={shareBusy}
                  onClick={() => {
                    const url = shareFullUrl(shareOf(shareTarget)!.token);
                    void navigator.clipboard
                      ?.writeText(url)
                      .then(() => setShareNotice(`Đã copy link chia sẻ: ${url}`))
                      .catch(() => setShareNotice(`Trình duyệt chặn tự copy. Copy tay: ${url}`));
                  }}
                >
                  Copy link
                </button>
                <button type="button" className="btn" disabled={shareBusy} onClick={() => void createShare()}>
                  {shareBusy ? 'Đang xử lý…' : 'Áp dụng quyền đã chọn'}
                </button>
                <button type="button" className="btn cloud-share-off" disabled={shareBusy} onClick={() => void revokeShare()}>
                  Tắt chia sẻ
                </button>
              </span>
            </>
          ) : (
            <button type="button" className="btn btn-primary" disabled={shareBusy} onClick={() => void createShare()}>
              {shareBusy ? 'Đang tạo…' : 'Tạo & share (tự copy link)'}
            </button>
          )}
          {shareNotice && (
            <p className="cloud-share-notice" role="status">
              {shareNotice}
            </p>
          )}
        </section>
      )}

      {viewFile && <CloudViewer file={viewFile} onClose={() => setViewFile(null)} />}
    </main>
  );
}
