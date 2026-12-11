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
