import type { ComponentType } from 'react';

export type GameCategory = 'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual';

export type GameStatus = 'playable' | 'beta' | 'coming-soon';

export interface GameControlHint {
  keys: string;
  action: string;
}

/**
 * Props handed to every game component — deliberately empty.
 *
 * The hub knows nothing about a game's scoring. A game keeps its own
 * score/best/stats, renders them itself (see `GameHud`) and persists through
 * `createGameStorage('<id>')`. A game may extend this with its own props.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface GameComponentProps {}

export interface GameMeta {
  /** Unique URL slug (used in /play/:id and localStorage namespace). */
  id: string;
  title: string;
  tagline: string;
  description: string;
  category: GameCategory;
  tags: string[];
  /** Hex accent color used for card highlights and badges. */
  accentColor: string;
  /** Emoji or short visual mark shown on cards and in the header. */
  icon: string;
  controls: GameControlHint[];
  supportsTouch?: boolean;
  status?: GameStatus;
  /**
   * How the game is hosted.
   * - `native` (default): a first-party React component in this repo.
   * - `webgl`: an exported Godot/Unity/WebGL build loaded in an iframe.
   * - `iframe`: any other third-party page embedded in an iframe.
   */
  source?: 'native' | 'webgl' | 'iframe';
  /** Public URL of an embedded build (https URL or same-origin path like `/games/my-game/index.html`). Required when `source` is set. */
  url?: string;
  /** Engine/tool that produced the build, e.g. `Godot`, `Unity`, `HTML5`. Shown as a badge on the card. */
  engine?: string;
  /**
   * For embedded games: pause the hub/game background loop while playing
   * (embedded builds usually ship their own audio). Defaults to `true`
   * for embedded games.
   */
  muteBackgroundMusic?: boolean;
  /** Optional CSS aspect ratio hint for embedded builds (e.g. `"16 / 9"`). */
  aspectRatio?: string;
  /**
   * Minimum play-window size in px — a floor for the stage, never a fixed
   * size: it shrinks to fit smaller screens. Omit a dimension to keep the
   * default stage sizing for it.
   */
  window?: {
    width?: number;
    height?: number;
  };
  /**
   * Background-music playlist for this game (catalog track ids, see
   * `MUSIC_CATALOG` in Settings). Shuffles/loops within the set. Unknown ids
   * are ignored; absent/empty = hub soundtrack at this game's volume level.
   */
  music?: string[];
  /** Optional Markdown guide/description loaded from `public/games/<id>/README.md`. */
  readme?: string;
  /**
   * Optional multiplayer declaration for embedded WebGL games using the ORZ SDK:
   * - `offline`: single-player / local only (no online room bar).
   * - `online`: online 1v1 match powered by ORZ InvitePanel + WebRTC P2P/SSE bridge.
   * - `both`: supports both solo/offline play and 1v1 online rooms.
   */
  multiplayer?: {
    mode: 'offline' | 'online' | 'both';
    /** Show the built-in ORZ room/invite bar above the game iframe. Defaults to `true` for online/both. */
    showInviteBar?: boolean;
    maxPlayers?: number;
  };
}

export interface GameDefinition extends GameMeta {
  /** Lazy dynamic import so each game is code-split into its own bundle. */
  load: () => Promise<{ default: ComponentType<GameComponentProps> }>;
}
