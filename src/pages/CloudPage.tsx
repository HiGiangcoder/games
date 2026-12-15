import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  cloudRawUrl,
  createCloudFolder,
  deleteCloudFile,
  deleteCloudFolder,
  getCloudRoots,
  getCloudTree,
  uploadCloudFile,
  type CloudFileMeta,
  type CloudFolderMeta,
  type CloudRoot,
} from '@/lib/cloudFiles';
import { createGameStorage } from '@/lib/storage';
import './CloudPage.css';

const cloudUi = createGameStorage('cloud');

const ROOT_ID = 'root';

function childFolders(nodes: CloudFolderMeta[], parentId: string | null): CloudFolderMeta[] {
  return nodes.filter((n) => n.parentId === parentId);
}

function pathOf(nodes: CloudFolderMeta[], id: string): string {
  if (id === ROOT_ID) return '/';
  const parts: string[] = [];
  let cursor = nodes.find((n) => n.id === id);
  while (cursor && cursor.id !== ROOT_ID) {
    parts.unshift(cursor.name);
    const parentId = cursor.parentId;
    cursor = parentId ? nodes.find((n) => n.id === parentId) : undefined;
  }
  return `/${parts.join('/')}`;
}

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
  nodes: CloudFolderMeta[];
  expanded: Set<string>;
  currentId: string;
  onEnter: (id: string) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

function TreeBranch({ parentId, depth, nodes, expanded, currentId, onEnter, onToggle, onDelete }: TreeBranchProps) {
  const children = childFolders(nodes, parentId);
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
              nodes={nodes}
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

function fileIcon(file: CloudFileMeta): string {
  if (file.source === 'latex') return '📄';
  if (file.source === 'markdown') return '📝';
  if (file.kind === 'image') return '🖼️';
  return '📦';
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

  useEffect(() => {
    document.title = 'Cloud Storage — ORZ Games';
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
    void loadAll().catch((err) => setError(err instanceof Error ? err.message : 'Failed to load cloud.'));
  }, [loadAll]);

  const rootKey = activeRootKey ?? roots[0]?.key ?? null;
  const currentFolder =
    currentId !== ROOT_ID ? nodes.find((n) => n.id === currentId) ?? null : null;
  const usedPct = quotaGb > 0 ? Math.min(100, (usedGb / quotaGb) * 100) : 0;
  const currentPath = useMemo(() => pathOf(nodes, currentId), [nodes, currentId]);
  const currentChildren = childFolders(nodes, currentId === ROOT_ID ? null : currentId).filter(
    (f) => !rootKey || f.rootKey === rootKey,
  );
  const currentFiles = files.filter(
    (f) =>
      (currentFolder
        ? f.folderId === currentFolder.id
        : f.folderId == null) &&
      (!rootKey || f.rootKey === rootKey),
  );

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

  const deleteFolder = async (id: string) => {
    const target = nodes.find((n) => n.id === id);
    if (!target) return;
    if (!window.confirm(`Xóa thư mục "${target.name}" và toàn bộ nội dung bên trong?`)) return;
    setError(null);
    try {
      await deleteCloudFolder(id);
      const doomed = descendantIds(nodes, id);
      setNodes((prev) => prev.filter((n) => !doomed.has(n.id)));
      setFiles((prev) => prev.filter((f) => !(f.folderId && doomed.has(f.folderId))));
      if (doomed.has(currentId)) setCurrentId(ROOT_ID);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa thư mục thất bại.');
    }
  };

  const uploadFiles = useCallback(
    async (list: FileList | File[] | null) => {
      if (!list || list.length === 0 || !rootKey) return;
      setBusy(true);
      setError(null);
      try {
        for (const file of Array.from(list)) {
          await uploadCloudFile(file, {
            rootKey,
            folderId: currentFolder?.id ?? null,
          });
        }
        await loadAll();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload thất bại.');
      } finally {
        setBusy(false);
      }
    },
    [currentFolder, loadAll, rootKey],
  );

  const deleteFile = async (file: CloudFileMeta) => {
    if (!window.confirm(`Xóa file "${file.name}"?`)) return;
    setError(null);
    try {
      await deleteCloudFile(file.id);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa file thất bại.');
    }
  };

  const openFile = (file: CloudFileMeta) => {
    if (file.kind === 'tex' && file.folderId) {
      navigate(`/latex/${file.folderId}`);
    } else if (file.kind === 'md') {
      const folder = file.folderId ? nodes.find((n) => n.id === file.folderId) : null;
      if (folder?.template === 'md-project') navigate(`/markdown/p/${folder.id}`);
      else navigate(`/markdown/${file.id}`);
    } else {
      window.open(cloudRawUrl(file.id), '_blank', 'noopener');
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
              {r.label}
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

      <section
        className={`cloud-dropzone ${dragOver ? 'is-over' : ''}`}
        aria-label="Upload"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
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
                🗄 <strong>/</strong>
              </button>
            </div>
            <TreeBranch
              parentId={null}
              depth={0}
              nodes={nodes.filter((n) => !rootKey || n.rootKey === rootKey)}
              expanded={expanded}
              currentId={currentId}
              onEnter={enterFolder}
              onToggle={toggleFolder}
              onDelete={(id) => void deleteFolder(id)}
            />
          </div>
        </aside>

        <section className="cloud-files-panel" aria-label="Files">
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
        </section>
      </div>
    </main>
  );
}
