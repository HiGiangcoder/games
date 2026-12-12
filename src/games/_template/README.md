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

No React component and no edits to `registry.ts` or `external.ts` needed!
Folders inside `public/games/<your-game-id>/` with an `orz-game.json` manifest are **auto-discovered** by Vite (`scripts/vite-orz-games-plugin.ts`).

### Ready-made Engine Plugins (Offline + Online 1v1)
- **Godot 4:** Copy `plugins/godot/addons/orz_sdk/` into your Godot project and enable the **ORZ Games SDK** plugin.
- **Unity WebGL:** Install `plugins/unity/OrzGamesSDK/package.json` via Unity Package Manager (includes `OrzSDK.cs`, `OrzSDK.jslib`, and the `ORZ` WebGL Template).
- **HTML5 / JS / TS:** Load `<script src="/sdk/orz-sdk.js"></script>` (types in `plugins/sdk/orz-sdk.d.ts`).

### Import in 1 Command

1. **Export** from your engine (*Godot → Export → Web* or *Unity → Build → WebGL* with Compression = `Disabled` or `Decompression Fallback` enabled).
2. **Import into ORZ Games:**
   ```bash
   # Offline single-player game:
   npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode offline

   # Online 1v1 (or Solo + Online 1v1) game with built-in InvitePanel & ~25ms WebRTC P2P:
   npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode both
   ```
3. **Validate & Run:**
   ```bash
   npm run game:validate
   npm run dev
   ```
   Open `/play/my-game`. Both `vite dev` and production Nginx send `COOP`/`COEP` headers for `/games/` so WASM threads (`SharedArrayBuffer`) work out of the box.

### SDK Quick Reference (`/sdk/orz-sdk.js`)

```js
// Offline: HUD score, personal best, extra HUD stats, persistent save storage
const init = await window.ORZ.ready();
window.ORZ.setScore(120);
window.ORZ.setHighScore(120);
window.ORZ.setStats([{ label: 'Wave', value: '3' }]);
await window.ORZ.storage.set('level', 2);

// Online 1v1: ~25ms WebRTC P2P DataChannel + SSE relay fallback + SQLite match state
window.ORZ.net.onJoined(({ match, transport }) => console.log(match.role, transport));
window.ORZ.net.onMessage(({ from, payload }) => console.log('from', from, payload));
window.ORZ.net.send({ type: 'move', x: 4, y: 2 });
window.ORZ.net.finishMatch('host', { winner: 'host' });
```

See `plugins/README.md`, `public/games/README.md`, and `public/games/example-webgl/` for full working examples.
For remote third-party HTTPS embeds (e.g. itch.io), add an entry to `src/games/external.ts`.
