import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORY_LABELS } from '@/games/registry';
import type { GameMeta } from '@/games/types';
import { getGameHighScore } from '@/lib/storage';
import './GameCard.css';

interface GameCardProps {
  game: GameMeta;
}

export function GameCard({ game }: GameCardProps) {
  const highScore = getGameHighScore(game.id);
  const style = { '--card-accent': game.accentColor } as CSSProperties;

  return (
    <Link to={`/play/${game.id}`} className="game-card" style={style}>
      <div className="game-card-top">
        <span className="game-card-icon" aria-hidden="true">
          {game.icon}
        </span>

        <div className="game-card-badges">
          <span className="badge">{CATEGORY_LABELS[game.category]}</span>
          {game.engine && <span className="badge badge-engine">{game.engine}</span>}
          {game.source === 'webgl' && !game.engine && <span className="badge badge-engine">WebGL</span>}
          {highScore > 0 && <span className="badge badge-score">Best: {highScore}</span>}
        </div>
      </div>

      <div className="game-card-body">
        <h2 className="game-card-title">{game.title}</h2>
        <p className="game-card-tagline">{game.tagline}</p>

        {game.tags.length > 0 && (
          <div className="game-card-tags">
            {game.tags.map((tag) => (
              <span key={tag} className="game-card-tag">
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="game-card-footer">
        <span className="game-card-touch">
          {game.supportsTouch ? 'Desktop & Mobile' : 'Keyboard / Mouse'}
        </span>
        <span className="game-card-cta">Play now →</span>
      </div>
    </Link>
  );
}
