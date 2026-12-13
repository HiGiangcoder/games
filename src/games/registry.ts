import type { ComponentType } from 'react';
import type { GameCategory, GameDefinition, GameMeta } from './types';
import type { GameComponentProps } from './types';
import { EXTERNAL_GAME_CONFIGS, type ExternalGameConfig } from './external';
import { DISCOVERED_EXTERNAL_GAMES, DISCOVERED_NATIVE_GAMES } from 'virtual:orz-external-games';

/**
 * Central game catalog. Everything is discovered — nobody edits this file
 * to add a game:
 *
 * 1. Native: drop a folder `src/games/<id>/` with a `config.yml` (mostly
 *    description copy) beside your entry component. Detected at build time
 *    by the Vite plugin and lazy-loaded through the glob below.
 * 2. Drop-in builds: `public/games/<id>/config.yml` + exported `index.html`.
 * 3. Remote embeds: an entry in `external.ts` (games hosted on another domain).
 */

const nativeLoaders = import.meta.glob<{ default: ComponentType<GameComponentProps> }>('./*/*.tsx');

function nativeDefinition(folderName: string, entry: string, manifest: GameMeta): GameDefinition {
  const key = `./${folderName}/${entry}`;
  const loader = nativeLoaders[key];
  return {
    ...manifest,
    source: 'native',
    load: async () => {
      if (!loader) throw new Error(`Native game entry not found: ${key}`);
      return loader();
    },
  };
}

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
  for (const config of DISCOVERED_NATIVE_GAMES) {
    push(nativeDefinition(config.folderName, config.entry, config.manifest));
  }
  for (const config of DISCOVERED_EXTERNAL_GAMES) push(embedDefinition(config));
  for (const config of EXTERNAL_GAME_CONFIGS) push(embedDefinition(config));
  return games;
}

/** All games (native `config.yml` + auto-discovered `public/games/<id>/config.yml` + manual `external.ts`). */
export function getAllGames(): readonly GameDefinition[] {
  if (!cachedGames) cachedGames = buildCatalog();
  return cachedGames;
}

/** Native + externally built games — the published catalog. */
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
