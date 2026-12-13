import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from 'react';
import { playSfx, setMusicContext, startMusic, stopMusic, type SfxName } from '@/lib/audioAssets';
import { getAuthUsername, getCurrentUserId, getProfile, subscribeAuth, subscribeProfile } from '@/lib/auth';
import { isOnlineEnabled } from '@/lib/backend';
import {
  buildInviteLink,
  coalescedUpdateMatchState,
  createMatch,
  enterMatchAsParticipant,
  parseMatchParams,
  subscribeToMatch,
  updateMatchState,
  type MatchParticipantRole,
  type MatchRow,
  type MatchStatus,
} from '@/lib/multiplayer';
import { createMatchFastLink, type MatchFastLink, type MatchTransportMode } from '@/lib/matchTransport';
import { createGameStorage } from '@/lib/storage';
import { InvitePanel } from '@/components/InvitePanel';
import { GameHud } from '@/components/GameHud';
import type { GameComponentProps, GameMeta } from './types';
import './EmbeddedGame.css';

type EmbeddedGameMeta = GameMeta & { url: string };

interface SdkPlayerInfo {
  username: string | null;
  userId: string | null;
  displayName: string | null;
  avatar: string | null;
}

interface SdkMatchInfo {
  matchId: string;
  role: MatchParticipantRole;
  hostUsername: string;
  guestUsername: string | null;
  status: MatchStatus;
  state: Record<string, unknown>;
  inviteLink: string;
}

const SDK_KV_KEY = 'sdk-kv';
const MAX_SDK_KV_KEYS = 64;
const MAX_SDK_KV_BYTES = 64 * 1024;
const MAX_EXTRA_STATS = 6;

const ALLOWED_SFX = new Set<SfxName>([
  'click',
  'select',
  'drop',
  'error',
  'confirmation',
  'back',
  'switch',
  'open',
  'close',
  'bong',
  'tick',
  'impactWood',
  'impactMetal',
  'impactSoft',
  'explosion',
  'laser',
  'boom',
  'collect',
  'metalClick',
  'start',
  'miss',
  'win',
  'gameover',
  'line',
  'tetris',
  'move',
  'rotate',
]);

