# Contributing to ORZ Games

> 🌐 **English** | [Tiếng Việt](./CONTRIBUTING.vi.md) · Back to [README](./README.md)

Thank you for your interest in contributing to **ORZ Games** (`https://games.orzntg.id.vn`) — a modular multi-game web arcade built with **Vite 6 + React 19 + TypeScript 5.8** and a self-hosted **Node.js 22** backend.

Whether you build games in **Unity**, **Godot 4**, **HTML5**, or **React + TypeScript**, you can ship both **Offline (Solo)** and **Online 1v1** games with zero external game servers.

---

## Table of Contents

1. [Ways to Contribute](#ways-to-contribute)
2. [Getting Started](#getting-started)
3. [Project Structure](#project-structure)
4. [Adding a New Game](#adding-a-new-game)
   - [Route A — Unity / Godot 4 / HTML5 WebGL Export (Offline & Online 1v1)](#route-a--unity--godot-4--html5-webgl-export-offline--online-1v1)
   - [Route B — Native Game (React + TypeScript)](#route-b--native-game-react--typescript)
5. [Game Quality & Architecture Guidelines](#game-quality--architecture-guidelines)
6. [Code Standards](#code-standards)
7. [Submitting a Pull Request](#submitting-a-pull-request)
8. [Reporting Bugs & Suggesting Features](#reporting-bugs--suggesting-features)

---

## Ways to Contribute

- **Submit a Unity / Godot 4 / HTML5 WebGL game** (Offline or Online 1v1) into `public/games/<game-id>/` — auto-discovered via `orz-game.json` with zero merge conflicts!
- **Build a native React/TypeScript game** under `src/games/<game-id>/`
- **Improve existing games** (gameplay balance, visuals, mobile/touch ergonomics, accessibility, performance)
- **Enhance the hub, chat/voice/friends dock, or SDK plugins** (`src/pages/`, `src/components/`, `plugins/`, `scripts/`)
- **Report bugs or suggest ideas** via [GitHub Issues](https://github.com/HiGiangcoder/games/issues)

---

## Getting Started

### Prerequisites

- **Node.js 22+** (required for built-in `node:sqlite` in `server/` and matching `Dockerfile`)
- **npm** and **Git**

### Local Setup

1. Fork the repository on GitHub and clone your fork:

   ```bash
   git clone https://github.com/<your-username>/games.git
   cd games
   git remote add upstream https://github.com/HiGiangcoder/games.git
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Run the development server:

   ```bash
   # Frontend only (offline games, UI, WebGL builds):
   npm run dev

   # Optional — run in a second terminal to test accounts, friends, chat, voice & Online 1v1 locally:
   npm run dev:api
   ```

   Vite runs on `http://localhost:5173` and automatically proxies `/api` and `/realtime` to `http://127.0.0.1:4100`.

### Available Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server (`http://localhost:5173`) with WebGL `COOP`/`COEP` headers on `/games/` |
| `npm run dev:api` | Start the local self-hosted Node 22 backend (`http://127.0.0.1:4100`, SQLite at `./data/orz-games.sqlite`) |
| `npm run game:import -- ...` | Import a Unity / Godot / HTML5 WebGL export into `public/games/<id>/` and generate `orz-game.json` |
| `npm run game:validate` | Validate all `public/games/*/orz-game.json` manifests, assets, and Unity compression settings |
| `npm run typecheck` | Run strict TypeScript check (`tsc -b --noEmit`) |
| `npm run build` | Typecheck and build production bundle into `dist/` |
| `npm run preview` | Preview production build locally on `http://127.0.0.1:8067` |

---

## Project Structure

```text
├── plugins/                      # Drop-in contributor SDKs
│   ├── godot/addons/orz_sdk/     # Godot 4 EditorPlugin + OrzSDK Autoload (Offline & Online 1v1)
│   ├── unity/OrzGamesSDK/        # Unity UPM package (OrzSDK.cs, .jslib, ORZ WebGL Template)
│   └── sdk/orz-sdk.d.ts          # TypeScript definitions for /sdk/orz-sdk.js
├── public/
│   ├── sdk/orz-sdk.js            # Universal browser SDK served at /sdk/orz-sdk.js
│   └── games/                    # Exported WebGL builds (auto-discovered via orz-game.json)
│       └── example-webgl/        # Live Offline + Online 1v1 SDK demo
├── scripts/
│   ├── vite-orz-games-plugin.ts  # Auto-discovers public/games/*/orz-game.json + COOP/COEP headers
│   └── orz-game-cli.mjs          # CLI powering `npm run game:import` & `npm run game:validate`
├── server/                       # Self-hosted Node 22 + SQLite backend (auth, chat, friends, matches, SSE)
└── src/
    ├── components/               # Header, GameShell, InvitePanel, ChatDock, ErrorBoundary
    ├── games/
    │   ├── types.ts              # GameMeta, GameComponentProps, GameDefinition
    │   ├── registry.ts           # Merges built-in games + auto-discovered WebGL manifests
    │   ├── external.ts           # Optional manual list for remote HTTPS embeds (e.g. itch.io)
    │   ├── EmbeddedGame.tsx      # WebGL iframe host + Offline/Online 1v1 postMessage bridge
    │   └── <game-id>/            # Isolated native React/TS games
    ├── lib/                      # storage.ts, multiplayer.ts, matchTransport.ts (WebRTC P2P), auth.ts
    └── styles/global.css         # Shared CSS variables & utility classes
```

The `@/` path alias maps to `src/`.

---

## Adding a New Game

> There is no runtime "Upload Game" button on the website. Adding a game happens via a Pull Request to this repository.
> Pick **Route A** if you use **Unity, Godot, or HTML5 WebGL**, or **Route B** if you write a native **React + TypeScript** game.

---

### Route A — Unity / Godot 4 / HTML5 WebGL Export (Offline & Online 1v1)

You do **not** need to write any React code or edit `src/games/registry.ts` / `src/games/external.ts`. Any folder in `public/games/<game-id>/` containing an `orz-game.json` manifest is **auto-discovered** by Vite.

#### Step 1: Install the SDK Plugin in Your Engine

<details open>
<summary><strong>Godot 4</strong> (<code>plugins/godot/addons/orz_sdk/</code>)</summary>

1. Copy `plugins/godot/addons/orz_sdk` into your Godot project at `res://addons/orz_sdk/`.
2. Enable **Project → Project Settings → Plugins → ORZ Games SDK**. This registers the `OrzSDK` autoload singleton automatically.
3. In **Project → Export → Web → HTML → Head Include**, add:
   ```html
   <script src="/sdk/orz-sdk.js"></script>
   ```
   *(If you use `npm run game:import`, this tag is injected automatically.)*
4. See [plugins/godot/addons/orz_sdk/README.md](./plugins/godot/addons/orz_sdk/README.md) for full GDScript examples.

</details>

<details open>
<summary><strong>Unity WebGL</strong> (<code>plugins/unity/OrzGamesSDK/</code>)</summary>

1. Install via **Window → Package Manager → `+` → Add package from disk…** and pick `plugins/unity/OrzGamesSDK/package.json` *(or copy the folder into `Assets/Plugins/OrzGamesSDK/`)*.
2. *(Recommended)* Copy `plugins/unity/OrzGamesSDK/WebGLTemplates/ORZ` to `Assets/WebGLTemplates/ORZ` and select **ORZ** under **Project Settings → Player → WebGL → Resolution and Presentation → WebGL Template**.
3. **Important Publishing Settings** (**Project Settings → Player → WebGL → Publishing Settings**):
   - Set **Compression Format** to **`Disabled`** *(recommended — production Nginx compresses with gzip automatically)*, **OR** enable **`Decompression Fallback`** if you select Gzip/Brotli.
4. See [plugins/unity/OrzGamesSDK/README.md](./plugins/unity/OrzGamesSDK/README.md) for full C# examples.

</details>

<details>
<summary><strong>Plain HTML5 / Phaser / Pixi / Construct</strong> (<code>/sdk/orz-sdk.js</code>)</summary>

Include `<script src="/sdk/orz-sdk.js"></script>` in your `index.html` and call `window.ORZ.*`. TypeScript declarations are available at [plugins/sdk/orz-sdk.d.ts](./plugins/sdk/orz-sdk.d.ts). See [public/games/example-webgl/index.html](./public/games/example-webgl/index.html) for a complete live sample.

</details>

#### Step 2: Integrate Offline Features (Score, Best, HUD Stats, Persistent Save)

All three targets (`window.ORZ`, Godot `OrzSDK`, Unity `OrzSDK.Instance`) share the exact same capabilities and fall back gracefully when testing locally outside ORZ Games:

- **Live HUD Score & High Score:** `setScore(n)` / `setHighScore(n)` (persisted automatically under your game's namespace).
- **Custom HUD Stats Row:** `setStats([{ label: 'Wave', value: '3' }])` (up to 6 badges in `GameShell`).
- **Persistent Save Storage:** `storage.set(key, value)` / `storage.get(key, fallback)` (up to 64 keys / 64 KB per game, stored safely via parent hub).
- **Signed-in Player Profile & Hub SFX:** `getPlayer()` (`username`, `displayName`, `avatar`) and `playSfx('collect' | 'win' | 'gameover' | ...)`.

**HTML5 / JS snippet:**
```js
const init = await window.ORZ.ready();
const savedLevel = window.ORZ.storage.get('level', 1);

window.ORZ.setScore(150);
window.ORZ.setHighScore(150);
window.ORZ.setStats([{ label: 'Level', value: String(savedLevel) }]);
await window.ORZ.storage.set('level', savedLevel + 1);
```

#### Step 3: Integrate Online 1v1 Multiplayer (Optional — Zero External Server!)

If your game supports online 1v1 play (`"multiplayer": { "mode": "online" }` or `"both"`), ORZ Games provides everything automatically:
- Built-in **Invite Bar** (`InvitePanel`: copy link + invite `@username` via ORZ Chat).
- Automatic join/rejoin from `/play/<id>?match=<matchId>&mode=online` with authoritative **`host` / `guest`** role protection.
- Ultra-low-latency **~25ms WebRTC P2P DataChannel** (`ORZ.net.send` / `ORZ.net.sendSnapshot`) with automatic SSE relay fallback.
- Durable SQLite match checkpoints (`ORZ.net.setState` / `ORZ.net.finishMatch`).

| API | Purpose |
| --- | --- |
| `ORZ.net.onJoined(({ match, transport }) => ...)` | Fires when entering/rejoining a room (`match.role` is `'host'` or `'guest'`). |
| `ORZ.net.onMatch((match) => ...)` | Fires when opponent joins or durable `match.state` updates. |
| `ORZ.net.send(payload)` | Sends an instant P2P/relay event (moves, inputs, actions). |
| `ORZ.net.sendSnapshot(channel, payload)` | Coalesced high-frequency sync (safe for 15–30 Hz positions on relay). |
| `ORZ.net.onMessage(({ from, payload }) => ...)` | Receives instant packets from the opponent. |
| `ORZ.net.setState(patch, opts)` | Atomically merges fields into SQLite `match.state` for reload recovery. |
| `ORZ.net.finishMatch(winnerRole, finalPatch)` | Marks match finished (`'host'`, `'guest'`, or `'draw'`). |

#### Step 4: Import & Validate with 1 Command

Export your game from Unity or Godot, then run:

```bash
# Offline game
npm run game:import -- --src /path/to/export --id my-game --title "My Game" --category arcade --mode offline

# Online 1v1 (or Solo + Online 1v1)
npm run game:import -- --src /path/to/export --id my-game --title "My Game" --category action --mode both
```

This copies the build into `public/games/my-game/`, auto-detects the engine, injects `/sdk/orz-sdk.js` into `index.html`, checks for Unity compression pitfalls, and creates `public/games/my-game/orz-game.json`.

Customize `public/games/my-game/orz-game.json` (controls, tagline, icon, tags, aspectRatio):

```json
{
  "id": "my-game",
  "title": "My Game",
  "tagline": "One-sentence hook displayed on the Hub card.",
  "description": "Longer description shown beneath the game stage.",
  "category": "arcade",
  "tags": ["unity", "webgl", "multiplayer"],
  "accentColor": "#38bdf8",
  "icon": "🚀",
  "engine": "Unity",
  "source": "webgl",
  "entry": "index.html",
  "status": "playable",
  "supportsTouch": true,
  "muteBackgroundMusic": true,
  "controls": [
    { "keys": "WASD", "action": "Move" },
    { "keys": "Space", "action": "Jump" }
  ],
  "multiplayer": {
    "mode": "both",
    "showInviteBar": true
  }
}
```

Validate and test locally:

```bash
npm run game:validate
npm run dev
# (and `npm run dev:api` in a second terminal if testing Online 1v1)
```

Open `http://localhost:5173/play/my-game`. Both `npm run dev` and production Nginx automatically serve `/games/` with `COOP`/`COEP` headers (`SharedArrayBuffer` / WASM threads ready).

> **Remote HTTPS embeds (e.g. itch.io):** If your game is hosted externally instead of `public/games/`, add an entry to `src/games/external.ts`.

---

### Route B — Native Game (React + TypeScript)

Best for lightweight Canvas 2D / SVG / React games built directly in this repo (see `src/games/snake/`, `src/games/battleship/`, and `src/games/_template/README.md` as references).

1. Create `src/games/<game-id>/` with a unique lowercase `kebab-case` slug:
   - `meta.ts` — exports a `GameMeta` object (`category`: `'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual'`, `status`: `'playable' | 'beta' | 'coming-soon'`).
   - `<GameName>.tsx` — **default-exported** React component accepting `GameComponentProps` (`onScoreChange`, `onHighScoreChange`, `onExtraStatsChange`).
   - `<GameName>.css` (optional) — plain CSS scoped with `<game-id>-` prefixes.
2. Persist high scores and settings exclusively via `createGameStorage('<game-id>')` from `@/lib/storage`.
3. For **Online 1v1** native games, reuse `<InvitePanel />`, `enterMatchAsParticipant` / `updateMatchState` / `subscribeToMatch` (`@/lib/multiplayer`), and `createMatchFastLink` (`@/lib/matchTransport`) for ~25ms WebRTC P2P gameplay.
4. Register your game in `src/games/registry.ts` inside `BUILTIN_GAMES` using a **lazy dynamic import** (never statically import the component outside `load()`):

   ```ts
   import { myGameMeta } from './my-game/meta';

   // inside BUILTIN_GAMES:
   { ...myGameMeta, load: () => import('./my-game/MyGame') },
   ```

---

## Game Quality & Architecture Guidelines

- **Self-contained modules:** Keep native game code inside `src/games/<game-id>/`, and exported WebGL builds inside `public/games/<game-id>/` with `orz-game.json`.
- **Clean up on Restart:** `GameShell`'s **Restart** button remounts your game with a new React `key`. Always dispose `requestAnimationFrame`, timers, `window`/`document` listeners, observers, audio contexts, and WebRTC connections in `useEffect` cleanups.
- **No direct `localStorage`:** Native games must use `createGameStorage('<game-id>')`; WebGL games should use `ORZ.storage`.
- **No stray page scrolling:** Call `event.preventDefault()` on active gameplay keys (`Arrow*`, `Space`).
- **Responsive & fullscreen ready:** Fit smoothly inside `.game-shell-stage` (desktop, mobile `<= 640px`, and Fullscreen) and scale `<canvas>` buffers with `window.devicePixelRatio`.
- **Keep build sizes lean:** Optimize WebGL textures/audio (target `< 50 MB` per exported build) and avoid adding new npm packages unless discussed first.
- **Asset licensing:** Include only original assets or assets compatible with this repository's [MIT License](LICENSE).

---

## Code Standards

- **Strict TypeScript:** `tsconfig.app.json` enforces `strict`, `noUnusedLocals`, `noUnusedParameters`, and `noFallthroughCasesInSwitch`. Avoid `any`.
- **Plain CSS only:** Reuse variables/classes from `src/styles/global.css` (`--bg-surface`, `--text-primary`, `--accent-primary`, `.btn`, `.btn-primary`, `.kbd`). Do not add Tailwind or CSS-in-JS.
- **Protected deployment files:** Do not modify `Dockerfile`, `docker-compose.yml`, `docker/nginx.conf`, or `.github/workflows/deploy.yml` unless your PR is specifically about Docker/Nginx/CI.
- **Keep PRs focused:** Submit one game, feature, or bug fix per Pull Request.

---

## Submitting a Pull Request

1. Sync with upstream and branch off `main`:

   ```bash
   git checkout main
   git pull upstream main
   git checkout -b feat/add-my-game
   ```

   Suggested branch prefixes: `feat/`, `fix/`, `docs/`, `refactor/`, `chore/`.

2. Run all verification checks locally:

   ```bash
   npm run game:validate
   npm run typecheck
   npm run build
   npm run preview
   ```

3. Push your branch and open a Pull Request against `main`.

> **Note:** Merging into `main` automatically deploys to `https://games.orzntg.id.vn` via `.github/workflows/deploy.yml`. Please test thoroughly before opening a PR.

### PR Checklist

- [ ] `npm run game:validate` passes with 0 errors (required for WebGL games)
- [ ] `npm run typecheck` and `npm run build` exit with code `0`
- [ ] Tested in `npm run preview` with zero browser console errors
- [ ] Verified **Restart**, **Fullscreen**, and **Controls** toggle in `GameShell`
- [ ] Verified score / high-score / save persistence across reloads
- [ ] Tested Online 1v1 invite link & rejoin in two browser sessions (if multiplayer)
- [ ] Tested mobile/touch layout when `supportsTouch: true`
- [ ] No unintended changes to unrelated games or deployment files

---

## Reporting Bugs & Suggesting Features

Open an issue at [GitHub Issues](https://github.com/HiGiangcoder/games/issues) with:
- **Bugs:** Affected game/page, reproduction steps, expected vs. actual behavior, browser/OS/device info, and console errors or screenshots.
- **Game ideas / enhancements:** Core gameplay loop, Offline vs. Online 1v1 design, desktop/mobile controls, and engine choice.

---

## License

By contributing to ORZ Games, you agree that your contributions are licensed under the project's [MIT License](LICENSE).
