import type { ComponentType } from 'react';

export type GameCategory = 'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual';

export type GameStatus = 'playable' | 'beta' | 'coming-soon';

export interface GameControlHint {
  keys: string;
  action: string;
}

export interface GameComponentProps {
  /** Report the player's current live score to the shared GameShell HUD. */
  onScoreChange?: (score: number) => void;
  /** Report updates to the player's personal best score. */
  onHighScoreChange?: (highScore: number) => void;
}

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
}

export interface GameDefinition extends GameMeta {
  /** Lazy dynamic import so each game is code-split into its own bundle. */
  load: () => Promise<{ default: ComponentType<GameComponentProps> }>;
}
