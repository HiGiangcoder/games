import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { GAMES } from '@/games/registry';
import { getAuthUsername, getProfile, signOutUser, subscribeAuth, subscribeProfile } from '@/lib/auth';
import { AuthModal } from '@/components/AuthModal';
import { NotificationBell } from '@/components/InboxModal';
import './Header.css';

export function Header() {
  const playableCount = GAMES.filter((g) => (g.status ?? 'playable') !== 'coming-soon').length;
  const [user, setUser] = useState<string | null>(() => getAuthUsername());
  const [displayName, setDisplayName] = useState<string | null>(() => getProfile().displayName);
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => subscribeAuth(setUser), []);
  useEffect(() => subscribeProfile((profile) => setDisplayName(profile.displayName)), []);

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
