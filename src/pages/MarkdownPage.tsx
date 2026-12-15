import { useEffect, useMemo } from 'react';
import type { KeyboardEvent } from 'react';
import { useParams } from 'react-router-dom';
import 'katex/dist/katex.min.css';
import WorkspaceShell, { WorkspacePreviewActions, useWorkspaceCtx } from '@/components/workspace/WorkspaceShell';
import { WorkspaceSplit } from '@/components/workspace/WorkspaceSplit';
import { renderMarkdownWithMath } from '@/lib/markdownMath';
import './MarkdownPage.css';

function MarkdownPanes() {
  const { source, setSource } = useWorkspaceCtx();

  const html = useMemo(() => renderMarkdownWithMath(source), [source]);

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

  const wordCount = useMemo(() => {
    const trimmed = source.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [source]);

  return (
    <WorkspaceSplit storageKey="markdown:split">
      <section className="ws-editor-pane" aria-label="Markdown source">
        <div className="ws-pane-head">
          <span className="ws-pane-label">Source (.md)</span>
          <span className="ws-pane-meta">{wordCount.toLocaleString()} từ · {source.length.toLocaleString()} ký tự</span>
        </div>
        <textarea
          className="ws-source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          onKeyDown={handleSourceKeyDown}
          spellCheck={false}
          aria-label="Markdown source editor"
          placeholder="# Tiêu đề\n\nBắt đầu viết Markdown tại đây..."
        />
      </section>

      <section className="ws-preview-pane" aria-label="Live preview">
        <div className="ws-pane-head ws-pane-head-preview">
          <div className="ws-pane-head-left">
            <span className="ws-pane-label">Live Preview</span>
            <span className="ws-pane-meta">Cập nhật theo thời gian thực</span>
          </div>
          <WorkspacePreviewActions />
        </div>
        {/* Local-only content for now; sanitizing lands with the file-sharing pass. */}
        <div className="md-preview" dangerouslySetInnerHTML={{ __html: html }} />
      </section>
    </WorkspaceSplit>
  );
}

/**
 * Markdown workspace (two shapes): a plain single .md file (default), or a
 * project folder whose main document is main.md.
 */
export default function MarkdownPage() {
  const { fileId, folderId } = useParams<{ fileId?: string; folderId?: string }>();

  useEffect(() => {
    document.title = 'Markdown Workspace — ORZ Games';
  }, []);

  return (
    <WorkspaceShell kind="markdown" routeFolderId={folderId ?? null} routeFileId={fileId ?? null}>
      <MarkdownPanes />
    </WorkspaceShell>
  );
}
