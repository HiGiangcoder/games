/**
 * Ambient-motion governor.
 *
 * Decorative motion runs whenever the tab is visible, unless the user has
 * turned on the manual CPU & RAM saver (snowflake) switch. With saver mode ON
 * everything decorative is frozen permanently: CSS animations stay paused via
 * `body.orz-freeze`, canvas loops never start, and the hub unmounts its
 * heaviest decorations (zodiac marquee, showcase carousel, moon light rays).
 * With saver mode OFF the effects keep running continuously — they only pause
 * while the tab is in the background and resume the moment it becomes visible
 * again (no idle auto-stop).
 */

import { useEffect, useState } from 'react';
import { createGameStorage } from '@/lib/storage';

/** Ignore repeat activation events inside this window. */
const REACTIVATE_THROTTLE_MS = 500;

const uiStorage = createGameStorage('ui');
const FREEZE_KEY = 'cpuSaverMode';

type AmbientListener = (active: boolean) => void;
type FreezeListener = (frozen: boolean) => void;

const listeners = new Set<AmbientListener>();
const freezeListeners = new Set<FreezeListener>();

let active = false;
let frozen = uiStorage.get<boolean>(FREEZE_KEY, true);
let lastActivation = 0;
let attached = false;

function setActive(next: boolean): void {
  if (active === next) return;
  active = next;
  document.body.classList.toggle('orz-ambient-on', next);
  for (const listener of listeners) listener(next);
}

function activate(): void {
  if (typeof document === 'undefined') return;
  if (document.hidden || frozen) return;

  const now = performance.now();
  if (active && now - lastActivation < REACTIVATE_THROTTLE_MS) return;
  lastActivation = now;
  setActive(true);
}

function deactivateNow(): void {
  setActive(false);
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
  if (next) {
    deactivateNow();
  } else {
    // Resume immediately so effects come back to life without waiting for the
    // next pointer/key event.
    activate();
  }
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

/** React hook mirroring the freeze switch (for mount/unmount gating). */
export function useFreezeMode(): boolean {
  const [value, setValue] = useState(isFreezeMode);
  useEffect(() => subscribeFreezeMode(setValue), []);
  return value;
}

export function initAmbientMotion(): () => void {
  if (attached || typeof window === 'undefined') return () => undefined;
  attached = true;

  if (typeof document !== 'undefined') {
    document.body.classList.toggle('orz-freeze', frozen);
  }

  const onActivity = () => activate();

  const onVisibilityChange = () => {
    if (document.hidden) {
      deactivateNow();
    } else {
      activate();
    }
  };

  window.addEventListener('pointermove', onActivity, { passive: true });
  window.addEventListener('pointerdown', onActivity, { passive: true });
  window.addEventListener('touchstart', onActivity, { passive: true });
  window.addEventListener('keydown', onActivity, { passive: true });
  window.addEventListener('wheel', onActivity, { passive: true });
  window.addEventListener('scroll', onActivity, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Start in the right state for the current visibility/freeze combination.
  activate();

  return () => {
    attached = false;
    window.removeEventListener('pointermove', onActivity);
    window.removeEventListener('pointerdown', onActivity);
    window.removeEventListener('touchstart', onActivity);
    window.removeEventListener('keydown', onActivity);
    window.removeEventListener('wheel', onActivity);
    window.removeEventListener('scroll', onActivity);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    setActive(false);
  };
}
