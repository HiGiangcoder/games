import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { createGameStorage } from '@/lib/storage';
import { BackendRequestError } from '@/lib/backend';
import {
  buildCloudFolderPath,
  cloudRootMountPath,
  createCloudFile,
  createCloudFolder,
  defaultCloudRootKey,
  deleteCloudFile,
  deleteCloudFolder,
  emptyCloudTrash,
  getCloudFile,
  getCloudRoots,
  getCloudShare,
  getCloudTrash,
  getCloudTree,
  isDefaultCloudRoot,
  parseCloudPathInput,
  restoreCloudTrashItem,
  revokeCloudShare,
  saveCloudFile,
  saveSharedContent,
  shareCloudFile,
  shareCloudFolder,
  uploadCloudFile,
  cloudRawUrl,
  compileCloudFile,
  compileSharedFile,
  exportMarkdownPdf,
  fetchCachedCloudPdfObjectUrl,
  fetchCachedSharePdfObjectUrl,
  fetchCloudPdfObjectUrl,
  fetchSharedTextContent,
  fetchSharePdfObjectUrl,
  type LatexEngine,
  type LatexCompileResult,
  type CloudFileDoc,
  type CloudFileMeta,
  type CloudFolderMeta,
  type CloudRoot,
  type CloudTrashPayload,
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
  isSharedMode: boolean;
  sharedPermission: 'view' | 'edit' | null;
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
    isSharedMode,
    sharedPermission,
  } = useWorkspaceCtx();

  const saveDisabled = busy || (isSharedMode && sharedPermission !== 'edit');
  const compileDisabled = compiling || busy || (isSharedMode && sharedPermission !== 'edit');

  return (
    <div className="ws-preview-actions">
      <span className={`ws-dirty ws-dirty-inline ${isDirty ? 'is-dirty' : ''}`} aria-live="polite">
        {isDirty ? '● Chưa lưu' : '✓ Đã lưu'}
      </span>
      <button type="button" className="btn ws-action-btn" disabled={saveDisabled} onClick={() => void handleSave()} title="Lưu (Ctrl/Cmd+S)">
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
      {kind === 'markdown' && !isSharedMode && (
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
            disabled={compileDisabled}
            onClick={() => void handleCompile()}
            title="Biên dịch (Ctrl/Cmd+Enter)"
          >
            {compiling ? 'Đang biên dịch…' : '▶ Compile'}
          </button>
        </>
      )}
      {!isSharedMode && (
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
              {sharePermission === 'edit' && currentFolder && shareTargetScope === 'folder' && (
                <p className="ws-share-auto-note">
                  Tự động chọn project: <strong>{currentFolder.name}</strong>
                </p>
              )}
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
      )}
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

const SIDEBAR_WIDTH_DEFAULT = 260;
const SIDEBAR_WIDTH_MIN = 180;
const SIDEBAR_WIDTH_MAX = 520;

function clampSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return SIDEBAR_WIDTH_DEFAULT;
  return Math.round(Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, value)));
}

function fileIcon(file: CloudFileMeta): string {
  if (file.kind === 'tex') return '📄';
  if (file.kind === 'md') return '📝';
  if (file.kind === 'image') return '🖼️';
  if (file.name.toLowerCase().endsWith('.pdf')) return '📕';
  return '📦';
}

function fileSortGroup(file: CloudFileMeta, kindVisible: (f: CloudFileMeta) => boolean): number {
  if (kindVisible(file)) return 0;
  if (file.name.toLowerCase().endsWith('.pdf')) return 1;
  if (file.kind === 'image') return 2;
  return 3;
}

type ResourceMenuState =
  | { kind: 'file'; file: CloudFileMeta; x: number; y: number }
  | { kind: 'folder'; folder: CloudFolderMeta | null; rootKey: string; x: number; y: number };

interface SharedSessionState {
  token: string;
  permission: 'view' | 'edit';
  rootFolderId: string | null;
  title: string;
}

