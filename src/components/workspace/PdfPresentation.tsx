import { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export interface PdfPresentationProps {
  pdfUrl: string;
  title: string;
  onClose: () => void;
}

export default function PdfPresentation({ pdfUrl, title, onClose }: PdfPresentationProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // Load PDF document
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);
    setPageNum(1);

    const loadingTask = pdfjsLib.getDocument({ url: pdfUrl });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          void doc.cleanup();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Không tải được PDF để trình chiếu.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy().catch(() => undefined);
      if (loadedDoc) void loadedDoc.cleanup();
    };
  }, [pdfUrl]);

  // Observe stage size so canvas always fits crisply on resize / fullscreen toggle
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      const rect = stage.getBoundingClientRect();
      setStageSize({ w: Math.max(0, rect.width - 32), h: Math.max(0, rect.height - 24) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // Render active page onto canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || stageSize.w <= 0 || stageSize.h <= 0) return;
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.min(stageSize.w / baseViewport.width, stageSize.h / baseViewport.height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const cssViewport = page.getViewport({ scale: fitScale });
        const renderViewport = page.getViewport({ scale: fitScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        await renderTask.promise;
      } catch (err: unknown) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        if (name !== 'RenderingCancelledException') {
          setError(err instanceof Error ? err.message : 'Lỗi hiển thị trang PDF.');
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNum, stageSize.w, stageSize.h]);

  const goPrev = useCallback(() => setPageNum((p) => Math.max(1, p - 1)), []);
  const goNext = useCallback(
    () => setPageNum((p) => Math.min(Math.max(1, numPages), p + 1)),
    [numPages],
  );

  const toggleFullscreen = useCallback(() => {
    const el = overlayRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void el.requestFullscreen?.().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!document.fullscreenElement) {
          e.preventDefault();
          onClose();
        }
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
        setPageNum(1);
      } else if (e.key === 'End' && numPages > 0) {
        e.preventDefault();
        setPageNum(numPages);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, numPages, onClose, toggleFullscreen]);

  const progress = numPages > 0 ? (pageNum / numPages) * 100 : 0;

  return (
    <div
      ref={overlayRef}
      className="latex-present-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Trình chiếu ${title}`}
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
        ref={stageRef}
        className="latex-present-stage"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / rect.width;
          if (relX < 0.3) goPrev();
          else goNext();
        }}
      >
        {loading && <p className="latex-present-status">Đang tải PDF…</p>}
        {error && (
          <p className="latex-present-status latex-present-error" role="alert">
            {error}
          </p>
        )}
        <canvas
          ref={canvasRef}
          className="latex-present-canvas"
          style={{ display: loading || error ? 'none' : 'block' }}
        />
      </div>

      <div className="latex-present-progress" aria-hidden="true">
        <div className="latex-present-progress-fill" style={{ width: `${progress}%` }} />
      </div>

      <footer className="latex-present-hud">
        <span className="latex-present-title" title={title}>
          {title}
        </span>
        <div className="latex-present-nav">
          <button type="button" className="btn" disabled={pageNum <= 1} onClick={goPrev} title="Trang trước (←)">
            ← Trước
          </button>
          <span className="latex-present-counter">
            {numPages > 0 ? `${pageNum} / ${numPages}` : '—'}
          </span>
          <button
            type="button"
            className="btn"
            disabled={numPages === 0 || pageNum >= numPages}
            onClick={goNext}
            title="Trang tiếp (→ / Space)"
          >
            Tiếp →
          </button>
        </div>
        <div className="latex-present-right">
          <button type="button" className="btn" onClick={toggleFullscreen} title="Toàn màn hình (F)">
            {isFullscreen ? '⤢ Thu nhỏ' : '⛶ Toàn màn hình'}
          </button>
          <button type="button" className="btn" onClick={onClose} title="Thoát trình chiếu (Esc)">
            ✕ Thoát
          </button>
        </div>
      </footer>
    </div>
  );
}
