import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from '@/components/Header';
import { SkyBackdrop } from '@/components/SkyBackdrop';
import { ChatProvider } from '@/components/chat/ChatProvider';
import { GamePage } from '@/pages/GamePage';
import { HomePage } from '@/pages/HomePage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { initAmbientMotion } from '@/lib/ambientMotion';
import { startMusic } from '@/lib/audioAssets';
import { getCurrentUserId, getProfile, initAuth, resolveUserId, subscribeProfile } from '@/lib/auth';
import { getGameById } from '@/games/registry';
import { startPresence, stopPresence, updatePresence } from '@/lib/presence';

/** Chat dock UI is its own chunk: the hub renders without waiting for its large bundle. */
const ChatDock = lazy(() =>
  import('@/components/chat/ChatDock').then((m) => ({ default: m.ChatDock })),
);

/** Secondary pages are route-split so they never weigh down first paint. */
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const PrivacyPage = lazy(() =>
  import('@/pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })),
);
const AdminPage = lazy(() => import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const LatexPage = lazy(() => import('@/pages/LatexPage'));
const MarkdownPage = lazy(() => import('@/pages/MarkdownPage'));
const CloudPage = lazy(() => import('@/pages/CloudPage'));
const AiChatPage = lazy(() => import('@/pages/AiChatPage'));
const SharePage = lazy(() => import('@/pages/SharePage'));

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
  if (pathname.startsWith('/ai')) return 'In AI Studio';
  if (pathname.startsWith('/latex')) return 'In LaTeX';
  if (pathname.startsWith('/markdown')) return 'In Markdown';
  if (pathname.startsWith('/cloud')) return 'In Cloud';
  return 'In Hub';
}

function AppShell() {
  const location = useLocation();

  // Keep the decorative sky completely idle until the visitor actually
  // interacts, then let it run for a short grace period.
  useEffect(() => initAmbientMotion(), []);

  // Music context is driven by GamePage (hub vs per-game playlist); the only
  // shell-level job left is unlocking playback on the first user gesture.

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

  // A share link is a minimal document page: no site header, sky
  // backdrop, chat dock, or footer. Recipients see only the shared render.
  const isSharePage = location.pathname.startsWith('/s/');

  const content = (
    <>
      {!isSharePage && <SkyBackdrop />}
      {!isSharePage && <Header />}
      <Suspense
        fallback={
          <div className="container" style={{ padding: '48px 0', color: 'var(--text-secondary)' }}>
            Loading…
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/play/:gameId" element={<GamePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/latex" element={<LatexPage />} />
          <Route path="/latex/:folderId" element={<LatexPage />} />
          <Route path="/markdown" element={<MarkdownPage />} />
          <Route path="/markdown/p/:folderId" element={<MarkdownPage />} />
          <Route path="/markdown/:fileId" element={<MarkdownPage />} />
          <Route path="/cloud" element={<CloudPage />} />
          <Route path="/ai" element={<AiChatPage />} />
          <Route path="/s/:token" element={<SharePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      {!isSharePage && (
        <Suspense fallback={null}>
          <ChatDock />
        </Suspense>
      )}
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

  return isSharePage ? content : <ChatProvider>{content}</ChatProvider>;
}

export function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
