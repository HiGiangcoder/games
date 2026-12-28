import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { GameHud } from '@/components/GameHud';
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
import './Battleship.css';

type ShipId = 'CAR' | 'BAT' | 'CRU' | 'SUB' | 'DES';
type Role = 'host' | 'guest';
type UiMode = 'solo' | '1v1';
type GridSize = 8 | 10;
type FleetMode = 'classic' | 'custom-8way';
type FiringMode = 'classic' | 'hit-streak' | 'salvo';
type AiLevel = 'easy' | 'normal' | 'hard';
type Phase = 'setup' | 'battle' | 'done';

interface Point {
  x: number;
  y: number;
}

interface PlacedShip {
  id: ShipId;
  length: number;
  cells: Point[];
}

interface BattleshipRules {
  gridSize: GridSize;
  fleetMode: FleetMode;
  firingMode: FiringMode;
  noTouchBuffer: boolean;
  setupTimerSec: 0 | 60 | 90;
  turnTimerSec: 0 | 15 | 30;
}

interface ShotRecord {
  x: number;
  y: number;
  by: Role;
  result: 'miss' | 'hit' | 'sunk';
  sunkShip?: PlacedShip;
  turnIndex: number;
}

interface LobbyState {
  owner: string;
  phase: 'lobby' | 'setup' | 'battle' | 'done';
  round: number;
  firstPlayer: Role;
  ready: { host: boolean; guest: boolean };
  setupLocked: { host: boolean; guest: boolean };
  startedAt: number | null;
  setupStartedAt: number | null;
  turnStartedAt: number | null;
  rules: BattleshipRules;
  result: {
    winner: Role;
    reason: 'sunk-all' | 'resign' | 'forfeit';
  } | null;
}

interface BattleState {
  turn: Role;
  shots: ShotRecord[];
  /** Remaining salvo pins for the current shooter (local to that client). */
  sunkCounts: { host: number; guest: number };
  turnIndex: number;
}

interface CommitState {
  hostCommitHash: string | null;
  guestCommitHash: string | null;
  hostFleetReveal?: PlacedShip[];
  guestFleetReveal?: PlacedShip[];
  hostSalt?: string;
  guestSalt?: string;
}

interface OnlineState {
  lobby: LobbyState;
  battle: BattleState;
  commits: CommitState;
  pendingShot: { x: number; y: number; by: Role; turnIndex: number } | null;
  pendingSalvo: { cells: Point[]; by: Role; turnIndex: number } | null;
}

const SHIP_DEFS: { id: ShipId; name: string; length: number; color: string }[] = [
  { id: 'CAR', name: 'Carrier', length: 5, color: '#38bdf8' },
  { id: 'BAT', name: 'Battleship', length: 4, color: '#34d399' },
  { id: 'CRU', name: 'Cruiser', length: 3, color: '#a78bfa' },
  { id: 'SUB', name: 'Submarine', length: 3, color: '#fbbf24' },
  { id: 'DES', name: 'Destroyer', length: 2, color: '#fb7185' },
];

const SHIP_BY_ID: Record<ShipId, (typeof SHIP_DEFS)[number]> = Object.fromEntries(
  SHIP_DEFS.map((ship) => [ship.id, ship]),
) as Record<ShipId, (typeof SHIP_DEFS)[number]>;

const TOTAL_HP = SHIP_DEFS.reduce((sum, ship) => sum + ship.length, 0);

const storage = createGameStorage('battleship');

function defaultRules(): BattleshipRules {
  return {
    gridSize: 10,
    fleetMode: 'classic',
    // Rule: a hit (or sinking a ship) keeps the turn — shoot again, repeatedly,
    // until you miss. Only a miss passes the turn to the opponent.
    firingMode: 'hit-streak',
    noTouchBuffer: false,
    setupTimerSec: 90,
    turnTimerSec: 30,
  };
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function parseKey(key: string): Point {
  const comma = key.indexOf(',');
  return { x: Number(key.slice(0, comma)), y: Number(key.slice(comma + 1)) };
}

function inBounds(x: number, y: number, size: GridSize): boolean {
  return x >= 0 && x < size && y >= 0 && y < size;
}

function otherRole(role: Role): Role {
  return role === 'host' ? 'guest' : 'host';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPoint(value: unknown, size: GridSize): Point | null {
  if (!isRecord(value)) return null;
  const { x, y } = value;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !inBounds(x, y, size)
  ) {
    return null;
  }
  return { x, y };
}

function toShipId(value: unknown): ShipId | null {
  return value === 'CAR' || value === 'BAT' || value === 'CRU' || value === 'SUB' || value === 'DES'
    ? value
    : null;
}

function toPlacedShip(value: unknown, size: GridSize): PlacedShip | null {
  if (!isRecord(value)) return null;
  const id = toShipId(value.id);
  if (!id || !Array.isArray(value.cells)) return null;
  const cells: Point[] = [];
  const seen = new Set<string>();
  for (const entry of value.cells) {
    const point = toPoint(entry, size);
    if (!point) return null;
    const key = keyOf(point.x, point.y);
    if (seen.has(key)) return null;
    seen.add(key);
    cells.push(point);
  }
  const def = SHIP_BY_ID[id];
  if (cells.length !== def.length) return null;
  return { id, length: def.length, cells };
}

function parseFleet(raw: unknown, size: GridSize): PlacedShip[] | null {
  if (!Array.isArray(raw)) return null;
  const ships: PlacedShip[] = [];
  const seenIds = new Set<ShipId>();
  for (const entry of raw) {
    const ship = toPlacedShip(entry, size);
    if (!ship || seenIds.has(ship.id)) return null;
    seenIds.add(ship.id);
    ships.push(ship);
  }
  return ships.length === SHIP_DEFS.length ? ships : null;
}

function isEditableFocused(): boolean {
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    (active as HTMLElement).isContentEditable
  );
}

function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fleet validation / generation
// ---------------------------------------------------------------------------

function isConnected8Way(cells: Point[]): boolean {
  if (cells.length <= 1) return true;
  const cellSet = new Set(cells.map((c) => keyOf(c.x, c.y)));
  const visited = new Set<string>([keyOf(cells[0].x, cells[0].y)]);
  const queue: Point[] = [cells[0]];
  while (queue.length > 0) {
    const cur = queue.shift() as Point;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nk = keyOf(cur.x + dx, cur.y + dy);
        if (cellSet.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          queue.push({ x: nx, y: ny });
        }
      }
    }
  }
  return visited.size === cells.length;
}

function isClassicShip(cells: Point[]): boolean {
  if (cells.length <= 1) return true;
  const sameY = cells.every((c) => c.y === cells[0].y);
  const sameX = cells.every((c) => c.x === cells[0].x);
  if (!sameY && !sameX) return false;
  const axis = (sameY ? cells.map((c) => c.x) : cells.map((c) => c.y)).sort((a, b) => a - b);
  for (let i = 1; i < axis.length; i++) {
    if (axis[i] !== axis[i - 1] + 1) return false;
  }
  return true;
}

function shipsTouch(a: PlacedShip, b: PlacedShip): boolean {
  for (const ca of a.cells) {
    for (const cb of b.cells) {
      if (Math.max(Math.abs(ca.x - cb.x), Math.abs(ca.y - cb.y)) <= 1) return true;
    }
  }
  return false;
}

function validateFleet(
  ships: PlacedShip[],
  rules: BattleshipRules,
  partial = false,
): { valid: boolean; complete: boolean; reason: string | null } {
  const size = rules.gridSize;
  const occupied = new Set<string>();
  const seenIds = new Set<ShipId>();

  for (const ship of ships) {
    const def = SHIP_BY_ID[ship.id];
    if (!def) return { valid: false, complete: false, reason: 'Unknown ship.' };
    if (seenIds.has(ship.id)) return { valid: false, complete: false, reason: 'Duplicate ship.' };
    seenIds.add(ship.id);
    if (ship.cells.length > def.length) {
      return { valid: false, complete: false, reason: `${def.name} needs exactly ${def.length} cells.` };
    }
    for (const cell of ship.cells) {
      if (!inBounds(cell.x, cell.y, size)) {
        return { valid: false, complete: false, reason: `${def.name} is off the board.` };
      }
      const key = keyOf(cell.x, cell.y);
      if (occupied.has(key)) return { valid: false, complete: false, reason: 'Ships overlap.' };
      occupied.add(key);
    }
    if (rules.fleetMode === 'classic') {
      if (!isClassicShip(ship.cells)) {
        return { valid: false, complete: false, reason: `${def.name} must be a straight line in Classic mode.` };
      }
    } else if (!isConnected8Way(ship.cells)) {
      return { valid: false, complete: false, reason: `${def.name} cells must touch (even diagonally).` };
    }
  }

  if (rules.noTouchBuffer) {
    for (let i = 0; i < ships.length; i++) {
      for (let j = i + 1; j < ships.length; j++) {
        if (shipsTouch(ships[i], ships[j])) {
          return { valid: false, complete: false, reason: 'No-Touch: ships need a one-cell water gap.' };
        }
      }
    }
  }

  const complete = ships.length === SHIP_DEFS.length && ships.every((s) => s.cells.length === SHIP_BY_ID[s.id].length);
  if (!partial && !complete) return { valid: false, complete: false, reason: 'Fleet is incomplete.' };
  return { valid: complete || partial, complete, reason: complete ? null : 'Fleet is incomplete.' };
}

function randomClassicShip(
  def: (typeof SHIP_DEFS)[number],
  size: GridSize,
  occupied: Set<string>,
  fleet: PlacedShip[],
  rules: BattleshipRules,
): PlacedShip | null {
  for (let attempt = 0; attempt < 400; attempt++) {
    const horizontal = Math.random() < 0.5;
    const maxX = horizontal ? size - def.length : size - 1;
    const maxY = horizontal ? size - 1 : size - def.length;
    const sx = Math.floor(Math.random() * (maxX + 1));
    const sy = Math.floor(Math.random() * (maxY + 1));
    const cells: Point[] = [];
    for (let i = 0; i < def.length; i++) {
      cells.push({ x: horizontal ? sx + i : sx, y: horizontal ? sy : sy + i });
    }
    const candidate: PlacedShip = { id: def.id, length: def.length, cells };
    if (cells.some((c) => occupied.has(keyOf(c.x, c.y)))) continue;
    if (rules.noTouchBuffer && fleet.some((ship) => shipsTouch(ship, candidate))) continue;
    cells.forEach((c) => occupied.add(keyOf(c.x, c.y)));
    return candidate;
  }
  return null;
}

function randomCustomShip(
  def: (typeof SHIP_DEFS)[number],
  size: GridSize,
  occupied: Set<string>,
  fleet: PlacedShip[],
  rules: BattleshipRules,
): PlacedShip | null {
  for (let attempt = 0; attempt < 500; attempt++) {
    const cells: Point[] = [{ x: Math.floor(Math.random() * size), y: Math.floor(Math.random() * size) }];
    const taken = new Set<string>([keyOf(cells[0].x, cells[0].y)]);
    const blocked = new Set(occupied);
    if (rules.noTouchBuffer) {
      for (const ship of fleet) {
        for (const cell of ship.cells) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cell.x + dx;
              const ny = cell.y + dy;
              if (inBounds(nx, ny, size)) blocked.add(keyOf(nx, ny));
            }
          }
        }
      }
    }
    if (blocked.has(keyOf(cells[0].x, cells[0].y))) continue;

    let guard = 0;
    while (cells.length < def.length && guard < 300) {
      guard++;
      const base = cells[Math.floor(Math.random() * cells.length)];
      // Bias toward growth that creates varied silhouettes instead of one blob.
      const dirs = shuffled([
        { x: 1, y: 0 },
        { x: -1, y: 0 },
        { x: 0, y: 1 },
        { x: 0, y: -1 },
        { x: 1, y: 1 },
        { x: 1, y: -1 },
        { x: -1, y: 1 },
        { x: -1, y: -1 },
      ]);
      const dir = dirs[0];
      const nx = base.x + dir.x;
      const ny = base.y + dir.y;
      if (!inBounds(nx, ny, size)) continue;
      const key = keyOf(nx, ny);
      if (taken.has(key) || blocked.has(key)) continue;
      taken.add(key);
      cells.push({ x: nx, y: ny });
    }
    if (cells.length !== def.length) continue;
    const candidate: PlacedShip = { id: def.id, length: def.length, cells };
    if (!isConnected8Way(cells)) continue;
    cells.forEach((c) => occupied.add(keyOf(c.x, c.y)));
    return candidate;
  }
  return null;
}

function generateFleet(rules: BattleshipRules, existing: PlacedShip[] = []): PlacedShip[] {
  const fleet = existing
    .filter((ship) => ship.cells.length === SHIP_BY_ID[ship.id].length)
    .map((ship) => ({ id: ship.id, length: ship.length, cells: ship.cells.map((c) => ({ ...c })) }));
  const occupied = new Set<string>();
  for (const ship of fleet) for (const cell of ship.cells) occupied.add(keyOf(cell.x, cell.y));

  for (const def of SHIP_DEFS) {
    if (fleet.some((ship) => ship.id === def.id)) continue;
    let placed: PlacedShip | null = null;
    for (let retry = 0; retry < 30 && !placed; retry++) {
      placed =
        rules.fleetMode === 'classic'
          ? randomClassicShip(def, rules.gridSize, occupied, fleet, rules)
          : randomCustomShip(def, rules.gridSize, occupied, fleet, rules);
    }
    if (!placed) {
      // Last-resort deterministic scan keeps Auto-Place from looping forever.
      outer: for (let y = 0; y < rules.gridSize; y++) {
        for (let x = 0; x < rules.gridSize; x++) {
          const cells: Point[] = [];
          for (let i = 0; i < def.length; i++) {
            const nx = x + i;
            if (nx >= rules.gridSize) break;
            cells.push({ x: nx, y });
          }
          if (cells.length !== def.length) continue;
          const candidate: PlacedShip = { id: def.id, length: def.length, cells };
          if (cells.some((c) => occupied.has(keyOf(c.x, c.y)))) continue;
          if (rules.noTouchBuffer && fleet.some((ship) => shipsTouch(ship, candidate))) continue;
          placed = candidate;
          cells.forEach((c) => occupied.add(keyOf(c.x, c.y)));
          break outer;
        }
      }
    }
    if (placed) fleet.push(placed);
  }
  return fleet;
}

