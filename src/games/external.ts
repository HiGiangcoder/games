import type { GameMeta } from './types';

/**
 * Manual registry for remote externally-hosted games (e.g. itch.io or another
 * HTTPS domain).
 *
 * For Unity / Godot / HTML5 WebGL exports hosted inside this repo, you do NOT
 * need to edit this file! Simply drop your build into
 * `public/games/<your-game-id>/` with a `config.yml` (+ optional `README.md`),
 * and Vite auto-discovers it and injects `/sdk/orz-sdk.js` automatically.
 *
 * See `plugins/README.md` and `public/games/README.md` for full guides.
 */

export interface ExternalGameConfig extends GameMeta {
  source: 'webgl' | 'iframe';
  url: string;
}

export const EXTERNAL_GAME_CONFIGS: readonly ExternalGameConfig[] = [];
