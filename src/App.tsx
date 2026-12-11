import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from '@/components/Header';
import { ChatDock } from '@/components/chat/ChatDock';
import { ChatProvider } from '@/components/chat/ChatProvider';
import { GamePage } from '@/pages/GamePage';
import { HomePage } from '@/pages/HomePage';
import { SettingsPage } from '@/pages/SettingsPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { setMusicTrack, startMusic } from '@/lib/audioAssets';
import { initAuth } from '@/lib/auth';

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
      <Header />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/play/:gameId" element={<GamePage />} />
        <Route path="/settings" element={<SettingsPage />} />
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