/** Minimum spanning tree over a ship's cells (straight edges preferred). */
function shipSpineEdges(ship: PlacedShip): { a: Point; b: Point }[] {
  const cells = ship.cells;
  if (cells.length <= 1) return [];
  const edges: { a: Point; b: Point; w: number }[] = [];
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const dx = Math.abs(cells[i].x - cells[j].x);
      const dy = Math.abs(cells[i].y - cells[j].y);
      const chebyshev = Math.max(dx, dy);
      if (chebyshev === 1) edges.push({ a: cells[i], b: cells[j], w: dx + dy === 1 ? 1 : 1.4 });
    }
  }
  edges.sort((x, y) => x.w - y.w);
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let current = key;
    while (parent.get(current) && parent.get(current) !== current) {
      current = parent.get(current) as string;
    }
    return current;
  };
  for (const cell of cells) parent.set(keyOf(cell.x, cell.y), keyOf(cell.x, cell.y));
  const chosen: { a: Point; b: Point }[] = [];
  for (const edge of edges) {
    const ra = find(keyOf(edge.a.x, edge.a.y));
    const rb = find(keyOf(edge.b.x, edge.b.y));
    if (ra !== rb) {
      parent.set(ra, rb);
      chosen.push({ a: edge.a, b: edge.b });
      if (chosen.length === cells.length - 1) break;
    }
  }
  return chosen;
}

