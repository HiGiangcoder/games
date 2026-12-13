# Adding a New Game

Each game is an isolated module inside `src/games/<game-id>/` and is automatically code-split by Vite.

## 1. Create the game folder

Create `src/games/<game-id>/` with at least two files:

- `meta.ts` — static metadata (`GameMeta`) shown on the Hub and in `GameShell`.
- `<GameName>.tsx` — default-exported React component accepting `GameComponentProps`.

### Example `meta.ts`

```ts
import type { GameMeta } from '../types';

export const myGameMeta: GameMeta = {
  id: 'my-game',
  title: 'My Game',
  tagline: 'One-sentence hook for the card.',
  description: 'Longer description displayed beneath the game stage.',
  category: 'arcade',
  tags: ['fast', 'classic'],
  accentColor: '#38bdf8',
  icon: '⚡',
  supportsTouch: true,
  controls: [
    { keys: '← ↑ ↓ →', action: 'Move' },
    { keys: 'Space', action: 'Pause / Start' },
  ],
};
```

### Example `<GameName>.tsx`

```tsx
import type { GameComponentProps } from '../types';
import { createGameStorage } from '@/lib/storage';

const storage = createGameStorage('my-game');

export default function MyGame({ onScoreChange, onHighScoreChange }: GameComponentProps) {
  // Call onScoreChange?.(score) whenever score changes.
  // Call storage.saveHighScore(score) & onHighScoreChange?.(best) on new records.
  return <div>My Game Canvas / UI</div>;
}
```

## 2. Register the game

Add an entry in `src/games/registry.ts`:

```ts
import { myGameMeta } from './my-game/meta';

export const GAMES: readonly GameDefinition[] = [
  // ...existing games
  {
    ...myGameMeta,
    load: () => import('./my-game/MyGame'),
  },
];
```

That's it — the game will immediately appear on the Hub, get its own `/play/my-game` route, share the `GameShell` HUD/fullscreen/restart controls, and persist high scores in `localStorage`.

## 3. Embed an exported game (Unity / Godot / HTML5 WebGL)

No React component and no edits to `index.html`, `registry.ts`, or `external.ts` needed!
Simply drop your WebGL export into `public/games/<your-game-id>/` with a **`config.yml`** and an optional **`README.md`** — Vite (`scripts/vite-orz-games-plugin.ts`) **auto-discovers** it, renders your `README.md` below the game stage, and auto-injects `/sdk/orz-sdk.js`!

### Minimal `public/games/<your-game-id>/config.yml`

```yaml
title: My Game
tagline: Short one-line hook for the card.
category: arcade
mode: offline # offline | online | both
icon: 🚀
controls:
  - keys: WASD
    action: Move
```

### Ready-made Engine Plugins (Offline + Online 1v1)
- **Godot 4:** Copy `plugins/godot/addons/orz_sdk/` into your Godot project and enable the **ORZ Games SDK** plugin.
- **Unity WebGL:** Install `plugins/unity/OrzGamesSDK/package.json` via Unity Package Manager (includes `OrzSDK.cs`, `OrzSDK.jslib`, and the `ORZ` WebGL Template).
- **HTML5 / JS / TS:** Call `window.ORZ.*` (auto-injected; types in `plugins/sdk/orz-sdk.d.ts`).

### Optional 1-Command CLI

```bash
npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode both
npm run game:validate
npm run dev
```

See `CONTRIBUTING.md`, `plugins/README.md`, `public/games/README.md`, and `public/games/example-webgl/` for full working examples.
For remote third-party HTTPS embeds (e.g. itch.io), add an entry to `src/games/external.ts`.
