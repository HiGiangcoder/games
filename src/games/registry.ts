import type { GameCategory, GameDefinition, GameMeta } from './types';
import { astralArcanaMeta } from './astral-arcana/meta';
import { snakeMeta } from './snake/meta';
import { blockStackMeta } from './block-stack/meta';
import { battleshipMeta } from './battleship/meta';
import { minesweeperMeta } from './minesweeper/meta';
import { ticTacToeMeta } from './tic-tac-toe/meta';
import { othelloMeta } from './othelo/meta';
import { echoVoyagerMeta } from './echo-voyager/meta';
import { EXTERNAL_GAME_CONFIGS, type ExternalGameConfig } from './external';
import { DISCOVERED_EXTERNAL_GAMES } from 'virtual:orz-external-games';

/**
 * Central game registry. Two sources are merged into one catalog:
 *
 * 1. Built-in native games — React components in this repo (lazy imports).
 * 2. Externally built games — `src/games/external.ts` (Godot/Unity/WebGL
 *    exports hosted in `public/games/<id>/` or anywhere over https).
 *
 * To add a native game: create `src/games/<id>/` + register a lazy load below.
 * To add an exported WebGL game: during development, copy the build into
 * `public/games/<id>/` and add one entry in `external.ts` — then rebuild/redeploy.
 */

const BUILTIN_GAMES: readonly GameDefinition[] = [
  { ...astralArcanaMeta, load: () => import('./astral-arcana/AstralArcana') },
  { ...snakeMeta, load: () => import('./snake/SnakeGame') },
  { ...blockStackMeta, load: () => import('./block-stack/BlockStack') },
  { ...battleshipMeta, load: () => import('./battleship/Battleship') },
  { ...minesweeperMeta, load: () => import('./minesweeper/Minesweeper') },
  { ...ticTacToeMeta, load: () => import('./tic-tac-toe/TicTacToe') },
  { ...othelloMeta, load: () => import('./othelo/Othello') },
  { ...echoVoyagerMeta, load: () => import('./echo-voyager/EchoVoyager') },
];

function embedDefinition(meta: ExternalGameConfig): GameDefinition {
  const { url, ...rest } = meta;
  return {
    ...rest,
    url,
    load: async () => {
      const { createEmbeddedGame } = await import('./EmbeddedGame');
      return { default: createEmbeddedGame(meta) };
    },
  };
}

let cachedGames: readonly GameDefinition[] | null = null;

function buildCatalog(): readonly GameDefinition[] {
  const seen = new Set<string>();
  const games: GameDefinition[] = [];
  const push = (game: GameDefinition) => {
    if (seen.has(game.id)) return;
    seen.add(game.id);
    games.push(game);
  };
  for (const game of BUILTIN_GAMES) push(game);
  for (const config of DISCOVERED_EXTERNAL_GAMES) push(embedDefinition(config));
  for (const config of EXTERNAL_GAME_CONFIGS) push(embedDefinition(config));
  return games;
}

/** All games (built-in + auto-discovered `public/games/<id>/orz-game.json` + manual `external.ts`). */
export function getAllGames(): readonly GameDefinition[] {
  if (!cachedGames) cachedGames = buildCatalog();
  return cachedGames;
}

/** Built-in + externally built games — the published catalog. */
export const GAMES: readonly GameDefinition[] = buildCatalog();

export const CATEGORY_LABELS: Record<GameCategory, string> = {
  arcade: 'Arcade',
  puzzle: 'Puzzle',
  action: 'Action',
  strategy: 'Strategy',
  casual: 'Casual',
};

export function getGameById(id: string | undefined): GameDefinition | undefined {
  if (!id) return undefined;
  return getAllGames().find((game) => game.id === id);
}

export function getAvailableCategories(games: readonly GameMeta[] = getAllGames()): GameCategory[] {
  const seen = new Set<GameCategory>();
  for (const game of games) {
    seen.add(game.category);
  }
  return Array.from(seen);
}
