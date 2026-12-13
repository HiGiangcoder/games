export interface GameHudStat {
  label: string;
  value: string;
}

interface GameHudProps {
  /** Current score — omit (or null) to hide the row. */
  score?: number | null;
  /** Label for the score pill (defaults to "Score"; games may use "Coins"). */
  scoreLabel?: string;
  /** Personal best — omitted/0 hides the row. */
  best?: number;
  /** Game-specific counters (timer, lives, ...). */
  stats?: GameHudStat[];
}

/**
 * Shared stat row a game can render inside its own layout when it wants the
 * familiar Score/Best pills. Scores belong to the game, not the hub, so this
 * is purely presentational: pass plain values, it never persists anything.
 */
export function GameHud({ score, scoreLabel = 'Score', best, stats = [] }: GameHudProps) {
  if (score === undefined && !best && stats.length === 0) return null;

  return (
    <div className="game-hud" role="status" aria-label="Game status">
      {score !== null && score !== undefined && (
        <span className="hud-stat">
          <span className="hud-stat-label">{scoreLabel}</span>
          <span className="hud-stat-value">{score}</span>
        </span>
      )}

      {!!best && best > 0 && (
        <span className="hud-stat hud-stat-best">
          <span className="hud-stat-label">Best</span>
          <span className="hud-stat-value">{best}</span>
        </span>
      )}

      {stats.map((stat) => (
        <span className="hud-stat" key={stat.label}>
          <span className="hud-stat-label">{stat.label}</span>
          <span className="hud-stat-value">{stat.value}</span>
        </span>
      ))}
    </div>
  );
}
