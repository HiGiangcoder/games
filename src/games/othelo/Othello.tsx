import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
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

type Cell = null | 'X' | 'O';

interface OthelloGame {
  board: Cell[][];
  status: 'playing' | 'over';
  winner: 'X' | 'O' | null;
}

interface SoloProps {
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
}

const SIZE = 8;
const DIRECTIONS: [number, number][] = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

function emptyBoard(): Cell[][] {
  return Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null));
}

function initialBoard(): Cell[][] {
  const b = emptyBoard();
  b[3][3] = 'X';
  b[3][4] = 'O';
  b[4][3] = 'O';
  b[4][4] = 'X';
  return b;
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
}

function getFlips(board: Cell[][], x: number, y: number, mark: 'X' | 'O'): Point[] | null {
  const flips: Point[] = [];
  const opponent: 'X' | 'O' = mark === 'X' ? 'O' : 'X';
  for (const [dx, dy] of DIRECTIONS) {
    const line: Point[] = [];
    let cx = x + dx;
    let cy = y + dy;
    while (inBounds(cx, cy) && board[cy][cx] === opponent) {
      line.push({ x: cx, y: cy });
      cx += dx;
      cy += dy;
    }
    if (line.length > 0 && inBounds(cx, cy) && board[cy][cx] === mark) {
      flips.push(...line);
    }
  }
  return flips.length > 0 ? flips : null;
}

interface Point {
  x: number;
  y: number;
}

function countDiscs(board: Cell[][]): number {
  let n = 0;
  for (const row of board) for (const c of row) if (c) n++;
  return n;
}

function hasValidMove(board: Cell[][], mark: 'X' | 'O'): boolean {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (board[y][x]) continue;
      if (getFlips(board, x, y, mark)) return true;
    }
  }
  return false;
}

function applyMove(board: Cell[][], x: number, y: number, mark: 'X' | 'O'): Cell[][] {
  const next = board.map((row) => [...row]);
  next[y][x] = mark;
  const flips = getFlips(board, x, y, mark);
  if (flips) {
    for (const p of flips) next[p.y][p.x] = mark;
  }
  return next;
}

function findAnyMove(board: Cell[][], mark: 'X' | 'O'): Point | null {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (board[y][x]) continue;
      if (getFlips(board, x, y, mark)) return { x, y };
    }
  }
  return null;
}

function checkEnd(board: Cell[][]): OthelloGame {
  let xCount = 0;
  for (const row of board) for (const c of row) if (c === 'X') xCount++;
  if (xCount >= SIZE * SIZE) return { board, status: 'over', winner: 'X' };
  if (!hasValidMove(board, 'X')) return { board, status: 'over', winner: 'O' };
  if (!hasValidMove(board, 'O')) return { board, status: 'over', winner: 'X' };
  return { board, status: 'playing', winner: null };
}

function countMark(board: Cell[][], mark: 'X' | 'O'): number {
  let n = 0;
  for (const row of board) for (const c of row) if (c === mark) n++;
  return n;
}

function isCellArray(value: unknown): value is Cell[][] {
  return (
    Array.isArray(value) &&
    value.length === SIZE &&
    value.every((row) => Array.isArray(row) && row.length === SIZE)
  );
}

interface OnlineState {
  board: Cell[][];
  turn: 'X' | 'O';
  status: 'playing' | 'over';
  winner: 'X' | 'O' | null;
  moves: number;
}

function readOnlineState(match: MatchRow | null): OnlineState {
  const raw = match?.state ?? {};
  const board = isCellArray(raw.board) ? raw.board : initialBoard();
  return {
    board,
    turn: raw.turn === 'O' ? 'O' : 'X',
    status: raw.status === 'over' ? 'over' : 'playing',
    winner: raw.winner === 'X' || raw.winner === 'O' ? raw.winner : null,
    moves: typeof raw.moves === 'number' ? raw.moves : 0,
  };
}

function initialOnlineState(): OnlineState {
  return { board: initialBoard(), turn: 'X', status: 'playing', winner: null, moves: 0 };
}

