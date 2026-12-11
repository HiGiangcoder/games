# Hosting exported games here

Drop a web export (Godot **Web** preset, Unity **WebGL** build, or any
HTML5 game with an `index.html` entry point) into a folder here:

```
public/games/my-game/
  index.html        <- entry point (required)
  index.js / Build/ <- loader + engine files from the export
  index.wasm / *.wasm
  *.pck / *.data    <- packed game data, keep next to index.html
```

Then register it in `src/games/external.ts`:

```ts
{
  id: 'my-game',
  title: 'My Game',
  tagline: '…',
  description: '…',
  category: 'arcade',
  tags: ['webgl'],
  accentColor: '#38bdf8',
  icon: '🚀',
  controls: [{ keys: 'WASD', action: 'Move' }],
  supportsTouch: true,
  source: 'webgl',
  engine: 'Godot',
  url: '/games/my-game/index.html',
}
```

and rebuild/redeploy. The game appears on the hub at `/play/my-game`.

Notes:

- Run the export through a local web server to test (do **not** open
  `index.html` via `file://` — WebGL/wasm is blocked there). In this
  project `npm run dev` / `npm run preview` already serve `public/`.
- Production nginx serves `/games/` with `Cross-Origin-Opener-Policy` /
  `Cross-Origin-Embedder-Policy` headers so wasm threads
  (`SharedArrayBuffer`) work, and returns a real 404 (not the SPA index)
  for missing files.
- Sending the SCORE back to the hub: from the game page call
  `window.parent.postMessage({ type: 'orz:score', score: 1234 }, '*')`
  (see `example-webgl/index.html` for a working sample). Use
  `orz:highscore` the same way to persist a personal best.

`example-webgl/` is a tiny self-contained demo of that bridge — replace or
remove it along with its entry in `external.ts` when you add real games.
