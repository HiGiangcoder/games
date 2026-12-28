import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { GameHud } from '@/components/GameHud';
import { playSfx } from '@/lib/audioAssets';
import { getAuthUsername } from '@/lib/auth';
import {
  coalescedUpdateMatchState,
  enterMatchAsParticipant,
  getMatch,
  parseMatchParams,
  subscribeToMatch,
  updateMatchState,
  type MatchRow,
} from '@/lib/multiplayer';
import { createMatchFastLink, type MatchFastLink } from '@/lib/matchTransport';
import { InvitePanel } from '@/components/InvitePanel';
import { ChatTrigger } from '@/components/chat/ChatTrigger';
import './Minesweeper.css';

type CellValue = number | 'mine' | null;
type BoardId = '9x9' | '16x16' | '16x30';
type Role = 'host' | 'guest';

interface BoardMode {
  id: BoardId;
  rows: number;
  cols: number;
  mines: number;
  label: string;
}

// Standard board sizes: 9x9/10, 16x16/40, 16x30 (HxW)/99.
const BOARD_MODES: BoardMode[] = [
  { id: '9x9', rows: 9, cols: 9, mines: 10, label: '9×9' },
  { id: '16x16', rows: 16, cols: 16, mines: 40, label: '16×16' },
  { id: '16x30', rows: 16, cols: 30, mines: 99, label: '16×30' },
];

function modeById(id: BoardId): BoardMode {
  return BOARD_MODES.find((m) => m.id === id) ?? BOARD_MODES[0];
}

interface MsGame {
  grid: CellValue[][];
  revealed: Set<string>;
  flags: Set<string>;
  status: 'ready' | 'playing' | 'won' | 'lost';
}

interface LobbyState {
  owner: string;
  rules: BoardId;
  phase: 'lobby' | 'running' | 'done';
  ready: { host: boolean; guest: boolean };
  startedAt: number | null;
  result: { winner: Role; reason: 'boom' | 'finish' } | null;
}

interface MsSync {
  /** rows*cols chars: '_' hidden, 'F' flag, '0'-'8' revealed number, 'M' revealed mine. */
  board: string;
  status: 'playing' | 'won' | 'lost';
  timeMs: number;
  revealedCount: number;
}

interface Point {
  x: number;
  y: number;
}

const storage = createGameStorage('minesweeper');
const SYNC_MS = 1200;

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function emptyGrid(rows: number, cols: number): CellValue[][] {
  return Array.from({ length: rows }, () => Array<CellValue>(cols).fill(null));
}

function freshGame(mode: BoardMode): MsGame {
  return {
    grid: emptyGrid(mode.rows, mode.cols),
    revealed: new Set<string>(),
    flags: new Set<string>(),
    status: 'ready',
  };
}

function neighbors(x: number, y: number, rows: number, cols: number): Point[] {
  const out: Point[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) out.push({ x: nx, y: ny });
    }
  }
  return out;
}

function buildGrid(safeX: number, safeY: number, mode: BoardMode): CellValue[][] {
  const grid = emptyGrid(mode.rows, mode.cols);
  const cells: Point[] = [];
  for (let y = 0; y < mode.rows; y++) {
    for (let x = 0; x < mode.cols; x++) {
      if (x === safeX && y === safeY) continue;
      cells.push({ x, y });
    }
  }
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }
  for (let i = 0; i < Math.min(mode.mines, cells.length); i++) {
    grid[cells[i].y][cells[i].x] = 'mine';
  }
  for (let y = 0; y < mode.rows; y++) {
    for (let x = 0; x < mode.cols; x++) {
      if (grid[y][x] === 'mine') continue;
      let count = 0;
      for (const p of neighbors(x, y, mode.rows, mode.cols)) {
        if (grid[p.y][p.x] === 'mine') count++;
      }
      grid[y][x] = count;
    }
  }
  return grid;
}

function revealFrom(
  grid: CellValue[][],
  startX: number,
  startY: number,
  mode: BoardMode,
  flags: Set<string>,
): Set<string> {
  const revealed = new Set<string>();
  const startKey = keyOf(startX, startY);
  if (flags.has(startKey)) return revealed;
  const queue: Point[] = [{ x: startX, y: startY }];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) break;
    const k = keyOf(cur.x, cur.y);
    if (revealed.has(k) || flags.has(k)) continue;
    if (grid[cur.y][cur.x] === 'mine') continue;
    revealed.add(k);
    if (grid[cur.y][cur.x] === 0) {
      for (const p of neighbors(cur.x, cur.y, mode.rows, mode.cols)) {
        const pk = keyOf(p.x, p.y);
        if (!revealed.has(pk) && !flags.has(pk) && grid[p.y][p.x] !== 'mine') {
          queue.push(p);
        }
      }
    }
  }
  return revealed;
}

