import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { createGameStorage } from '@/lib/storage';
import { BackendRequestError } from '@/lib/backend';
import {
  createCloudFile,
  createCloudFolder,
  deleteCloudFile,
  deleteCloudFolder,
  getCloudFile,
  getCloudRoots,
  getCloudTree,
  revokeCloudShare,
  saveCloudFile,
  shareCloudFile,
  shareCloudFolder,
  uploadCloudFile,
  cloudRawUrl,
  compileCloudFile,
  exportMarkdownPdf,
  fetchCloudPdfObjectUrl,
  type LatexEngine,
  type LatexCompileResult,
  type CloudFileDoc,
  type CloudFileMeta,
  type CloudFolderMeta,
  type CloudRoot,
} from '@/lib/cloudFiles';
import './WorkspaceShell.css';

export type WorkspaceKind = 'latex' | 'markdown';

interface WorkspaceContextValue {
  kind: WorkspaceKind;
  fileName: string;
  setFileName: (name: string) => void;
  source: string;
  setSource: (text: string) => void;
  currentFolder: CloudFolderMeta | null;
  currentFile: CloudFileDoc | null;
  isProject: boolean;
  quotaGb: number;
  usedGb: number;
  saveError: string | null;
  savedAt: string | null;
  busy: boolean;
  isDirty: boolean;
  handleSave: () => Promise<void>;
  /** LaTeX-only: engine selection + compilation state (null-safe elsewhere). */
  latexEngine: LatexEngine;
  setLatexEngine: (engine: LatexEngine) => void;
  compiling: boolean;
  compileResult: LatexCompileResult | null;
  compilePdfUrl: string | null;
  handleCompile: () => Promise<void>;
  exportingPdf: boolean;
  handleExportPdf: () => Promise<void>;
  shareOpen: boolean;
  setShareOpen: (open: boolean) => void;
  shareTargetScope: 'file' | 'folder';
  setShareTargetScope: (scope: 'file' | 'folder') => void;
  sharePermission: 'view' | 'edit';
  setSharePermission: (perm: 'view' | 'edit') => void;
  currentShare: { permission: 'view' | 'edit'; url: string } | null;
  handleCreateShare: () => Promise<void>;
  handleRevokeShare: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspaceCtx(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspaceCtx must be used inside WorkspaceShell');
  return ctx;
}

export function WorkspacePreviewActions({
  onPresent,
  presentDisabled = false,
  presentTitle = 'Trình chiếu (Presentation)',
}: {
  onPresent?: () => void;
  presentDisabled?: boolean;
  presentTitle?: string;
} = {}) {
  const {
    kind,
    busy,
    isDirty,
    handleSave,
    latexEngine,
    setLatexEngine,
    compiling,
    handleCompile,
    shareOpen,
    setShareOpen,
    shareTargetScope,
    setShareTargetScope,
    sharePermission,
    setSharePermission,
    currentShare,
    handleCreateShare,
    handleRevokeShare,
    currentFolder,
    currentFile,
    exportingPdf,
    handleExportPdf,
  } = useWorkspaceCtx();

  return (
    <div className="ws-preview-actions" ref={undefined}>
      <span className={`ws-dirty ws-dirty-inline ${isDirty ? 'is-dirty' : ''}`} aria-live="polite">
        {isDirty ? '● Chưa lưu' : '✓ Đã lưu'}
      </span>
      <button type="button" className="btn ws-action-btn" disabled={busy} onClick={() => void handleSave()} title="Lưu (Ctrl/Cmd+S)">
        {busy ? 'Đang lưu…' : 'Lưu'}
      </button>
      {onPresent && (
        <button
          type="button"
          className="btn ws-action-btn ws-present-btn"
          disabled={presentDisabled}
          onClick={onPresent}
          title={presentTitle}
        >
          🎞 Present
        </button>
      )}
      {kind === 'markdown' && (
        <button
          type="button"
          className="btn ws-action-btn"
          disabled={busy || exportingPdf}
          onClick={() => void handleExportPdf()}
          title="Xuất PDF lưu cạnh file .md này"
        >
          {exportingPdf ? 'Đang xuất PDF…' : '⤓ Export PDF'}
        </button>
      )}
      {kind === 'latex' && (
        <>
          <select
            className="ws-engine-select ws-action-engine"
            value={latexEngine}
            onChange={(e) => setLatexEngine(e.target.value === 'xelatex' ? 'xelatex' : 'pdflatex')}
            aria-label="LaTeX engine"
            disabled={compiling}
          >
            <option value="pdflatex">pdflatex</option>
            <option value="xelatex">xelatex</option>
          </select>
          <button
            type="button"
            className="btn btn-primary ws-action-btn ws-compile-btn"
            disabled={compiling || busy}
            onClick={() => void handleCompile()}
            title="Biên dịch (Ctrl/Cmd+Enter)"
          >
            {compiling ? 'Đang biên dịch…' : '▶ Compile'}
          </button>
        </>
      )}
      <div className="ws-share-wrap">
        <button
          type="button"
          className="btn ws-action-btn"
          aria-expanded={shareOpen}
          onClick={() => setShareOpen(!shareOpen)}
          title="Chia sẻ"
        >
          📤 Share
        </button>
        {shareOpen && (
          <div className="ws-share-popover" role="dialog" aria-label="Chia sẻ">
            <p className="ws-share-title">Chia sẻ</p>
            {kind === 'markdown' && (
              <div className="ws-share-scope">
                <label>
                  <input
                    type="radio"
                    name="share-scope"
                    checked={shareTargetScope === 'file'}
                    onChange={() => setShareTargetScope('file')}
                  />{' '}
                  📄 File này
                </label>
                <label>
                  <input
                    type="radio"
                    name="share-scope"
                    checked={shareTargetScope === 'folder'}
                    onChange={() => setShareTargetScope('folder')}
                    disabled={!currentFolder}
                  />{' '}
                  📁 Cả project
                </label>
              </div>
            )}
            <label className="ws-share-perm">
              <input
                type="radio"
                name="share-perm"
                checked={sharePermission === 'view'}
                onChange={() => setSharePermission('view')}
              />{' '}
              👁 Chỉ xem (không cần đăng nhập)
            </label>
            <label className="ws-share-perm">
              <input
                type="radio"
                name="share-perm"
                checked={sharePermission === 'edit'}
                onChange={() => setSharePermission('edit')}
              />{' '}
              ✏️ Chia sẻ để sửa (cần đăng nhập)
            </label>
            {currentShare ? (
              <>
                <input
                  className="ws-share-url"
                  readOnly
                  value={`${window.location.origin}${currentShare.url}`}
                  onFocus={(e) => e.target.select()}
                  aria-label="Share link"
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void navigator.clipboard
                      ?.writeText(`${window.location.origin}${currentShare.url}`)
                      .then(() => undefined)
                      .catch(() => undefined)
                  }
                >
                  Copy link
                </button>
                {sharePermission !== currentShare.permission && (
                  <button type="button" className="btn btn-primary" onClick={() => void handleCreateShare()}>
                    Áp dụng quyền
                  </button>
                )}
                <button type="button" className="btn ws-share-off" onClick={() => void handleRevokeShare()}>
                  Tắt chia sẻ
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => void handleCreateShare()} disabled={!currentFile && !currentFolder}>
                Tạo &amp; share (tự copy link)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const workspaceStorage = createGameStorage('workspace');

function errorMessage(err: unknown): string {
  if (err instanceof BackendRequestError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}

/** Append `-2`, `-3`, … until the name is free inside the folder. */
function nextAvailableName(base: string, ext: string, taken: string[]): string {
  const lower = new Set(taken.map((name) => name.toLowerCase()));
  let candidate = `${base}${ext}`;
  let index = 2;
  while (lower.has(candidate.toLowerCase())) {
    candidate = `${base}-${index}${ext}`;
    index += 1;
  }
  return candidate;
}

function splitFileName(name: string): { base: string; ext: string } {
  const match = /^(.*?)(\.[^.]+)?$/.exec(name);
  const base = (match?.[1] || name).trim() || 'file';
  return { base, ext: match?.[2] ?? '' };
}

const TEX_SCAFFOLD = `\\documentclass[11pt]{article}
\\usepackage{iftex}
\\ifPDFTeX
  \\usepackage[utf8]{inputenc}
  \\usepackage[T5]{fontenc}
\\else
  \\usepackage{fontspec}
  \\setmainfont{DejaVu Serif}
  \\setsansfont{DejaVu Sans}
  \\setmonofont{DejaVu Sans Mono}
\\fi
\\usepackage[margin=2.2cm]{geometry}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{hyperref}

\\title{Tài liệu mới}
\\author{}
\\date{\\today}

\\begin{document}
\\maketitle

Xin chào! Bắt đầu soạn thảo tài liệu LaTeX của bạn tại đây.

\\end{document}
`;
const MD_SCAFFOLD = '# Title\n\nStart writing here.\n';
const PROJECT_MD_SCAFFOLD = '# Project\n\nMain document.\n';

const KIND_META: Record<
  WorkspaceKind,
  { icon: string; title: string; ext: string; scaffold: string; newFileLabel: string; fileRoute: string; projectRoute: string }
> = {
  latex: {
    icon: '📝',
    title: 'LaTeX Workspace',
    ext: '.tex',
    scaffold: TEX_SCAFFOLD,
    newFileLabel: '+ Tài liệu .tex',
    fileRoute: '/latex',
    projectRoute: '/latex',
  },
  markdown: {
    icon: '📝',
    title: 'Markdown Workspace',
    ext: '.md',
    scaffold: MD_SCAFFOLD,
    newFileLabel: '+ File .md',
    fileRoute: '/markdown',
    projectRoute: '/markdown/p',
  },
};

interface WorkspaceShellProps {
  kind: WorkspaceKind;
  /**
   * Path-derived ids handled by the outer page:
   *  - latex: routeFolderId = folder project đang mở
   *  - markdown: routeFolderId = project folder; routeFileId = file đơn (mode file)
   */
  routeFolderId?: string | null;
  routeFileId?: string | null;
  children: ReactNode;
}

function buildFolderPath(folderById: Map<string, CloudFolderMeta>, id: string | null): string {
  if (!id) return '/';
  const parts: string[] = [];
  const seen = new Set<string>();
  let cursor = folderById.get(id);
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    parts.unshift(cursor.name);
    cursor = cursor.parentId ? folderById.get(cursor.parentId) : undefined;
  }
  return `/${parts.join('/')}`;
}

function folderDescendants(nodes: CloudFolderMeta[], rootId: string): Set<string> {
  const out = new Set<string>([rootId]);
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

export default function WorkspaceShell({ kind, routeFolderId = null, routeFileId = null, children }: WorkspaceShellProps) {
  const navigate = useNavigate();
  const meta = KIND_META[kind];

  const [roots, setRoots] = useState<CloudRoot[]>([]);
  const [nodes, setNodes] = useState<CloudFolderMeta[]>([]);
  const [files, setFiles] = useState<CloudFileMeta[]>([]);
  const [quotaGb, setQuotaGb] = useState(0);
  const [usedGb, setUsedGb] = useState(0);

  // kind-specific file types: latex -> .tex files; markdown -> .md files (folders = projects)
  const kindVisible = useCallback(
    (f: CloudFileMeta) => (kind === 'latex' ? f.kind === 'tex' : f.kind === 'md'),
    [kind],
  );

  // The folder we operate in: routeFolderId when present (latex project / md project);
  // otherwise the folder of the opened single file; otherwise null (user root).
  const defaultFileName = kind === 'latex' ? 'main.tex' : 'note.md';
  const defaultScaffold = kind === 'latex' ? TEX_SCAFFOLD : MD_SCAFFOLD;
  const [treeLoaded, setTreeLoaded] = useState(false);
  const [currentFile, setCurrentFile] = useState<CloudFileDoc | null>(null);
  const [fileName, setFileName] = useState(defaultFileName);
  const [source, setSource] = useState(defaultScaffold);
  const [activeRootKey, setActiveRootKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [latexEngine, setLatexEngineState] = useState<LatexEngine>(() =>
    workspaceStorage.get<LatexEngine>('latex:engine', 'pdflatex') === 'xelatex'
      ? 'xelatex'
      : 'pdflatex',
  );
  const [compiling, setCompiling] = useState(false);
  const [compileResult, setCompileResult] = useState<LatexCompileResult | null>(null);
  const [compilePdfUrl, setCompilePdfUrlState] = useState<string | null>(null);
  const compilePdfUrlRef = useRef<string | null>(null);
  const setCompilePdfUrl = useCallback((url: string | null) => {
    if (compilePdfUrlRef.current && compilePdfUrlRef.current !== url) {
      URL.revokeObjectURL(compilePdfUrlRef.current);
    }
    compilePdfUrlRef.current = url;
    setCompilePdfUrlState(url);
  }, []);
  useEffect(
    () => () => {
      if (compilePdfUrlRef.current) URL.revokeObjectURL(compilePdfUrlRef.current);
    },
    [],
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareTargetScope, setShareTargetScope] = useState<'file' | 'folder'>('file');
  const [sharePermission, setSharePermission] = useState<'view' | 'edit'>('view');
  const [folderLinkInput, setFolderLinkInput] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [fileMenu, setFileMenu] = useState<{ file: CloudFileMeta; x: number; y: number } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const renameCancelRef = useRef(false);
  const [saveAsModal, setSaveAsModal] = useState<{
    mode: 'save' | 'new-file' | 'compile' | 'export-pdf';
    name: string;
    error: string | null;
  } | null>(null);
  const saveAsInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const savedSnapshotRef = useRef<{ name: string; source: string }>({
    name: defaultFileName,
    source: defaultScaffold,
  });
  const lastOpenedRouteKeyRef = useRef<string | null>(null);

  const loadTree = useCallback(async () => {
    const [tree, rootList] = await Promise.all([getCloudTree(), getCloudRoots()]);
    setRoots(rootList);
    if (tree) {
      setNodes(tree.folders);
      setFiles(tree.files);
      setQuotaGb(tree.quotaGb);
      setUsedGb(tree.usedGb);
      if (rootList.length > 0) {
        setActiveRootKey((prev) =>
          prev && rootList.some((r) => r.key === prev) ? prev : rootList[0].key,
        );
      }
    }
    setTreeLoaded(true);
  }, []);

  useEffect(() => {
    void loadTree().catch((err) => setSaveError(errorMessage(err)));
  }, [loadTree]);

  // Initial open from route / persisted default (runs once per route change after
  // the tree first loads; never re-runs when compile/upload/create/delete changes
  // files.length, so unsaved edits and the active file are never clobbered).
  useEffect(() => {
    if (!treeLoaded) return;
    const routeKey = `${kind}:${routeFolderId ?? ''}:${routeFileId ?? ''}`;
    if (lastOpenedRouteKeyRef.current === routeKey) return;
    lastOpenedRouteKeyRef.current = routeKey;

    let cancelled = false;
    const resetToScaffold = (name: string, nextSource: string) => {
      setCurrentFile(null);
      setFileName(name);
      setSource(nextSource);
      savedSnapshotRef.current = { name, source: nextSource };
      setCompilePdfUrl(null);
      setCompileResult(null);
    };

    const openDoc = async (fileId: string) => {
      const doc = await getCloudFile(fileId).catch(() => null);
      if (cancelled || !doc) return;
      setCurrentFile(doc);
      setFileName(doc.name);
      setSource(doc.content ?? '');
      savedSnapshotRef.current = { name: doc.name, source: doc.content ?? '' };
      setCompilePdfUrl(null);
      setCompileResult(null);
    };

    if (kind === 'latex') {
      if (routeFileId) {
        void openDoc(routeFileId);
      } else if (routeFolderId) {
        const file =
          files.find((f) => f.folderId === routeFolderId && f.name.toLowerCase() === 'main.tex') ??
          files.find((f) => f.folderId === routeFolderId && f.kind === 'tex');
        if (file) void openDoc(file.id);
        else resetToScaffold('main.tex', TEX_SCAFFOLD);
      } else {
        resetToScaffold('main.tex', TEX_SCAFFOLD);
      }
    } else {
      if (routeFileId) {
        void openDoc(routeFileId);
      } else if (routeFolderId) {
        const file =
          files.find((f) => f.folderId === routeFolderId && f.name.toLowerCase() === 'main.md') ??
          files.find((f) => f.folderId === routeFolderId && f.kind === 'md');
        if (file) void openDoc(file.id);
        else resetToScaffold('main.md', PROJECT_MD_SCAFFOLD);
      } else {
        const last = workspaceStorage.get<string | null>('markdown:lastFileId', null);
        const lastFile = last ? files.find((f) => f.id === last) : null;
        if (lastFile) void openDoc(lastFile.id);
        else resetToScaffold('note.md', MD_SCAFFOLD);
      }
    }
    return () => {
      cancelled = true;
    };
    // Intentionally keyed on treeLoaded + route identity only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeLoaded, kind, routeFolderId, routeFileId]);

  // Persist "default link" targets + folder root context.
  useEffect(() => {
    if (currentFile && kind === 'markdown' && !routeFolderId) {
      workspaceStorage.set('markdown:lastFileId', currentFile.id);
    }
    if (kind === 'latex' && routeFolderId) {
      workspaceStorage.set('latex:lastFolderId', routeFolderId);
    }
  }, [currentFile, kind, routeFolderId]);

  const folderById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const currentFolder: CloudFolderMeta | null = useMemo(() => {
    const id = routeFolderId ?? currentFile?.folderId;
    if (!id) return null;
    return folderById.get(id) ?? null;
  }, [folderById, routeFolderId, currentFile?.folderId]);

  const effectiveRootKey =
    currentFolder?.rootKey ?? currentFile?.rootKey ?? activeRootKey ?? roots[0]?.key ?? 'home';
  const currentPath = useMemo(
    () => buildFolderPath(folderById, currentFolder?.id ?? null),
    [folderById, currentFolder?.id],
  );
  const currentProjectLink = useMemo(
    () => (currentFolder ? `${meta.projectRoute}/${currentFolder.id}` : '/'),
    [currentFolder, meta.projectRoute],
  );

  // Automatically sync the project link box and expand ancestor folders when selecting a folder.
  useEffect(() => {
    setFolderLinkInput(currentProjectLink);
    if (!currentFolder) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      let cursor: CloudFolderMeta | undefined = currentFolder;
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        next.add(cursor.id);
        cursor = cursor.parentId ? folderById.get(cursor.parentId) : undefined;
      }
      return next;
    });
  }, [currentProjectLink, currentFolder, folderById]);

  useEffect(() => {
    if (!saveAsModal) return;
    const id = requestAnimationFrame(() => {
      const input = saveAsInputRef.current;
      if (!input) return;
      input.focus();
      const dotIdx = input.value.lastIndexOf('.');
      input.setSelectionRange(0, dotIdx > 0 ? dotIdx : input.value.length);
    });
    return () => cancelAnimationFrame(id);
  }, [saveAsModal !== null]);
  const isProject =
    kind === 'latex'
      ? Boolean(routeFolderId ?? currentFile?.folderId)
      : Boolean(routeFolderId);

  const isDirty =
    fileName !== savedSnapshotRef.current.name || source !== savedSnapshotRef.current.source;

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, CloudFolderMeta[]>();
    for (const n of nodes) {
      if (n.rootKey !== effectiveRootKey) continue;
      const key = n.parentId ?? null;
      const list = map.get(key);
      if (list) list.push(n);
      else map.set(key, [n]);
    }
    return map;
  }, [nodes, effectiveRootKey]);

  const filesInCurrent = useMemo(
    () => files.filter((f) => (currentFolder ? f.folderId === currentFolder.id : f.folderId == null && f.rootKey === effectiveRootKey)),
    [files, currentFolder, effectiveRootKey],
  );

  const navigateToFolder = useCallback(
    (folder: CloudFolderMeta | null) => {
      if (kind === 'latex') {
        navigate(folder ? `/latex/${folder.id}` : '/latex');
      } else if (folder) {
        navigate(`/markdown/p/${folder.id}`);
      } else {
        navigate('/markdown');
      }
    },
    [kind, navigate],
  );

  const handleFolderLink = useCallback(async () => {
    const raw = folderLinkInput.trim();
    if (!raw) {
      navigateToFolder(null);
      return;
    }
    setSaveError(null);
    try {
      const latexMatch = raw.match(/\/latex\/([A-Za-z0-9_-]+)/);
      const mdProjectMatch = raw.match(/\/markdown\/p\/([A-Za-z0-9_-]+)/);
      const mdFileMatch = raw.match(/\/markdown\/(?!p\/)([A-Za-z0-9_-]+)/);
      const idMatch = raw.match(/\b(cfld_[A-Za-z0-9_-]+)\b/);
      const folderId = latexMatch?.[1] ?? mdProjectMatch?.[1] ?? idMatch?.[1] ?? null;
      if (folderId) {
        if (kind === 'latex') navigate(`/latex/${folderId}`);
        else navigate(`/markdown/p/${folderId}`);
        setFolderLinkInput('');
        return;
      }
      if (mdFileMatch?.[1]) {
        navigate(`/markdown/${mdFileMatch[1]}`);
        setFolderLinkInput('');
        return;
      }

      const cleaned = raw.replace(/^\/+/, '');
      const parts = cleaned.split('/').filter(Boolean);
      if (parts.length === 0) {
        navigateToFolder(null);
        setFolderLinkInput('');
        return;
      }
      let rootKey = effectiveRootKey;
      let pathParts = parts;
      const rootHit = roots.find((r) => r.key === parts[0] || r.label.toLowerCase() === parts[0].toLowerCase());
      if (rootHit) {
        rootKey = rootHit.key;
        pathParts = parts.slice(1);
      }
      if (pathParts.length === 0) {
        setActiveRootKey(rootKey);
        navigateToFolder(null);
        setFolderLinkInput('');
        return;
      }

      let parentId: string | null = null;
      let current: CloudFolderMeta | null = null;
      const freshNodes = [...nodes];
      for (const name of pathParts) {
        const existing = freshNodes.find(
          (n) => n.parentId === parentId && n.rootKey === rootKey && n.name.toLowerCase() === name.toLowerCase(),
        );
        if (existing) {
          current = existing;
          parentId = existing.id;
          continue;
        }
        const created = await createCloudFolder({ rootKey, parentId, name, template: null });
        freshNodes.push(created);
        current = created;
        parentId = created.id;
      }
      await loadTree();
      if (current) navigateToFolder(current);
      setFolderLinkInput('');
    } catch (err) {
      setSaveError(errorMessage(err));
    }
  }, [folderLinkInput, navigateToFolder, kind, navigate, effectiveRootKey, roots, nodes, loadTree]);

  const suggestNewFileName = useCallback(() => {
    const ext = kind === 'latex' ? '.tex' : '.md';
    const base = kind === 'latex' ? 'main' : currentFolder ? 'main' : 'note';
    return nextAvailableName(
      base,
      ext,
      filesInCurrent.map((f) => f.name),
    );
  }, [currentFolder, filesInCurrent, kind]);

  const navigateToSavedDoc = useCallback(
    (doc: CloudFileDoc, replace = false) => {
      if (kind === 'markdown') {
        if (doc.folderId) {
          navigate(`/markdown/p/${doc.folderId}?file=${encodeURIComponent(doc.id)}`, { replace });
        } else {
          navigate(`/markdown/${doc.id}`, { replace });
        }
      } else if (doc.folderId) {
        navigate(`/latex/${doc.folderId}?file=${encodeURIComponent(doc.id)}`, { replace });
      }
    },
    [kind, navigate],
  );

  const runSaveWithName = useCallback(
    async (explicitName?: string): Promise<CloudFileDoc | null> => {
      setBusy(true);
      setSaveError(null);
      setSavedAt(null);
      try {
        let saved: CloudFileDoc;
        if (currentFile) {
          saved = await saveCloudFile(currentFile.id, {
            name: (explicitName ?? fileName).trim() || currentFile.name,
            content: source,
          });
        } else {
          const finalName =
            (explicitName ?? fileName).trim() || (kind === 'latex' ? 'main.tex' : 'note.md');
          saved = await createCloudFile({
            rootKey: effectiveRootKey,
            folderId: currentFolder?.id ?? null,
            name: finalName,
            source: kind,
            content: source,
          });
        }
        setCurrentFile(saved);
        setFileName(saved.name);
        savedSnapshotRef.current = { name: saved.name, source: saved.content ?? source };
        setSavedAt(new Date().toLocaleTimeString());
        await loadTree();
        navigateToSavedDoc(saved, true);
        return saved;
      } catch (err) {
        setSaveError(errorMessage(err));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [
      currentFile,
      fileName,
      source,
      effectiveRootKey,
      currentFolder,
      kind,
      loadTree,
      navigateToSavedDoc,
    ],
  );

  const handleSave = useCallback(async () => {
    if (!currentFile) {
      setSaveAsModal({ mode: 'save', name: suggestNewFileName(), error: null });
      return;
    }
    await runSaveWithName();
  }, [currentFile, runSaveWithName, suggestNewFileName]);

  const setLatexEngine = useCallback((engine: LatexEngine) => {
    setLatexEngineState(engine);
    workspaceStorage.set('latex:engine', engine);
    setCompilePdfUrl(null);
    setCompileResult(null);
  }, [setCompilePdfUrl]);

  const handleCompile = useCallback(async () => {
    if (kind !== 'latex') return;
    setCompiling(true);
    setSaveError(null);
    setCompileResult(null);
    setCompilePdfUrl(null);
    try {
      // Compile what is on screen: always persist the visible source first
      // (create when new, update when existing), so the backend compiles
      // exactly what the user sees — including unsaved edits.
      let target = currentFile;
      if (!target) {
        target = await createCloudFile({
          rootKey: effectiveRootKey,
          folderId: currentFolder?.id ?? null,
          name: fileName.trim() || 'main.tex',
          source: 'latex',
          content: source,
        });
      } else {
        target = await saveCloudFile(target.id, {
          name: fileName.trim() || target.name,
          content: source,
        });
      }
      setCurrentFile(target);
      setFileName(target.name);
      savedSnapshotRef.current = { name: target.name, source: target.content ?? source };
      const result = await compileCloudFile(target.id, latexEngine);
      setCompileResult(result);
      if (result.ok) {
        if (result.pdfFile) {
          setNotice(`Đã biên dịch và lưu ${result.pdfFile.name} cùng thư mục với ${target.name}.`);
        }
        // Load the PDF bytes through fetch and display them from a blob
        // URL: pointing the <iframe> straight at /pdf gets blocked by the
        // API's X-Frame-Options header ("refused to connect"), while a
        // same-origin blob is never frame-blocked.
        const objectUrl = await fetchCloudPdfObjectUrl(
          target.id,
          latexEngine,
          target.updatedAt,
        );
        setCompilePdfUrl(objectUrl);
        setSavedAt(new Date().toLocaleTimeString());
      }
      await loadTree();
    } catch (err) {
      setCompileResult({
        ok: false,
        engine: latexEngine,
        error: errorMessage(err),
      });
    } finally {
      setCompiling(false);
    }
  }, [
    currentFile,
    currentFolder,
    effectiveRootKey,
    fileName,
    kind,
    latexEngine,
    loadTree,
    source,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!busy) void handleSave();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && kind === 'latex') {
        e.preventDefault();
        if (!compiling && !busy) void handleCompile();
      }
      if (e.key === 'Escape') {
        setShareOpen(false);
        setSaveAsModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, compiling, handleSave, handleCompile, kind]);

  useEffect(() => {
    if (!shareOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.ws-share-wrap')) return;
      setShareOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [shareOpen]);

  const openFile = useCallback(
    async (file: CloudFileMeta) => {
      setSaveError(null);
      setCompileResult(null);
      setCompilePdfUrl(null);
      try {
        const doc = await getCloudFile(file.id);
        setCurrentFile(doc);
        setFileName(doc.name);
        setSource(doc.content ?? '');
        savedSnapshotRef.current = { name: doc.name, source: doc.content ?? '' };
        navigateToSavedDoc(doc, false);
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [navigateToSavedDoc, setCompilePdfUrl],
  );

  const handleCreateFile = useCallback(async () => {
    setSaveError(null);
    setSaveAsModal({ mode: 'new-file', name: suggestNewFileName(), error: null });
  }, [suggestNewFileName]);

  const handleConfirmSaveAs = useCallback(async () => {
    if (!saveAsModal) return;
    const raw = saveAsModal.name.trim();
    if (!raw) {
      setSaveAsModal((prev) => (prev ? { ...prev, error: 'Hãy nhập tên file.' } : null));
      return;
    }
    const ext = meta.ext;
    const finalName = raw.toLowerCase().endsWith(ext) ? raw : `${raw}${ext}`;
    const clash = filesInCurrent.some((f) => f.name.toLowerCase() === finalName.toLowerCase());
    if (clash) {
      setSaveAsModal((prev) =>
        prev
          ? { ...prev, error: `Đã có file "${finalName}" trong thư mục ${currentPath}.` }
          : null,
      );
      return;
    }
    const mode = saveAsModal.mode;
    setSaveAsModal(null);
    if (mode === 'new-file') {
      setBusy(true);
      setSaveError(null);
      try {
        const doc = await createCloudFile({
          rootKey: effectiveRootKey,
          folderId: currentFolder?.id ?? null,
          name: finalName,
          source: kind,
          content: meta.scaffold,
        });
        setCurrentFile(doc);
        setFileName(doc.name);
        setSource(doc.content ?? meta.scaffold);
        savedSnapshotRef.current = { name: doc.name, source: doc.content ?? meta.scaffold };
        setCompilePdfUrl(null);
        setCompileResult(null);
        navigateToSavedDoc(doc, false);
        await loadTree();
      } catch (err) {
        setSaveError(errorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    await runSaveWithName(finalName);
  }, [
    saveAsModal,
    meta.ext,
    meta.scaffold,
    filesInCurrent,
    currentPath,
    effectiveRootKey,
    currentFolder,
    kind,
    loadTree,
    navigateToSavedDoc,
    runSaveWithName,
    setCompilePdfUrl,
  ]);

  const handleDeleteFolder = useCallback(
    async (folder: CloudFolderMeta) => {
      if (!window.confirm(`Xóa thư mục "${folder.name}" và toàn bộ bên trong?`)) return;
      setSaveError(null);
      try {
        await deleteCloudFolder(folder.id);
        if (currentFile && folderDescendants(nodes, folder.id).has(currentFile.folderId ?? '')) {
          const name = kind === 'latex' ? 'main.tex' : 'note.md';
          setCurrentFile(null);
          setFileName(name);
          setSource(meta.scaffold);
          savedSnapshotRef.current = { name, source: meta.scaffold };
          setSavedAt(null);
          setCompilePdfUrl(null);
          setCompileResult(null);
        }
        await loadTree();
        if (routeFolderId === folder.id) navigate(kind === 'latex' ? '/latex' : '/markdown');
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [currentFile, kind, meta.scaffold, navigate, nodes, routeFolderId, loadTree],
  );

  const handleDeleteFile = useCallback(
    async (file: CloudFileMeta) => {
      if (!window.confirm(`Xóa file "${file.name}"?`)) return;
      setSaveError(null);
      try {
        await deleteCloudFile(file.id);
        if (currentFile?.id === file.id) {
          const name = kind === 'latex' ? 'main.tex' : 'note.md';
          setCurrentFile(null);
          setFileName(name);
          setSource(meta.scaffold);
          savedSnapshotRef.current = { name, source: meta.scaffold };
          setSavedAt(null);
          setCompilePdfUrl(null);
          setCompileResult(null);
        }
        await loadTree();
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [currentFile, kind, meta.scaffold, loadTree],
  );

  const openFileMenu = useCallback((event: ReactMouseEvent, file: CloudFileMeta) => {
    event.preventDefault();
    event.stopPropagation();
    setFileMenu({ file, x: event.clientX, y: event.clientY });
  }, []);

  const startRename = useCallback((file: CloudFileMeta) => {
    setFileMenu(null);
    setSaveError(null);
    setRenamingId(file.id);
    setRenameValue(file.name);
  }, []);

  const cancelRename = useCallback(() => {
    renameCancelRef.current = false;
    setRenamingId(null);
    setRenameValue('');
  }, []);

  const commitRename = useCallback(
    async (file: CloudFileMeta) => {
      const next = renameValue.trim();
      if (!next || next === file.name) {
        cancelRename();
        return;
      }
      const clash = filesInCurrent.some(
        (f) => f.id !== file.id && f.name.toLowerCase() === next.toLowerCase(),
      );
      if (clash) {
        setSaveError(`Đã có file tên "${next}" trong thư mục này.`);
        return;
      }
      setSaveError(null);
      try {
        const saved = await saveCloudFile(file.id, { name: next });
        if (currentFile?.id === file.id) {
          setCurrentFile(saved);
          setFileName(saved.name);
          savedSnapshotRef.current = { ...savedSnapshotRef.current, name: saved.name };
        }
        cancelRename();
        await loadTree();
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [cancelRename, currentFile, filesInCurrent, loadTree, renameValue],
  );

  const handleDuplicateFile = useCallback(
    async (file: CloudFileMeta) => {
      setFileMenu(null);
      if (file.kind !== 'tex' && file.kind !== 'md') return;
      setSaveError(null);
      try {
        const doc = await getCloudFile(file.id);
        const { base, ext } = splitFileName(file.name);
        const name = nextAvailableName(`${base} copy`, ext, filesInCurrent.map((f) => f.name));
        await createCloudFile({
          rootKey: file.rootKey,
          folderId: file.folderId,
          name,
          source: file.source,
          content: doc.content ?? '',
        });
        setNotice(`Đã nhân bản ${file.name} → ${name}.`);
        await loadTree();
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [filesInCurrent, loadTree],
  );

  useEffect(() => {
    if (!fileMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.ws-file-menu')) return;
      setFileMenu(null);
    };
    const onViewportChange = () => setFileMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFileMenu(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onViewportChange, { capture: true });
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [fileMenu]);

  const handleUpload = useCallback(
    async (list: FileList | null) => {
      if (!list || list.length === 0) return;
      setSaveError(null);
      setBusy(true);
      try {
        for (const file of Array.from(list)) {
          await uploadCloudFile(file, {
            rootKey: effectiveRootKey,
            folderId: currentFolder?.id ?? null,
          });
        }
        setNotice(`Đã tải lên ${list.length} file.`);
        await loadTree();
      } catch (err) {
        setSaveError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [currentFolder, effectiveRootKey, loadTree],
  );

  const liveCurrentFileShare = useMemo(() => {
    if (!currentFile) return null;
    const live = files.find((f) => f.id === currentFile.id);
    return live ? live.share : currentFile.share ?? null;
  }, [currentFile, files]);

  const currentShare: { permission: 'view' | 'edit'; url: string } | null = useMemo(() => {
    const folderShare = currentFolder?.share ?? null;
    const chosen =
      shareTargetScope === 'folder' ? folderShare : liveCurrentFileShare ?? folderShare;
    if (!chosen) return null;
    return { permission: chosen.permission, url: `/s/${chosen.token}` };
  }, [liveCurrentFileShare, currentFolder, shareTargetScope]);

  useEffect(() => {
    if (currentShare) setSharePermission(currentShare.permission);
  }, [currentShare?.permission]);

  const handleCreateShare = useCallback(async () => {
    setSaveError(null);
    try {
      let token: string;
      if (shareTargetScope === 'folder' && currentFolder) {
        const result = await shareCloudFolder(currentFolder.id, sharePermission);
        token = result.token;
      } else if (currentFile) {
        const result = await shareCloudFile(currentFile.id, sharePermission);
        token = result.token;
      } else {
        setSaveError('Hãy mở hoặc lưu một tài liệu trước khi chia sẻ.');
        return;
      }
      const fullUrl = `${window.location.origin}/s/${token}`;
      await loadTree();
      try {
        await navigator.clipboard.writeText(fullUrl);
        setNotice(`Đã copy link chia sẻ: ${fullUrl}`);
      } catch {
        setSaveError(`Đã tạo link nhưng trình duyệt chặn tự copy. Copy tay link này: ${fullUrl}`);
      }
    } catch (err) {
      setSaveError(errorMessage(err));
    }
  }, [currentFile, currentFolder, loadTree, sharePermission, shareTargetScope]);

  const [exportingPdf, setExportingPdf] = useState(false);

  const handleExportPdf = useCallback(async () => {
    if (kind !== 'markdown') return;
    setExportingPdf(true);
    setSaveError(null);
    try {
      // Export what is on screen: persist first, like compile does.
      let target = currentFile;
      if (!target) {
        target = await createCloudFile({
          rootKey: effectiveRootKey,
          folderId: currentFolder?.id ?? null,
          name: fileName.trim() || 'note.md',
          source: 'markdown',
          content: source,
        });
      } else {
        target = await saveCloudFile(target.id, {
          name: fileName.trim() || target.name,
          content: source,
        });
      }
      setCurrentFile(target);
      setFileName(target.name);
      savedSnapshotRef.current = { name: target.name, source: target.content ?? source };
      const result = await exportMarkdownPdf(target.id);
      if (result.ok) {
        setNotice(
          result.pdfFile
            ? `Đã xuất ${result.pdfFile.name} cùng vị trí với ${target.name}.`
            : `Đã xuất PDF cho ${target.name}.`,
        );
      } else {
        setSaveError(result.error || 'Không xuất được PDF.');
      }
      await loadTree();
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setExportingPdf(false);
    }
  }, [kind, currentFile, currentFolder, effectiveRootKey, fileName, source, loadTree]);

  const handleRevokeShare = useCallback(async () => {
    const token = (shareTargetScope === 'folder' ? currentFolder?.share : liveCurrentFileShare ?? currentFolder?.share)?.token;
    if (!token) return;
    if (!window.confirm('Tắt chia sẻ? Link hiện tại sẽ ngừng hoạt động.')) return;
    setSaveError(null);
    try {
      await revokeCloudShare(token);
      await loadTree();
    } catch (err) {
      setSaveError(errorMessage(err));
    }
  }, [currentFolder, liveCurrentFileShare, loadTree, shareTargetScope]);

  const ctxValue = useMemo<WorkspaceContextValue>(
    () => ({
      kind,
      fileName,
      setFileName,
      source,
      setSource,
      currentFolder,
      currentFile,
      isProject,
      quotaGb,
      usedGb,
      saveError,
      savedAt,
      busy,
      isDirty,
      handleSave,
      latexEngine,
      setLatexEngine,
      compiling,
      compileResult,
      compilePdfUrl,
      handleCompile,
      shareOpen,
      setShareOpen,
      shareTargetScope,
      setShareTargetScope,
      sharePermission,
      setSharePermission,
      currentShare,
      handleCreateShare,
      handleRevokeShare,
      exportingPdf,
      handleExportPdf,
    }),
    [
      kind,
      fileName,
      source,
      currentFolder,
      currentFile,
      isProject,
      quotaGb,
      usedGb,
      saveError,
      savedAt,
      busy,
      isDirty,
      handleSave,
      latexEngine,
      setLatexEngine,
      compiling,
      compileResult,
      compilePdfUrl,
      handleCompile,
      shareOpen,
      shareTargetScope,
      sharePermission,
      currentShare,
      handleCreateShare,
      handleRevokeShare,
      exportingPdf,
      handleExportPdf,
    ],
  );

  const renderTreeBranch = (parentId: string | null, depth: number): ReactNode => {
    const children = childrenByParent.get(parentId) ?? [];
    if (children.length === 0) return null;
    return (
      <ul className="ws-tree-branch" style={{ paddingLeft: depth === 0 ? 0 : 14 }}>
        {children.map((folder) => (
          <li key={folder.id}>
            <div className={`ws-tree-node ${currentFolder?.id === folder.id ? 'is-current' : ''}`}>
              <button
                type="button"
                className="ws-tree-caret"
                aria-label={expanded.has(folder.id) ? 'Collapse' : 'Expand'}
                onClick={() =>
                  setExpanded((prev) => {
                    const next = new Set(prev);
                    if (next.has(folder.id)) next.delete(folder.id);
                    else next.add(folder.id);
                    return next;
                  })
                }
              >
                {expanded.has(folder.id) ? '▾' : '▸'}
              </button>
              <button
                type="button"
                className="ws-tree-name"
                onClick={() => navigateToFolder(folder)}
              >
                {folder.template === 'md-project' ? '🧩' : '📁'} {folder.name}
              </button>
              <button
                type="button"
                className="ws-tree-del"
                title="Delete folder"
                onClick={() => void handleDeleteFolder(folder)}
              >
                ✕
              </button>
            </div>
            {expanded.has(folder.id) && renderTreeBranch(folder.id, depth + 1)}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <WorkspaceContext.Provider value={ctxValue}>
      <main className={`ws-page ${sidebarOpen ? '' : 'ws-sidebar-collapsed'}`}>
        {saveError && (
          <div className="ws-error" role="alert">
            {saveError}
          </div>
        )}
        {notice && (
          <div className="ws-notice" role="status">
            {notice}
            <button type="button" className="ws-notice-x" aria-label="Dismiss" onClick={() => setNotice(null)}>
              ✕
            </button>
          </div>
        )}

        <div className="ws-body">
          {sidebarOpen && (
            <aside className="ws-sidebar" aria-label="Sidebar">
              <div className="ws-sidebar-heading">Tệp &amp; thư mục</div>
              <>
                <div className="ws-doc-status">
                  <span
                    className="ws-doc-status-name"
                    title={currentFile?.name || fileName || 'Chưa mở tài liệu'}
                  >
                    {currentFile?.name || fileName || 'Chưa mở tài liệu'}
                  </span>
                  <span className={`ws-dirty ${isDirty ? 'is-dirty' : ''}`} aria-live="polite">
                    {isDirty ? '● Chưa lưu' : savedAt ? `✓ Đã lưu ${savedAt}` : '✓ Sẵn sàng'}
                  </span>
                </div>

                <div className="ws-folder-link">
                  <div className="ws-folder-link-top">
                    <label className="ws-sidebar-label" htmlFor="ws-folder-link-input">Link project / thư mục</label>
                    <span className="ws-folder-path-pill" title={currentPath}>{currentPath}</span>
                  </div>
                  <div className="ws-folder-link-row">
                    <input
                      id="ws-folder-link-input"
                      className="ws-new-folder-input"
                      type="text"
                      value={folderLinkInput}
                      onChange={(e) => setFolderLinkInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleFolderLink();
                        }
                      }}
                      placeholder={currentPath === '/' ? '/project/con (hoặc dán link)' : currentPath}
                      aria-label="Folder link or path"
                    />
                    <button
                      type="button"
                      className="btn"
                      title="Copy link project"
                      onClick={() =>
                        void navigator.clipboard
                          ?.writeText(`${window.location.origin}${currentProjectLink}`)
                          .then(() => setNotice(`Đã copy link project: ${currentProjectLink}`))
                          .catch(() => undefined)
                      }
                    >
                      ⧉
                    </button>
                    <button type="button" className="btn" onClick={() => void handleFolderLink()}>
                      Mở
                    </button>
                  </div>
                  <p className="ws-folder-link-hint">
                    Chọn thư mục bên dưới để tự gán link project, hoặc nhập đường dẫn mới (chưa có sẽ tự tạo).
                  </p>
                </div>
                <button type="button" className="btn" onClick={() => uploadInputRef.current?.click()}>
                  ↑ Tải tài nguyên lên
                </button>
                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    void handleUpload(e.target.files);
                    e.target.value = '';
                  }}
                />

                <div className="ws-tree" aria-label="Folders">
                  <div className={`ws-tree-node ws-tree-root ${!currentFolder ? 'is-current' : ''}`}>
                    <span className="ws-tree-caret" aria-hidden="true">
                      ▾
                    </span>
                    <button type="button" className="ws-tree-name" onClick={() => navigateToFolder(null)}>
                      🗄 <strong>/ (root)</strong>
                    </button>
                  </div>
                  {renderTreeBranch(null, 0)}
                </div>

                <div className="ws-files-head">
                  <span>Tài nguyên trong thư mục này</span>
                  <button
                    type="button"
                    className="ws-files-add"
                    title={`Tạo file mới (${kind === 'latex' ? 'main.tex' : 'note.md'})`}
                    aria-label="Tạo file mới"
                    onClick={() => void handleCreateFile()}
                  >
                    ＋
                  </button>
                </div>
                <ul className="ws-files">
                  {filesInCurrent.filter(kindVisible).map((file) => (
                    <li
                      key={file.id}
                      className={`ws-file-row ${currentFile?.id === file.id ? 'is-current' : ''}`}
                      onContextMenu={(event) => openFileMenu(event, file)}
                    >
                      {renamingId === file.id ? (
                        <input
                          className="ws-file-rename"
                          value={renameValue}
                          autoFocus
                          aria-label={`Đổi tên ${file.name}`}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={() => {
                            if (renameCancelRef.current) {
                              cancelRename();
                              return;
                            }
                            void commitRename(file);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              renameCancelRef.current = true;
                              e.currentTarget.blur();
                            }
                          }}
                        />
                      ) : (
                        <>
                          <button
                            type="button"
                            className="ws-file-open"
                            onClick={() => void openFile(file)}
                          >
                            {file.kind === 'image' ? '🖼️' : file.kind === 'tex' ? '📄' : '📝'} {file.name}
                          </button>
                          <button
                            type="button"
                            className="ws-file-del"
                            title="Delete file"
                            onClick={() => void handleDeleteFile(file)}
                          >
                            ✕
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                  {filesInCurrent.filter((f) => !kindVisible(f)).map((file) => (
                    <li
                      key={file.id}
                      className="ws-file-row"
                      onContextMenu={(event) => openFileMenu(event, file)}
                    >
                      {renamingId === file.id ? (
                        <input
                          className="ws-file-rename"
                          value={renameValue}
                          autoFocus
                          aria-label={`Đổi tên ${file.name}`}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={() => {
                            if (renameCancelRef.current) {
                              cancelRename();
                              return;
                            }
                            void commitRename(file);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              renameCancelRef.current = true;
                              e.currentTarget.blur();
                            }
                          }}
                        />
                      ) : (
                        <a className="ws-file-open" href={cloudRawUrl(file.id)} target="_blank" rel="noreferrer">
                          {file.kind === 'image' ? '🖼️' : '📦'} {file.name}
                        </a>
                      )}
                      <button
                        type="button"
                        className="ws-file-copy"
                        title={
                          kind === 'latex'
                            ? file.kind === 'image'
                              ? 'Copy \\includegraphics{...}'
                              : file.kind === 'tex'
                                ? 'Copy \\input{...}'
                                : 'Copy tên file'
                            : 'Copy URL (dùng ![](url) trong Markdown)'
                        }
                        onClick={() => {
                          const textToCopy =
                            kind === 'latex'
                              ? file.kind === 'image'
                                ? `\\includegraphics[width=0.8\\linewidth]{${file.name}}`
                                : file.kind === 'tex'
                                  ? `\\input{${file.name}}`
                                  : file.name
                              : `${window.location.origin}${cloudRawUrl(file.id)}`;
                          const okMsg =
                            kind === 'latex'
                              ? `Đã copy lệnh nhúng cho ${file.name}.`
                              : `Đã copy URL của ${file.name}.`;
                          void navigator.clipboard
                            ?.writeText(textToCopy)
                            .then(() => setNotice(okMsg))
                            .catch(() => undefined);
                        }}
                      >
                        ⧉
                      </button>
                      <button
                        type="button"
                        className="ws-file-del"
                        title="Delete file"
                        onClick={() => void handleDeleteFile(file)}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                  {filesInCurrent.length === 0 && <li className="ws-files-empty">Chưa có file nào ở đây.</li>}
                </ul>

                {fileMenu && (
                  <div
                    className="ws-file-menu"
                    role="menu"
                    aria-label={`Tuỳ chọn cho ${fileMenu.file.name}`}
                    style={{
                      left: Math.min(fileMenu.x, Math.max(8, window.innerWidth - 208)),
                      top: Math.min(fileMenu.y, Math.max(8, window.innerHeight - 190)),
                    }}
                  >
                    <div className="ws-file-menu-title" title={fileMenu.file.name}>
                      {fileMenu.file.name}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => startRename(fileMenu.file)}
                    >
                      ✎ Đổi tên
                    </button>
                    {(fileMenu.file.kind === 'tex' || fileMenu.file.kind === 'md') && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleDuplicateFile(fileMenu.file)}
                      >
                        ⧉ Nhân bản
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = fileMenu.file;
                        setFileMenu(null);
                        void navigator.clipboard
                          ?.writeText(`${window.location.origin}${cloudRawUrl(target.id)}`)
                          .then(() => setNotice(`Đã copy URL của ${target.name}.`))
                          .catch(() => undefined);
                      }}
                    >
                      🔗 Copy URL
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="is-danger"
                      onClick={() => {
                        const target = fileMenu.file;
                        setFileMenu(null);
                        void handleDeleteFile(target);
                      }}
                    >
                      🗑 Xóa
                    </button>
                  </div>
                )}

                <p className="ws-quota-mini">
                  {usedGb.toFixed(2)} GB / {quotaGb.toFixed(2)} GB
                </p>
              </>
            </aside>
          )}

          <button
            type="button"
            className="ws-sidebar-toggle"
            aria-label={sidebarOpen ? 'Ẩn thanh bên' : 'Hiện thanh bên'}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? 'Ẩn thanh bên' : 'Hiện thanh bên'}
          >
            {sidebarOpen ? '‹' : '›'}
          </button>

          <div className="ws-main">{children}</div>
        </div>

        {saveAsModal && (
          <div
            className="ws-saveas-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSaveAsModal(null);
            }}
          >
            <div className="ws-saveas-modal" role="dialog" aria-modal="true" aria-label="Đặt tên file">
              <h2 className="ws-saveas-title">
                {saveAsModal.mode === 'new-file' ? 'Tạo file mới' : 'Lưu file mới'}
              </h2>
              <p className="ws-saveas-dest">
                Thư mục: <code>{currentPath}</code>
              </p>
              <label className="ws-saveas-field">
                <span>Tên file ({meta.ext})</span>
                <input
                  ref={saveAsInputRef}
                  type="text"
                  className="ws-saveas-input"
                  value={saveAsModal.name}
                  onChange={(e) =>
                    setSaveAsModal((prev) => (prev ? { ...prev, name: e.target.value, error: null } : null))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleConfirmSaveAs();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setSaveAsModal(null);
                    }
                  }}
                  placeholder={kind === 'latex' ? 'main.tex' : 'note.md'}
                />
              </label>
              {saveAsModal.error && (
                <p className="ws-saveas-error" role="alert">
                  {saveAsModal.error}
                </p>
              )}
              <div className="ws-saveas-actions">
                <button type="button" className="btn" onClick={() => setSaveAsModal(null)}>
                  Huỷ
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void handleConfirmSaveAs()}
                >
                  {saveAsModal.mode === 'new-file' ? 'Tạo file' : 'Lưu'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </WorkspaceContext.Provider>
  );
}
