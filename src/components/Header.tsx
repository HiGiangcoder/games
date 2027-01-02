import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { getGameById } from '@/games/registry';
import { getAuthUsername, getProfile, signOutUser, subscribeAuth, subscribeProfile } from '@/lib/auth';
import { isFreezeMode, setFreezeMode, subscribeFreezeMode } from '@/lib/ambientMotion';
import { createGameStorage } from '@/lib/storage';
import { AdminServerStatus } from '@/components/AdminServerStatus';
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

type HubKind = 'games' | 'latex' | 'markdown' | 'cloud' | 'ai';

/** Minimal line icons for the hub brand mark, one per workspace mode. */
function HubMarkIcon({ kind }: { kind: HubKind }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;

  if (kind === 'latex') {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M17 5H7l6 7-6 7h10" />
      </svg>
    );
  }
  if (kind === 'markdown') {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M4 17V8l4 4 4-4v9" />
        <path d="M17 8v8" />
        <path d="m14.2 13.4 2.8 2.8 2.8-2.8" />
      </svg>
    );
  }
  if (kind === 'cloud') {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 11a3.5 3.5 0 0 0 0 7Z" />
      </svg>
    );
  }
  if (kind === 'ai') {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" />
        <path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z" />
      </svg>
    );
  }
  return (
    <svg {...common} aria-hidden="true">
      <rect x="2.8" y="7.5" width="18.4" height="9.5" rx="4.4" />
      <path d="M7.6 10.6v3.2M6 12.2h3.2" />
      <circle cx="15.9" cy="11.4" r=".85" />
      <circle cx="17.8" cy="13.3" r=".85" />
    </svg>
  );
}

export function Header() {
  const location = useLocation();
  const navigate = useNavigate();
  const inGame = location.pathname.startsWith('/play/');
  const game = inGame ? getGameById(parseGameSlug(location.pathname)) : undefined;
  const workspaceKind =
    location.pathname === '/latex' || location.pathname.startsWith('/latex/')
      ? 'latex'
      : location.pathname === '/markdown' || location.pathname.startsWith('/markdown/')
        ? 'markdown'
        : location.pathname === '/cloud' || location.pathname.startsWith('/cloud/')
          ? 'cloud'
          : location.pathname === '/ai' || location.pathname.startsWith('/ai/')
            ? 'ai'
            : null;
  const hubSuffix =
    workspaceKind === 'latex'
      ? 'LaTeX'
      : workspaceKind === 'markdown'
        ? 'MD'
        : workspaceKind === 'cloud'
          ? 'Cloud'
          : workspaceKind === 'ai'
            ? 'AI'
            : 'Games';
  const hubKind: HubKind = workspaceKind ?? 'games';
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
  const [freezeMode, setFreezeModeState] = useState<boolean>(() => isFreezeMode());

  useEffect(() => subscribeAuth(setUser), []);
  useEffect(() => {
    if (location.pathname !== '/settings') prevPathRef.current = location.pathname;
  }, [location.pathname]);
  useEffect(() => subscribeFreezeMode(setFreezeModeState), []);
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
    uiStorage.set(CONTROLS_DEFAULT_HIDDEN_KEY, !next);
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
              aria-label="NTG hub home"
              draggable={false}
              onClick={handleBackToHub}
            >
              <span className="brand-mark" aria-hidden="true">
                <HubMarkIcon kind={hubKind} />
              </span>
              <span className="brand-text">
                <span className="brand-prefix">NTG</span>
                <span className="brand-accent brand-suffix">{hubSuffix}</span>
              </span>
            </Link>

            {!inGame && !workspaceKind && (
              <nav className="header-modes" aria-label="Workspace modes">
                <Link to="/" className="header-mode header-mode-active" draggable={false}>
                  Games
                </Link>
                <Link to="/latex" className="header-mode" draggable={false}>
                  LaTeX
                </Link>
                <Link to="/markdown" className="header-mode" draggable={false}>
                  Markdown
                </Link>
                <Link to="/cloud" className="header-mode" draggable={false}>
                  Cloud
                </Link>
                <Link to="/ai" className="header-mode" draggable={false}>
                  AI
                </Link>
              </nav>
            )}
            {!inGame && workspaceKind && (
              <nav className="header-modes header-modes-compact" aria-label="Workspace modes">
                <Link to="/" className="header-mode" draggable={false}>
                  Games
                </Link>
                <Link to="/latex" className={`header-mode ${workspaceKind === 'latex' ? 'header-mode-active' : ''}`} draggable={false}>
                  LaTeX
                </Link>
                <Link to="/markdown" className={`header-mode ${workspaceKind === 'markdown' ? 'header-mode-active' : ''}`} draggable={false}>
                  Markdown
                </Link>
                <Link to="/cloud" className={`header-mode ${workspaceKind === 'cloud' ? 'header-mode-active' : ''}`} draggable={false}>
                  Cloud
                </Link>
                <Link to="/ai" className={`header-mode ${workspaceKind === 'ai' ? 'header-mode-active' : ''}`} draggable={false}>
                  AI
                </Link>
              </nav>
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
            {isAdmin && <AdminServerStatus />}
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
            <button
              type="button"
              className={`btn btn-ghost header-freeze-btn ${freezeMode ? 'header-freeze-active' : ''}`}
              aria-pressed={freezeMode}
              aria-label={
                freezeMode ? 'Turn off CPU & RAM saver mode' : 'Turn on CPU & RAM saver mode'
              }
              title={
                freezeMode
                  ? 'CPU & RAM saver: ON — all ambient animation is frozen'
                  : 'CPU & RAM saver: OFF — ambient animation runs while this tab is visible'
              }
              onClick={() => setFreezeMode(!freezeMode)}
            >
              <span aria-hidden="true">❄️</span>
            </button>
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
