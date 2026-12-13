import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { GameShell } from '@/components/GameShell';
import { getGameById } from '@/games/registry';
import { NotFoundPage } from './NotFoundPage';
import { setGameAudioOverride, setMusicContext } from '@/lib/audioAssets';
import { loadGameAudioPrefs } from '@/lib/gameAudio';

/**
 * Thin host page: resolves the game, mounts it lazily (remounting on Restart
 * via `sessionKey`). Scoring, persistence and HUD are entirely the game's own.
 */
export function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const { search } = useLocation();
  const matchKey = useMemo(() => new URLSearchParams(search).get('match') ?? '', [search]);
  const game = getGameById(gameId);

  const [sessionKey, setSessionKey] = useState(0);

  useEffect(() => {
    if (!game) return;
    document.title = `${game.title} — ORZ Games`;
    setSessionKey(0);
  }, [game]);

  // Per-game music + levels apply only inside the game: entering swaps the
  // hub soundtrack for this game's playlist (if any) at this game's levels;
  // leaving restores the hub context (global settings are never overwritten).
  useEffect(() => {
    if (!game) return;
    setMusicContext({ kind: 'game', gameId: game.id, playlist: (game.music ?? []) as never });
    setGameAudioOverride(loadGameAudioPrefs(game.id));
    return () => {
      setGameAudioOverride(null);
      setMusicContext({ kind: 'hub' });
    };
  }, [game?.id]);

  const LazyGame = useMemo(() => {
    if (!game) return null;
    return lazy(game.load);
  }, [game]);

  const handleRestart = useCallback(() => {
    setSessionKey((k) => k + 1);
  }, []);

  // The per-game ⚙ menu (header) asks for a restart via this event.
  useEffect(() => {
    const onRestartGame = () => setSessionKey((k) => k + 1);
    window.addEventListener('orz:restart-game', onRestartGame);
    return () => window.removeEventListener('orz:restart-game', onRestartGame);
  }, []);

  if (!game || !LazyGame) {
    return <NotFoundPage />;
  }

  return (
    <GameShell game={game}>
      <ErrorBoundary key={`${game.id}-${matchKey}-${sessionKey}`} onReset={handleRestart}>
        <Suspense
          fallback={
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              Loading {game.title}...
            </div>
          }
        >
          <LazyGame key={`${matchKey}-${sessionKey}`} />
        </Suspense>
      </ErrorBoundary>
    </GameShell>
  );
}
