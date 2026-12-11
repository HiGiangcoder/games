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

## 3. Embed an exported game (Godot / Unity / WebGL / itch.io)

No React component needed. Export for the web in your engine, host the
build, and register one config entry:

1. **Export** — Godot: *Export → Web*. Unity: *Build → WebGL*. Keep the
   whole exported folder together (`index.html` plus the loader, `.wasm`
   and `.pck`/`.data` files). Test it through a web server first — opening
   `index.html` via `file://` will not work.
2. **Host it** — either copy the folder into `public/games/<your-game-id>/`
   (served at `/games/<your-game-id>/index.html`, recommended: same-origin,
   wasm headers handled by `docker/nginx.conf`), or host it anywhere over
   https and reuse that URL.
3. **Register it** — add an entry to `src/games/external.ts`:

   ```ts
   {
     id: 'my-game',
     title: 'My Game',
     tagline: 'One-sentence hook for the card.',
     description: 'Longer description.',
     category: 'arcade',
     tags: ['webgl'],
     accentColor: '#38bdf8',
     icon: '🚀',
     controls: [{ keys: 'WASD', action: 'Move' }],
     supportsTouch: true,
     source: 'webgl',   // or 'iframe' for a plain web page embed
     engine: 'Godot',   // shown as a badge on the card
     url: '/games/my-game/index.html',
   }
   ```

4. **Rebuild/redeploy** (`npm run build`) — changed files under `public/`
   and `external.ts` are part of the build, so the new game only goes live
   after rebuilding. During development `npm run dev` / `npm run preview`
   serve `public/` directly, so you can iterate without Docker.

### Reporting a score back to the hub

From inside the game page (same-origin builds — the recommended setup):

```js
window.parent.postMessage({ type: 'orz:score', score: 1234 }, window.location.origin);
window.parent.postMessage({ type: 'orz:highscore', score: 1234 }, window.location.origin);
```

`orz:score` updates the live HUD; `orz:highscore` persists a personal best
through the normal namespaced storage. Use the hub's origin as the target
when the game is hosted on another domain. See
`public/games/example-webgl/index.html` for a working sample.

Caveats: remote hosts may send `X-Frame-Options`/`frame-ancestors` that
block embedding (the GameShell "Open ↗" button is the fallback). Builds
with wasm threads need the COOP/COEP headers — provided for `/games/`
paths, but remember those headers only apply to pages served from those
paths, not to external hosts.
