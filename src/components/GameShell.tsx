import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameMeta } from '@/games/types';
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
  children: ReactNode;
}

/**
 * Page chrome around a game. Navigation, title, controls toggle and fullscreen
 * live in the site header. Scoring is the game's own concern — games render
 * their HUD (see GameHud) and persist their own best, never through the shell.
 * Restart/reset live in the per-game ⚙ menu (see GameSettingsMenu).
 */
export function GameShell({ game, children }: GameShellProps) {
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

  // Per-game minimum stage size from config (`window.width/height` in px).
  // CSS vars so the stylesheet keeps full control of clamping to the screen.
  const windowStyle = {
    ...(game.window?.width ? { '--game-window-min-w': `${game.window.width}px` } : {}),
    ...(game.window?.height ? { '--game-window-min-h': `${game.window.height}px` } : {}),
  } as CSSProperties;

  return (
    <main className="container game-shell" style={windowStyle}>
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
