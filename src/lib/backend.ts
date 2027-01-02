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

export interface BackendFetchOptions extends RequestInit {
  timeoutMs?: number;
}

export async function backendFetch<T>(path: string, init: BackendFetchOptions = {}): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: externalSignal, ...fetchInit } = init;
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timeout = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(backendUrl(path), {
      credentials: 'same-origin',
      ...fetchInit,
      signal: controller.signal,
      headers: {
        ...(fetchInit.body ? { 'Content-Type': 'application/json' } : {}),
        ...(fetchInit.headers || {}),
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
  } catch (err) {
    if (timedOut) {
      throw new BackendRequestError(408, 'Request timed out. Please check your server connection.');
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export function backendFetchOrNull<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  return backendFetch<T>(path, init).catch(() => null);
}

const LOCAL_REALTIME_CHANNEL = 'orz-games:local-realtime';

interface RealtimeListener {
  topic: string;
  eventName: string;
  onPayload: (payload: unknown) => void;
  onOpen?: () => void;
  onDenied?: () => void;
  opened: boolean;
}

/**
 * Shared single-connection SSE multiplexer per browser tab.
 * All realtime topics (presence, DMs, group inbox, invites, matches, voice) share ONE
 * EventSource to `/realtime/stream?t=...`, preventing HTTP/1.1's 6-connection-per-origin
 * cap from starving fetch() calls like login and sending chat messages.
 */
const realtimeListeners = new Set<RealtimeListener>();
let sharedEventSource: EventSource | null = null;
let sharedBroadcastChannel: BroadcastChannel | null = null;
let activeTopicsKey = '';
let reconnectTimer: number | null = null;

function dispatchRealtimeMessage(topic: string, eventName: string, payload: unknown): void {
  for (const listener of [...realtimeListeners]) {
    if (listener.topic === topic && listener.eventName === eventName) {
      listener.onPayload(payload);
    }
  }
}

function notifyOpenedForTopics(requestedTopics: readonly string[], acceptedTopics: readonly string[]): void {
  const requestedSet = new Set(requestedTopics);
  const acceptedSet = new Set(acceptedTopics);
  for (const listener of [...realtimeListeners]) {
    if (!requestedSet.has(listener.topic)) continue;
    if (acceptedSet.has(listener.topic)) {
      if (!listener.opened) {
        listener.opened = true;
        listener.onOpen?.();
      }
    } else {
      listener.onDenied?.();
    }
  }
}

function notifyAllOpened(): void {
  for (const listener of [...realtimeListeners]) {
    if (!listener.opened) {
      listener.opened = true;
      listener.onOpen?.();
    }
  }
}

function ensureLocalChannel(): void {
  if (sharedBroadcastChannel || typeof BroadcastChannel === 'undefined') return;
  try {
    sharedBroadcastChannel = new BroadcastChannel(LOCAL_REALTIME_CHANNEL);
    sharedBroadcastChannel.onmessage = (event: MessageEvent) => {
      const data = event.data as { topic?: string; eventName?: string; payload?: unknown } | null;
      if (!data || !data.topic || !data.eventName) return;
      dispatchRealtimeMessage(data.topic, data.eventName, data.payload);
    };
  } catch {
    sharedBroadcastChannel = null;
  }
}

function syncSharedEventSource(): void {
  reconnectTimer = null;
  const topics = [...new Set([...realtimeListeners].map((l) => l.topic))].sort();
  const nextKey = topics.join('\n');

  if (topics.length === 0) {
    sharedEventSource?.close();
    sharedEventSource = null;
    activeTopicsKey = '';
    sharedBroadcastChannel?.close();
    sharedBroadcastChannel = null;
    return;
  }

  ensureLocalChannel();

  if (
    nextKey === activeTopicsKey &&
    sharedEventSource &&
    sharedEventSource.readyState !== EventSource.CLOSED
  ) {
    if (sharedEventSource.readyState === EventSource.OPEN) {
      notifyAllOpened();
    }
    return;
  }

  sharedEventSource?.close();
  sharedEventSource = null;
  activeTopicsKey = nextKey;

  const params = new URLSearchParams();
  for (const topic of topics) params.append('t', topic);

  try {
    const source = new EventSource(backendUrl(`/realtime/stream?${params.toString()}`), {
      withCredentials: true,
    });
    sharedEventSource = source;

    source.addEventListener('msg', (event: MessageEvent) => {
      try {
        const frame = JSON.parse(event.data) as {
          topic?: string;
          eventName?: string;
          payload?: unknown;
        };
        if (frame.topic && frame.eventName) {
          dispatchRealtimeMessage(frame.topic, frame.eventName, frame.payload);
        }
      } catch {
        // Ignore malformed frames
      }
    });

    source.addEventListener('ready', (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as { topics?: unknown };
        if (Array.isArray(data?.topics)) {
          const accepted = data.topics.filter((t): t is string => typeof t === 'string');
          notifyOpenedForTopics(topics, accepted);
          return;
        }
      } catch {
        // Fall through to generic ready notification
      }
      notifyAllOpened();
    });

    source.onerror = () => {
      if (source !== sharedEventSource) return;
      if (source.readyState === EventSource.CLOSED) {
        sharedEventSource = null;
        activeTopicsKey = '';
        // Allow queued signals to flush via BroadcastChannel fallback when backend SSE is unreachable.
        if (sharedBroadcastChannel) notifyAllOpened();
      }
    };
  } catch {
    notifyAllOpened();
  }
}

function scheduleSharedSync(): void {
  if (reconnectTimer !== null) return;
  reconnectTimer = window.setTimeout(syncSharedEventSource, 25);
}

/**
 * Subscribe to a server-sent realtime topic over the tab's shared multiplexed SSE stream.
 */
export function subscribeRealtimeTopic<T>(
  topic: string,
  eventName: string,
  onPayload: (payload: T) => void,
  onOpen?: () => void,
  onDenied?: () => void,
): () => void {
  const entry: RealtimeListener = {
    topic,
    eventName,
    onPayload: (payload) => onPayload(payload as T),
    onOpen,
    onDenied,
    opened: false,
  };
  realtimeListeners.add(entry);
  scheduleSharedSync();

  return () => {
    realtimeListeners.delete(entry);
    scheduleSharedSync();
  };
}

/**
 * Publish a realtime-only payload (voice signaling / rings / group inbox
 * wake-ups). Durable data must still be written through REST first; the
 * backend relays this payload to current subscribers of `topic`.
 * Falls back to same-origin BroadcastChannel only if the backend relay fails.
 */
export async function publishRealtime(
  topic: string,
  eventName: string,
  payload: unknown,
  options?: { timeoutMs?: number },
): Promise<void> {
  try {
    await backendFetch('/realtime/publish', {
      method: 'POST',
      timeoutMs: options?.timeoutMs,
      body: JSON.stringify({ topic, eventName, payload }),
    });
  } catch {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const bc = new BroadcastChannel(LOCAL_REALTIME_CHANNEL);
        bc.postMessage({ topic, eventName, payload });
        bc.close();
      } catch {
        // Best-effort live wake-up; durable REST state + polling will reconcile.
      }
    }
  }
}