interface WorkspaceShellProps {
  kind: WorkspaceKind;
  /**
   * Path-derived ids handled by the outer page:
   *  - latex: routeFolderId = folder project đang mở
   *  - markdown: routeFolderId = project folder; routeFileId = file đơn (mode file)
   */
  routeFolderId?: string | null;
  routeFileId?: string | null;
  routeShareToken?: string | null;
  routeRootKey?: string | null;
  children: ReactNode;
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

export default function WorkspaceShell({
  kind,
  routeFolderId = null,
  routeFileId = null,
  routeShareToken = null,
  routeRootKey = null,
  children,
}: WorkspaceShellProps) {
  const navigate = useNavigate();
  const meta = KIND_META[kind];

  const [roots, setRoots] = useState<CloudRoot[]>([]);
  const [nodes, setNodes] = useState<CloudFolderMeta[]>([]);
  const [files, setFiles] = useState<CloudFileMeta[]>([]);
  const [quotaGb, setQuotaGb] = useState(0);
  const [usedGb, setUsedGb] = useState(0);
  const [trashCount, setTrashCount] = useState(0);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashData, setTrashData] = useState<CloudTrashPayload | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);
  const [sharedSession, setSharedSession] = useState<SharedSessionState | null>(null);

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
  const [sharePermission, setSharePermissionState] = useState<'view' | 'edit'>('view');
  const [folderLinkInput, setFolderLinkInput] = useState('');
  const [pathBarOpen, setPathBarOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [expandedRoots, setExpandedRoots] = useState<Set<string>>(() => new Set(['home']));
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    clampSidebarWidth(workspaceStorage.get<number>('sidebar:width', SIDEBAR_WIDTH_DEFAULT)),
  );
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [resourceMenu, setResourceMenu] = useState<ResourceMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const renameCancelRef = useRef(false);
  const [saveAsModal, setSaveAsModal] = useState<{
    mode: 'save' | 'new-file' | 'new-folder' | 'compile' | 'export-pdf';
    name: string;
    targetRootKey: string;
    targetFolderId: string | null;
    error: string | null;
  } | null>(null);
  const saveAsInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<{ rootKey: string; folderId: string | null } | null>(null);
  const pdfLoadSeqRef = useRef(0);
  const savedSnapshotRef = useRef<{ name: string; source: string }>({
    name: defaultFileName,
    source: defaultScaffold,
  });
  const lastOpenedRouteKeyRef = useRef<string | null>(null);
  const sharedRootLoadedRef = useRef<string | null>(null);

  useEffect(() => {
    if (resizingSidebar) return;
    workspaceStorage.set('sidebar:width', sidebarWidth);
  }, [sidebarWidth, resizingSidebar]);

  const updateSidebarWidthFromClientX = useCallback((clientX: number) => {
    const el = bodyRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setSidebarWidth(clampSidebarWidth(clientX - rect.left));
  }, []);

  const handleSidebarResizeStart = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setResizingSidebar(true);
      updateSidebarWidthFromClientX(event.clientX);
    },
    [updateSidebarWidthFromClientX],
  );

  const handleSidebarResizeMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!resizingSidebar) return;
      updateSidebarWidthFromClientX(event.clientX);
    },
    [resizingSidebar, updateSidebarWidthFromClientX],
  );

  const handleSidebarResizeEnd = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!resizingSidebar) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setResizingSidebar(false);
    },
    [resizingSidebar],
  );

  const handleSidebarResizeKey = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 12;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setSidebarWidth((w) => clampSidebarWidth(w - step));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setSidebarWidth((w) => clampSidebarWidth(w + step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSidebarWidth(SIDEBAR_WIDTH_DEFAULT);
    }
  }, []);

  const loadTree = useCallback(async () => {
    if (routeShareToken) {
      const payload = await getCloudShare(routeShareToken);
      if ('folder' in payload && payload.folder) {
        const rootFolderId = payload.folder.meta.id;
        const mappedFolders: CloudFolderMeta[] = payload.folder.folders.map((f) => ({
          id: f.id,
          rootKey: 'shared',
          parentId: f.id === rootFolderId ? null : f.parentId,
          name: f.name,
          template: f.template ?? null,
          createdAt: f.id === rootFolderId ? payload.folder.meta.createdAt : '',
          share: null,
        }));
        const mappedFiles: CloudFileMeta[] = payload.folder.files.map((f) => ({
          ...f,
          rootKey: 'shared',
        }));
        setRoots([{ key: 'shared', label: payload.folder.meta.name }]);
        setActiveRootKey('shared');
        setNodes(mappedFolders);
        setFiles(mappedFiles);
        setQuotaGb(0);
        setUsedGb(0);
        setSharedSession({
          token: routeShareToken,
          permission: payload.permission,
          rootFolderId,
          title: payload.folder.meta.name,
        });
        if (sharedRootLoadedRef.current !== routeShareToken) {
          sharedRootLoadedRef.current = routeShareToken;
          setExpanded((prev) => {
            const next = new Set(prev);
            for (const f of mappedFolders) next.add(f.id);
            return next;
          });
        }
      } else if ('file' in payload && payload.file) {
        setRoots([{ key: 'shared', label: payload.file.name }]);
        setActiveRootKey('shared');
        setNodes([]);
        setFiles([{ ...payload.file, rootKey: 'shared' }]);
        setQuotaGb(0);
        setUsedGb(0);
        setSharedSession({
          token: routeShareToken,
          permission: payload.permission,
          rootFolderId: null,
          title: payload.file.name,
        });
      }
      setTreeLoaded(true);
      return;
    }

    sharedRootLoadedRef.current = null;
    setSharedSession(null);
    const [tree, rootList] = await Promise.all([getCloudTree(), getCloudRoots()]);
    setRoots(rootList);
    if (tree) {
      setNodes(tree.folders);
      setFiles(tree.files);
      setQuotaGb(tree.quotaGb);
      setUsedGb(tree.usedGb);
      if (typeof tree.trashCount === 'number') setTrashCount(tree.trashCount);
      if (rootList.length > 0) {
        setActiveRootKey((prev) =>
          prev && rootList.some((r) => r.key === prev) ? prev : rootList[0].key,
        );
      }
    }
    setTreeLoaded(true);
  }, [routeShareToken]);

  useEffect(() => {
    setTreeLoaded(false);
    lastOpenedRouteKeyRef.current = null;
    void loadTree().catch((err) => {
      setSaveError(errorMessage(err));
      setTreeLoaded(true);
    });
  }, [loadTree]);

  const loadCachedPreview = useCallback(
    async (doc: CloudFileDoc, engineOverride?: LatexEngine) => {
      if (kind !== 'latex' || doc.kind !== 'tex') return;
      const seq = ++pdfLoadSeqRef.current;
      const engineToUse = engineOverride ?? latexEngine;
      try {
        const url = sharedSession
          ? await fetchCachedSharePdfObjectUrl(
              sharedSession.token,
              doc.id,
              engineToUse,
              doc.updatedAt,
            )
          : await fetchCachedCloudPdfObjectUrl(doc.id, engineToUse, doc.updatedAt);
        if (seq !== pdfLoadSeqRef.current) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        setCompilePdfUrl(url);
      } catch {
        if (seq === pdfLoadSeqRef.current) setCompilePdfUrl(null);
      }
    },
    [kind, latexEngine, setCompilePdfUrl, sharedSession],
  );

  // Initial open from route / persisted default (runs once per route change after
  // the tree first loads; never re-runs when compile/upload/create/delete changes
  // files.length, so unsaved edits and the active file are never clobbered).
  useEffect(() => {
    if (!treeLoaded) return;
    const routeKey = `${kind}:${routeShareToken ?? ''}:${routeFolderId ?? ''}:${routeFileId ?? ''}`;
    if (lastOpenedRouteKeyRef.current === routeKey) return;
    lastOpenedRouteKeyRef.current = routeKey;

    let cancelled = false;
    const resetToScaffold = (name: string, nextSource: string) => {
      pdfLoadSeqRef.current += 1;
      setCurrentFile(null);
      setFileName(name);
      setSource(nextSource);
      savedSnapshotRef.current = { name, source: nextSource };
      setCompilePdfUrl(null);
      setCompileResult(null);
    };

    const openDoc = async (fileId: string) => {
      let doc: CloudFileDoc | null = null;
      if (routeShareToken) {
        const metaMatch = files.find((f) => f.id === fileId);
        if (metaMatch && (metaMatch.kind === 'tex' || metaMatch.kind === 'md')) {
          const text = await fetchSharedTextContent(routeShareToken, fileId).catch(() => null);
          if (text != null) doc = { ...metaMatch, content: text };
        }
      } else {
        doc = await getCloudFile(fileId).catch(() => null);
      }
      if (cancelled || !doc) return;
      setCurrentFile(doc);
      setFileName(doc.name);
      setSource(doc.content ?? '');
      savedSnapshotRef.current = { name: doc.name, source: doc.content ?? '' };
      setCompilePdfUrl(null);
      setCompileResult(null);
      if (kind === 'latex' && doc.kind === 'tex') {
        void loadCachedPreview(doc);
      }
    };

    if (routeShareToken) {
      if (routeFileId) {
        void openDoc(routeFileId);
      } else if (sharedSession?.rootFolderId) {
        const preferred = kind === 'latex' ? 'main.tex' : 'main.md';
        const targetKind = kind === 'latex' ? 'tex' : 'md';
        const file =
          files.find((f) => f.name.toLowerCase() === preferred) ??
          files.find((f) => f.kind === targetKind);
        if (file) void openDoc(file.id);
        else resetToScaffold(preferred, defaultScaffold);
      } else if (files[0] && (files[0].kind === 'tex' || files[0].kind === 'md')) {
        void openDoc(files[0].id);
      }
      return () => {
        cancelled = true;
      };
    }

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
        const lastTex = workspaceStorage.get<string | null>('latex:lastFileId', null);
        const lastTexFile = lastTex ? files.find((f) => f.id === lastTex && f.kind === 'tex') : null;
        if (lastTexFile) void openDoc(lastTexFile.id);
        else resetToScaffold('main.tex', TEX_SCAFFOLD);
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
  }, [treeLoaded, kind, routeFolderId, routeFileId, routeShareToken]);

  // Persist "default link" targets + folder root context.
  useEffect(() => {
    if (routeShareToken) return;
    if (currentFile && kind === 'markdown' && !routeFolderId) {
      workspaceStorage.set('markdown:lastFileId', currentFile.id);
    }
    if (currentFile && kind === 'latex' && !routeFolderId) {
      workspaceStorage.set('latex:lastFileId', currentFile.id);
    }
    if (kind === 'latex' && routeFolderId) {
      workspaceStorage.set('latex:lastFolderId', routeFolderId);
    }
  }, [currentFile, kind, routeFolderId, routeShareToken]);

  const folderById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const currentFolder: CloudFolderMeta | null = useMemo(() => {
    if (sharedSession?.rootFolderId) {
      return folderById.get(sharedSession.rootFolderId) ?? null;
    }
    const id = routeFolderId ?? currentFile?.folderId;
    if (!id) return null;
    return folderById.get(id) ?? null;
  }, [folderById, routeFolderId, currentFile?.folderId, sharedSession?.rootFolderId]);

  const setSharePermission = useCallback(
    (perm: 'view' | 'edit') => {
      setSharePermissionState(perm);
      if (perm === 'edit' && currentFolder) {
        setShareTargetScope('folder');
      }
    },
    [currentFolder],
  );

  const defaultRootKey = useMemo(() => defaultCloudRootKey(roots), [roots]);

  useEffect(() => {
    if (sharedSession || roots.length === 0) return;
    if (routeRootKey) {
      const target =
        routeRootKey.toLowerCase() === 'root'
          ? defaultRootKey
          : roots.find((r) => r.key.toLowerCase() === routeRootKey.toLowerCase())?.key ??
            defaultRootKey;
      setActiveRootKey(target);
      setExpandedRoots((prev) => new Set(prev).add(target));
    } else if (!routeFolderId && !routeFileId) {
      setActiveRootKey(defaultRootKey);
    }
  }, [routeRootKey, routeFolderId, routeFileId, roots, defaultRootKey, sharedSession]);

  const effectiveRootKey =
    currentFolder?.rootKey ?? currentFile?.rootKey ?? activeRootKey ?? defaultRootKey;

  useEffect(() => {
    if (sharedSession) return;
    setExpandedRoots((prev) => {
      if (prev.has(defaultRootKey) && prev.has(effectiveRootKey)) return prev;
      const next = new Set(prev);
      next.add(defaultRootKey);
      next.add(effectiveRootKey);
      return next;
    });
  }, [defaultRootKey, effectiveRootKey, sharedSession]);

  const currentPath = useMemo(
    () => buildCloudFolderPath(folderById, currentFolder?.id ?? null, effectiveRootKey, roots),
    [folderById, currentFolder?.id, effectiveRootKey, roots],
  );
  const currentProjectLink = useMemo(() => {
    if (currentFolder) return `${meta.projectRoute}/${currentFolder.id}`;
    return isDefaultCloudRoot(effectiveRootKey, roots)
      ? meta.fileRoute
      : `${meta.fileRoute}?root=${encodeURIComponent(effectiveRootKey)}`;
  }, [currentFolder, effectiveRootKey, meta.fileRoute, meta.projectRoute, roots]);

  // Automatically sync the path input box and expand ancestor folders when selecting a folder.
  useEffect(() => {
    setFolderLinkInput(currentPath);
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
  }, [currentPath, currentFolder, folderById]);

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

  const childrenByRootParent = useMemo(() => {
    const map = new Map<string, CloudFolderMeta[]>();
    for (const n of nodes) {
      const key = `${n.rootKey}:${n.parentId ?? ''}`;
      const list = map.get(key);
      if (list) list.push(n);
      else map.set(key, [n]);
    }
    return map;
  }, [nodes]);

  const filesByRootFolder = useMemo(() => {
    const map = new Map<string, CloudFileMeta[]>();
    for (const f of files) {
      const key = `${f.rootKey}:${f.folderId ?? ''}`;
      const list = map.get(key);
      if (list) list.push(f);
      else map.set(key, [f]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        const ga = fileSortGroup(a, kindVisible);
        const gb = fileSortGroup(b, kindVisible);
        if (ga !== gb) return ga - gb;
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });
    }
    return map;
  }, [files, kindVisible]);

  const filesInCurrent = useMemo(
    () => filesByRootFolder.get(`${effectiveRootKey}:${currentFolder?.id ?? ''}`) ?? [],
    [filesByRootFolder, effectiveRootKey, currentFolder?.id],
  );

  const navigateToFolder = useCallback(
    (folder: CloudFolderMeta | null, targetRootKey?: string) => {
      if (sharedSession) return;
      if (folder) {
        setActiveRootKey(folder.rootKey);
        if (kind === 'latex') navigate(`/latex/${folder.id}`);
        else navigate(`/markdown/p/${folder.id}`);
        return;
      }
      const rk = targetRootKey ?? defaultRootKey;
      setActiveRootKey(rk);
      if (isDefaultCloudRoot(rk, roots)) {
        navigate(meta.fileRoute);
      } else {
        navigate(`${meta.fileRoute}?root=${encodeURIComponent(rk)}`);
      }
    },
    [defaultRootKey, kind, meta.fileRoute, navigate, roots, sharedSession],
  );

  const handleFolderLink = useCallback(async () => {
    const raw = folderLinkInput.trim();
    if (!raw) {
      navigateToFolder(null, defaultRootKey);
      setPathBarOpen(false);
      return;
    }
    setSaveError(null);
    try {
      const shareMatch = raw.match(/\/s\/([A-Za-z0-9_-]+)/);
      if (shareMatch?.[1]) {
        const route = kind === 'latex' ? '/latex' : '/markdown';
        navigate(`${route}?share=${encodeURIComponent(shareMatch[1])}`);
        setPathBarOpen(false);
        return;
      }
      const latexMatch = raw.match(/\/latex\/([A-Za-z0-9_-]+)/);
      const mdProjectMatch = raw.match(/\/markdown\/p\/([A-Za-z0-9_-]+)/);
      const mdFileMatch = raw.match(/\/markdown\/(?!p\/)([A-Za-z0-9_-]+)/);
      const idMatch = raw.match(/\b(cfld_[A-Za-z0-9_-]+)\b/);
      const folderId = latexMatch?.[1] ?? mdProjectMatch?.[1] ?? idMatch?.[1] ?? null;
      if (folderId) {
        if (kind === 'latex') navigate(`/latex/${folderId}`);
        else navigate(`/markdown/p/${folderId}`);
        setPathBarOpen(false);
        return;
      }
      if (mdFileMatch?.[1]) {
        navigate(`/markdown/${mdFileMatch[1]}`);
        setPathBarOpen(false);
        return;
      }
      const rootParamMatch = raw.match(/[?&]root=([^&#]+)/i);
      if (rootParamMatch?.[1] && /\/(latex|markdown)\b/i.test(raw)) {
        const parsedRoot = decodeURIComponent(rootParamMatch[1]);
        navigateToFolder(null, parsedRoot === 'root' ? defaultRootKey : parsedRoot);
        setPathBarOpen(false);
        return;
      }

      const { rootKey, pathParts } = parseCloudPathInput(raw, roots, effectiveRootKey);
      if (pathParts.length === 0) {
        navigateToFolder(null, rootKey);
        setPathBarOpen(false);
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
      setPathBarOpen(false);
    } catch (err) {
      setSaveError(errorMessage(err));
    }
  }, [
    folderLinkInput,
    navigateToFolder,
    defaultRootKey,
    kind,
    navigate,
    effectiveRootKey,
    roots,
    nodes,
    loadTree,
  ]);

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
      if (sharedSession) {
        const route = kind === 'latex' ? '/latex' : '/markdown';
        navigate(
          `${route}?share=${encodeURIComponent(sharedSession.token)}&file=${encodeURIComponent(doc.id)}`,
          { replace },
        );
        return;
      }
      if (kind === 'markdown') {
        if (doc.folderId) {
          navigate(`/markdown/p/${doc.folderId}?file=${encodeURIComponent(doc.id)}`, { replace });
        } else {
          navigate(`/markdown/${doc.id}`, { replace });
        }
      } else if (doc.folderId) {
        navigate(`/latex/${doc.folderId}?file=${encodeURIComponent(doc.id)}`, { replace });
      } else {
        navigate(`/latex?file=${encodeURIComponent(doc.id)}`, { replace });
      }
    },
    [kind, navigate, sharedSession],
  );

  const runSaveWithName = useCallback(
    async (explicitName?: string): Promise<CloudFileDoc | null> => {
      setBusy(true);
      setSaveError(null);
      setSavedAt(null);
      try {
        if (sharedSession) {
          if (sharedSession.permission !== 'edit' || !currentFile) {
            throw new Error('Link chia sẻ này chỉ cho phép xem.');
          }
          await saveSharedContent(sharedSession.token, currentFile.id, source);
          const updated: CloudFileDoc = {
            ...currentFile,
            content: source,
            updatedAt: new Date().toISOString(),
          };
          setCurrentFile(updated);
          savedSnapshotRef.current = { name: updated.name, source };
          setSavedAt(new Date().toLocaleTimeString());
          return updated;
        }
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
      sharedSession,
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
    if (!currentFile && !sharedSession) {
      setSaveAsModal({
        mode: 'save',
        name: suggestNewFileName(),
        targetRootKey: effectiveRootKey,
        targetFolderId: currentFolder?.id ?? null,
        error: null,
      });
      return;
    }
    await runSaveWithName();
  }, [currentFile, currentFolder?.id, effectiveRootKey, runSaveWithName, sharedSession, suggestNewFileName]);

  const setLatexEngine = useCallback(
    (engine: LatexEngine) => {
      setLatexEngineState(engine);
      workspaceStorage.set('latex:engine', engine);
      setCompileResult(null);
      if (currentFile?.kind === 'tex') {
        void loadCachedPreview(currentFile, engine);
      } else {
        setCompilePdfUrl(null);
      }
    },
    [currentFile, loadCachedPreview, setCompilePdfUrl],
  );

  const handleCompile = useCallback(async () => {
    if (kind !== 'latex') return;
    setCompiling(true);
    setSaveError(null);
    setCompileResult(null);
    pdfLoadSeqRef.current += 1;
    setCompilePdfUrl(null);
    try {
      if (sharedSession) {
        if (sharedSession.permission !== 'edit' || !currentFile) {
          throw new Error('Link chia sẻ này chỉ cho phép xem.');
        }
        await saveSharedContent(sharedSession.token, currentFile.id, source);
        const now = new Date().toISOString();
        const savedDoc: CloudFileDoc = { ...currentFile, content: source, updatedAt: now };
        setCurrentFile(savedDoc);
        savedSnapshotRef.current = { name: savedDoc.name, source };
        const result = await compileSharedFile(sharedSession.token, currentFile.id, latexEngine);
        setCompileResult(result);
        if (result.ok) {
          if (result.pdfFile) {
            setNotice(`Đã biên dịch và lưu ${result.pdfFile.name} cùng thư mục với ${savedDoc.name}.`);
          }
          const objectUrl = await fetchSharePdfObjectUrl(
            sharedSession.token,
            savedDoc.id,
            latexEngine,
          );
          setCompilePdfUrl(objectUrl);
          setSavedAt(new Date().toLocaleTimeString());
        }
        await loadTree();
        return;
      }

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
      navigateToSavedDoc(target, true);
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
    navigateToSavedDoc,
    setCompilePdfUrl,
    sharedSession,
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
      pdfLoadSeqRef.current += 1;
      setCompilePdfUrl(null);
      try {
        let doc: CloudFileDoc;
        if (sharedSession) {
          const text = await fetchSharedTextContent(sharedSession.token, file.id);
          doc = { ...file, content: text };
        } else {
          doc = await getCloudFile(file.id);
        }
        setCurrentFile(doc);
        setFileName(doc.name);
        setSource(doc.content ?? '');
        savedSnapshotRef.current = { name: doc.name, source: doc.content ?? '' };
        navigateToSavedDoc(doc, false);
        if (kind === 'latex' && doc.kind === 'tex') {
          void loadCachedPreview(doc);
        }
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [kind, loadCachedPreview, navigateToSavedDoc, setCompilePdfUrl, sharedSession],
  );

  const openNewFileModal = useCallback(
    (targetFolderId?: string | null, targetRootKey?: string) => {
      if (sharedSession) return;
      const folderId = targetFolderId !== undefined ? targetFolderId : currentFolder?.id ?? null;
      const rootKey =
        targetRootKey ??
        (folderId ? folderById.get(folderId)?.rootKey : undefined) ??
        effectiveRootKey;
      const existing = filesByRootFolder.get(`${rootKey}:${folderId ?? ''}`) ?? [];
      const ext = kind === 'latex' ? '.tex' : '.md';
      const base = kind === 'latex' ? 'main' : folderId ? 'main' : 'note';
      setSaveError(null);
      setSaveAsModal({
        mode: 'new-file',
        name: nextAvailableName(
          base,
          ext,
          existing.map((f) => f.name),
        ),
        targetRootKey: rootKey,
        targetFolderId: folderId,
        error: null,
      });
    },
    [currentFolder?.id, effectiveRootKey, filesByRootFolder, folderById, kind, sharedSession],
  );

  const openNewFolderModal = useCallback(
    (targetFolderId?: string | null, targetRootKey?: string) => {
      if (sharedSession) return;
      const folderId = targetFolderId !== undefined ? targetFolderId : currentFolder?.id ?? null;
      const rootKey =
        targetRootKey ??
        (folderId ? folderById.get(folderId)?.rootKey : undefined) ??
        effectiveRootKey;
      const siblings = childrenByRootParent.get(`${rootKey}:${folderId ?? ''}`) ?? [];
      setSaveError(null);
      setSaveAsModal({
        mode: 'new-folder',
        name: nextAvailableName(
          'folder',
          '',
          siblings.map((f) => f.name),
        ),
        targetRootKey: rootKey,
        targetFolderId: folderId,
        error: null,
      });
    },
    [childrenByRootParent, currentFolder?.id, effectiveRootKey, folderById, sharedSession],
  );

  const handleConfirmSaveAs = useCallback(async () => {
    if (!saveAsModal) return;
    const raw = saveAsModal.name.trim();
    if (!raw) {
      setSaveAsModal((prev) =>
        prev
          ? {
              ...prev,
              error: prev.mode === 'new-folder' ? 'Hãy nhập tên thư mục.' : 'Hãy nhập tên file.',
            }
          : null,
      );
      return;
    }

    const mode = saveAsModal.mode;
    const targetFolderId = saveAsModal.targetFolderId;
    const targetRootKey = saveAsModal.targetRootKey;

    if (mode === 'new-folder') {
      const siblings = childrenByRootParent.get(`${targetRootKey}:${targetFolderId ?? ''}`) ?? [];
      const clash = siblings.some((f) => f.name.toLowerCase() === raw.toLowerCase());
      if (clash) {
        setSaveAsModal((prev) =>
          prev
            ? {
                ...prev,
                error: `Đã có thư mục "${raw}" trong ${buildCloudFolderPath(folderById, targetFolderId, targetRootKey, roots)}.`,
              }
            : null,
        );
        return;
      }
      setSaveAsModal(null);
      setBusy(true);
      setSaveError(null);
      try {
        await createCloudFolder({
          rootKey: targetRootKey,
          parentId: targetFolderId,
          name: raw,
          template: null,
        });
        if (targetFolderId) {
          setExpanded((prev) => {
            const next = new Set(prev);
            next.add(targetFolderId);
            return next;
          });
        } else {
          setExpandedRoots((prev) => new Set(prev).add(targetRootKey));
        }
        await loadTree();
      } catch (err) {
        setSaveError(errorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    const ext = meta.ext;
    const finalName = raw.toLowerCase().endsWith(ext) ? raw : `${raw}${ext}`;
    const destFiles = filesByRootFolder.get(`${targetRootKey}:${targetFolderId ?? ''}`) ?? [];
    const clash = destFiles.some((f) => f.name.toLowerCase() === finalName.toLowerCase());
    if (clash) {
      setSaveAsModal((prev) =>
        prev
          ? {
              ...prev,
              error: `Đã có file "${finalName}" trong ${buildCloudFolderPath(folderById, targetFolderId, targetRootKey, roots)}.`,
            }
          : null,
      );
      return;
    }
    setSaveAsModal(null);
    if (mode === 'new-file') {
      setBusy(true);
      setSaveError(null);
      try {
        const doc = await createCloudFile({
          rootKey: targetRootKey,
          folderId: targetFolderId,
          name: finalName,
          source: kind,
          content: meta.scaffold,
        });
        if (targetFolderId) {
          setExpanded((prev) => {
            const next = new Set(prev);
            next.add(targetFolderId);
            return next;
          });
        } else {
          setExpandedRoots((prev) => new Set(prev).add(targetRootKey));
        }
        setCurrentFile(doc);
        setFileName(doc.name);
        setSource(doc.content ?? meta.scaffold);
        savedSnapshotRef.current = { name: doc.name, source: doc.content ?? meta.scaffold };
        pdfLoadSeqRef.current += 1;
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
    childrenByRootParent,
    folderById,
    roots,
    meta.ext,
    meta.scaffold,
    filesByRootFolder,
    kind,
    loadTree,
    navigateToSavedDoc,
    runSaveWithName,
    setCompilePdfUrl,
  ]);

  const loadTrash = useCallback(async () => {
    const data = await getCloudTrash();
    setTrashData(data);
    setTrashCount(data.folders.length + data.files.length);
  }, []);

  useEffect(() => {
    if (!trashOpen || sharedSession) return;
    void loadTrash().catch((err) => setSaveError(errorMessage(err)));
  }, [trashOpen, sharedSession, loadTrash]);

  const handleDeleteFolder = useCallback(
    async (folder: CloudFolderMeta, permanent = false) => {
      if (
        permanent &&
        !window.confirm(`Xóa VĨNH VIỄN thư mục "${folder.name}" và toàn bộ bên trong? Không thể khôi phục.`)
      ) {
        return;
      }
      setSaveError(null);
      try {
        await deleteCloudFolder(folder.id, { permanent });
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
        setNotice(
          permanent
            ? `Đã xóa vĩnh viễn "${folder.name}".`
            : `Đã chuyển "${folder.name}" vào thùng rác.`,
        );
        if (routeFolderId === folder.id) navigate(kind === 'latex' ? '/latex' : '/markdown');
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [currentFile, kind, meta.scaffold, navigate, nodes, routeFolderId, loadTree, setCompilePdfUrl],
  );

  const handleDeleteFile = useCallback(
    async (file: CloudFileMeta, permanent = false) => {
      if (
        permanent &&
        !window.confirm(`Xóa VĨNH VIỄN file "${file.name}"? Không thể khôi phục.`)
      ) {
        return;
      }
      setSaveError(null);
      try {
        await deleteCloudFile(file.id, { permanent });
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
        setNotice(
          permanent
            ? `Đã xóa vĩnh viễn "${file.name}".`
            : `Đã chuyển "${file.name}" vào thùng rác.`,
        );
      } catch (err) {
        setSaveError(errorMessage(err));
      }
    },
    [currentFile, kind, meta.scaffold, loadTree, setCompilePdfUrl],
  );

  const handleRestoreTrash = useCallback(
    async (type: 'file' | 'folder', id: string, name: string) => {
      setTrashBusy(true);
      setSaveError(null);
      try {
        const res = await restoreCloudTrashItem(type, id);
        await Promise.all([loadTree(), loadTrash()]);
        setNotice(
          res.restoredToRoot
            ? `Đã khôi phục "${name}" về /root.`
            : `Đã khôi phục "${name}".`,
        );
      } catch (err) {
        setSaveError(errorMessage(err));
      } finally {
        setTrashBusy(false);
      }
    },
    [loadTrash, loadTree],
  );

  const handlePurgeTrashItem = useCallback(
    async (type: 'file' | 'folder', id: string, name: string) => {
      if (!window.confirm(`Xóa VĨNH VIỄN "${name}"? Không thể khôi phục.`)) return;
      setTrashBusy(true);
      setSaveError(null);
      try {
        if (type === 'folder') await deleteCloudFolder(id, { permanent: true });
        else await deleteCloudFile(id, { permanent: true });
        await Promise.all([loadTree(), loadTrash()]);
        setNotice(`Đã xóa vĩnh viễn "${name}".`);
      } catch (err) {
        setSaveError(errorMessage(err));
      } finally {
        setTrashBusy(false);
      }
    },
    [loadTrash, loadTree],
  );

  const handleEmptyTrash = useCallback(async () => {
    if (!window.confirm('Dọn sạch toàn bộ thùng rác? Tất cả sẽ bị xóa vĩnh viễn.')) return;
    setTrashBusy(true);
    setSaveError(null);
    try {
      const res = await emptyCloudTrash();
      await Promise.all([loadTree(), loadTrash()]);
      setNotice(`Đã dọn sạch thùng rác (${res.deletedFolders} thư mục, ${res.deletedFiles} file).`);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setTrashBusy(false);
    }
  }, [loadTrash, loadTree]);

  const openFileMenu = useCallback((event: ReactMouseEvent, file: CloudFileMeta) => {
    event.preventDefault();
    event.stopPropagation();
    setResourceMenu({ kind: 'file', file, x: event.clientX, y: event.clientY });
  }, []);

  const openFolderMenu = useCallback(
    (event: ReactMouseEvent, folder: CloudFolderMeta | null, rootKey: string) => {
      event.preventDefault();
      event.stopPropagation();
      setResourceMenu({ kind: 'folder', folder, rootKey, x: event.clientX, y: event.clientY });
    },
    [],
  );

  const startRename = useCallback((file: CloudFileMeta) => {
    setResourceMenu(null);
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
      const siblings = filesByRootFolder.get(`${file.rootKey}:${file.folderId ?? ''}`) ?? [];
      const clash = siblings.some(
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
    [cancelRename, currentFile, filesByRootFolder, loadTree, renameValue],
  );

  const handleDuplicateFile = useCallback(
    async (file: CloudFileMeta) => {
      setResourceMenu(null);
      if (file.kind !== 'tex' && file.kind !== 'md') return;
      setSaveError(null);
      try {
        const doc = await getCloudFile(file.id);
        const { base, ext } = splitFileName(file.name);
        const siblings = filesByRootFolder.get(`${file.rootKey}:${file.folderId ?? ''}`) ?? [];
        const name = nextAvailableName(`${base} copy`, ext, siblings.map((f) => f.name));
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
    [filesByRootFolder, loadTree],
  );

  useEffect(() => {
    if (!resourceMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.ws-file-menu')) return;
      setResourceMenu(null);
    };
    const onViewportChange = () => setResourceMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setResourceMenu(null);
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
  }, [resourceMenu]);

  const handleUpload = useCallback(
    async (list: FileList | null, target?: { rootKey: string; folderId: string | null } | null) => {
      if (!list || list.length === 0 || sharedSession) return;
      const rootKey = target?.rootKey ?? effectiveRootKey;
      const folderId = target !== undefined && target !== null ? target.folderId : currentFolder?.id ?? null;
      setSaveError(null);
      setBusy(true);
      try {
        for (const file of Array.from(list)) {
          await uploadCloudFile(file, {
            rootKey,
            folderId,
          });
        }
        if (folderId) {
          setExpanded((prev) => {
            const next = new Set(prev);
            next.add(folderId);
            return next;
          });
        } else {
          setExpandedRoots((prev) => new Set(prev).add(rootKey));
        }
        setNotice(`Đã tải lên ${list.length} file.`);
        await loadTree();
      } catch (err) {
        setSaveError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [currentFolder, effectiveRootKey, loadTree, sharedSession],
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
    if (currentShare) setSharePermissionState(currentShare.permission);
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
      isSharedMode: Boolean(sharedSession),
      sharedPermission: sharedSession?.permission ?? null,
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
      setSharePermission,
      currentShare,
      handleCreateShare,
      handleRevokeShare,
      exportingPdf,
      handleExportPdf,
      sharedSession,
    ],
  );

  const toggleFolderExpanded = useCallback((folderId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }, []);

  const copyAssetHint = useCallback(
    (file: CloudFileMeta) => {
      const textToCopy =
        kind === 'latex'
          ? file.kind === 'image'
            ? `\\includegraphics[width=0.8\\linewidth]{${file.name}}`
            : file.kind === 'tex'
              ? `\\input{${file.name}}`
              : file.name
          : `${window.location.origin}${cloudRawUrl(file.id, sharedSession?.token)}`;
      const okMsg =
        kind === 'latex'
          ? `Đã copy lệnh nhúng cho ${file.name}.`
          : `Đã copy URL của ${file.name}.`;
      void navigator.clipboard
        ?.writeText(textToCopy)
        .then(() => setNotice(okMsg))
        .catch(() => undefined);
    },
    [kind, sharedSession?.token],
  );

  const toggleRootExpanded = useCallback((rootKey: string) => {
    setExpandedRoots((prev) => {
      const next = new Set(prev);
      if (next.has(rootKey)) next.delete(rootKey);
      else next.add(rootKey);
      return next;
    });
  }, []);

  const renderResourceBranch = (rootKey: string, parentId: string | null, depth: number): ReactNode => {
    const key = `${rootKey}:${parentId ?? ''}`;
    const childFolders = childrenByRootParent.get(key) ?? [];
    const childFiles = filesByRootFolder.get(key) ?? [];
    if (childFolders.length === 0 && childFiles.length === 0) return null;
    const indentPx = depth * 14;
    return (
      <ul className="ws-tree-branch">
        {childFolders.map((folder) => {
          const isOpen = expanded.has(folder.id);
          const isProj = currentFolder?.id === folder.id;
          return (
            <li key={folder.id}>
              <div
                className={`ws-tree-node ${isProj ? 'is-project' : ''}`}
                style={{ paddingLeft: `${6 + indentPx}px` }}
                onContextMenu={(event) => openFolderMenu(event, folder, folder.rootKey)}
              >
                <button
                  type="button"
                  className="ws-tree-caret"
                  aria-label={isOpen ? 'Thu gọn' : 'Mở rộng'}
                  onClick={() => toggleFolderExpanded(folder.id)}
                >
                  {isOpen ? '▾' : '▸'}
                </button>
                <button
                  type="button"
                  className="ws-tree-name"
                  onClick={() => toggleFolderExpanded(folder.id)}
                  onDoubleClick={() => {
                    if (!sharedSession) {
                      navigateToFolder(folder);
                      setExpanded((prev) => new Set(prev).add(folder.id));
                    }
                  }}
                  title={
                    sharedSession
                      ? folder.name
                      : `${buildCloudFolderPath(folderById, folder.id, folder.rootKey, roots)} · Nhấp đúp hoặc chuột phải để chọn làm Project`
                  }
                >
                  <span aria-hidden="true">
                    {isProj ? '📌' : isOpen ? '📂' : folder.template === 'md-project' ? '🧩' : '📁'}
                  </span>
                  <span className="ws-tree-label">{folder.name}</span>
                </button>
                {isProj && <span className="ws-project-badge">Project</span>}
                {!sharedSession && (
                  <button
                    type="button"
                    className="ws-tree-more"
                    title="Tuỳ chọn thư mục"
                    aria-label={`Tuỳ chọn cho ${folder.name}`}
                    onClick={(event) => openFolderMenu(event, folder, folder.rootKey)}
                  >
                    ⋯
                  </button>
                )}
              </div>
              {isOpen && renderResourceBranch(folder.rootKey, folder.id, depth + 1)}
            </li>
          );
        })}
        {childFiles.map((file) => {
          const isCurrent = currentFile?.id === file.id;
          const isEditable = kindVisible(file);
          return (
            <li key={file.id}>
              <div
                className={`ws-tree-node ws-tree-file-node ${isCurrent ? 'is-current' : ''}`}
                style={{ paddingLeft: `${24 + indentPx}px` }}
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
                ) : isEditable ? (
                  <button
                    type="button"
                    className="ws-tree-name"
                    onClick={() => void openFile(file)}
                    title={file.name}
                  >
                    <span aria-hidden="true">{fileIcon(file)}</span>
                    <span className="ws-tree-label">{file.name}</span>
                  </button>
                ) : (
                  <a
                    className="ws-tree-name"
                    href={cloudRawUrl(file.id, sharedSession?.token)}
                    target="_blank"
                    rel="noreferrer"
                    title={file.name}
                  >
                    <span aria-hidden="true">{fileIcon(file)}</span>
                    <span className="ws-tree-label">{file.name}</span>
                  </a>
                )}
                {renamingId !== file.id && (
                  <button
                    type="button"
                    className="ws-tree-more"
                    title="Tuỳ chọn file"
                    aria-label={`Tuỳ chọn cho ${file.name}`}
                    onClick={(event) => openFileMenu(event, file)}
                  >
                    ⋯
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  const quotaPct = quotaGb > 0 ? Math.min(100, (usedGb / quotaGb) * 100) : 0;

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

        <div
          ref={bodyRef}
          className={`ws-body ${resizingSidebar ? 'is-resizing-sidebar' : ''}`}
          style={{ '--ws-sidebar-width': `${sidebarWidth}px` } as CSSProperties}
        >
          {sidebarOpen && (
            <aside className="ws-sidebar" aria-label="Tài nguyên">
              <div className="ws-sidebar-head">
                <span className="ws-sidebar-heading">
                  {sharedSession ? 'Project được chia sẻ' : 'Tài nguyên'}
                </span>
                {!sharedSession && (
                  <div className="ws-sidebar-tools">
                    <button
                      type="button"
                      className="ws-icon-btn"
                      title={`Tạo file mới (${kind === 'latex' ? 'main.tex' : 'note.md'})`}
                      aria-label="Tạo file mới"
                      onClick={() => openNewFileModal(currentFolder?.id ?? null, effectiveRootKey)}
                    >
                      📄+
                    </button>
                    <button
                      type="button"
                      className="ws-icon-btn"
                      title="Tạo thư mục mới"
                      aria-label="Tạo thư mục mới"
                      onClick={() => openNewFolderModal(currentFolder?.id ?? null, effectiveRootKey)}
                    >
                      📁+
                    </button>
                    <button
                      type="button"
                      className="ws-icon-btn"
                      title="Tải tài nguyên lên"
                      aria-label="Tải tài nguyên lên"
                      onClick={() => {
                        uploadTargetRef.current = {
                          rootKey: effectiveRootKey,
                          folderId: currentFolder?.id ?? null,
                        };
                        uploadInputRef.current?.click();
                      }}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={`ws-icon-btn ${pathBarOpen ? 'is-active' : ''}`}
                      title="Mở nhanh theo link hoặc đường dẫn"
                      aria-label="Mở nhanh theo link hoặc đường dẫn"
                      aria-expanded={pathBarOpen}
                      onClick={() => setPathBarOpen((v) => !v)}
                    >
                      🔗
                    </button>
                  </div>
                )}
              </div>

              <div className="ws-project-bar">
                <span className="ws-project-bar-icon" aria-hidden="true">
                  📌
                </span>
                <span
                  className="ws-project-bar-path"
                  title={sharedSession ? sharedSession.title : currentPath}
                >
                  {sharedSession ? sharedSession.title : currentPath}
                </span>
                {sharedSession ? (
                  <span className={`ws-project-badge ${sharedSession.permission === 'edit' ? 'is-edit' : ''}`}>
                    {sharedSession.permission === 'edit' ? 'Edit' : 'View'}
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      className="ws-mini-btn"
                      title="Copy link project"
                      aria-label="Copy link project"
                      onClick={() =>
                        void navigator.clipboard
                          ?.writeText(`${window.location.origin}${currentProjectLink}`)
                          .then(() => setNotice(`Đã copy link project: ${currentProjectLink}`))
                          .catch(() => undefined)
                      }
                    >
                      ⧉
                    </button>
                    {(currentFolder !== null || !isDefaultCloudRoot(effectiveRootKey, roots)) && (
                      <button
                        type="button"
                        className="ws-mini-btn"
                        title="Về gốc /root"
                        aria-label="Về gốc /root"
                        onClick={() => navigateToFolder(null, defaultRootKey)}
                      >
                        ✕
                      </button>
                    )}
                  </>
                )}
              </div>

              {!sharedSession && pathBarOpen && (
                <div className="ws-path-popover">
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
                      } else if (e.key === 'Escape') {
                        setPathBarOpen(false);
                      }
                    }}
                    placeholder="/root/project hoặc /name/project (hoặc dán link)"
                    aria-label="Folder link or path"
                  />
                  <button
                    type="button"
                    className="btn ws-action-btn"
                    onClick={() => void handleFolderLink()}
                  >
                    Mở
                  </button>
                </div>
              )}

              <input
                ref={uploadInputRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  const target = uploadTargetRef.current;
                  uploadTargetRef.current = null;
                  void handleUpload(e.target.files, target);
                  e.target.value = '';
                }}
              />

              <div className="ws-tree" aria-label="Cây tài nguyên">
                {!sharedSession ? (
                  (roots.length > 0 ? roots : [{ key: effectiveRootKey, label: 'Mặc định' }]).map((root) => {
                    const mount = cloudRootMountPath(root.key, roots);
                    const isDefault = isDefaultCloudRoot(root.key, roots);
                    const isOpen = expandedRoots.has(root.key);
                    const isProj = !currentFolder && effectiveRootKey === root.key;
                    const emptyKey = `${root.key}:`;
                    const isEmpty =
                      (childrenByRootParent.get(emptyKey)?.length ?? 0) === 0 &&
                      (filesByRootFolder.get(emptyKey)?.length ?? 0) === 0;
                    return (
                      <div key={root.key}>
                        <div
                          className={`ws-tree-node ws-tree-root ${isProj ? 'is-project' : ''}`}
                          onContextMenu={(event) => openFolderMenu(event, null, root.key)}
                        >
                          <button
                            type="button"
                            className="ws-tree-caret"
                            aria-label={isOpen ? 'Thu gọn' : 'Mở rộng'}
                            onClick={() => toggleRootExpanded(root.key)}
                          >
                            {isOpen ? '▾' : '▸'}
                          </button>
                          <button
                            type="button"
                            className="ws-tree-name"
                            onClick={() => toggleRootExpanded(root.key)}
                            onDoubleClick={() => navigateToFolder(null, root.key)}
                            title={`${mount}${root.label && root.label.toLowerCase() !== root.key.toLowerCase() ? ` (${root.label})` : ''} · Nhấp đúp hoặc chuột phải để chọn làm Project`}
                          >
                            <span aria-hidden="true">{isDefault ? '🗄' : '💾'}</span>
                            <span className="ws-tree-label">
                              <strong>{mount}</strong>
                            </span>
                          </button>
                          {isProj && <span className="ws-project-badge">Project</span>}
                          <button
                            type="button"
                            className="ws-tree-more"
                            title={`Tuỳ chọn cho ${mount}`}
                            aria-label={`Tuỳ chọn cho ${mount}`}
                            onClick={(event) => openFolderMenu(event, null, root.key)}
                          >
                            ⋯
                          </button>
                        </div>
                        {isOpen && renderResourceBranch(root.key, null, 1)}
                        {isOpen && isEmpty && (
                          <p className="ws-files-empty" style={{ paddingLeft: 24 }}>
                            Trống.
                          </p>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <>
                    {renderResourceBranch('shared', null, 0)}
                    {(childrenByRootParent.get('shared:')?.length ?? 0) === 0 &&
                      (filesByRootFolder.get('shared:')?.length ?? 0) === 0 && (
                        <p className="ws-files-empty">Thư mục trống.</p>
                      )}
                  </>
                )}
              </div>

              {resourceMenu && (
                <div
                  className="ws-file-menu"
                  role="menu"
                  aria-label={
                    resourceMenu.kind === 'file'
                      ? `Tuỳ chọn cho ${resourceMenu.file.name}`
                      : `Tuỳ chọn cho ${resourceMenu.folder?.name ?? cloudRootMountPath(resourceMenu.rootKey, roots)}`
                  }
                  style={{
                    left: Math.min(resourceMenu.x, Math.max(8, window.innerWidth - 224)),
                    top: Math.min(resourceMenu.y, Math.max(8, window.innerHeight - 250)),
                  }}
                >
                  <div
                    className="ws-file-menu-title"
                    title={
                      resourceMenu.kind === 'file'
                        ? resourceMenu.file.name
                        : resourceMenu.folder?.name ?? cloudRootMountPath(resourceMenu.rootKey, roots)
                    }
                  >
                    {resourceMenu.kind === 'file'
                      ? resourceMenu.file.name
                      : resourceMenu.folder?.name ?? cloudRootMountPath(resourceMenu.rootKey, roots)}
                  </div>
                  {resourceMenu.kind === 'folder' ? (
                    <>
                      {!sharedSession &&
                        (() => {
                          const isSameTarget = resourceMenu.folder
                            ? currentFolder?.id === resourceMenu.folder.id
                            : !currentFolder && effectiveRootKey === resourceMenu.rootKey;
                          if (isSameTarget) {
                            if (
                              resourceMenu.folder ||
                              !isDefaultCloudRoot(resourceMenu.rootKey, roots)
                            ) {
                              return (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setResourceMenu(null);
                                    navigateToFolder(null, defaultRootKey);
                                  }}
                                >
                                  ↩ Bỏ chọn Project (về /root)
                                </button>
                              );
                            }
                            return null;
                          }
                          return (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                const folder = resourceMenu.folder;
                                const rk = resourceMenu.rootKey;
                                setResourceMenu(null);
                                navigateToFolder(folder, rk);
                                if (folder) {
                                  setExpanded((prev) => new Set(prev).add(folder.id));
                                } else {
                                  setExpandedRoots((prev) => new Set(prev).add(rk));
                                }
                              }}
                            >
                              📌 Chọn làm Project
                            </button>
                          );
                        })()}
                      {!sharedSession && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const folderId = resourceMenu.folder?.id ?? null;
                              const rk = resourceMenu.rootKey;
                              setResourceMenu(null);
                              openNewFileModal(folderId, rk);
                            }}
                          >
                            📄 Tạo file mới
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const folderId = resourceMenu.folder?.id ?? null;
                              const rk = resourceMenu.rootKey;
                              setResourceMenu(null);
                              openNewFolderModal(folderId, rk);
                            }}
                          >
                            📁 Tạo thư mục con
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const folderId = resourceMenu.folder?.id ?? null;
                              const rk = resourceMenu.rootKey;
                              setResourceMenu(null);
                              uploadTargetRef.current = { rootKey: rk, folderId };
                              uploadInputRef.current?.click();
                            }}
                          >
                            ↑ Tải tài nguyên lên
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const folder = resourceMenu.folder;
                              const rk = resourceMenu.rootKey;
                              setResourceMenu(null);
                              const pathText = buildCloudFolderPath(
                                folderById,
                                folder?.id ?? null,
                                rk,
                                roots,
                              );
                              void navigator.clipboard
                                ?.writeText(pathText)
                                .then(() => setNotice(`Đã copy đường dẫn: ${pathText}`))
                                .catch(() => undefined);
                            }}
                          >
                            🔗 Copy đường dẫn
                          </button>
                        </>
                      )}
                      {!sharedSession && resourceMenu.folder && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const target = resourceMenu.folder;
                              setResourceMenu(null);
                              if (target) void handleDeleteFolder(target, false);
                            }}
                          >
                            🗑 Chuyển vào thùng rác
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="is-danger"
                            onClick={() => {
                              const target = resourceMenu.folder;
                              setResourceMenu(null);
                              if (target) void handleDeleteFolder(target, true);
                            }}
                          >
                            ✕ Xóa vĩnh viễn
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      {!sharedSession && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => startRename(resourceMenu.file)}
                        >
                          ✎ Đổi tên
                        </button>
                      )}
                      {!sharedSession &&
                        (resourceMenu.file.kind === 'tex' || resourceMenu.file.kind === 'md') && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void handleDuplicateFile(resourceMenu.file)}
                          >
                            ⧉ Nhân bản
                          </button>
                        )}
                      {kind === 'latex' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const target = resourceMenu.file;
                            setResourceMenu(null);
                            copyAssetHint(target);
                          }}
                        >
                          ⧉ Copy lệnh nhúng
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const target = resourceMenu.file;
                          setResourceMenu(null);
                          void navigator.clipboard
                            ?.writeText(
                              `${window.location.origin}${cloudRawUrl(target.id, sharedSession?.token)}`,
                            )
                            .then(() => setNotice(`Đã copy URL của ${target.name}.`))
                            .catch(() => undefined);
                        }}
                      >
                        🔗 Copy URL
                      </button>
                      {!sharedSession && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const target = resourceMenu.file;
                              setResourceMenu(null);
                              void handleDeleteFile(target, false);
                            }}
                          >
                            🗑 Chuyển vào thùng rác
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="is-danger"
                            onClick={() => {
                              const target = resourceMenu.file;
                              setResourceMenu(null);
                              void handleDeleteFile(target, true);
                            }}
                          >
                            ✕ Xóa vĩnh viễn
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}

              {!sharedSession && (
                <>
                  <button
                    type="button"
                    className="ws-trash-btn"
                    onClick={() => setTrashOpen(true)}
                  >
                    <span>🗑️ Thùng rác</span>
                    {trashCount > 0 && <span className="ws-trash-pill">{trashCount}</span>}
                  </button>
                  <div className="ws-quota-mini" aria-label="Dung lượng sử dụng">
                    <div className="ws-quota-bar" aria-hidden="true">
                      <div className="ws-quota-fill" style={{ width: `${quotaPct}%` }} />
                    </div>
                    <span>
                      {usedGb.toFixed(2)} / {quotaGb.toFixed(2)} GB
                    </span>
                  </div>
                </>
              )}
            </aside>
          )}

          {sidebarOpen && (
            <div
              className="ws-sidebar-resizer"
              role="separator"
              aria-label="Kéo để đổi độ rộng thanh tài nguyên"
              aria-orientation="vertical"
              aria-valuemin={SIDEBAR_WIDTH_MIN}
              aria-valuemax={SIDEBAR_WIDTH_MAX}
              aria-valuenow={sidebarWidth}
              tabIndex={0}
              title="Kéo để chỉnh độ rộng · nhấp đúp để đặt lại"
              onPointerDown={handleSidebarResizeStart}
              onPointerMove={handleSidebarResizeMove}
              onPointerUp={handleSidebarResizeEnd}
              onPointerCancel={handleSidebarResizeEnd}
              onKeyDown={handleSidebarResizeKey}
              onDoubleClick={() => setSidebarWidth(SIDEBAR_WIDTH_DEFAULT)}
            />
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

        {trashOpen && !sharedSession && (
          <div
            className="ws-saveas-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setTrashOpen(false);
            }}
          >
            <div className="ws-saveas-modal ws-trash-modal" role="dialog" aria-modal="true" aria-label="Thùng rác">
              <div className="ws-trash-head">
                <div>
                  <h2 className="ws-saveas-title">🗑️ Thùng rác</h2>
                  <p className="ws-saveas-dest">
                    Tự động xóa vĩnh viễn sau {trashData?.retentionDays ?? 30} ngày.
                  </p>
                </div>
                <div className="ws-saveas-actions" style={{ marginTop: 0 }}>
                  <button
                    type="button"
                    className="btn ws-share-off"
                    disabled={
                      trashBusy ||
                      ((trashData?.folders.length ?? 0) === 0 &&
                        (trashData?.files.length ?? 0) === 0)
                    }
                    onClick={() => void handleEmptyTrash()}
                  >
                    Dọn sạch
                  </button>
                  <button type="button" className="btn" onClick={() => setTrashOpen(false)}>
                    Đóng
                  </button>
                </div>
              </div>
              <div className="ws-trash-list">
                {!trashData || (trashData.folders.length === 0 && trashData.files.length === 0) ? (
                  <p className="ws-files-empty">Thùng rác đang trống.</p>
                ) : (
                  <>
                    {trashData.folders.map((folder) => (
                      <div key={folder.id} className="ws-trash-row">
                        <div className="ws-trash-item">
                          <strong>📁 {folder.name}</strong>
                          <span>
                            {folder.originalPath} · {folder.itemCount} file
                          </span>
                        </div>
                        <div className="ws-trash-actions">
                          <button
                            type="button"
                            className="btn ws-action-btn"
                            disabled={trashBusy}
                            onClick={() => void handleRestoreTrash('folder', folder.id, folder.name)}
                          >
                            ↩ Khôi phục
                          </button>
                          <button
                            type="button"
                            className="btn ws-action-btn ws-share-off"
                            disabled={trashBusy}
                            onClick={() => void handlePurgeTrashItem('folder', folder.id, folder.name)}
                          >
                            Xóa hẳn
                          </button>
                        </div>
                      </div>
                    ))}
                    {trashData.files.map((file) => (
                      <div key={file.id} className="ws-trash-row">
                        <div className="ws-trash-item">
                          <strong>
                            {file.kind === 'tex' ? '📄' : file.kind === 'md' ? '📝' : file.kind === 'image' ? '🖼️' : '📦'} {file.name}
                          </strong>
                          <span>{file.originalPath}</span>
                        </div>
                        <div className="ws-trash-actions">
                          <button
                            type="button"
                            className="btn ws-action-btn"
                            disabled={trashBusy}
                            onClick={() => void handleRestoreTrash('file', file.id, file.name)}
                          >
                            ↩ Khôi phục
                          </button>
                          <button
                            type="button"
                            className="btn ws-action-btn ws-share-off"
                            disabled={trashBusy}
                            onClick={() => void handlePurgeTrashItem('file', file.id, file.name)}
                          >
                            Xóa hẳn
                          </button>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {saveAsModal && (
          <div
            className="ws-saveas-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSaveAsModal(null);
            }}
          >
            <div
              className="ws-saveas-modal"
              role="dialog"
              aria-modal="true"
              aria-label={saveAsModal.mode === 'new-folder' ? 'Tạo thư mục mới' : 'Đặt tên file'}
            >
              <h2 className="ws-saveas-title">
                {saveAsModal.mode === 'new-folder'
                  ? 'Tạo thư mục mới'
                  : saveAsModal.mode === 'new-file'
                    ? 'Tạo file mới'
                    : 'Lưu file mới'}
              </h2>
              <p className="ws-saveas-dest">
                Thư mục:{' '}
                <code>
                  {buildCloudFolderPath(
                    folderById,
                    saveAsModal.targetFolderId,
                    saveAsModal.targetRootKey,
                    roots,
                  )}
                </code>
              </p>
              <label className="ws-saveas-field">
                <span>
                  {saveAsModal.mode === 'new-folder' ? 'Tên thư mục' : `Tên file (${meta.ext})`}
                </span>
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
                  placeholder={
                    saveAsModal.mode === 'new-folder'
                      ? 'my-project'
                      : kind === 'latex'
                        ? 'main.tex'
                        : 'note.md'
                  }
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
                  {saveAsModal.mode === 'new-folder'
                    ? 'Tạo thư mục'
                    : saveAsModal.mode === 'new-file'
                      ? 'Tạo file'
                      : 'Lưu'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </WorkspaceContext.Provider>
  );
}
