import { useEffect, useState, type ReactNode } from 'react';
import type { GameExtraStat, GameMeta } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { SimpleMarkdown } from './SimpleMarkdown';
import './GameShell.css';

const uiStorage = createGameStorage('ui');
const CONTROLS_DEFAULT_HIDDEN_KEY = 'controlsDefaultHidden';

function defaultControlsVisible(): boolean {
  return !uiStorage.get<boolean>(CONTROLS_DEFAULT_HIDDEN_KEY, false);
}

interface GameShellProps {
  game: GameMeta;
  score: number | null;
  highScore: number;
  extraStats?: GameExtraStat[];
  onRestart: () => void;
  children: ReactNode;
}

/**
 * Page chrome around a game. Navigation, title, controls toggle and fullscreen
 * live in the site header; score/time/mines + restart sit in a compact stats
 * row below the stage so the game itself stays the focus.
 */
export function GameShell({ game, score, highScore, extraStats = [], onRestart, children }: GameShellProps) {
  const [showControls, setShowControls] = useState<boolean>(() => defaultControlsVisible());

  useEffect(() => {
    setShowControls(defaultControlsVisible());
  }, [game.id]);

  // The header's "Controls" button toggles the hints row via this event.
  useEffect(() => {
    const onToggle = (e: Event) => {
      const detail = (e as CustomEvent<boolean | undefined>).detail;
      setShowControls((prev) => (typeof detail === 'boolean' ? detail : !prev));
    };
    window.addEventListener('orz:toggle-controls', onToggle);
    return () => window.removeEventListener('orz:toggle-controls', onToggle);
  }, []);

  return (
    <main className="container game-shell">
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

      <div className="game-shell-body">
        <div className="game-shell-stats">
          {score !== null && (
            <span className="hud-stat">
              <span className="hud-stat-label">Score</span>
              <span className="hud-stat-value">{score}</span>
            </span>
          )}

          {highScore > 0 && (
            <span className="hud-stat hud-stat-best">
              <span className="hud-stat-label">Best</span>
              <span className="hud-stat-value">{highScore}</span>
            </span>
          )}

          {extraStats.map((stat) => (
            <span className="hud-stat" key={stat.label}>
              <span className="hud-stat-label">{stat.label}</span>
              <span className="hud-stat-value">{stat.value}</span>
            </span>
          ))}

          {game.url && (
            <a href={game.url} target="_blank" rel="noreferrer" className="btn" aria-label={`Open ${game.title} directly`}>
              Open ↗
            </a>
          )}

          <button type="button" className="btn" onClick={onRestart}>
            ↻ Restart
          </button>
        </div>

        <section className="game-shell-stage" aria-label={`${game.title} game stage`}>
          {children}
        </section>
      </div>

      {game.readme ? (
        <SimpleMarkdown content={game.readme} />
      ) : (
        <p className="game-shell-description">{game.description}</p>
      )}
    </main>
  );
}