function encodeMsBoard(game: MsGame, mode: BoardMode): string {
  const out: string[] = new Array<string>(mode.rows * mode.cols).fill('_');
  for (let y = 0; y < mode.rows; y++) {
    for (let x = 0; x < mode.cols; x++) {
      const k = keyOf(x, y);
      const i = y * mode.cols + x;
      if (game.flags.has(k)) out[i] = 'F';
      else if (game.revealed.has(k)) {
        const v = game.grid[y][x];
        out[i] = v === 'mine' ? 'M' : String(v ?? 0);
      }
    }
  }
  return out.join('');
}

function formatClock(ms: number): string {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Read-merge-write helper for `match.state` (same pattern as Block Stack). */
async function mergeMatchState(
  matchId: string,
  mutate: (state: Record<string, unknown>) => Record<string, unknown>,
): Promise<boolean> {
  const fresh = await getMatch(matchId);
  if (!fresh) return false;
  const base = { ...(fresh.state ?? {}) };
  const next = mutate(base);
  if (next === base) return false;
  const updated = await updateMatchState(matchId, { state: next });
  return updated !== null;
}

interface SoloProps {
  mode: BoardMode;
  paused: boolean;
  onStateChange?: (state: MsSync) => void;
  /** Optional HUD rendered by the parent above the board (solo sizing). */
  renderHud?: (hud: { score: number; best: number; timeMs: number; minesLeft: number }) => ReactNode;
}

function MinesweeperSolo({ mode, paused, onStateChange, renderHud }: SoloProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [game, setGame] = useState<MsGame>(() => freshGame(mode));
  const [elapsedMs, setElapsedMs] = useState(0);
  const [flash, setFlash] = useState<Set<string>>(() => new Set());

  const startedAtRef = useRef<number | null>(null);
  const lastRightRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const touchFlagRef = useRef(false);
  const touchFlagResetRef = useRef<number | null>(null);
  const longPressRef = useRef<number | null>(null);
  const gameRef = useRef<MsGame>(game);
  gameRef.current = game;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // Score: safe cells + flags (capped at mine count to prevent farming) + win bonus.
  const score = useMemo(() => {
    let safe = 0;
    for (const k of game.revealed) {
      const [xs, ys] = k.split(',');
      if (game.grid[Number(ys)][Number(xs)] !== 'mine') safe++;
    }
    const cappedFlags = Math.min(game.flags.size, mode.mines);
    return safe * 10 + cappedFlags * 5 + (game.status === 'won' ? 500 : 0);
  }, [game, mode.mines]);

  const [best, setBest] = useState<number>(() => storage.getHighScore());
  useEffect(() => {
    if (score > 0 && storage.saveHighScore(score)) {
      setBest(storage.getHighScore());
    }
  }, [score]);

  // Play timer (starts on the first reveal, stops at win/lose or when paused).
  useEffect(() => {
    if (game.status !== 'playing' || paused) return;
    const timer = window.setInterval(() => {
      if (startedAtRef.current != null) setElapsedMs(Date.now() - startedAtRef.current);
    }, 500);
    return () => window.clearInterval(timer);
  }, [game.status, paused]);

  // Publish my board snapshot upward (parent throttles it into the match).
  useEffect(() => {
    onStateChange?.({
      board: encodeMsBoard(game, mode),
      status: game.status === 'won' ? 'won' : game.status === 'lost' ? 'lost' : 'playing',
      timeMs: elapsedMs,
      revealedCount: game.revealed.size,
    });
  }, [game, elapsedMs, mode, onStateChange]);

  useEffect(
    () => () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (longPressRef.current) window.clearTimeout(longPressRef.current);
      if (touchFlagResetRef.current) window.clearTimeout(touchFlagResetRef.current);
    },
    [],
  );

  const triggerFlash = (keys: Set<string>) => {
    setFlash(keys);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlash(new Set()), 450);
  };

  const finish = (next: MsGame, won: boolean) => {
    if (startedAtRef.current != null) {
      setElapsedMs(Date.now() - startedAtRef.current);
    }
    setGame({ ...next, status: won ? 'won' : 'lost' });
    playSfx(won ? 'win' : 'explosion');
  };

  const revealAt = (x: number, y: number) => {
    if (paused) return;
    if (game.status === 'won' || game.status === 'lost') return;
    const k = keyOf(x, y);
    if (game.revealed.has(k) || game.flags.has(k)) return;
    const safeTotal = mode.rows * mode.cols - mode.mines;
    if (game.status === 'ready') {
      const grid = buildGrid(x, y, mode);
      startedAtRef.current = Date.now();
      const revealed = revealFrom(grid, x, y, mode, game.flags);
      const next: MsGame = { grid, revealed, flags: game.flags, status: 'playing' };
      if (revealed.size >= safeTotal) {
        finish(next, true);
      } else {
        setGame(next);
        playSfx('click');
      }
      return;
    }
    if (game.grid[y][x] === 'mine') {
      finish({ ...game, revealed: new Set([...game.revealed, k]) }, false);
      return;
    }
    const newly = revealFrom(game.grid, x, y, mode, game.flags);
    const revealed = new Set([...game.revealed, ...newly]);
    const next: MsGame = { ...game, revealed };
    if (revealed.size >= safeTotal) {
      finish(next, true);
    } else {
      setGame(next);
      playSfx('click');
    }
  };

  const toggleFlag = useCallback((x: number, y: number) => {
    if (pausedRef.current) return;
    const cur = gameRef.current;
    if (cur.status !== 'playing') return;
    const k = keyOf(x, y);
    if (cur.revealed.has(k)) return;
    const flags = new Set(cur.flags);
    if (flags.has(k)) flags.delete(k);
    else flags.add(k);
    setGame({ ...cur, flags });
    playSfx('select');
  }, []);

  // Chord: with a revealed number cell, open its neighbors when the flag count
  // matches the number; otherwise flash the untouched neighbors once.
  const chordAt = (x: number, y: number) => {
    if (paused) return;
    if (game.status !== 'playing') return;
    const k = keyOf(x, y);
    if (!game.revealed.has(k)) return;
    const v = game.grid[y][x];
    if (typeof v !== 'number') return;
    const nbrs = neighbors(x, y, mode.rows, mode.cols);
    const flagCount = nbrs.filter((p) => game.flags.has(keyOf(p.x, p.y))).length;
    const targets = nbrs.filter(
      (p) => !game.flags.has(keyOf(p.x, p.y)) && !game.revealed.has(keyOf(p.x, p.y)),
    );
    if (flagCount !== v) {
      if (targets.length > 0) {
        triggerFlash(new Set(targets.map((p) => keyOf(p.x, p.y))));
        playSfx('tick');
      }
      return;
    }
    if (targets.length === 0) return;
    const mineTarget = targets.find((p) => game.grid[p.y][p.x] === 'mine');
    if (mineTarget) {
      finish(
        { ...game, revealed: new Set([...game.revealed, keyOf(mineTarget.x, mineTarget.y)]) },
        false,
      );
      return;
    }
    const newly = new Set<string>();
    for (const t of targets) {
      for (const kk of revealFrom(game.grid, t.x, t.y, mode, game.flags)) newly.add(kk);
    }
    const revealed = new Set([...game.revealed, ...newly]);
    const next: MsGame = { ...game, revealed };
    const safeTotal = mode.rows * mode.cols - mode.mines;
    if (revealed.size >= safeTotal) {
      finish(next, true);
    } else {
      setGame(next);
      playSfx('click');
    }
  };

  const handleRightDown = (x: number, y: number) => {
    const now = Date.now();
    const last = lastRightRef.current;
    const isDouble = last !== null && last.x === x && last.y === y && now - last.t <= 350;
    lastRightRef.current = { x, y, t: now };
    if (isDouble && game.revealed.has(keyOf(x, y))) {
      lastRightRef.current = null;
      chordAt(x, y);
      return;
    }
    toggleFlag(x, y);
  };

  const cellFromPoint = (clientX: number, clientY: number): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * mode.cols);
    const y = Math.floor(((clientY - rect.top) / rect.height) * mode.rows);
    if (x < 0 || x >= mode.cols || y < 0 || y >= mode.rows) return null;
    return { x, y };
  };

  const cancelLongPress = () => {
    if (longPressRef.current) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 300;
    const height = canvas.clientHeight || width;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, width, height);
    const cell = width / mode.cols;
    ctx.font = `${Math.round(cell * 0.55)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = 0; y < mode.rows; y++) {
      for (let x = 0; x < mode.cols; x++) {
        const k = keyOf(x, y);
        const v = game.grid[y][x];
        const isRevealed = game.revealed.has(k);
        const flagged = game.flags.has(k);
        const isFlashing = flash.has(k);
        let bg = '#0f172a';
        if (isRevealed) bg = '#1e3a5f';
        else if (flagged) bg = '#3b2f0b';
        if (isFlashing) bg = '#4a6fa5';
        ctx.fillStyle = bg;
        ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
        if (isRevealed && v === 'mine') {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
        } else if (isRevealed && typeof v === 'number' && v > 0) {
          ctx.fillStyle = v === 1 ? '#38bdf8' : v === 2 ? '#4ade80' : v === 3 ? '#fbbf24' : '#f87171';
          ctx.fillText(String(v), x * cell + cell / 2, y * cell + cell / 2 + 1);
        } else if (!isRevealed && flagged) {
          ctx.fillStyle = '#fbbf24';
          ctx.fillText('⚑', x * cell + cell / 2, y * cell + cell / 2 + 1);
        } else if (!isRevealed && !isFlashing) {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(x * cell + cell * 0.3, y * cell + cell * 0.3, cell * 0.4, cell * 0.4);
        }
      }
    }
  }, [game, flash, mode]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw]);

  return (
    <>
      {renderHud?.({
        score,
        best,
        timeMs: elapsedMs,
        minesLeft: mode.mines - game.flags.size,
      })}
      <div className="minesweeper-canvas-box" style={{ aspectRatio: `${mode.cols} / ${mode.rows}` }}>
        <canvas
          ref={canvasRef}
          className="minesweeper-canvas"
          onMouseDown={(e) => {
            if (touchFlagRef.current) {
              touchFlagRef.current = false;
              return;
            }
            const cell = cellFromPoint(e.clientX, e.clientY);
            if (!cell) return;
            if (e.button === 2) handleRightDown(cell.x, cell.y);
            else if (e.button === 0) revealAt(cell.x, cell.y);
          }}
          onContextMenu={(e) => e.preventDefault()}
          onTouchStart={(e) => {
            if (touchFlagResetRef.current) {
              window.clearTimeout(touchFlagResetRef.current);
              touchFlagResetRef.current = null;
            }
            touchFlagRef.current = false;
            const t = e.touches[0];
            if (!t) return;
            const cell = cellFromPoint(t.clientX, t.clientY);
            if (!cell) return;
            cancelLongPress();
            longPressRef.current = window.setTimeout(() => {
              longPressRef.current = null;
              touchFlagRef.current = true;
              toggleFlag(cell.x, cell.y);
            }, 500);
          }}
          onTouchEnd={() => {
            cancelLongPress();
            if (touchFlagRef.current) {
              if (touchFlagResetRef.current) window.clearTimeout(touchFlagResetRef.current);
              touchFlagResetRef.current = window.setTimeout(() => {
                touchFlagResetRef.current = null;
                touchFlagRef.current = false;
              }, 400);
            }
          }}
          onTouchCancel={() => {
            cancelLongPress();
            touchFlagRef.current = false;
          }}
          onTouchMove={cancelLongPress}
          aria-label="Minesweeper board"
        />
      </div>
    </>
  );
}

export default function Minesweeper(_props: GameComponentProps) {
  const [uiMode, setUiMode] = useState<'solo' | '1v1'>('solo');
  const [boardId, setBoardId] = useState<BoardId>('9x9');
  const [runId, setRunId] = useState(0);
  const [mySync, setMySync] = useState<MsSync | null>(null);

  const [matchId, setMatchId] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [matchRow, setMatchRow] = useState<MatchRow | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [opponent, setOpponent] = useState<MsSync | null>(null);
  const [rulesPick, setRulesPick] = useState<BoardId>('9x9');

  const uiModeRef = useRef<'solo' | '1v1'>('solo');
  const matchIdRef = useRef<string | null>(null);
  const roleRef = useRef<Role | null>(null);
  const lobbyRef = useRef<LobbyState | null>(null);
  const opponentRef = useRef<MsSync | null>(null);
  const mySyncRef = useRef<MsSync | null>(null);
  const localResultRef = useRef<LobbyState['result']>(null);
  const resultWrittenRef = useRef(false);
  const prevPhaseRef = useRef<LobbyState['phase'] | null>(null);

  const mode = uiMode === '1v1' && lobby ? modeById(lobby.rules) : modeById(boardId);
  const running = lobby?.phase === 'running';
  const versusDone = uiMode === '1v1' && lobby?.phase === 'done' && lobby.result !== null;
  const versusWon = versusDone && lobby?.result?.winner === role;
  const paused = uiMode === '1v1' && lobby?.phase !== 'running';

  const fastLinkRef = useRef<MatchFastLink<{ type: 'board'; sync: MsSync }> | null>(null);
  const opponentCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastSentSigRef = useRef('');

  const handleState = useCallback((s: MsSync) => {
    mySyncRef.current = s;
    setMySync(s);
    if (lobbyRef.current?.phase === 'running') {
      fastLinkRef.current?.sendCoalesced('board', { type: 'board', sync: s });
    }
  }, []);

  /**
   * Single atomic PATCH (zero GET roundtrips!) for periodic SQLite checkpointing
   * and final race result.
   */
  const flushState = useCallback(async (force = false): Promise<void> => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    if (!id || !r) return;
    const payload = mySyncRef.current;
    const pending =
      localResultRef.current && !resultWrittenRef.current && lobbyRef.current?.phase === 'running'
        ? localResultRef.current
        : null;

    if (pending) {
      const ok = await updateMatchState(id, {
        ...(payload ? { playerRole: r, playerState: payload } : {}),
        lobbyPatch: { phase: 'done', result: pending },
        status: 'finished',
      });
      if (ok) resultWrittenRef.current = true;
      return;
    }

    if (!payload) return;
    const sig = `${payload.status}:${payload.revealedCount}:${payload.board}`;
    if (!force && sig === lastSentSigRef.current) return;
    lastSentSigRef.current = sig;
    coalescedUpdateMatchState(id, 'player', { playerRole: r, playerState: payload });
  }, []);

  const publishEnd = useCallback(
    (result: NonNullable<LobbyState['result']>) => {
      localResultRef.current = result;
      void flushState(true);
    },
    [flushState],
  );

  // Race end detection: first to clear wins, first to hit a mine loses.
  const myStatus = mySync?.status ?? 'playing';
  useEffect(() => {
    if (lobby?.phase !== 'running') return;
    if (myStatus === 'won') {
      publishEnd({ winner: roleRef.current ?? 'host', reason: 'finish' });
    } else if (myStatus === 'lost') {
      publishEnd({ winner: roleRef.current === 'guest' ? 'host' : 'guest', reason: 'boom' });
    }
  }, [myStatus, lobby?.phase, publishEnd]);

  const setReady = useCallback(async () => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    const lb = lobbyRef.current;
    if (!id || !r || !lb || lb.phase !== 'lobby') return;
    const current = r === 'host' ? lb.ready.host : lb.ready.guest;
    await updateMatchState(id, { lobbyPatch: { ready: { [r]: !current } } });
    playSfx('confirmation');
  }, []);

  const setRules = useCallback((rules: BoardId) => {
    setRulesPick(rules);
    const id = matchIdRef.current;
    if (!id || lobbyRef.current?.phase !== 'lobby') return;
    void mergeMatchState(id, (state) => {
      const lb = state.lobby as LobbyState | undefined;
      if (!lb || lb.phase !== 'lobby') return state;
      return { ...state, lobby: { ...lb, rules } };
    });
    playSfx('switch');
  }, []);

  const backToLobby = useCallback(async () => {
    localResultRef.current = null;
    resultWrittenRef.current = false;
    mySyncRef.current = null;
    lastSentSigRef.current = '';
    opponentRef.current = null;
    setOpponent(null);
    setMySync(null);
    setRunId((r) => r + 1);
    const id = matchIdRef.current;
    if (id && lobbyRef.current?.phase === 'done') {
      await updateMatchState(id, {
        statePatch: { players: {} },
        lobbyPatch: { phase: 'lobby', ready: { host: false, guest: false }, startedAt: null, result: null },
        status: 'playing',
      });
    }
  }, []);

  const playAgainSolo = useCallback(() => {
    setMySync(null);
    setRunId((r) => r + 1);
  }, []);

  const applyMatch = useCallback((m: MatchRow) => {
    setMatchRow(m);
    const st = (m.state ?? {}) as { lobby?: LobbyState; players?: Record<string, MsSync> };
    const nextPhase = st.lobby?.phase ?? lobbyRef.current?.phase;
    if (st.lobby) {
      lobbyRef.current = st.lobby;
      setLobby(st.lobby);
    }
    const oppRole: Role = roleRef.current === 'host' ? 'guest' : 'host';
    const opp = st.players?.[oppRole] ?? null;
    if (!opp || nextPhase === 'lobby') {
      opponentRef.current = null;
      setOpponent(null);
    } else {
      const cur = opponentRef.current;
      const isFresher =
        !cur ||
        opp.revealedCount >= cur.revealedCount ||
        (cur.status === 'playing' && opp.status !== 'playing');
      if (isFresher) {
        opponentRef.current = opp;
        setOpponent(opp);
      }
    }
  }, []);

  const [joinError, setJoinError] = useState<string | null>(null);

  // Join or rejoin a match opened from an invite link (?match=...&mode=online).
  useEffect(() => {
    const { matchId: urlMatchId, mode: urlMode } = parseMatchParams();
    if (!urlMatchId || urlMode !== 'online') return;
    uiModeRef.current = '1v1';
    setUiMode('1v1');
    let cancelled = false;
    void (async () => {
      const entered = await enterMatchAsParticipant(urlMatchId);
      if (cancelled) return;
      if (!entered.match || !entered.role) {
        setJoinError(
          entered.error ??
            'This match link is invalid or expired. Create a new invite from the 1v1 panel.',
        );
        return;
      }
      setJoinError(null);
      roleRef.current = entered.role;
      matchIdRef.current = urlMatchId;
      setRole(entered.role);
      setMatchId(urlMatchId);
      applyMatch(entered.match);
    })();
    return () => {
      cancelled = true;
    };
  }, [applyMatch]);

  // Live subscription for the match (lobby transitions + opponent board).
  useEffect(() => {
    if (!matchId) return;
    const unsub = subscribeToMatch(matchId, applyMatch);
    void getMatch(matchId).then((m) => {
      if (m) applyMatch(m);
    });
    return () => unsub();
  }, [matchId, applyMatch]);

  // WebRTC P2P DataChannel for instant opponent board updates (~25ms).
  useEffect(() => {
    if (!matchId || !role) return;
    const link = createMatchFastLink<{ type: 'board'; sync: MsSync }>(matchId, role, (msg) => {
      if (msg.type !== 'board') return;
      opponentRef.current = msg.sync;
      setOpponent(msg.sync);
    });
    fastLinkRef.current = link;
    return () => {
      fastLinkRef.current = null;
      link.close();
    };
  }, [matchId, role]);

  // Lobby phase transitions: simultaneous (re)start, end sound, return to lobby.
  useEffect(() => {
    const phase = lobby?.phase ?? null;
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase === 'running' && prev !== 'running') {
      localResultRef.current = null;
      resultWrittenRef.current = false;
      mySyncRef.current = null;
      lastSentSigRef.current = '';
      opponentRef.current = null;
      setOpponent(null);
      setMySync(null);
      setRunId((r) => r + 1);
    } else if (phase === 'lobby' && prev === 'done') {
      localResultRef.current = null;
      resultWrittenRef.current = false;
      mySyncRef.current = null;
      lastSentSigRef.current = '';
      opponentRef.current = null;
      setOpponent(null);
      setMySync(null);
      setRunId((r) => r + 1);
    } else if (phase === 'done' && prev === 'running' && myStatus === 'playing') {
      playSfx(lobby?.result?.winner === roleRef.current ? 'win' : 'gameover');
    }
  }, [lobby?.phase, lobby?.result?.winner, myStatus]);

  // Auto-start: host transitions lobby -> running as soon as both players are ready.
  useEffect(() => {
    if (!matchId || !matchRow || !lobby || role !== 'host') return;
    if (lobby.phase !== 'lobby' || !matchRow.guestUsername) return;
    if (!lobby.ready.host || !lobby.ready.guest) return;
    void updateMatchState(matchId, {
      lobbyPatch: { phase: 'running', startedAt: Date.now() },
    });
  }, [matchId, matchRow, lobby, role]);

  // Sync my board upward (throttled) while running; retries a pending result.
  useEffect(() => {
    if (!matchId || !role) return;
    if (lobby?.phase !== 'running') return;
    void flushState();
    const timer = window.setInterval(() => {
      void flushState();
    }, SYNC_MS);
    return () => window.clearInterval(timer);
  }, [matchId, role, lobby?.phase, flushState]);

  // Keep the owner's rules picker in sync with the lobby (e.g. after reload).
  useEffect(() => {
    if (lobby && role) setRulesPick(lobby.rules);
  }, [lobby, role]);

  const selectMode = (next: 'solo' | '1v1') => {
    uiModeRef.current = next;
    setUiMode(next);
    playSfx('switch');
  };

  const selectBoard = (id: BoardId) => {
    setBoardId(id);
    setMySync(null);
    setRunId((r) => r + 1);
    playSfx('switch');
  };

  const drawOpponentBoard = useCallback(() => {
    const canvas = opponentCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 180;
    const height = width * (mode.rows / mode.cols);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, width, height);
    const cell = width / mode.cols;
    const sync = opponentRef.current;
    ctx.font = `${Math.round(cell * 0.55)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (sync) {
      for (let i = 0; i < sync.board.length && i < mode.rows * mode.cols; i++) {
        const ch = sync.board[i];
        const x = i % mode.cols;
        const y = Math.floor(i / mode.cols);
        if (ch === '_') continue;
        let bg = '#1e3a5f';
        if (ch === 'F') bg = '#3b2f0b';
        if (ch === 'M') bg = '#ef4444';
        ctx.fillStyle = bg;
        ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
        if (ch >= '1' && ch <= '8') {
          const n = Number(ch);
          ctx.fillStyle = n === 1 ? '#38bdf8' : n === 2 ? '#4ade80' : n === 3 ? '#fbbf24' : '#f87171';
          ctx.fillText(ch, x * cell + cell / 2, y * cell + cell / 2 + 1);
        } else if (ch === 'F') {
          ctx.fillStyle = '#fbbf24';
          ctx.fillText('⚑', x * cell + cell / 2, y * cell + cell / 2 + 1);
        }
      }
    }
  }, [mode.cols, mode.rows]);

  useEffect(() => {
    drawOpponentBoard();
  }, [drawOpponentBoard, opponent, uiMode, matchId]);

  useEffect(() => {
    const canvas = opponentCanvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => drawOpponentBoard());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [drawOpponentBoard, uiMode, matchId]);

  const myReady = lobby ? (role === 'host' ? lobby.ready.host : lobby.ready.guest) : false;
  const opponentReady = lobby ? (role === 'host' ? lobby.ready.guest : lobby.ready.host) : false;
  const opponentName = matchRow && role
    ? role === 'host'
      ? matchRow.guestUsername ?? null
      : matchRow.hostUsername
    : null;
  const opponentUserId = matchRow && role
    ? role === 'host'
      ? matchRow.guestUserId
      : matchRow.hostUserId
    : null;

  const lobbyStatus = joinError
    ? joinError
    : !matchId
      ? 'Share the invite link to open the lobby.'
      : !matchRow?.guestUsername
        ? 'Waiting for the opponent to join the lobby…'
        : lobby?.phase === 'running'
          ? 'Match in progress.'
          : 'Both players press Ready — the game starts together.';

  const hint = uiMode === '1v1'
    ? lobbyStatus
    : myStatus === 'won'
      ? 'Mines cleared! You win.'
      : myStatus === 'lost'
        ? 'Boom! Mine hit.'
        : 'Left-click to reveal, right-click to flag, double right-click to chord. First click is safe.';

  const ratio = mode.cols / mode.rows;
  // Fill the stage: height follows the viewport, capped by the stage width.
  // (Solo only — 1v1 keeps the opponent rail narrow and shares this width.)
  const boardWidth = `min(100%, calc(max(100dvh - 280px, 420px) * ${ratio.toFixed(4)}), 1100px)`;

  return (
    <div className="minesweeper-root">
      <div className="minesweeper-main">
        <div className="minesweeper-left">
          {uiMode === 'solo' && (
            <div className="minesweeper-mode-group">
              {BOARD_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`btn ${boardId === m.id ? 'btn-primary' : ''}`}
                  onClick={() => selectBoard(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          <div className="minesweeper-mode-group">
            <button
              type="button"
              className={`btn ${uiMode === 'solo' ? 'btn-primary' : ''}`}
              disabled={running}
              onClick={() => selectMode('solo')}
            >
              Solo
            </button>
            <button
              type="button"
              className={`btn ${uiMode === '1v1' ? 'btn-primary' : ''}`}
              onClick={() => selectMode('1v1')}
            >
              1v1
            </button>
          </div>

          {uiMode === '1v1' && (
            <div className="minesweeper-lobby">
              {role !== 'guest' && (
                <InvitePanel
                  gameId="minesweeper"
                  initialState={{
                    lobby: {
                      owner: getAuthUsername() ?? 'unknown',
                      rules: rulesPick,
                      phase: 'lobby',
                      ready: { host: false, guest: false },
                      startedAt: null,
                      result: null,
                    },
                  }}
                  onMatchCreated={(id) => {
                    localResultRef.current = null;
                    resultWrittenRef.current = false;
                    mySyncRef.current = null;
                    lastSentSigRef.current = '';
                    opponentRef.current = null;
                    setOpponent(null);
                    setMySync(null);
                    matchIdRef.current = id;
                    roleRef.current = 'host';
                    setMatchId(id);
                    setRole('host');
                  }}
                />
              )}

              {matchId && lobby && (
                <>
                  <div className="minesweeper-player-row">
                    <span>
                      {role === 'host' ? matchRow?.hostUsername ?? 'unknown' : matchRow?.guestUsername ?? 'unknown'} (you)
                    </span>
                    <span className={myReady ? 'minesweeper-ready-yes' : ''}>{myReady ? '✓ Ready' : '…'}</span>
                  </div>
                  <div className="minesweeper-player-row">
                    <span>
                      <ChatTrigger username={opponentName} userId={opponentUserId}>
                        {opponentName ?? 'Opponent (waiting…)'}
                      </ChatTrigger>
                    </span>
                    <span className={opponentReady ? 'minesweeper-ready-yes' : ''}>
                      {opponentReady ? '✓ Ready' : '…'}
                    </span>
                  </div>

                  <div className="minesweeper-rules-row">
                    <span className="minesweeper-stat-label">Board</span>
                    {role === 'host' ? (
                      <div className="minesweeper-mode-group">
                        {BOARD_MODES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={`btn ${rulesPick === m.id ? 'btn-primary' : ''}`}
                            disabled={lobby.phase !== 'lobby'}
                            onClick={() => setRules(m.id)}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span>{modeById(lobby.rules).label}</span>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`btn ${myReady ? 'btn-primary' : ''}`}
                    disabled={!matchId || lobby.phase !== 'lobby'}
                    onClick={() => void setReady()}
                  >
                    {myReady ? 'Cancel Ready' : 'Ready'}
                  </button>
                  <p className="minesweeper-lobby-status">{lobbyStatus}</p>
                </>
              )}
            </div>
          )}
        </div>

        <div className="minesweeper-playfield">
          <div
            className="minesweeper-board-wrap"
            style={{ width: boardWidth }}
          >
            <MinesweeperSolo
              key={uiMode === '1v1' ? `vs-${runId}-${mode.id}` : `solo-${boardId}-${runId}`}
              mode={mode}
              paused={paused}
              onStateChange={handleState}
              renderHud={(hud) => (
                <GameHud
                  score={hud.score}
                  best={hud.best}
                  stats={[
                    { label: 'Time', value: formatClock(hud.timeMs) },
                    { label: 'Mines', value: String(hud.minesLeft) },
                  ]}
                />
              )}
            />

            {uiMode === 'solo' && (myStatus === 'won' || myStatus === 'lost') && (
              <div className="minesweeper-overlay">
                <h2>{myStatus === 'won' ? 'Mines cleared!' : 'Boom!'}</h2>
                {myStatus === 'won' && mySync && (
                  <p>
                    Time: <strong>{formatClock(mySync.timeMs)}</strong>
                  </p>
                )}
                <button type="button" className="btn btn-primary" onClick={playAgainSolo}>
                  Play Again
                </button>
              </div>
            )}

            {versusDone && (
              <div className="minesweeper-overlay">
                <h2>{versusWon ? 'You won!' : 'You lost'}</h2>
                <p>
                  {lobby?.result?.reason === 'finish'
                    ? versusWon
                      ? 'You cleared the board first!'
                      : 'Your opponent cleared the board first.'
                    : versusWon
                      ? 'Your opponent hit a mine first.'
                      : 'You hit a mine first.'}
                </p>
                <button type="button" className="btn btn-primary" onClick={() => void backToLobby()}>
                  Return to lobby
                </button>
              </div>
            )}
          </div>

          {uiMode === '1v1' && matchId && (
            <div className="minesweeper-opponent">
              <span className="minesweeper-side-label">
                <ChatTrigger username={opponentName} userId={opponentUserId}>
                  {opponentName ?? 'OPPONENT'}
                </ChatTrigger>
              </span>
              <canvas
                ref={opponentCanvasRef}
                className="minesweeper-opponent-canvas"
                aria-label="Opponent board"
              />
              <div className="minesweeper-opponent-stats">
                {opponent ? (
                  <>
                    <span>{formatClock(opponent.timeMs)}</span>
                    <span>
                      {opponent.revealedCount} / {mode.rows * mode.cols - mode.mines}
                    </span>
                    <span>{opponent.status === 'won' ? 'Finished' : opponent.status === 'lost' ? 'Boom' : 'Playing'}</span>
                  </>
                ) : (
                  <span>Waiting…</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="minesweeper-hint">{hint}</p>
    </div>
  );
}
