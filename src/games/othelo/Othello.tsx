import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameComponentProps, GameExtraStat } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { playSfx } from '@/lib/audioAssets';
import { getAuthUsername, resolveUserId } from '@/lib/auth';
import {
  getMatch,
  joinMatch,
  parseMatchParams,
  subscribeToMatch,
  updateMatchState,
  type MatchRow,
} from '@/lib/multiplayer';
import { InvitePanel } from '@/components/InvitePanel';
import { ChatTrigger } from '@/components/chat/ChatTrigger';
import './Othello.css';

type Disc = 'B' | 'W';
type Cell = Disc | null;
type AiLevel = 'easy' | 'medium' | 'hard' | 'expert';
type SideChoice = 'B' | 'W' | 'random';
type Opening = 'classic' | 'parallel' | 'random-4';
type Handicap = 0 | 2 | 4;
type HintsMode = 'off' | 'dots' | 'preview';
type ClockMode = 'off' | 'blitz-3m' | 'rapid-5m' | 'turn-20s';
type UiMode = 'solo' | '1v1';
type VersusKind = 'online' | 'local';
type Role = 'host' | 'guest';

interface Point {
  x: number;
  y: number;
}

interface MoveRecord extends Point {
  color: Disc;
  flippedCount: number;
  notation: string;
}

interface OthelloRules {
  opening: Opening;
  handicap: Handicap;
  handicapTarget: 'none' | 'host' | 'guest';
  hints: HintsMode;
  clockMode: ClockMode;
  tournamentScoring: boolean;
}

interface LobbyState {
  owner: string;
  phase: 'lobby' | 'running' | 'done';
  round: number;
  hostColor: Disc;
  ready: { host: boolean; guest: boolean };
  startedAt: number | null;
  seed: number;
  rules: OthelloRules;
  result: {
    winner: 'host' | 'guest' | 'draw';
    reason: 'board-full' | 'no-moves' | 'wipeout' | 'resign' | 'timeout';
    blackScore: number;
    whiteScore: number;
  } | null;
}

interface GameState {
  board: Cell[][];
  turn: Disc;
  moves: number;
  lastMove: MoveRecord | null;
  lastPass: { color: Disc; atMove: number } | null;
  clockMs: { B: number; W: number };
  turnStartedAt: number | null;
  history: MoveRecord[];
  diffHistory: number[];
}

interface FlipAnim {
  placed: Point;
  flips: { point: Point; delay: number; from: Disc }[];
  startedAt: number;
}

const SIZE = 8;
const DIRECTIONS: [number, number][] = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

const POSITIONAL_WEIGHTS = [
  [120, -20, 20, 5, 5, 20, -20, 120],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [120, -20, 20, 5, 5, 20, -20, 120],
];

const AI_LABELS: Record<AiLevel, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  expert: 'Expert',
};

const CLOCK_MS: Record<Exclude<ClockMode, 'off'>, number> = {
  'blitz-3m': 3 * 60 * 1000,
  'rapid-5m': 5 * 60 * 1000,
  'turn-20s': 20 * 1000,
};

const storage = createGameStorage('othelo');

function otherDisc(disc: Disc): Disc {
  return disc === 'B' ? 'W' : 'B';
}

function emptyBoard(): Cell[][] {
  return Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null));
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function notationOf(x: number, y: number): string {
  return `${String.fromCharCode(65 + x)}${y + 1}`;
}

function cloneBoard(board: Cell[][]): Cell[][] {
  return board.map((row) => [...row]);
}

function countDisc(board: Cell[][], disc: Disc): number {
  let n = 0;
  for (const row of board) for (const cell of row) if (cell === disc) n++;
  return n;
}

function discDiff(board: Cell[][]): number {
  return countDisc(board, 'B') - countDisc(board, 'W');
}

function initialClock(rules: OthelloRules): { B: number; W: number } {
  if (rules.clockMode === 'off') return { B: 0, W: 0 };
  const ms = CLOCK_MS[rules.clockMode];
  return { B: ms, W: ms };
}

