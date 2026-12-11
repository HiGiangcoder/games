import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORY_LABELS } from '@/games/registry';
import type { GameMeta } from '@/games/types';
import './GameShell.css';

interface GameShellProps {
  game: GameMeta;
  score: number | null;
  highScore: number;
  onRestart: () => void;
  children: ReactNode;
}

export function GameShell({ game, score, highScore, onRestart, children }: GameShellProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be unavailable on some mobile browsers
    }
  }, []);

  return (
    <main className="container game-shell">
      <div className="game-shell-bar">
        <div className="game-shell-left">
          <Link to="/" className="btn btn-ghost" aria-label="Back to game hub">
            ← Hub
          </Link>

          <div className="game-shell-title-group">
            <span className="game-shell-icon" aria-hidden="true">
              {game.icon}
            </span>
            <h1 className="game-shell-title">{game.title}</h1>
            <span className="badge">{CATEGORY_LABELS[game.category]}</span>
          </div>
        </div>

        <div className="game-shell-hud">
          {score !== null && (
            <div className="hud-stat">
              <span className="hud-stat-label">Score</span>
              <span className="hud-stat-value">{score}</span>
            </div>
          )}

          {highScore > 0 && (
            <div className="hud-stat hud-stat-best">
              <span className="hud-stat-label">Best</span>
              <span className="hud-stat-value">{highScore}</span>
            </div>
          )}
        </div>

        <div className="game-shell-actions">
          {game.url && (
            <a
              href={game.url}
              target="_blank"
              rel="noreferrer"
              className="btn"
              aria-label={`Open ${game.title} directly`}
            >
              Open ↗
            </a>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => setShowControls((v) => !v)}
            aria-expanded={showControls}
          >
            {showControls ? 'Hide Controls' : 'Controls'}
          </button>
          <button type="button" className="btn" onClick={onRestart}>
            ↻ Restart
          </button>
          <button type="button" className="btn" onClick={toggleFullscreen}>
            {isFullscreen ? 'Exit Fullscreen' : '⛶ Fullscreen'}
          </button>
        </div>
      </div>

      {showControls && game.controls.length > 0 && (
        <div className="game-shell-controls" aria-label="Game controls">
          {game.controls.map((hint) => (
            <span key={`${hint.keys}-${hint.action}`} className="control-item">
              <kbd className="kbd">{hint.keys}</kbd>
              <span>{hint.action}</span>
            </span>
          ))}
        </div>
      )}

      <section ref={stageRef} className="game-shell-stage" aria-label={`${game.title} game stage`}>
        {children}
      </section>

      <p className="game-shell-description">{game.description}</p>
    </main>
  );
}
