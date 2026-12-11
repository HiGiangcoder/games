import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { playSfx } from '@/lib/audioAssets';
import { getAuthUsername } from '@/lib/auth';
import { getMatch, joinMatch, parseMatchParams } from '@/lib/multiplayer';
import { InvitePanel } from '@/components/InvitePanel';
import './Battleship.css';

const SIZE = 8;
const SHIP_LENGTHS = [4, 3, 3, 2, 2];

interface Ship {
  cells: string[];
}

interface SoloProps {
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function placeFleet(): Ship[] {
  const occupied = new Set<string>();
  const ships: Ship[] = [];
  for (const length of SHIP_LENGTHS) {
    let placed = false;
    let guard = 0;
    while (!placed && guard < 200) {
      guard++;
      const horizontal = Math.random() < 0.5;
      const maxX = horizontal ? SIZE - length : SIZE - 1;
      const maxY = horizontal ? SIZE - 1 : SIZE - length;
      const sx = Math.floor(Math.random() * (maxX + 1));
      const sy = Math.floor(Math.random() * (maxY + 1));
      const cells: string[] = [];
      for (let i = 0; i < length; i++) {
        cells.push(keyOf(horizontal ? sx + i : sx, horizontal ? sy : sy + i));
      }
      if (cells.some((c) => occupied.has(c))) continue;
      cells.forEach((c) => occupied.add(c));
      ships.push({ cells });
      placed = true;
    }
  }
  return ships;
}

function BattleshipSolo({ onScoreChange, onHighScoreChange }: SoloProps) {
  const storage = createGameStorage('battleship');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ships] = useState<Ship[]>(placeFleet);
  const [shots, setShots] = useState<Set<string>>(new Set());
  const [hits, setHits] = useState<Set<string>>(new Set());
  const [won, setWon] = useState(false);

  const totalShipCells = ships.reduce((sum, s) => sum + s.cells.length, 0);

  useEffect(() => {
    const score = hits.size * 10 + (won ? 500 : 0);
    onScoreChange?.(score);
    if (storage.saveHighScore(score) && score > 0) {
      onHighScoreChange?.(score);
    }
  }, [hits, won, onScoreChange, onHighScoreChange, storage]);

  const handleFire = (x: number, y: number) => {
    if (won) return;
    const k = keyOf(x, y);
    if (shots.has(k)) return;
    const nextShots = new Set(shots);
    nextShots.add(k);
    setShots(nextShots);
    const isHit = ships.some((s) => s.cells.includes(k));
    if (isHit) {
      const nextHits = new Set(hits);
      nextHits.add(k);
      setHits(nextHits);
      playSfx('impactMetal');
      if (nextHits.size >= totalShipCells) {
        setWon(true);
        playSfx('win');
      }
    } else {
      playSfx('miss');
    }
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const displaySize = canvas.clientWidth || 240;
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
        const k = keyOf(x, y);
        if (hits.has(k)) ctx.fillStyle = '#ef4444';
        else if (shots.has(k)) ctx.fillStyle = '#94a3b8';
        else ctx.fillStyle = '#0f172a';
        ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
      }
    }
  }, [hits, shots]);

  useEffect(() => {
    draw();
  }, [draw, hits, shots]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    handleFire(x, y);
  };

  return (
    <div className="battleship-solo">
      <canvas ref={canvasRef} className="battleship-canvas" onClick={handleClick} aria-label="Battleship board" />
      <p className="battleship-hint">
        {won ? 'Fleet sunk! You win.' : 'Click a cell to fire at the hidden fleet.'}
      </p>
    </div>
  );
}

export default function Battleship({ onScoreChange, onHighScoreChange }: GameComponentProps) {
  const [mode, setMode] = useState<'solo' | '1v1'>('solo');
  const [joinedName, setJoinedName] = useState<string | null>(null);

  useEffect(() => {
    const { matchId, mode: urlMode } = parseMatchParams();
    if (matchId && urlMode === 'online') {
      setMode('1v1');
      void (async () => {
        const existing = await getMatch(matchId);
        if (!existing) return;
        const guestName = getAuthUsername() ?? 'unknown';
        if (!existing.guestUsername) {
          await joinMatch(matchId, guestName);
        }
        setJoinedName(existing.guestUsername ?? guestName);
      })();
    }
  }, []);

  return (
    <div className="battleship-root">
      <div className="battleship-mode-bar">
        <button type="button" className={`btn ${mode === 'solo' ? 'btn-primary' : ''}`} onClick={() => setMode('solo')}>Solo</button>
        <button type="button" className={`btn ${mode === '1v1' ? 'btn-primary' : ''}`} onClick={() => setMode('1v1')}>1v1</button>
      </div>
      {mode === 'solo' ? (
        <BattleshipSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
      ) : (
        <>
          <InvitePanel gameId="battleship" />
          {joinedName && (
            <p className="battleship-hint">Joined match as guest: {joinedName}. Online Battleship sync is coming in the next multiplayer pass — use Solo boards for local practice meanwhile.</p>
          )}
          <div className="battleship-dual">
            <BattleshipSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
            <BattleshipSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
          </div>
        </>
      )}
    </div>
  );
}
