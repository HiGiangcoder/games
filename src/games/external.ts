import type { GameMeta } from './types';

/**
 * Externally built games (Godot / Unity / WebGL exports, itch.io embeds, …)
 * that are published for EVERY visitor of the hub.
 *
 * To add one:
 * 1. Export your game for Web (Godot: Export → Web; Unity: Build → WebGL).
 * 2. Copy the exported folder into `public/games/<your-game-id>/` so it is
 *    served from `/games/<your-game-id>/index.html` — or host it anywhere
 *    over https and use that URL instead.
 * 3. Add an entry below. It automatically appears on the hub and gets its
 *    own `/play/<id>` page — no registry edits, no React component needed.
 * 4. Rebuild/redeploy (copied `public/` files and this config are part of the build).
 */

export interface ExternalGameConfig extends GameMeta {
  source: 'webgl' | 'iframe';
  url: string;
}

export const EXTERNAL_GAME_CONFIGS: readonly ExternalGameConfig[] = [
  {
    id: 'example-webgl',
    title: 'Example WebGL Game',
    tagline: 'Demo embed: click the pad to send a score back to the hub.',
    description:
      'Sample externally-hosted game shipped in public/games/example-webgl/. Replace this entry (and that folder) with your own Godot/Unity WebGL export — see src/games/_template/README.md.',
    category: 'casual',
    tags: ['webgl', 'embed', 'demo'],
    accentColor: '#a855f7',
    icon: '🧪',
    controls: [
      { keys: 'Click / Tap', action: 'Add 10 points (sends orz:score)' },
      { keys: 'R', action: 'Reset the pad (in-game shortcut)' },
    ],
    supportsTouch: true,
    status: 'playable',
    source: 'webgl',
    engine: 'HTML5 (sample)',
    url: '/games/example-webgl/index.html',
  },
];
