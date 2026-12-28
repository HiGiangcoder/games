import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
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
import { GameHud } from '@/components/GameHud';
import './BlockStack.css';

type Phase = 'ready' | 'playing' | 'gameover';
type UiMode = 'marathon' | 'sprint40' | '1v1';
type RulesMode = 'marathon' | 'sprint40';
type Role = 'host' | 'guest';

interface Point {
  x: number;
  y: number;
}

interface PieceSet {
  id: number;
  color: string;
  m: number[][];
}

interface ActivePiece {
  color: string;
  matrix: number[][];
  x: number;
  y: number;
}

interface LobbyState {
  owner: string;
  rules: RulesMode;
  phase: 'lobby' | 'running' | 'done';
  ready: { host: boolean; guest: boolean };
  startedAt: number | null;
  result: { winner: Role; reason: 'topout' | 'finish'; timeMs?: number } | null;
}

interface PlayerSync {
  board: string;
  score: number;
  lines: number;
  toppedOut: boolean;
  done: boolean;
  timeMs: number;
}

interface SprintResult {
  timeMs: number;
  newBest: boolean;
}

const COLS = 10;
const ROWS = 20;
const NEXT_COUNT = 5;
const SPRINT_LINES = 40;
const SPRINT_TICK_MS = 800;
const SYNC_MS = 120;
const CHECKPOINT_MS = 1200;
const SPRINT_BEST_KEY = 'sprint40Best';

// The 7 standard tetrominoes (4 cells each), in standard SRS square bounding boxes
// (I: 4x4, O: 2x2, T/S/Z/J/L: 3x3) so rotation happens in-place with zero drift.
const PIECE_SETS: PieceSet[] = [
  { id: 1, color: '#f43f5e', m: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]] },
  { id: 2, color: '#fbbf24', m: [[1, 1], [1, 1]] },
  { id: 3, color: '#a78bfa', m: [[0, 1, 0], [1, 1, 1], [0, 0, 0]] },
  { id: 4, color: '#38bdf8', m: [[0, 1, 1], [1, 1, 0], [0, 0, 0]] },
  { id: 5, color: '#fb923c', m: [[1, 1, 0], [0, 1, 1], [0, 0, 0]] },
  { id: 6, color: '#4ade80', m: [[1, 0, 0], [1, 1, 1], [0, 0, 0]] },
  { id: 7, color: '#f472b6', m: [[0, 0, 1], [1, 1, 1], [0, 0, 0]] },
];

const ID_TO_COLOR: Record<string, string> = { '0': '' };
const COLOR_TO_ID: Record<string, string> = {};
PIECE_SETS.forEach((set) => {
  ID_TO_COLOR[String(set.id)] = set.color;
  COLOR_TO_ID[set.color] = String(set.id);
});

// Wall/floor kick offsets tried in order after a rotation.
const KICK_OFFSETS: Point[] = [
  { x: 0, y: 0 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -2, y: 0 },
  { x: 2, y: 0 },
  { x: 0, y: -2 },
];

function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function rotateMatrixCW(m: number[][]): number[][] {
  const rows = m.length;
  const cols = m[0].length;
  const out: number[][] = [];
  for (let x = 0; x < cols; x++) {
    out[x] = new Array<number>(rows).fill(0);
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (m[y][x] === 1) {
        out[x][rows - 1 - y] = 1;
      }
    }
  }
  return out;
}

function rotateMatrixCCW(m: number[][]): number[][] {
  const rows = m.length;
  const cols = m[0].length;
  const out: number[][] = [];
  for (let x = 0; x < cols; x++) {
    out[x] = new Array<number>(rows).fill(0);
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (m[y][x] === 1) {
        out[cols - 1 - x][y] = 1;
      }
    }
  }
  return out;
}

function toPts(m: number[][], ox: number, oy: number): Point[] {
  const pts: Point[] = [];
  for (let y = 0; y < m.length; y++) {
    for (let x = 0; x < m[y].length; x++) {
      if (m[y][x] === 1) pts.push({ x: ox + x, y: oy + y });
    }
  }
  return pts;
}

function matrixToPoints(m: number[][]): Point[] {
  return toPts(m, 0, 0);
}

function makeBoard(): (string | null)[][] {
  return Array.from({ length: ROWS }, () => Array<string | null>(COLS).fill(null));
}

function collides(board: (string | null)[][], pts: Point[]): boolean {
  for (const p of pts) {
    if (p.x < 0 || p.x >= COLS || p.y >= ROWS) return true;
    if (p.y >= 0 && board[p.y][p.x] !== null) return true;
  }
  return false;
}

