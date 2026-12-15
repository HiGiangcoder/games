import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import 'katex/dist/katex.min.css';
import { AuthModal } from '@/components/AuthModal';
import { renderMarkdownWithMath } from '@/lib/markdownMath';
import { getAuthUsername } from '@/lib/auth';
import {
  cloudRawUrl,
  getCloudShare,
  saveSharedContent,
  type CloudFileMeta,
  type SharedFilePayload,
  type SharedFolderPayload,
} from '@/lib/cloudFiles';
import './SharePage.css';

const KIND_ICON: Record<string, string> = {
  tex: '📄',
  md: '📝',
  image: '🖼️',
  other: '📦',
};

function TexView({ text }: { text: string }) {
  return <pre className="share-tex-source">{text}</pre>;
}

function MarkdownView({ text }: { text: string }) {
  const html = useMemo(() => renderMarkdownWithMath(text), [text]);
  // Local rendering of owner-typed content (sanitizing comes with collab).
  return <div className="md-preview share-md-preview" dangerouslySetInnerHTML={{ __html: html }} />;
}

function FileBody({ file, token, draft }: { file: CloudFileMeta; token: string; draft: string | null }) {
  if (draft != null) {
    return file.kind === 'tex' ? <TexView text={draft} /> : <MarkdownView text={draft} />;
  }
  if (file.kind === 'image') {
    return (
      <div className="share-image-wrap">
        <img src={cloudRawUrl(file.id, token)} alt={file.name} />
      </div>
    );
  }
  return (
    <div className="share-binary">
      <p>File nhị phân: {file.name}</p>
      <a className="btn" href={cloudRawUrl(file.id, token)} download={file.name}>
        Tải xuống
      </a>
    </div>
  );
}

type SharePayload = SharedFolderPayload | SharedFilePayload;

