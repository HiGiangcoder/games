# ORZ Games

A modular multi-game web arcade built with **Vite + React + TypeScript**, hosted at **`https://games.orzntg.id.vn`**.

## Architecture

Each game lives in its own isolated folder under `src/games/<game-id>/` and is lazy-loaded via `src/games/registry.ts`, so Vite automatically code-splits every game into its own bundle.

```text
├── .github/workflows/deploy.yml  # Build Docker image -> GHCR -> SSH deploy to VPS
├── docker/nginx.conf             # Nginx SPA fallback, gzip, cache headers, /health
├── Dockerfile                    # Multi-stage Node 22 build -> Nginx Alpine serve
├── docker-compose.yml            # Binds 127.0.0.1:8067:80 for reverse proxy
└── src/
    ├── components/               # Header, GameCard, GameShell, ErrorBoundary
    ├── games/
    │   ├── types.ts              # Shared GameMeta / GameDefinition contract
    │   ├── registry.ts           # Central game catalog (lazy imports)
    │   ├── _template/            # Guide for plugging in new games
    │   └── snake/                # Starter game (Neon Snake)
    ├── lib/storage.ts            # Namespaced localStorage & high-score helpers
    ├── pages/                    # HomePage (/), GamePage (/play/:gameId), 404
    └── styles/global.css         # Shared theme tokens & base styles
```

## Local Development

```bash
npm install
npm run dev
```

Useful scripts:

- `npm run dev` — Start Vite dev server
- `npm run typecheck` — Run strict TypeScript check (`tsc -b --noEmit`)
- `npm run build` — Typecheck and build production assets to `dist/`
- `npm run preview` — Preview production build locally on `http://127.0.0.1:8067`

## Adding a New Game

> There is **no "Add Game" button on the website**. Adding a game is a
> development-time task: you edit the repo, rebuild (`npm run build`), and
> redeploy. The two supported routes are below.

### Route A — Native game (React component in this repo)

1. Create `src/games/<game-id>/` using a unique lowercase `kebab-case` slug.
2. Add `meta.ts` exporting a `GameMeta` object (see `src/games/_template/README.md`).
3. Add `<GameName>.tsx` default-exporting a React component accepting `GameComponentProps`.
4. Register it in `src/games/registry.ts`:

   ```ts
   import { myGameMeta } from './my-game/meta';
   // inside BUILTIN_GAMES:
   { ...myGameMeta, load: () => import('./my-game/MyGame') },
   ```

### Route B — Externally built game (Godot / Unity / WebGL / HTML5 export)

No React code. Export for the web in your engine, then:

1. **Export** — Godot: *Project → Export → Web*; Unity: *Build → WebGL*.
   Keep the whole exported folder together (`index.html` + loader + `.wasm` +
   `.pck`/`.data`). Test through a web server first — `file://` won't work.
2. **Host** — copy the folder into `public/games/<game-id>/` (served at
   `/games/<game-id>/index.html`, recommended: same-origin, wasm headers
   handled by `docker/nginx.conf`), **or** host it anywhere over https.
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

### Reporting a score back to the hub (Route B only)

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

See `src/games/_template/README.md` and `public/games/README.md` for the
full reference (including the complete `GameMeta` field list).

## Docker & Deployment

Pushing to `main` (or triggering **Build & Deploy to VPS** manually via `workflow_dispatch`) runs `.github/workflows/deploy.yml`:

1. Builds the multi-stage Docker image in GitHub Actions and pushes it to `ghcr.io/higiangcoder/games` (tagged with `:sha-<short>` and `:latest`).
2. Connects to the VPS via **Cloudflare Tunnel** (`cloudflared access ssh`) using repository secrets `HOST`, `USER`, and `KEY` (plus optional `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` if Cloudflare Access is enabled on the SSH hostname).
3. Syncs `docker-compose.yml` to `/mnt/SSD2/games/docker-compose.yml`, logs in to GHCR transiently with `GITHUB_TOKEN`, pulls the new image, restarts `games-web` bound to `127.0.0.1:8067:80`, and verifies `http://127.0.0.1:8067/health`.

### Local Docker Test

```bash
docker compose up -d --build
curl http://127.0.0.1:8067/health
```

## Self-hosted backend (VPS)

User data (accounts, chat, 1v1 matches/invites, presence and admin logs) is
stored by the self-hosted `orz-api` service on your own server — there is no
external database dependency.

- `server/` — Node 22 API using only built-in modules (`node:http`,
  `node:sqlite`, `node:crypto`). SQLite data lives on the `DATA_DIR` volume.
- `docker-compose.yml` — starts `games-web` (static frontend) and `orz-api`
  (internal only); nginx proxies `/api` and `/realtime` (SSE) to `orz-api`.
- Create a VPS `.env` next to `docker-compose.yml` with at least:

```dotenv
DATA_DIR=/opt/orz-games/data
ADMIN_BOOTSTRAP_USERNAME=your_admin_username
SESSION_COOKIE_SECURE=true
```

- Sign in once with `ADMIN_BOOTSTRAP_USERNAME`; that account is granted the
  `admin` role by the server. Open `/admin` to lock/remove junk accounts.
- Back up the SQLite file while the API is stopped briefly, or use SQLite's
  `.backup` command, and keep at least two recent copies.
