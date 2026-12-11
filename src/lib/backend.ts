/**
 * Client for the self-hosted ORZ Games API (same origin in production:
 * nginx proxies /api and /realtime to the orz-api service on the VPS).
 *
 * The previous previous implementation exposed the same conceptual
 * operations (auth session, REST tables, realtime channels). This module
 * keeps the frontend contracts used across the app while moving every
 * request and realtime event to the operator-owned backend.
 */

const DEFAULT_TIMEOUT_MS = 15_000;

export interface BackendErrorBody {
  error?: string;
}

export class BackendRequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'BackendRequestError';
  }
}

/**
 * Whether the self-hosted backend is expected to be reachable at the
 * configured API base. In production the API is same-origin, so this is
 * always true; the Vite dev server can point at a local API instance via
 * pass-through proxy or VITE_API_BASE_URL.
 */
export const API_BASE_URL: string = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || ''
).replace(/\/$/, '');

export const isOnlineEnabled = true;

export function backendUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${clean}`;
}

export async function backendFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const response = await fetch(backendUrl(path), {
      credentials: 'same-origin',
      ...init,
      signal: controller.signal,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { error: text };
      }
    }
    if (!response.ok) {
      const message =
        parsed && typeof parsed === 'object' && 'error' in (parsed as BackendErrorBody)
          ? String((parsed as BackendErrorBody).error || `Request failed (${response.status}).`)
          : `Request failed (${response.status}).`;
      throw new BackendRequestError(response.status, message);
    }
    return parsed as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function backendFetchOrNull<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  return backendFetch<T>(path, init).catch(() => null);
}

/**
 * Subscribe to a server-sent realtime topic. `topic` is the opaque channel
 * name used by the backend (e.g. `dm:{userId}`, `match:{id}`,
 * `voice-dm:alice:bob`). Events arrive as named SSE events; handlers receive
 * the JSON payload exactly as the previous broadcast payloads did.
 */
export function subscribeRealtimeTopic<T>(
  topic: string,
  eventName: string,
  onPayload: (payload: T) => void,
  onOpen?: () => void,
): () => void {
  let closed = false;
  let source: EventSource | null = null;
  try {
    source = new EventSource(backendUrl(`/realtime/${encodeURIComponent(topic)}`), {
      withCredentials: true,
    });
  } catch {
    return () => undefined;
  }

  const handle = (event: MessageEvent) => {
    if (closed) return;
    try {
      const payload = JSON.parse(event.data) as T;
      onPayload(payload);
    } catch {
      // Ignore malformed frames; REST/polling reconciliation remains authoritative.
    }
  };

  source.addEventListener(eventName, handle as EventListener);
  source.onopen = () => {
    if (!closed) onOpen?.();
  };

  return () => {
    closed = true;
    source?.removeEventListener(eventName, handle as EventListener);
    source?.close();
    source = null;
  };
}

/**
 * Publish a realtime-only payload (voice signaling / rings / group inbox
 * wake-ups). Durable data must still be written through REST first; the
 * backend relays this payload to current subscribers of `topic`.
 */
export async function publishRealtime(topic: string, eventName: string, payload: unknown): Promise<void> {
  try {
    await backendFetch('/realtime/publish', {
      method: 'POST',
      body: JSON.stringify({ topic, eventName, payload }),
    });
  } catch {
    // Best-effort live wake-up; durable REST state + polling will reconcile.
  }
}
