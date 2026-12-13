# Hosting Exported WebGL Games (Unity / Godot / HTML5)

Every folder in `public/games/<game-id>/` containing a **`config.yml`** (plus an optional **`README.md`**) is **automatically discovered** by Vite — no React code, no edits to `index.html`, `registry.ts`, or `external.ts` required!

## Drop-In Folder Layout (Just 2 Files!)

```text
public/games/my-game/
├── config.yml        <- game title, category, mode, controls (required)
├── README.md         <- Markdown description / how to play (optional — rendered under the game!)
├── index.html        <- entry point (/sdk/orz-sdk.js is auto-injected!)
├── index.js / Build/ <- engine loader + scripts
├── *.wasm            <- WebAssembly binary
└── *.pck / *.data    <- packed game assets
```

### Example `config.yml`

```yaml
title: My Game
tagline: One-sentence hook for the Hub card.
category: arcade     # arcade | puzzle | action | strategy | casual
mode: offline        # offline | online | both
icon: 🚀
accentColor: "#38bdf8"
supportsTouch: true
controls:
  - keys: WASD
    action: Move
```

*(Only `title` is required — `id`, `engine`, `entry`, and `tags` are auto-detected! `config.yaml` and `orz-game.json` are also supported.)*

## Optional 1-Command CLI

```bash
npm run game:import -- --src /path/to/export --id my-game --title "My Game" --mode both
npm run game:validate
npm run dev
```

Your game is live at `/play/my-game` with `COOP`/`COEP` headers enabled automatically for WASM threads (`SharedArrayBuffer`).

## Native Engine Plugins (Offline + Online 1v1)

- **Godot 4:** `plugins/godot/addons/orz_sdk/` (`OrzSDK` autoload)
- **Unity WebGL:** `plugins/unity/OrzGamesSDK/` (`OrzSDK.cs` + `.jslib` + `ORZ` WebGL Template)
- **HTML5 / JS / TS:** `/sdk/orz-sdk.js` (auto-injected!) + `plugins/sdk/orz-sdk.d.ts`

See `public/games/example-webgl/` for a live working sample of `config.yml` + `README.md` + Offline & Online 1v1 SDK.
