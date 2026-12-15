import { useEffect } from 'react';
import type { KeyboardEvent } from 'react';
import { useParams } from 'react-router-dom';
import WorkspaceShell, { WorkspacePreviewActions, useWorkspaceCtx } from '@/components/workspace/WorkspaceShell';
import { WorkspaceSplit } from '@/components/workspace/WorkspaceSplit';
import './LatexPage.css';

function LatexPanes() {
  const { source, setSource, compiling, compileResult, compilePdfUrl } = useWorkspaceCtx();

  const handleSourceKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = source.slice(0, start) + '  ' + source.slice(end);
    setSource(next);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = start + 2;
    });
  };

  return (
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
            {compileResult?.ok && <span className="ws-pane-meta ws-pane-meta-ok">Biên dịch thành công</span>}
          </div>
          <WorkspacePreviewActions />
        </div>
        {compiling ? (
          <div className="latex-preview-placeholder" role="status" aria-live="polite">
            <span aria-hidden="true">⏳</span>
            <p>Đang biên dịch…</p>
            <p className="latex-preview-hint">Mỗi lần chạy tối đa 60 giây.</p>
          </div>
        ) : compilePdfUrl ? (
          <iframe className="latex-pdf-frame" title="LaTeX PDF preview" src={compilePdfUrl} />
        ) : compileResult && !compileResult.ok ? (
          <div className="latex-compile-error" role="alert">
            <p className="latex-compile-error-title">
              Biên dịch thất bại ({compileResult.engine})
            </p>
            <p className="latex-preview-hint">Kiểm tra log bên dưới để sửa lỗi rồi bấm Compile lại.</p>
            <pre className="latex-compile-log">{compileResult.log || compileResult.error || 'Không có log.'}</pre>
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
  );
}

/**
 * LaTeX workspace: every folder is a project; documents (.tex) and linked
 * assets live in it and are managed from the sidebar.
 */
export default function LatexPage() {
  const { folderId } = useParams<{ folderId?: string }>();

  useEffect(() => {
    document.title = 'LaTeX Workspace — ORZ Games';
  }, []);

  return (
    <WorkspaceShell kind="latex" routeFolderId={folderId ?? null}>
      <LatexPanes />
    </WorkspaceShell>
  );
}
