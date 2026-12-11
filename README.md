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

1. Create `src/games/<game-id>/meta.ts` exporting a `GameMeta` object.
2. Create `src/games/<game-id>/<GameComponent>.tsx` default-exporting a React component accepting `GameComponentProps`.
3. Register it in `src/games/registry.ts` with `load: () => import('./<game-id>/<GameComponent>')`.

See `src/games/_template/README.md` for a copy-pasteable template.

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