/** Deterministic RNG for the random opening (seed is stored in match state). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createOpeningBoard(opening: Opening, seed: number): Cell[][] {
  const board = emptyBoard();
  if (opening === 'parallel') {
    board[3][3] = 'B';
    board[3][4] = 'B';
    board[4][3] = 'W';
    board[4][4] = 'W';
    return board;
  }
  board[3][3] = 'W';
  board[3][4] = 'B';
  board[4][3] = 'B';
  board[4][4] = 'W';
  if (opening === 'classic') return board;

  const rand = mulberry32(seed || 1);
  let turn: Disc = 'B';
  for (let i = 0; i < 4; i++) {
    const moves = legalMoves(board, turn);
    if (moves.length === 0) break;
    const move = moves[Math.floor(rand() * moves.length)];
    const next = applyMoveToBoard(board, move.x, move.y, turn);
    if (!next) break;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) board[y][x] = next[y][x];
    turn = otherDisc(turn);
  }
  return board;
}

function applyHandicap(board: Cell[][], handicap: Handicap, target: Disc | null): Cell[][] {
  if (handicap === 0 || !target) return board;
  const next = cloneBoard(board);
  const corners: Point[] =
    handicap === 4
      ? [
          { x: 0, y: 0 },
          { x: 7, y: 0 },
          { x: 0, y: 7 },
          { x: 7, y: 7 },
        ]
      : [
          { x: 0, y: 0 },
          { x: 7, y: 7 },
        ];
  for (const corner of corners) next[corner.y][corner.x] = target;
  return next;
}

function getFlips(board: Cell[][], x: number, y: number, disc: Disc): Point[] | null {
  if (!inBounds(x, y) || board[y][x]) return null;
  const opponent = otherDisc(disc);
  const flips: Point[] = [];
  for (const [dx, dy] of DIRECTIONS) {
    const line: Point[] = [];
    let cx = x + dx;
    let cy = y + dy;
    while (inBounds(cx, cy) && board[cy][cx] === opponent) {
      line.push({ x: cx, y: cy });
      cx += dx;
      cy += dy;
    }
    if (line.length > 0 && inBounds(cx, cy) && board[cy][cx] === disc) {
      flips.push(...line);
    }
  }
  return flips.length > 0 ? flips : null;
}

function legalMoves(board: Cell[][], disc: Disc): Point[] {
  const moves: Point[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!board[y][x] && getFlips(board, x, y, disc)) moves.push({ x, y });
    }
  }
  return moves;
}

function applyMoveToBoard(board: Cell[][], x: number, y: number, disc: Disc): Cell[][] | null {
  const flips = getFlips(board, x, y, disc);
  if (!flips) return null;
  const next = cloneBoard(board);
  next[y][x] = disc;
  for (const point of flips) next[point.y][point.x] = disc;
  return next;
}

interface MoveOutcome {
  board: Cell[][];
  turn: Disc;
  lastPass: { color: Disc; atMove: number } | null;
  over: boolean;
  wipeout: boolean;
}

function advanceAfterMove(board: Cell[][], mover: Disc, movesPlayed: number): MoveOutcome {
  const opponent = otherDisc(mover);
  const oppMoves = legalMoves(board, opponent);
  if (oppMoves.length > 0) {
    return { board, turn: opponent, lastPass: null, over: false, wipeout: false };
  }
  if (legalMoves(board, mover).length > 0) {
    return {
      board,
      turn: mover,
      lastPass: { color: opponent, atMove: movesPlayed },
      over: false,
      wipeout: false,
    };
  }
  const black = countDisc(board, 'B');
  const white = countDisc(board, 'W');
  return {
    board,
    turn: mover,
    lastPass: null,
    over: true,
    wipeout: black === 0 || white === 0,
  };
}

function winnerOf(board: Cell[][]): Disc | 'draw' | null {
  const black = countDisc(board, 'B');
  const white = countDisc(board, 'W');
  if (legalMoves(board, 'B').length === 0 && legalMoves(board, 'W').length === 0) {
    if (black > white) return 'B';
    if (white > black) return 'W';
    return 'draw';
  }
  if (black === 0) return 'W';
  if (white === 0) return 'B';
  return null;
}

function createGameState(rules: OthelloRules, seed: number, handicapTarget: Disc | null): GameState {
  const board = applyHandicap(createOpeningBoard(rules.opening, seed), rules.handicap, handicapTarget);
  return {
    board,
    turn: 'B',
    moves: 0,
    lastMove: null,
    lastPass: null,
    clockMs: initialClock(rules),
    turnStartedAt: rules.clockMode === 'off' ? null : Date.now(),
    history: [],
    diffHistory: [discDiff(board)],
  };
}

function playDisc(
  state: GameState,
  x: number,
  y: number,
  disc: Disc,
): { state: GameState; flips: Point[]; outcome: MoveOutcome } | null {
  if (state.turn !== disc) return null;
  const flips = getFlips(state.board, x, y, disc);
  if (!flips) return null;
  const nextBoard = applyMoveToBoard(state.board, x, y, disc);
  if (!nextBoard) return null;
  const record: MoveRecord = {
    x,
    y,
    color: disc,
    flippedCount: flips.length,
    notation: notationOf(x, y),
  };
  const outcome = advanceAfterMove(nextBoard, disc, state.moves + 1);
  return {
    flips,
    outcome,
    state: {
      board: nextBoard,
      turn: outcome.turn,
      moves: state.moves + 1,
      lastMove: record,
      lastPass: outcome.lastPass,
      clockMs: state.clockMs,
      turnStartedAt: outcome.over ? null : state.turnStartedAt,
      history: [...state.history, record],
      diffHistory: [...state.diffHistory, discDiff(nextBoard)],
    },
  };
}

// ---------------------------------------------------------------------------
// AI: positional weights + mobility, alpha-beta, exact endgame solver
// ---------------------------------------------------------------------------

function positionalValue(board: Cell[][], disc: Disc, opponent: Disc): number {
  let score = 0;
  const cornerTaken = {
    tl: board[0][0] !== null,
    tr: board[0][7] !== null,
    bl: board[7][0] !== null,
    br: board[7][7] !== null,
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const cell = board[y][x];
      if (!cell) continue;
      let weight = POSITIONAL_WEIGHTS[y][x];
      if (cell === disc) {
        if ((x <= 1 || x >= 6) && (y <= 1 || y >= 6)) {
          const nearCorner =
            (x <= 1 && y <= 1 && cornerTaken.tl) ||
            (x >= 6 && y <= 1 && cornerTaken.tr) ||
            (x <= 1 && y >= 6 && cornerTaken.bl) ||
            (x >= 6 && y >= 6 && cornerTaken.br);
          if (nearCorner && weight < 0) weight = -weight;
        }
        score += weight;
      } else if (cell === opponent) {
        let opponentWeight = weight;
        if ((x <= 1 || x >= 6) && (y <= 1 || y >= 6)) {
          const nearCorner =
            (x <= 1 && y <= 1 && cornerTaken.tl) ||
            (x >= 6 && y <= 1 && cornerTaken.tr) ||
            (x <= 1 && y >= 6 && cornerTaken.bl) ||
            (x >= 6 && y >= 6 && cornerTaken.br);
          if (nearCorner && opponentWeight < 0) opponentWeight = -opponentWeight;
        }
        score -= opponentWeight;
      }
    }
  }
  return score;
}

function evaluateBoard(board: Cell[][], disc: Disc, filled: number): number {
  const opponent = otherDisc(disc);
  const myMoves = legalMoves(board, disc).length;
  const oppMoves = legalMoves(board, opponent).length;
  const mobility = myMoves + oppMoves === 0 ? 0 : (100 * (myMoves - oppMoves)) / (myMoves + oppMoves + 1);

  let frontier = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const cell = board[y][x];
      if (!cell) continue;
      let adjacentToEmpty = false;
      for (const [dx, dy] of DIRECTIONS) {
        const nx = x + dx;
        const ny = y + dy;
        if (inBounds(nx, ny) && !board[ny][nx]) {
          adjacentToEmpty = true;
          break;
        }
      }
      if (adjacentToEmpty) frontier += cell === disc ? -1 : 1;
    }
  }

  const discScore = discDiff(board) * (disc === 'B' ? 1 : -1);
  const endgameWeight = filled >= 46 ? 10 : filled >= 55 ? 25 : 1;
  return positionalValue(board, disc, opponent) + mobility * 2 + frontier * 4 + discScore * endgameWeight;
}

function orderMoves(board: Cell[][], moves: Point[], disc: Disc): Point[] {
  return [...moves].sort((a, b) => {
    const aFlips = getFlips(board, a.x, a.y, disc)?.length ?? 0;
    const bFlips = getFlips(board, b.x, b.y, disc)?.length ?? 0;
    const aWeight = POSITIONAL_WEIGHTS[a.y][a.x] - aFlips;
    const bWeight = POSITIONAL_WEIGHTS[b.y][b.x] - bFlips;
    return bWeight - aWeight;
  });
}

function negamax(
  board: Cell[][],
  disc: Disc,
  depth: number,
  alpha: number,
  beta: number,
  deadline: number,
): number {
  if (Date.now() > deadline) return evaluateBoard(board, disc, SIZE * SIZE - legalMoves(board, 'B').length);
  const moves = legalMoves(board, disc);
  const opponent = otherDisc(disc);
  if (moves.length === 0) {
    if (legalMoves(board, opponent).length === 0) {
      const diff = discDiff(board) * (disc === 'B' ? 1 : -1);
      return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
    }
    return -negamax(board, opponent, depth, -beta, -alpha, deadline);
  }
  if (depth <= 0) return evaluateBoard(board, disc, countDisc(board, 'B') + countDisc(board, 'W'));

  let best = -Infinity;
  for (const move of orderMoves(board, moves, disc)) {
    const next = applyMoveToBoard(board, move.x, move.y, disc);
    if (!next) continue;
    const outcome = advanceAfterMove(next, disc, 0);
    const score = outcome.over
      ? (() => {
          const diff = discDiff(next) * (disc === 'B' ? 1 : -1);
          return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
        })()
      : -negamax(next, outcome.turn === disc ? disc : opponent, depth - 1, -beta, -alpha, deadline);
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function solveExact(board: Cell[][], disc: Disc): number {
  const moves = legalMoves(board, disc);
  const opponent = otherDisc(disc);
  if (moves.length === 0) {
    if (legalMoves(board, opponent).length === 0) {
      const diff = discDiff(board) * (disc === 'B' ? 1 : -1);
      return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
    }
    return -solveExact(board, opponent);
  }
  let best = -Infinity;
  for (const move of orderMoves(board, moves, disc)) {
    const next = applyMoveToBoard(board, move.x, move.y, disc);
    if (!next) continue;
    const outcome = advanceAfterMove(next, disc, 0);
    const score = outcome.over
      ? (() => {
          const diff = discDiff(next) * (disc === 'B' ? 1 : -1);
          return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
        })()
      : -solveExact(next, outcome.turn === disc ? disc : opponent);
    if (score > best) best = score;
  }
  return best;
}

function emptyCount(board: Cell[][]): number {
  let n = 0;
  for (const row of board) for (const cell of row) if (!cell) n++;
  return n;
}

function chooseAiMove(board: Cell[][], aiDisc: Disc, level: AiLevel): Point | null {
  const moves = legalMoves(board, aiDisc);
  if (moves.length === 0) return null;
  const opponent = otherDisc(aiDisc);

  if (level === 'easy') {
    if (Math.random() < 0.3) return moves[Math.floor(Math.random() * moves.length)];
    let best: Point | null = null;
    let bestFlips = -1;
    for (const move of moves) {
      const flips = getFlips(board, move.x, move.y, aiDisc)?.length ?? 0;
      if (flips > bestFlips) {
        bestFlips = flips;
        best = move;
      }
    }
    return best;
  }

  const empties = emptyCount(board);
  if (level === 'medium') {
    let best: Point | null = null;
    let bestScore = -Infinity;
    for (const move of moves) {
      const next = applyMoveToBoard(board, move.x, move.y, aiDisc);
      if (!next) continue;
      const score = evaluateBoard(next, aiDisc, SIZE * SIZE - empties + 1) + Math.random() * 4;
      if (score > bestScore) {
        bestScore = score;
        best = move;
      }
    }
    return best;
  }

  const exactLimit = level === 'hard' ? 10 : 12;
  if (empties <= exactLimit) {
    let best: Point | null = null;
    let bestScore = -Infinity;
    for (const move of orderMoves(board, moves, aiDisc)) {
      const next = applyMoveToBoard(board, move.x, move.y, aiDisc);
      if (!next) continue;
      const outcome = advanceAfterMove(next, aiDisc, 0);
      const score = outcome.over
        ? (() => {
            const diff = discDiff(next) * (aiDisc === 'B' ? 1 : -1);
            return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
          })()
        : -solveExact(next, outcome.turn === aiDisc ? aiDisc : opponent);
      if (score > bestScore) {
        bestScore = score;
        best = move;
      }
    }
    return best;
  }

  const deadline = Date.now() + (level === 'hard' ? 120 : 400);
  const maxDepth = level === 'hard' ? 5 : 7;
  let bestMove: Point | null = moves[0];
  for (let depth = 1; depth <= maxDepth; depth++) {
    let alpha = -Infinity;
    let currentBest: Point | null = null;
    let currentBestScore = -Infinity;
    for (const move of orderMoves(board, moves, aiDisc)) {
      const next = applyMoveToBoard(board, move.x, move.y, aiDisc);
      if (!next) continue;
      const outcome = advanceAfterMove(next, aiDisc, 0);
      const score = outcome.over
        ? (() => {
            const diff = discDiff(next) * (aiDisc === 'B' ? 1 : -1);
            return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
          })()
        : -negamax(next, outcome.turn === aiDisc ? aiDisc : opponent, depth - 1, -Infinity, -alpha, deadline);
      if (score > currentBestScore) {
        currentBestScore = score;
        currentBest = move;
      }
      if (score > alpha) alpha = score;
      if (Date.now() > deadline) break;
    }
    if (currentBest) bestMove = currentBest;
    if (Date.now() > deadline) break;
  }
  return bestMove;
}

// ---------------------------------------------------------------------------
// Serialization (with legacy X/O compatibility)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toDisc(value: unknown): Disc | null {
  if (value === 'B' || value === 'X') return 'B';
  if (value === 'W' || value === 'O') return 'W';
  return null;
}

function parseBoard(raw: unknown, rules: OthelloRules, seed: number): GameState {
  const fallback = createGameState(rules, seed, null);
  if (!isRecord(raw)) return fallback;
  if (!Array.isArray(raw.board) || raw.board.length !== SIZE) return fallback;
  const board: Cell[][] = [];
  for (const rowRaw of raw.board) {
    if (!Array.isArray(rowRaw) || rowRaw.length !== SIZE) return fallback;
    board.push(rowRaw.map((cell) => toDisc(cell)));
  }
  const turn = toDisc(raw.turn) ?? 'B';
  const history: MoveRecord[] = [];
  if (Array.isArray(raw.history)) {
    for (const entry of raw.history) {
      if (!isRecord(entry)) continue;
      const color = toDisc(entry.color ?? entry.by);
      if (
        typeof entry.x !== 'number' ||
        typeof entry.y !== 'number' ||
        !color ||
        !inBounds(entry.x, entry.y)
      ) {
        continue;
      }
      history.push({
        x: entry.x,
        y: entry.y,
        color,
        flippedCount: typeof entry.flippedCount === 'number' ? entry.flippedCount : 0,
        notation: typeof entry.notation === 'string' ? entry.notation : notationOf(entry.x, entry.y),
      });
    }
  }
  let lastMove: MoveRecord | null = null;
  if (isRecord(raw.lastMove)) {
    const color = toDisc(raw.lastMove.color ?? raw.lastMove.by);
    if (typeof raw.lastMove.x === 'number' && typeof raw.lastMove.y === 'number' && color) {
      lastMove = {
        x: raw.lastMove.x,
        y: raw.lastMove.y,
        color,
        flippedCount:
          typeof raw.lastMove.flippedCount === 'number' ? raw.lastMove.flippedCount : 0,
        notation:
          typeof raw.lastMove.notation === 'string'
            ? raw.lastMove.notation
            : notationOf(raw.lastMove.x, raw.lastMove.y),
      };
    }
  }
  let lastPass: GameState['lastPass'] = null;
  if (isRecord(raw.lastPass)) {
    const color = toDisc(raw.lastPass.color);
    if (color && typeof raw.lastPass.atMove === 'number') {
      lastPass = { color, atMove: raw.lastPass.atMove };
    }
  }
  const clockMs = isRecord(raw.clockMs)
    ? {
        B: typeof raw.clockMs.B === 'number' ? raw.clockMs.B : fallback.clockMs.B,
        W: typeof raw.clockMs.W === 'number' ? raw.clockMs.W : fallback.clockMs.W,
      }
    : fallback.clockMs;
  return {
    board,
    turn,
    moves: typeof raw.moves === 'number' ? raw.moves : history.length,
    lastMove: lastMove ?? history[history.length - 1] ?? null,
    lastPass,
    clockMs,
    turnStartedAt: typeof raw.turnStartedAt === 'number' ? raw.turnStartedAt : fallback.turnStartedAt,
    history,
    diffHistory:
      Array.isArray(raw.diffHistory) && raw.diffHistory.every((v) => typeof v === 'number')
        ? (raw.diffHistory as number[])
        : [discDiff(board)],
  };
}

function defaultRules(): OthelloRules {
  return {
    opening: 'classic',
    handicap: 0,
    handicapTarget: 'none',
    hints: 'dots',
    clockMode: 'off',
    tournamentScoring: false,
  };
}

function parseRules(raw: unknown): OthelloRules {
  const fallback = defaultRules();
  if (!isRecord(raw)) return fallback;
  const opening =
    raw.opening === 'parallel' || raw.opening === 'random-4' ? raw.opening : 'classic';
  const handicap = raw.handicap === 2 || raw.handicap === 4 ? raw.handicap : 0;
  const handicapTarget =
    raw.handicapTarget === 'host' || raw.handicapTarget === 'guest' ? raw.handicapTarget : 'none';
  const hints = raw.hints === 'off' || raw.hints === 'preview' ? raw.hints : 'dots';
  const clockMode =
    raw.clockMode === 'blitz-3m' || raw.clockMode === 'rapid-5m' || raw.clockMode === 'turn-20s'
      ? raw.clockMode
      : 'off';
  return {
    opening,
    handicap,
    handicapTarget,
    hints,
    clockMode,
    tournamentScoring: raw.tournamentScoring === true,
  };
}

function createLobby(first: Disc, owner: string, rules: OthelloRules = defaultRules()): LobbyState {
  return {
    owner,
    phase: 'lobby',
    round: 1,
    hostColor: first,
    ready: { host: false, guest: false },
    startedAt: null,
    seed: Math.floor(Math.random() * 2_000_000_000) + 1,
    rules,
    result: null,
  };
}

function parseLobby(raw: unknown, fallbackFirst: Disc): LobbyState {
  const fallback = createLobby(fallbackFirst, 'unknown');
  if (!isRecord(raw)) {
    return fallback;
  }
  const phase =
    raw.phase === 'running' || raw.phase === 'done' || raw.phase === 'lobby' ? raw.phase : 'lobby';
  const readyRaw = isRecord(raw.ready) ? raw.ready : {};
  let result: LobbyState['result'] = null;
  if (isRecord(raw.result)) {
    const winner =
      raw.result.winner === 'host' || raw.result.winner === 'guest' || raw.result.winner === 'draw'
        ? raw.result.winner
        : null;
    const reason =
      raw.result.reason === 'board-full' ||
      raw.result.reason === 'no-moves' ||
      raw.result.reason === 'wipeout' ||
      raw.result.reason === 'resign' ||
      raw.result.reason === 'timeout'
        ? raw.result.reason
        : 'no-moves';
    if (winner) {
      result = {
        winner,
        reason,
        blackScore: typeof raw.result.blackScore === 'number' ? raw.result.blackScore : 0,
        whiteScore: typeof raw.result.whiteScore === 'number' ? raw.result.whiteScore : 0,
      };
    }
  }
  return {
    owner: typeof raw.owner === 'string' ? raw.owner : fallback.owner,
    phase,
    round: typeof raw.round === 'number' && raw.round >= 1 ? Math.floor(raw.round) : 1,
    hostColor: toDisc(raw.hostColor) ?? (raw.turn === 'O' ? 'W' : fallbackFirst),
    ready: { host: readyRaw.host === true, guest: readyRaw.guest === true },
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    seed: typeof raw.seed === 'number' ? raw.seed : fallback.seed,
    rules: parseRules(raw.rules),
    result,
  };
}

function handicapDiscFor(rules: OthelloRules, hostColor: Disc): Disc | null {
  if (rules.handicap === 0 || rules.handicapTarget === 'none') return null;
  if (rules.handicapTarget === 'host') return hostColor;
  return otherDisc(hostColor);
}

function readOnlineState(
  match: MatchRow | null,
  fallbackFirst: Disc,
): { lobby: LobbyState; game: GameState } {
  const raw = match?.state ?? {};
  const lobby = parseLobby(raw.lobby, fallbackFirst);
  const game = parseBoard(raw.game ?? raw.board, lobby.rules, lobby.seed);
  // Legacy matches stored board/turn at the top level; tolerate them.
  if (!isRecord(raw.game) && Array.isArray(raw.board)) {
    const legacyTurn = toDisc(raw.turn) ?? 'B';
    const legacyMoves = typeof raw.moves === 'number' ? raw.moves : 0;
    return {
      lobby: { ...lobby, phase: raw.status === 'over' ? 'done' : lobby.phase },
      game: { ...game, turn: legacyTurn, moves: legacyMoves },
    };
  }
  return { lobby, game };
}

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

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function discName(disc: Disc): string {
  return disc === 'B' ? 'Black' : 'White';
}

function scoreFor(board: Cell[][], myDisc: Disc, over: boolean, won: boolean): number {
  const mine = countDisc(board, myDisc);
  if (!over || !won) return mine;
  return mine + Math.max(0, mine - countDisc(board, otherDisc(myDisc))) + 100;
}

// ---------------------------------------------------------------------------
// Shared canvas renderer
// ---------------------------------------------------------------------------

interface BoardCanvasProps {
  board: Cell[][];
  turn: Disc;
  interactiveDisc: Disc | null;
  hints: HintsMode;
  lastMove: MoveRecord | null;
  flipAnim: FlipAnim | null;
  disabled: boolean;
  onCell: (x: number, y: number) => void;
}

function OthelloBoardCanvas({
  board,
  turn,
  interactiveDisc,
  hints,
  lastMove,
  flipAnim,
  disabled,
  onCell,
}: BoardCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [resizeTick, setResizeTick] = useState(0);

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

  // Keep the flip animation alive only for its short duration.
  useEffect(() => {
    if (!flipAnim) return;
    const elapsed = Date.now() - flipAnim.startedAt;
    const total = 240 + Math.max(0, ...flipAnim.flips.map((f) => f.delay));
    if (elapsed >= total) return;
    const timer = window.setTimeout(() => setResizeTick((t) => t + 1), Math.max(16, total - elapsed));
    return () => window.clearTimeout(timer);
  }, [flipAnim]);

  const drawDisc = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      radius: number,
      disc: Disc,
      scaleX: number,
      alpha: number,
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(Math.max(0.02, Math.abs(scaleX)), 1);
      ctx.globalAlpha = alpha;
      if (disc === 'B') {
        const gradient = ctx.createRadialGradient(-radius * 0.35, -radius * 0.4, radius * 0.15, 0, 0, radius);
        gradient.addColorStop(0, '#334155');
        gradient.addColorStop(0.55, '#0f172a');
        gradient.addColorStop(1, '#020617');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = Math.max(1, radius * 0.07);
        ctx.stroke();
      } else {
        const gradient = ctx.createRadialGradient(-radius * 0.35, -radius * 0.4, radius * 0.15, 0, 0, radius);
        gradient.addColorStop(0, '#ffffff');
        gradient.addColorStop(0.65, '#f8fafc');
        gradient.addColorStop(1, '#cbd5e1');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = turn === 'W' && interactiveDisc === 'W' ? 'rgba(248, 113, 113, 0.9)' : 'rgba(148, 163, 184, 0.8)';
        ctx.lineWidth = Math.max(1, radius * 0.07);
        ctx.stroke();
      }
      ctx.restore();
    },
    [interactiveDisc, turn],
  );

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

    const labelPad = Math.max(14, Math.min(width, height) * 0.045);
    const boardSize = Math.min(width, height) - labelPad * 2;
    const offsetX = (width - boardSize) / 2;
    const offsetY = (height - boardSize) / 2;
    const cell = boardSize / SIZE;

    ctx.fillStyle = '#0b1f1c';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#0e2722';
    ctx.fillRect(offsetX, offsetY, boardSize, boardSize);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = `600 ${Math.max(9, labelPad * 0.52)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < SIZE; i++) {
      ctx.fillText(String.fromCharCode(65 + i), offsetX + (i + 0.5) * cell, offsetY - labelPad / 2);
      ctx.fillText(String(i + 1), offsetX - labelPad / 2, offsetY + (i + 0.5) * cell);
    }

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < SIZE; i++) {
      const vertical = Math.round(offsetX + i * cell) + 0.5;
      ctx.moveTo(vertical, offsetY);
      ctx.lineTo(vertical, offsetY + boardSize);
      const horizontal = Math.round(offsetY + i * cell) + 0.5;
      ctx.moveTo(offsetX, horizontal);
      ctx.lineTo(offsetX + boardSize, horizontal);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.strokeRect(offsetX + 0.5, offsetY + 0.5, boardSize - 1, boardSize - 1);

    ctx.fillStyle = 'rgba(52, 211, 153, 0.45)';
    for (const [sx, sy] of [
      [2, 2],
      [6, 2],
      [2, 6],
      [6, 6],
    ] as const) {
      ctx.beginPath();
      ctx.arc(offsetX + sx * cell, offsetY + sy * cell, Math.max(2, cell * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }

    const legal = interactiveDisc && !disabled ? legalMoves(board, interactiveDisc) : [];
    const legalSet = new Set(legal.map((p) => keyOf(p.x, p.y)));
    if (hints === 'dots' || hints === 'preview') {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
      for (const move of legal) {
        ctx.beginPath();
        ctx.arc(offsetX + (move.x + 0.5) * cell, offsetY + (move.y + 0.5) * cell, Math.max(2, cell * 0.07), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const now = Date.now();
    const animByKey = new Map<string, { delay: number; from: Disc; start: number }>();
    if (flipAnim) {
      for (const flip of flipAnim.flips) {
        animByKey.set(keyOf(flip.point.x, flip.point.y), {
          delay: flip.delay,
          from: flip.from,
          start: flipAnim.startedAt,
        });
      }
    }

    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const cellValue = board[y][x];
        if (!cellValue) continue;
        const cx = offsetX + (x + 0.5) * cell;
        const cy = offsetY + (y + 0.5) * cell;
        const radius = cell * 0.38;
        const anim = animByKey.get(keyOf(x, y));
        if (anim) {
          const local = (now - anim.start - anim.delay) / 240;
          if (local >= 0 && local < 1) {
            const phase = Math.cos(local * Math.PI);
            const discToDraw = local < 0.5 ? anim.from : cellValue;
            drawDisc(ctx, cx, cy, radius, discToDraw, Math.abs(phase), 1);
            continue;
          }
        }
        drawDisc(ctx, cx, cy, radius, cellValue, 1, 1);
      }
    }

    if (lastMove) {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(
        offsetX + (lastMove.x + 0.5) * cell,
        offsetY + (lastMove.y + 0.5) * cell,
        Math.max(2, cell * 0.055),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }

    if (hover && interactiveDisc && !disabled && hints === 'preview' && legalSet.has(keyOf(hover.x, hover.y))) {
      const flips = getFlips(board, hover.x, hover.y, interactiveDisc) ?? [];
      const cx = offsetX + (hover.x + 0.5) * cell;
      const cy = offsetY + (hover.y + 0.5) * cell;
      drawDisc(ctx, cx, cy, cell * 0.38, interactiveDisc, 1, 0.45);
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = Math.max(1, cell * 0.045);
      ctx.setLineDash([cell * 0.12, cell * 0.09]);
      for (const flip of flips) {
        ctx.beginPath();
        ctx.arc(offsetX + (flip.x + 0.5) * cell, offsetY + (flip.y + 0.5) * cell, cell * 0.42, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = '#fbbf24';
      ctx.font = `800 ${Math.max(11, cell * 0.34)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${flips.length}`, cx, cy);
    }
  }, [board, disabled, drawDisc, flipAnim, hints, interactiveDisc, lastMove, hover, resizeTick]);

  useEffect(() => {
    draw();
  }, [draw]);

  const cellFromClient = (clientX: number, clientY: number): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const labelPad = Math.max(14, Math.min(rect.width, rect.height) * 0.045);
    const boardSize = Math.min(rect.width, rect.height) - labelPad * 2;
    const offsetX = (rect.width - boardSize) / 2;
    const offsetY = (rect.height - boardSize) / 2;
    const cell = boardSize / SIZE;
    const x = Math.floor((clientX - rect.left - offsetX) / cell);
    const y = Math.floor((clientY - rect.top - offsetY) / cell);
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return null;
    return { x, y };
  };

  return (
    <canvas
      ref={canvasRef}
      className="othelo-canvas"
      aria-label="Othello board"
      onClick={(e) => {
        const point = cellFromClient(e.clientX, e.clientY);
        if (point) onCell(point.x, point.y);
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
        const point = cellFromClient(e.clientX, e.clientY);
        setHover((prev) => (prev?.x === point?.x && prev?.y === point?.y ? prev : point));
      }}
      onPointerLeave={() => setHover(null)}
    />
  );
}

function FlipAnimationNote() {
  return null;
}

function makeFlipAnim(placed: Point, flips: Point[], mover: Disc): FlipAnim {
  const opponent = otherDisc(mover);
  const withDelay = flips.map((point) => {
    const distance = Math.max(Math.abs(point.x - placed.x), Math.abs(point.y - placed.y));
    return { point, delay: (distance - 1) * 45, from: opponent };
  });
  return { placed, flips: withDelay, startedAt: Date.now() };
}

function BalanceBar({ board }: { board: Cell[][] }) {
  const black = countDisc(board, 'B');
  const white = countDisc(board, 'W');
  const total = Math.max(1, black + white);
  return (
    <div className="othelo-balance" aria-label={`Black ${black}, White ${white}`}>
      <span className="othelo-balance-black" style={{ width: `${(black / total) * 100}%` }} />
      <span className="othelo-balance-white" style={{ width: `${(white / total) * 100}%` }} />
    </div>
  );
}

function MomentumSparkline({ diffHistory }: { diffHistory: number[] }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 260;
    const height = canvas.clientHeight || 48;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.fillRect(0, 0, width, height);
    const midY = height / 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();
    const maxAbs = Math.max(8, ...diffHistory.map((v) => Math.abs(v)));
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.beginPath();
    diffHistory.forEach((value, index) => {
      const x = diffHistory.length === 1 ? width / 2 : (index / (diffHistory.length - 1)) * width;
      const y = midY - (value / maxAbs) * (height / 2 - 4);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }, [diffHistory]);
  return <canvas ref={ref} className="othelo-sparkline" aria-label="Momentum history" />;
}

function ModeButtons({
  mode,
  onModeChange,
  disabled = false,
}: {
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
  disabled?: boolean;
}) {
  return (
    <div className="othelo-mode-group">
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

function RulesPills({
  rules,
  disabled,
  onChange,
}: {
  rules: OthelloRules;
  disabled: boolean;
  onChange: (rules: OthelloRules) => void;
}) {
  const group = (
    label: string,
    options: { value: string; label: string }[],
    value: string,
    apply: (value: string) => void,
  ) => (
    <div className="othelo-pill-row" key={label}>
      <span className="othelo-pill-label">{label}</span>
      <span className="othelo-pills">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`btn othelo-pill ${value === option.value ? 'btn-primary' : ''}`}
            disabled={disabled}
            onClick={() => apply(option.value)}
          >
            {option.label}
          </button>
        ))}
      </span>
    </div>
  );

  return (
    <div className="othelo-rules">
      {group(
        'Opening',
        [
          { value: 'classic', label: 'Classic' },
          { value: 'parallel', label: 'Parallel' },
          { value: 'random-4', label: 'Random 4' },
        ],
        rules.opening,
        (value) => onChange({ ...rules, opening: value as Opening }),
      )}
      {group(
        'Handicap',
        [
          { value: '0', label: '0' },
          { value: '2', label: '2 Corners' },
          { value: '4', label: '4 Corners' },
        ],
        String(rules.handicap),
        (value) => onChange({ ...rules, handicap: Number(value) as Handicap }),
      )}
      {group(
        'Hints',
        [
          { value: 'off', label: 'Off' },
          { value: 'dots', label: 'Dots' },
          { value: 'preview', label: '+N' },
        ],
        rules.hints,
        (value) => onChange({ ...rules, hints: value as HintsMode }),
      )}
      {group(
        'Clock',
        [
          { value: 'off', label: 'Off' },
          { value: 'blitz-3m', label: 'Blitz 3m' },
          { value: 'rapid-5m', label: 'Rapid 5m' },
          { value: 'turn-20s', label: '20s/turn' },
        ],
        rules.clockMode,
        (value) => onChange({ ...rules, clockMode: value as ClockMode }),
      )}
    </div>
  );
}

function useClockTick(rules: OthelloRules, turn: Disc, turnStartedAt: number | null, running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running || !turnStartedAt || rules.clockMode === 'off') return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [rules.clockMode, running, turnStartedAt]);
  void turn;
  return now;
}

function elapsedFor(state: GameState, rules: OthelloRules, now: number): { B: number; W: number } {
  if (rules.clockMode === 'off' || !state.turnStartedAt) return state.clockMs;
  if (rules.clockMode === 'turn-20s') {
    const used = Math.max(0, now - state.turnStartedAt);
    return {
      B: state.turn === 'B' ? Math.max(0, CLOCK_MS['turn-20s'] - used) : state.clockMs.B,
      W: state.turn === 'W' ? Math.max(0, CLOCK_MS['turn-20s'] - used) : state.clockMs.W,
    };
  }
  const used = Math.max(0, now - state.turnStartedAt);
  const next = { ...state.clockMs };
  next[state.turn] = Math.max(0, next[state.turn] - used);
  return next;
}

function settleClock(state: GameState, rules: OthelloRules, at = Date.now()): GameState {
  if (rules.clockMode === 'off' || !state.turnStartedAt) return state;
  if (rules.clockMode === 'turn-20s') {
    return { ...state, clockMs: state.clockMs, turnStartedAt: at };
  }
  const used = Math.max(0, at - state.turnStartedAt);
  const clockMs = { ...state.clockMs };
  clockMs[state.turn] = Math.max(0, clockMs[state.turn] - used);
  return { ...state, clockMs, turnStartedAt: at };
}

// ---------------------------------------------------------------------------
// Solo vs AI
// ---------------------------------------------------------------------------

interface SoloProps {
  mode: UiMode;
  versusKind: VersusKind;
  onModeChange: (mode: UiMode) => void;
  onVersusKindChange: (kind: VersusKind) => void;
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
  onExtraStatsChange?: (stats: GameExtraStat[]) => void;
}

function bestKey(level: AiLevel): string {
  return `best:${level}`;
}

function SoloGame({
  mode,
  versusKind,
  onModeChange,
  onVersusKindChange,
  onScoreChange,
  onHighScoreChange,
  onExtraStatsChange,
}: SoloProps) {
  const [aiLevel, setAiLevel] = useState<AiLevel>('medium');
  const [sideChoice, setSideChoice] = useState<SideChoice>('B');
  const [rules, setRules] = useState<OthelloRules>(defaultRules);
  const [humanDisc, setHumanDisc] = useState<Disc>('B');
  const [game, setGame] = useState<GameState>(() => createGameState(defaultRules(), 1, null));
  const [historyStack, setHistoryStack] = useState<GameState[]>([]);
  const [flipAnim, setFlipAnim] = useState<FlipAnim | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [assisted, setAssisted] = useState(false);
  const [timedOut, setTimedOut] = useState<Disc | null>(null);

  const gameRef = useRef(game);
  const rulesRef = useRef(rules);
  const aiDisc = otherDisc(humanDisc);
  const winner = timedOut ? otherDisc(timedOut) : winnerOf(game.board);
  const over = winner !== null;
  const now = useClockTick(rules, game.turn, game.turnStartedAt, !over && game.moves > 0);
  const displayClock = elapsedFor(game, rules, now);

  useEffect(() => {
    gameRef.current = game;
  }, [game]);
  useEffect(() => {
    rulesRef.current = rules;
  }, [rules]);

  useEffect(() => {
    if (rules.clockMode === 'off' || over) return;
    const active = game.turn;
    if (displayClock[active] <= 0 && game.moves >= 0) {
      const hasMoves = legalMoves(game.board, active).length > 0;
      if (hasMoves || game.moves > 0) {
        setTimedOut(active);
        playSfx('gameover');
      }
    }
    // displayClock is intentionally the trigger; turn/board are stable deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayClock.B, displayClock.W, over, rules.clockMode]);

  useEffect(() => {
    const score = scoreFor(game.board, humanDisc, over, winner === humanDisc);
    onScoreChange?.(score);
    if (over && winner === humanDisc && !assisted && rules.handicap === 0) {
      if (storage.saveHighScore(score)) onHighScoreChange?.(score);
      const key = bestKey(aiLevel);
      const current = storage.get<number>(key, 0);
      if (score > current) storage.set(key, score);
    }
  }, [game.board, humanDisc, over, winner, assisted, rules.handicap, aiLevel, onScoreChange, onHighScoreChange]);

  useEffect(() => {
    onExtraStatsChange?.([
      { label: 'Black', value: String(countDisc(game.board, 'B')) },
      { label: 'White', value: String(countDisc(game.board, 'W')) },
      { label: 'Turn', value: over ? 'Over' : discName(game.turn) },
    ]);
  }, [game.board, game.turn, over, onExtraStatsChange]);

  useEffect(
    () => () => {
      onExtraStatsChange?.([]);
    },
    [onExtraStatsChange],
  );

  // AI move (runs after the human move settles). Passes are already resolved
  // into `game.turn`, so the AI only moves when it is genuinely its turn.
  useEffect(() => {
    if (over || game.turn !== aiDisc) return;
    const timer = window.setTimeout(() => {
      const current = gameRef.current;
      if (winnerOf(current.board) || current.turn !== aiDisc) return;
      const move = chooseAiMove(current.board, aiDisc, aiLevel);
      if (!move) return;
      const settled = settleClock(current, rulesRef.current);
      const played = playDisc(settled, move.x, move.y, aiDisc);
      if (!played) return;
      setGame(played.state);
      setFlipAnim(makeFlipAnim(move, played.flips, aiDisc));
      if (played.outcome.lastPass) {
        setNotice(`${discName(played.outcome.lastPass.color)} has no legal moves — passes!`);
        playSfx('switch');
      } else {
        setNotice(null);
      }
      if (played.flips.length >= 4) playSfx('collect');
      else playSfx('impactWood');
    }, 320);
    return () => window.clearTimeout(timer);
  }, [game, aiDisc, aiLevel, over]);

  const startNew = useCallback(
    (level: AiLevel, side: Disc, nextRules: OthelloRules) => {
      const seed = Math.floor(Math.random() * 2_000_000_000) + 1;
      const handicapTarget = nextRules.handicap > 0 ? side : null;
      setGame(createGameState(nextRules, seed, handicapTarget));
      setHistoryStack([]);
      setFlipAnim(null);
      setNotice(null);
      setAssisted(nextRules.handicap > 0);
      setTimedOut(null);
      setAiLevel(level);
      setHumanDisc(side);
    },
    [],
  );

  const handleCell = (x: number, y: number) => {
    if (over || game.turn !== humanDisc) return;
    if (!getFlips(game.board, x, y, humanDisc)) {
      playSfx('error');
      return;
    }
    const settled = settleClock(game, rules);
    const played = playDisc(settled, x, y, humanDisc);
    if (!played) return;
    setHistoryStack((prev) => [...prev, settled].slice(-10));
    setGame(played.state);
    setFlipAnim(makeFlipAnim({ x, y }, played.flips, humanDisc));
    if (played.outcome.lastPass) {
      setNotice(`${discName(played.outcome.lastPass.color)} has no legal moves — passes!`);
      playSfx('switch');
    } else {
      setNotice(null);
      playSfx(played.flips.length >= 4 ? 'collect' : 'impactWood');
    }
  };

  const undo = () => {
    const previous = historyStack[historyStack.length - 1];
    if (!previous || over) return;
    setGame(previous);
    setHistoryStack((prev) => prev.slice(0, -1));
    setFlipAnim(null);
    setNotice(null);
    setAssisted(true);
    setTimedOut(null);
    playSfx('back');
  };

  const applyRules = (nextRules: OthelloRules) => {
    setRules(nextRules);
    const side = sideChoice === 'random' ? (Math.random() < 0.5 ? 'B' : 'W') : sideChoice;
    startNew(aiLevel, side, nextRules);
  };

  const applyLevel = (level: AiLevel) => {
    const side = sideChoice === 'random' ? (Math.random() < 0.5 ? 'B' : 'W') : sideChoice;
    startNew(level, side, rules);
  };

  const applySide = (choice: SideChoice) => {
    setSideChoice(choice);
    const side = choice === 'random' ? (Math.random() < 0.5 ? 'B' : 'W') : choice;
    startNew(aiLevel, side, rules);
  };

  const myMoves = over ? 0 : legalMoves(game.board, humanDisc).length;
  const statusTitle = over
    ? winner === 'draw'
      ? 'Draw'
      : winner === humanDisc
        ? 'You win!'
        : 'Machine wins'
    : game.turn === humanDisc
      ? `Your turn · ${discName(humanDisc)}`
      : `${discName(aiDisc)} (machine) to move`;
  const statusDetail = over
    ? `Black ${countDisc(game.board, 'B')} — ${countDisc(game.board, 'W')} White.${timedOut ? ` ${discName(timedOut)} ran out of time.` : ''}${assisted ? ' Assisted game.' : ''}`
    : game.turn === humanDisc
      ? `${myMoves} legal move${myMoves === 1 ? '' : 's'}`
      : 'The machine is thinking…';

  return (
    <div className="othelo-root">
      <aside className="othelo-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} />
        <div className="othelo-mode-group">
          <button
            type="button"
            className={`btn ${versusKind === 'online' ? 'btn-primary' : ''}`}
            onClick={() => onVersusKindChange('online')}
          >
            1v1 Online
          </button>
          <button
            type="button"
            className={`btn ${versusKind === 'local' ? 'btn-primary' : ''}`}
            onClick={() => onVersusKindChange('local')}
          >
            1v1 Local
          </button>
        </div>
        <div className="othelo-panel">
          <span className="othelo-stat-label">AI level</span>
          <div className="othelo-pills">
            {(Object.keys(AI_LABELS) as AiLevel[]).map((level) => (
              <button
                key={level}
                type="button"
                className={`btn othelo-pill ${aiLevel === level ? 'btn-primary' : ''}`}
                onClick={() => applyLevel(level)}
              >
                {AI_LABELS[level]}
              </button>
            ))}
          </div>
          <span className="othelo-stat-label">Your side</span>
          <div className="othelo-pills">
            <button type="button" className={`btn othelo-pill ${sideChoice === 'B' ? 'btn-primary' : ''}`} onClick={() => applySide('B')}>
              ● Black
            </button>
            <button type="button" className={`btn othelo-pill ${sideChoice === 'W' ? 'btn-primary' : ''}`} onClick={() => applySide('W')}>
              ○ White
            </button>
            <button type="button" className={`btn othelo-pill ${sideChoice === 'random' ? 'btn-primary' : ''}`} onClick={() => applySide('random')}>
              ?
            </button>
          </div>
          <RulesPills rules={rules} disabled={false} onChange={applyRules} />
        </div>
        <div className="othelo-panel">
          <span className="othelo-stat-label">Status</span>
          <span className="othelo-stat-value">{statusTitle}</span>
          <p className="othelo-detail">{statusDetail}</p>
          {rules.clockMode !== 'off' && (
            <p className="othelo-detail">
              ⏱ Black {formatClock(displayClock.B)} · White {formatClock(displayClock.W)}
            </p>
          )}
          {notice && (
            <p className="othelo-notice" role="alert">
              {notice}
            </p>
          )}
          <p className="othelo-detail">
            Last: {game.history.slice(-3).map((m) => m.notation).join(' · ') || '—'}
          </p>
          <div className="othelo-actions">
            <button type="button" className="btn" disabled={historyStack.length === 0 || over} onClick={undo}>
              ↩ Undo
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const side = sideChoice === 'random' ? (Math.random() < 0.5 ? 'B' : 'W') : sideChoice;
                startNew(aiLevel, side, rules);
              }}
            >
              New game
            </button>
          </div>
          {assisted && <span className="othelo-badge">Assisted</span>}
        </div>
      </aside>
      <div className="othelo-play">
        <BalanceBar board={game.board} />
        <div className="othelo-board-wrap">
          <OthelloBoardCanvas
            board={game.board}
            turn={game.turn}
            interactiveDisc={over ? null : humanDisc}
            hints={rules.hints}
            lastMove={game.lastMove}
            flipAnim={flipAnim}
            disabled={over || game.turn !== humanDisc}
            onCell={handleCell}
          />
          <FlipAnimationNote />
        </div>
        {over && (
          <div className="othelo-result">
            <strong>{statusTitle}</strong>
            <MomentumSparkline diffHistory={game.diffHistory} />
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Local pass-and-play
// ---------------------------------------------------------------------------

interface LocalProps {
  mode: UiMode;
  versusKind: VersusKind;
  onModeChange: (mode: UiMode) => void;
  onVersusKindChange: (kind: VersusKind) => void;
  onScoreChange?: (score: number) => void;
  onExtraStatsChange?: (stats: GameExtraStat[]) => void;
}

function LocalGame({ mode, versusKind, onModeChange, onVersusKindChange, onScoreChange, onExtraStatsChange }: LocalProps) {
  const [rules, setRules] = useState<OthelloRules>(defaultRules);
  const [game, setGame] = useState<GameState>(() => createGameState(defaultRules(), 1, null));
  const [flipAnim, setFlipAnim] = useState<FlipAnim | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState<Disc | null>(null);
  const winner = timedOut ? otherDisc(timedOut) : winnerOf(game.board);
  const over = winner !== null;
  const now = useClockTick(rules, game.turn, game.turnStartedAt, !over && game.moves > 0);
  const displayClock = elapsedFor(game, rules, now);

  useEffect(() => {
    onScoreChange?.(countDisc(game.board, 'B'));
  }, [game.board, onScoreChange]);

  useEffect(() => {
    onExtraStatsChange?.([
      { label: 'Black', value: String(countDisc(game.board, 'B')) },
      { label: 'White', value: String(countDisc(game.board, 'W')) },
      { label: 'Turn', value: over ? 'Over' : discName(game.turn) },
    ]);
  }, [game.board, game.turn, over, onExtraStatsChange]);

  useEffect(
    () => () => {
      onExtraStatsChange?.([]);
    },
    [onExtraStatsChange],
  );

  useEffect(() => {
    if (rules.clockMode === 'off' || over) return;
    if (displayClock[game.turn] <= 0 && game.moves > 0) {
      setTimedOut(game.turn);
      playSfx('gameover');
    }
  }, [displayClock.B, displayClock.W, game.moves, game.turn, over, rules.clockMode]);

  const restart = (nextRules: OthelloRules) => {
    const seed = Math.floor(Math.random() * 2_000_000_000) + 1;
    setGame(createGameState(nextRules, seed, nextRules.handicap > 0 ? 'W' : null));
    setRules(nextRules);
    setFlipAnim(null);
    setNotice(null);
    setTimedOut(null);
  };

  const handleCell = (x: number, y: number) => {
    if (over) return;
    const disc = game.turn;
    if (!getFlips(game.board, x, y, disc)) {
      playSfx('error');
      return;
    }
    const played = playDisc(settleClock(game, rules), x, y, disc);
    if (!played) return;
    setGame(played.state);
    setFlipAnim(makeFlipAnim({ x, y }, played.flips, disc));
    if (played.outcome.lastPass) {
      setNotice(`${discName(played.outcome.lastPass.color)} has no legal moves — passes!`);
      playSfx('switch');
    } else {
      setNotice(null);
      playSfx(played.flips.length >= 4 ? 'collect' : 'impactWood');
    }
  };

  const statusTitle = over
    ? winner === 'draw'
      ? 'Draw'
      : `${discName(winner as Disc)} wins`
    : `${discName(game.turn)} to move`;

  return (
    <div className="othelo-root">
      <aside className="othelo-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} />
        <div className="othelo-mode-group">
          <button type="button" className={`btn ${versusKind === 'online' ? 'btn-primary' : ''}`} onClick={() => onVersusKindChange('online')}>
            1v1 Online
          </button>
          <button type="button" className={`btn ${versusKind === 'local' ? 'btn-primary' : ''}`} onClick={() => onVersusKindChange('local')}>
            1v1 Local
          </button>
        </div>
        <div className="othelo-panel">
          <span className="othelo-stat-label">Local pass-and-play</span>
          <RulesPills rules={rules} disabled={false} onChange={restart} />
        </div>
        <div className="othelo-panel">
          <span className="othelo-stat-label">Status</span>
          <span className="othelo-stat-value">{statusTitle}</span>
          <p className="othelo-detail">
            Black {countDisc(game.board, 'B')} — {countDisc(game.board, 'W')} White
            {over ? '.' : ` · ${legalMoves(game.board, game.turn).length} legal moves.`}
          </p>
          {rules.clockMode !== 'off' && (
            <p className="othelo-detail">⏱ Black {formatClock(displayClock.B)} · White {formatClock(displayClock.W)}</p>
          )}
          {notice && (
            <p className="othelo-notice" role="alert">{notice}</p>
          )}
          <div className="othelo-actions">
            <button type="button" className="btn btn-primary" onClick={() => restart(rules)}>
              New game
            </button>
          </div>
        </div>
      </aside>
      <div className="othelo-play">
        <BalanceBar board={game.board} />
        <div className="othelo-board-wrap">
          <OthelloBoardCanvas
            board={game.board}
            turn={game.turn}
            interactiveDisc={over ? null : game.turn}
            hints={rules.hints}
            lastMove={game.lastMove}
            flipAnim={flipAnim}
            disabled={over}
            onCell={handleCell}
          />
        </div>
        {over && (
          <div className="othelo-result">
            <strong>{statusTitle}</strong>
            <MomentumSparkline diffHistory={game.diffHistory} />
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1v1 online (shared board through matches.state)
// ---------------------------------------------------------------------------

interface OnlineProps {
  claimFirstPlayer: Disc;
  mode: UiMode;
  versusKind: VersusKind;
  onModeChange: (mode: UiMode) => void;
  onVersusKindChange: (kind: VersusKind) => void;
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
  onExtraStatsChange?: (stats: GameExtraStat[]) => void;
}

function OnlineGame({
  claimFirstPlayer,
  mode,
  versusKind,
  onModeChange,
  onVersusKindChange,
  onScoreChange,
  onHighScoreChange,
  onExtraStatsChange,
}: OnlineProps) {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [matchRow, setMatchRow] = useState<MatchRow | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [game, setGame] = useState<GameState>(() => createGameState(defaultRules(), 1, null));
  const [flipAnim, setFlipAnim] = useState<FlipAnim | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [rulesPick, setRulesPick] = useState<OthelloRules>(defaultRules);

  const matchIdRef = useRef<string | null>(null);
  const roleRef = useRef<Role | null>(null);
  const lobbyRef = useRef<LobbyState | null>(null);
  const gameRef = useRef<GameState>(game);
  const prevPhaseRef = useRef<LobbyState['phase'] | null>(null);
  const submittingRef = useRef(false);

  const myDisc: Disc | null = role && lobby ? (role === 'host' ? lobby.hostColor : otherDisc(lobby.hostColor)) : null;
  const winner = lobby?.result
    ? lobby.result.winner === 'draw'
      ? 'draw'
      : lobby.result.winner === role
        ? myDisc
        : myDisc
          ? otherDisc(myDisc)
          : null
    : null;
  const over = lobby?.phase === 'done';
  const running = lobby?.phase === 'running';
  const rules = lobby?.rules ?? rulesPick;
  const now = useClockTick(rules, game.turn, game.turnStartedAt, Boolean(running && !over && game.moves > 0));
  const displayClock = elapsedFor(game, rules, now);

  const applyMatch = useCallback(
    (m: MatchRow) => {
      setMatchRow(m);
      const parsed = readOnlineState(m, claimFirstPlayer);
      lobbyRef.current = parsed.lobby;
      gameRef.current = parsed.game;
      setLobby(parsed.lobby);
      setGame(parsed.game);
      setRulesPick(parsed.lobby.rules);
      if (parsed.lobby.phase !== 'running') {
        setFlipAnim(null);
      }
    },
    [claimFirstPlayer],
  );

  useEffect(() => {
    const { matchId: urlMatchId, mode: urlMode } = parseMatchParams();
    if (!urlMatchId || urlMode !== 'online') return;
    let cancelled = false;
    void (async () => {
      const myId = await resolveUserId();
      let current = await getMatch(urlMatchId);
      if (!current) {
        if (!cancelled) setJoinError('This match link is invalid or expired. Create a new invite from the 1v1 panel.');
        return;
      }
      const guestName = getAuthUsername() ?? 'unknown';
      const isHost =
        myId != null && current.hostUserId === myId
          ? true
          : current.hostUserId == null && !current.guestUsername && current.hostUsername !== 'unknown' && current.hostUsername === guestName;
      if (!isHost && !current.guestUsername) {
        current = (await joinMatch(urlMatchId, guestName)) ?? current;
      }
      if (cancelled) return;
      roleRef.current = isHost ? 'host' : 'guest';
      matchIdRef.current = urlMatchId;
      setRole(isHost ? 'host' : 'guest');
      setMatchId(urlMatchId);
      applyMatch(current);
    })();
    return () => {
      cancelled = true;
    };
  }, [applyMatch]);

  useEffect(() => {
    if (!matchId) return;
    const unsub = subscribeToMatch(matchId, applyMatch);
    void getMatch(matchId).then((m) => {
      if (m) applyMatch(m);
    });
    return () => unsub();
  }, [matchId, applyMatch]);

  useEffect(() => {
    const phase = lobby?.phase ?? null;
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase === 'done' && prev === 'running' && lobby?.result) {
      playSfx(
        lobby.result.winner === 'draw' ? 'bong' : lobby.result.winner === roleRef.current ? 'win' : 'gameover',
      );
    }
  }, [lobby]);

  useEffect(() => {
    if (!matchId || !matchRow || !lobby) return;
    if (lobby.phase !== 'lobby' || !matchRow.guestUsername) return;
    if (!lobby.ready.host || !lobby.ready.guest) return;
    void mergeMatchState(matchId, (state) => {
      const lb = parseLobby(state.lobby, claimFirstPlayer);
      if (lb.phase !== 'lobby' || !lb.ready.host || !lb.ready.guest) return state;
      const freshSeed = Math.floor(Math.random() * 2_000_000_000) + 1;
      const nextLobby: LobbyState = { ...lb, phase: 'running', startedAt: Date.now(), seed: freshSeed };
      const handicapTarget = handicapDiscFor(lb.rules, lb.hostColor);
      const freshGame = createGameState(lb.rules, freshSeed, handicapTarget);
      return { ...state, lobby: nextLobby, game: freshGame };
    });
  }, [matchId, matchRow, lobby, claimFirstPlayer]);

  // Clock timeout while running.
  useEffect(() => {
    if (!running || !matchId || !myDisc || rules.clockMode === 'off') return;
    if (displayClock[game.turn] > 0 || game.moves === 0) return;
    const loser = game.turn;
    const winnerRole: Role = loser === (lobbyRef.current?.hostColor ?? 'B') ? 'guest' : 'host';
    const winnerDisc = otherDisc(loser);
    const nextLobby: LobbyState | null = lobbyRef.current
      ? {
          ...lobbyRef.current,
          phase: 'done',
          result: {
            winner: winnerRole,
            reason: 'timeout',
            blackScore: countDisc(game.board, 'B'),
            whiteScore: countDisc(game.board, 'W'),
          },
        }
      : null;
    if (!nextLobby) return;
    lobbyRef.current = nextLobby;
    setLobby(nextLobby);
    playSfx('gameover');
    void updateMatchState(matchId, {
      state: { lobby: nextLobby, game },
      status: 'finished',
      winnerUserId: winnerRole === 'host' ? matchRow?.hostUserId ?? null : matchRow?.guestUserId ?? null,
      turnUserId: null,
    });
    void winnerDisc;
  }, [displayClock.B, displayClock.W, game, matchId, matchRow, myDisc, rules.clockMode, running]);

  useEffect(() => {
    if (!myDisc) {
      onScoreChange?.(0);
      return;
    }
    const score = scoreFor(game.board, myDisc, Boolean(over), over && winner === myDisc);
    onScoreChange?.(score);
    if (over && winner === myDisc && score > 0 && storage.saveHighScore(score)) {
      onHighScoreChange?.(score);
    }
  }, [game.board, myDisc, over, winner, onScoreChange, onHighScoreChange]);

  useEffect(() => {
    onExtraStatsChange?.([
      { label: 'Black', value: String(countDisc(game.board, 'B')) },
      { label: 'White', value: String(countDisc(game.board, 'W')) },
      { label: 'Turn', value: over || !running ? '—' : discName(game.turn) },
    ]);
  }, [game.board, game.turn, over, running, onExtraStatsChange]);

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
      const ready = r === 'host' ? { ...lb.ready, host: true } : { ...lb.ready, guest: true };
      return { ...state, lobby: { ...lb, ready } };
    });
    playSfx('confirmation');
  }, [claimFirstPlayer]);

  const setRules = useCallback(
    (nextRules: OthelloRules) => {
      setRulesPick(nextRules);
      const id = matchIdRef.current;
      if (!id || roleRef.current !== 'host' || lobbyRef.current?.phase !== 'lobby') return;
      void mergeMatchState(id, (state) => {
        const lb = parseLobby(state.lobby, claimFirstPlayer);
        if (lb.phase !== 'lobby') return state;
        return { ...state, lobby: { ...lb, rules: nextRules, ready: { host: false, guest: false } } };
      });
      playSfx('switch');
    },
    [claimFirstPlayer],
  );

  const resign = useCallback(async () => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    if (!id || !r || lobbyRef.current?.phase !== 'running') return;
    const winnerRole: Role = r === 'host' ? 'guest' : 'host';
    const currentLobby = lobbyRef.current;
    const currentGame = gameRef.current;
    const nextLobby: LobbyState = {
      ...currentLobby,
      phase: 'done',
      result: {
        winner: winnerRole,
        reason: 'resign',
        blackScore: countDisc(currentGame.board, 'B'),
        whiteScore: countDisc(currentGame.board, 'W'),
      },
    };
    lobbyRef.current = nextLobby;
    setLobby(nextLobby);
    await updateMatchState(id, {
      state: { lobby: nextLobby, game: currentGame },
      status: 'finished',
      winnerUserId: winnerRole === 'host' ? matchRow?.hostUserId ?? null : matchRow?.guestUserId ?? null,
      turnUserId: null,
    });
  }, [matchRow]);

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
    const nextHostColor = otherDisc(parsed.lobby.hostColor);
    const nextLobby: LobbyState = {
      ...parsed.lobby,
      phase: 'lobby',
      round: parsed.lobby.round + 1,
      hostColor: nextHostColor,
      ready: { host: false, guest: false },
      startedAt: null,
      seed: Math.floor(Math.random() * 2_000_000_000) + 1,
      result: null,
    };
    const handicapTarget = handicapDiscFor(nextLobby.rules, nextHostColor);
    const nextGame = createGameState(nextLobby.rules, nextLobby.seed, handicapTarget);
    lobbyRef.current = nextLobby;
    gameRef.current = nextGame;
    setLobby(nextLobby);
    setGame(nextGame);
    setFlipAnim(null);
    setNotice(null);
    playSfx('switch');
    await updateMatchState(id, {
      state: { lobby: nextLobby, game: nextGame },
      status: 'playing',
      winnerUserId: null,
      turnUserId: nextHostColor === 'B' ? fresh.hostUserId : fresh.guestUserId,
    });
  }, [applyMatch, claimFirstPlayer]);

  const handleCell = (x: number, y: number) => {
    const id = matchIdRef.current;
    const currentLobby = lobbyRef.current;
    const currentGame = gameRef.current;
    if (!id || !myDisc || !currentLobby || submittingRef.current) return;
    if (currentLobby.phase !== 'running' || currentGame.turn !== myDisc) return;
    if (!getFlips(currentGame.board, x, y, myDisc)) {
      playSfx('error');
      return;
    }
    const played = playDisc(settleClock(currentGame, currentLobby.rules), x, y, myDisc);
    if (!played) return;

    const baseMoves = currentGame.moves;
    const nextWinner = winnerOf(played.state.board);
    const black = countDisc(played.state.board, 'B');
    const white = countDisc(played.state.board, 'W');
    let nextLobby = currentLobby;
    if (nextWinner) {
      const winnerRole: 'host' | 'guest' | 'draw' =
        nextWinner === 'draw' ? 'draw' : nextWinner === currentLobby.hostColor ? 'host' : 'guest';
      const reason: 'board-full' | 'wipeout' | 'no-moves' = played.state.board.every((row) => row.every(Boolean))
        ? 'board-full'
        : played.outcome.wipeout
          ? 'wipeout'
          : 'no-moves';
      nextLobby = {
        ...currentLobby,
        phase: 'done',
        result: { winner: winnerRole, reason, blackScore: black, whiteScore: white },
      };
      lobbyRef.current = nextLobby;
      setLobby(nextLobby);
    }
    setGame(played.state);
    gameRef.current = played.state;
    setFlipAnim(makeFlipAnim({ x, y }, played.flips, myDisc));
    if (played.outcome.lastPass) {
      setNotice(`${discName(played.outcome.lastPass.color)} has no legal moves — passes!`);
      playSfx('switch');
    } else {
      setNotice(null);
      if (!nextWinner) playSfx(played.flips.length >= 4 ? 'collect' : 'impactWood');
    }

    submittingRef.current = true;
    void (async () => {
      try {
        const fresh = await getMatch(id);
        if (!fresh) return;
        const parsed = readOnlineState(fresh, claimFirstPlayer);
        const stale =
          parsed.lobby.phase !== 'running' ||
          parsed.game.turn !== myDisc ||
          parsed.game.moves !== baseMoves ||
          parsed.game.board[y][x] !== null;
        if (stale) {
          applyMatch(fresh);
          setNotice('The board changed — please try again.');
          return;
        }
        const winnerUserId =
          nextWinner && nextWinner !== 'draw'
            ? nextWinner === parsed.lobby.hostColor
              ? fresh.hostUserId
              : fresh.guestUserId
            : nextWinner === 'draw'
              ? null
              : undefined;
        await updateMatchState(id, {
          state: { ...fresh.state, lobby: nextLobby, game: played.state },
          status: nextWinner ? 'finished' : 'playing',
          winnerUserId,
          turnUserId: nextWinner
            ? null
            : played.state.turn === parsed.lobby.hostColor
              ? fresh.hostUserId
              : fresh.guestUserId,
        });
      } finally {
        submittingRef.current = false;
      }
    })();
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
  const opponentUserId = matchRow && role ? (role === 'host' ? matchRow.guestUserId : matchRow.hostUserId) : null;
  const isMyTurn = Boolean(running && myDisc && game.turn === myDisc && !over);

  const lobbyStatus = !matchId
    ? 'Share the invite link to open the lobby.'
    : !matchRow?.guestUsername
      ? 'Waiting for the opponent to join the lobby…'
      : lobby?.phase === 'running'
        ? 'Match in progress.'
        : 'Both players press Ready — the shared board starts together.';

  let statusTitle = '1v1 Online';
  let statusDetail = 'Create an invite link, or open one, to play on one shared board.';
  if (joinError) {
    statusTitle = 'Match unavailable';
    statusDetail = joinError;
  } else if (over && lobby?.result) {
    statusTitle =
      lobby.result.winner === 'draw'
        ? 'Draw'
        : lobby.result.winner === role
          ? 'You win!'
          : `${opponentName ?? 'Opponent'} wins`;
    statusDetail = `Black ${lobby.result.blackScore} — ${lobby.result.whiteScore} White · ${lobby.result.reason.replace('-', ' ')}.`;
  } else if (running) {
    statusTitle = isMyTurn ? `Your turn · ${discName(myDisc as Disc)}` : `${opponentName ?? 'Opponent'}'s turn`;
    statusDetail = isMyTurn
      ? `${legalMoves(game.board, myDisc as Disc).length} legal moves.`
      : `Waiting for ${opponentName ?? 'your opponent'} (${discName(game.turn)})…`;
  } else if (matchId && lobby) {
    statusTitle = 'Lobby';
    statusDetail = lobbyStatus;
  }

  const initialState = {
    lobby: createLobby(claimFirstPlayer, getAuthUsername() ?? 'unknown'),
    game: createGameState(defaultRules(), 1, null),
  };

  return (
    <div className="othelo-root">
      <aside className="othelo-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} disabled={Boolean(running)} />
        <div className="othelo-mode-group">
          <button
            type="button"
            className={`btn ${versusKind === 'online' ? 'btn-primary' : ''}`}
            disabled={Boolean(running)}
            onClick={() => onVersusKindChange('online')}
          >
            1v1 Online
          </button>
          <button
            type="button"
            className={`btn ${versusKind === 'local' ? 'btn-primary' : ''}`}
            disabled={Boolean(running)}
            onClick={() => onVersusKindChange('local')}
          >
            1v1 Local
          </button>
        </div>

        {role !== 'guest' && (
          <InvitePanel
            gameId="othelo"
            initialState={initialState as unknown as Record<string, unknown>}
            onMatchCreated={(id) => {
              matchIdRef.current = id;
              roleRef.current = 'host';
              setMatchId(id);
              setRole('host');
              setJoinError(null);
            }}
          />
        )}

        {matchId && lobby && (
          <div className="othelo-panel">
            <div className="othelo-player-row">
              <span>
                {myName} (you · {myDisc ? discName(myDisc) : '—'})
              </span>
              <span className={myReady ? 'othelo-ready-yes' : ''}>{myReady ? '✓ Ready' : '…'}</span>
            </div>
            <div className="othelo-player-row">
              <span>
                <ChatTrigger username={opponentName} userId={opponentUserId}>
                  {opponentName ?? 'Opponent (waiting…)'}
                </ChatTrigger>
                {opponentName && myDisc ? ` · ${discName(otherDisc(myDisc))}` : ''}
              </span>
              <span className={opponentReady ? 'othelo-ready-yes' : ''}>{opponentReady ? '✓ Ready' : '…'}</span>
            </div>
            <p className="othelo-detail">
              Round {lobby.round} · Host plays {discName(lobby.hostColor)} first this round
              {lobby.hostColor === 'B' ? ' (Black moves first)' : ''}.
            </p>
            <RulesPills
              rules={rulesPick}
              disabled={role !== 'host' || lobby.phase !== 'lobby'}
              onChange={setRules}
            />
            <button
              type="button"
              className={`btn ${myReady ? 'btn-primary' : ''}`}
              disabled={!matchId || lobby.phase !== 'lobby' || myReady}
              onClick={() => void setReady()}
            >
              {myReady ? 'Ready ✓' : 'Ready'}
            </button>
            <p className="othelo-detail">{lobbyStatus}</p>
          </div>
        )}

        <div className="othelo-panel">
          <span className="othelo-stat-label">1v1 · Shared Board</span>
          <span className="othelo-stat-value">{statusTitle}</span>
          <p className="othelo-detail">{statusDetail}</p>
          {rules.clockMode !== 'off' && (
            <p className="othelo-detail">
              ⏱ Black {formatClock(displayClock.B)} · White {formatClock(displayClock.W)}
            </p>
          )}
          {notice && (
            <p className="othelo-notice" role="alert">
              {notice}
            </p>
          )}
          <div className="othelo-actions">
            {running && (
              <button type="button" className="btn" onClick={() => void resign()}>
                🏳 Resign
              </button>
            )}
            {over && (
              <button type="button" className="btn btn-primary" onClick={() => void backToLobby()}>
                Return to lobby
              </button>
            )}
          </div>
          {over && <p className="othelo-detail">Next round the colors swap — the other player starts.</p>}
        </div>
      </aside>
      <div className="othelo-play">
        <BalanceBar board={game.board} />
        <div className="othelo-board-wrap">
          <OthelloBoardCanvas
            board={game.board}
            turn={game.turn}
            interactiveDisc={isMyTurn ? myDisc : null}
            hints={rules.hints}
            lastMove={game.lastMove}
            flipAnim={flipAnim}
            disabled={!isMyTurn}
            onCell={handleCell}
          />
        </div>
        {over && (
          <div className="othelo-result">
            <strong>{statusTitle}</strong>
            <MomentumSparkline diffHistory={game.diffHistory} />
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

let nextOnlineFirstPlayer: Disc = 'B';
let hasMountedOthello = false;

function advanceOnlineFirstPlayer(current: Disc): Disc {
  nextOnlineFirstPlayer = otherDisc(current);
  return nextOnlineFirstPlayer;
}

export default function Othello({ onScoreChange, onHighScoreChange, onExtraStatsChange }: GameComponentProps) {
  const [mode, setMode] = useState<UiMode>(() => {
    const { matchId, mode: urlMode } = parseMatchParams();
    return matchId && urlMode === 'online' ? '1v1' : 'solo';
  });
  const [versusKind, setVersusKind] = useState<VersusKind>('online');
  const [firstPlayer, setFirstPlayer] = useState<Disc>(() => nextOnlineFirstPlayer);
  const starterSettledRef = useRef(false);

  useLayoutEffect(() => {
    if (starterSettledRef.current) return;
    starterSettledRef.current = true;
    if (!hasMountedOthello) {
      hasMountedOthello = true;
      return;
    }
    setFirstPlayer((current) => advanceOnlineFirstPlayer(current));
  }, []);

  const handleModeChange = (next: UiMode) => {
    setMode(next);
    playSfx('switch');
  };

  const handleVersusKindChange = (kind: VersusKind) => {
    setVersusKind(kind);
    setMode('1v1');
    playSfx('switch');
  };

  if (mode === 'solo') {
    return (
      <SoloGame
        mode={mode}
        versusKind={versusKind}
        onModeChange={handleModeChange}
        onVersusKindChange={handleVersusKindChange}
        onScoreChange={onScoreChange}
        onHighScoreChange={onHighScoreChange}
        onExtraStatsChange={onExtraStatsChange}
      />
    );
  }

  if (versusKind === 'local') {
    return (
      <LocalGame
        mode={mode}
        versusKind={versusKind}
        onModeChange={handleModeChange}
        onVersusKindChange={handleVersusKindChange}
        onScoreChange={onScoreChange}
        onExtraStatsChange={onExtraStatsChange}
      />
    );
  }

  return (
    <OnlineGame
      key={`online-${firstPlayer}`}
      claimFirstPlayer={firstPlayer}
      mode={mode}
      versusKind={versusKind}
      onModeChange={handleModeChange}
      onVersusKindChange={handleVersusKindChange}
      onScoreChange={onScoreChange}
      onHighScoreChange={onHighScoreChange}
      onExtraStatsChange={onExtraStatsChange}
    />
  );
}
