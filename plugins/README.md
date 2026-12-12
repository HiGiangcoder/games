# ORZ Games Contributor Plugins (Unity / Godot / HTML5 WebGL)

Export a WebGL game from **Unity**, **Godot 4**, or **HTML5** and drop it into ORZ Games with **zero React code**, **zero merge conflicts**, and built-in **Offline + Online 1v1** capabilities.

## What's Included

| Package | Path | Use Case |
| --- | --- | --- |
| **Universal Browser SDK** | `public/sdk/orz-sdk.js` (`plugins/sdk/orz-sdk.d.ts`) | Automatically served at `/sdk/orz-sdk.js` for any HTML5 / Unity / Godot build |
| **Godot 4 Addon** | `plugins/godot/addons/orz_sdk/` | Copy into `res://addons/orz_sdk/` and enable `ORZ Games SDK` for the `OrzSDK` autoload |
| **Unity WebGL Package** | `plugins/unity/OrzGamesSDK/` | Install via UPM (or copy to `Assets/Plugins/`), includes `OrzSDK.cs`, `.jslib`, and the `ORZ` WebGL Template |
| **Contributor CLI** | `npm run game:import` & `npm run game:validate` | One-command import, auto engine detection, SDK injection, and manifest validation |

## Offline vs Online Modes

Configure `"multiplayer"` inside your game's `public/games/<your-game-id>/orz-game.json`:

- **Offline game** (`"mode": "offline"`):
  - Live HUD score (`setScore`), persistent personal best (`setHighScore`), custom HUD stats (`setStats`), persistent key-value save data (`storage`), signed-in player profile (`getPlayer`), and hub SFX (`playSfx`).
- **Online 1v1 game** (`"mode": "online"` or `"mode": "both"`):
  - Everything in Offline **plus**:
  - Built-in **ORZ Invite Bar** (copy invite link + invite `@username` directly via ORZ Chat).
  - Automatic URL deep-link join (`/play/<id>?match=<id>&mode=online`) with authoritative `host` / `guest` role assignment and reload/rejoin recovery.
  - Ultra-low-latency **~25ms WebRTC P2P DataChannel** (`send` / `sendSnapshot`) with automatic memory-only SSE relay fallback.
  - Atomic durable SQLite match state (`setState` / `finishMatch`).

## 3-Step Workflow

1. **Add the plugin** in Godot (`plugins/godot/addons/orz_sdk/`) or Unity (`plugins/unity/OrzGamesSDK/`).
2. **Export for Web** and run:
   ```bash
   npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode offline
   # Or for Online / Solo+Online:
   npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode both
   ```
3. **Validate & Preview**:
   ```bash
   npm run game:validate
   npm run dev
   ```
   Open `http://localhost:5173/play/my-game`. No edits to `registry.ts` or `external.ts` required!
