/**
 * TypeScript definitions for the ORZ Games Universal WebGL SDK (`/sdk/orz-sdk.js`).
 */

export interface OrzPlayerInfo {
  username: string | null;
  userId: string | null;
  displayName: string | null;
  avatar: string | null;
}

export interface OrzStat {
  label: string;
  value: string | number;
}

export type OrzRole = 'host' | 'guest';
export type OrzTransportMode = 'p2p' | 'relay';
export type OrzMatchStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';

export interface OrzMatchInfo {
  matchId: string;
  role: OrzRole;
  hostUsername: string;
  guestUsername: string | null;
  status: OrzMatchStatus;
  state: Record<string, unknown>;
  inviteLink: string;
}

export interface OrzInitSnapshot {
  gameId: string;
  title: string;
  player: OrzPlayerInfo;
  highScore: number;
  storage: Record<string, unknown>;
  multiplayerMode: 'offline' | 'online' | 'both';
  urlMode: 'solo' | 'online';
  isOnlineEnabled: boolean;
  transport: OrzTransportMode;
  match: OrzMatchInfo | null;
  isEmbedded: boolean;
}

export interface OrzPeerMessage<T = unknown> {
  from: OrzRole;
  payload: T;
}

export interface OrzStorageApi {
  get<T = unknown>(key: string, fallback?: T): T;
  set(key: string, value: unknown): Promise<{ key: string }>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
  all(): Record<string, unknown>;
}

export interface OrzNetApi {
  createRoom(initialState?: Record<string, unknown>): Promise<OrzMatchInfo>;
  joinRoom(matchId: string): Promise<OrzMatchInfo>;
  leaveRoom(): Promise<void>;
  send(payload: unknown): boolean;
  sendSnapshot(channel: string, payload: unknown): boolean;
  setState(
    statePatch: Record<string, unknown>,
    options?: {
      replaceState?: Record<string, unknown>;
      status?: OrzMatchStatus;
      winnerRole?: OrzRole | 'draw' | null;
      awaitAck?: boolean;
    },
  ): Promise<OrzMatchInfo | null>;
  finishMatch(
    winnerRole: OrzRole | 'draw' | null,
    finalStatePatch?: Record<string, unknown>,
  ): Promise<OrzMatchInfo>;
  setInviteBarOpen(open: boolean): void;
  getMatch(): OrzMatchInfo | null;
  getRole(): OrzRole | null;
  isHost(): boolean;
  isConnected(): boolean;
  getTransport(): OrzTransportMode;
  onJoined(handler: (data: { match: OrzMatchInfo; transport: OrzTransportMode }) => void): () => void;
  onMatch(handler: (match: OrzMatchInfo) => void): () => void;
  onMessage<T = unknown>(handler: (msg: OrzPeerMessage<T>) => void): () => void;
  onTransport(handler: (mode: OrzTransportMode) => void): () => void;
  onLeft(handler: () => void): () => void;
  onError(handler: (err: { message: string }) => void): () => void;
}

export interface OrzSdk {
  readonly version: string;
  readonly isEmbedded: boolean;
  ready(): Promise<OrzInitSnapshot>;
  setScore(score: number): void;
  setHighScore(score: number): void;
  setStats(stats: OrzStat[]): void;
  playSfx(name: string): void;
  getPlayer(): OrzPlayerInfo;
  getHighScore(): number;
  getMode(): 'solo' | 'online';
  readonly storage: OrzStorageApi;
  readonly net: OrzNetApi;
  on(event: string, handler: (payload: unknown) => void): () => void;
  off(event: string, handler: (payload: unknown) => void): void;
}

declare global {
  interface Window {
    ORZ?: OrzSdk;
  }
}
