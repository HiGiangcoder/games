import {
  Children,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createGameStorage } from '@/lib/storage';

const uiStorage = createGameStorage('workspace');

const MIN_PCT = 18;
const MAX_PCT = 82;
const KEY_STEP = 2;
const KEY_STEP_LARGE = 8;

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.min(MAX_PCT, Math.max(MIN_PCT, value));
}

interface WorkspaceSplitProps {
  /** Storage key suffix so each workspace remembers its own split. */
  storageKey: string;
  /** Left pane then right pane. */
  children: ReactNode;
}

/**
 * Two-pane document layout with a draggable Source/Preview divider.
 * The divider position lives in the `--ws-split-left` CSS variable and is
 * persisted per workspace through namespaced localStorage.
 */
export function WorkspaceSplit({ storageKey, children }: WorkspaceSplitProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [leftPct, setLeftPct] = useState<number>(() => clampPct(uiStorage.get<number>(storageKey, 50)));
  const [dragging, setDragging] = useState(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = wrapperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    setLeftPct(clampPct(((clientX - rect.left) / rect.width) * 100));
  }, []);

  useEffect(() => {
    if (dragging) return;
    uiStorage.set(storageKey, Math.round(leftPct));
  }, [storageKey, leftPct, dragging]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(event.clientX);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setLeftPct((value) => clampPct(value - step));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setLeftPct((value) => clampPct(value + step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setLeftPct(50);
    }
  };

  const style = { '--ws-split-left': `${leftPct}%` } as CSSProperties;
  const panes = Children.toArray(children);

  return (
    <div
      ref={wrapperRef}
      className={`ws-split ${dragging ? 'is-dragging' : ''}`}
      style={style}
      data-left={Math.round(leftPct)}
    >
      {panes[0]}
      <div
        className="ws-split-handle"
        role="separator"
        aria-label="Kéo để đổi độ rộng Source / Preview"
        aria-orientation="vertical"
        aria-valuemin={MIN_PCT}
        aria-valuemax={MAX_PCT}
        aria-valuenow={Math.round(leftPct)}
        tabIndex={0}
        title="Kéo sang trái/phải · nhấp đúp để cân bằng"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => setLeftPct(50)}
      >
        <span className="ws-split-grip" aria-hidden="true" />
      </div>
      {panes.slice(1)}
    </div>
  );
}