export default function SharePage() {
  const { token = '' } = useParams<{ token: string }>();
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loginOpen, setLoginOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const username = getAuthUsername();
  const isFolder = payload != null && 'folder' in payload && payload.folder != null;
  const permission = payload?.permission ?? 'view';
  const canEdit = permission === 'edit';

  useEffect(() => {
    document.title = 'Shared — ORZ Games';
    let cancelled = false;
    setLoading(true);
    void getCloudShare(token)
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
        const filePayload = 'file' in data ? data.file : undefined;
        if (filePayload && filePayload.content != null) {
          setDrafts({ [filePayload.id]: filePayload.content });
        }
        if ('folder' in data && data.folder) {
          const first = data.folder.files.find((f) => f.name === 'main.md') ?? data.folder.files[0];
          setSelectedId(first?.id ?? null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Không tải được liên kết chia sẻ.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const folderFiles: CloudFileMeta[] =
    payload && 'folder' in payload && payload.folder ? payload.folder.files : [];
  const selectedSharedFile: CloudFileMeta | null =
    payload && 'file' in payload && payload.file
      ? payload.file
      : folderFiles.find((f) => f.id === selectedId) ?? null;

  const openFolderFile = (file: CloudFileMeta) => {
    setSelectedId(file.id);
    setSaveError(null);
    setSavedNote(null);
    if ((file.kind === 'md' || file.kind === 'tex') && drafts[file.id] == null) {
      void fetch(cloudRawUrl(file.id, token))
        .then((r) => r.text())
        .then((text) => setDrafts((prev) => ({ ...prev, [file.id]: text })))
        .catch(() => undefined);
    }
  };

  const handleSaveDraft = async () => {
    if (!selectedSharedFile) return;
    const content = drafts[selectedSharedFile.id] ?? '';
    setSaveError(null);
    setSavedNote(null);
    try {
      await saveSharedContent(token, selectedSharedFile.id, content);
      setSavedNote('Đã lưu thay đổi.');
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        setLoginOpen(true);
        setSaveError('Đăng nhập để chỉnh sửa.');
      } else {
        setSaveError(err instanceof Error ? err.message : 'Lưu thất bại.');
      }
    }
  };

  if (loading) {
    return (
      <main className="container share-page">
        <p className="share-muted">Đang tải nội dung được chia sẻ…</p>
      </main>
    );
  }

  if (error || !payload) {
    return (
      <main className="container share-page">
        <div className="share-empty">
          <span aria-hidden="true">🔗</span>
          <h1>Liên kết không còn hiệu lực</h1>
          <p>{error ?? 'Người chia sẻ có thể đã tắt quyền chia sẻ.'}</p>
        </div>
      </main>
    );
  }

  const title =
    payload && 'folder' in payload && payload.folder
      ? payload.folder.meta.name
      : 'file' in payload && payload.file
        ? payload.file.name
        : 'Shared document';

  return (
    <main className="container share-page">
      <header className="share-head">
        <span aria-hidden="true">🔗</span>
        <div>
          <h1>{title}</h1>
          <p className="share-muted">
            {permission === 'edit' ? 'Chia sẻ để sửa' : 'Chỉ xem'}
            {canEdit && !username ? ' — đăng nhập để chỉnh sửa' : ''}
          </p>
        </div>
      </header>

      {isFolder && 'folder' in payload && payload.folder && (
        <div className="share-folder-layout">
          <aside className="share-file-list" aria-label="Files">
            {payload.folder.folders
              .filter((f) => f.parentId == null)
              .map((folder) => (
                <div key={folder.id} className="share-list-folder">
                  📁 {folder.name}
                </div>
              ))}
            {payload.folder.files.map((file) => (
              <button
                key={file.id}
                type="button"
                className={`share-list-file ${selectedId === file.id ? 'is-current' : ''}`}
                onClick={() => openFolderFile(file)}
              >
                {KIND_ICON[file.kind] ?? '📦'} {file.name}
              </button>
            ))}
            {payload.folder.files.length === 0 && <p className="share-muted">Thư mục trống.</p>}
          </aside>
          <section className="share-file-view" aria-label="File content">
            {selectedSharedFile ? (
              <>
                <h2 className="share-file-title">{selectedSharedFile.name}</h2>
                <FileBody file={selectedSharedFile} token={token} draft={drafts[selectedSharedFile.id] ?? null} />
              </>
            ) : (
              <p className="share-muted">Chọn một file để xem.</p>
            )}
          </section>
        </div>
      )}

      {'file' in payload && payload.file && (
        <section className="share-file-single" aria-label="File content">
          <FileBody file={payload.file} token={token} draft={drafts[payload.file.id] ?? null} />
        </section>
      )}

      {canEdit && selectedSharedFile && (
        <section className="share-editor" aria-label="Chỉnh sửa">
          <div className="share-editor-head">
            <strong>✏️ Chỉnh sửa {selectedSharedFile.name}</strong>
            {username ? <span className="share-muted">@{username}</span> : null}
          </div>
          <textarea
            className="share-editor-area"
            value={drafts[selectedSharedFile.id] ?? ''}
            onChange={(e) =>
              setDrafts((prev) => ({ ...prev, [selectedSharedFile.id]: e.target.value }))
            }
            spellCheck={false}
            aria-label="Editor"
          />
          {saveError && (
            <p className="share-error" role="alert">
              {saveError}
            </p>
          )}
          {savedNote && <p className="share-saved">{savedNote}</p>}
          <button type="button" className="btn btn-primary" onClick={() => void handleSaveDraft()}>
            Lưu
          </button>
          {!username && (
            <p className="share-muted">
              Chưa đăng nhập — chỉnh sửa sẽ yêu cầu đăng nhập/đăng ký khi bạn lưu.{' '}
              <button type="button" className="share-link-btn" onClick={() => setLoginOpen(true)}>
                Đăng nhập ngay
              </button>
            </p>
          )}
        </section>
      )}

      <AuthModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={() => {
          setLoginOpen(false);
          setSavedNote('Đã đăng nhập — giờ có thể lưu thay đổi.');
        }}
      />
    </main>
  );
}