function getAction(code: string): 'left' | 'right' | 'rotateCW' | 'rotateCCW' | 'softdrop' | 'harddrop' | null {
  if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
  if (code === 'ArrowRight' || code === 'KeyD') return 'right';
  if (code === 'ArrowUp' || code === 'KeyX') return 'rotateCW';
  if (code === 'KeyZ') return 'rotateCCW';
  if (code === 'ArrowDown' || code === 'KeyS') return 'softdrop';
  if (code === 'Space' || code === ' ' || code === 'ShiftLeft' || code === 'ShiftRight') return 'harddrop';
  return null;
}

/** Encode the board (including the falling piece) as ROWS*COLS digits: '0' empty, '1'-'7' colors. */
function encodeBoard(board: (string | null)[][], piece: ActivePiece | null): string {
  const cells: string[] = new Array<string>(ROWS * COLS).fill('0');
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const color = board[y][x];
      if (color) cells[y * COLS + x] = COLOR_TO_ID[color] ?? '0';
    }
  }
  if (piece) {
    for (const p of toPts(piece.matrix, piece.x, piece.y)) {
      if (p.y >= 0 && p.y < ROWS && p.x >= 0 && p.x < COLS) {
        cells[p.y * COLS + p.x] = COLOR_TO_ID[piece.color] ?? '0';
      }
    }
  }
  return cells.join('');
}

function formatTime(ms: number): string {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const cs = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number, cell: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 1; x < COLS; x++) {
    ctx.moveTo(Math.round(x * cell) + 0.5, 0);
    ctx.lineTo(Math.round(x * cell) + 0.5, height);
  }
  for (let y = 1; y < ROWS; y++) {
    ctx.moveTo(0, Math.round(y * cell) + 0.5);
    ctx.lineTo(width, Math.round(y * cell) + 0.5);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);
  ctx.restore();
}

function drawNextQueue(canvas: HTMLCanvasElement, queue: PieceSet[]): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 96;
  const height = canvas.clientHeight || 312;
  // Each slot is 4 cells tall with a 1-cell gap, so total height = cell * (5 * NEXT_COUNT - 1).
  const cell = Math.max(
    6,
    Math.min(Math.floor(width / 4), Math.floor(height / (NEXT_COUNT * 5 - 1))),
  );
  const slotH = cell * 4;
  const gap = cell;
  const stackH = NEXT_COUNT * slotH + (NEXT_COUNT - 1) * gap;
  const top = Math.max(0, (height - stackH) / 2);
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, width, height);
  queue.slice(0, NEXT_COUNT).forEach((set, index) => {
    const pts = matrixToPoints(set.m);
    if (pts.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pw = (maxX - minX + 1) * cell;
    const ph = (maxY - minY + 1) * cell;
    const ox = (width - pw) / 2 - minX * cell;
    const oy = top + index * (slotH + gap) + (slotH - ph) / 2 - minY * cell;
    ctx.fillStyle = set.color;
    for (const p of pts) {
      ctx.fillRect(ox + p.x * cell + 0.5, oy + p.y * cell + 0.5, cell - 1, cell - 1);
    }
  });
}

/**
 * Read-merge-write helper for `match.state`. Concurrent writers may briefly
 * clobber each other; the next sync tick (<= SYNC_MS) heals any lost patch.
 * `mutate` returning its input unchanged skips the write entirely.
 */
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

const storage = createGameStorage('block-stack');

