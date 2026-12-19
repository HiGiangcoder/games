import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { GameShell } from '@/components/GameShell';
import { getGameById } from '@/games/registry';
import { NotFoundPage } from './NotFoundPage';
import { setGameAudioOverride, setMusicContext } from '@/lib/audioAssets';
import { loadGameAudioPrefs } from '@/lib/gameAudio';
import { useHiddenGameIds } from '@/lib/gameVisibility';
import { getProfile, subscribeProfile, type AuthProfile } from '@/lib/auth';

/**
 * Thin host page: resolves the game, mounts it lazily (remounting on Restart
 * via `sessionKey`). Scoring, persistence and HUD are entirely the game's own.
 */
export function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const { search } = useLocation();
  const matchKey = useMemo(() => new URLSearchParams(search).get('match') ?? '', [search]);
  const game = getGameById(gameId);
  const { hiddenIds } = useHiddenGameIds();
  const [profile, setProfile] = useState<AuthProfile>(() => getProfile());

  useEffect(() => subscribeProfile(setProfile), []);

  const isAdmin = profile.role === 'admin' && Boolean(profile.username);
  const isHidden = game ? hiddenIds.has(game.id) : false;
  const blockedForUser = Boolean(game && isHidden && !isAdmin);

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
    if (!game || blockedForUser) return;
    setMusicContext({ kind: 'game', gameId: game.id, playlist: (game.music ?? []) as never });
    setGameAudioOverride(loadGameAudioPrefs(game.id));
    return () => {
      setGameAudioOverride(null);
      setMusicContext({ kind: 'hub' });
    };
  }, [game?.id, blockedForUser]);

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

  if (blockedForUser) {
    return (
      <main
        className="container"
        style={{
          minHeight: '55vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.85rem',
          textAlign: 'center',
        }}
      >
        <span style={{ fontSize: '2.2rem' }} aria-hidden="true">
          🔒
        </span>
        <h1 style={{ margin: 0 }}>Trò chơi này hiện đang tạm ẩn</h1>
        <p style={{ margin: 0, color: 'var(--text-secondary)', maxWidth: 460 }}>
          Quản trị viên đã tạm ẩn <strong>{game.title}</strong> khỏi sảnh chơi. Vui lòng quay lại
          sau hoặc chọn trò chơi khác.
        </p>
        <Link to="/" className="btn btn-primary">
          ← Quay lại sảnh game
        </Link>
      </main>
    );
  }

  return (
    <GameShell game={game}>
      {isHidden && isAdmin && (
        <div
          role="status"
          style={{
            alignSelf: 'center',
            marginBottom: '0.5rem',
            padding: '5px 12px',
            borderRadius: '999px',
            border: '1px solid rgba(251, 191, 36, 0.45)',
            background: 'rgba(120, 53, 15, 0.3)',
            color: '#fde68a',
            fontSize: '0.8rem',
          }}
        >
          👁 Game này đang ẩn với người dùng thường — chỉ Admin xem được
        </div>
      )}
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
