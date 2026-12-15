import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import 'katex/dist/katex.min.css';
import { AuthModal } from '@/components/AuthModal';
import { renderMarkdownWithMath } from '@/lib/markdownMath';
import { getAuthUsername } from '@/lib/auth';
import {
  cloudRawUrl,
  fetchSharePdfObjectUrl,
  fetchSharedRawObjectUrl,
  getCloudShare,
  saveSharedContent,
  type CloudFileMeta,
  type SharedFilePayload,
  type SharedFolderPayload,
} from '@/lib/cloudFiles';
import './SharePage.css';

const KIND_ICON: Record<string, string> = {
  tex: '\uD83D\uDCDD',
  md: '\uD83D\uDCDD',
  image: '\uD83D\uDDBC\uFE0F',
  other: '\uD83D\uDCE6',
};

function extOf(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? '';
}

const VIDEO_EXTS = new Set(['mp4', 'webm', 'ogv', 'mov']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac']);
const TEXT_EXTS = new Set([
  'txt', 'log', 'json', 'csv', 'html', 'css', 'js', 'ts', 'tex', 'md',
  'markdown', 'yml', 'yaml', 'xml', 'svg',
]);

function MarkdownView({ text }: { text: string }) {
  const html = useMemo(() => renderMarkdownWithMath(text), [text]);
  return <div className="md-preview share-md-preview" dangerouslySetInnerHTML={{ __html: html }} />;
}

function TexPdfView({ file, token }: { file: CloudFileMeta; token: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    void fetchSharePdfObjectUrl(token, file.id)
      .then((created) => {
        objectUrl = created;
        if (!cancelled) setUrl(created);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Không tải được PDF.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id, token]);

  if (loading) return <p className="share-muted">Đang render PDF\u2026</p>;
  if (error || !url) {
    return (
      <div className="share-binary">
        <p>{error ?? 'Không tải được PDF.'}</p>
        <a className="btn" href={cloudRawUrl(file.id, token)} download={file.name}>
          Tải file nguồn
        </a>
      </div>
    );
  }
  return <iframe className="share-pdf-frame" title={`${file.name} (PDF)`} src={url} />;
}

function PdfFileView({ file, token }: { file: CloudFileMeta; token: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void fetchSharedRawObjectUrl(token, file.id)
      .then((created) => {
        objectUrl = created;
        if (!cancelled) setUrl(created);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id, token]);

  if (!url) return <p className="share-muted">Đang tải PDF\u2026</p>;
  return <iframe className="share-pdf-frame" title={file.name} src={url} />;
}

function TextView({ file, token }: { file: CloudFileMeta; token: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(cloudRawUrl(file.id, token))
      .then((r) => r.text())
      .then((body) => {
        if (!cancelled) setText(body);
      })
      .catch(() => {
        if (!cancelled) setError('Không tải được nội dung file.');
      });
    return () => {
      cancelled = true;
    };
  }, [file.id, token]);

  if (error) return <p className="share-muted">{error}</p>;
  if (text == null) return <p className="share-muted">Đang tải\u2026</p>;
  return <pre className="share-text-body">{text}</pre>;
}

/**
 * Render-only body for one shared file. View-mode recipients never see
 * source code for .tex (they see the compiled PDF) and never see an
 * editor; the markdown branch shows the rendered HTML document.
 */
function FileBody({ file, token, mdText }: { file: CloudFileMeta; token: string; mdText: string | null }) {
  const ext = extOf(file.name);
  if (file.kind === 'tex') return <TexPdfView file={file} token={token} />;
  if (file.kind === 'md') {
    if (mdText == null) return <p className="share-muted">Đang tải\u2026</p>;
    return <MarkdownView text={mdText} />;
  }
  if (file.kind === 'image') {
    return (
      <div className="share-image-wrap">
        <img src={cloudRawUrl(file.id, token)} alt={file.name} />
      </div>
    );
  }
  if (ext === 'pdf') return <PdfFileView file={file} token={token} />;
  if (VIDEO_EXTS.has(ext)) {
    return (
      <video className="share-video" src={cloudRawUrl(file.id, token)} controls playsInline preload="metadata">
        Trình duyệt không phát được video này.
      </video>
    );
  }
  if (AUDIO_EXTS.has(ext)) {
    return (
      <audio className="share-audio" src={cloudRawUrl(file.id, token)} controls preload="metadata">
        Trình duyệt không phát được audio này.
      </audio>
    );
  }
  if (TEXT_EXTS.has(ext)) return <TextView file={file} token={token} />;
  return (
    <div className="share-binary">
      <p>{file.name}</p>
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
  const loadedRef = useRef(false);

  const username = getAuthUsername();
  const permission = payload?.permission ?? 'view';
  const canEdit = permission === 'edit';
  const isFolder =
    payload != null && 'folder' in payload && payload.folder != null && !('file' in payload && payload.file);

  useEffect(() => {
    document.title = 'Shared \u2014 ORZ Games';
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
          const first =
            data.folder.files.find((f) => f.name === 'main.md') ??
            data.folder.files.find((f) => f.kind === 'md') ??
            data.folder.files[0];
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

  useEffect(() => {
    if (!selectedSharedFile || selectedSharedFile.kind !== 'md') return;
    if (drafts[selectedSharedFile.id] != null) return;
    let cancelled = false;
    void fetch(cloudRawUrl(selectedSharedFile.id, token))
      .then((r) => r.text())
      .then((text) => {
        if (!cancelled) setDrafts((prev) => ({ ...prev, [selectedSharedFile.id]: text }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSharedFile?.id, token]);

  useEffect(() => {
    if (loading || error) return;
    loadedRef.current = true;
  }, [loading, error]);

  const openFolderFile = (file: CloudFileMeta) => {
    setSelectedId(file.id);
    setSaveError(null);
    setSavedNote(null);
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
      <main className="share-page share-page-minimal">
        <p className="share-muted">Đang tải nội dung được chia sẻ\u2026</p>
      </main>
    );
  }

  if (error || !payload) {
    return (
      <main className="share-page share-page-minimal">
        <div className="share-empty">
          <span aria-hidden="true">{'\uD83D\uDD17'}</span>
          <h1>Liên kết không còn hiệu lực</h1>
          <p>{error ?? 'Người chia sẻ có thể đã tắt quyền chia sẻ.'}</p>
        </div>
      </main>
    );
  }

  const title =
    'folder' in payload && payload.folder
      ? payload.folder.meta.name
      : 'file' in payload && payload.file
        ? payload.file.name
        : 'Shared document';

  const selectedMdText =
    selectedSharedFile && selectedSharedFile.kind === 'md'
      ? drafts[selectedSharedFile.id] ?? null
      : null;

  return (
    <main className="share-page share-page-minimal">
      <header className="share-head">
        <div>
          <h1>{title}</h1>
          <p className="share-muted">
            {canEdit ? 'Link cho phép sửa (cần đăng nhập khi lưu)' : 'Chỉ xem'}
          </p>
        </div>
      </header>

      {isFolder && 'folder' in payload && payload.folder && (
        <div className="share-folder-layout">
          <aside className="share-file-list" aria-label="Files">
            {payload.folder.files.map((file) => (
              <button
                key={file.id}
                type="button"
                className={`share-list-file ${selectedId === file.id ? 'is-current' : ''}`}
                onClick={() => openFolderFile(file)}
              >
                {KIND_ICON[file.kind] ?? '\uD83D\uDCE6'} {file.name}
              </button>
            ))}
            {payload.folder.files.length === 0 && <p className="share-muted">Thư mục trống.</p>}
          </aside>
          <section className="share-file-view" aria-label="File content">
            {selectedSharedFile ? (
              <>
                <h2 className="share-file-title">{selectedSharedFile.name}</h2>
                <FileBody file={selectedSharedFile} token={token} mdText={selectedMdText} />
              </>
            ) : (
              <p className="share-muted">Chọn một file để xem.</p>
            )}
          </section>
        </div>
      )}

      {'file' in payload && payload.file && (
        <section className="share-file-single" aria-label="File content">
          <FileBody file={payload.file} token={token} mdText={selectedMdText} />
        </section>
      )}

      {canEdit && selectedSharedFile && (selectedSharedFile.kind === 'md' || selectedSharedFile.kind === 'tex') && (
        <section className="share-editor" aria-label="Chỉnh sửa">
          <div className="share-editor-head">
            <strong>{'\u270F\uFE0F'} Chỉnh sửa {selectedSharedFile.name}</strong>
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
              Chưa đăng nhập \u2014 chỉnh sửa sẽ yêu cầu đăng nhập/đăng ký khi bạn lưu.{' '}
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
          setSavedNote('Đã đăng nhập \u2014 giờ có thể lưu thay đổi.');
        }}
      />
    </main>
  );
}