function targetOriginFor(url: string): string {
  try {
    return new URL(url, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
}

function readScore(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).score;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function readPlayerInfo(): SdkPlayerInfo {
  const profile = getProfile();
  return {
    username: getAuthUsername(),
    userId: getCurrentUserId(),
    displayName: profile.displayName ?? null,
    avatar: profile.avatar ?? null,
  };
}

function toSdkMatchInfo(
  gameId: string,
  row: MatchRow,
  role: MatchParticipantRole,
): SdkMatchInfo {
  return {
    matchId: row.id,
    role,
    hostUsername: row.hostUsername,
    guestUsername: row.guestUsername,
    status: row.status,
    state: row.state ?? {},
    inviteLink: buildInviteLink(gameId, row.id),
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function sanitizeStats(raw: unknown): Array<{ label: string; value: string }> {
  if (!Array.isArray(raw)) return [];
  const next: Array<{ label: string; value: string }> = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 28) : '';
    const value =
      typeof item.value === 'string'
        ? item.value.trim().slice(0, 40)
        : typeof item.value === 'number' && Number.isFinite(item.value)
          ? String(item.value)
          : '';
    if (!label || !value) continue;
    next.push({ label, value });
    if (next.length >= MAX_EXTRA_STATS) break;
  }
  return next;
}

/**
 * Builds a React component that hosts an externally built WebGL / HTML5 game
 * (Unity WebGL, Godot 4 Web, HTML5, itch.io) inside a full-stage iframe with:
 *
 * - **Offline SDK bridge** (`/sdk/orz-sdk.js`):
 *   live HUD score (`orz:score`), persistent personal best (`orz:highscore`),
 *   extra HUD stats (`orz:stats`), namespaced save data (`orz:storage:*`),
 *   signed-in player info (`orz:init`), and hub SFX (`orz:sfx`).
 *   Score messages are rendered by this host in its own HUD row — the hub
 *   itself never sees or stores a game's score.
 *
 * - **Online 1v1 Multiplayer bridge** (when `multiplayer.mode` is `'online'` or `'both'`):
 *   built-in ORZ InvitePanel (link + chat invite), authoritative Host/Guest role
 *   assignment (`enterMatchAsParticipant`), durable SQLite state patches, and
 *   ~25ms WebRTC P2P DataChannel with automatic SSE relay fallback (`createMatchFastLink`).
 */
export function createEmbeddedGame(
  meta: EmbeddedGameMeta,
): (props: GameComponentProps) => ReactElement {
  const storage = createGameStorage(meta.id);
  const shouldMuteMusic = meta.muteBackgroundMusic ?? true;
  const mpMode = meta.multiplayer?.mode ?? 'offline';
  const showInviteBarDefault = meta.multiplayer?.showInviteBar ?? mpMode !== 'offline';

  function readKv(): Record<string, unknown> {
    const raw = storage.get<unknown>(SDK_KV_KEY, {});
    return isPlainRecord(raw) ? { ...raw } : {};
  }

  function writeKv(next: Record<string, unknown>): boolean {
    const keys = Object.keys(next);
    if (keys.length > MAX_SDK_KV_KEYS) return false;
    try {
      if (JSON.stringify(next).length > MAX_SDK_KV_BYTES) return false;
    } catch {
      return false;
    }
    storage.set(SDK_KV_KEY, next);
    return true;
  }

  function EmbeddedGame(_props: GameComponentProps) {
    const frameRef = useRef<HTMLIFrameElement>(null);
    const [loaded, setLoaded] = useState(false);
    const [player, setPlayer] = useState<SdkPlayerInfo>(readPlayerInfo);
    // The embedded game's score is host-rendered display state, never hub state.
    const [hudScore, setHudScore] = useState<number | null>(null);
    const [hudBest, setHudBest] = useState<number>(() => storage.getHighScore());
    const [hudStats, setHudStats] = useState<Array<{ label: string; value: string }>>([]);

    const urlParams = useMemo(() => parseMatchParams(), []);
    const isRemote = useMemo(() => {
      try {
        return new URL(meta.url, window.location.origin).origin !== window.location.origin;
      } catch {
        return false;
      }
    }, []);
    const targetOrigin = useMemo(() => targetOriginFor(meta.url), []);
    const onlineSupported = !isRemote && (mpMode !== 'offline' || Boolean(urlParams.matchId));

    const [activeMode, setActiveMode] = useState<'solo' | 'online'>(() => {
      if (mpMode === 'online') return 'online';
      if (onlineSupported && (urlParams.matchId || urlParams.mode === 'online')) return 'online';
      return 'solo';
    });
    const [inviteOpen, setInviteOpen] = useState(false);
    const [matchId, setMatchId] = useState<string | null>(() =>
      onlineSupported ? urlParams.matchId : null,
    );
    const [role, setRole] = useState<MatchParticipantRole | null>(null);
    const [matchRow, setMatchRow] = useState<MatchRow | null>(null);
    const [transportMode, setTransportMode] = useState<MatchTransportMode>('relay');
    const [netError, setNetError] = useState<string | null>(null);

    const matchRowRef = useRef<MatchRow | null>(null);
    matchRowRef.current = matchRow;
    const roleRef = useRef<MatchParticipantRole | null>(null);
    roleRef.current = role;
    const matchIdRef = useRef<string | null>(null);
    matchIdRef.current = matchId;
    const transportRef = useRef<MatchTransportMode>(transportMode);
    transportRef.current = transportMode;
    const fastLinkRef = useRef<MatchFastLink<unknown> | null>(null);
    const unsubMatchRef = useRef<(() => void) | null>(null);
    const playerRef = useRef<SdkPlayerInfo>(player);
    playerRef.current = player;

    const postToGame = useCallback(
      (payload: Record<string, unknown>) => {
        const win = frameRef.current?.contentWindow;
        if (!win) return;
        try {
          win.postMessage(payload, targetOrigin);
        } catch {
          // ignore if iframe navigated away
        }
      },
      [targetOrigin],
    );

    const cleanupOnlineSession = useCallback(() => {
      unsubMatchRef.current?.();
      unsubMatchRef.current = null;
      fastLinkRef.current?.close();
      fastLinkRef.current = null;
      setTransportMode('relay');
    }, []);

    const connectMatch = useCallback(
      async (
        targetMatchId: string,
      ): Promise<{ info?: SdkMatchInfo; error?: string }> => {
        cleanupOnlineSession();
        setNetError(null);

        const entered = await enterMatchAsParticipant(targetMatchId);
        if (!entered.match || !entered.role) {
          const err = entered.error ?? 'Match not found or already full.';
          setNetError(err);
          postToGame({ type: 'orz:net:error', message: err });
          return { error: err };
        }
        if (entered.match.gameId !== meta.id) {
          const err = `This invite link belongs to "${entered.match.gameId}", not "${meta.id}".`;
          setNetError(err);
          postToGame({ type: 'orz:net:error', message: err });
          return { error: err };
        }

        const resolvedRow = entered.match;
        const resolvedRole = entered.role;
        matchIdRef.current = resolvedRow.id;
        roleRef.current = resolvedRole;
        matchRowRef.current = resolvedRow;
        setMatchId(resolvedRow.id);
        setRole(resolvedRole);
        setMatchRow(resolvedRow);
        setActiveMode('online');

        const info = toSdkMatchInfo(meta.id, resolvedRow, resolvedRole);

        unsubMatchRef.current = subscribeToMatch(resolvedRow.id, (updated) => {
          matchRowRef.current = updated;
          setMatchRow(updated);
          if (updated.guestUsername) {
            setInviteOpen(false);
          }
          postToGame({
            type: 'orz:net:match',
            match: toSdkMatchInfo(meta.id, updated, resolvedRole),
          });
        });

        fastLinkRef.current = createMatchFastLink<unknown>(
          resolvedRow.id,
          resolvedRole,
          (payload, from) => {
            postToGame({ type: 'orz:net:message', from, payload });
          },
          (nextMode) => {
            transportRef.current = nextMode;
            setTransportMode(nextMode);
            postToGame({ type: 'orz:net:transport', mode: nextMode });
          },
        );

        postToGame({
          type: 'orz:net:joined',
          match: info,
          transport: transportRef.current,
        });
        return { info };
      },
      [cleanupOnlineSession, postToGame],
    );

    const leaveMatch = useCallback(() => {
      cleanupOnlineSession();
      matchIdRef.current = null;
      roleRef.current = null;
      matchRowRef.current = null;
      setMatchId(null);
      setRole(null);
      setMatchRow(null);
      setNetError(null);
      postToGame({ type: 'orz:net:left' });
    }, [cleanupOnlineSession, postToGame]);

    // Pause hub loop while playing embedded builds (they ship their own audio).
    useEffect(() => {
      if (!shouldMuteMusic) return;
      stopMusic();
      return () => {
        setMusicContext({ kind: 'hub' });
        startMusic();
      };
    }, []);

    // Keep player profile synced into the embedded game if the user logs in/out.
    useEffect(() => {
      const sync = () => {
        const next = readPlayerInfo();
        setPlayer(next);
        postToGame({ type: 'orz:player', player: next });
      };
      const unsubAuth = subscribeAuth(sync);
      const unsubProfile = subscribeProfile(sync);
      return () => {
        unsubAuth();
        unsubProfile();
      };
    }, [postToGame]);

    // Auto-join when opened from a chat invite link (?match=<id>&mode=online).
    useEffect(() => {
      if (!onlineSupported || !urlParams.matchId) return;
      void connectMatch(urlParams.matchId);
    }, [connectMatch, onlineSupported, urlParams.matchId]);

    // Full cleanup on unmount or GamePage restart.
    useEffect(() => {
      return () => {
        cleanupOnlineSession();
      };
    }, [cleanupOnlineSession]);

    // Never trap the player behind the loading overlay if `onLoad` doesn't fire.
    useEffect(() => {
      const timer = window.setTimeout(() => setLoaded(true), 8000);
      return () => window.clearTimeout(timer);
    }, []);

    const sendInitPacket = useCallback(() => {
      const activeMatch =
        matchRowRef.current && roleRef.current
          ? toSdkMatchInfo(meta.id, matchRowRef.current, roleRef.current)
          : null;
      postToGame({
        type: 'orz:init',
        gameId: meta.id,
        title: meta.title,
        player: playerRef.current,
        highScore: storage.getHighScore(),
        storage: readKv(),
        multiplayerMode: mpMode,
        urlMode: activeMode,
        isOnlineEnabled,
        transport: transportRef.current,
        match: activeMatch,
      });
    }, [activeMode, postToGame]);

    // Main bidirectional postMessage bridge (Offline + Online).
    useEffect(() => {
      const reply = (reqId: unknown, ok: boolean, data?: unknown, error?: string) => {
        if (typeof reqId !== 'string' || !reqId) return;
        postToGame({ type: 'orz:reply', reqId, ok, ...(data !== undefined ? { data } : {}), ...(error ? { error } : {}) });
      };

      const onMessage = (event: MessageEvent) => {
        if (event.origin !== targetOrigin) return;
        if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
        const data = event.data as Record<string, unknown> | null;
        if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

        switch (data.type) {
          case 'orz:ready': {
            setLoaded(true);
            sendInitPacket();
            return;
          }
          case 'orz:score':
          case 'score': {
            const score = readScore(data);
            if (score !== null) setHudScore(score);
            return;
          }
          case 'orz:highscore':
          case 'highscore': {
            const score = readScore(data);
            if (score !== null) {
              if (score > 0 && storage.saveHighScore(score)) {
                setHudBest(storage.getHighScore());
              }
              setHudScore(score);
            }
            return;
          }
          case 'orz:stats': {
            setHudStats(sanitizeStats(data.stats));
            return;
          }
          case 'orz:sfx': {
            if (typeof data.name === 'string' && ALLOWED_SFX.has(data.name as SfxName)) {
              playSfx(data.name as SfxName);
            }
            return;
          }
          case 'orz:storage:set': {
            const key = typeof data.key === 'string' ? data.key.trim().slice(0, 64) : '';
            if (!key) {
              reply(data.reqId, false, undefined, 'Invalid storage key.');
              return;
            }
            const kv = readKv();
            kv[key] = data.value;
            const saved = writeKv(kv);
            reply(
              data.reqId,
              saved,
              saved ? { key } : undefined,
              saved ? undefined : 'Storage quota exceeded (max 64 KB / 64 keys).',
            );
            return;
          }
          case 'orz:storage:remove': {
            const key = typeof data.key === 'string' ? data.key.trim() : '';
            if (key) {
              const kv = readKv();
              delete kv[key];
              writeKv(kv);
            }
            reply(data.reqId, true);
            return;
          }
          case 'orz:storage:clear': {
            storage.set(SDK_KV_KEY, {});
            reply(data.reqId, true);
            return;
          }
          case 'orz:net:invite-bar': {
            if (onlineSupported) setInviteOpen(Boolean(data.open));
            return;
          }
          case 'orz:net:create': {
            if (!onlineSupported) {
              reply(data.reqId, false, undefined, 'Online mode is not enabled for this game.');
              return;
            }
            const initialState = isPlainRecord(data.initialState) ? data.initialState : {};
            void (async () => {
              try {
                const created = await createMatch(meta.id, initialState);
                const connected = await connectMatch(created.id);
                if (connected.error || !connected.info) {
                  reply(data.reqId, false, undefined, connected.error ?? 'Could not join new room.');
                  return;
                }
                reply(data.reqId, true, connected.info);
              } catch (err) {
                reply(
                  data.reqId,
                  false,
                  undefined,
                  err instanceof Error ? err.message : 'Could not create online room.',
                );
              }
            })();
            return;
          }
          case 'orz:net:join': {
            if (!onlineSupported) {
              reply(data.reqId, false, undefined, 'Online mode is not enabled for this game.');
              return;
            }
            const targetId = typeof data.matchId === 'string' ? data.matchId.trim() : '';
            if (!targetId) {
              reply(data.reqId, false, undefined, 'Missing matchId.');
              return;
            }
            void connectMatch(targetId).then((res) => {
              if (res.error || !res.info) reply(data.reqId, false, undefined, res.error);
              else reply(data.reqId, true, res.info);
            });
            return;
          }
          case 'orz:net:leave': {
            leaveMatch();
            reply(data.reqId, true);
            return;
          }
          case 'orz:net:send': {
            if (fastLinkRef.current) {
              fastLinkRef.current.send(data.payload);
            }
            return;
          }
          case 'orz:net:snapshot': {
            if (fastLinkRef.current) {
              const ch = typeof data.channel === 'string' && data.channel.trim() ? data.channel.trim().slice(0, 32) : 'snap';
              fastLinkRef.current.sendCoalesced(ch, data.payload);
            }
            return;
          }
          case 'orz:net:patch':
          case 'orz:net:finish': {
            const currentId = matchIdRef.current;
            const currentRow = matchRowRef.current;
            if (!onlineSupported || !currentId) {
              reply(data.reqId, false, undefined, 'Not currently in an online room.');
              return;
            }
            const isFinish = data.type === 'orz:net:finish';
            const nextStatus: MatchStatus | undefined = isFinish
              ? 'finished'
              : data.status === 'waiting' ||
                  data.status === 'playing' ||
                  data.status === 'finished' ||
                  data.status === 'abandoned'
                ? data.status
                : undefined;

            let winnerUserId: string | null | undefined;
            if (data.winnerRole === 'host') winnerUserId = currentRow?.hostUserId ?? null;
            else if (data.winnerRole === 'guest') winnerUserId = currentRow?.guestUserId ?? null;
            else if (data.winnerRole === 'draw' || data.winnerRole === null) winnerUserId = null;

            const patch = {
              ...(isPlainRecord(data.statePatch) ? { statePatch: data.statePatch } : {}),
              ...(isPlainRecord(data.state) ? { state: data.state } : {}),
              ...(nextStatus ? { status: nextStatus } : {}),
              ...(winnerUserId !== undefined ? { winnerUserId } : {}),
            };

            if (!data.reqId && !isFinish && patch.statePatch && !patch.state && !nextStatus) {
              coalescedUpdateMatchState(currentId, 'sdk-patch', patch);
              return;
            }

            void updateMatchState(currentId, patch).then((updated) => {
              if (!updated || !roleRef.current) {
                reply(data.reqId, false, undefined, 'Failed to update match state.');
                return;
              }
              matchRowRef.current = updated;
              setMatchRow(updated);
              const info = toSdkMatchInfo(meta.id, updated, roleRef.current);
              reply(data.reqId, true, info);
            });
            return;
          }
          default:
            return;
        }
      };

      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    }, [connectMatch, leaveMatch, onlineSupported, postToGame, sendInitPacket, targetOrigin]);

    const showNetBar = onlineSupported && showInviteBarDefault;
    const opponentName =
      matchRow && role
        ? role === 'host'
          ? matchRow.guestUsername
          : matchRow.hostUsername
        : null;

    const frameStyle = useMemo<CSSProperties | undefined>(
      () => (meta.aspectRatio ? { aspectRatio: meta.aspectRatio } : undefined),
      [],
    );

    return (
      <div className={`embedded-game-shell ${showNetBar ? 'embedded-game-shell-online' : ''}`}>
        {showNetBar && (
          <div className="embedded-game-netbar">
            <div className="embedded-game-netbar-left">
              {mpMode === 'both' && (
                <div className="embedded-game-mode-tabs" role="tablist" aria-label="Game mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === 'solo'}
                    className={`embedded-game-mode-tab ${activeMode === 'solo' ? 'is-active' : ''}`}
                    onClick={() => {
                      if (matchId) leaveMatch();
                      setActiveMode('solo');
                      setInviteOpen(false);
                      postToGame({ type: 'orz:mode', mode: 'solo' });
                    }}
                  >
                    Solo
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === 'online'}
                    className={`embedded-game-mode-tab ${activeMode === 'online' ? 'is-active' : ''}`}
                    onClick={() => {
                      setActiveMode('online');
                      setInviteOpen(true);
                      postToGame({ type: 'orz:mode', mode: 'online' });
                    }}
                  >
                    1v1 Online
                  </button>
                </div>
              )}

              {matchId && role ? (
                <span className="embedded-game-room-status">
                  <span className="embedded-game-role-badge">
                    {role === 'host' ? 'Host' : 'Guest'}
                  </span>
                  <span>
                    {opponentName ? `vs @${opponentName}` : 'Waiting for opponent…'}
                  </span>
                  <span
                    className={`embedded-game-transport ${transportMode === 'p2p' ? 'is-p2p' : ''}`}
                    title={
                      transportMode === 'p2p'
                        ? 'Direct WebRTC P2P DataChannel active'
                        : 'Fast SSE relay active (upgrading to P2P…)'
                    }
                  >
                    {transportMode === 'p2p' ? '⚡ P2P' : 'Relay'}
                  </span>
                </span>
              ) : (
                activeMode === 'online' && (
                  <span className="embedded-game-room-hint">
                    Create a room or invite a friend to play 1v1 online.
                  </span>
                )
              )}
            </div>

            <div className="embedded-game-netbar-right">
              {activeMode === 'online' && role !== 'guest' && (
                <button
                  type="button"
                  className={`btn embedded-game-net-btn ${inviteOpen ? 'btn-primary' : ''}`}
                  onClick={() => setInviteOpen((prev) => !prev)}
                  aria-expanded={inviteOpen}
                >
                  {matchId ? '🔗 Invite' : '+ Create Room'}
                </button>
              )}
              {matchId && (
                <button
                  type="button"
                  className="btn btn-ghost embedded-game-net-btn"
                  onClick={leaveMatch}
                >
                  Leave
                </button>
              )}
            </div>

            {netError && (
              <p className="embedded-game-net-error" role="alert">
                {netError}
              </p>
            )}

            {activeMode === 'online' && inviteOpen && role !== 'guest' && (
              <div className="embedded-game-invite-drawer">
                <InvitePanel
                  gameId={meta.id}
                  initialState={{}}
                  onMatchCreated={(createdId) => {
                    void connectMatch(createdId);
                  }}
                />
              </div>
            )}
          </div>
        )}

        <GameHud score={hudScore} best={hudBest} stats={hudStats} />

        <div className="embedded-game" style={frameStyle}>
          <iframe
            ref={frameRef}
            className="embedded-game-frame"
            src={meta.url}
            title={`${meta.title} (embedded game)`}
            {...(isRemote
              ? { sandbox: 'allow-scripts allow-same-origin allow-popups allow-forms allow-pointer-lock' }
              : {})}
            allow="fullscreen; autoplay; gamepad; cross-origin-isolated"
            onLoad={() => {
              setLoaded(true);
              // Push init packet once iframe DOM loads (and again if game fires orz:ready later).
              sendInitPacket();
            }}
          />
          {!loaded && (
            <div className="embedded-game-loading" role="status">
              <span className="embedded-game-loading-spinner" aria-hidden="true" />
              <span>Loading {meta.title}…</span>
              <span className="embedded-game-loading-hint">
                First load downloads the WebGL build (can take a few seconds). If nothing appears,{' '}
                <a href={meta.url} target="_blank" rel="noreferrer">
                  open the game directly ↗
                </a>
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return EmbeddedGame;
}
