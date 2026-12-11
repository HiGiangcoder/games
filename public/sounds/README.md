# Audio credits

All sound effects and music in this folder are **CC0 1.0 (public domain)** assets.
They are free to use, modify, and redistribute for any purpose, commercial or
non-commercial, without attribution. Credits are listed here as a courtesy.

## Sound effects (`sfx/`)

Sourced from Kenney.nl audio packs (CC0 1.0), mirrored on GitHub via
`GeorgeQLe/assets-sfx-ui` and `GeorgeQLe/assets-sfx-combat`:

- UI: `click`, `select`, `drop`, `error`, `confirmation`, `back`, `switch`,
  `open`, `close`, `bong`, `tick`
- Impact: `impactWood`, `impactMetal`, `impactSoft`
- Sci-fi: `explosion`, `laser`, `boom`
- RPG: `collect`, `metalClick`

## Music

- `music/hub-loop.ogg` — soft ambient pad loop generated procedurally for the
  arcade hub. CC0 1.0, safe to use and redistribute.
- `music/bg-loop.ogg` — "Battle Theme I (loop)". CC0 1.0, from the OpenGameArt
  CC0 collection (mirrored via `zuujis-cc0/opengameart-music`).

The hub loop plays on the home/hub pages; the game loop starts when a game is
opened. Both use the volume saved in Settings (stored under
`orz-games:settings:audio`).

## Replacing assets

Drop a new file with the same name into `sfx/` or `music/`. Paths are defined
in `src/lib/audioAssets.ts`; adding a new SFX means extending the `SfxName`
union and `SFX_PATHS` map there.
