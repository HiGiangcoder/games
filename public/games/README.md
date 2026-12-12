# Hosting Exported WebGL Games (Unity / Godot / HTML5)

Every folder in `public/games/<game-id>/` containing an **`orz-game.json`** manifest is **automatically discovered** by Vite — no edits to `src/games/registry.ts` or `src/games/external.ts` are needed (zero PR merge conflicts!).

## Quick Start (1 Command)

Export your game (Godot: **Export → Web**, Unity: **Build → WebGL**), then run:

```bash
# Offline game
npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode offline

# Online 1v1 (or Solo + Online 1v1)
npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode both
```

This automatically:
1. Copies the build into `public/games/my-game/`.
2. Detects `Unity`, `Godot`, or `HTML5` and warns on Unity compression pitfalls.
3. Injects `<script src="/sdk/orz-sdk.js"></script>` into `index.html`.
4. Generates `public/games/my-game/orz-game.json`.

Then validate and test locally:

```bash
npm run game:validate
npm run dev
```

Your game is live at `/play/my-game` — and both `vite dev` and production Nginx automatically serve `/games/` with `COOP`/`COEP` headers (`SharedArrayBuffer` / WASM threads ready!).

## Folder Layout

```text
public/games/my-game/
├── orz-game.json     <- auto-discovered game manifest (required)
├── index.html        <- entry point (loads /sdk/orz-sdk.js)
├── index.js / Build/ <- engine loader + scripts
├── *.wasm            <- WebAssembly binary
└── *.pck / *.data    <- packed game assets
```

## Example `orz-game.json`

```json
{
  "id": "my-game",
  "title": "My Game",
  "tagline": "One-sentence hook for the card.",
  "description": "Longer description shown beneath the game stage.",
  "category": "arcade",
  "tags": ["godot", "webgl", "multiplayer"],
  "accentColor": "#38bdf8",
  "icon": "🚀",
  "engine": "Godot",
  "source": "webgl",
  "entry": "index.html",
  "status": "playable",
  "supportsTouch": true,
  "muteBackgroundMusic": true,
  "controls": [
    { "keys": "WASD", "action": "Move" }
  ],
  "multiplayer": {
    "mode": "both",
    "showInviteBar": true
  }
}
```

## Native Engine Plugins

- **Godot 4:** `plugins/godot/addons/orz_sdk/` (`OrzSDK` autoload for Offline + Online 1v1)
- **Unity WebGL:** `plugins/unity/OrzGamesSDK/` (`OrzSDK.cs` + `.jslib` + `ORZ` WebGL Template)
- **HTML5 / JS / TS:** `/sdk/orz-sdk.js` + `plugins/sdk/orz-sdk.d.ts`

See `public/games/example-webgl/` for a complete live demo of both Offline and Online 1v1 SDK features.
