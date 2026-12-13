/**
 * Ambient-motion governor.
 *
 * Decorative motion is only allowed while the page is genuinely being used:
 * the tab is visible, the window is focused, the pointer is inside the page
 * and the user touched the page within the last few seconds. Everything else
 * freezes completely - CSS animations are paused via `body.orz-ambient-on`,
 * and canvas loops unsubscribe from `subscribeAmbient`. Being in a game is
 * not special: the header's snowflake toggle is the only manual override.
 *
 * A freshly opened (or background) tab therefore costs no continuous CPU work.
 * Users can also force the frozen state permanently with the header's
 * snowflake "CPU & RAM saver" toggle, which is persisted.
 */

import { createGameStorage } from '@/lib/storage';

/** How long motion keeps running after the last user input. */
const AMBIENT_GRACE_MS = 3000;

/** Ignore repeat pointer events while a grace window is already open. */
const REACTIVATE_THROTTLE_MS = 500;

const uiStorage = createGameStorage('ui');
const FREEZE_KEY = 'cpuSaverMode';

type AmbientListener = (active: boolean) => void;
type FreezeListener = (frozen: boolean) => void;

const listeners = new Set<AmbientListener>();
const freezeListeners = new Set<FreezeListener>();

let active = false;
let frozen = uiStorage.get<boolean>(FREEZE_KEY, false);
let pointerInside = false;
let lastActivation = 0;
let graceTimer: number | null = null;
let attached = false;

function clearGraceTimer(): void {
  if (graceTimer !== null) {
    window.clearTimeout(graceTimer);
    graceTimer = null;
  }
}

function setActive(next: boolean): void {
  if (active === next) return;
  active = next;
  document.body.classList.toggle('orz-ambient-on', next);
  for (const listener of listeners) listener(next);
}

function deactivateNow(): void {
  clearGraceTimer();
  setActive(false);
}

function activate(): void {
  if (typeof document === 'undefined') return;
  if (document.hidden || frozen || !pointerInside) return;

  const now = performance.now();
  if (active && now - lastActivation < REACTIVATE_THROTTLE_MS) return;
  lastActivation = now;
  setActive(true);
  clearGraceTimer();
  graceTimer = window.setTimeout(() => {
    graceTimer = null;
    setActive(false);
  }, AMBIENT_GRACE_MS);
}

export function isAmbientActive(): boolean {
  return active;
}

/** Subscribe to motion on/off changes. Returns an unsubscribe function. */
export function subscribeAmbient(listener: AmbientListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isFreezeMode(): boolean {
  return frozen;
}

/** Manual "CPU & RAM saver" switch; persisted across reloads. */
export function setFreezeMode(next: boolean): void {
  if (frozen === next) return;
  frozen = next;
  uiStorage.set(FREEZE_KEY, next);
  if (next) deactivateNow();
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('orz-freeze', next);
  }
  for (const listener of freezeListeners) listener(next);
}

export function subscribeFreezeMode(listener: FreezeListener): () => void {
  freezeListeners.add(listener);
  return () => {
    freezeListeners.delete(listener);
  };
}

export function initAmbientMotion(): () => void {
  if (attached || typeof window === 'undefined') return () => undefined;
  attached = true;

  if (typeof document !== 'undefined') {
    document.body.classList.toggle('orz-freeze', frozen);
  }

  const onPointerActivity = () => {
    pointerInside = true;
    activate();
  };
  const onActivity = () => activate();

  const onPointerLeave = (event: PointerEvent) => {
    // Child-to-child transitions also fire pointerleave; only treat a null
    // relatedTarget (cursor truly left the page/window) as leaving.
    if (event.relatedTarget !== null) return;
    pointerInside = false;
    deactivateNow();
  };

  // Older engines only report leaving the window through `mouseout`.
  const onMouseOut = (event: MouseEvent) => {
    if (event.relatedTarget !== null) return;
    pointerInside = false;
    deactivateNow();
  };

  const onWindowBlur = () => {
    pointerInside = false;
    deactivateNow();
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      pointerInside = false;
      deactivateNow();
    }
  };

  window.addEventListener('pointermove', onPointerActivity, { passive: true });
  window.addEventListener('pointerdown', onPointerActivity, { passive: true });
  window.addEventListener('touchstart', onPointerActivity, { passive: true });
  window.addEventListener('keydown', onActivity, { passive: true });
  window.addEventListener('wheel', onActivity, { passive: true });
  window.addEventListener('scroll', onActivity, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerLeave);
  document.addEventListener('mouseout', onMouseOut);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // A tab restored from the bfcache must not resume with a stale class.
  deactivateNow();

  return () => {
    attached = false;
    clearGraceTimer();
    window.removeEventListener('pointermove', onPointerActivity);
    window.removeEventListener('pointerdown', onPointerActivity);
    window.removeEventListener('touchstart', onPointerActivity);
    window.removeEventListener('keydown', onActivity);
    window.removeEventListener('wheel', onActivity);
    window.removeEventListener('scroll', onActivity);
    document.documentElement.removeEventListener('pointerleave', onPointerLeave);
    document.removeEventListener('mouseout', onMouseOut);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    pointerInside = false;
    setActive(false);
  };
}