function OthelloOnline({
  match,
  myMark,
  onScoreChange,
}: {
  match: MatchRow;
  myMark: 'X' | 'O';
  onScoreChange?: (score: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const state = readOnlineState(match);
  const isMyTurn = state.status === 'playing' && state.turn === myMark;
  const opponentName = myMark === 'X' ? (match.guestUsername ?? 'unknown') : match.hostUsername;
  const opponentUserId = myMark === 'X' ? match.guestUserId : match.hostUserId;
  const myName = myMark === 'X' ? match.hostUsername : (match.guestUsername ?? 'unknown');
  const waitingForGuest = match.status === 'waiting';

  useEffect(() => {
    const discs = countMark(state.board, myMark);
    const bonus = state.status === 'over' && state.winner === myMark ? 100 : 0;
    onScoreChange?.(discs + bonus);
  }, [state.board, state.status, state.winner, myMark, onScoreChange]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const displaySize = canvas.clientWidth || 200;
    const target = Math.round(displaySize * dpr);
    if (canvas.width !== target || canvas.height !== target) {
      canvas.width = target;
      canvas.height = target;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, displaySize, displaySize);
    const cell = displaySize / SIZE;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const v = state.board[y][x];
        let fill = '#0f172a';
        if (v === 'X') fill = '#38bdf8';
        else if (v === 'O') fill = '#f87171';
        else if (isMyTurn && getFlips(state.board, x, y, myMark)) fill = '#123524';
        ctx.fillStyle = fill;
        ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
      }
    }
  }, [state.board, isMyTurn, myMark]);

  useEffect(() => {
    draw();
  }, [draw]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (waitingForGuest || !isMyTurn) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    if (state.board[y][x]) return;
    if (!getFlips(state.board, x, y, myMark)) return;

    let nextBoard = applyMove(state.board, x, y, myMark);
    const opponent: 'X' | 'O' = myMark === 'X' ? 'O' : 'X';
    let nextTurn: 'X' | 'O' = opponent;
    let status: 'playing' | 'over' = 'playing';
    let winner: 'X' | 'O' | null = null;

    const afterMove = checkEnd(nextBoard);
    if (afterMove.status === 'over') {
      status = 'over';
      winner = afterMove.winner;
    } else if (!hasValidMove(nextBoard, opponent)) {
      // Opponent must pass; I move again.
      nextTurn = myMark;
      const again = checkEnd(nextBoard);
      if (again.status === 'over') {
        status = 'over';
        winner = again.winner;
      }
    }
    nextBoard = nextBoard;
    playSfx(status === 'over' ? 'win' : 'select');
    void updateMatchState(match.id, {
      status: status === 'over' ? 'finished' : 'playing',
      winnerUserId:
        status === 'over'
          ? winner === 'X'
            ? match.hostUserId
            : match.guestUserId
          : undefined,
      turnUserId: nextTurn === 'X' ? match.hostUserId : match.guestUserId,
      state: {
        board: nextBoard,
        turn: nextTurn,
        status,
        winner,
        moves: state.moves + 1,
        lastMove: { x, y, by: myMark },
      },
    });
  };

  const myCount = countMark(state.board, myMark);
  const oppCount = countMark(state.board, myMark === 'X' ? 'O' : 'X');

  return (
    <div className="othelo-solo">
      <p className="othelo-online-status" role="status">
        {waitingForGuest && `Waiting for ${opponentName} to join via your invite link…`}
        {!waitingForGuest && state.status === 'over' &&
          (state.winner === myMark ? `You win ${myCount}–${oppCount}!` : state.winner ? `You lose ${myCount}–${oppCount}.` : `Draw ${myCount}–${oppCount}.`)}
        {!waitingForGuest && state.status === 'playing' &&
          (isMyTurn ? `Your turn, ${myName} (${myMark})` : `${opponentName}'s turn (${myMark === 'X' ? 'O' : 'X'})`)}
      </p>
      <canvas ref={canvasRef} className="othelo-canvas" onClick={handleClick} aria-label="Othello online board" />
      <p className="othelo-online-score">
        {myName}: {myCount} ·{' '}
        <ChatTrigger username={opponentName} userId={opponentUserId}>
          {opponentName}
        </ChatTrigger>
        : {oppCount}
      </p>
    </div>
  );
}

