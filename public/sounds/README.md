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
- `music/hub-loop.ogg` — soft ambient pad loop generated procedurally (CC0 1.0)

Users can switch tracks or enable **Shuffle** anytime in **Settings → Game Sound**
(saved under `orz-games:settings:audio`).

## Echo Voyager model voice (`echo-voyager/voice/`)

489 short narrated clips (Ogg Opus, mono 24 kHz) for the native-model lines of
Echo Voyager: every shadowing phrase, tongue twister, speed-reflex target and
dialogue NPC turn, in **US / UK / AU** voices. Filenames are content hashes;
the mapping lives in `src/games/echo-voyager/data/sampleAudio.ts`.

These are excluded from the CC0 statement above: they are generated speech from
neural TTS voices, produced for this project. To swap in human recordings later,
keep the same filenames and re-encode to Ogg Opus mono. Lines without a clip
fall back automatically to the browser `speechSynthesis` voice.
