import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { setMusicTrack, startMusic, stopMusic } from '@/lib/audioAssets';
import { createGameStorage } from '@/lib/storage';
import type { GameComponentProps, GameMeta } from './types';
import './EmbeddedGame.css';

type EmbeddedGameMeta = GameMeta & { url: string };

function targetOriginFor(url: string): string {
  try {
    return new URL(url, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
}

function readScore(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).score;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value;
}

/**
 * Builds a React component that plays an externally built game (Godot/Unity
 * WebGL export, itch.io embed, …) inside an iframe filling the game stage.
 *
 * Score bridge — the embedded page can report progress to the hub HUD with:
 *
 * ```js
 * window.parent.postMessage({ type: 'orz:score', score: 1200 }, '*');
 * window.parent.postMessage({ type: 'orz:highscore', score: 1200 }, '*');
 * ```
 *
 * (`orz:score` updates the live HUD score; `orz:highscore` persists a
 * personal best under this game's storage namespace.) Messages are only
 * accepted from this exact iframe and its exact origin.
 */
export function createEmbeddedGame(
  meta: EmbeddedGameMeta,
): (props: GameComponentProps) => ReactElement {
  const storage = createGameStorage(meta.id);
  const shouldMuteMusic = meta.muteBackgroundMusic ?? true;

  function EmbeddedGame({ onScoreChange, onHighScoreChange }: GameComponentProps) {
    const frameRef = useRef<HTMLIFrameElement>(null);
    const [loaded, setLoaded] = useState(false);
    const callbacksRef = useRef({ onScoreChange, onHighScoreChange });
    callbacksRef.current = { onScoreChange, onHighScoreChange };

    const targetOrigin = useMemo(() => targetOriginFor(meta.url), [meta.url]);
    const isRemote = useMemo(() => {
      try {
        return new URL(meta.url, window.location.origin).origin !== window.location.origin;
      } catch {
        return false;
      }
    }, [meta.url]);

    // Embedded builds usually carry their own audio: pause the hub loop
    // while playing and hand the hub track back when leaving/restarting.
    useEffect(() => {
      if (!shouldMuteMusic) return;
      stopMusic();
      return () => {
        setMusicTrack('hub');
        startMusic();
      };
    }, []);

    // Never trap the player behind the loading overlay if the host blocks
    // framing or `onLoad` never fires.
    useEffect(() => {
      const timer = window.setTimeout(() => setLoaded(true), 8000);
      return () => window.clearTimeout(timer);
    }, []);

    useEffect(() => {
      const onMessage = (event: MessageEvent) => {
        if (event.origin !== targetOrigin) return;
        if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
        const data = event.data as Record<string, unknown> | null;
        if (!data || typeof data !== 'object') return;
        const score = readScore(data);
        if (score === null || score <= 0) return;
        if (data.type === 'orz:score' || data.type === 'score') {
          callbacksRef.current.onScoreChange?.(score);
        } else if (data.type === 'orz:highscore' || data.type === 'highscore') {
          if (storage.saveHighScore(score)) {
            callbacksRef.current.onHighScoreChange?.(storage.getHighScore());
          }
          callbacksRef.current.onScoreChange?.(score);
        }
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    }, [targetOrigin]);

    return (
      <div className="embedded-game">
        <iframe
          ref={frameRef}
          className="embedded-game-frame"
          src={meta.url}
          title={`${meta.title} (embedded game)`}
          {...(isRemote
            ? { sandbox: 'allow-scripts allow-same-origin allow-popups allow-forms allow-pointer-lock' }
            : {})}
          allow="fullscreen; autoplay; gamepad; cross-origin-isolated"
          onLoad={() => setLoaded(true)}
        />
        {!loaded && (
          <div className="embedded-game-loading" role="status">
            <span className="embedded-game-loading-spinner" aria-hidden="true" />
            <span>Loading {meta.title}…</span>
            <span className="embedded-game-loading-hint">
              First load downloads the WebGL build (can take a few seconds). If
              nothing appears,{' '}
              <a href={meta.url} target="_blank" rel="noreferrer">
                open the game directly ↗
              </a>
            </span>
          </div>
        )}
      </div>
    );
  }

  return EmbeddedGame;
}
