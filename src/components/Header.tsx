import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { GAMES, getGameById } from '@/games/registry';
import { getAuthUsername, getProfile, signOutUser, subscribeAuth, subscribeProfile } from '@/lib/auth';
import { AuthModal } from '@/components/AuthModal';
import { NotificationBell } from '@/components/InboxModal';
import './Header.css';

export function Header() {
  const playableCount = GAMES.filter((g) => (g.status ?? 'playable') !== 'coming-soon').length;
  const location = useLocation();
  const inGame = location.pathname.startsWith('/play/');
  const game = inGame ? getGameById(location.pathname.split('/')[2]) : undefined;
  const [user, setUser] = useState<string | null>(() => getAuthUsername());
  const [displayName, setDisplayName] = useState<string | null>(() => getProfile().displayName);
  const [authOpen, setAuthOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => subscribeAuth(setUser), []);
  useEffect(() => subscribeProfile((profile) => setDisplayName(profile.displayName)), []);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleToggleControls = () => {
    const next = !controlsOpen;
    setControlsOpen(next);
    window.dispatchEvent(new CustomEvent<boolean>('orz:toggle-controls', { detail: next }));
  };

  const handleFullscreen = async () => {
    const el = document.querySelector<HTMLElement>('.game-shell-stage');
    try {
      if (!document.fullscreenElement) {
        await el?.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be unavailable on some mobile browsers
    }
  };

  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <div className="site-header-left">
          <Link to="/" className="brand-link" aria-label="ORZ Games Home">
            <span className="brand-mark" aria-hidden="true">
              🎮
            </span>
            <span>
              ORZ <span className="brand-accent">Games</span>
            </span>
          </Link>

          {inGame && game && (
            <>
              <Link to="/" className="btn btn-ghost header-hub-btn" aria-label="Back to game hub">
                ← Hub
              </Link>
              <h1 className="header-game-title">
                <span aria-hidden="true">{game.icon}</span>
                {game.title}
              </h1>
            </>
          )}
        </div>

        <div className="header-meta">
          {inGame && (
            <>
              <button
                type="button"
                className="btn btn-ghost header-game-btn"
                onClick={handleToggleControls}
                aria-expanded={controlsOpen}
              >
                {controlsOpen ? 'Hide Controls' : 'Controls'}
              </button>
              <button
                type="button"
                className="btn btn-ghost header-game-btn"
                onClick={() => void handleFullscreen()}
              >
                {isFullscreen ? '⛶ Exit' : '⛶ Fullscreen'}
              </button>
            </>
          )}

          <NavLink
            to="/settings"
            className={({ isActive }) => `btn btn-ghost header-settings-btn ${isActive ? 'header-settings-active' : ''}`}
            aria-label="Settings"
          >
            ⚙ Settings
          </NavLink>
          <span className="header-pill">
            <span className="header-dot" aria-hidden="true" />
            {playableCount} {playableCount === 1 ? 'Game' : 'Games'} Ready
          </span>
          <NotificationBell />
          {user ? (
            <>
              <Link to="/settings" className="header-user" title={user ? `Logged in as ${user}` : undefined}>
                👤 {displayName ?? user}
              </Link>
              <button
                type="button"
                className="btn"
                onClick={() => void signOutUser()}
              >
                Logout
              </button>
            </>
          ) : (
            <button type="button" className="btn" onClick={() => setAuthOpen(true)}>
              Login
            </button>
          )}
        </div>
      </div>
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={(username) => {
          setUser(username);
          setAuthOpen(false);
        }}
      />
    </header>
  );
}
