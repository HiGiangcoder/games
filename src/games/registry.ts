import type { GameCategory, GameDefinition } from './types';
import { snakeMeta } from './snake/meta';

/**
 * Central game registry.
 *
 * To add a new game:
 * 1. Create a folder in `src/games/<your-game-id>/` with `meta.ts` and a default-exported component.
 * 2. Register it below with a lazy `load: () => import('./<your-game-id>/<GameComponent>')`.
 */
export const GAMES: readonly GameDefinition[] = [
  {
    ...snakeMeta,
    load: () => import('./snake/SnakeGame'),
  },
];

export const CATEGORY_LABELS: Record<GameCategory, string> = {
  arcade: 'Arcade',
  puzzle: 'Puzzle',
  action: 'Action',
  strategy: 'Strategy',
  casual: 'Casual',
};

export function getGameById(id: string | undefined): GameDefinition | undefined {
  if (!id) return undefined;
  return GAMES.find((game) => game.id === id);
}

export function getAvailableCategories(): GameCategory[] {
  const seen = new Set<GameCategory>();
  for (const game of GAMES) {
    seen.add(game.category);
  }
  return Array.from(seen);
}
