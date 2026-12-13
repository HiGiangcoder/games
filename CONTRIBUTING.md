# Contributing to ORZ Games

> 🌐 **English** | [Tiếng Việt](./CONTRIBUTING.vi.md) · Back to [README](./README.md)

Thank you for contributing to **ORZ Games** (`https://games.orzntg.id.vn`) — a modular multi-game web arcade built with **Vite 6 + React 19 + TypeScript 5.8** and a self-hosted **Node.js 22** backend.

Whether you build games in **Unity**, **Godot 4**, **HTML5**, or **React + TypeScript**, adding a game (both **Offline** and **Online 1v1**) is designed to be as simple as possible.

---

## Table of Contents

1. [Fastest Way: Add a Unity / Godot / HTML5 WebGL Game (Just 2 Files!)](#fastest-way-add-a-unity--godot--html5-webgl-game-just-2-files)
   - [Offline vs Online 1v1 SDK (Optional)](#offline-vs-online-1v1-sdk-optional)
   - [Unity & Godot 4 Export Notes](#unity--godot-4-export-notes)
   - [Optional 1-Command CLI Helper](#optional-1-command-cli-helper)
2. [Route B: Add a Native Game (React + TypeScript)](#route-b-add-a-native-game-react--typescript)
3. [Local Development](#local-development)
4. [Game Quality & Code Standards](#game-quality--code-standards)
5. [Submitting a Pull Request](#submitting-a-pull-request)

---

## Fastest Way: Add a Unity / Godot / HTML5 WebGL Game (Just 2 Files!)

**No React code. No editing `registry.ts`, `external.ts`, or even `index.html`. Zero PR merge conflicts.**

1. Export your WebGL build (Godot: **Export → Web**, Unity: **Build → WebGL**) into `public/games/<your-game-id>/` (use a lowercase `kebab-case` folder name, e.g. `space-runner`).
2. Add **`config.yml`** and an optional **`README.md`** right inside that same folder:

```text
public/games/space-runner/
├── config.yml        <- game title, category, mode, controls (required)
├── README.md         <- game description / how to play (optional — rendered below the game!)
├── index.html        <- your exported WebGL entry point (SDK is auto-injected!)
└── ...               <- Build/, *.wasm, *.pck, *.data, etc.
```

### Example `config.yml`

Only `title` is required — `id` (from folder name), `engine` (`Unity`/`Godot`/`HTML5`), `entry` (`index.html`), and `tags` are all auto-detected!

```yaml
title: Space Runner
tagline: Dodge asteroids and race a friend across the galaxy.
category: arcade          # arcade | puzzle | action | strategy | casual
mode: offline             # offline | online | both
icon: 🚀
accentColor: "#38bdf8"
supportsTouch: true
controls:
  - keys: WASD
    action: Move
  - keys: Space
    action: Boost
```

*(Shorthand `controls` like `- "WASD: Move"` and legacy `orz-game.json` are also supported.)*

### Example `README.md` (Optional)

Drop a `README.md` (or `about.md` / `description.md`) right beside `config.yml`:

```markdown
## How to Play
Dodge incoming meteors and collect star shards!

- Collect **golden cores** for bonus points.
- Beat your personal best or challenge a friend in **1v1 Online** mode.
```

ORZ Games automatically renders your `README.md` cleanly beneath the game stage and uses its opening summary for the game card if `description` isn't set in `config.yml`.

That's it! Run `npm run dev` and open `http://localhost:5173/play/space-runner` — your game is live with:
- Automatic Hub listing & `/play/<id>` route
- Automatic `<script src="/sdk/orz-sdk.js"></script>` injection into `index.html` (dev + production build)
- Automatic `COOP` / `COEP` headers (`SharedArrayBuffer` / WASM threads ready in both dev and production)

---

### Offline vs Online 1v1 SDK (Optional)

ORZ Games automatically injects `/sdk/orz-sdk.js` into your game so you can hook into the Hub HUD, save system, and **zero-server Online 1v1 multiplayer**:

| Feature | Mode | What You Get |
| --- | --- | --- |
| **Offline SDK** | `mode: offline` | Live HUD score (`setScore`), persistent personal best (`setHighScore`), custom HUD stats (`setStats`), persistent key-value saves (`storage`), signed-in `@username` (`getPlayer`), Hub SFX (`playSfx`). |
| **Online 1v1 SDK** | `mode: online` or `both` | Everything in Offline **plus** built-in **ORZ Invite Bar** (copy link + invite `@username` via Chat), rejoin-safe `host`/`guest` roles, durable SQLite match state (`setState`/`finishMatch`), and **~25ms WebRTC P2P DataChannel** (`send`/`sendSnapshot`) with automatic SSE relay fallback! |

#### Ready-Made Engine Plugins

- **Godot 4:** Copy [`plugins/godot/addons/orz_sdk/`](./plugins/godot/addons/orz_sdk/README.md) into `res://addons/orz_sdk/` and enable **ORZ Games SDK** → use global `OrzSDK` autoload (with safe Desktop Editor fallback).
- **Unity WebGL:** Install [`plugins/unity/OrzGamesSDK/package.json`](./plugins/unity/OrzGamesSDK/README.md) via Package Manager (or copy into `Assets/Plugins/OrzGamesSDK/`) → use `OrzSDK.Instance` (with safe Unity Editor fallback) + ready-made `WebGLTemplates/ORZ` template.
- **HTML5 / JS / TS:** Call `window.ORZ.*` directly (TS types in [`plugins/sdk/orz-sdk.d.ts`](./plugins/sdk/orz-sdk.d.ts)). Live sample: [`public/games/example-webgl/`](./public/games/example-webgl/).

#### Quick JS Example

```js
// Offline: HUD score, best, stats, persistent save
const init = await window.ORZ.ready();
const level = window.ORZ.storage.get('level', 1);
window.ORZ.setScore(120);
window.ORZ.setHighScore(120);
window.ORZ.setStats([{ label: 'Level', value: String(level) }]);
await window.ORZ.storage.set('level', level + 1);

// Online 1v1 (when mode: online or both): ~25ms WebRTC P2P + SQLite state
window.ORZ.net.onJoined(({ match, transport }) => console.log(match.role, transport));
window.ORZ.net.onMessage(({ from, payload }) => console.log('rival:', from, payload));
window.ORZ.net.send({ type: 'move', x: 3, y: 5 });
window.ORZ.net.finishMatch('host', { winner: 'host' });
```

---

### Unity & Godot 4 Export Notes

- **Unity WebGL:** In **Project Settings → Player → WebGL → Publishing Settings**, set **Compression Format = `Disabled`** *(recommended — production Nginx already gzips automatically)* **OR** enable **`Decompression Fallback`** if using Gzip/Brotli.
- **Godot 4 Web:** Both single-threaded and multi-threaded (`SharedArrayBuffer`) Web exports work out of the box because `/games/` sends `COOP`/`COEP` headers in dev and production.
- **Build size:** Try to keep exported folders under **50 MB** so players load quickly.
- **Remote HTTPS embeds (e.g. itch.io):** If hosted externally instead of `public/games/`, add an entry to `src/games/external.ts`.

### Optional 1-Command CLI Helper

If you want the CLI to copy your export folder and generate starter `config.yml` + `README.md` automatically:

```bash
npm run game:import -- --src /path/to/export --id space-runner --title "Space Runner" --mode both
npm run game:validate
```

---

## Route B: Add a Native Game (React + TypeScript)

For lightweight Canvas 2D / SVG / React games built directly in this repo (see [`src/games/snake/`](./src/games/snake/) and [`src/games/_template/README.md`](./src/games/_template/README.md)):

1. Copy the template — `cp -r src/games/_template src/games/<game-id>` — then rename `MyGame.tsx`/`MyGame.css` to your game name. The folder contains:
   - `config.yml` — the **only** metadata file (mostly copy: `title`, `tagline`, `description`). Every other field is optional and defaulted (`id` = folder name, `category` = `casual`, `icon` = 🎮, `accentColor` = `#38bdf8`, `supportsTouch` = `true`, `status` = `playable`, `controls` = none).
   - `<GameName>.tsx` — **default export** (the single `.tsx` at your folder root is picked up automatically).
   - `<GameName>.css` (optional) — plain CSS prefixed with `<game-id>-`.
2. **Scores belong to the game.** Keep them in local state, persist your own best via `createGameStorage('<game-id>')`, and render `<GameHud score={...} best={...} stats={[...]} />` inside your own layout if you want stat pills. The hub never sees your numbers — there are no score callbacks.
3. For Online 1v1 native games, reuse `<InvitePanel />`, `@/lib/multiplayer`, and `createMatchFastLink` from `@/lib/matchTransport`.
4. **Do not edit `src/games/registry.ts`.** Games are auto-discovered from `config.yml` at build time (native folders and `public/games/` drop-ins alike), lazy-loaded per game to keep code-splitting.

---

## Local Development

### Prerequisites
- **Node.js 22+**, **npm**, and **Git**

### Setup & Commands

```bash
git clone https://github.com/<your-username>/games.git
cd games
npm install
npm run dev       # http://localhost:5173
```

To test accounts, friends, chat, voice, or **Online 1v1** locally, run the Node 22 backend in a second terminal:

```bash
npm run dev:api   # http://127.0.0.1:4100 (proxied automatically by Vite)
```

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with WebGL `COOP`/`COEP` headers & SDK auto-injection |
| `npm run dev:api` | Start local Node 22 + SQLite backend |
| `npm run game:import -- ...` | Copy a Unity/Godot/HTML5 export and scaffold `config.yml` + `README.md` |
| `npm run game:validate` | Validate all `public/games/*/config.yml` (and `orz-game.json`) builds |
| `npm run typecheck` | Run strict TypeScript check (`tsc -b --noEmit`) |
| `npm run build` | Typecheck and build production bundle into `dist/` |
| `npm run preview` | Preview production build at `http://127.0.0.1:8067` |

---

## Game Quality & Code Standards

- **Self-contained:** Keep WebGL builds in `public/games/<id>/` (with `config.yml` + `README.md`) and native games in `src/games/<id>/`.
- **Clean up on Restart:** Native games must clean up `requestAnimationFrame`, timers, listeners, audio, and WebRTC sessions on unmount.
- **No stray page scrolling:** Prevent default scrolling on gameplay keys (`Arrow*`, `Space`).
- **Strict TypeScript & Plain CSS:** Avoid `any` and unused locals; reuse CSS tokens from `src/styles/global.css`; do not add Tailwind or unnecessary npm packages.
- **Protected files:** Do not edit `Dockerfile`, `docker-compose.yml`, `docker/nginx.conf`, or `.github/workflows/deploy.yml` unless your PR is specifically for deployment infrastructure.
- **Asset licensing:** Only include original assets or assets compatible with this repo's [MIT License](LICENSE).

---

## Submitting a Pull Request

1. Branch off `main` (`feat/add-my-game`, `fix/...`, `docs/...`).
2. Verify locally:
   ```bash
   npm run game:validate
   npm run typecheck
   npm run build
   npm run preview
   ```
3. Push your branch and open a Pull Request against `main`.

> **Note:** Merging into `main` automatically deploys to `https://games.orzntg.id.vn` via `.github/workflows/deploy.yml`.

### PR Checklist
- [ ] `npm run game:validate` passes with 0 errors
- [ ] `npm run typecheck && npm run build` exits with code `0`
- [ ] Tested in `npm run preview` with zero console errors
- [ ] Verified **Restart**, **Fullscreen**, and score/save persistence
- [ ] Tested Online 1v1 invite link & rejoin in 2 sessions (if `mode: online` or `both`)
- [ ] No unintended edits to unrelated games or deployment files

---

## License

By contributing to ORZ Games, you agree that your contributions are licensed under the project's [MIT License](LICENSE).
