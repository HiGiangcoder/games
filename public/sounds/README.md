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

## Music (`music/`)

Celestial / astrology soundtrack (all verified **CC0 1.0** from OpenGameArt.org,
loudness-normalized to `-16 LUFS` stereo Ogg Vorbis):

- `music/sparkling-cosmic-dust.ogg` *(Default)* — "Sparkling Cosmic Dust" by Zane Little Music (`opengameart.org/content/sparkling-cosmic-dust`)
- `music/moongate.ogg` — "Moongate" by Tsorthan Grove (`opengameart.org/content/moongate`)
- `music/alone-with-the-stars.ogg` — "Alone with the Stars" by Tsorthan Grove (`opengameart.org/content/alone-with-the-stars`)
- `music/celestial-peace.ogg` — "The Chamber of Celestial Peace" by Tsorthan Grove (`opengameart.org/content/the-chamber-of-celestial-peace`)
- `music/mystical-piano.ogg` — "Mystical Piano" by Indieteur (`opengameart.org/content/mystical-piano`)
- `music/celestial-harmony.ogg` — "Celestial Harmony" by vitalezzz (`opengameart.org/content/celestial-harmony`)

Legacy / optional arcade loops:

- `music/bg-loop.ogg` — "Battle Theme I (loop)", CC0 1.0 (`zuujis-cc0/opengameart-music`)

Per-game & hub additions (all verified **CC0 1.0** from OpenGameArt.org,
loudness-normalized to `-16 LUFS` stereo Ogg Vorbis). Each game declares its
playlist in its `config.yml` under `music:`; every track here is also part of
the selectable hub soundtrack catalog:

- `music/cozy-puzzle-title.ogg` — "Cozy Puzzle Title" by MintoDog (`opengameart.org/content/cozy-puzzle-title`) — tic-tac-toe
- `music/cozy-puzzle-in-game-2.ogg` — "Cozy Puzzle In-Game 2" by MintoDog (`opengameart.org/content/cozy-puzzle-in-game-2`) — minesweeper, tic-tac-toe
- `music/cozy-puzzle-in-game-3.ogg` — "Cozy Puzzle In-Game 3" by MintoDog (`opengameart.org/content/cozy-puzzle-in-game-3`) — minesweeper
- `music/keep-your-dream-alive.ogg` — "Keep Your Dream Alive!" by congusbongus (`opengameart.org/content/keep-your-dream-alive-seamless-loop`) — snake, block-stack
- `music/chiploop.ogg` — "Chiploop" by iamoneabe (`opengameart.org/content/chiploop`) — snake, block-stack
- `music/fusion-jazz.ogg` — "(Basically Not) Fusion Jazz" by Spring Spring (`opengameart.org/content/basically-not-fusion-jazz`) — echo-voyager
- `music/emotional-piano.ogg` — "Emotional Piano Loop" by extenz (`opengameart.org/content/emotional-piano-loop`) — othello, battleship

Per-game playlists using older tracks: astral-arcana (`moongate`,
`celestial-peace`), othello (`mystical-piano`), battleship (`celestial-harmony`),
echo-voyager (`alone-with-the-stars`).

Users can switch tracks or enable **Shuffle** anytime in **Settings → Game Sound**
(saved under `orz-games:settings:audio`). Hub music defaults to **25%**;
entering a game with its own `music:` playlist replaces the hub soundtrack,
and the game's ⚙ menu controls that game's own music/SFX levels.

## Echo Voyager model voice (`echo-voyager/voice/`)

489 short narrated clips (Ogg Opus, mono 24 kHz) for the native-model lines of
Echo Voyager: every shadowing phrase, tongue twister, speed-reflex target and
dialogue NPC turn, in **US / UK / AU** voices. Filenames are content hashes;
the mapping lives in `src/games/echo-voyager/data/sampleAudio.ts`.

These are excluded from the CC0 statement above: they are generated speech from
neural TTS voices, produced for this project. To swap in human recordings later,
keep the same filenames and re-encode to Ogg Opus mono. Lines without a clip
fall back automatically to the browser `speechSynthesis` voice.