// ---------------------------------------------------------------------------
// Commit-reveal helpers
// ---------------------------------------------------------------------------

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fleetPayload(fleet: PlacedShip[], salt: string): string {
  const sorted = [...fleet]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((ship) => ({
      id: ship.id,
      cells: ship.cells
        .map((c) => `${c.x},${c.y}`)
        .sort()
        .join(';'),
    }));
  return `${JSON.stringify(sorted)}::${salt}`;
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Rules / lobby parsing
// ---------------------------------------------------------------------------

function parseRules(raw: unknown): BattleshipRules {
  const fallback = defaultRules();
  if (!isRecord(raw)) return fallback;
  return {
    gridSize: raw.gridSize === 8 ? 8 : 10,
    fleetMode: raw.fleetMode === 'custom-8way' ? 'custom-8way' : 'classic',
    firingMode:
      raw.firingMode === 'salvo' || raw.firingMode === 'classic' ? raw.firingMode : 'hit-streak',
    noTouchBuffer: raw.noTouchBuffer === true,
    setupTimerSec: raw.setupTimerSec === 60 || raw.setupTimerSec === 0 ? raw.setupTimerSec : 90,
    turnTimerSec: raw.turnTimerSec === 15 || raw.turnTimerSec === 0 ? raw.turnTimerSec : 30,
  };
}

function createLobby(first: Role, owner: string, rules: BattleshipRules = defaultRules()): LobbyState {
  return {
    owner,
    phase: 'lobby',
    round: 1,
    firstPlayer: first,
    ready: { host: false, guest: false },
    setupLocked: { host: false, guest: false },
    startedAt: null,
    setupStartedAt: null,
    turnStartedAt: null,
    rules,
    result: null,
  };
}

function parseLobby(raw: unknown, fallbackFirst: Role): LobbyState {
  const fallback = createLobby(fallbackFirst, 'unknown');
  if (!isRecord(raw)) return fallback;
  const phase =
    raw.phase === 'setup' || raw.phase === 'battle' || raw.phase === 'done' || raw.phase === 'lobby'
      ? raw.phase
      : 'lobby';
  const readyRaw = isRecord(raw.ready) ? raw.ready : {};
  const lockedRaw = isRecord(raw.setupLocked) ? raw.setupLocked : {};
  let result: LobbyState['result'] = null;
  if (isRecord(raw.result) && (raw.result.winner === 'host' || raw.result.winner === 'guest')) {
    result = {
      winner: raw.result.winner,
      reason:
        raw.result.reason === 'resign' || raw.result.reason === 'forfeit'
          ? raw.result.reason
          : 'sunk-all',
    };
  }
  return {
    owner: typeof raw.owner === 'string' ? raw.owner : fallback.owner,
    phase,
    round: typeof raw.round === 'number' && raw.round >= 1 ? Math.floor(raw.round) : 1,
    firstPlayer: raw.firstPlayer === 'host' || raw.firstPlayer === 'guest' ? raw.firstPlayer : fallbackFirst,
    ready: { host: readyRaw.host === true, guest: readyRaw.guest === true },
    setupLocked: { host: lockedRaw.host === true, guest: lockedRaw.guest === true },
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    setupStartedAt: typeof raw.setupStartedAt === 'number' ? raw.setupStartedAt : null,
    turnStartedAt: typeof raw.turnStartedAt === 'number' ? raw.turnStartedAt : null,
    rules: parseRules(raw.rules),
    result,
  };
}

function parseBattle(raw: unknown, first: Role): BattleState {
  const fallback: BattleState = {
    turn: first,
    shots: [],
    sunkCounts: { host: 0, guest: 0 },
    turnIndex: 0,
  };
  if (!isRecord(raw)) return fallback;
  const shots: ShotRecord[] = [];
  if (Array.isArray(raw.shots)) {
    for (const entry of raw.shots) {
      if (!isRecord(entry)) continue;
      const point = toPoint(entry, 10);
      const by = entry.by === 'guest' ? 'guest' : entry.by === 'host' ? 'host' : null;
      const result =
        entry.result === 'miss' || entry.result === 'hit' || entry.result === 'sunk' ? entry.result : null;
      if (!point || !by || !result) continue;
      shots.push({
        x: point.x,
        y: point.y,
        by,
        result,
        sunkShip: result === 'sunk' ? (toPlacedShip(entry.sunkShip, 10) ?? undefined) : undefined,
        turnIndex: typeof entry.turnIndex === 'number' ? entry.turnIndex : shots.length,
      });
    }
  }
  const sunkRaw = isRecord(raw.sunkCounts) ? raw.sunkCounts : {};
  return {
    turn: raw.turn === 'host' || raw.turn === 'guest' ? raw.turn : first,
    shots,
    sunkCounts: {
      host: typeof sunkRaw.host === 'number' ? sunkRaw.host : 0,
      guest: typeof sunkRaw.guest === 'number' ? sunkRaw.guest : 0,
    },
    turnIndex: typeof raw.turnIndex === 'number' ? raw.turnIndex : shots.length,
  };
}

function parseCommits(raw: unknown): CommitState {
  if (!isRecord(raw)) return { hostCommitHash: null, guestCommitHash: null };
  return {
    hostCommitHash: typeof raw.hostCommitHash === 'string' ? raw.hostCommitHash : null,
    guestCommitHash: typeof raw.guestCommitHash === 'string' ? raw.guestCommitHash : null,
    hostFleetReveal: Array.isArray(raw.hostFleetReveal)
      ? (parseFleet(raw.hostFleetReveal, 10) ?? undefined)
      : undefined,
    guestFleetReveal: Array.isArray(raw.guestFleetReveal)
      ? (parseFleet(raw.guestFleetReveal, 10) ?? undefined)
      : undefined,
    hostSalt: typeof raw.hostSalt === 'string' ? raw.hostSalt : undefined,
    guestSalt: typeof raw.guestSalt === 'string' ? raw.guestSalt : undefined,
  };
}

function parsePendingShot(raw: unknown, size: GridSize): OnlineState['pendingShot'] {
  if (!isRecord(raw)) return null;
  const point = toPoint(raw, size);
  if (!point || (raw.by !== 'host' && raw.by !== 'guest')) return null;
  return {
    x: point.x,
    y: point.y,
    by: raw.by,
    turnIndex: typeof raw.turnIndex === 'number' ? raw.turnIndex : 0,
  };
}

function parsePendingSalvo(raw: unknown, size: GridSize): OnlineState['pendingSalvo'] {
  if (!isRecord(raw) || !Array.isArray(raw.cells) || (raw.by !== 'host' && raw.by !== 'guest')) return null;
  const cells: Point[] = [];
  for (const entry of raw.cells) {
    const point = toPoint(entry, size);
    if (point) cells.push(point);
  }
  if (cells.length === 0) return null;
  return { cells, by: raw.by, turnIndex: typeof raw.turnIndex === 'number' ? raw.turnIndex : 0 };
}

function readOnlineState(match: MatchRow | null, fallbackFirst: Role): OnlineState {
  const raw = match?.state ?? {};
  const lobby = parseLobby(raw.lobby, fallbackFirst);
  const size = lobby.rules.gridSize;
  return {
    lobby,
    battle: parseBattle(raw.battle, lobby.firstPlayer),
    commits: parseCommits(raw.commits),
    pendingShot: parsePendingShot(raw.pendingShot, size),
    pendingSalvo: parsePendingSalvo(raw.pendingSalvo, size),
  };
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
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function notationOf(x: number, y: number): string {
  return `${String.fromCharCode(65 + x)}${y + 1}`;
}

// ---------------------------------------------------------------------------
// Shared canvas board (setup placement + targeting radar + own fleet view)
// ---------------------------------------------------------------------------

type BoardModeView = 'setup' | 'target' | 'own';

interface BoardCanvasProps {
  size: GridSize;
  fleet: PlacedShip[];
  shotsByKey: Map<string, ShotRecord>;
  sunkShips: PlacedShip[];
  view: BoardModeView;
  interactive: boolean;
  selectedShip: ShipId | null;
  ghostCells: Point[];
  ghostValid: boolean;
  revealedFleet: PlacedShip[] | null;
  customDraft: Point[];
  salvoPins?: Point[];
  hover: Point | null;
  onCell: (point: Point) => void;
  onHover: (point: Point | null) => void;
  onRightClick?: () => void;
  onDragCell?: (point: Point, dragMode?: 'add' | 'remove') => void;
}

function BattleshipCanvas({
  size,
  fleet,
  shotsByKey,
  sunkShips,
  view,
  interactive,
  selectedShip,
  ghostCells,
  ghostValid,
  revealedFleet,
  customDraft,
  salvoPins,
  hover,
  onCell,
  onHover,
  onRightClick,
  onDragCell,
}: BoardCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragLastKeyRef = useRef<string | null>(null);
  const dragModeRef = useRef<'add' | 'remove'>('add');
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
    const cell = boardSize / size;
    const centerOf = (x: number, y: number): Point => ({
      x: offsetX + (x + 0.5) * cell,
      y: offsetY + (y + 0.5) * cell,
    });

    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#0b1324';
    ctx.fillRect(offsetX, offsetY, boardSize, boardSize);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = `600 ${Math.max(9, labelPad * 0.52)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < size; i++) {
      ctx.fillText(String.fromCharCode(65 + i), offsetX + (i + 0.5) * cell, offsetY - labelPad / 2);
      ctx.fillText(String(i + 1), offsetX - labelPad / 2, offsetY + (i + 0.5) * cell);
    }

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < size; i++) {
      const vertical = Math.round(offsetX + i * cell) + 0.5;
      ctx.moveTo(vertical, offsetY);
      ctx.lineTo(vertical, offsetY + boardSize);
      const horizontal = Math.round(offsetY + i * cell) + 0.5;
      ctx.moveTo(offsetX, horizontal);
      ctx.lineTo(offsetX + boardSize, horizontal);
    }
    ctx.stroke();

    // Hover crosshair on the targeting radar.
    if (view === 'target' && interactive && hover) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      const hx = offsetX + hover.x * cell;
      const hy = offsetY + hover.y * cell;
      ctx.strokeRect(hx + 1.5, hy + 1.5, cell - 3, cell - 3);
      ctx.beginPath();
      const arm = cell * 0.16;
      const gap = cell * 0.1;
      const cx = hx + cell / 2;
      const cy = hy + cell / 2;
      ctx.moveTo(cx - arm - gap, cy);
      ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy);
      ctx.lineTo(cx + arm + gap, cy);
      ctx.moveTo(cx, cy - arm - gap);
      ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap);
      ctx.lineTo(cx, cy + arm + gap);
      ctx.stroke();
    }

    const drawSpine = (ship: PlacedShip, color: string, widthPx: number) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const edge of shipSpineEdges(ship)) {
        const a = centerOf(edge.a.x, edge.a.y);
        const b = centerOf(edge.b.x, edge.b.y);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawShipCells = (ship: PlacedShip, mode: 'own' | 'sunk' | 'revealed' | 'ghost' | 'draft', alpha: number) => {
      const def = SHIP_BY_ID[ship.id];
      for (const point of ship.cells) {
        const x = offsetX + point.x * cell;
        const y = offsetY + point.y * cell;
        ctx.save();
        ctx.globalAlpha = alpha;
        if (mode === 'sunk') ctx.fillStyle = '#7f1d1d';
        else if (mode === 'revealed') ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        else if (mode === 'ghost') ctx.fillStyle = ghostValid ? 'rgba(52, 211, 153, 0.45)' : 'rgba(248, 113, 113, 0.45)';
        else if (mode === 'draft') ctx.fillStyle = def.color;
        else ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.roundRect(x + cell * 0.08, y + cell * 0.08, cell * 0.84, cell * 0.84, cell * 0.16);
        ctx.fill();
        ctx.restore();
      }
      drawSpine(ship, mode === 'sunk' ? '#fbbf24' : mode === 'ghost' ? (ghostValid ? '#34d399' : '#f87171') : def.color, Math.max(2, cell * 0.14));
    };

    if (view === 'setup') {
      for (const ship of fleet) {
        const isSelected = selectedShip === ship.id;
        const isDraft = customDraft.length > 0 && ship.id === selectedShip && ship.cells.length === 0;
        if (!isDraft) drawShipCells(ship, isSelected ? 'own' : 'own', isSelected ? 1 : 0.92);
      }
      if (customDraft.length > 0 && selectedShip) {
        drawShipCells({ id: selectedShip, length: SHIP_BY_ID[selectedShip].length, cells: customDraft }, 'draft', 0.95);
      }
      if (ghostCells.length > 0 && selectedShip) {
        drawShipCells({ id: selectedShip, length: SHIP_BY_ID[selectedShip].length, cells: ghostCells }, 'ghost', 0.75);
      }
    } else if (view === 'own') {
      for (const ship of fleet) drawShipCells(ship, 'own', 0.95);
    }

    if (revealedFleet) {
      for (const ship of revealedFleet) {
        const sunk = sunkShips.some((s) => s.id === ship.id);
        drawShipCells(ship, sunk ? 'sunk' : 'revealed', sunk ? 1 : 0.85);
      }
    } else if (view === 'target') {
      for (const ship of sunkShips) drawShipCells(ship, 'sunk', 1);
    }

    // Shot markers.
    for (const [key, shot] of shotsByKey.entries()) {
      const point = parseKey(key);
      if (!inBounds(point.x, point.y, size)) continue;
      const center = centerOf(point.x, point.y);
      if (shot.result === 'miss') {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(center.x, center.y, Math.max(2, cell * 0.1), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(center.x, center.y, cell * 0.24, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = shot.result === 'sunk' ? '#fbbf24' : '#f87171';
        ctx.fillStyle = shot.result === 'sunk' ? '#fbbf24' : '#f87171';
        ctx.lineWidth = Math.max(2, cell * 0.08);
        ctx.lineCap = 'round';
        const r = cell * 0.24;
        ctx.beginPath();
        ctx.moveTo(center.x - r, center.y - r);
        ctx.lineTo(center.x + r, center.y + r);
        ctx.moveTo(center.x + r, center.y - r);
        ctx.lineTo(center.x - r, center.y + r);
        ctx.stroke();
      }
    }

    // Salvo target pins.
    if (salvoPins && salvoPins.length > 0 && view === 'target') {
      for (const pin of salvoPins) {
        if (!inBounds(pin.x, pin.y, size)) continue;
        const center = centerOf(pin.x, pin.y);
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(center.x, center.y, cell * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(center.x, center.y, Math.max(2, cell * 0.08), 0, Math.PI * 2);
        ctx.fillStyle = '#e0f2fe';
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(offsetX + 0.5, offsetY + 0.5, boardSize - 1, boardSize - 1);
  }, [customDraft, fleet, ghostCells, ghostValid, hover, interactive, revealedFleet, resizeTick, salvoPins, selectedShip, shotsByKey, size, sunkShips, view]);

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
    const cell = boardSize / size;
    const x = Math.floor((clientX - rect.left - offsetX) / cell);
    const y = Math.floor((clientY - rect.top - offsetY) / cell);
    if (x < 0 || x >= size || y < 0 || y >= size) return null;
    return { x, y };
  };

  return (
    <canvas
      ref={canvasRef}
      className="battleship-canvas"
      aria-label="Battleship board"
      style={{ touchAction: view === 'setup' ? 'none' : 'manipulation' }}
      onClick={(e) => {
        if (!interactive) return;
        if (dragMovedRef.current) {
          dragMovedRef.current = false;
          return;
        }
        const point = cellFromClient(e.clientX, e.clientY);
        if (point) onCell(point);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (interactive) onRightClick?.();
      }}
      onPointerMove={(e) => {
        const point = cellFromClient(e.clientX, e.clientY);
        onHover(point);
        if (draggingRef.current && interactive && point && onDragCell) {
          const k = keyOf(point.x, point.y);
          if (k !== dragLastKeyRef.current) {
            dragLastKeyRef.current = k;
            dragMovedRef.current = true;
            onDragCell(point, dragModeRef.current);
          }
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !interactive || !onDragCell) return;
        const point = cellFromClient(e.clientX, e.clientY);
        if (!point) return;
        draggingRef.current = true;
        dragMovedRef.current = false;
        const k = keyOf(point.x, point.y);
        dragLastKeyRef.current = k;
        dragModeRef.current = customDraft.some((c) => keyOf(c.x, c.y) === k) ? 'remove' : 'add';
      }}
      onPointerUp={() => {
        draggingRef.current = false;
        dragLastKeyRef.current = null;
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
        dragMovedRef.current = false;
        dragLastKeyRef.current = null;
      }}
      onPointerLeave={() => {
        draggingRef.current = false;
        dragLastKeyRef.current = null;
        onHover(null);
      }}
    />
  );
}

function shotsMapFrom(shots: ShotRecord[]): Map<string, ShotRecord> {
  const map = new Map<string, ShotRecord>();
  for (const shot of shots) map.set(keyOf(shot.x, shot.y), shot);
  return map;
}

function sunkShipsFrom(shots: ShotRecord[]): PlacedShip[] {
  const ships: PlacedShip[] = [];
  for (const shot of shots) {
    if (shot.result === 'sunk' && shot.sunkShip) ships.push(shot.sunkShip);
  }
  return ships;
}

function hitsOnFleet(fleet: PlacedShip[], shotsByOpponent: ShotRecord[]): Set<string> {
  const hits = new Set<string>();
  const shipCells = new Set<string>();
  for (const ship of fleet) for (const cell of ship.cells) shipCells.add(keyOf(cell.x, cell.y));
  for (const shot of shotsByOpponent) {
    const key = keyOf(shot.x, shot.y);
    if (shipCells.has(key)) hits.add(key);
  }
  return hits;
}

function evaluateShot(fleet: PlacedShip[], x: number, y: number, priorShots: ShotRecord[]): ShotRecord {
  const key = keyOf(x, y);
  const ship = fleet.find((candidate) => candidate.cells.some((c) => keyOf(c.x, c.y) === key));
  if (!ship) {
    return { x, y, by: 'host', result: 'miss', turnIndex: 0 };
  }
  const hitKeys = new Set<string>();
  for (const shot of priorShots) hitKeys.add(keyOf(shot.x, shot.y));
  const allHit = ship.cells.every((c) => hitKeys.has(keyOf(c.x, c.y)) || (c.x === x && c.y === y));
  return {
    x,
    y,
    by: 'host',
    result: allHit ? 'sunk' : 'hit',
    sunkShip: allHit ? ship : undefined,
    turnIndex: 0,
  };
}

function noTouchAutoMarks(
  sunkShip: PlacedShip,
  size: GridSize,
  alreadyShot: Set<string>,
): Point[] {
  const marks: Point[] = [];
  const shipKeys = new Set(sunkShip.cells.map((c) => keyOf(c.x, c.y)));
  for (const cell of sunkShip.cells) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cell.x + dx;
        const ny = cell.y + dy;
        if (!inBounds(nx, ny, size)) continue;
        const key = keyOf(nx, ny);
        if (!shipKeys.has(key) && !alreadyShot.has(key)) {
          alreadyShot.add(key);
          marks.push({ x: nx, y: ny });
        }
      }
    }
  }
  return marks;
}

// ---------------------------------------------------------------------------
// AI targeting
// ---------------------------------------------------------------------------

function aiChooseShot(
  size: GridSize,
  rules: BattleshipRules,
  myShots: ShotRecord[],
  sunkEnemyShips: PlacedShip[],
  level: AiLevel,
): Point | null {
  const shotKeys = new Set(myShots.map((s) => keyOf(s.x, s.y)));
  const sunkCells = new Set<string>();
  for (const ship of sunkEnemyShips) for (const cell of ship.cells) sunkCells.add(keyOf(cell.x, cell.y));

  const available: Point[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!shotKeys.has(keyOf(x, y))) available.push({ x, y });
    }
  }
  if (available.length === 0) return null;

  const unsunkHits = myShots
    .filter((shot) => shot.result === 'hit' && !sunkCells.has(keyOf(shot.x, shot.y)))
    .map((shot) => ({ x: shot.x, y: shot.y }));

  const remainingLengths = SHIP_DEFS.filter(
    (def) => !sunkEnemyShips.some((ship) => ship.id === def.id),
  ).map((def) => def.length);

  if (level === 'easy') {
    if (unsunkHits.length > 0 && Math.random() < 0.4) {
      const near = available.filter((cell) =>
        unsunkHits.some((hit) => Math.max(Math.abs(hit.x - cell.x), Math.abs(hit.y - cell.y)) === 1),
      );
      if (near.length > 0) return near[Math.floor(Math.random() * near.length)];
    }
    return available[Math.floor(Math.random() * available.length)];
  }

  if (level === 'hard') {
    const heat = new Map<string, number>();
    for (const cell of available) heat.set(keyOf(cell.x, cell.y), 0);
    const missKeys = new Set(myShots.filter((s) => s.result === 'miss').map((s) => keyOf(s.x, s.y)));

    if (rules.fleetMode === 'classic') {
      for (const length of remainingLengths) {
        for (let y = 0; y < size; y++) {
          for (let x = 0; x + length <= size; x++) {
            const cells: Point[] = [];
            let blocked = false;
            let coversHit = false;
            for (let i = 0; i < length; i++) {
              const key = keyOf(x + i, y);
              if (missKeys.has(key) || sunkCells.has(key)) blocked = true;
              if (unsunkHits.some((hit) => hit.x === x + i && hit.y === y)) coversHit = true;
              cells.push({ x: x + i, y });
            }
            if (blocked) continue;
            const weight = coversHit ? 10 : 1;
            for (const cell of cells) {
              const key = keyOf(cell.x, cell.y);
              if (heat.has(key)) heat.set(key, (heat.get(key) ?? 0) + weight);
            }
          }
        }
        for (let x = 0; x < size; x++) {
          for (let y = 0; y + length <= size; y++) {
            const cells: Point[] = [];
            let blocked = false;
            let coversHit = false;
            for (let i = 0; i < length; i++) {
              const key = keyOf(x, y + i);
              if (missKeys.has(key) || sunkCells.has(key)) blocked = true;
              if (unsunkHits.some((hit) => hit.x === x && hit.y === y + i)) coversHit = true;
              cells.push({ x, y: y + i });
            }
            if (blocked) continue;
            const weight = coversHit ? 10 : 1;
            for (const cell of cells) {
              const key = keyOf(cell.x, cell.y);
              if (heat.has(key)) heat.set(key, (heat.get(key) ?? 0) + weight);
            }
          }
        }
      }
    } else {
      // Custom 8-way cluster heatmap: favour cells touching unsunk hits.
      for (const cell of available) {
        let score = Math.random() * 2;
        let touchingHits = 0;
        for (const hit of unsunkHits) {
          const chebyshev = Math.max(Math.abs(hit.x - cell.x), Math.abs(hit.y - cell.y));
          if (chebyshev === 1) touchingHits += 3;
          else if (chebyshev === 2) touchingHits += 1;
        }
        score += touchingHits * 20;
        if (unsunkHits.length === 0) {
          const parity = (cell.x + cell.y) % 2 === 0 ? 2 : 0;
          score += parity;
        }
        heat.set(keyOf(cell.x, cell.y), score);
      }
    }

    let best: Point | null = null;
    let bestHeat = -Infinity;
    for (const cell of available) {
      const value = (heat.get(keyOf(cell.x, cell.y)) ?? 0) + Math.random() * 0.5;
      if (value > bestHeat) {
        bestHeat = value;
        best = cell;
      }
    }
    return best;
  }

  // Normal: hunt & target.
  if (unsunkHits.length > 0) {
    const adjacent8 =
      rules.fleetMode === 'custom-8way'
        ? available.filter((cell) =>
            unsunkHits.some((hit) => Math.max(Math.abs(hit.x - cell.x), Math.abs(hit.y - cell.y)) === 1),
          )
        : [];
    const adjacent4 = available.filter((cell) =>
      unsunkHits.some((hit) => Math.abs(hit.x - cell.x) + Math.abs(hit.y - cell.y) === 1),
    );

    if (rules.fleetMode === 'classic' && unsunkHits.length >= 2) {
      const sameRow = unsunkHits.filter((hit) => hit.y === unsunkHits[0].y);
      const sameCol = unsunkHits.filter((hit) => hit.x === unsunkHits[0].x);
      if (sameRow.length >= 2) {
        const y = sameRow[0].y;
        const xs = sameRow.map((hit) => hit.x).sort((a, b) => a - b);
        const ends = available.filter((cell) => cell.y === y && (cell.x === xs[0] - 1 || cell.x === xs[xs.length - 1] + 1));
        if (ends.length > 0) return ends[Math.floor(Math.random() * ends.length)];
      }
      if (sameCol.length >= 2) {
        const x = sameCol[0].x;
        const ys = sameCol.map((hit) => hit.y).sort((a, b) => a - b);
        const ends = available.filter((cell) => cell.x === x && (cell.y === ys[0] - 1 || cell.y === ys[ys.length - 1] + 1));
        if (ends.length > 0) return ends[Math.floor(Math.random() * ends.length)];
      }
    }
    const pool = rules.fleetMode === 'custom-8way' && adjacent8.length > 0 ? adjacent8 : adjacent4;
    if (pool.length > 0) return pool[Math.floor(Math.random() * pool.length)];
  }
  return available[Math.floor(Math.random() * available.length)];
}

// ---------------------------------------------------------------------------
// Shared left-column controls
// ---------------------------------------------------------------------------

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
    <div className="battleship-mode-group">
      <button type="button" className={`btn ${mode === 'solo' ? 'btn-primary' : ''}`} disabled={disabled} onClick={() => onModeChange('solo')}>
        Solo
      </button>
      <button type="button" className={`btn ${mode === '1v1' ? 'btn-primary' : ''}`} disabled={disabled} onClick={() => onModeChange('1v1')}>
        1v1 Online
      </button>
    </div>
  );
}

function RulesPills({
  rules,
  disabled,
  onChange,
  showTimers = true,
}: {
  rules: BattleshipRules;
  disabled: boolean;
  onChange: (rules: BattleshipRules) => void;
  showTimers?: boolean;
}) {
  const group = (
    label: string,
    options: { value: string; label: string }[],
    value: string,
    apply: (value: string) => void,
  ) => (
    <div className="battleship-pill-row" key={label}>
      <span className="battleship-pill-label">{label}</span>
      <span className="battleship-pills">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`btn battleship-pill ${value === option.value ? 'btn-primary' : ''}`}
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
    <div className="battleship-rules">
      {group(
        'Grid',
        [
          { value: '10', label: '10×10' },
          { value: '8', label: '8×8' },
        ],
        String(rules.gridSize),
        (value) => onChange({ ...rules, gridSize: Number(value) as GridSize }),
      )}
      {group(
        'Fleet shape',
        [
          { value: 'classic', label: 'Classic' },
          { value: 'custom-8way', label: '★ Custom 8-Way' },
        ],
        rules.fleetMode,
        (value) => onChange({ ...rules, fleetMode: value as FleetMode }),
      )}
      {group(
        'Firing',
        [
          { value: 'hit-streak', label: 'Hit-Streak ★' },
          { value: 'classic', label: '1 Shot' },
          { value: 'salvo', label: 'Salvo' },
        ],
        rules.firingMode,
        (value) => onChange({ ...rules, firingMode: value as FiringMode }),
      )}
      {group(
        'Spacing',
        [
          { value: 'allow', label: 'Allow Touch' },
          { value: 'no-touch', label: 'No-Touch' },
        ],
        rules.noTouchBuffer ? 'no-touch' : 'allow',
        (value) => onChange({ ...rules, noTouchBuffer: value === 'no-touch' }),
      )}
      {showTimers &&
        group(
          'Setup timer',
          [
            { value: '0', label: 'Off' },
            { value: '60', label: '60s' },
            { value: '90', label: '90s' },
          ],
          String(rules.setupTimerSec),
          (value) => onChange({ ...rules, setupTimerSec: Number(value) as BattleshipRules['setupTimerSec'] }),
        )}
      {showTimers &&
        group(
          'Turn timer',
          [
            { value: '0', label: 'Off' },
            { value: '15', label: '15s' },
            { value: '30', label: '30s' },
          ],
          String(rules.turnTimerSec),
          (value) => onChange({ ...rules, turnTimerSec: Number(value) as BattleshipRules['turnTimerSec'] }),
        )}
    </div>
  );
}

function FleetRoster({
  fleet,
  selectedShip,
  onPick,
}: {
  fleet: PlacedShip[];
  selectedShip: ShipId | null;
  onPick: (id: ShipId) => void;
}) {
  return (
    <div className="battleship-roster">
      {SHIP_DEFS.map((def) => {
        const ship = fleet.find((candidate) => candidate.id === def.id);
        const count = ship?.cells.length ?? 0;
        const complete = count === def.length;
        return (
          <button
            key={def.id}
            type="button"
            className={`battleship-roster-item ${selectedShip === def.id ? 'battleship-roster-item-active' : ''}`}
            onClick={() => onPick(def.id)}
          >
            <span className="battleship-roster-code" style={{ color: def.color }}>
              {def.id}
            </span>
            <span className="battleship-roster-dots" aria-hidden="true">
              {Array.from({ length: def.length }, (_, i) => (
                <span key={i} className={`battleship-dot ${i < count ? 'battleship-dot-on' : ''}`} style={{ borderColor: def.color }} />
              ))}
            </span>
            <span className="battleship-roster-count">
              {count}/{def.length} {complete ? '✓' : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function accuracyOf(shots: ShotRecord[], by?: Role): number {
  const mine = by ? shots.filter((shot) => shot.by === by) : shots;
  if (mine.length === 0) return 0;
  const hits = mine.filter((shot) => shot.result !== 'miss').length;
  return Math.round((hits / mine.length) * 100);
}

// ---------------------------------------------------------------------------
// Solo (setup -> battle vs AI)
// ---------------------------------------------------------------------------

interface SoloProps {
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
}

function SoloGame({ mode, onModeChange }: SoloProps) {
  const [rules, setRules] = useState<BattleshipRules>(defaultRules);
  const [aiLevel, setAiLevel] = useState<AiLevel>('normal');
  const [phase, setPhase] = useState<Phase>('setup');
  const [fleet, setFleet] = useState<PlacedShip[]>([]);
  const [enemyFleet, setEnemyFleet] = useState<PlacedShip[]>(() => generateFleet(defaultRules()));
  const [shots, setShots] = useState<ShotRecord[]>([]);
  const [selectedShip, setSelectedShip] = useState<ShipId>('CAR');
  const [horizontal, setHorizontal] = useState(true);
  const [customDraft, setCustomDraft] = useState<Point[]>([]);
  const [hover, setHover] = useState<Point | null>(null);
  const [salvoPins, setSalvoPins] = useState<Point[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastShotText, setLastShotText] = useState<string | null>(null);

  const fleetRef = useRef(fleet);
  const enemyFleetRef = useRef(enemyFleet);
  const shotsRef = useRef(shots);
  const phaseRef = useRef(phase);
  const turnRef = useRef<'player' | 'ai'>('player');

  useEffect(() => {
    fleetRef.current = fleet;
  }, [fleet]);
  useEffect(() => {
    enemyFleetRef.current = enemyFleet;
  }, [enemyFleet]);
  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const myShots = shots.filter((shot) => shot.by === 'host');
  const aiShots = shots.filter((shot) => shot.by === 'guest');
  const myShotMap = shotsMapFrom(myShots);
  const aiShotMap = shotsMapFrom(aiShots);
  const sunkEnemy = sunkShipsFrom(myShots);
  const sunkMine = sunkShipsFrom(aiShots);
  const validation = validateFleet(fleet, rules, true);
  const complete = validation.complete;
  const playerWon = phase === 'done' && sunkEnemy.length === SHIP_DEFS.length;
  const score = myShots.filter((shot) => shot.result !== 'miss').length * 10 + (playerWon ? 500 : 0);
  const aliveEnemyShips = SHIP_DEFS.length - sunkEnemy.length;
  const remainingUnshotEnemy = Math.max(0, rules.gridSize * rules.gridSize - myShotMap.size);
  const salvoAllowance = Math.max(1, Math.min(SHIP_DEFS.length - sunkMine.length, remainingUnshotEnemy || 1));
  const myAccuracy = accuracyOf(myShots, 'host');
  const turnLabel = phase === 'battle' ? (turnRef.current === 'player' ? 'You' : 'Machine') : phase;

  // Score and best belong to the game (rendered in its panel below).
  const [best, setBest] = useState<number>(() => storage.getHighScore());
  useEffect(() => {
    if (score > 0 && storage.saveHighScore(score)) setBest(storage.getHighScore());
  }, [score]);

  const restartWith = useCallback((nextRules: BattleshipRules) => {
    setFleet([]);
    setEnemyFleet(generateFleet(nextRules));
    setShots([]);
    setPhase('setup');
    setSelectedShip('CAR');
    setCustomDraft([]);
    setSalvoPins([]);
    setNotice(null);
    setLastShotText(null);
    turnRef.current = 'player';
  }, []);

  const applyRules = (nextRules: BattleshipRules) => {
    setRules(nextRules);
    restartWith(nextRules);
    playSfx('switch');
  };

  const ghostForHover = useCallback((): { cells: Point[]; valid: boolean } => {
    if (!hover || rules.fleetMode !== 'classic') return { cells: [], valid: false };
    const def = SHIP_BY_ID[selectedShip];
    const cells: Point[] = [];
    for (let i = 0; i < def.length; i++) {
      cells.push({ x: horizontal ? hover.x + i : hover.x, y: horizontal ? hover.y : hover.y + i });
    }
    const candidate: PlacedShip = { id: selectedShip, length: def.length, cells };
    const others = fleet.filter((ship) => ship.id !== selectedShip);
    const testFleet = [...others, candidate];
    const result = validateFleet(testFleet, rules, true);
    return { cells, valid: result.valid || result.complete };
  }, [fleet, horizontal, hover, rules, selectedShip]);

  const ghost = ghostForHover();

  const pickShip = (id: ShipId) => {
    setSelectedShip(id);
    const existing = fleet.find((ship) => ship.id === id);
    setCustomDraft(rules.fleetMode === 'custom-8way' ? (existing?.cells ?? []) : []);
    playSfx('select');
  };

  const placeClassicAt = (point: Point) => {
    const def = SHIP_BY_ID[selectedShip];
    const cells: Point[] = [];
    for (let i = 0; i < def.length; i++) {
      cells.push({ x: horizontal ? point.x + i : point.x, y: horizontal ? point.y : point.y + i });
    }
    const candidate: PlacedShip = { id: selectedShip, length: def.length, cells };
    const nextFleet = [...fleet.filter((ship) => ship.id !== selectedShip), candidate];
    const result = validateFleet(nextFleet, rules, true);
    if (!result.valid && !result.complete) {
      setNotice(result.reason ?? 'Cannot place there.');
      playSfx('error');
      return;
    }
    setFleet(nextFleet);
    setNotice(null);
    playSfx('drop');
    const nextDef = SHIP_DEFS.find((candidateDef) => !nextFleet.some((ship) => ship.id === candidateDef.id));
    if (nextDef) setSelectedShip(nextDef.id);
  };

  const toggleCustomCell = (point: Point, mode?: 'add' | 'remove') => {
    const def = SHIP_BY_ID[selectedShip];
    const key = keyOf(point.x, point.y);
    const exists = customDraft.some((cell) => keyOf(cell.x, cell.y) === key);
    if (mode === 'add' && exists) return;
    if (mode === 'remove' && !exists) return;
    let nextDraft: Point[];
    if (exists) {
      nextDraft = customDraft.filter((cell) => keyOf(cell.x, cell.y) !== key);
    } else {
      const occupiedByOther = fleet.some(
        (ship) => ship.id !== selectedShip && ship.cells.some((c) => keyOf(c.x, c.y) === key),
      );
      if (occupiedByOther) {
        setNotice('That cell is already occupied by another ship.');
        playSfx('error');
        return;
      }
      if (customDraft.length >= def.length) {
        setNotice(`${def.name} already has ${def.length} cells.`);
        playSfx('error');
        return;
      }
      nextDraft = [...customDraft, point];
      if (rules.noTouchBuffer) {
        const others = fleet.filter((ship) => ship.id !== selectedShip);
        const check = validateFleet([...others, { id: selectedShip, length: def.length, cells: nextDraft }], rules, true);
        if (!check.valid && !check.complete) {
          setNotice(check.reason ?? 'Cannot touch another ship.');
          playSfx('error');
          return;
        }
      }
    }
    setCustomDraft(nextDraft);
    const others = fleet.filter((ship) => ship.id !== selectedShip);
    const nextFleet = nextDraft.length > 0 ? [...others, { id: selectedShip, length: def.length, cells: nextDraft }] : others;
    setFleet(nextFleet);
    const connected = nextDraft.length === 0 || isConnected8Way(nextDraft);
    setNotice(
      nextDraft.length > 0 && !connected ? '⚠ Ship cells must stay connected (8-way).' : null,
    );
    playSfx(exists ? 'back' : 'select');
  };

  const handleSetupCell = (point: Point) => {
    if (phase !== 'setup') return;
    if (rules.fleetMode === 'classic') {
      const existing = fleet.find((ship) => ship.id === selectedShip);
      if (existing && existing.cells.some((cell) => keyOf(cell.x, cell.y) === keyOf(point.x, point.y))) {
        setFleet((prev) => prev.filter((ship) => ship.id !== selectedShip));
        setNotice(`${SHIP_BY_ID[selectedShip].name} lifted.`);
        playSfx('back');
        return;
      }
      placeClassicAt(point);
    } else {
      toggleCustomCell(point);
    }
  };

  const handleRightClick = useCallback(() => {
    if (phaseRef.current !== 'setup') return;
    if (rules.fleetMode === 'classic') {
      setHorizontal((prev) => !prev);
      playSfx('rotate');
    } else if (customDraft.length > 0) {
      const removed = customDraft[customDraft.length - 1];
      const nextDraft = customDraft.slice(0, -1);
      setCustomDraft(nextDraft);
      setFleet((prev) => {
        const others = prev.filter((ship) => ship.id !== selectedShip);
        return nextDraft.length > 0
          ? [...others, { id: selectedShip, length: SHIP_BY_ID[selectedShip].length, cells: nextDraft }]
          : others;
      });
      void removed;
      playSfx('back');
    }
  }, [customDraft, rules.fleetMode, selectedShip]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableFocused()) return;
      if (phaseRef.current !== 'setup') return;
      if (e.code === 'KeyR') {
        e.preventDefault();
        handleRightClick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRightClick]);

  const clearShip = () => {
    if (rules.fleetMode === 'custom-8way') setCustomDraft([]);
    setFleet((prev) => prev.filter((ship) => ship.id !== selectedShip));
    playSfx('back');
  };

  const autoPlace = () => {
    setFleet(generateFleet(rules));
    setCustomDraft([]);
    setNotice(null);
    playSfx('confirmation');
  };

  const lockFleet = () => {
    const result = validateFleet(fleet, rules);
    if (!result.complete) {
      setNotice(result.reason ?? 'Fleet is incomplete.');
      playSfx('error');
      return;
    }
    setNotice(null);
    setPhase('battle');
    turnRef.current = 'player';
    playSfx('confirmation');
  };

  const finishIfDone = (nextShots: ShotRecord[]) => {
    const enemySunk = sunkShipsFrom(nextShots.filter((shot) => shot.by === 'host')).length;
    const mineSunk = sunkShipsFrom(nextShots.filter((shot) => shot.by === 'guest')).length;
    if (enemySunk >= SHIP_DEFS.length || mineSunk >= SHIP_DEFS.length) {
      setPhase('done');
      playSfx(enemySunk >= SHIP_DEFS.length ? 'win' : 'gameover');
      return true;
    }
    return false;
  };

  const applyPlayerShot = (point: Point) => {
    if (phase !== 'battle' || turnRef.current !== 'player') return;
    if (myShotMap.has(keyOf(point.x, point.y))) return;
    const evaluated = evaluateShot(enemyFleetRef.current, point.x, point.y, myShots);
    const record: ShotRecord = {
      ...evaluated,
      by: 'host',
      turnIndex: shotsRef.current.length,
    };
    const nextShots = [...shotsRef.current, record];
    if (rules.noTouchBuffer && record.result === 'sunk' && record.sunkShip) {
      const already = new Set(nextShots.filter((s) => s.by === 'host').map((shot) => keyOf(shot.x, shot.y)));
      for (const mark of noTouchAutoMarks(record.sunkShip, rules.gridSize, already)) {
        nextShots.push({ x: mark.x, y: mark.y, by: 'host', result: 'miss', turnIndex: nextShots.length });
      }
    }
    shotsRef.current = nextShots;
    setShots(nextShots);
    setSalvoPins((prev) => prev.filter((pin) => keyOf(pin.x, pin.y) !== keyOf(point.x, point.y)));
    setLastShotText(
      record.result === 'sunk'
        ? `${notationOf(point.x, point.y)} — sunk ${SHIP_BY_ID[record.sunkShip?.id as ShipId].name}!`
        : record.result === 'hit'
          ? `${notationOf(point.x, point.y)} — hit!`
          : `${notationOf(point.x, point.y)} — miss.`,
    );
    playSfx(record.result === 'sunk' ? 'explosion' : record.result === 'hit' ? 'impactMetal' : 'miss');
    if (finishIfDone(nextShots)) return;
    const keepTurn = rules.firingMode === 'hit-streak' && record.result !== 'miss';
    if (!keepTurn) {
      turnRef.current = 'ai';
      setNotice(null);
    }
  };

  const fireSalvo = () => {
    if (phase !== 'battle' || turnRef.current !== 'player') return;
    if (rules.firingMode !== 'salvo' || salvoPins.length !== salvoAllowance) return;
    const pins = [...salvoPins];
    let workingShots = [...shotsRef.current];
    let hits = 0;
    let sinks = 0;
    let finished = false;
    const firedLabels: string[] = [];

    for (const pin of pins) {
      const myPrior = workingShots.filter((shot) => shot.by === 'host');
      if (myPrior.some((s) => s.x === pin.x && s.y === pin.y)) continue;
      const evaluated = evaluateShot(enemyFleetRef.current, pin.x, pin.y, myPrior);
      const record: ShotRecord = { ...evaluated, by: 'host', turnIndex: workingShots.length };
      workingShots.push(record);
      if (record.result === 'sunk') sinks += 1;
      else if (record.result === 'hit') hits += 1;
      firedLabels.push(`${notationOf(pin.x, pin.y)}:${record.result}`);
      if (rules.noTouchBuffer && record.result === 'sunk' && record.sunkShip) {
        const already = new Set(workingShots.filter((s) => s.by === 'host').map((s) => keyOf(s.x, s.y)));
        for (const mark of noTouchAutoMarks(record.sunkShip, rules.gridSize, already)) {
          workingShots.push({ x: mark.x, y: mark.y, by: 'host', result: 'miss', turnIndex: workingShots.length });
        }
      }
      if (sunkShipsFrom(workingShots.filter((s) => s.by === 'host')).length >= SHIP_DEFS.length) {
        finished = true;
        break;
      }
    }

    shotsRef.current = workingShots;
    setShots(workingShots);
    setSalvoPins([]);
    setLastShotText(`Salvo (${firedLabels.join(', ')})`);
    playSfx(sinks > 0 ? 'explosion' : hits > 0 ? 'impactMetal' : 'miss');
    if (finished || finishIfDone(workingShots)) return;
    turnRef.current = 'ai';
    setNotice(null);
  };

  const handleBattleCell = (point: Point) => {
    if (phase !== 'battle' || turnRef.current !== 'player') return;
    if (rules.firingMode === 'salvo') {
      const key = keyOf(point.x, point.y);
      if (myShotMap.has(key)) return;
      setSalvoPins((prev) => {
        if (prev.some((pin) => keyOf(pin.x, pin.y) === key)) {
          return prev.filter((pin) => keyOf(pin.x, pin.y) !== key);
        }
        if (prev.length >= salvoAllowance) {
          setNotice(`Salvo is limited to ${salvoAllowance} shots (your surviving ships).`);
          playSfx('error');
          return prev;
        }
        return [...prev, point];
      });
      playSfx('select');
      return;
    }
    applyPlayerShot(point);
  };

  // AI turn.
  useEffect(() => {
    if (phase !== 'battle' || turnRef.current !== 'ai') return;
    const timer = window.setTimeout(() => {
      let nextShots = [...shotsRef.current];
      const aiShotsBefore = nextShots.filter((shot) => shot.by === 'guest');
      const sunkPlayerBefore = sunkShipsFrom(nextShots.filter((shot) => shot.by === 'host')).length;
      const maxAiShots =
        rules.firingMode === 'salvo'
          ? Math.max(1, Math.min(SHIP_DEFS.length - sunkPlayerBefore, rules.gridSize * rules.gridSize - aiShotsBefore.length))
          : 1;
      let lastRecord: ShotRecord | null = null;
      let anyHit = false;
      let anySink = false;
      for (let i = 0; i < maxAiShots; i++) {
        const aiShotsNow = nextShots.filter((shot) => shot.by === 'guest');
        const sunkEnemyNow = sunkShipsFrom(aiShotsNow);
        const point = aiChooseShot(rules.gridSize, rules, aiShotsNow, sunkEnemyNow, aiLevel);
        if (!point) break;
        const evaluated = evaluateShot(fleetRef.current, point.x, point.y, aiShotsNow);
        const record: ShotRecord = { ...evaluated, by: 'guest', turnIndex: nextShots.length };
        nextShots.push(record);
        lastRecord = record;
        if (record.result === 'sunk') anySink = true;
        else if (record.result === 'hit') anyHit = true;
        if (rules.noTouchBuffer && record.result === 'sunk' && record.sunkShip) {
          const already = new Set(nextShots.filter((s) => s.by === 'guest').map((shot) => keyOf(shot.x, shot.y)));
          for (const mark of noTouchAutoMarks(record.sunkShip, rules.gridSize, already)) {
            nextShots.push({ x: mark.x, y: mark.y, by: 'guest', result: 'miss', turnIndex: nextShots.length });
          }
        }
        if (sunkShipsFrom(nextShots.filter((shot) => shot.by === 'guest')).length >= SHIP_DEFS.length) break;
      }
      if (!lastRecord) return;
      shotsRef.current = nextShots;
      setShots(nextShots);
      setLastShotText(
        maxAiShots > 1
          ? `Machine fired salvo (${maxAiShots} shots) — ${anySink ? 'sunk your ship!' : anyHit ? 'hit your fleet!' : 'missed.'}`
          : `Machine fired ${notationOf(lastRecord.x, lastRecord.y)} — ${lastRecord.result === 'sunk' ? 'sunk your ship!' : lastRecord.result === 'hit' ? 'hit your fleet!' : 'missed.'}`,
      );
      playSfx(anySink ? 'explosion' : anyHit ? 'impactMetal' : 'miss');
      if (finishIfDone(nextShots)) return;
      const keepTurn = rules.firingMode === 'hit-streak' && lastRecord.result !== 'miss';
      turnRef.current = keepTurn ? 'ai' : 'player';
      setShots([...nextShots]);
    }, 520);
    return () => window.clearTimeout(timer);
  }, [phase, shots, rules.firingMode, rules.gridSize, rules.noTouchBuffer, aiLevel]);

  const statusTitle =
    phase === 'setup'
      ? 'Deploy your fleet'
      : phase === 'done'
        ? playerWon
          ? 'You win!'
          : 'Machine wins'
        : turnRef.current === 'player'
          ? 'Your turn'
          : 'Machine firing…';
  const statusDetail =
    phase === 'setup'
      ? rules.fleetMode === 'classic'
        ? 'Click to place · R / right-click rotates · click a placed ship to lift it.'
        : 'Click or drag adjacent cells (horizontal, vertical or diagonal). Remove a middle cell to reshape — reconnect before locking.'
      : phase === 'done'
        ? `Enemy ships sunk ${sunkEnemy.length}/${SHIP_DEFS.length} · Accuracy ${accuracyOf(myShots, 'host')}%`
        : `Enemy fleet ${aliveEnemyShips}/${SHIP_DEFS.length} afloat${lastShotText ? ` · ${lastShotText}` : ''}`;

  return (
    <div className="battleship-root">
      <aside className="battleship-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} />
        <div className="battleship-panel">
          <span className="battleship-stat-label">Solo vs AI</span>
          <div className="battleship-pills">
            {(['easy', 'normal', 'hard'] as AiLevel[]).map((level) => (
              <button
                key={level}
                type="button"
                className={`btn battleship-pill ${aiLevel === level ? 'btn-primary' : ''}`}
                disabled={phase === 'battle'}
                onClick={() => setAiLevel(level)}
              >
                {level === 'easy' ? 'Easy' : level === 'normal' ? 'Normal' : 'Hard'}
              </button>
            ))}
          </div>
          <RulesPills rules={rules} disabled={phase === 'battle'} onChange={applyRules} showTimers={false} />
        </div>

        {phase === 'setup' && (
          <div className="battleship-panel">
            <span className="battleship-stat-label">
              Fleet roster ({fleet.filter((ship) => ship.cells.length === SHIP_BY_ID[ship.id].length).length}/5)
            </span>
            <FleetRoster fleet={fleet} selectedShip={selectedShip} onPick={pickShip} />
            <div className="battleship-actions">
              <button type="button" className="btn" onClick={autoPlace}>
                {rules.fleetMode === 'custom-8way' ? '⚡ Random Shapes' : '⚡ Auto-Place'}
              </button>
              {rules.fleetMode === 'classic' ? (
                <button type="button" className="btn" onClick={() => setHorizontal((prev) => !prev)}>
                  ↻ Rotate
                </button>
              ) : (
                <button type="button" className="btn" onClick={clearShip}>
                  ↺ Clear Ship
                </button>
              )}
            </div>
            <button type="button" className="btn btn-primary" disabled={!complete} onClick={lockFleet}>
              OK · Lock Fleet ({fleet.filter((ship) => ship.cells.length === SHIP_BY_ID[ship.id].length).length}/5)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setFleet(generateFleet(rules));
                setCustomDraft([]);
                setNotice(null);
                lockFleetWith(generateFleet(rules));
              }}
            >
              Auto & Fight
            </button>
          </div>
        )}

        {phase === 'battle' && (
          <div className="battleship-panel">
            <span className="battleship-stat-label">Enemy fleet</span>
            {SHIP_DEFS.map((def) => {
              const sunk = sunkEnemy.some((ship) => ship.id === def.id);
              return (
                <div key={def.id} className="battleship-roster-item battleship-roster-item-static">
                  <span className="battleship-roster-code" style={{ color: def.color }}>{def.id}</span>
                  <span>{def.name} [{def.length}]</span>
                  <span className={sunk ? 'battleship-sunk-label' : ''}>{sunk ? 'SUNK' : 'afloat'}</span>
                </div>
              );
            })}
            {rules.firingMode === 'salvo' && (
              <>
                <p className="battleship-detail">
                  Salvo: pin {salvoPins.length}/{salvoAllowance} targets, then fire.
                </p>
                <button type="button" className="btn btn-primary" disabled={salvoPins.length !== salvoAllowance} onClick={fireSalvo}>
                  🚀 Fire Salvo
                </button>
              </>
            )}
          </div>
        )}

        <div className="battleship-panel">
          <span className="battleship-stat-label">Status</span>
          <span className="battleship-stat-value">{statusTitle}</span>
          <p className="battleship-detail">{statusDetail}</p>
          <GameHud
            score={score}
            best={best}
            stats={[
              { label: 'Enemy Ships', value: `${aliveEnemyShips}/${SHIP_DEFS.length}` },
              { label: 'Accuracy', value: `${myAccuracy}%` },
              { label: 'Turn', value: turnLabel },
            ]}
          />
          {notice && (
            <p className="battleship-notice" role="alert">
              {notice}
            </p>
          )}
          {phase === 'done' && (
            <button type="button" className="btn btn-primary" onClick={() => restartWith(rules)}>
              Play Again
            </button>
          )}
        </div>
      </aside>

      <div className="battleship-play">
        {phase === 'setup' ? (
          <div className="battleship-board-wrap battleship-board-wrap-single">
            <BattleshipCanvas
              size={rules.gridSize}
              fleet={fleet}
              shotsByKey={new Map()}
              sunkShips={[]}
              view="setup"
              interactive
              selectedShip={selectedShip}
              ghostCells={ghost.cells}
              ghostValid={ghost.valid}
              revealedFleet={null}
              customDraft={rules.fleetMode === 'custom-8way' ? customDraft : []}
              hover={hover}
              onCell={handleSetupCell}
              onHover={setHover}
              onRightClick={handleRightClick}
              onDragCell={(point, dragMode) => {
                if (rules.fleetMode === 'custom-8way') toggleCustomCell(point, dragMode);
              }}
            />
          </div>
        ) : (
          <div className="battleship-battle">
            <div className="battleship-board-pane">
              <span className="battleship-pane-label">🎯 Enemy radar</span>
              <div className="battleship-board-wrap">
                <BattleshipCanvas
                  size={rules.gridSize}
                  fleet={[]}
                  shotsByKey={myShotMap}
                  sunkShips={sunkEnemy}
                  view="target"
                  interactive={phase === 'battle' && turnRef.current === 'player'}
                  selectedShip={null}
                  ghostCells={[]}
                  ghostValid
                  revealedFleet={phase === 'done' ? enemyFleet : null}
                  customDraft={[]}
                  salvoPins={rules.firingMode === 'salvo' ? salvoPins : []}
                  hover={hover}
                  onCell={handleBattleCell}
                  onHover={setHover}
                />
              </div>
            </div>
            <div className="battleship-board-pane battleship-board-pane-own">
              <span className="battleship-pane-label">
                🛡 Your fleet · HP {TOTAL_HP - hitsOnFleet(fleet, aiShots).size}/{TOTAL_HP}
              </span>
              <div className="battleship-board-wrap">
                <BattleshipCanvas
                  size={rules.gridSize}
                  fleet={fleet}
                  shotsByKey={aiShotMap}
                  sunkShips={sunkMine}
                  view="own"
                  interactive={false}
                  selectedShip={null}
                  ghostCells={[]}
                  ghostValid
                  revealedFleet={null}
                  customDraft={[]}
                  hover={null}
                  onCell={() => undefined}
                  onHover={() => undefined}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  function lockFleetWith(nextFleet: PlacedShip[]) {
    setFleet(nextFleet);
    setPhase('battle');
    turnRef.current = 'player';
    playSfx('confirmation');
  }
}

// ---------------------------------------------------------------------------
// 1v1 online (commit-reveal fog of war through matches.state)
// ---------------------------------------------------------------------------

interface OnlineProps {
  claimFirstPlayer: Role;
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
}

function OnlineGame({ claimFirstPlayer, mode, onModeChange }: OnlineProps) {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [matchRow, setMatchRow] = useState<MatchRow | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [battle, setBattle] = useState<BattleState>(() => ({
    turn: claimFirstPlayer,
    shots: [],
    sunkCounts: { host: 0, guest: 0 },
    turnIndex: 0,
  }));
  const [commits, setCommits] = useState<CommitState>({ hostCommitHash: null, guestCommitHash: null });
  const [pendingShot, setPendingShot] = useState<OnlineState['pendingShot']>(null);
  const [pendingSalvo, setPendingSalvo] = useState<OnlineState['pendingSalvo']>(null);
  const [myFleet, setMyFleet] = useState<PlacedShip[]>([]);
  const [selectedShip, setSelectedShip] = useState<ShipId>('CAR');
  const [horizontal, setHorizontal] = useState(true);
  const [customDraft, setCustomDraft] = useState<Point[]>([]);
  const [hover, setHover] = useState<Point | null>(null);
  const [myPins, setMyPins] = useState<Point[]>([]);
  const [mobileTab, setMobileTab] = useState<'target' | 'own'>('target');
  const [notice, setNotice] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [rulesPick, setRulesPick] = useState<BattleshipRules>(defaultRules);
  const [lastShotText, setLastShotText] = useState<string | null>(null);
  const [enemyShotFlash, setEnemyShotFlash] = useState(false);

type BattleshipFastMessage =
  | {
      type: 'shot';
      pendingShot: OnlineState['pendingShot'];
      pendingSalvo: OnlineState['pendingSalvo'];
      turnStartedAt: number;
    }
  | {
      type: 'resolved';
      battle: BattleState;
      lobby: LobbyState;
      commits: CommitState;
    };

  const matchIdRef = useRef<string | null>(null);
  const roleRef = useRef<Role | null>(null);
  const matchRowRef = useRef<MatchRow | null>(null);
  const fastLinkRef = useRef<MatchFastLink<BattleshipFastMessage> | null>(null);
  const lobbyRef = useRef<LobbyState | null>(null);
  const battleRef = useRef<BattleState>(battle);
  const commitsRef = useRef<CommitState>(commits);
  const fleetRef = useRef(myFleet);
  const saltRef = useRef<string | null>(null);
  const handledPendingRef = useRef<string>('');
  const localLockedRef = useRef(false);
  const prevPhaseRef = useRef<LobbyState['phase'] | null>(null);
  const prevShotsLengthRef = useRef(0);
  const flashTimerRef = useRef<number | null>(null);
  const pendingShotLockRef = useRef(false);
  const revealedSelfRef = useRef(false);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());

  useEffect(() => () => {
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
  }, []);

  useEffect(() => {
    fleetRef.current = myFleet;
  }, [myFleet]);
  useEffect(() => {
    battleRef.current = battle;
    const enemyShots = roleRef.current ? battle.shots.filter((shot) => shot.by !== roleRef.current) : [];
    if (enemyShots.length > prevShotsLengthRef.current && roleRef.current) {
      const latest = enemyShots[enemyShots.length - 1];
      if (latest) {
        setLastShotText(
          `Opponent fired ${notationOf(latest.x, latest.y)} — ${latest.result === 'sunk' ? 'hit your ship!' : latest.result === 'hit' ? 'hit!' : 'miss.'}`,
        );
        setEnemyShotFlash(true);
        if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = window.setTimeout(() => {
          flashTimerRef.current = null;
          setEnemyShotFlash(false);
        }, 1200);
      }
    }
    prevShotsLengthRef.current = enemyShots.length;
  }, [battle]);

  const rules = lobby?.rules ?? rulesPick;
  const phase: Phase =
    lobby?.phase === 'battle' ? 'battle' : lobby?.phase === 'done' ? 'done' : 'setup';
  const myShots = role ? battle.shots.filter((shot) => shot.by === role) : [];
  const enemyShots = role ? battle.shots.filter((shot) => shot.by !== role) : [];
  const myShotMap = shotsMapFrom(myShots);
  const enemyShotMap = shotsMapFrom(enemyShots);
  const sunkEnemy = sunkShipsFrom(myShots);
  const sunkMine = sunkShipsFrom(enemyShots);
  const validation = validateFleet(myFleet, rules, true);
  const complete = validation.complete;
  const myLocked =
    role !== null &&
    ((role === 'host' && lobby?.setupLocked.host) || (role === 'guest' && lobby?.setupLocked.guest));
  const iWon = lobby?.phase === 'done' && lobby.result?.winner === role;
  const score = myShots.filter((shot) => shot.result !== 'miss').length * 10 + (iWon ? 500 : 0);
  const remainingUnshotEnemy = Math.max(0, rules.gridSize * rules.gridSize - myShotMap.size);
  const salvoAllowance = Math.max(1, Math.min(SHIP_DEFS.length - sunkMine.length, remainingUnshotEnemy || 1));
  const revealedEnemyFleet =
    phase === 'done' && commits
      ? role === 'host'
        ? commits.guestFleetReveal ?? null
        : commits.hostFleetReveal ?? null
      : null;

  const onlineAliveEnemyShips = SHIP_DEFS.length - sunkEnemy.length;
  const onlineAccuracy = accuracyOf(myShots, role ?? 'host');
  const onlineTurnLabel = phase === 'battle' ? (battle.turn === role ? 'You' : 'Opponent') : phase;

  // Score and best are the game's own (rendered in its panel below).
  const [best, setBest] = useState<number>(() => storage.getHighScore());
  useEffect(() => {
    if (phase === 'done' && iWon && score > 0 && storage.saveHighScore(score)) {
      setBest(storage.getHighScore());
    }
  }, [score, phase, iWon]);

interface OnlineFleetBackup {
  fleet: PlacedShip[];
  salt: string | null;
  locked: boolean;
  pins: Point[];
}

function onlineFleetKey(id: string, r: Role, round: number): string {
  return `online-fleet:${id}:${r}:${round}`;
}

function saveOnlineFleetBackup(id: string, r: Role, round: number, backup: OnlineFleetBackup): void {
  storage.set(onlineFleetKey(id, r, round), backup);
}

function loadOnlineFleetBackup(id: string, r: Role, round: number): OnlineFleetBackup | null {
  const raw = storage.get<OnlineFleetBackup | null>(onlineFleetKey(id, r, round), null);
  if (!raw || !Array.isArray(raw.fleet)) return null;
  return {
    fleet: raw.fleet,
    salt: typeof raw.salt === 'string' ? raw.salt : null,
    locked: raw.locked === true,
    pins: Array.isArray(raw.pins) ? raw.pins : [],
  };
}

  const applyMatch = useCallback(
    (m: MatchRow) => {
      matchRowRef.current = m;
      setMatchRow(m);
      const parsed = readOnlineState(m, claimFirstPlayer);
      if (lobbyRef.current) {
        if (parsed.lobby.round < lobbyRef.current.round) return;
        if (parsed.lobby.round === lobbyRef.current.round) {
          if (lobbyRef.current.phase === 'done' && parsed.lobby.phase !== 'done') return;
          if (
            parsed.lobby.phase === 'battle' &&
            lobbyRef.current.phase === 'battle' &&
            parsed.battle.turnIndex < battleRef.current.turnIndex
          ) {
            return;
          }
        }
      }
      lobbyRef.current = parsed.lobby;
      battleRef.current = parsed.battle;
      commitsRef.current = parsed.commits;
      setLobby(parsed.lobby);
      setBattle(parsed.battle);
      setCommits(parsed.commits);
      setPendingShot(parsed.pendingShot);
      setPendingSalvo(parsed.pendingSalvo);
      if (!parsed.pendingShot && !parsed.pendingSalvo) pendingShotLockRef.current = false;
      setRulesPick(parsed.lobby.rules);
      if (parsed.lobby.phase === 'lobby') {
        localLockedRef.current = false;
        revealedSelfRef.current = false;
        handledPendingRef.current = '';
        pendingShotLockRef.current = false;
        setLastShotText(null);
        setMyFleet([]);
        saltRef.current = null;
        setCustomDraft([]);
        setMyPins([]);
      } else {
        const currentRole = roleRef.current;
        if (currentRole && fleetRef.current.length === 0) {
          const backup = loadOnlineFleetBackup(m.id, currentRole, parsed.lobby.round);
          const revealed =
            parsed.lobby.phase === 'done'
              ? currentRole === 'host'
                ? parsed.commits.hostFleetReveal ?? null
                : parsed.commits.guestFleetReveal ?? null
              : null;
          const restoredFleet = backup?.fleet.length ? backup.fleet : revealed ?? [];
          if (restoredFleet.length > 0) {
            fleetRef.current = restoredFleet;
            setMyFleet(restoredFleet);
            saltRef.current = backup?.salt ?? null;
            const serverLocked =
              currentRole === 'host' ? parsed.lobby.setupLocked.host : parsed.lobby.setupLocked.guest;
            localLockedRef.current = Boolean(backup?.locked || serverLocked);
            if (backup?.pins?.length && parsed.lobby.phase === 'battle') {
              setMyPins(backup.pins);
            }
          }
        }
      }
    },
    [claimFirstPlayer],
  );

  // Persist local fleet/pins across reloads or repeated invite-link rejoins.
  useEffect(() => {
    if (!matchId || !role || !lobby) return;
    if (lobby.phase !== 'setup' && lobby.phase !== 'battle') return;
    if (myFleet.length === 0) return;
    saveOnlineFleetBackup(matchId, role, lobby.round, {
      fleet: myFleet,
      salt: saltRef.current,
      locked: localLockedRef.current,
      pins: myPins,
    });
  }, [matchId, role, lobby, myFleet, myPins]);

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

  useEffect(() => {
    if (!matchId) return;
    const unsub = subscribeToMatch(matchId, applyMatch);
    void getMatch(matchId).then((m) => {
      if (m) applyMatch(m);
    });
    return () => unsub();
  }, [matchId, applyMatch]);

  // Open WebRTC P2P DataChannel for ~40ms Battleship shots & hit/miss resolution!
  useEffect(() => {
    if (!matchId || !role) return;
    const link = createMatchFastLink<BattleshipFastMessage>(matchId, role, (msg) => {
      if (msg.type === 'shot') {
        if (lobbyRef.current?.phase !== 'battle') return;
        setPendingShot(msg.pendingShot);
        setPendingSalvo(msg.pendingSalvo);
        return;
      }
      if (msg.type === 'resolved') {
        if (lobbyRef.current) {
          if (msg.lobby.round < lobbyRef.current.round) return;
          if (msg.lobby.round === lobbyRef.current.round) {
            if (lobbyRef.current.phase === 'done' && msg.lobby.phase !== 'done') return;
            if (msg.battle.turnIndex < battleRef.current.turnIndex) return;
          }
        }
        lobbyRef.current = msg.lobby;
        battleRef.current = msg.battle;
        commitsRef.current = msg.commits;
        setLobby(msg.lobby);
        setBattle(msg.battle);
        setCommits(msg.commits);
        setPendingShot(null);
        setPendingSalvo(null);
        pendingShotLockRef.current = false;
      }
    });
    fastLinkRef.current = link;
    return () => {
      fastLinkRef.current = null;
      link.close();
    };
  }, [matchId, role]);

  useEffect(() => {
    const phaseNow = lobby?.phase ?? null;
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phaseNow;
    if (phaseNow === 'done' && prev === 'battle' && lobby?.result) {
      playSfx(lobby.result.winner === roleRef.current ? 'win' : 'gameover');
    }
    if (phaseNow === 'setup' && prev === 'lobby') {
      setMyFleet([]);
      setCustomDraft([]);
      setMyPins([]);
      localLockedRef.current = false;
      saltRef.current = null;
      playSfx('start');
    }
  }, [lobby?.phase, lobby?.result]);

  // Both ready -> setup (host-authoritative to avoid race).
  useEffect(() => {
    if (!matchId || !matchRow || !lobby || role !== 'host') return;
    if (lobby.phase !== 'lobby' || !matchRow.guestUsername) return;
    if (!lobby.ready.host || !lobby.ready.guest) return;
    const now = Date.now();
    void updateMatchState(matchId, {
      statePatch: {
        battle: { turn: lobby.firstPlayer, shots: [], sunkCounts: { host: 0, guest: 0 }, turnIndex: 0 },
        commits: { hostCommitHash: null, guestCommitHash: null },
        pendingShot: null,
        pendingSalvo: null,
      },
      lobbyPatch: {
        phase: 'setup',
        startedAt: now,
        setupStartedAt: now,
        setupLocked: { host: false, guest: false },
        result: null,
      },
    });
  }, [matchId, matchRow, lobby, role]);

  // Host transitions setup -> battle once both players lock their fleets.
  useEffect(() => {
    if (!matchId || !lobby || role !== 'host') return;
    if (lobby.phase !== 'setup') return;
    if (!lobby.setupLocked.host || !lobby.setupLocked.guest) return;
    void updateMatchState(matchId, {
      statePatch: {
        battle: { turn: lobby.firstPlayer, shots: [], sunkCounts: { host: 0, guest: 0 }, turnIndex: 0 },
      },
      lobbyPatch: { phase: 'battle', turnStartedAt: Date.now() },
    });
  }, [matchId, lobby, role]);

  // Live clock tick for setup timer and battle turn timer.
  useEffect(() => {
    if (!lobby) return;
    if (lobby.phase !== 'setup' && lobby.phase !== 'battle') return;
    setClockNowMs(Date.now());
    const timer = window.setInterval(() => setClockNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [lobby?.phase]);

  // Setup timer: auto-lock immediately if remaining <= 0 (including on reload).
  useEffect(() => {
    if (lobby?.phase !== 'setup' || rules.setupTimerSec === 0 || !lobby.setupStartedAt || !role) return;
    if (localLockedRef.current) return;
    const remaining = lobby.setupStartedAt + rules.setupTimerSec * 1000 - clockNowMs;
    if (remaining <= 0) {
      const filledFleet = generateFleet(rules, fleetRef.current);
      setMyFleet(filledFleet);
      void lockFleetNow(filledFleet);
    }
    // lockFleetNow is stable enough through refs; rules/phase/clock gate the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobby?.phase, lobby?.setupStartedAt, rules.setupTimerSec, clockNowMs, role]);

  // Battle turn timer: auto-fire a random valid unshot cell if turn expires.
  useEffect(() => {
    if (lobby?.phase !== 'battle' || rules.turnTimerSec === 0 || !lobby.turnStartedAt || !role) return;
    if (battle.turn !== role || pendingShotLockRef.current || pendingShot || pendingSalvo) return;
    const remaining = lobby.turnStartedAt + rules.turnTimerSec * 1000 - clockNowMs;
    if (remaining > 0) return;
    const myPrior = battle.shots.filter((s) => s.by === role);
    const used = new Set(myPrior.map((s) => keyOf(s.x, s.y)));
    const candidates: Point[] = [];
    for (let y = 0; y < rules.gridSize; y++) {
      for (let x = 0; x < rules.gridSize; x++) {
        if (!used.has(keyOf(x, y))) candidates.push({ x, y });
      }
    }
    if (candidates.length === 0) return;
    if (rules.firingMode === 'salvo') {
      const count = Math.min(salvoAllowance, candidates.length);
      const picked: Point[] = [];
      for (let i = 0; i < count; i++) {
        const idx = Math.floor(Math.random() * candidates.length);
        picked.push(candidates.splice(idx, 1)[0]);
      }
      setMyPins([]);
      void submitShot(picked);
    } else {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      void submitShot([pick]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobby?.phase, lobby?.turnStartedAt, rules.turnTimerSec, clockNowMs, role, battle.turn, pendingShot, pendingSalvo]);

  // Ensure the winner also reveals their fleet at match end.
  useEffect(() => {
    if (lobby?.phase !== 'done' || !role || !matchId || revealedSelfRef.current) return;
    if (fleetRef.current.length === 0) return;
    const alreadyRevealed =
      role === 'host' ? Boolean(commitsRef.current.hostFleetReveal) : Boolean(commitsRef.current.guestFleetReveal);
    if (alreadyRevealed) {
      revealedSelfRef.current = true;
      return;
    }
    revealedSelfRef.current = true;
    const revealSalt = saltRef.current ?? '';
    void updateMatchState(matchId, {
      commitsPatch:
        role === 'host'
          ? { hostFleetReveal: fleetRef.current, hostSalt: revealSalt }
          : { guestFleetReveal: fleetRef.current, guestSalt: revealSalt },
    });
  }, [lobby?.phase, role, matchId]);

  // Defender resolves a pending shot IMMEDIATELY against the local fleet (0 GETs, instant P2P reply!).
  useEffect(() => {
    if (!role || lobby?.phase !== 'battle') return;
    const activePending =
      rules.firingMode === 'salvo'
        ? pendingSalvo
          ? { by: pendingSalvo.by, turnIndex: pendingSalvo.turnIndex, cells: pendingSalvo.cells }
          : null
        : pendingShot
          ? { by: pendingShot.by, turnIndex: pendingShot.turnIndex, cells: [{ x: pendingShot.x, y: pendingShot.y }] }
          : null;
    if (!activePending || activePending.by === role) return;
    if (activePending.by !== battleRef.current.turn) return;
    const pendingKey = `${lobby.round}:${activePending.turnIndex}:${activePending.by}:${activePending.cells.map((c) => keyOf(c.x, c.y)).join(';')}`;
    if (handledPendingRef.current === pendingKey) return;
    const defenderFleet = fleetRef.current;
    if (defenderFleet.length === 0) return;
    handledPendingRef.current = pendingKey;

    const id = matchIdRef.current;
    const currentLobby = lobbyRef.current;
    const currentBattle = battleRef.current;
    if (!id || !currentLobby || currentLobby.phase !== 'battle') return;

    const cellsToFire: Point[] = activePending.cells;
    const newRecords: ShotRecord[] = [];
    const workingShots = [...currentBattle.shots];
    for (const cell of cellsToFire) {
      const prior = workingShots.filter((shot) => shot.by === activePending.by);
      const evaluated = evaluateShot(defenderFleet, cell.x, cell.y, prior);
      const record: ShotRecord = { ...evaluated, by: activePending.by, turnIndex: workingShots.length };
      newRecords.push(record);
      workingShots.push(record);
      if (rules.noTouchBuffer && record.result === 'sunk' && record.sunkShip) {
        const already = new Set(workingShots.filter((s) => s.by === activePending.by).map((shot) => keyOf(shot.x, shot.y)));
        for (const mark of noTouchAutoMarks(record.sunkShip, rules.gridSize, already)) {
          workingShots.push({ x: mark.x, y: mark.y, by: activePending.by, result: 'miss', turnIndex: workingShots.length });
        }
      }
    }

    const sunkByShooter = sunkShipsFrom(workingShots.filter((shot) => shot.by === activePending.by)).length;
    const sunkByDefender = sunkShipsFrom(workingShots.filter((shot) => shot.by === role)).length;
    const allSunk = sunkByShooter >= SHIP_DEFS.length;
    const keepTurn =
      !allSunk &&
      rules.firingMode === 'hit-streak' &&
      newRecords.length === 1 &&
      newRecords[0].result !== 'miss';
    const nextTurn: Role = allSunk || !keepTurn ? otherRole(activePending.by) : activePending.by;
    const sunkCounts = { ...currentBattle.sunkCounts };
    sunkCounts[activePending.by] = sunkByShooter;
    sunkCounts[role] = sunkByDefender;

    let nextLobby = currentLobby;
    let nextCommits = commitsRef.current;
    if (allSunk) {
      const revealSalt = saltRef.current ?? '';
      nextLobby = {
        ...currentLobby,
        phase: 'done',
        result: { winner: activePending.by, reason: 'sunk-all' },
      };
      nextCommits = {
        ...nextCommits,
        ...(role === 'host'
          ? { hostFleetReveal: defenderFleet, hostSalt: revealSalt }
          : { guestFleetReveal: defenderFleet, guestSalt: revealSalt }),
      };
    }

    const nextBattle: BattleState = {
      turn: nextTurn,
      shots: workingShots,
      sunkCounts,
      turnIndex: workingShots.length,
    };

    // 1. Apply locally + send instant P2P result back to shooter (~25ms!)
    lobbyRef.current = nextLobby;
    battleRef.current = nextBattle;
    commitsRef.current = nextCommits;
    setLobby(nextLobby);
    setBattle(nextBattle);
    setCommits(nextCommits);
    setPendingShot(null);
    setPendingSalvo(null);
    fastLinkRef.current?.send({
      type: 'resolved',
      battle: nextBattle,
      lobby: nextLobby,
      commits: nextCommits,
    });

    // 2. Persist atomically in ONE single PATCH (zero GET!)
    const row = matchRowRef.current;
    void updateMatchState(id, {
      statePatch: {
        lobby: nextLobby,
        commits: nextCommits,
        battle: nextBattle,
        pendingShot: null,
        pendingSalvo: null,
      },
      status: allSunk ? 'finished' : 'playing',
      winnerUserId: allSunk
        ? activePending.by === 'host'
          ? row?.hostUserId ?? null
          : row?.guestUserId ?? null
        : undefined,
      turnUserId: allSunk
        ? null
        : nextTurn === 'host'
          ? row?.hostUserId ?? null
          : row?.guestUserId ?? null,
    });
  }, [pendingShot, pendingSalvo, lobby?.phase, rules.firingMode, rules.gridSize, rules.noTouchBuffer, role]);

  const setReady = useCallback(async () => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    const lb = lobbyRef.current;
    if (!id || !r || !lb || lb.phase !== 'lobby') return;
    const current = r === 'host' ? lb.ready.host : lb.ready.guest;
    await updateMatchState(id, { lobbyPatch: { ready: { [r]: !current } } });
    playSfx('confirmation');
  }, []);

  const setRulesOnline = useCallback(
    (nextRules: BattleshipRules) => {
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

  const ghost = (() => {
    if (!hover || rules.fleetMode !== 'classic') return { cells: [] as Point[], valid: false };
    const def = SHIP_BY_ID[selectedShip];
    const cells: Point[] = [];
    for (let i = 0; i < def.length; i++) {
      cells.push({ x: horizontal ? hover.x + i : hover.x, y: horizontal ? hover.y : hover.y + i });
    }
    const candidate: PlacedShip = { id: selectedShip, length: def.length, cells };
    const others = myFleet.filter((ship) => ship.id !== selectedShip);
    const result = validateFleet([...others, candidate], rules, true);
    return { cells, valid: result.valid || result.complete };
  })();

  const pickShip = (id: ShipId) => {
    setSelectedShip(id);
    const existing = myFleet.find((ship) => ship.id === id);
    setCustomDraft(rules.fleetMode === 'custom-8way' ? (existing?.cells ?? []) : []);
  };

  const handleSetupCell = useCallback(
    (point: Point, dragMode?: 'add' | 'remove') => {
      if (myLocked || localLockedRef.current) return;
      if (rules.fleetMode === 'classic') {
        const def = SHIP_BY_ID[selectedShip];
        const existing = myFleet.find((ship) => ship.id === selectedShip);
        if (existing?.cells.some((cell) => keyOf(cell.x, cell.y) === keyOf(point.x, point.y))) {
          setMyFleet((prev) => prev.filter((ship) => ship.id !== selectedShip));
          playSfx('back');
          return;
        }
        const cells: Point[] = [];
        for (let i = 0; i < def.length; i++) {
          cells.push({ x: horizontal ? point.x + i : point.x, y: horizontal ? point.y : point.y + i });
        }
        const candidate: PlacedShip = { id: selectedShip, length: def.length, cells };
        const nextFleet = [...myFleet.filter((ship) => ship.id !== selectedShip), candidate];
        const result = validateFleet(nextFleet, rules, true);
        if (!result.valid && !result.complete) {
          setNotice(result.reason ?? 'Cannot place there.');
          playSfx('error');
          return;
        }
        setMyFleet(nextFleet);
        setNotice(null);
        playSfx('drop');
        const nextDef = SHIP_DEFS.find((candidateDef) => !nextFleet.some((ship) => ship.id === candidateDef.id));
        if (nextDef) setSelectedShip(nextDef.id);
        return;
      }

      const def = SHIP_BY_ID[selectedShip];
      const key = keyOf(point.x, point.y);
      const exists = customDraft.some((cell) => keyOf(cell.x, cell.y) === key);
      if (dragMode === 'add' && exists) return;
      if (dragMode === 'remove' && !exists) return;
      let nextDraft: Point[];
      if (exists) nextDraft = customDraft.filter((cell) => keyOf(cell.x, cell.y) !== key);
      else {
        const occupiedByOther = myFleet.some(
          (ship) => ship.id !== selectedShip && ship.cells.some((c) => keyOf(c.x, c.y) === key),
        );
        if (occupiedByOther) {
          setNotice('That cell is already occupied by another ship.');
          playSfx('error');
          return;
        }
        if (customDraft.length >= def.length) {
          setNotice(`${def.name} already has ${def.length} cells.`);
          playSfx('error');
          return;
        }
        nextDraft = [...customDraft, point];
        if (rules.noTouchBuffer) {
          const others = myFleet.filter((ship) => ship.id !== selectedShip);
          const check = validateFleet([...others, { id: selectedShip, length: def.length, cells: nextDraft }], rules, true);
          if (!check.valid && !check.complete) {
            setNotice(check.reason ?? 'Cannot touch another ship.');
            playSfx('error');
            return;
          }
        }
      }
      setCustomDraft(nextDraft);
      setMyFleet((prev) => {
        const others = prev.filter((ship) => ship.id !== selectedShip);
        return nextDraft.length > 0
          ? [...others, { id: selectedShip, length: def.length, cells: nextDraft }]
          : others;
      });
      setNotice(nextDraft.length > 0 && !isConnected8Way(nextDraft) ? '⚠ Ship cells must stay connected (8-way).' : null);
      playSfx(exists ? 'back' : 'select');
    },
    [customDraft, horizontal, myFleet, myLocked, rules, selectedShip],
  );

  const handleRightClick = useCallback(() => {
    if (myLocked || localLockedRef.current) return;
    if (rules.fleetMode === 'classic') {
      setHorizontal((prev) => !prev);
      playSfx('rotate');
    }
  }, [myLocked, rules.fleetMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableFocused()) return;
      if (lobbyRef.current?.phase !== 'setup') return;
      if (e.code === 'KeyR') {
        e.preventDefault();
        handleRightClick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRightClick]);

  async function lockFleetNow(fleetToLock: PlacedShip[]) {
    const id = matchIdRef.current;
    const r = roleRef.current;
    if (!id || !r || localLockedRef.current) return;
    const result = validateFleet(fleetToLock, rules);
    if (!result.complete) {
      setNotice(result.reason ?? 'Fleet is incomplete.');
      playSfx('error');
      return;
    }
    localLockedRef.current = true;
    const salt = randomSalt();
    saltRef.current = salt;
    saveOnlineFleetBackup(id, r, lobbyRef.current?.round ?? 1, {
      fleet: fleetToLock,
      salt,
      locked: true,
      pins: [],
    });
    const hash = await sha256Hex(fleetPayload(fleetToLock, salt));
    setNotice(null);
    playSfx('confirmation');
    await updateMatchState(id, {
      commitsPatch: r === 'host' ? { hostCommitHash: hash } : { guestCommitHash: hash },
      lobbyPatch: { setupLocked: { [r]: true } },
    });
  }

  const lockFleet = () => {
    void lockFleetNow(myFleet);
  };

  const submitShot = useCallback(
    async (cells: Point[]) => {
      const id = matchIdRef.current;
      const r = roleRef.current;
      const currentLobby = lobbyRef.current;
      const currentBattle = battleRef.current;
      if (!id || !r || !currentLobby || currentLobby.phase !== 'battle' || currentBattle.turn !== r) return;
      if (pendingShotLockRef.current) return;
      pendingShotLockRef.current = true;
      const turnIndex = currentBattle.turnIndex;
      const now = Date.now();
      const nextPendingShot: OnlineState['pendingShot'] =
        currentLobby.rules.firingMode === 'salvo'
          ? null
          : { x: cells[0].x, y: cells[0].y, by: r, turnIndex };
      const nextPendingSalvo: OnlineState['pendingSalvo'] =
        currentLobby.rules.firingMode === 'salvo'
          ? { cells, by: r, turnIndex }
          : null;

      // 1. Optimistic local pending + instant P2P delivery to defender (~25ms!)
      setPendingShot(nextPendingShot);
      setPendingSalvo(nextPendingSalvo);
      fastLinkRef.current?.send({
        type: 'shot',
        pendingShot: nextPendingShot,
        pendingSalvo: nextPendingSalvo,
        turnStartedAt: now,
      });

      // 2. Single atomic PATCH (no GET roundtrip!)
      await updateMatchState(id, {
        statePatch: {
          pendingShot: nextPendingShot,
          pendingSalvo: nextPendingSalvo,
        },
        lobbyPatch: { turnStartedAt: now },
      });
    },
    [],
  );

  const handleBattleCell = (point: Point) => {
    if (!role || phase !== 'battle' || battle.turn !== role || pendingShotLockRef.current || pendingShot || pendingSalvo) return;
    if (rules.firingMode === 'salvo') {
      const key = keyOf(point.x, point.y);
      if (myShotMap.has(key)) return;
      setMyPins((prev) => {
        if (prev.some((pin) => keyOf(pin.x, pin.y) === key)) return prev.filter((pin) => keyOf(pin.x, pin.y) !== key);
        if (prev.length >= salvoAllowance) {
          setNotice(`Salvo is limited to ${salvoAllowance} shots.`);
          playSfx('error');
          return prev;
        }
        return [...prev, point];
      });
      playSfx('select');
      return;
    }
    if (myShotMap.has(keyOf(point.x, point.y))) return;
    void submitShot([point]);
  };

  const fireSalvo = () => {
    if (myPins.length !== salvoAllowance) return;
    const pins = [...myPins];
    setMyPins([]);
    void submitShot(pins);
  };

  const resign = useCallback(async () => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    const currentLobby = lobbyRef.current;
    if (!id || !r || !currentLobby || currentLobby.phase !== 'battle') return;
    const winnerRole = otherRole(r);
    const nextLobby: LobbyState = {
      ...currentLobby,
      phase: 'done',
      result: { winner: winnerRole, reason: 'resign' },
    };
    const nextCommits: CommitState = {
      ...commitsRef.current,
      ...(r === 'host'
        ? { hostFleetReveal: fleetRef.current, hostSalt: saltRef.current ?? '' }
        : { guestFleetReveal: fleetRef.current, guestSalt: saltRef.current ?? '' }),
    };
    const row = matchRowRef.current;
    lobbyRef.current = nextLobby;
    commitsRef.current = nextCommits;
    setLobby(nextLobby);
    setCommits(nextCommits);
    fastLinkRef.current?.send({
      type: 'resolved',
      battle: battleRef.current,
      lobby: nextLobby,
      commits: nextCommits,
    });
    await updateMatchState(id, {
      lobbyPatch: { phase: 'done', result: { winner: winnerRole, reason: 'resign' } },
      commitsPatch:
        r === 'host'
          ? { hostFleetReveal: fleetRef.current, hostSalt: saltRef.current ?? '' }
          : { guestFleetReveal: fleetRef.current, guestSalt: saltRef.current ?? '' },
      status: 'finished',
      winnerUserId: winnerRole === 'host' ? row?.hostUserId ?? null : row?.guestUserId ?? null,
      turnUserId: null,
    });
  }, []);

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
    const nextFirst = otherRole(parsed.lobby.firstPlayer);
    const nextLobby: LobbyState = {
      ...parsed.lobby,
      phase: 'lobby',
      round: parsed.lobby.round + 1,
      firstPlayer: nextFirst,
      ready: { host: false, guest: false },
      setupLocked: { host: false, guest: false },
      startedAt: null,
      setupStartedAt: null,
      turnStartedAt: null,
      result: null,
    };
    localLockedRef.current = false;
    revealedSelfRef.current = false;
    handledPendingRef.current = '';
    pendingShotLockRef.current = false;
    setLastShotText(null);
    setMyFleet([]);
    saltRef.current = null;
    setCustomDraft([]);
    setMyPins([]);
    setNotice(null);
    playSfx('switch');
    await updateMatchState(id, {
      state: {
        lobby: nextLobby,
        battle: { turn: nextFirst, shots: [], sunkCounts: { host: 0, guest: 0 }, turnIndex: 0 },
        commits: { hostCommitHash: null, guestCommitHash: null },
        pendingShot: null,
        pendingSalvo: null,
      },
      status: 'playing',
      winnerUserId: null,
      turnUserId: nextFirst === 'host' ? fresh.hostUserId : fresh.guestUserId,
    });
  }, [applyMatch, claimFirstPlayer]);

  const myReady = lobby ? (role === 'host' ? lobby.ready.host : lobby.ready.guest) : false;
  const opponentReady = lobby ? (role === 'host' ? lobby.ready.guest : lobby.ready.host) : false;
  const opponentLocked = lobby
    ? role === 'host'
      ? lobby.setupLocked.guest
      : lobby.setupLocked.host
    : false;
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
  const isMyTurn = phase === 'battle' && role !== null && battle.turn === role;

  const setupRemaining =
    lobby?.phase === 'setup' && lobby.setupStartedAt && rules.setupTimerSec > 0
      ? Math.max(0, lobby.setupStartedAt + rules.setupTimerSec * 1000 - clockNowMs)
      : null;

  const turnRemaining =
    lobby?.phase === 'battle' && lobby.turnStartedAt && rules.turnTimerSec > 0
      ? Math.max(0, lobby.turnStartedAt + rules.turnTimerSec * 1000 - clockNowMs)
      : null;

  const lobbyStatus = !matchId
    ? 'Share the invite link to open the lobby.'
    : !matchRow?.guestUsername
      ? 'Waiting for the opponent to join the lobby…'
      : lobby?.phase === 'setup'
        ? 'Both Ready — place your fleet in secret, then press OK.'
        : lobby?.phase === 'battle'
          ? 'Battle started. Fleets stay hidden until sunk.'
          : 'Both players press Ready — setup starts together.';

  let statusTitle = '1v1 Online';
  let statusDetail = 'Create an invite link, or open one, to duel on hidden fleets.';
  if (joinError) {
    statusTitle = 'Match unavailable';
    statusDetail = joinError;
  } else if (phase === 'done' && lobby?.result) {
    statusTitle = lobby.result.winner === role ? 'You win!' : `${opponentName ?? 'Opponent'} wins`;
    statusDetail = `Your accuracy ${accuracyOf(myShots, role ?? 'host')}% · fleets revealed below.`;
  } else if (phase === 'battle') {
    statusTitle = isMyTurn ? 'Your turn — fire!' : `${opponentName ?? 'Opponent'} is firing…`;
    statusDetail = `${lastShotText ?? (isMyTurn ? 'Click the enemy radar.' : 'Waiting for their shot to resolve.')}${turnRemaining !== null ? ` · ⏱ ${Math.ceil(turnRemaining / 1000)}s` : ''}`;
  } else if (lobby?.phase === 'setup') {
    statusTitle = myLocked ? 'Fleet locked ✓' : 'Deploy your fleet';
    statusDetail = opponentLocked ? 'Opponent locked. Waiting for you…' : 'Opponent is still placing…';
  } else if (matchId && lobby) {
    statusTitle = 'Lobby';
    statusDetail = lobbyStatus;
  }

  return (
    <div className="battleship-root">
      <aside className="battleship-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} disabled={phase === 'battle'} />

        {role !== 'guest' && (
          <InvitePanel
            gameId="battleship"
            initialState={
              {
                lobby: createLobby(claimFirstPlayer, getAuthUsername() ?? 'unknown'),
                battle: { turn: claimFirstPlayer, shots: [], sunkCounts: { host: 0, guest: 0 }, turnIndex: 0 },
                commits: { hostCommitHash: null, guestCommitHash: null },
                pendingShot: null,
              } as unknown as Record<string, unknown>
            }
            onMatchCreated={(id) => {
              lobbyRef.current = null;
              battleRef.current = { turn: claimFirstPlayer, shots: [], sunkCounts: { host: 0, guest: 0 }, turnIndex: 0 };
              commitsRef.current = { hostCommitHash: null, guestCommitHash: null };
              localLockedRef.current = false;
              revealedSelfRef.current = false;
              handledPendingRef.current = '';
              pendingShotLockRef.current = false;
              setLobby(null);
              setBattle(battleRef.current);
              setMyFleet([]);
              setCustomDraft([]);
              setMyPins([]);
              setLastShotText(null);
              matchIdRef.current = id;
              roleRef.current = 'host';
              setMatchId(id);
              setRole('host');
              setJoinError(null);
            }}
          />
        )}

        {matchId && lobby && (
          <div className="battleship-panel">
            <div className="battleship-player-row">
              <span>{myName} (you)</span>
              <span className={myReady ? 'battleship-ready-yes' : ''}>{myReady ? '✓ Ready' : '…'}</span>
            </div>
            <div className="battleship-player-row">
              <span>
                <ChatTrigger username={opponentName} userId={opponentUserId}>
                  {opponentName ?? 'Opponent (waiting…)'}
                </ChatTrigger>
              </span>
              <span className={opponentReady ? 'battleship-ready-yes' : ''}>{opponentReady ? '✓ Ready' : '…'}</span>
            </div>
            <p className="battleship-detail">
              Round {lobby.round} · {lobby.firstPlayer === 'host' ? 'Host' : 'Guest'} fires first
              {lobby.phase === 'setup' && setupRemaining !== null ? ` · setup ${formatClock(setupRemaining)}` : ''}
            </p>
            <RulesPills
              rules={rulesPick}
              disabled={role !== 'host' || lobby.phase !== 'lobby'}
              onChange={setRulesOnline}
            />
            <button
              type="button"
              className={`btn ${myReady ? 'btn-primary' : ''}`}
              disabled={!matchId || lobby.phase !== 'lobby'}
              onClick={() => void setReady()}
            >
              {myReady ? 'Cancel Ready' : 'Ready'}
            </button>
            <p className="battleship-detail">{lobbyStatus}</p>
          </div>
        )}

        {lobby?.phase === 'setup' && (
          <div className="battleship-panel">
            <span className="battleship-stat-label">
              Your fleet ({myFleet.filter((ship) => ship.cells.length === SHIP_BY_ID[ship.id].length).length}/5)
              {setupRemaining !== null ? ` · ⏱ ${formatClock(setupRemaining)}` : ''}
            </span>
            <FleetRoster fleet={myFleet} selectedShip={selectedShip} onPick={pickShip} />
            <div className="battleship-actions">
              <button
                type="button"
                className="btn"
                disabled={myLocked}
                onClick={() => {
                  setMyFleet(generateFleet(rules));
                  setCustomDraft([]);
                  playSfx('confirmation');
                }}
              >
                {rules.fleetMode === 'custom-8way' ? '⚡ Random Shapes' : '⚡ Auto-Place'}
              </button>
              {rules.fleetMode === 'classic' ? (
                <button type="button" className="btn" disabled={myLocked} onClick={() => setHorizontal((prev) => !prev)}>
                  ↻ Rotate
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={myLocked}
                  onClick={() => {
                    setCustomDraft([]);
                    setMyFleet((prev) => prev.filter((ship) => ship.id !== selectedShip));
                  }}
                >
                  ↺ Clear Ship
                </button>
              )}
            </div>
            <button type="button" className="btn btn-primary" disabled={!complete || myLocked} onClick={lockFleet}>
              {myLocked ? 'Locked ✓' : `OK · Lock Fleet (${myFleet.filter((ship) => ship.cells.length === SHIP_BY_ID[ship.id].length).length}/5)`}
            </button>
            <p className="battleship-detail">
              {rules.fleetMode === 'classic'
                ? 'Click to place · R / right-click rotates.'
                : 'Click/drag adjacent cells (8-way).'}
            </p>
          </div>
        )}

        {phase === 'battle' && (
          <div className="battleship-panel">
            <span className="battleship-stat-label">Enemy fleet</span>
            {SHIP_DEFS.map((def) => {
              const sunk = sunkEnemy.some((ship) => ship.id === def.id);
              return (
                <div key={def.id} className="battleship-roster-item battleship-roster-item-static">
                  <span className="battleship-roster-code" style={{ color: def.color }}>{def.id}</span>
                  <span>{def.name} [{def.length}]</span>
                  <span className={sunk ? 'battleship-sunk-label' : ''}>{sunk ? 'SUNK' : 'afloat'}</span>
                </div>
              );
            })}
            {rules.firingMode === 'salvo' && isMyTurn && (
              <>
                <p className="battleship-detail">
                  Salvo: pin {myPins.length}/{salvoAllowance} targets, then fire.
                </p>
                <button type="button" className="btn btn-primary" disabled={myPins.length !== salvoAllowance} onClick={fireSalvo}>
                  🚀 Fire Salvo
                </button>
              </>
            )}
            <button type="button" className="btn" onClick={() => void resign()}>
              🏳 Resign
            </button>
          </div>
        )}

        <div className="battleship-panel">
          <span className="battleship-stat-label">Status</span>
          <span className="battleship-stat-value">{statusTitle}</span>
          <p className="battleship-detail">{statusDetail}</p>
          <GameHud
            score={score}
            best={best}
            stats={[
              { label: 'Enemy Ships', value: `${onlineAliveEnemyShips}/${SHIP_DEFS.length}` },
              { label: 'Accuracy', value: `${onlineAccuracy}%` },
              { label: 'Turn', value: onlineTurnLabel },
            ]}
          />
          {notice && (
            <p className="battleship-notice" role="alert">
              {notice}
            </p>
          )}
          {phase === 'done' && (
            <button type="button" className="btn btn-primary" onClick={() => void backToLobby()}>
              Return to lobby
            </button>
          )}
          {phase === 'done' && <p className="battleship-detail">Next round the other player fires first.</p>}
        </div>
      </aside>

      <div className="battleship-play">
        {lobby?.phase === 'setup' ? (
          <div className="battleship-board-wrap battleship-board-wrap-single">
            <BattleshipCanvas
              size={rules.gridSize}
              fleet={myFleet}
              shotsByKey={new Map()}
              sunkShips={[]}
              view="setup"
              interactive={!myLocked}
              selectedShip={selectedShip}
              ghostCells={ghost.cells}
              ghostValid={ghost.valid}
              revealedFleet={null}
              customDraft={rules.fleetMode === 'custom-8way' ? customDraft : []}
              hover={hover}
              onCell={handleSetupCell}
              onHover={setHover}
              onRightClick={handleRightClick}
              onDragCell={(point, dragMode) => {
                if (rules.fleetMode === 'custom-8way') handleSetupCell(point, dragMode);
              }}
            />
            {myLocked && (
              <div className="battleship-locked-veil">
                ✓ Fleet locked — waiting for opponent…
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="battleship-mobile-tabs">
              <button
                type="button"
                className={`btn ${mobileTab === 'target' ? 'btn-primary' : ''}`}
                onClick={() => setMobileTab('target')}
              >
                🎯 Enemy radar
              </button>
              <button
                type="button"
                className={`btn ${mobileTab === 'own' ? 'btn-primary' : ''}`}
                onClick={() => setMobileTab('own')}
              >
                🛡 My fleet ({TOTAL_HP - hitsOnFleet(myFleet, enemyShots).size}/{TOTAL_HP})
                {enemyShotFlash ? ' ●' : ''}
              </button>
            </div>
            <div className="battleship-battle">
              <div className={`battleship-board-pane ${mobileTab === 'own' ? 'battleship-board-pane-mobile-hidden' : ''}`}>
                <span className="battleship-pane-label">🎯 Enemy radar (fire here)</span>
                <div className="battleship-board-wrap">
                  <BattleshipCanvas
                    size={rules.gridSize}
                    fleet={[]}
                    shotsByKey={myShotMap}
                    sunkShips={sunkEnemy}
                    view="target"
                    interactive={isMyTurn}
                    selectedShip={null}
                    ghostCells={[]}
                    ghostValid
                    revealedFleet={revealedEnemyFleet}
                    customDraft={[]}
                    salvoPins={rules.firingMode === 'salvo' ? myPins : []}
                    hover={hover}
                    onCell={handleBattleCell}
                    onHover={setHover}
                  />
                </div>
              </div>
              <div
                className={`battleship-board-pane battleship-board-pane-own ${mobileTab === 'target' ? 'battleship-board-pane-mobile-hidden' : ''}`}
              >
                <span className="battleship-pane-label">
                  🛡 Your fleet · HP {TOTAL_HP - hitsOnFleet(myFleet, enemyShots).size}/{TOTAL_HP}
                </span>
                <div className="battleship-board-wrap">
                  <BattleshipCanvas
                    size={rules.gridSize}
                    fleet={myFleet}
                    shotsByKey={enemyShotMap}
                    sunkShips={sunkMine}
                    view="own"
                    interactive={false}
                    selectedShip={null}
                    ghostCells={[]}
                    ghostValid
                    revealedFleet={null}
                    customDraft={[]}
                    hover={null}
                    onCell={() => undefined}
                    onHover={() => undefined}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

let nextBattleshipFirstPlayer: Role = 'host';
let hasMountedBattleship = false;

function advanceBattleshipFirstPlayer(current: Role): Role {
  nextBattleshipFirstPlayer = otherRole(current);
  return nextBattleshipFirstPlayer;
}

export default function Battleship(_props: GameComponentProps) {
  const [mode, setMode] = useState<UiMode>(() => {
    const { matchId, mode: urlMode } = parseMatchParams();
    return matchId && urlMode === 'online' ? '1v1' : 'solo';
  });
  const [firstPlayer, setFirstPlayer] = useState<Role>(() => nextBattleshipFirstPlayer);
  const starterSettledRef = useRef(false);

  useLayoutEffect(() => {
    if (starterSettledRef.current) return;
    starterSettledRef.current = true;
    if (!hasMountedBattleship) {
      hasMountedBattleship = true;
      return;
    }
    setFirstPlayer((current) => advanceBattleshipFirstPlayer(current));
  }, []);

  const handleModeChange = (next: UiMode) => {
    setMode(next);
    playSfx('switch');
  };

  if (mode === 'solo') {
    return (
      <SoloGame mode={mode} onModeChange={handleModeChange} />
    );
  }

  return (
    <OnlineGame
      key={`online-${firstPlayer}`}
      claimFirstPlayer={firstPlayer}
      mode={mode}
      onModeChange={handleModeChange}
    />
  );
}
