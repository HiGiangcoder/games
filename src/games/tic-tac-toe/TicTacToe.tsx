import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { playSfx } from '@/lib/audioAssets';
import { getAuthUsername } from '@/lib/auth';
import {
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
import './TicTacToe.css';

type Mark = 'X' | 'O';
type Mode = 'solo' | '1v1';
type Role = 'host' | 'guest';

interface Point {
  x: number;
  y: number;
}

/** Sparse infinite board: only ticked cells are stored, keyed by "x,y". */
type MarksMap = Map<string, Mark>;

interface BoardState {
  marks: MarksMap;
  turn: Mark;
  winner: Mark | null;
  winLine: Point[];
  lastMove: Point | null;
}

interface SerializedMove extends Point {
  mark: Mark;
}

interface SerializedBoard {
  moves: SerializedMove[];
  turn: Mark;
  winner: Mark | null;
  winLine: Point[];
  lastMove: Point | null;
}

interface LobbyState {
  owner: string;
  phase: 'lobby' | 'running' | 'done';
  ready: { host: boolean; guest: boolean };
  startedAt: number | null;
  result: { winner: Role; winnerMark: Mark } | null;
  round: number;
  firstPlayer: Mark;
}

const WIN_LENGTH = 5;
/** Visible area always extends this many cells beyond the ticked area. */
const VIEW_MARGIN = 5;
/** A move must be within this Chebyshev distance of the nearest ticked cell. */
const MOVE_RANGE = 5;
const AI_DELAY_MS = 450;

const DIRECTIONS: [number, number][] = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

const storage = createGameStorage('tic-tac-toe');

function otherMark(mark: Mark): Mark {
  return mark === 'X' ? 'O' : 'X';
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function parseKey(key: string): Point {
  const comma = key.indexOf(',');
  return { x: Number(key.slice(0, comma)), y: Number(key.slice(comma + 1)) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toMark(value: unknown): Mark | null {
  return value === 'X' || value === 'O' ? value : null;
}

function toPoint(value: unknown): Point | null {
  if (!isRecord(value)) return null;
  const { x, y } = value;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    Math.abs(x) > 100000 ||
    Math.abs(y) > 100000
  ) {
    return null;
  }
  return { x, y };
}

function countMark(marks: MarksMap, mark: Mark): number {
  let n = 0;
  for (const value of marks.values()) if (value === mark) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Restart starter alternation
// ---------------------------------------------------------------------------
// GameShell's Restart remounts this component, so the module-level starter
// survives between rounds. The first mount of a page load starts with X;
// every later mount (i.e. every restart) flips who moves first. The flip is
// applied in a layout effect (before paint) with a ref guard so React
// StrictMode's simulated remount does not flip twice, and the game child is
// keyed by the starter so it remounts with the correct first player.
let nextFirstPlayer: Mark = 'X';
let hasMountedTicTacToe = false;

/** Record that `current` is the starter of the round that just ended. */
function advanceFirstPlayer(current: Mark): Mark {
  nextFirstPlayer = otherMark(current);
  return nextFirstPlayer;
}

// ---------------------------------------------------------------------------
// Infinite board logic
// ---------------------------------------------------------------------------

function createBoardState(firstPlayer: Mark): BoardState {
  return { marks: new Map(), turn: firstPlayer, winner: null, winLine: [], lastMove: null };
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cols: number;
  rows: number;
}

function getBounds(marks: MarksMap): Bounds {
  if (marks.size === 0) {
    return {
      minX: -VIEW_MARGIN,
      maxX: VIEW_MARGIN,
      minY: -VIEW_MARGIN,
      maxY: VIEW_MARGIN,
      cols: VIEW_MARGIN * 2 + 1,
      rows: VIEW_MARGIN * 2 + 1,
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const key of marks.keys()) {
    const { x, y } = parseKey(key);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return {
    minX: minX - VIEW_MARGIN,
    maxX: maxX + VIEW_MARGIN,
    minY: minY - VIEW_MARGIN,
    maxY: maxY + VIEW_MARGIN,
    cols: maxX - minX + 1 + VIEW_MARGIN * 2,
    rows: maxY - minY + 1 + VIEW_MARGIN * 2,
  };
}

/** Chebyshev distance (max(|dx|, |dy|)) to the nearest ticked cell. */
function minMoveDistance(marks: MarksMap, x: number, y: number): number {
  let best = Infinity;
  for (const key of marks.keys()) {
    const p = parseKey(key);
    const d = Math.max(Math.abs(p.x - x), Math.abs(p.y - y));
    if (d < best) best = d;
  }
  return best;
}

function isLegalMove(board: BoardState, x: number, y: number): boolean {
  if (board.winner) return false;
  if (board.marks.has(keyOf(x, y))) return false;
  if (board.marks.size === 0) return true;
  return minMoveDistance(board.marks, x, y) <= MOVE_RANGE;
}

interface Candidate {
  x: number;
  y: number;
  dist: number;
}

/** Every empty cell within MOVE_RANGE (Chebyshev) of some ticked cell. */
function candidateMoves(marks: MarksMap): Candidate[] {
  const byKey = new Map<string, Candidate>();
  for (const key of marks.keys()) {
    const origin = parseKey(key);
    for (let dy = -MOVE_RANGE; dy <= MOVE_RANGE; dy++) {
      for (let dx = -MOVE_RANGE; dx <= MOVE_RANGE; dx++) {
        const x = origin.x + dx;
        const y = origin.y + dy;
        const k = keyOf(x, y);
        if (marks.has(k)) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const existing = byKey.get(k);
        if (!existing || dist < existing.dist) byKey.set(k, { x, y, dist });
      }
    }
  }
  return [...byKey.values()];
}

/** The winning run through (x, y) for `mark`, or [] if it does not win. */
function winningLineAt(marks: MarksMap, x: number, y: number, mark: Mark): Point[] {
  for (const [dx, dy] of DIRECTIONS) {
    const behind: Point[] = [];
    let cx = x - dx;
    let cy = y - dy;
    while (marks.get(keyOf(cx, cy)) === mark) {
      behind.push({ x: cx, y: cy });
      cx -= dx;
      cy -= dy;
    }
    const ahead: Point[] = [];
    cx = x + dx;
    cy = y + dy;
    while (marks.get(keyOf(cx, cy)) === mark) {
      ahead.push({ x: cx, y: cy });
      cx += dx;
      cy += dy;
    }
    if (behind.length + ahead.length + 1 >= WIN_LENGTH) {
      return [...behind.reverse(), { x, y }, ...ahead];
    }
  }
  return [];
}

function applyMove(board: BoardState, x: number, y: number): BoardState | null {
  if (!isLegalMove(board, x, y)) return null;
  const mark = board.turn;
  const marks: MarksMap = new Map(board.marks);
  marks.set(keyOf(x, y), mark);
  const line = winningLineAt(marks, x, y, mark);
  return {
    marks,
    turn: otherMark(mark),
    winner: line.length > 0 ? mark : null,
    winLine: line,
    lastMove: { x, y },
  };
}

// ---------------------------------------------------------------------------
// AI (solo opponent)
// ---------------------------------------------------------------------------

function countRunSide(marks: MarksMap, x: number, y: number, dx: number, dy: number, mark: Mark): number {
  let n = 0;
  let cx = x + dx;
  let cy = y + dy;
  while (marks.get(keyOf(cx, cy)) === mark) {
    n++;
    cx += dx;
    cy += dy;
  }
  return n;
}

function chooseAiMove(board: BoardState, aiMark: Mark): Point | null {
  if (board.winner || board.turn !== aiMark) return null;
  if (board.marks.size === 0) return { x: 0, y: 0 };

  const opponent = otherMark(aiMark);
  const candidates = candidateMoves(board.marks);
  if (candidates.length === 0) return null;

  const winning = candidates.find((c) => winningLineAt(board.marks, c.x, c.y, aiMark).length > 0);
  if (winning) return { x: winning.x, y: winning.y };
  const blocking = candidates.find((c) => winningLineAt(board.marks, c.x, c.y, opponent).length > 0);
  if (blocking) return { x: blocking.x, y: blocking.y };

  let sumX = 0;
  let sumY = 0;
  for (const key of board.marks.keys()) {
    const p = parseKey(key);
    sumX += p.x;
    sumY += p.y;
  }
  const centerX = sumX / board.marks.size;
  const centerY = sumY / board.marks.size;

  let best: Candidate | null = null;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const { x, y } = candidate;
    let score = Math.random() * 6;
    score += (MOVE_RANGE - candidate.dist) * 3;
    score -= (Math.abs(x - centerX) + Math.abs(y - centerY)) * 0.35;
    for (const [dx, dy] of DIRECTIONS) {
      const myAhead = countRunSide(board.marks, x, y, dx, dy, aiMark);
      const myBehind = countRunSide(board.marks, x, y, -dx, -dy, aiMark);
      const oppAhead = countRunSide(board.marks, x, y, dx, dy, opponent);
      const oppBehind = countRunSide(board.marks, x, y, -dx, -dy, opponent);
      const placed = myAhead + myBehind + 1;
      if (placed >= WIN_LENGTH) score += 1000;
      else if (placed === WIN_LENGTH - 1) score += 240;
      else if (placed === 3) score += 80;
      else if (placed === 2) score += 18;
      if (oppAhead + oppBehind === WIN_LENGTH - 2) score += 700;
      else if (oppAhead + oppBehind === 2) score += 90;
      else if (oppAhead + oppBehind === 1) score += 8;
      // Reward open ends the AI could extend into next turn.
      if (!board.marks.has(keyOf(x + dx * (myAhead + 1), y + dy * (myAhead + 1)))) score += 6;
      if (!board.marks.has(keyOf(x - dx * (myBehind + 1), y - dy * (myBehind + 1)))) score += 6;
    }
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

// ---------------------------------------------------------------------------
// Serialization for online matches
// ---------------------------------------------------------------------------

function serializeBoard(board: BoardState): SerializedBoard {
  const moves: SerializedMove[] = [];
  for (const [key, mark] of board.marks.entries()) {
    const { x, y } = parseKey(key);
    moves.push({ x, y, mark });
  }
  return {
    moves,
    turn: board.turn,
    winner: board.winner,
    winLine: board.winLine,
    lastMove: board.lastMove,
  };
}

function parseBoard(raw: unknown, fallbackFirst: Mark): BoardState {
  const fallback = createBoardState(fallbackFirst);
  if (!isRecord(raw)) return fallback;

  const marks: MarksMap = new Map();
  const moves: SerializedMove[] = [];
  if (Array.isArray(raw.moves)) {
    for (const entry of raw.moves) {
      const point = toPoint(entry);
      const mark = isRecord(entry) ? toMark(entry.mark) : null;
      if (!point || !mark) continue;
      const k = keyOf(point.x, point.y);
      if (marks.has(k)) continue;
      marks.set(k, mark);
      moves.push({ x: point.x, y: point.y, mark });
    }
  }

  const winner = toMark(raw.winner);
  const winLine: Point[] = [];
  if (Array.isArray(raw.winLine)) {
    for (const entry of raw.winLine) {
      const point = toPoint(entry);
      if (point) winLine.push(point);
    }
  }
  const lastMove = toPoint(raw.lastMove) ?? (moves.length > 0 ? moves[moves.length - 1] : null);
  const turn = toMark(raw.turn) ?? (winner ? otherMark(winner) : fallbackFirst);
  return { marks, turn, winner, winLine: winner ? winLine : [], lastMove };
}

function createLobby(firstPlayer: Mark, owner: string): LobbyState {
  return {
    owner,
    phase: 'lobby',
    ready: { host: false, guest: false },
    startedAt: null,
    result: null,
    round: 1,
    firstPlayer,
  };
}

function parseLobby(raw: unknown, fallbackFirst: Mark): LobbyState {
  const fallback = createLobby(fallbackFirst, 'unknown');
  if (!isRecord(raw)) return fallback;
  const readyRaw = isRecord(raw.ready) ? raw.ready : {};
  const phase =
    raw.phase === 'running' || raw.phase === 'done' || raw.phase === 'lobby' ? raw.phase : 'lobby';
  let result: LobbyState['result'] = null;
  if (isRecord(raw.result)) {
    const winnerMark = toMark(raw.result.winnerMark);
    if ((raw.result.winner === 'host' || raw.result.winner === 'guest') && winnerMark) {
      result = { winner: raw.result.winner, winnerMark };
    }
  }
  return {
    owner: typeof raw.owner === 'string' ? raw.owner : fallback.owner,
    phase,
    ready: { host: readyRaw.host === true, guest: readyRaw.guest === true },
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    result,
    round:
      typeof raw.round === 'number' && Number.isInteger(raw.round) && raw.round >= 1
        ? raw.round
        : 1,
    firstPlayer: toMark(raw.firstPlayer) ?? fallbackFirst,
  };
}

function readOnlineState(
  match: MatchRow | null,
  fallbackFirst: Mark,
): { lobby: LobbyState; board: BoardState } {
  const raw = match?.state ?? {};
  const lobby = parseLobby(raw.lobby, fallbackFirst);
  const board = parseBoard(raw.board, lobby.firstPlayer);
  return { lobby, board };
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

// ---------------------------------------------------------------------------
// Shared canvas board
// ---------------------------------------------------------------------------

function drawMarkSymbol(
  ctx: CanvasRenderingContext2D,
  mark: Mark,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, radius * 0.42);
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (mark === 'X') {
    ctx.moveTo(cx - radius, cy - radius);
    ctx.lineTo(cx + radius, cy + radius);
    ctx.moveTo(cx + radius, cy - radius);
    ctx.lineTo(cx - radius, cy + radius);
  } else {
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  }
  ctx.stroke();
  ctx.restore();
}

const MARK_COLORS: Record<Mark, string> = { X: '#38bdf8', O: '#fb7185' };

interface BoardProps {
  board: BoardState;
  canPlay: boolean;
  previewMark: Mark;
  onCell: (x: number, y: number) => void;
}

function TicTacToeBoard({ board, canPlay, previewMark, onCell }: BoardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [resizeTick, setResizeTick] = useState(0);

  const bounds = getBounds(board.marks);
  const { minX, minY, cols, rows } = bounds;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    let lastW = 0;
    let lastH = 0;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      if (rect.width !== lastW || rect.height !== lastH) {
        lastW = rect.width;
        lastH = rect.height;
        setResizeTick((t) => t + 1);
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || 320;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, width, height);

    const cell = Math.min(width / cols, height / rows);
    if (cell <= 0) return;
    const offsetX = (width - cell * cols) / 2;
    const offsetY = (height - cell * rows) / 2;
    const centerOf = (x: number, y: number): Point => ({
      x: offsetX + (x - minX + 0.5) * cell,
      y: offsetY + (y - minY + 0.5) * cell,
    });

    const winSet = new Set(board.winLine.map((p) => keyOf(p.x, p.y)));
    if (winSet.size > 0) {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
      for (const p of board.winLine) {
        ctx.fillRect(offsetX + (p.x - minX) * cell, offsetY + (p.y - minY) * cell, cell, cell);
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let col = 1; col < cols; col++) {
      const px = Math.round(offsetX + col * cell) + 0.5;
      ctx.moveTo(px, offsetY);
      ctx.lineTo(px, offsetY + cell * rows);
    }
    for (let row = 1; row < rows; row++) {
      const py = Math.round(offsetY + row * cell) + 0.5;
      ctx.moveTo(offsetX, py);
      ctx.lineTo(offsetX + cell * cols, py);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
    ctx.strokeRect(offsetX + 0.5, offsetY + 0.5, cell * cols - 1, cell * rows - 1);
    ctx.restore();

    // Faint dots mark the cells that may legally be played right now.
    if (board.marks.size > 0 && !board.winner) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
      for (const candidate of candidateMoves(board.marks)) {
        const center = centerOf(candidate.x, candidate.y);
        ctx.beginPath();
        ctx.arc(center.x, center.y, Math.max(1, cell * 0.05), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const hoverLegal =
      canPlay &&
      hover !== null &&
      !board.marks.has(keyOf(hover.x, hover.y)) &&
      (board.marks.size === 0 || minMoveDistance(board.marks, hover.x, hover.y) <= MOVE_RANGE);
    if (hoverLegal && hover) {
      const center = centerOf(hover.x, hover.y);
      drawMarkSymbol(ctx, previewMark, center.x, center.y, cell * 0.3, MARK_COLORS[previewMark], 0.45);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        offsetX + (hover.x - minX) * cell + 2.5,
        offsetY + (hover.y - minY) * cell + 2.5,
        cell - 5,
        cell - 5,
      );
    }

    for (const [key, mark] of board.marks.entries()) {
      const p = parseKey(key);
      const center = centerOf(p.x, p.y);
      const color = winSet.has(key) ? '#fbbf24' : MARK_COLORS[mark];
      drawMarkSymbol(ctx, mark, center.x, center.y, cell * 0.3, color, 1);
    }

    if (board.lastMove) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        offsetX + (board.lastMove.x - minX) * cell + 2.5,
        offsetY + (board.lastMove.y - minY) * cell + 2.5,
        cell - 5,
        cell - 5,
      );
    }
  }, [board, canPlay, cols, rows, minX, minY, previewMark, hover, resizeTick]);

  useEffect(() => {
    draw();
  }, [draw]);

  const cellFromClient = (clientX: number, clientY: number): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const cellCss = Math.min(rect.width / cols, rect.height / rows);
    if (cellCss <= 0) return null;
    const offsetX = (rect.width - cellCss * cols) / 2;
    const offsetY = (rect.height - cellCss * rows) / 2;
    const col = Math.floor((clientX - rect.left - offsetX) / cellCss);
    const row = Math.floor((clientY - rect.top - offsetY) / cellCss);
    if (col < 0 || col >= cols || row < 0 || row >= rows) return null;
    return { x: minX + col, y: minY + row };
  };

  const ratio = cols / rows;
  return (
    <div className="tic-tac-toe-board-area">
      <div
        className="tic-tac-toe-board-wrap"
        style={{
          width: `min(100%, calc(var(--tic-tac-toe-max-h) * ${ratio.toFixed(4)}), 900px)`,
          aspectRatio: `${cols} / ${rows}`,
        }}
      >
        <canvas
          ref={canvasRef}
          className="tic-tac-toe-canvas"
          aria-label="Infinite Tic-Tac-Toe board"
          onClick={(e) => {
            const point = cellFromClient(e.clientX, e.clientY);
            if (point) onCell(point.x, point.y);
          }}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
            const point = cellFromClient(e.clientX, e.clientY);
            setHover((prev) =>
              prev?.x === point?.x && prev?.y === point?.y ? prev : point,
            );
          }}
          onPointerLeave={() => setHover(null)}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared left-column chrome (mode select + status panel live left of the
// board so nothing sits above the play area)
// ---------------------------------------------------------------------------

function ModeButtons({
  mode,
  onModeChange,
  disabled = false,
}: {
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  disabled?: boolean;
}) {
  return (
    <div className="tic-tac-toe-mode-group">
      <button
        type="button"
        className={`btn ${mode === 'solo' ? 'btn-primary' : ''}`}
        disabled={disabled}
        onClick={() => onModeChange('solo')}
      >
        Solo
      </button>
      <button
        type="button"
        className={`btn ${mode === '1v1' ? 'btn-primary' : ''}`}
        disabled={disabled}
        onClick={() => onModeChange('1v1')}
      >
        1v1
      </button>
    </div>
  );
}

const RULES_HINT =
  'Five X or O in a row wins. The board is infinite: the view always extends 5 cells beyond the marks and grows as you play outward, and each move must land within 5 cells of an existing mark.';

function RulesHint() {
  return <p className="tic-tac-toe-hint">{RULES_HINT}</p>;
}

// ---------------------------------------------------------------------------
// Solo: you (X) vs the machine (O)
// ---------------------------------------------------------------------------

interface SoloProps {
  firstPlayer: Mark;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
  onExtraStatsChange?: (stats: { label: string; value: string }[]) => void;
}

const HUMAN_MARK: Mark = 'X';
const AI_MARK: Mark = 'O';

function SoloGame({
  firstPlayer,
  mode,
  onModeChange,
  onScoreChange,
  onHighScoreChange,
  onExtraStatsChange,
}: SoloProps) {
  const [roundFirstPlayer, setRoundFirstPlayer] = useState<Mark>(firstPlayer);
  const [board, setBoard] = useState<BoardState>(() => createBoardState(firstPlayer));
  const [notice, setNotice] = useState<string | null>(null);
  const boardRef = useRef(board);

  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  // Score: your marks, plus a win bonus.
  useEffect(() => {
    const score = countMark(board.marks, HUMAN_MARK) + (board.winner === HUMAN_MARK ? 100 : 0);
    onScoreChange?.(score);
    if (score > 0 && storage.saveHighScore(score)) {
      onHighScoreChange?.(score);
    }
  }, [board, onScoreChange, onHighScoreChange]);

  useEffect(() => {
    onExtraStatsChange?.([
      {
        label: 'Turn',
        value: board.winner ? 'Over' : board.turn === HUMAN_MARK ? 'You · X' : 'Machine · O',
      },
      { label: 'Moves', value: String(board.marks.size) },
    ]);
  }, [board, onExtraStatsChange]);

  useEffect(
    () => () => {
      onExtraStatsChange?.([]);
    },
    [onExtraStatsChange],
  );

  // The machine answers after a short pause.
  useEffect(() => {
    if (board.winner || board.turn !== AI_MARK) return;
    const timer = window.setTimeout(() => {
      const current = boardRef.current;
      const move = chooseAiMove(current, AI_MARK);
      if (!move) return;
      const next = applyMove(current, move.x, move.y);
      if (!next) return;
      setBoard(next);
      setNotice(null);
      if (next.winner === AI_MARK) playSfx('gameover');
      else playSfx('tick');
    }, AI_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [board]);

  const handleCell = (x: number, y: number) => {
    if (board.winner || board.turn !== HUMAN_MARK) return;
    if (board.marks.has(keyOf(x, y))) {
      setNotice('That cell is already taken.');
      playSfx('error');
      return;
    }
    if (!isLegalMove(board, x, y)) {
      setNotice('Too far — place within 5 cells of an existing mark.');
      playSfx('error');
      return;
    }
    const next = applyMove(board, x, y);
    if (!next) return;
    setBoard(next);
    setNotice(null);
    playSfx(next.winner === HUMAN_MARK ? 'win' : 'click');
  };

  const playAgain = () => {
    const nextFirst = advanceFirstPlayer(roundFirstPlayer);
    setRoundFirstPlayer(nextFirst);
    setBoard(createBoardState(nextFirst));
    setNotice(null);
    playSfx('switch');
  };

  const statusMark: Mark = board.winner ?? board.turn;
  const statusTitle = board.winner
    ? board.winner === HUMAN_MARK
      ? 'You win!'
      : 'Machine wins'
    : board.turn === HUMAN_MARK
      ? 'Your turn'
      : 'Machine thinking…';
  const statusDetail = board.winner
    ? `Five ${board.winner} in a row.`
    : board.turn === HUMAN_MARK
      ? board.marks.size === 0
        ? 'Place an X anywhere in view.'
        : 'Place an X within 5 cells of a mark.'
      : 'The machine (O) is calculating its move.';

  return (
    <div className="tic-tac-toe-root">
      <aside className="tic-tac-toe-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} />
        <div className="tic-tac-toe-panel">
          <span className="tic-tac-toe-stat-label">Solo vs Machine</span>
          <span
            className={`tic-tac-toe-stat-value tic-tac-toe-turn-${statusMark.toLowerCase()}`}
          >
            {statusTitle} · {statusMark}
          </span>
          <p className="tic-tac-toe-detail">{statusDetail}</p>
          <p className="tic-tac-toe-detail">
            First move: {roundFirstPlayer === HUMAN_MARK ? 'You (X)' : 'Machine (O)'} — swaps
            after every restart.
          </p>
          {notice && (
            <p className="tic-tac-toe-notice" role="alert">
              {notice}
            </p>
          )}
          {board.winner && (
            <button type="button" className="btn btn-primary" onClick={playAgain}>
              Play Again
            </button>
          )}
        </div>
        <RulesHint />
      </aside>
      <TicTacToeBoard
        board={board}
        canPlay={!board.winner && board.turn === HUMAN_MARK}
        previewMark={HUMAN_MARK}
        onCell={handleCell}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1v1 online: one shared infinite board, synced through the match state
// ---------------------------------------------------------------------------

interface OnlineProps {
  claimFirstPlayer: Mark;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
  onExtraStatsChange?: (stats: { label: string; value: string }[]) => void;
}

function OnlineGame({
  claimFirstPlayer,
  mode,
  onModeChange,
  onScoreChange,
  onHighScoreChange,
  onExtraStatsChange,
}: OnlineProps) {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [matchRow, setMatchRow] = useState<MatchRow | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [board, setBoard] = useState<BoardState>(() => createBoardState(claimFirstPlayer));
  const [notice, setNotice] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const matchIdRef = useRef<string | null>(null);
  const roleRef = useRef<Role | null>(null);
  const matchRowRef = useRef<MatchRow | null>(null);
  const fastLinkRef = useRef<MatchFastLink<{ type: 'move'; board: SerializedBoard; lobby: LobbyState }> | null>(null);
  const lobbyRef = useRef<LobbyState | null>(null);
  const boardRef = useRef<BoardState>(board);
  const prevPhaseRef = useRef<LobbyState['phase'] | null>(null);

  const myMark: Mark | null = role === 'host' ? 'X' : role === 'guest' ? 'O' : null;

  const applyMatch = useCallback(
    (m: MatchRow) => {
      matchRowRef.current = m;
      setMatchRow(m);
      const parsed = readOnlineState(m, claimFirstPlayer);
      if (
        lobbyRef.current &&
        parsed.lobby.round === lobbyRef.current.round &&
        parsed.lobby.phase === 'running' &&
        lobbyRef.current.phase === 'running' &&
        parsed.board.marks.size < boardRef.current.marks.size
      ) {
        return;
      }
      lobbyRef.current = parsed.lobby;
      boardRef.current = parsed.board;
      setLobby(parsed.lobby);
      setBoard(parsed.board);
    },
    [claimFirstPlayer],
  );

  // Join or rejoin a match opened from an invite link (?match=...&mode=online).
  useEffect(() => {
    const { matchId: urlMatchId, mode: urlMode } = parseMatchParams();
    if (!urlMatchId || urlMode !== 'online') return;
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

  // Live subscription for the match (lobby transitions + shared board).
  useEffect(() => {
    if (!matchId) return;
    const unsub = subscribeToMatch(matchId, applyMatch);
    void getMatch(matchId).then((m) => {
      if (m) applyMatch(m);
    });
    return () => unsub();
  }, [matchId, applyMatch]);

  // WebRTC P2P DataChannel for ~25ms instant move delivery.
  useEffect(() => {
    if (!matchId || !role) return;
    const link = createMatchFastLink<{ type: 'move'; board: SerializedBoard; lobby: LobbyState }>(
      matchId,
      role,
      (msg) => {
        if (msg.type !== 'move') return;
        const parsedBoard = parseBoard(msg.board, msg.lobby.firstPlayer);
        if (
          lobbyRef.current &&
          msg.lobby.round === lobbyRef.current.round &&
          parsedBoard.marks.size < boardRef.current.marks.size
        ) {
          return;
        }
        lobbyRef.current = msg.lobby;
        boardRef.current = parsedBoard;
        setLobby(msg.lobby);
        setBoard(parsedBoard);
      },
    );
    fastLinkRef.current = link;
    return () => {
      fastLinkRef.current = null;
      link.close();
    };
  }, [matchId, role]);

  // End-of-round sound when the lobby flips to done.
  useEffect(() => {
    const phase = lobby?.phase ?? null;
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase === 'done' && prev === 'running' && lobby?.result) {
      playSfx(lobby.result.winner === roleRef.current ? 'win' : 'gameover');
    }
  }, [lobby]);

  // Auto-start: as soon as both players are ready, flip the lobby to running.
  useEffect(() => {
    if (!matchId || !matchRow || !lobby) return;
    if (lobby.phase !== 'lobby' || !matchRow.guestUsername) return;
    if (!lobby.ready.host || !lobby.ready.guest) return;
    void mergeMatchState(matchId, (state) => {
      const lb = parseLobby(state.lobby, claimFirstPlayer);
      if (lb.phase !== 'lobby') return state;
      return { ...state, lobby: { ...lb, phase: 'running', startedAt: Date.now() } };
    });
  }, [matchId, matchRow, lobby, claimFirstPlayer]);

  // Score: my marks on the shared board, plus a win bonus.
  useEffect(() => {
    if (!myMark) {
      onScoreChange?.(0);
      return;
    }
    const score = countMark(board.marks, myMark) + (board.winner === myMark ? 100 : 0);
    onScoreChange?.(score);
    if (score > 0 && storage.saveHighScore(score)) {
      onHighScoreChange?.(score);
    }
  }, [board, myMark, onScoreChange, onHighScoreChange]);

  useEffect(() => {
    onExtraStatsChange?.([
      { label: 'Round', value: lobby ? String(lobby.round) : '—' },
      { label: 'Moves', value: String(board.marks.size) },
    ]);
  }, [board.marks.size, lobby?.round, onExtraStatsChange]);

  useEffect(
    () => () => {
      onExtraStatsChange?.([]);
    },
    [onExtraStatsChange],
  );

  const setReady = useCallback(async () => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    if (!id || !r || lobbyRef.current?.phase !== 'lobby') return;
    await mergeMatchState(id, (state) => {
      const lb = parseLobby(state.lobby, claimFirstPlayer);
      if (lb.phase !== 'lobby') return state;
      const current = r === 'host' ? lb.ready.host : lb.ready.guest;
      const ready = r === 'host' ? { ...lb.ready, host: !current } : { ...lb.ready, guest: !current };
      return { ...state, lobby: { ...lb, ready } };
    });
    playSfx('confirmation');
  }, [claimFirstPlayer]);

  /** Return to the lobby for the next round; the starting player swaps. */
  const backToLobby = useCallback(async () => {
    const id = matchIdRef.current;
    if (!id || lobbyRef.current?.phase !== 'done') return;
    const fresh = await getMatch(id);
    if (!fresh) return;
    const parsed = readOnlineState(fresh, claimFirstPlayer);
    if (parsed.lobby.phase !== 'done') {
      applyMatch(fresh);
      return;
    }
    const nextFirst = otherMark(parsed.lobby.firstPlayer);
    const nextLobby: LobbyState = {
      ...parsed.lobby,
      phase: 'lobby',
      ready: { host: false, guest: false },
      startedAt: null,
      result: null,
      round: parsed.lobby.round + 1,
      firstPlayer: nextFirst,
    };
    const nextBoard = createBoardState(nextFirst);
    lobbyRef.current = nextLobby;
    boardRef.current = nextBoard;
    setLobby(nextLobby);
    setBoard(nextBoard);
    setNotice(null);
    playSfx('switch');
    await updateMatchState(id, {
      state: { ...fresh.state, lobby: nextLobby, board: serializeBoard(nextBoard) },
      status: 'playing',
      winnerUserId: null,
      turnUserId: nextFirst === 'X' ? fresh.hostUserId : fresh.guestUserId,
    });
  }, [applyMatch, claimFirstPlayer]);

  const handleCell = (x: number, y: number) => {
    const id = matchIdRef.current;
    const currentLobby = lobbyRef.current;
    const currentBoard = boardRef.current;
    if (!id || !myMark || !currentLobby) return;
    if (currentLobby.phase !== 'running' || currentBoard.turn !== myMark || currentBoard.winner) {
      return;
    }
    if (currentBoard.marks.has(keyOf(x, y))) {
      setNotice('That cell is already taken.');
      playSfx('error');
      return;
    }
    if (!isLegalMove(currentBoard, x, y)) {
      setNotice('Too far — place within 5 cells of an existing mark.');
      playSfx('error');
      return;
    }
    const next = applyMove(currentBoard, x, y);
    if (!next) return;

    const serialized = serializeBoard(next);
    let nextLobby = currentLobby;
    if (next.winner) {
      const winnerRole: Role = next.winner === 'X' ? 'host' : 'guest';
      nextLobby = {
        ...currentLobby,
        phase: 'done',
        result: { winner: winnerRole, winnerMark: next.winner },
      };
      setLobby(nextLobby);
      lobbyRef.current = nextLobby;
    }
    setBoard(next);
    boardRef.current = next;
    setNotice(null);
    if (!next.winner) playSfx('click');

    // 1. Instant P2P delivery (~25ms!)
    fastLinkRef.current?.send({ type: 'move', board: serialized, lobby: nextLobby });

    // 2. Persist atomically in ONE single PATCH (no GET roundtrip!)
    const row = matchRowRef.current;
    const winnerRole: Role | null = next.winner ? (next.winner === 'X' ? 'host' : 'guest') : null;
    void updateMatchState(id, {
      statePatch: { lobby: nextLobby, board: serialized },
      status: next.winner ? 'finished' : 'playing',
      winnerUserId: next.winner
        ? winnerRole === 'host'
          ? row?.hostUserId ?? null
          : row?.guestUserId ?? null
        : undefined,
      turnUserId: next.winner
        ? null
        : next.turn === 'X'
          ? row?.hostUserId ?? null
          : row?.guestUserId ?? null,
    });
  };

  const myReady = lobby ? (role === 'host' ? lobby.ready.host : lobby.ready.guest) : false;
  const opponentReady = lobby ? (role === 'host' ? lobby.ready.guest : lobby.ready.host) : false;
  const myName = matchRow && role
    ? role === 'host'
      ? matchRow.hostUsername
      : matchRow.guestUsername ?? 'unknown'
    : 'unknown';
  const opponentName = matchRow && role
    ? role === 'host'
      ? matchRow.guestUsername
      : matchRow.hostUsername
    : null;
  const opponentUserId = matchRow && role
    ? role === 'host'
      ? matchRow.guestUserId
      : matchRow.hostUserId
    : null;
  const isMyTurn = lobby?.phase === 'running' && myMark !== null && board.turn === myMark && !board.winner;

  const lobbyStatus = !matchId
    ? 'Share the invite link to open the lobby.'
    : !matchRow?.guestUsername
      ? 'Waiting for the opponent to join the lobby…'
      : lobby?.phase === 'running'
        ? 'Match in progress.'
        : 'Both players press Ready — the shared board starts together.';

  let statusTitle = '1v1 Online';
  let statusMark: Mark = board.winner ?? board.turn;
  let statusDetail = 'Create an invite link, or open one, to play 1v1 on one shared board.';
  if (joinError) {
    statusTitle = 'Match unavailable';
    statusDetail = joinError;
  } else if (lobby?.phase === 'done' && lobby.result) {
    statusMark = lobby.result.winnerMark;
    statusTitle = lobby.result.winner === role ? 'You win!' : `${opponentName ?? 'Opponent'} wins`;
    statusDetail = `Five ${lobby.result.winnerMark} in a row.`;
  } else if (lobby?.phase === 'running') {
    statusTitle = isMyTurn ? 'Your turn' : `${opponentName ?? 'Opponent'}'s turn`;
    statusDetail = isMyTurn
      ? `Place a ${myMark} within 5 cells of a mark.`
      : `Waiting for ${opponentName ?? 'your opponent'} (${board.turn})…`;
  } else if (matchId && lobby) {
    statusTitle = 'Lobby';
    statusDetail = lobbyStatus;
  }

  return (
    <div className="tic-tac-toe-root">
      <aside className="tic-tac-toe-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} disabled={lobby?.phase === 'running'} />

        {role !== 'guest' && (
          <InvitePanel
            gameId="tic-tac-toe"
            initialState={
              {
                lobby: createLobby(claimFirstPlayer, getAuthUsername() ?? 'unknown'),
                board: serializeBoard(createBoardState(claimFirstPlayer)),
              } as unknown as Record<string, unknown>
            }
            onMatchCreated={(id) => {
              matchIdRef.current = id;
              roleRef.current = 'host';
              setMatchId(id);
              setRole('host');
            }}
          />
        )}

        {matchId && lobby && (
          <div className="tic-tac-toe-panel">
            <div className="tic-tac-toe-player-row">
              <span>
                {myName} (you · {myMark ?? '—'})
              </span>
              <span className={myReady ? 'tic-tac-toe-ready-yes' : ''}>
                {myReady ? '✓ Ready' : '…'}
              </span>
            </div>
            <div className="tic-tac-toe-player-row">
              <span>
                <ChatTrigger username={opponentName} userId={opponentUserId}>
                  {opponentName ?? 'Opponent (waiting…)'}
                </ChatTrigger>
                {opponentName ? ` · ${myMark === 'X' ? 'O' : 'X'}` : ''}
              </span>
              <span className={opponentReady ? 'tic-tac-toe-ready-yes' : ''}>
                {opponentReady ? '✓ Ready' : '…'}
              </span>
            </div>
            <div className="tic-tac-toe-player-row">
              <span>First move this round</span>
              <span>
                {lobby.firstPlayer} · {lobby.firstPlayer === 'X' ? 'Host' : 'Guest'}
              </span>
            </div>
            <button
              type="button"
              className={`btn ${myReady ? 'btn-primary' : ''}`}
              disabled={!matchId || lobby.phase !== 'lobby'}
              onClick={() => void setReady()}
            >
              {myReady ? 'Cancel Ready' : 'Ready'}
            </button>
            <p className="tic-tac-toe-detail">{lobbyStatus}</p>
          </div>
        )}

        <div className="tic-tac-toe-panel">
          <span className="tic-tac-toe-stat-label">1v1 · Shared Board</span>
          <span
            className={`tic-tac-toe-stat-value tic-tac-toe-turn-${statusMark.toLowerCase()}`}
          >
            {statusTitle} · {statusMark}
          </span>
          <p className="tic-tac-toe-detail">{statusDetail}</p>
          {lobby?.phase === 'done' && (
            <>
              <p className="tic-tac-toe-detail">
                Next round the other player moves first.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => void backToLobby()}>
                Return to lobby
              </button>
            </>
          )}
          {notice && (
            <p className="tic-tac-toe-notice" role="alert">
              {notice}
            </p>
          )}
        </div>
        <RulesHint />
      </aside>
      <TicTacToeBoard board={board} canPlay={isMyTurn} previewMark={myMark ?? 'X'} onCell={handleCell} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export default function TicTacToe({ onScoreChange, onHighScoreChange, onExtraStatsChange }: GameComponentProps) {
  const [mode, setMode] = useState<Mode>(() => {
    const { matchId, mode: urlMode } = parseMatchParams();
    return matchId && urlMode === 'online' ? '1v1' : 'solo';
  });
  const [firstPlayer, setFirstPlayer] = useState<Mark>(() => nextFirstPlayer);
  const starterSettledRef = useRef(false);

  // On every mount after the first (i.e. every GameShell restart, which
  // remounts this component), swap who moves first. Runs in a layout effect
  // so the swapped starter is painted from the start; the ref guard keeps
  // StrictMode's simulated remount from swapping twice.
  useLayoutEffect(() => {
    if (starterSettledRef.current) return;
    starterSettledRef.current = true;
    if (!hasMountedTicTacToe) {
      hasMountedTicTacToe = true;
      return;
    }
    setFirstPlayer((current) => advanceFirstPlayer(current));
  }, []);

  const handleModeChange = (next: Mode) => {
    setMode(next);
    playSfx('switch');
  };

  if (mode === 'solo') {
    return (
      <SoloGame
        key={`solo-${firstPlayer}`}
        firstPlayer={firstPlayer}
        mode={mode}
        onModeChange={handleModeChange}
        onScoreChange={onScoreChange}
        onHighScoreChange={onHighScoreChange}
        onExtraStatsChange={onExtraStatsChange}
      />
    );
  }

  return (
    <OnlineGame
      key={`online-${firstPlayer}`}
      claimFirstPlayer={firstPlayer}
      mode={mode}
      onModeChange={handleModeChange}
      onScoreChange={onScoreChange}
      onHighScoreChange={onHighScoreChange}
      onExtraStatsChange={onExtraStatsChange}
    />
  );
}
