# Contributing to ORZ Games

Thank you for your interest in contributing to **ORZ Games** (`https://games.orzntg.id.vn`) — a modular multi-game web arcade built with **Vite + React + TypeScript**.

Whether you want to build a brand-new mini-game, polish an existing one, improve the hub UI, or fix a bug, contributions are very welcome!

---

## Ways to Contribute

- **Add a new game** under `src/games/<game-id>/`
- **Improve existing games** (gameplay feel, balance, mobile/touch controls, visuals, performance, accessibility)
- **Enhance the hub & shared shell** (`src/pages/`, `src/components/`, `src/lib/`, `src/styles/`)
- **Report bugs or suggest new game ideas** via [GitHub Issues](https://github.com/HiGiangcoder/games/issues)
- **Improve documentation**

---

## Getting Started

### Prerequisites

- **Node.js 22+** (matches the `node:22-alpine` build environment in `Dockerfile`)
- **npm**
- **Git**

### Local Setup

1. Fork the repository on GitHub and clone your fork:

   ```bash
   git clone https://github.com/<your-username>/games.git
   cd games
   ```

2. Add the upstream remote so you can stay up to date:

   ```bash
   git remote add upstream https://github.com/HiGiangcoder/games.git
   ```

3. Install dependencies and start the development server:

   ```bash
   npm install
   npm run dev
   ```

   Vite will start locally at `http://localhost:5173`.

### Useful Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with HMR |
| `npm run typecheck` | Run strict TypeScript checking (`tsc -b --noEmit`) |
| `npm run build` | Typecheck and build production assets to `dist/` |
| `npm run preview` | Preview the production build at `http://127.0.0.1:8067` |

### Optional: Test with Docker

If your change affects build output, Nginx routing, or deployment config, you can test the production container locally:

```bash
docker compose up -d --build
curl http://127.0.0.1:8067/health
```

---

## Project Structure

```text
src/
├── components/           # Shared UI (Header, GameCard, GameShell, ErrorBoundary)
├── games/
│   ├── types.ts          # GameMeta, GameComponentProps, GameDefinition types
│   ├── registry.ts       # Central lazy-loaded game catalog
│   ├── _template/        # Starter template guide for new games
│   └── snake/            # Reference implementation (Neon Snake)
├── lib/
│   └── storage.ts        # Namespaced localStorage & high-score helpers
├── pages/                # HomePage (/), GamePage (/play/:gameId), NotFoundPage
└── styles/
    └── global.css        # Shared CSS theme tokens & base styles
```

The `@/` path alias maps to `src/` (configured in `tsconfig.app.json` and `vite.config.ts`).

---

## Adding a New Game

> There is **no "Add Game" button on the website**. Adding a game is a
> development-time task: edit the repo, rebuild (`npm run build`), and redeploy.
> Two routes are supported — native (React) and externally built (Godot/Unity/WebGL).

Each game lives in its own isolated directory and is lazy-loaded via `src/games/registry.ts`, allowing Vite to code-split every game into its own bundle. You can also check `src/games/_template/README.md` and `src/games/snake/` as references.

### Step 1: Create the game folder

Create `src/games/<game-id>/` using a short, unique, lowercase `kebab-case` slug (used for `/play/<game-id>` and the `localStorage` namespace).

Include at least:

- `meta.ts` — static metadata (`GameMeta`)
- `<GameName>.tsx` — default-exported React component accepting `GameComponentProps`
- `<GameName>.css` (optional) — game-specific styles

### Step 2: Export metadata in `meta.ts`

```ts
import type { GameMeta } from '../types';

export const myGameMeta: GameMeta = {
  id: 'my-game',
  title: 'My Game',
  tagline: 'One-sentence hook displayed on the Hub card.',
  description: 'Short description shown beneath the game stage.',
  category: 'arcade', // 'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual'
  tags: ['fast', 'classic'],
  accentColor: '#38bdf8',
  icon: '⚡',
  supportsTouch: true,
  status: 'playable', // 'playable' | 'beta' | 'coming-soon'
  controls: [
    { keys: '← ↑ ↓ → / WASD', action: 'Move' },
    { keys: 'Space / P', action: 'Pause / Resume' },
  ],
};
```

### Step 3: Build the game component

```tsx
import { useEffect } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';

const storage = createGameStorage('my-game');

export default function MyGame({ onScoreChange, onHighScoreChange }: GameComponentProps) {
  useEffect(() => {
    onScoreChange?.(0);
    onHighScoreChange?.(storage.getHighScore());
  }, [onHighScoreChange, onScoreChange]);

  // When a score updates:
  // onScoreChange?.(nextScore);
  // if (storage.saveHighScore(nextScore)) {
  //   onHighScoreChange?.(nextScore);
  // }

  return <div>My Game</div>;
}
```

### Step 4: Register the game

Add your game to `GAMES` in `src/games/registry.ts` using a dynamic `import()` so it stays code-split:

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

Once registered, the game automatically appears on the Hub, receives `/play/<game-id>`, and integrates with `GameShell` (Score/Best HUD, Controls bar, Restart, Fullscreen, and `ErrorBoundary`).

### Externally built games (Godot / Unity / WebGL / HTML5 export)

No React code needed. Export for the web in your engine, then:

1. **Export** — Godot: *Project → Export → Web*; Unity: *Build → WebGL*. Keep
   the whole exported folder together (`index.html` + loader + `.wasm` +
   `.pck`/`.data`). Test through a web server first — `file://` won't work.
2. **Host** — copy the folder into `public/games/<game-id>/` (served at
   `/games/<game-id>/index.html`, recommended: same-origin, wasm headers
   handled by `docker/nginx.conf`), or host it anywhere over https.
3. **Register** — add one entry to `src/games/external.ts`:

   ```ts
   {
     id: 'my-game',
     title: 'My Game',
     tagline: 'One-sentence hook for the card.',
     description: 'Longer description.',
     category: 'arcade', // 'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual'
     tags: ['webgl'],
     accentColor: '#38bdf8',
     icon: '🚀',
     controls: [{ keys: 'WASD', action: 'Move' }],
     supportsTouch: true,
     status: 'playable', // 'playable' | 'beta' | 'coming-soon'
     source: 'webgl',   // or 'iframe' for a plain web page embed
     engine: 'Godot',   // shown as a badge on the card
     url: '/games/my-game/index.html',
   }
   ```
4. **Rebuild & redeploy** — `npm run build` (and `docker compose up -d --build`
   for production). Copied `public/` files and `external.ts` are part of the
   build, so the game only goes live after rebuilding. During development
   `npm run dev` / `npm run preview` serve `public/` directly.

### Reporting a score back to the hub (externally built games only)

From inside the game page, post a message to the hub:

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
paths by `docker/nginx.conf`, but those headers only apply to pages served
from those paths, not to external hosts.

---

## Game Design & Quality Guidelines

To keep all games fast, reliable, and cohesive:

- **Stay self-contained:** Keep all game logic, helper modules, styles, and assets inside `src/games/<game-id>/`. Do not statically import your game component into shared modules outside `registry.ts`'s lazy `load()` callback.
- **Clean up side effects:** Clicking **Restart** in `GameShell` remounts your game component with a new React `key`. Always clean up `requestAnimationFrame`, `setInterval`/`setTimeout`, event listeners (`keydown`, `resize`, etc.), and audio nodes in `useEffect` cleanup functions.
- **Use namespaced storage:** Always use `createGameStorage('<game-id>')` from `@/lib/storage` instead of calling `localStorage` directly. It safely namespaces keys (`orz-games:<game-id>:<key>`) and handles private-browsing/quota errors.
- **Prevent stray page scrolling:** Call `event.preventDefault()` on gameplay keys like Arrow keys and `Space` while the game is active so the page does not jump.
- **Match the visual theme & scope your CSS:** Reuse CSS variables and utility classes from `src/styles/global.css` (`--bg-surface`, `--text-primary`, `--accent-primary`, `.btn`, `.kbd`, etc.), and prefix custom CSS classes with your game ID (e.g., `.snake-stage`) to avoid global class collisions.
- **Responsive & fullscreen friendly:** Ensure the game scales cleanly inside `.game-shell-stage` on both desktop and mobile screens, as well as in fullscreen mode. If you set `supportsTouch: true`, provide working touch/swipe or on-screen controls.
- **Keep dependencies minimal:** Prefer React, TypeScript, HTML5 Canvas/SVG, and native browser APIs over heavy third-party packages. Discuss any new npm dependency in an issue or PR description before adding it.
- **Asset licensing:** Only include original work or assets with licenses compatible with this repository's MIT License.

---

## Code Standards

- **Strict TypeScript:** `tsconfig.app.json` enforces `strict`, `noUnusedLocals`, `noUnusedParameters`, and `noFallthroughCasesInSwitch`. Code must pass `npm run typecheck` and `npm run build` with zero errors.
- **Use the `@/` alias** for imports from `src/` (e.g., `import { createGameStorage } from '@/lib/storage';`).
- **Keep PRs focused:** Submit one game, feature, or bug fix per pull request so reviews stay fast and straightforward.

---

## Submitting a Pull Request

1. Sync your local `main` branch with `upstream/main` and create a descriptive branch:

   ```bash
   git checkout main
   git pull upstream main
   git checkout -b feat/add-my-game
   ```

   Suggested branch prefixes: `feat/`, `fix/`, `docs/`, `refactor/`, `chore/`.

2. Commit your changes with clear, concise commit messages.
3. Verify your changes locally:

   ```bash
   npm run typecheck
   npm run build
   npm run preview
   ```

4. Push your branch to your fork and open a Pull Request against `main`.

> **Note:** Merging into `main` automatically triggers `.github/workflows/deploy.yml`, which builds the Docker image and deploys directly to `https://games.orzntg.id.vn`. Please test thoroughly before opening a PR.

### PR Checklist

- [ ] `npm run typecheck` passes with no errors
- [ ] `npm run build` succeeds cleanly
- [ ] Tested in `npm run preview` with no browser console errors
- [ ] Verified **Restart**, **Fullscreen**, and **Controls** toggle in `GameShell`
- [ ] Verified high-score persistence across page reloads (for scored games)
- [ ] Tested mobile/touch layout (if `supportsTouch: true` or UI was modified)
- [ ] No unintended edits to unrelated games or deployment files

---

## Reporting Bugs & Suggesting Features

When opening an [issue](https://github.com/HiGiangcoder/games/issues), please include:

- **For bugs:** Which game/page is affected, steps to reproduce, expected vs. actual behavior, browser/OS/device details, and any console errors or screenshots.
- **For game ideas or enhancements:** A brief description of the gameplay loop, controls (desktop & mobile), and why it fits ORZ Games.

---

## License

By contributing to ORZ Games, you agree that your contributions will be licensed under the project's [MIT License](LICENSE).