export default function BlockStackGame(_props: GameComponentProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nextCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const opponentCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [phase, setPhase] = useState<Phase>('ready');
  const [uiMode, setUiMode] = useState<UiMode>('marathon');
  const [score, setScore] = useState(0);
  const [lines, setLines] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [sprintResult, setSprintResult] = useState<SprintResult | null>(null);
  const [highScore, setHighScore] = useState<number>(() => storage.getHighScore());
  const [bestTime, setBestTime] = useState<number>(() => storage.get<number>(SPRINT_BEST_KEY, 0));
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [rulesPick, setRulesPick] = useState<RulesMode>('marathon');

  const [matchId, setMatchId] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [matchRow, setMatchRow] = useState<MatchRow | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [opponent, setOpponent] = useState<PlayerSync | null>(null);

  const phaseRef = useRef<Phase>('ready');
  const uiModeRef = useRef<UiMode>('marathon');
  const rulesRef = useRef<RulesMode>('marathon');
  const boardRef = useRef<(string | null)[][]>(makeBoard());
  const pieceRef = useRef<ActivePiece | null>(null);
  const queueRef = useRef<PieceSet[]>([]);
  const scoreRef = useRef(0);
  const linesRef = useRef(0);
  const elapsedRef = useRef(0);
  const sprintStartRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  const toppedOutRef = useRef(false);
  const localResultRef = useRef<LobbyState['result']>(null);
  const resultWrittenRef = useRef(false);
  const matchIdRef = useRef<string | null>(null);
  const roleRef = useRef<Role | null>(null);
  const lobbyRef = useRef<LobbyState | null>(null);
  const opponentRef = useRef<PlayerSync | null>(null);

  const syncPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const fillQueue = useCallback(() => {
    while (queueRef.current.length < NEXT_COUNT + 1) {
      queueRef.current.push(...shuffle(PIECE_SETS));
    }
  }, []);

  const addScore = useCallback((value: number) => {
    scoreRef.current += value;
    setScore(scoreRef.current);
    if (storage.saveHighScore(scoreRef.current)) {
      setHighScore(scoreRef.current);
      setIsNewRecord(true);
    }
  }, []);

  const spawnPiece = useCallback((): boolean => {
    fillQueue();
    const set = queueRef.current.shift();
    if (!set) return false;
    fillQueue();
    const base = matrixToPoints(set.m);
    let minX = COLS;
    let maxX = -1;
    for (const p of base) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
    }
    const x = Math.floor((COLS - (maxX - minX + 1)) / 2) - minX;
    const y = 0;
    if (collides(boardRef.current, toPts(set.m, x, y))) return false;
    pieceRef.current = { color: set.color, matrix: set.m, x, y };
    return true;
  }, [fillQueue]);

  /** Publish the local result into the lobby (guarded: only while running, once). */
  const writeDone = useCallback(async (result: NonNullable<LobbyState['result']>): Promise<void> => {
    if (uiModeRef.current !== '1v1') return;
    localResultRef.current = result;
    const id = matchIdRef.current;
    if (!id || resultWrittenRef.current || lobbyRef.current?.phase !== 'running') return;
    const ok = await mergeMatchState(id, (state) => {
      const lb = state.lobby as LobbyState | undefined;
      if (!lb || lb.phase !== 'running') return state;
      return { ...state, lobby: { ...lb, phase: 'done', result } };
    });
    if (ok) resultWrittenRef.current = true;
  }, []);

  const fastLinkRef = useRef<MatchFastLink<{ type: 'board'; sync: PlayerSync }> | null>(null);
  const lastBoardSigRef = useRef('');
  const lastCheckpointAtRef = useRef(0);

  const buildPlayerSync = useCallback((): PlayerSync => {
    return {
      board: encodeBoard(boardRef.current, pieceRef.current),
      score: scoreRef.current,
      lines: linesRef.current,
      toppedOut: toppedOutRef.current,
      done: finishedRef.current,
      timeMs: elapsedRef.current,
    };
  }, []);

  /** Publish my board snapshot via instant P2P (~25ms) + coalesced single-PATCH checkpoint (zero GET!). */
  const sendState = useCallback(
    async (forceCheckpoint = false): Promise<void> => {
      if (uiModeRef.current !== '1v1') return;
      const id = matchIdRef.current;
      const r = roleRef.current;
      if (!id || !r) return;
      const payload = buildPlayerSync();
      const sig = `${payload.score}:${payload.lines}:${payload.toppedOut}:${payload.done}:${payload.board}`;
      if (!forceCheckpoint && sig === lastBoardSigRef.current) return;
      lastBoardSigRef.current = sig;

      fastLinkRef.current?.sendCoalesced('board', { type: 'board', sync: payload });

      const now = performance.now();
      if (forceCheckpoint || now - lastCheckpointAtRef.current >= CHECKPOINT_MS) {
        lastCheckpointAtRef.current = now;
        coalescedUpdateMatchState(id, 'player', { playerRole: r, playerState: payload });
      }
    },
    [buildPlayerSync],
  );

  /**
   * Atomic final publish on game end: updates BOTH final board snapshot AND flips lobby to done
   * in a single server PATCH (no GET, no race).
   */
  const publishEnd = useCallback(
    (result: NonNullable<LobbyState['result']>) => {
      if (uiModeRef.current !== '1v1') return;
      localResultRef.current = result;
      const id = matchIdRef.current;
      const r = roleRef.current;
      if (!id || !r) return;
      const payload = buildPlayerSync();
      fastLinkRef.current?.send({ type: 'board', sync: payload });
      void (async () => {
        if (resultWrittenRef.current || lobbyRef.current?.phase !== 'running') {
          await updateMatchState(id, { playerRole: r, playerState: payload });
          return;
        }
        const ok = await updateMatchState(id, {
          playerRole: r,
          playerState: payload,
          lobbyPatch: { phase: 'done', result },
          status: 'finished',
        });
        if (ok) resultWrittenRef.current = true;
      })();
    },
    [buildPlayerSync],
  );

  const finishSprint = useCallback(() => {
    finishedRef.current = true;
    const timeMs = sprintStartRef.current
      ? Date.now() - sprintStartRef.current
      : elapsedRef.current;
    elapsedRef.current = timeMs;
    setElapsed(timeMs);
    const best = storage.get<number>(SPRINT_BEST_KEY, 0);
    const newBest = best <= 0 || timeMs < best;
    if (newBest) {
      storage.set(SPRINT_BEST_KEY, timeMs);
      setBestTime(timeMs);
    }
    setSprintResult({ timeMs, newBest });
    publishEnd({ winner: roleRef.current ?? 'host', reason: 'finish', timeMs });
    syncPhase('gameover');
    playSfx('win');
  }, [publishEnd, syncPhase]);

  const handleTopOut = useCallback(() => {
    toppedOutRef.current = true;
    const winner: Role = roleRef.current === 'guest' ? 'host' : 'guest';
    publishEnd({ winner, reason: 'topout' });
    syncPhase('gameover');
    playSfx('gameover');
  }, [publishEnd, syncPhase]);

  const lockPiece = useCallback(() => {
    const piece = pieceRef.current;
    if (!piece) return;
    for (const p of toPts(piece.matrix, piece.x, piece.y)) {
      if (p.y >= 0 && p.y < ROWS && p.x >= 0 && p.x < COLS && boardRef.current[p.y][p.x] === null) {
        boardRef.current[p.y][p.x] = piece.color;
      }
    }
    const remaining: (string | null)[][] = [];
    let cleared = 0;
    for (let y = 0; y < ROWS; y++) {
      if (boardRef.current[y].every((cell) => cell !== null)) {
        cleared++;
      } else {
        remaining.push(boardRef.current[y]);
      }
    }
    if (cleared > 0) {
      for (let i = 0; i < cleared; i++) {
        remaining.unshift(Array<string | null>(COLS).fill(null));
      }
      boardRef.current = remaining;
      linesRef.current += cleared;
      setLines(linesRef.current);
      addScore(100 * cleared);
      if (cleared >= 4) playSfx('tetris');
      else playSfx('line');
      if (rulesRef.current === 'sprint40' && linesRef.current >= SPRINT_LINES) {
        pieceRef.current = null;
        finishSprint();
        return;
      }
    }
    pieceRef.current = null;
    if (!spawnPiece()) {
      handleTopOut();
    }
  }, [addScore, finishSprint, handleTopOut, spawnPiece]);

  const stepDown = useCallback((): boolean => {
    const piece = pieceRef.current;
    if (!piece) return false;
    if (!collides(boardRef.current, toPts(piece.matrix, piece.x, piece.y + 1))) {
      piece.y += 1;
      return true;
    }
    lockPiece();
    return false;
  }, [lockPiece]);

  const move = useCallback((dx: number) => {
    const piece = pieceRef.current;
    if (!piece || phaseRef.current !== 'playing') return;
    if (!collides(boardRef.current, toPts(piece.matrix, piece.x + dx, piece.y))) {
      piece.x += dx;
      playSfx('move');
    }
  }, []);

  const rotate = useCallback((dir: 'cw' | 'ccw') => {
    const piece = pieceRef.current;
    if (!piece || phaseRef.current !== 'playing') return;
    const m = dir === 'cw' ? rotateMatrixCW(piece.matrix) : rotateMatrixCCW(piece.matrix);
    for (const k of KICK_OFFSETS) {
      const nx = piece.x + k.x;
      const ny = piece.y + k.y;
      if (!collides(boardRef.current, toPts(m, nx, ny))) {
        piece.matrix = m;
        piece.x = nx;
        piece.y = ny;
        playSfx('rotate');
        return;
      }
    }
  }, []);

  const hardDrop = useCallback(() => {
    const piece = pieceRef.current;
    if (!piece || phaseRef.current !== 'playing') return;
    let cells = 0;
    while (!collides(boardRef.current, toPts(piece.matrix, piece.x, piece.y + 1))) {
      piece.y += 1;
      cells += 1;
    }
    if (cells > 0) {
      addScore(cells * 2);
      playSfx('drop');
    }
    lockPiece();
  }, [addScore, lockPiece]);

  const startGame = useCallback(() => {
    boardRef.current = makeBoard();
    scoreRef.current = 0;
    linesRef.current = 0;
    elapsedRef.current = 0;
    queueRef.current = [];
    fillQueue();
    finishedRef.current = false;
    toppedOutRef.current = false;
    localResultRef.current = null;
    resultWrittenRef.current = false;
    sprintStartRef.current = rulesRef.current === 'sprint40' ? Date.now() : null;
    setScore(0);
    setLines(0);
    setElapsed(0);
    setSprintResult(null);
    setIsNewRecord(false);
    if (!spawnPiece()) {
      handleTopOut();
      return;
    }
    syncPhase('playing');
  }, [fillQueue, handleTopOut, spawnPiece, syncPhase]);

  const backToLobby = useCallback(async () => {
    finishedRef.current = false;
    toppedOutRef.current = false;
    localResultRef.current = null;
    resultWrittenRef.current = false;
    lastBoardSigRef.current = '';
    boardRef.current = makeBoard();
    pieceRef.current = null;
    opponentRef.current = null;
    setOpponent(null);
    setSprintResult(null);
    setElapsed(0);
    elapsedRef.current = 0;
    syncPhase('ready');
    const id = matchIdRef.current;
    if (id && lobbyRef.current?.phase === 'done') {
      await updateMatchState(id, {
        statePatch: { players: {} },
        lobbyPatch: { phase: 'lobby', ready: { host: false, guest: false }, startedAt: null, result: null },
        status: 'playing',
      });
    }
  }, [syncPhase]);

  const setReady = useCallback(async () => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    if (!id || !r || lobbyRef.current?.phase !== 'lobby') return;
    await mergeMatchState(id, (state) => {
      const lb = state.lobby as LobbyState | undefined;
      if (!lb || lb.phase !== 'lobby') return state;
      const current = r === 'host' ? lb.ready.host : lb.ready.guest;
      const ready = r === 'host' ? { ...lb.ready, host: !current } : { ...lb.ready, guest: !current };
      return { ...state, lobby: { ...lb, ready } };
    });
    playSfx('confirmation');
  }, []);

  const setRules = useCallback((rules: RulesMode) => {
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

  const selectMode = useCallback((next: UiMode) => {
    uiModeRef.current = next;
    setUiMode(next);
    if (next !== '1v1') {
      rulesRef.current = next;
      if (phaseRef.current === 'gameover') {
        boardRef.current = makeBoard();
        pieceRef.current = null;
        setSprintResult(null);
        setElapsed(0);
        elapsedRef.current = 0;
        syncPhase('ready');
      }
    } else if (lobbyRef.current?.phase === 'running' && phaseRef.current === 'ready') {
      // Catch up if the match started while the player was in another view.
      rulesRef.current = lobbyRef.current.rules;
      startGame();
    } else if (phaseRef.current === 'gameover') {
      boardRef.current = makeBoard();
      pieceRef.current = null;
      setSprintResult(null);
      setElapsed(0);
      elapsedRef.current = 0;
      syncPhase('ready');
    }
    playSfx('switch');
  }, [startGame, syncPhase]);

  // Gravity loop: sprint40 uses a fixed tick (no speed-up), marathon speeds up
  // gently with score (slower ramp: start 800ms, -12ms per 100 points, floor 150ms).
  const tickMs =
    rulesRef.current === 'sprint40'
      ? SPRINT_TICK_MS
      : Math.max(150, 800 - Math.floor(score / 100) * 12);
  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = window.setInterval(() => {
      stepDown();
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [phase, tickMs, stepDown]);

  // Sprint timer (counts up, displayed in the left panel).
  useEffect(() => {
    if (phase !== 'playing') return;
    if (rulesRef.current !== 'sprint40' || sprintStartRef.current == null) return;
    const timer = window.setInterval(() => {
      const ms = Date.now() - (sprintStartRef.current ?? Date.now());
      elapsedRef.current = ms;
      setElapsed(ms);
    }, 100);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const phaseNow = phaseRef.current;
      if (phaseNow === 'ready') {
        if (e.code === 'Enter' && uiModeRef.current !== '1v1') {
          e.preventDefault();
          startGame();
        }
        return;
      }
      if (phaseNow !== 'playing') return;
      const action = getAction(e.code);
      if (!action) return;
      e.preventDefault();
      if (action === 'left') move(-1);
      else if (action === 'right') move(1);
      else if (action === 'rotateCW') rotate('cw');
      else if (action === 'rotateCCW') rotate('ccw');
      else if (action === 'softdrop') {
        if (stepDown()) addScore(1);
      } else if (action === 'harddrop') {
        hardDrop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startGame, move, rotate, stepDown, addScore, hardDrop]);

  // Score starts at 0 and best is read from storage above — nothing to report.

  // Drawing
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const displaySize = canvas.clientWidth || 300;
    const displayHeight = displaySize * (ROWS / COLS);
    const targetW = Math.round(displaySize * dpr);
    const targetH = Math.round(displayHeight * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, displaySize, displayHeight);
    const cell = displaySize / COLS;
    drawGrid(ctx, displaySize, displayHeight, cell);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const color = boardRef.current[y][x];
        if (color) {
          ctx.fillStyle = color;
          ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
        }
      }
    }
    const piece = pieceRef.current;
    if (piece) {
      for (const p of toPts(piece.matrix, piece.x, piece.y)) {
        if (p.y >= 0 && p.y < ROWS) {
          ctx.fillStyle = piece.color;
          ctx.fillRect(p.x * cell + 0.5, p.y * cell + 0.5, cell - 1, cell - 1);
        }
      }
    }
    const nextCanvas = nextCanvasRef.current;
    if (nextCanvas) drawNextQueue(nextCanvas, queueRef.current);
  }, []);

  // Draw the opponent's board from the last synced snapshot.
  const drawOpponent = useCallback(() => {
    const canvas = opponentCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 150;
    const height = width * (ROWS / COLS);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, width, height);
    const cell = width / COLS;
    drawGrid(ctx, width, height, cell);
    const sync = opponentRef.current;
    if (!sync) return;
    for (let i = 0; i < sync.board.length && i < ROWS * COLS; i++) {
      const color = ID_TO_COLOR[sync.board[i]];
      if (!color) continue;
      const x = i % COLS;
      const y = Math.floor(i / COLS);
      ctx.fillStyle = color;
      ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
    }
  }, []);

  // Fill the preview queue before the first game starts
  useEffect(() => {
    fillQueue();
    draw();
  }, [draw, fillQueue]);

  // Continuous redraw while playing (the active piece lives in a ref)
  useEffect(() => {
    if (phase !== 'playing') {
      draw();
      return;
    }
    let raf = 0;
    const loop = () => {
      draw();
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [draw, phase]);

  // Apply an incoming match snapshot (lobby + opponent board).
  const applyMatch = useCallback((m: MatchRow) => {
    setMatchRow(m);
    const st = (m.state ?? {}) as { lobby?: LobbyState; players?: Record<string, PlayerSync> };
    if (st.lobby) {
      lobbyRef.current = st.lobby;
      setLobby(st.lobby);
    }
    const oppRole: Role = roleRef.current === 'host' ? 'guest' : 'host';
    const opp = st.players?.[oppRole] ?? null;
    opponentRef.current = opp;
    setOpponent(opp);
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

  // WebRTC P2P DataChannel for instant opponent board sync (~25ms).
  useEffect(() => {
    if (!matchId || !role) return;
    const link = createMatchFastLink<{ type: 'board'; sync: PlayerSync }>(matchId, role, (msg) => {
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

  // React to lobby phase transitions: simultaneous start, game end, and
  // returning to the lobby (whoever clicks "Return to lobby" resets both sides).
  useEffect(() => {
    if (!lobby) return;
    if (lobby.phase === 'running' && phaseRef.current === 'ready' && uiModeRef.current === '1v1') {
      rulesRef.current = lobby.rules;
      startGame();
    } else if (lobby.phase === 'done' && phaseRef.current === 'playing') {
      syncPhase('gameover');
      playSfx(lobby.result?.winner === roleRef.current ? 'win' : 'gameover');
    } else if (lobby.phase === 'lobby' && phaseRef.current === 'gameover') {
      finishedRef.current = false;
      toppedOutRef.current = false;
      localResultRef.current = null;
      resultWrittenRef.current = false;
      lastBoardSigRef.current = '';
      boardRef.current = makeBoard();
      pieceRef.current = null;
      opponentRef.current = null;
      setOpponent(null);
      setSprintResult(null);
      setElapsed(0);
      elapsedRef.current = 0;
      syncPhase('ready');
    }
  }, [lobby, startGame, syncPhase]);

  // Auto-start: as soon as both players are ready, flip the lobby to running.
  useEffect(() => {
    if (!matchId || !matchRow || !lobby) return;
    if (lobby.phase !== 'lobby' || !matchRow.guestUsername) return;
    if (!lobby.ready.host || !lobby.ready.guest) return;
    void mergeMatchState(matchId, (state) => {
      const lb = state.lobby as LobbyState | undefined;
      if (!lb || lb.phase !== 'lobby') return state;
      return { ...state, lobby: { ...lb, phase: 'running', startedAt: Date.now() } };
    });
  }, [matchId, matchRow, lobby]);

  // Sync my board out (throttled) while the match is running; also retries a
  // pending local result write.
  useEffect(() => {
    if (!matchId || !role) return;
    if (lobby?.phase !== 'running') return;
    const send = async () => {
      if (localResultRef.current && !resultWrittenRef.current && lobbyRef.current?.phase === 'running') {
        await writeDone(localResultRef.current);
      }
      await sendState();
    };
    void send();
    const timer = window.setInterval(() => {
      void send();
    }, SYNC_MS);
    return () => window.clearInterval(timer);
  }, [matchId, role, lobby?.phase, sendState, writeDone]);

  // Keep the owner's rules picker in sync with the lobby (e.g. after reload).
  useEffect(() => {
    if (lobby && role) setRulesPick(lobby.rules);
  }, [lobby, role]);

  // Redraw the opponent panel whenever a new snapshot arrives.
  useEffect(() => {
    drawOpponent();
  }, [drawOpponent, opponent]);

  // Redraw canvases cleanly on resize / fullscreen toggle.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      draw();
      drawOpponent();
    });
    if (canvasRef.current) ro.observe(canvasRef.current);
    if (nextCanvasRef.current) ro.observe(nextCanvasRef.current);
    if (opponentCanvasRef.current) ro.observe(opponentCanvasRef.current);
    return () => ro.disconnect();
  }, [draw, drawOpponent, uiMode, matchId]);

  const myReady = lobby ? (role === 'host' ? lobby.ready.host : lobby.ready.guest) : false;
  const opponentReady = lobby ? (role === 'host' ? lobby.ready.guest : lobby.ready.host) : false;
  const opponentName =
    matchRow && role
      ? role === 'host'
        ? matchRow.guestUsername ?? null
        : matchRow.hostUsername
      : null;
  const opponentUserId =
    matchRow && role ? (role === 'host' ? matchRow.guestUserId : matchRow.hostUserId) : null;
  const showSprint = uiMode === 'sprint40' || (uiMode === '1v1' && lobby?.rules === 'sprint40');
  const versusDone = uiMode === '1v1' && lobby?.phase === 'done' && lobby.result !== null;
  const versusWon = versusDone && lobby?.result?.winner === role;

  const lobbyStatus = joinError
    ? joinError
    : !matchId
      ? 'Share the invite link to open the lobby.'
      : !matchRow?.guestUsername
        ? 'Waiting for the opponent to join the lobby…'
        : lobby?.phase === 'running'
          ? 'Match in progress.'
          : 'Both players press Ready — the game starts together.';

  return (
    <div className="block-stack-root">
      <div className="block-stack-stage">
        <div className="block-stack-left">
          <div className="block-stack-modes">
            <button
              type="button"
              className={`btn ${uiMode === 'marathon' ? 'btn-primary' : ''}`}
              disabled={phase === 'playing'}
              onClick={() => selectMode('marathon')}
            >
              Marathon
            </button>
            <button
              type="button"
              className={`btn ${uiMode === 'sprint40' ? 'btn-primary' : ''}`}
              disabled={phase === 'playing'}
              onClick={() => selectMode('sprint40')}
            >
              40 Lines
            </button>
            <button
              type="button"
              className={`btn ${uiMode === '1v1' ? 'btn-primary' : ''}`}
              disabled={phase === 'playing'}
              onClick={() => selectMode('1v1')}
            >
              1v1
            </button>
          </div>

          {showSprint ? (
            <>
              <div className="block-stack-stat">
                <span className="block-stack-stat-label">Time</span>
                <span className="block-stack-stat-value">{formatTime(elapsed)}</span>
                {bestTime > 0 && <span className="block-stack-stat-best">Best {formatTime(bestTime)}</span>}
              </div>
              <div className="block-stack-stat">
                <span className="block-stack-stat-label">Lines</span>
                <span className="block-stack-stat-value">
                  {lines} / {SPRINT_LINES}
                </span>
              </div>
            </>
          ) : (
            <GameHud
              score={score}
              best={highScore}
              stats={[{ label: 'Lines', value: String(lines) }]}
            />
          )}

          {uiMode === '1v1' && (
            <div className="block-stack-lobby">
              {role !== 'guest' && (
                <InvitePanel
                  gameId="block-stack"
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
                    matchIdRef.current = id;
                    roleRef.current = 'host';
                    setMatchId(id);
                    setRole('host');
                  }}
                />
              )}

              {matchId && lobby && (
                <>
                  <div className="block-stack-player-row">
                    <span>
                      {role === 'host' ? matchRow?.hostUsername ?? 'unknown' : matchRow?.guestUsername ?? 'unknown'} (you)
                    </span>
                    <span className={myReady ? 'block-stack-ready-yes' : ''}>{myReady ? '✓ Ready' : '…'}</span>
                  </div>
                  <div className="block-stack-player-row">
                    <span>
                      <ChatTrigger username={opponentName} userId={opponentUserId}>
                        {opponentName ?? 'Opponent (waiting…)'}
                      </ChatTrigger>
                    </span>
                    <span className={opponentReady ? 'block-stack-ready-yes' : ''}>
                      {opponentReady ? '✓ Ready' : '…'}
                    </span>
                  </div>

                  <div className="block-stack-rules-row">
                    <span className="block-stack-stat-label">Mode</span>
                    {role === 'host' ? (
                      <div className="block-stack-modes block-stack-modes-inline">
                        <button
                          type="button"
                          className={`btn ${rulesPick === 'marathon' ? 'btn-primary' : ''}`}
                          disabled={lobby.phase !== 'lobby'}
                          onClick={() => setRules('marathon')}
                        >
                          Marathon
                        </button>
                        <button
                          type="button"
                          className={`btn ${rulesPick === 'sprint40' ? 'btn-primary' : ''}`}
                          disabled={lobby.phase !== 'lobby'}
                          onClick={() => setRules('sprint40')}
                        >
                          40 Lines
                        </button>
                      </div>
                    ) : (
                      <span>{lobby.rules === 'sprint40' ? '40 Lines' : 'Marathon'}</span>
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
                  <p className="block-stack-lobby-status">{lobbyStatus}</p>
                </>
              )}
            </div>
          )}
        </div>

        <div className="block-stack-board-wrap">
          <canvas ref={canvasRef} className="block-stack-canvas" aria-label="Block Stack board" />
          {phase === 'ready' && (
            <div className="block-stack-overlay">
              {uiMode === '1v1' ? (
                <>
                  <h2>1v1 Lobby</h2>
                  <p>{lobbyStatus}</p>
                </>
              ) : (
                <>
                  <h2>Ready</h2>
                  <p>
                    {uiMode === 'sprint40'
                      ? `Clear ${SPRINT_LINES} lines as fast as you can.`
                      : 'Stack falling blocks, clear lines for points.'}
                  </p>
                  <button type="button" className="btn btn-primary" onClick={startGame}>
                    Start
                  </button>
                </>
              )}
            </div>
          )}
          {phase === 'gameover' && (
            <div className="block-stack-overlay">
              {versusDone ? (
                <>
                  <h2>{versusWon ? 'You won!' : 'You lost'}</h2>
                  <p>
                    {lobby?.result?.reason === 'finish'
                      ? `First to ${SPRINT_LINES} lines${lobby.result.timeMs != null ? ` in ${formatTime(lobby.result.timeMs)}` : ''}.`
                      : versusWon
                        ? 'Your opponent topped out.'
                        : 'Your opponent stayed alive longer.'}
                  </p>
                  <button type="button" className="btn btn-primary" onClick={() => void backToLobby()}>
                    Return to lobby
                  </button>
                </>
              ) : sprintResult ? (
                <>
                  <h2>Finished!</h2>
                  {sprintResult.newBest && <span className="block-stack-record-badge">★ New Best Time</span>}
                  <p>
                    Time: <strong>{formatTime(sprintResult.timeMs)}</strong>
                    {bestTime > 0 && (
                      <>
                        {' '}
                        · Best: <strong>{formatTime(bestTime)}</strong>
                      </>
                    )}
                  </p>
                  <button type="button" className="btn btn-primary" onClick={startGame}>
                    Play Again
                  </button>
                </>
              ) : (
                <>
                  <h2>Game Over</h2>
                  {isNewRecord && <span className="block-stack-record-badge">★ New Personal Best</span>}
                  <p>
                    Final score: <strong>{score}</strong> · Best: <strong>{highScore}</strong>
                  </p>
                  <button type="button" className="btn btn-primary" onClick={startGame}>
                    Play Again
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="block-stack-side">
          <span className="block-stack-side-label">NEXT</span>
          <canvas ref={nextCanvasRef} className="block-stack-next-canvas" aria-label="Next pieces" />
        </div>

        {uiMode === '1v1' && matchId && (
          <div className="block-stack-opponent">
            <span className="block-stack-side-label">
              <ChatTrigger username={opponentName} userId={opponentUserId}>
                {opponentName ?? 'OPPONENT'}
              </ChatTrigger>
            </span>
            <canvas ref={opponentCanvasRef} className="block-stack-opponent-canvas" aria-label="Opponent board" />
            <div className="block-stack-opponent-stats">
              {opponent ? (
                <>
                  {showSprint && <span>{formatTime(opponent.timeMs)}</span>}
                  <span>Lines {opponent.lines}</span>
                  <span>{opponent.toppedOut ? 'Top out' : opponent.done ? 'Finished' : 'Playing'}</span>
                </>
              ) : (
                <span>Waiting…</span>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="block-stack-help">
        <span><kbd>←</kbd>/<kbd>→</kbd> Move</span>
        <span><kbd>X</kbd>/<kbd>↑</kbd> Rotate CW</span>
        <span><kbd>Z</kbd> Rotate CCW</span>
        <span><kbd>↓</kbd> Soft drop</span>
        <span><kbd>Space</kbd> Hard drop</span>
      </div>
    </div>
  );
}
