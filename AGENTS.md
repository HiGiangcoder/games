# AGENTS.md

Instructions and repository context for AI coding agents working on **ORZ Games** (`https://games.orzntg.id.vn`).

## Overview

ORZ Games is a modular multi-game browser arcade built with **Vite 6 + React 19 + React Router 7 + TypeScript 5.8** (`ES2022`). There is no backend; all game state and high scores persist client-side in `localStorage`. Production is served as a static SPA via Nginx in Docker.

## Commands & Verification

| Command | Purpose |
| --- | --- |
| `npm install` | Install dependencies (Node.js 22+ recommended, matching `Dockerfile`) |
| `npm run dev` | Start Vite dev server on `http://localhost:5173` |
| `npm run typecheck` | Run strict TypeScript check (`tsc -b --noEmit`) |
| `npm run build` | Typecheck and build production bundle into `dist/` |
| `npm run preview` | Preview production build at `http://127.0.0.1:8067` |

- **Mandatory verification:** No linter or automated test suite is configured yet. Always run `npm run typecheck && npm run build` after making code changes and confirm both exit with status `0`.
- **Docker check** (only when editing `Dockerfile`, `docker-compose.yml`, or `docker/nginx.conf`):
  ```bash
  docker compose up -d --build
  curl -fsS http://127.0.0.1:8067/health
  ```

## Repository Structure

```text
├── .github/workflows/deploy.yml  # Auto-deploys on push to main (GHCR + VPS via cloudflared)
├── docker/nginx.conf             # SPA fallback, gzip, cache headers, /health endpoint
├── Dockerfile                    # Multi-stage node:22-alpine -> nginx:1.27-alpine
├── docker-compose.yml            # Exposes 127.0.0.1:8067:80
└── src/
    ├── App.tsx                   # Routes: /, /play/:gameId, *
    ├── components/               # Header, GameCard, GameShell, ErrorBoundary
    ├── games/
    │   ├── types.ts              # GameMeta, GameComponentProps, GameDefinition
    │   ├── registry.ts           # Central game catalog (lazy dynamic imports)
    │   ├── _template/README.md   # Copy-paste guide for new games
    │   └── snake/                # Reference game implementation (Neon Snake)
    ├── lib/storage.ts            # Namespaced localStorage & high-score helpers
    ├── pages/                    # HomePage, GamePage, NotFoundPage
    └── styles/global.css         # Shared CSS design tokens and base utility classes
```

- Use the `@/` path alias for imports from `src/` (configured in `tsconfig.app.json` and `vite.config.ts`).

## Adding or Modifying a Game

Follow the existing modular plugin architecture (reference: `src/games/snake/` and `src/games/_template/README.md`):

1. Create an isolated folder `src/games/<game-id>/` using a unique lowercase `kebab-case` slug.
2. Add `meta.ts` exporting a `GameMeta` object (`src/games/types.ts`):
   - `category`: `'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual'`
   - `status`: `'playable' | 'beta' | 'coming-soon'`
   - Include accurate `controls`, `accentColor`, `icon`, `tags`, and `supportsTouch`.
3. Add `<GameName>.tsx` with a **default export** accepting `GameComponentProps`:
   - Call `onScoreChange?.(score)` on initial mount and whenever score changes.
   - Persist high scores with `createGameStorage('<game-id>')` and call `onHighScoreChange?.(best)` when a new record is set.
4. Register the game in `src/games/registry.ts` using a lazy import:
   ```ts
   {
     ...myGameMeta,
     load: () => import('./my-game/MyGame'),
   }
   ```
- **Code-splitting rule:** Only import `meta.ts` eagerly in `src/games/registry.ts`. Never statically import a game component outside its lazy `load()` callback.

## Key Invariants & Gotchas

- **Restart remounts the component:** `GamePage` resets a game by incrementing `sessionKey` on `<LazyGame key={sessionKey} />` and `<ErrorBoundary>`. Every game **must** clean up `requestAnimationFrame`, `setInterval`/`setTimeout`, `window`/`document` event listeners, observers, and audio contexts in `useEffect` cleanup functions to avoid leaks or duplicate loops.
- **Stage & Fullscreen layout:** Games mount inside `.game-shell-stage` (centered flex container, `min-height: 480px` desktop / `400px` at `<= 640px`, `overflow: hidden`). Fullscreen mode is applied directly to `.game-shell-stage`. Design game canvases/layouts to fit responsively within the stage and scale `<canvas>` buffers with `window.devicePixelRatio`.
- **Namespaced storage only:** Use `createGameStorage('<game-id>')` from `@/lib/storage` (keys are prefixed `orz-games:<game-id>:<key>` and guarded against quota/private-mode errors). Do not read/write `window.localStorage` directly in games.
- **Keyboard & touch ergonomics:** Call `e.preventDefault()` on active gameplay keys (`Arrow*`, `Space`) so the page does not scroll. If `supportsTouch: true`, implement working touch/swipe or on-screen controls and ensure usability on narrow viewports (`<= 640px`).
- **Plain CSS & scoping:** This project uses plain CSS (no Tailwind or CSS-in-JS). Reuse CSS variables and shared classes from `src/styles/global.css` (`--bg-surface`, `--text-primary`, `--accent-primary`, `.btn`, `.btn-primary`, `.kbd`), and prefix game-specific CSS classes with `<game-id>-` to avoid global selector collisions.
- **Strict TypeScript:** `tsconfig.app.json` enforces `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, and `noUncheckedSideEffectImports`. Avoid `any` and unused variables/parameters.
- **Minimal dependencies:** Prefer React + TypeScript + native browser APIs (Canvas 2D, SVG, Web Audio). Do not add new npm packages unless necessary and clearly justified.

## Deployment & Protected Files

- Pushes to `main` automatically trigger `.github/workflows/deploy.yml` to build and deploy to production (`https://games.orzntg.id.vn`).
- Do **not** edit `Dockerfile`, `docker-compose.yml`, `docker/nginx.conf`, or `.github/workflows/deploy.yml` unless the task explicitly involves Docker, Nginx, or CI/CD.
- Never commit `.env` files, secrets, or generated `dist/` output.
