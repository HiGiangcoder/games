import { useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from '@/components/Header';
import { SkyBackdrop } from '@/components/SkyBackdrop';
import { ChatDock } from '@/components/chat/ChatDock';
import { ChatProvider } from '@/components/chat/ChatProvider';
import { GamePage } from '@/pages/GamePage';
import { HomePage } from '@/pages/HomePage';
import { SettingsPage } from '@/pages/SettingsPage';
import { PrivacyPage } from '@/pages/PrivacyPage';
import { AdminPage } from '@/pages/AdminPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { setMusicTrack, startMusic } from '@/lib/audioAssets';
import { getCurrentUserId, getProfile, initAuth, resolveUserId, subscribeProfile } from '@/lib/auth';
import { getGameById } from '@/games/registry';
import { startPresence, stopPresence, updatePresence } from '@/lib/presence';

function describeActivity(pathname: string): string {
  if (pathname.startsWith('/play/')) {
    const rawSlug = pathname.split('/')[2] ?? '';
    let slug = rawSlug;
    try {
      slug = decodeURIComponent(rawSlug);
    } catch {
      // keep raw slug
    }
    const game = getGameById(slug);
    return game ? `Playing ${game.title}` : 'In Game';
  }
  if (pathname.startsWith('/settings')) return 'In Settings';
  return 'In Hub';
}

function AppShell() {
  const location = useLocation();
  const inGame = location.pathname.startsWith('/play/');

  // Hub gets the soft loop; games switch to the more energetic track.
  useEffect(() => {
    setMusicTrack(inGame ? 'game' : 'hub');
  }, [inGame]);

  useEffect(() => {
    initAuth();
  }, []);

  // Track live online presence (updates when auth profile or route changes).
  useEffect(() => {
    const profile = getProfile();
    startPresence({
      username: profile.username,
      displayName: profile.displayName,
      userId: getCurrentUserId(),
      avatar: profile.avatar,
      route: window.location.pathname,
      activity: describeActivity(window.location.pathname),
    });

    void resolveUserId().then((uid) => {
      if (uid) updatePresence({ userId: uid });
    });

    const unsubProfile = subscribeProfile((next) => {
      updatePresence({
        username: next.username,
        displayName: next.displayName,
        userId: getCurrentUserId(),
        avatar: next.avatar,
      });
      void resolveUserId().then((uid) => {
        updatePresence({ userId: uid });
      });
    });

    return () => {
      unsubProfile();
      stopPresence();
    };
  }, []);

  useEffect(() => {
    updatePresence({
      route: location.pathname,
      activity: describeActivity(location.pathname),
    });
  }, [location.pathname]);

  // Browsers block audio until a user gesture; start music on the first one.
  useEffect(() => {
    const unlock = () => {
      startMusic();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  return (
    <>
      <SkyBackdrop />
      <Header />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/play/:gameId" element={<GamePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <ChatDock />
      {location.pathname === '/' && (
        <footer className="site-footer">
          <div className="container site-footer-inner">
            <span>ORZ Games · Built with Vite + React + TypeScript</span>
            <a
              href="https://github.com/HiGiangcoder/games"
              target="_blank"
              rel="noreferrer"
            >
              GitHub Repository
            </a>
            <Link to="/privacy">Privacy & Data Retention</Link>
          </div>
        </footer>
      )}
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ChatProvider>
        <AppShell />
      </ChatProvider>
    </BrowserRouter>
  );
}
