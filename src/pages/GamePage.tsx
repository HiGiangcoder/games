import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { GameShell } from '@/components/GameShell';
import { getGameById } from '@/games/registry';
import type { GameExtraStat } from '@/games/types';
import { getGameHighScore } from '@/lib/storage';
import { NotFoundPage } from './NotFoundPage';

export function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const { search } = useLocation();
  const matchKey = useMemo(() => new URLSearchParams(search).get('match') ?? '', [search]);
  const game = getGameById(gameId);

  const [sessionKey, setSessionKey] = useState(0);
  const [score, setScore] = useState<number | null>(null);
  const [highScore, setHighScore] = useState<number>(() => (game ? getGameHighScore(game.id) : 0));
  const [extraStats, setExtraStats] = useState<GameExtraStat[]>([]);

  useEffect(() => {
    if (!game) return;
    document.title = `${game.title} — ORZ Games`;
    setScore(null);
    setHighScore(getGameHighScore(game.id));
    setExtraStats([]);
    setSessionKey(0);
  }, [game]);

  const LazyGame = useMemo(() => {
    if (!game) return null;
    return lazy(game.load);
  }, [game]);

  const handleExtraStatsChange = useCallback((next: GameExtraStat[]) => {
    setExtraStats((prev) => {
      if (
        prev.length === next.length &&
        prev.every((item, i) => item.label === next[i]?.label && item.value === next[i]?.value)
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const handleRestart = useCallback(() => {
    setScore(0);
    setSessionKey((k) => k + 1);
  }, []);

  if (!game || !LazyGame) {
    return <NotFoundPage />;
  }

  return (
    <GameShell game={game} score={score} highScore={highScore} extraStats={extraStats} onRestart={handleRestart}>
      <ErrorBoundary key={`${game.id}-${matchKey}-${sessionKey}`} onReset={handleRestart}>
        <Suspense
          fallback={
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              Loading {game.title}...
            </div>
          }
        >
          <LazyGame
            key={`${matchKey}-${sessionKey}`}
            onScoreChange={setScore}
            onHighScoreChange={setHighScore}
            onExtraStatsChange={handleExtraStatsChange}
          />
        </Suspense>
      </ErrorBoundary>
    </GameShell>
  );
}
