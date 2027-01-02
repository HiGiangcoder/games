import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KeyboardEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import 'katex/dist/katex.min.css';
import WorkspaceShell, { WorkspacePreviewActions, useWorkspaceCtx } from '@/components/workspace/WorkspaceShell';
import { WorkspaceSplit } from '@/components/workspace/WorkspaceSplit';
import { renderMarkdownWithMath, splitMarkdownSlides } from '@/lib/markdownMath';
import './MarkdownPage.css';

function MarkdownPresentation({
  slides,
  title,
  onClose,
}: {
  slides: string[];
  title: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [hudVisible, setHudVisible] = useState(false);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const enteredFsRef = useRef<boolean>(Boolean(document.fullscreenElement));
  const hideHudTimerRef = useRef<number | null>(null);
  const hudHoveredRef = useRef<boolean>(false);

  const safeIndex = Math.min(index, Math.max(0, slides.length - 1));
  const slideHtml = useMemo(() => renderMarkdownWithMath(slides[safeIndex] ?? ''), [slides, safeIndex]);

  const clearHideTimer = useCallback(() => {
    if (hideHudTimerRef.current !== null) {
      window.clearTimeout(hideHudTimerRef.current);
      hideHudTimerRef.current = null;
    }
  }, []);

  const revealHud = useCallback(() => {
    setHudVisible(true);
    clearHideTimer();
    hideHudTimerRef.current = window.setTimeout(() => {
      if (!hudHoveredRef.current) setHudVisible(false);
    }, 2000);
  }, [clearHideTimer]);

  useEffect(() => () => clearHideTimer(), [clearHideTimer]);

  // Lock page scroll while presenting
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const goPrev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const goNext = useCallback(
    () => setIndex((i) => Math.min(slides.length - 1, i + 1)),
    [slides.length],
  );

  const handleClose = useCallback(() => {
    if (document.fullscreenElement) {
      enteredFsRef.current = false;
      void document.exitFullscreen().catch(() => undefined);
    }
    onClose();
  }, [onClose]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      enteredFsRef.current = false;
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        enteredFsRef.current = true;
      } else if (enteredFsRef.current) {
        enteredFsRef.current = false;
        onClose();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [onClose]);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Backspace') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIndex(Math.max(0, slides.length - 1));
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, handleClose, slides.length, toggleFullscreen]);

  const progress = slides.length > 0 ? ((safeIndex + 1) / slides.length) * 100 : 100;

  return createPortal(
    <div
      ref={overlayRef}
      className={`md-present-overlay${hudVisible ? '' : ' is-idle'}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Trình chiếu ${title}`}
      onMouseMove={(e) => {
        if (e.clientY >= window.innerHeight - 96 || hudHoveredRef.current) {
          revealHud();
        }
      }}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const startX = touchStartXRef.current;
        const endX = e.changedTouches[0]?.clientX;
        touchStartXRef.current = null;
        if (startX == null || endX == null) return;
        const dx = endX - startX;
        if (dx < -45) goNext();
        else if (dx > 45) goPrev();
      }}
    >
      <div
        className="md-present-stage"
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('a, button, input, summary')) return;
          if (window.getSelection()?.toString().trim()) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / rect.width;
          if (relX < 0.25) goPrev();
          else goNext();
        }}
      >
        <article className="md-present-slide md-preview" dangerouslySetInnerHTML={{ __html: slideHtml }} />
      </div>

      <footer
        className={`md-present-hud${hudVisible ? ' is-visible' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => {
          hudHoveredRef.current = true;
          revealHud();
        }}
        onMouseLeave={() => {
          hudHoveredRef.current = false;
          revealHud();
        }}
      >
        <div className="md-present-progress" aria-hidden="true">
          <div className="md-present-progress-fill" style={{ width: `${progress}%` }} />
        </div>
        <span className="md-present-title" title={title}>
          {title}
        </span>
        <div className="md-present-nav">
          <button type="button" className="btn" disabled={safeIndex === 0} onClick={goPrev} title="Slide trước (←)">
            ← Trước
          </button>
          <span className="md-present-counter">
            {safeIndex + 1} / {slides.length}
          </span>
          <button
            type="button"
            className="btn"
            disabled={safeIndex >= slides.length - 1}
            onClick={goNext}
            title="Slide tiếp (→ / Space)"
          >
            Tiếp →
          </button>
        </div>
        <div className="md-present-right">
          <button type="button" className="btn" onClick={toggleFullscreen} title="Toàn màn hình (F)">
            {isFullscreen ? '⤢ Thu nhỏ' : '⛶ Toàn màn hình'}
          </button>
          <button type="button" className="btn" onClick={handleClose} title="Thoát trình chiếu (Esc)">
            ✕ Thoát
          </button>
        </div>
      </footer>
    </div>,
    document.body,
  );
}

function MarkdownPanes() {
  const { source, setSource, fileName } = useWorkspaceCtx();
  const deferredSource = useDeferredValue(source);
  const [presenting, setPresenting] = useState(false);

  const html = useMemo(() => renderMarkdownWithMath(deferredSource), [deferredSource]);
  const slides = useMemo(() => splitMarkdownSlides(deferredSource), [deferredSource]);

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

  const wordCount = useMemo(() => {
    const trimmed = deferredSource.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [deferredSource]);

  return (
    <>
      <WorkspaceSplit storageKey="markdown:split">
        <section className="ws-editor-pane" aria-label="Markdown source">
          <div className="ws-pane-head">
            <span className="ws-pane-label">Source (.md)</span>
            <span className="ws-pane-meta">
              {wordCount.toLocaleString()} từ · {source.length.toLocaleString()} ký tự · {slides.length} slide
            </span>
          </div>
          <textarea
            className="ws-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            onKeyDown={handleSourceKeyDown}
            spellCheck={false}
            aria-label="Markdown source editor"
            placeholder={'# Tiêu đề\n\nBắt đầu viết Markdown tại đây...\n\n---\n\n## Slide 2'}
          />
        </section>

        <section className="ws-preview-pane" aria-label="Live preview">
          <div className="ws-pane-head ws-pane-head-preview">
            <div className="ws-pane-head-left">
              <span className="ws-pane-label">Live Preview</span>
              <span className="ws-pane-meta">Tách slide bằng ---</span>
            </div>
            <WorkspacePreviewActions
              onPresent={() => {
                void document.documentElement.requestFullscreen?.().catch(() => undefined);
                setPresenting(true);
              }}
              presentTitle={`Trình chiếu theo từng --- (${slides.length} slide)`}
            />
          </div>
          <div className="md-preview" dangerouslySetInnerHTML={{ __html: html }} />
        </section>
      </WorkspaceSplit>

      {presenting && (
        <MarkdownPresentation
          slides={slides}
          title={fileName || 'Markdown'}
          onClose={() => setPresenting(false)}
        />
      )}
    </>
  );
}

/**
 * Markdown workspace (two shapes): a plain single .md file (default), or a
 * project folder whose main document is main.md.
 */
export default function MarkdownPage() {
  const { fileId, folderId } = useParams<{ fileId?: string; folderId?: string }>();
  const [searchParams] = useSearchParams();
  const queryFileId = searchParams.get('file');
  const shareToken = searchParams.get('share');
  const rootKey = searchParams.get('root');

  useEffect(() => {
    document.title = 'Markdown Workspace — ORZ Games';
  }, []);

  return (
    <WorkspaceShell
      kind="markdown"
      routeFolderId={folderId ?? null}
      routeFileId={fileId ?? queryFileId ?? null}
      routeShareToken={shareToken}
      routeRootKey={rootKey}
    >
      <MarkdownPanes />
    </WorkspaceShell>
  );
}