function OthelloSolo({ onScoreChange, onHighScoreChange }: SoloProps) {
  const storage = createGameStorage('othelo');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [game, setGame] = useState<OthelloGame>(() => ({ board: initialBoard(), status: 'playing', winner: null }));

  const derivedScore = useCallback((): number => {
    const s = countDiscs(game.board) + (game.status === 'over' && game.winner === 'X' ? 100 : 0);
    return s;
  }, [game]);

  useEffect(() => {
    const s = derivedScore();
    onScoreChange?.(s);
    if (storage.saveHighScore(s) && s > 0) {
      onHighScoreChange?.(s);
    }
  }, [derivedScore, onScoreChange, onHighScoreChange, storage]);

  const cellClick = (x: number, y: number) => {
    if (game.status !== 'playing') return;
    if (game.board[y][x]) return;
    if (!getFlips(game.board, x, y, 'X')) return;
    let next = applyMove(game.board, x, y, 'X');
    // AI responds (O)
    const aiMove = findAnyMove(next, 'O');
    if (!aiMove) {
      const end = checkEnd(next);
      setGame(end);
      playSfx('win');
      return;
    }
    next = applyMove(next, aiMove.x, aiMove.y, 'O');
    const end = checkEnd(next);
    if (end.status === 'over') {
      setGame(end);
      playSfx('win');
    } else {
      setGame({ board: next, status: 'playing', winner: null });
    }
  };

  // draw
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const displaySize = canvas.clientWidth || 200;
    const target = Math.round(displaySize * dpr);
    if (canvas.width !== target || canvas.height !== target) {
      canvas.width = target;
      canvas.height = target;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, displaySize, displaySize);
    const cell = displaySize / SIZE;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const v = game.board[y][x];
        if (v === 'X') {
          ctx.fillStyle = '#38bdf8';
        } else if (v === 'O') {
          ctx.fillStyle = '#f87171';
        } else {
          ctx.fillStyle = '#0f172a';
        }
        ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
      }
    }
  }, [game]);

  useEffect(() => {
    draw();
  }, [draw, game]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    cellClick(x, y);
  };

  return (
    <div className="othelo-solo">
      <canvas ref={canvasRef} className="othelo-canvas" onClick={handleClick} aria-label="Othello board" />
    </div>
  );
}

function OthelloMatchHost({ onScoreChange, onHighScoreChange }: SoloProps) {
  const { matchId, mode: urlMode } = parseMatchParams();
  const [match, setMatch] = useState<MatchRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [myMark, setMyMark] = useState<'X' | 'O'>('X');

  useEffect(() => {
    if (!matchId || urlMode !== 'online') return;
    let cancelled = false;
    void (async () => {
      const myId = await resolveUserId();
      let current = await getMatch(matchId);
      if (!current) {
        if (!cancelled) setError('This match link is invalid or expired. Create a new invite from the 1v1 panel below.');
        return;
      }
      const guestName = getAuthUsername() ?? 'unknown';
      const isHost = myId != null && current.hostUserId === myId
        ? true
        : current.hostUserId == null && !current.guestUsername && current.hostUsername !== 'unknown' && current.hostUsername === guestName;
      if (!isHost && !current.guestUsername) {
        current = (await joinMatch(matchId, guestName)) ?? current;
      }
      if (cancelled) return;
      setMatch(current);
      setMyMark(isHost ? 'X' : 'O');
      const unsubscribe = subscribeToMatch(matchId, (next) => {
        if (!cancelled) setMatch(next);
      });
      return () => unsubscribe();
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId, urlMode]);

  if (!matchId || urlMode !== 'online') {
    return (
      <>
        <InvitePanel gameId="othelo" initialState={initialOnlineState() as unknown as Record<string, unknown>} />
        <div className="othelo-dual">
          <OthelloSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
          <OthelloSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
        </div>
      </>
    );
  }

  if (error) {
    return (
      <div className="othelo-solo">
        <p className="othelo-online-status" role="alert">{error}</p>
        <InvitePanel gameId="othelo" />
      </div>
    );
  }

  if (!match) {
    return <p className="othelo-online-status">Joining match…</p>;
  }

  return <OthelloOnline match={match} myMark={myMark} onScoreChange={onScoreChange} />;
}

export default function Othello({ onScoreChange, onHighScoreChange }: GameComponentProps) {
  const [mode, setMode] = useState<'solo' | '1v1'>('solo');
  const { matchId, mode: urlMode } = parseMatchParams();
  const isOnlineLink = Boolean(matchId && urlMode === 'online');
  useEffect(() => {
    if (isOnlineLink) setMode('1v1');
  }, [isOnlineLink]);
  return (
    <div className="othelo-root">
      <div className="othelo-mode-bar">
        <button type="button" className={`btn ${mode === 'solo' ? 'btn-primary' : ''}`} onClick={() => setMode('solo')}>Solo</button>
        <button type="button" className={`btn ${mode === '1v1' ? 'btn-primary' : ''}`} onClick={() => setMode('1v1')}>1v1</button>
      </div>
      {mode === 'solo' ? (
        <OthelloSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
      ) : (
        <OthelloMatchHost onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
      )}
    </div>
  );
}
