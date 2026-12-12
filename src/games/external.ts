import type { GameMeta } from './types';

/**
 * Manual registry for remote externally-hosted games (e.g. itch.io or another
 * HTTPS domain).
 *
 * For Unity / Godot / HTML5 WebGL exports hosted inside this repo, you do NOT
 * need to edit this file anymore! Simply drop your build into
 * `public/games/<your-game-id>/` with an `orz-game.json` manifest (or run
 * `npm run game:import -- --src <export-dir> --id <your-game-id>`), and Vite
 * auto-discovers it with zero merge conflicts.
 *
 * See `plugins/README.md` and `public/games/README.md` for full guides.
 */

export interface ExternalGameConfig extends GameMeta {
  source: 'webgl' | 'iframe';
  url: string;
}

export const EXTERNAL_GAME_CONFIGS: readonly ExternalGameConfig[] = [];
