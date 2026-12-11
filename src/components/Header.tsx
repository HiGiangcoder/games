import { Link } from 'react-router-dom';
import { GAMES } from '@/games/registry';
import './Header.css';

export function Header() {
  const playableCount = GAMES.filter((g) => (g.status ?? 'playable') !== 'coming-soon').length;

  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Link to="/" className="brand-link" aria-label="ORZ Games Home">
          <span className="brand-mark" aria-hidden="true">
            🎮
          </span>
          <span>
            ORZ <span className="brand-accent">Games</span>
          </span>
        </Link>

        <div className="header-meta">
          <span className="header-pill">
            <span className="header-dot" aria-hidden="true" />
            {playableCount} {playableCount === 1 ? 'Game' : 'Games'} Ready
          </span>
        </div>
      </div>
    </header>
  );
}
