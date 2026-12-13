# ORZ Games Contributor Plugins (Unity / Godot / HTML5 WebGL)

Export a WebGL game from **Unity**, **Godot 4**, or **HTML5**, drop a **`config.yml`** (+ optional **`README.md`**) inside `public/games/<your-game-id>/`, and you're done — **zero React code**, **zero `index.html` edits**, **zero merge conflicts**, with built-in **Offline + Online 1v1** capabilities.

## What's Included

| Package | Path | Use Case |
| --- | --- | --- |
| **Universal Browser SDK** | `public/sdk/orz-sdk.js` (`plugins/sdk/orz-sdk.d.ts`) | Auto-injected into every `public/games/<id>/index.html` during dev & build |
| **Godot 4 Addon** | `plugins/godot/addons/orz_sdk/` | Copy into `res://addons/orz_sdk/` and enable `ORZ Games SDK` for the `OrzSDK` autoload |
| **Unity WebGL Package** | `plugins/unity/OrzGamesSDK/` | Install via UPM (or copy to `Assets/Plugins/`), includes `OrzSDK.cs`, `.jslib`, and `ORZ` WebGL Template |
| **Optional CLI** | `npm run game:import` & `npm run game:validate` | Scaffolds `config.yml` + `README.md` and validates Unity/Godot exports |

## Offline vs Online Modes (`config.yml`)

Set `mode:` in `public/games/<your-game-id>/config.yml`:

- **`mode: offline`** (default):
  - Live HUD score (`setScore`), persistent personal best (`setHighScore`), custom HUD stats (`setStats`), persistent key-value saves (`storage`), signed-in player profile (`getPlayer`), and Hub SFX (`playSfx`).
- **`mode: online`** or **`mode: both`**:
  - Everything in Offline **plus** built-in **ORZ Invite Bar** (copy link + invite `@username` via Chat), rejoin-safe `host`/`guest` roles, durable SQLite match state (`setState`/`finishMatch`), and **~25ms WebRTC P2P DataChannel** (`send`/`sendSnapshot`) with automatic SSE relay fallback.

## 2-Step Workflow

1. Drop your WebGL export into `public/games/my-game/` along with `config.yml` and optional `README.md` *(or run `npm run game:import -- --src /path/to/export --id my-game --mode both`)*.
2. Run `npm run game:validate` and `npm run dev` → open `http://localhost:5173/play/my-game`.

See [`CONTRIBUTING.md`](../CONTRIBUTING.md) ([Tiếng Việt](../CONTRIBUTING.vi.md)) for full instructions.
