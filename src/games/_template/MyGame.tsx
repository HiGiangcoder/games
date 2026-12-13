import { useEffect, useState } from 'react';
import type { GameComponentProps } from '../types';
import { createGameStorage } from '@/lib/storage';
import { GameHud } from '@/components/GameHud';
import './MyGame.css';

/** Replace with your game's id — this namespace is where YOUR game stores its own data. */
const storage = createGameStorage('my-game');

/**
 * Minimal native game. Copy `_template/` to `src/games/<your-game-id>/`,
 * rename this file, then edit `config.yml` (mostly the copy) — that's it.
 *
 * Scoring belongs to the game: keep it in local state, persist your own best
 * through `storage`, and render `GameHud` if you want the familiar pills.
 * The hub never sees your numbers.
 */
export default function MyGame(_props: GameComponentProps) {
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => storage.getHighScore());

  useEffect(() => {
    if (score > 0 && storage.saveHighScore(score)) {
      setBest(storage.getHighScore());
    }
  }, [score]);

  return (
    <div className="my-game-root">
      <GameHud score={score} best={best} />
      <p className="my-game-detail">Replace this with your game.</p>
      <button type="button" className="btn btn-primary" onClick={() => setScore((s) => s + 10)}>
        +10 points
      </button>
    </div>
  );
}
