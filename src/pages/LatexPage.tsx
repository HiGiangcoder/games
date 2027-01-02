import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KeyboardEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import WorkspaceShell, { WorkspacePreviewActions, useWorkspaceCtx } from '@/components/workspace/WorkspaceShell';
import { WorkspaceSplit } from '@/components/workspace/WorkspaceSplit';
import './LatexPage.css';

const PdfPresentation = lazy(() => import('@/components/workspace/PdfPresentation'));

function LatexPanes() {
  const { source, setSource, fileName, compiling, compileResult, compilePdfUrl } = useWorkspaceCtx();
  const [presenting, setPresenting] = useState(false);

  const errorSig = compileResult
    ? `${compileResult.ok}:${compileResult.actualEngine || compileResult.engine}:${compileResult.errors?.length ?? 0}:${compileResult.warnings?.length ?? 0}:${(compileResult.log || '').length}`
    : '';

  const handleSourceKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (e.shiftKey) {
      const lineStart = source.lastIndexOf('\n', start - 1) + 1;
      if (source.slice(lineStart, lineStart + 2) === '  ') {
        const next = source.slice(0, lineStart) + source.slice(lineStart + 2);
        setSource(next);
        requestAnimationFrame(() => {
          el.selectionStart = Math.max(lineStart, start - 2);
          el.selectionEnd = Math.max(lineStart, end - 2);
        });
      }
      return;
    }
    const next = source.slice(0, start) + '  ' + source.slice(end);
    setSource(next);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = start + 2;
    });
  };

  return (
    <>
      <WorkspaceSplit storageKey="latex:split">
        <section className="ws-editor-pane" aria-label="LaTeX source">
          <div className="ws-pane-head">
            <span className="ws-pane-label">Source (.tex)</span>
            <span className="ws-pane-meta">{source.length.toLocaleString()} ký tự</span>
          </div>
          <textarea
            className="ws-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            onKeyDown={handleSourceKeyDown}
            spellCheck={false}
            aria-label="LaTeX source editor"
            placeholder={'\\documentclass{article}\n\\begin{document}\n...\n\\end{document}'}
          />
        </section>

        <section className="ws-preview-pane" aria-label="PDF preview">
          <div className="ws-pane-head ws-pane-head-preview">
            <div className="ws-pane-head-left">
              <span className="ws-pane-label">PDF Preview</span>
              {compileResult?.ok && (
                <span className="ws-pane-meta ws-pane-meta-ok">
                  Biên dịch thành công
                  {compileResult.actualEngine && compileResult.actualEngine !== compileResult.engine
                    ? ` (${compileResult.actualEngine})`
                    : ''}
                </span>
              )}
            </div>
            <WorkspacePreviewActions
              onPresent={() => {
                void document.documentElement.requestFullscreen?.().catch(() => undefined);
                setPresenting(true);
              }}
              presentDisabled={!compilePdfUrl || compiling}
              presentTitle={
                compilePdfUrl
                  ? 'Trình chiếu từng trang PDF (Beamer)'
                  : 'Hãy bấm Compile trước khi trình chiếu'
              }
            />
          </div>
          {compiling ? (
            <div className="latex-preview-placeholder" role="status" aria-live="polite">
              <span aria-hidden="true">⏳</span>
              <p>Đang biên dịch…</p>
              <p className="latex-preview-hint">Mỗi lần chạy tối đa 60 giây.</p>
            </div>
          ) : compilePdfUrl ? (
            <>
              {compileResult?.ok && compileResult.warnings && compileResult.warnings.length > 0 && (
                <details key={compilePdfUrl} className="latex-collapsible latex-compile-warnings" role="status">
                  <summary className="latex-collapsible-summary">
                    <span className="latex-collapsible-arrow" aria-hidden="true">▸</span>
                    <span>Lưu ý biên dịch ({compileResult.warnings.length})</span>
                  </summary>
                  <ul>
                    {compileResult.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </details>
              )}
              <iframe className="latex-pdf-frame" title="LaTeX PDF preview" src={compilePdfUrl} />
            </>
          ) : compileResult && !compileResult.ok ? (
            <div key={errorSig} className="latex-compile-error" role="alert">
              <div className="latex-compile-error-head">
                <p className="latex-compile-error-title">
                  Biên dịch thất bại ({compileResult.actualEngine || compileResult.engine})
                </p>
                <span className="latex-compile-error-summary">
                  {[
                    compileResult.errors?.length ? `${compileResult.errors.length} lỗi` : null,
                    compileResult.warnings?.length ? `${compileResult.warnings.length} cảnh báo` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <p className="latex-preview-hint">
                {compileResult.error || 'Bấm mũi tên để mở rộng chi tiết lỗi / log rồi sửa và bấm Compile lại.'}
              </p>
              {compileResult.errors && compileResult.errors.length > 0 && (
                <details className="latex-collapsible latex-collapsible-errors">
                  <summary className="latex-collapsible-summary">
                    <span className="latex-collapsible-arrow" aria-hidden="true">▸</span>
                    <span>Chi tiết lỗi ({compileResult.errors.length})</span>
                  </summary>
                  <ul className="latex-error-list">
                    {compileResult.errors.map((diag, idx) => (
                      <li key={idx} className="latex-error-item">
                        <div className="latex-error-head">
                          {diag.line !== null && (
                            <span className="latex-error-line">Dòng {diag.line}</span>
                          )}
                          <span className="latex-error-msg">{diag.message}</span>
                        </div>
                        {diag.context && <code className="latex-error-context">{diag.context}</code>}
                        {diag.hint && <p className="latex-error-hint">{diag.hint}</p>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {compileResult.warnings && compileResult.warnings.length > 0 && (
                <details className="latex-collapsible latex-compile-warnings">
                  <summary className="latex-collapsible-summary">
                    <span className="latex-collapsible-arrow" aria-hidden="true">▸</span>
                    <span>Lưu ý thêm ({compileResult.warnings.length})</span>
                  </summary>
                  <ul>
                    {compileResult.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </details>
              )}
              <details className="latex-collapsible latex-collapsible-log">
                <summary className="latex-collapsible-summary">
                  <span className="latex-collapsible-arrow" aria-hidden="true">▸</span>
                  <span>Log biên dịch</span>
                </summary>
                <pre className="latex-compile-log">{compileResult.log || compileResult.error || 'Không có log.'}</pre>
              </details>
            </div>
          ) : (
            <div className="latex-preview-placeholder">
              <span aria-hidden="true">📄</span>
              <p>PDF sẽ hiển thị ở đây sau khi biên dịch.</p>
              <p className="latex-preview-hint">Chọn engine (pdflatex/xelatex) rồi bấm <strong>Compile</strong> (Ctrl/Cmd+Enter).</p>
            </div>
          )}
        </section>
      </WorkspaceSplit>

      {presenting && compilePdfUrl && (
        <Suspense
          fallback={createPortal(
            <div className="latex-present-overlay" role="status">
              <div className="latex-present-stage">
                <p className="latex-present-status">Đang khởi tạo trình chiếu PDF…</p>
              </div>
            </div>,
            document.body,
          )}
        >
          <PdfPresentation
            pdfUrl={compilePdfUrl}
            title={fileName || 'LaTeX Beamer'}
            onClose={() => setPresenting(false)}
          />
        </Suspense>
      )}
    </>
  );
}

/**
 * LaTeX workspace: every folder is a project; documents (.tex) and linked
 * assets live in it and are managed from the sidebar.
 */
export default function LatexPage() {
  const { folderId } = useParams<{ folderId?: string }>();
  const [searchParams] = useSearchParams();
  const fileId = searchParams.get('file');
  const shareToken = searchParams.get('share');
  const rootKey = searchParams.get('root');

  useEffect(() => {
    document.title = 'LaTeX Workspace — ORZ Games';
  }, []);

  return (
    <WorkspaceShell
      kind="latex"
      routeFolderId={folderId ?? null}
      routeFileId={fileId}
      routeShareToken={shareToken}
      routeRootKey={rootKey}
    >
      <LatexPanes />
    </WorkspaceShell>
  );
}
