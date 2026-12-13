## About Example WebGL Game

Zero-config WebGL sample auto-discovered directly from `public/games/example-webgl/config.yml` and this `README.md`.

### What This Sample Demonstrates

- **Offline SDK (`/sdk/orz-sdk.js`):** live HUD score (`ORZ.setScore`), persistent personal best (`ORZ.setHighScore`), custom HUD stats (`ORZ.setStats`), persistent save storage (`ORZ.storage`), and signed-in player profile (`ORZ.getPlayer`).
- **Online 1v1 SDK (`ORZ.net`):** built-in **Solo / 1v1 Online** bar with `InvitePanel`, rejoin-safe Host/Guest seats, durable SQLite state, and ~25ms **WebRTC P2P DataChannel** (automatic SSE relay fallback).

> Want to add your own Unity or Godot 4 WebGL game? Drop your export folder into `public/games/<your-game-id>/` with just a `config.yml` and an optional `README.md` — no code edits required!
