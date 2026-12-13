import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { GAMES, getGameById } from '@/games/registry';
import { getAuthUsername, getProfile, signOutUser, subscribeAuth, subscribeProfile } from '@/lib/auth';
import { getPresenceSnapshot, subscribePresence } from '@/lib/presence';
import { createGameStorage } from '@/lib/storage';
import { AuthModal } from '@/components/AuthModal';
import { GameSettingsMenu } from '@/components/GameSettingsMenu';
import { UserAvatar } from '@/components/UserAvatar';
import './Header.css';

const uiStorage = createGameStorage('ui');
const CONTROLS_DEFAULT_HIDDEN_KEY = 'controlsDefaultHidden';

function defaultControlsVisible(): boolean {
  return !uiStorage.get<boolean>(CONTROLS_DEFAULT_HIDDEN_KEY, false);
}

function parseGameSlug(pathname: string): string | undefined {
  const raw = pathname.split('/')[2];
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function Header() {
  const playableCount = GAMES.filter((g) => (g.status ?? 'playable') !== 'coming-soon').length;
  const location = useLocation();
  const navigate = useNavigate();
  const inGame = location.pathname.startsWith('/play/');
  const game = inGame ? getGameById(parseGameSlug(location.pathname)) : undefined;
  /** Last route before Settings, so the Settings button can send you back there. */
  const prevPathRef = useRef('/');
  const [user, setUser] = useState<string | null>(() => getAuthUsername());
  const [displayName, setDisplayName] = useState<string | null>(() => getProfile().displayName);
  const [avatar, setAvatar] = useState<string | null>(() => getProfile().avatar);
  const [isAdmin, setIsAdmin] = useState<boolean>(() => getProfile().role === 'admin');
  const [authOpen, setAuthOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState<boolean>(() => defaultControlsVisible());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [gameMenuOpen, setGameMenuOpen] = useState(false);
  const [onlineCount, setOnlineCount] = useState<number>(() => getPresenceSnapshot().totalOnline);

  useEffect(() => subscribeAuth(setUser), []);
  useEffect(() => {
    if (location.pathname !== '/settings') prevPathRef.current = location.pathname;
  }, [location.pathname]);
  useEffect(
    () => subscribePresence((snap) => setOnlineCount(snap.totalOnline)),
    [],
  );
  useEffect(
    () =>
      subscribeProfile((profile) => {
        setDisplayName(profile.displayName);
        setAvatar(profile.avatar);
        setIsAdmin(profile.role === 'admin');
      }),
    [],
  );

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Re-sync default controls visibility whenever entering or switching a game.
  useEffect(() => {
    if (inGame) {
      setControlsOpen(defaultControlsVisible());
    }
    setGameMenuOpen(false);
  }, [inGame, game?.id]);

  const handleToggleControls = () => {
    const next = !controlsOpen;
    if (!next) {
      // Once the user hides controls, default to hidden on all subsequent game launches.
      uiStorage.set(CONTROLS_DEFAULT_HIDDEN_KEY, true);
    }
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

  const handleBackToHub = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  };

  return (
    <>
      <header className={`site-header ${inGame ? 'site-header-in-game' : ''}`}>
        <div className="container site-header-inner">
          <div className="site-header-left">
            <Link
              to="/"
              className="brand-link"
              aria-label="ORZ Games Home"
              draggable={false}
              onClick={handleBackToHub}
            >
              <span className="brand-mark" aria-hidden="true">
                🎮
              </span>
              <span className="brand-text">
                ORZ <span className="brand-accent">Games</span>
              </span>
            </Link>

            {location.pathname !== '/' && (
              <Link
                to="/"
                className="btn header-home-btn"
                aria-label="Home"
                draggable={false}
                onClick={handleBackToHub}
              >
                <span aria-hidden="true">🏠</span>
                <span>Home</span>
              </Link>
            )}
            {inGame && game && (
              <>
                <h1 className="header-game-title" title={game.title}>
                  <span aria-hidden="true">{game.icon}</span>
                  <span className="header-game-title-text">{game.title}</span>
                </h1>
                <span className="header-game-settings-wrap">
                  <button
                    type="button"
                    className="btn btn-ghost header-game-settings-btn"
                    aria-label={`Settings for ${game.title}`}
                    aria-expanded={gameMenuOpen}
                    onClick={() => setGameMenuOpen((open) => !open)}
                  >
                    ⚙
                  </button>
                  {gameMenuOpen && (
                    <GameSettingsMenu
                      game={game}
                      controlsOpen={controlsOpen}
                      isFullscreen={isFullscreen}
                      onToggleControls={handleToggleControls}
                      onToggleFullscreen={() => void handleFullscreen()}
                      onClose={() => setGameMenuOpen(false)}
                    />
                  )}
                </span>
              </>
            )}
          </div>

          <div className="header-meta">
            <NavLink
              to="/settings"
              className={({ isActive }) => `btn btn-ghost header-settings-btn ${isActive ? 'header-settings-active' : ''}`}
              aria-label="Settings"
              aria-expanded={location.pathname === '/settings'}
              draggable={false}
              onClick={(event) => {
                // Pressing Settings while already in Settings backs out to wherever you came from.
                if (location.pathname !== '/settings') return;
                event.preventDefault();
                navigate(prevPathRef.current);
              }}
            >
              ⚙ Settings
            </NavLink>
            {isAdmin && (
              <NavLink
                to="/admin"
                className={({ isActive }) => `btn btn-ghost header-settings-btn ${isActive ? 'header-settings-active' : ''}`}
                aria-label="Admin"
                draggable={false}
              >
                🛡 Admin
              </NavLink>
            )}
            <button
              type="button"
              className="header-online-pill"
              title="See active players & open chat recommendations"
              onClick={() => window.dispatchEvent(new Event('orz:open-active-chat'))}
            >
              <span className="header-online-dot" aria-hidden="true" />
              <span>{onlineCount} Online</span>
            </button>
            <span className="header-pill">
              <span className="header-dot" aria-hidden="true" />
              {playableCount} {playableCount === 1 ? 'Game' : 'Games'} Ready
            </span>
            {user ? (
              <>
                <Link
                  to="/settings"
                  className="header-user"
                  title={user ? `Logged in as ${user}` : undefined}
                  draggable={false}
                >
                  <UserAvatar label={displayName ?? user} avatar={avatar} size="xs" />
                  <span className="header-user-name">{displayName ?? user}</span>
                </Link>
                <button
                  type="button"
                  className="btn header-auth-btn"
                  onClick={() => void signOutUser()}
                >
                  Logout
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn header-auth-btn"
                onClick={() => setAuthOpen(true)}
              >
                Login
              </button>
            )}
          </div>
        </div>
      </header>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={(username) => {
          setUser(username);
          setAuthOpen(false);
        }}
      />
    </>
  );
}
