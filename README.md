# ORZ Games

> 🌐 **English** | [Tiếng Việt](./README.vi.md) · 📖 [Contributing Guide](./CONTRIBUTING.md)

A modular multi-game web arcade built with **Vite 6 + React 19 + TypeScript 5.8** and a self-hosted **Node.js 22** backend, hosted at **`https://games.orzntg.id.vn`**.

## Highlights

- **Built-in Games:** Astral Arcana, Neon Snake (Solo + Online Shared Arena & Mirror Race), Battleship (Classic & Custom 8-way Fleet), Othello, Block Stack, Minesweeper, Tic-Tac-Toe, and Echo Voyager.
- **Low-Latency 1v1 Online:** Built-in invite links, chat invites, rejoin-safe Host/Guest seats, durable SQLite state, and ~25ms **WebRTC P2P DataChannel** with automatic SSE relay fallback.
- **Social Hub:** Account system, Friends / Recent / Online tabs, 1-1 & Group chat (up to 100 MB encrypted attachments), WebRTC voice chat (noise suppression + 0%–200% per-user volume), and screen sharing.
- **Unity & Godot 4 WebGL Plugins:** Drop-in SDKs + 1-command CLI (`npm run game:import`) so contributors can publish **Offline** or **Online 1v1** WebGL games with zero React code and zero merge conflicts. See the **[Contributing Guide](./CONTRIBUTING.md#adding-a-new-game)**.

## Architecture

Native games live in isolated folders under `src/games/<game-id>/` (lazy-loaded via `src/games/registry.ts`). Exported Unity/Godot/HTML5 WebGL games live in `public/games/<game-id>/` and are **auto-discovered** via `orz-game.json` by `scripts/vite-orz-games-plugin.ts`.

```text
├── .github/workflows/deploy.yml  # Build Docker image -> GHCR -> SSH deploy to VPS
├── docker/nginx.conf             # Nginx SPA fallback, gzip, /games/ COOP/COEP headers, /api & /realtime proxy
├── Dockerfile                    # Multi-stage Node 22 build -> Nginx Alpine serve
├── docker-compose.yml            # Runs games-web (127.0.0.1:8067:80) + internal orz-api
├── plugins/                      # Ready-made contributor SDKs (Godot 4 addon, Unity UPM package, TS defs)
├── public/
│   ├── sdk/orz-sdk.js            # Universal Offline & Online 1v1 browser SDK (/sdk/orz-sdk.js)
│   └── games/                    # Exported WebGL builds (auto-discovered via orz-game.json)
├── scripts/
│   ├── vite-orz-games-plugin.ts  # Auto-discovers public/games/*/orz-game.json + dev COOP/COEP headers
│   └── orz-game-cli.mjs          # CLI for `npm run game:import` & `npm run game:validate`
├── server/                       # Self-hosted Node 22 + node:sqlite API (auth, chat, friends, matches, SSE)
└── src/
    ├── components/               # Header, GameCard, GameShell, InvitePanel, ChatDock, ErrorBoundary
    ├── games/
    │   ├── types.ts              # Shared GameMeta / GameComponentProps / GameDefinition contract
    │   ├── registry.ts           # Merges built-in games + auto-discovered WebGL games + external.ts
    │   ├── EmbeddedGame.tsx      # WebGL iframe host + Offline/Online 1v1 postMessage SDK bridge
    │   ├── external.ts           # Optional manual list for remote HTTPS embeds (e.g. itch.io)
    │   └── <game-id>/            # Isolated native React/TS games
    ├── lib/                      # storage.ts, multiplayer.ts, matchTransport.ts, voice.ts, friends.ts, chat.ts
    ├── pages/                    # HomePage (/), GamePage (/play/:gameId), Settings, Privacy, Admin, 404
    └── styles/global.css         # Shared celestial theme tokens & base styles
```

## Local Development

```bash
npm install
npm run dev
```

To test accounts, friends, chat, voice, or Online 1v1 rooms locally, start the Node 22 API in a second terminal:

```bash
npm run dev:api
```

Useful scripts:

- `npm run dev` — Start Vite dev server (`http://localhost:5173`) with `/games/` WebGL headers and `/api` + `/realtime` proxy
- `npm run dev:api` — Start local self-hosted backend (`http://127.0.0.1:4100`)
- `npm run game:import -- --src <dir> --id <slug> --mode offline|online|both` — Import a Unity/Godot/HTML5 WebGL export
- `npm run game:validate` — Validate all `public/games/*/orz-game.json` manifests & builds
- `npm run typecheck` — Run strict TypeScript check (`tsc -b --noEmit`)
- `npm run build` — Typecheck and build production assets to `dist/`
- `npm run preview` — Preview production build locally on `http://127.0.0.1:8067`

## Extending & Adding Games

Want to add a game or contribute a Unity/Godot WebGL export? Read the full step-by-step instructions in **[CONTRIBUTING.md](./CONTRIBUTING.md#adding-a-new-game)**!

### Quick Overview

1. **Unity / Godot 4 / HTML5 WebGL (Offline & Online 1v1)** — **[Full WebGL Guide →](./CONTRIBUTING.md#route-a--unity--godot-4--html5-webgl-export-offline--online-1v1)**
   - Install the drop-in plugin from [`plugins/godot/addons/orz_sdk/`](./plugins/godot/addons/orz_sdk/README.md) (Godot 4) or [`plugins/unity/OrzGamesSDK/`](./plugins/unity/OrzGamesSDK/README.md) (Unity WebGL), or include `/sdk/orz-sdk.js` directly.
   - Export for Web, then import with one command (no `registry.ts` or `external.ts` edits required):
     ```bash
     npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode both
     npm run game:validate
     ```
   - Supports **Offline** HUD score, high score, extra stats, persistent storage, player profile, and hub SFX — plus **Online 1v1** rooms with built-in `InvitePanel`, authoritative `host`/`guest` roles, durable SQLite state, and ~25ms WebRTC P2P.
   - See [`plugins/README.md`](./plugins/README.md) and [`public/games/example-webgl/`](./public/games/example-webgl/) for live examples.

2. **Native React + TypeScript Game** — **[Full Native Guide →](./CONTRIBUTING.md#route-b--native-game-react--typescript)**
   - Create an isolated folder under `src/games/<game-id>/` (`meta.ts` + `<GameName>.tsx`) and register a lazy `load()` entry in `src/games/registry.ts`.
   - See [`src/games/_template/README.md`](./src/games/_template/README.md) for the copy-paste starter template.

For PR workflow, code standards, and the pre-submission checklist, see **[CONTRIBUTING.md](./CONTRIBUTING.md#submitting-a-pull-request)**.

## Docker & Deployment

Pushing to `main` (or triggering **Build & Deploy to VPS** manually via `workflow_dispatch`) runs `.github/workflows/deploy.yml`:

1. Builds the multi-stage Docker image in GitHub Actions and pushes it to `ghcr.io/higiangcoder/games` (tagged with `:sha-<short>` and `:latest`).
2. Connects to the VPS via **Cloudflare Tunnel** (`cloudflared access ssh`) using repository secrets `HOST`, `USER`, and `KEY` (plus optional `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`).
3. Syncs `docker-compose.yml` to `/mnt/SSD2/games/docker-compose.yml`, pulls the new image, restarts `games-web` bound to `127.0.0.1:8067:80`, and verifies `http://127.0.0.1:8067/health`.

### Local Docker Test

```bash
docker compose up -d --build
curl http://127.0.0.1:8067/health
```

## Self-hosted Backend (VPS)

User data (accounts, encrypted chat messages & attachments, friendships, 1v1 matches/invites, presence, and audit logs) is stored by the self-hosted `orz-api` service on your own server — zero external database dependency.

- `server/` — Node 22 API using only built-in modules (`node:http`, `node:sqlite`, `node:crypto`). SQLite data lives on the `DATA_DIR` volume.
- `docker-compose.yml` — starts `games-web` (static frontend) and `orz-api` (internal only); Nginx proxies `/api` and `/realtime` (SSE) to `orz-api`.
- Create a VPS `.env` next to `docker-compose.yml` with at least:

```dotenv
DATA_DIR=/opt/orz-games/data
ADMIN_BOOTSTRAP_USERNAME=your_admin_username
SESSION_COOKIE_SECURE=true
```

- Sign in once with `ADMIN_BOOTSTRAP_USERNAME` to receive the `admin` role and access `/admin`.
- Back up the SQLite file periodically using SQLite's `.backup` command and keep at least two recent copies.
