# Adding a New Game

**Copy this folder, edit the copy, done.** No registry edits, no shared-file edits.

## 1. Copy and rename

```bash
cp -r src/games/_template src/games/<your-game-id>
mv src/games/<your-game-id>/MyGame.tsx src/games/<your-game-id>/<YourGame>.tsx
mv src/games/<your-game-id>/MyGame.css src/games/<your-game-id>/<YourGame>.css
```

Then replace every `my-game` / `MyGame` placeholder inside those files.

## 2. Describe your game in `config.yml`

That is the only metadata file. `title`, `tagline` and `description` are the copy
shown on the hub. Everything else is optional and defaulted:

| Field | Default if omitted |
|---|---|
| `id` | folder name |
| `title` | folder name in Title Case |
| `entry` | the single `.tsx` at your folder root |
| `category` | `casual` |
| `engine` | auto-detected |
| `tags` | `[engine, webgl]` (+ `multiplayer` when online) |
| `icon` | 🎮 |
| `accentColor` | `#38bdf8` |
| `supportsTouch` | `true` |
| `status` | `playable` |
| `controls` | none |
| `window.width` / `window.height` | unset (default stage) — px floors, shrinks on small screens |
| `music` | none (hub soundtrack) — catalog track ids, shuffles within the set |

Valid `category`: `arcade | puzzle | action | strategy | casual`.
Valid `status`: `playable | beta | coming-soon`.

You can also drop a `README.md` beside `config.yml`: its first paragraph becomes
the card copy when `description`/`tagline` are omitted, and the full text renders
under the stage.

## 3. Build the game

Your entry component is the default export of the root `.tsx` file. It receives
**no props** from the hub — scoring is yours:

- keep score in local state, persist through `createGameStorage('<your-game-id>')`
  (see `MyGame.tsx` for the pattern),
- render `<GameHud score={...} best={...} stats={[...]} />` if you want the
  familiar stat pills,
- clean up rAF/timers/listeners/audio on unmount (the hub remounts you on Restart),
- call `e.preventDefault()` on gameplay keys so the page doesn't scroll,
- prefix your CSS classes with `<game-id>-`.

JS game? Export a build instead: drop it in `public/games/<your-game-id>/` with a
`config.yml` and an `index.html` — the SDK is auto-injected. See
`public/games/example-webgl/` and `CONTRIBUTING.md`.

## 4. Verify

```bash
npm run typecheck && npm run build
npm run dev   # your game is now at /play/<your-game-id>
```

That's the whole list. The game appears on the hub automatically.
