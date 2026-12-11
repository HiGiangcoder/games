# Taste

## Communication
- Writes in Vietnamese and expects replies in Vietnamese (assistant's Vietnamese summaries were accepted without correction). Confidence: 0.75

## Product expectations
- When building a clone of an existing game, expects strict fidelity to the original's canonical conventions (e.g., standard 4-cell Tetris tetrominoes, Z rotating counter-clockwise vs X clockwise) — creative variants or invented pieces are treated as bugs. Confidence: 0.7
- In Battleship, wants the firing rule changed so a hit lets the shooter fire again, repeatedly in succession, instead of passing the turn after a hit. Confidence: 0.85

## UI / UX
- Wants a minimal, compact "style minimum" UI across ALL games: navigation and chrome (hub link, game title, controls toggle, fullscreen) consolidated into the top header; score/timer/counters + restart + mode-select placed in a slim column on the LEFT side (explicitly correcting a below-the-stage row) so the play area gets maximum size — and NOTHING may sit above the board: even the invite-link/lobby panel must go in the left column, since anything on top pushes the play space down; footer and extra bars removed outside the hub. Stated as a general goal ("game phải gọn, giúp tăng UX-UI") applying to other games too, and prefers dropping redundant toggle buttons when mouse/gesture controls already cover the action. Confidence: 0.85
- For new games' 1v1 multiplayer, replicate the established invite-lobby flow from the Tetris (block-stack) game — invite link, owner picks rules, both Ready → simultaneous start, opponent spectate panel, race win/lose, Return to lobby — rather than inventing a new flow. Confidence: 0.8
