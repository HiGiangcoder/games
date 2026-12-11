import './StarfieldFooter.css';

interface TinyStar {
  id: number;
  x: number;
  y: number;
  size: number;
  duration: number;
  delay: number;
  tone: 'white' | 'blue' | 'ice';
  sparkle: boolean;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TINY_STARS: TinyStar[] = (() => {
  const rand = seededRandom(904271);
  const list: TinyStar[] = [];
  for (let i = 0; i < 115; i++) {
    const toneRoll = rand();
    const tone: TinyStar['tone'] = toneRoll < 0.52 ? 'white' : toneRoll < 0.84 ? 'blue' : 'ice';
    const sparkle = i % 13 === 0;
    list.push({
      id: i,
      x: 1.5 + Math.round(rand() * 970) / 10,
      y: 8 + Math.round(rand() * 840) / 10,
      size: sparkle ? 5.5 + Math.round(rand() * 25) / 10 : 1 + Math.round(rand() * 14) / 10,
      duration: 2.2 + Math.round(rand() * 38) / 10,
      delay: Math.round(rand() * 48) / 10,
      tone,
      sparkle,
    });
  }
  return list;
})();

/** Field of tiny twinkling stars rendered below the game cards on the hub. */
export function StarfieldFooter() {
  return (
    <section className="sky-starfield-band" aria-hidden="true">
      <svg
        className="sky-constellation-lines"
        viewBox="0 0 1000 140"
        preserveAspectRatio="none"
      >
        <polyline
          points="95,98 158,64 218,86 276,42 332,68"
          fill="none"
          stroke="rgba(186, 214, 255, 0.14)"
          strokeWidth="1"
          strokeDasharray="3 5"
        />
        <polyline
          points="665,84 724,46 792,62 848,38 912,78"
          fill="none"
          stroke="rgba(186, 230, 253, 0.16)"
          strokeWidth="1"
          strokeDasharray="3 5"
        />
      </svg>

      {TINY_STARS.map((star) =>
        star.sparkle ? (
          <span
            key={star.id}
            className={`sky-sparkle sky-sparkle-${star.tone}`}
            style={{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDuration: `${star.duration}s`,
              animationDelay: `${star.delay}s`,
            }}
          />
        ) : (
          <span
            key={star.id}
            className={`sky-tiny-star sky-tiny-star-${star.tone}`}
            style={{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDuration: `${star.duration}s`,
              animationDelay: `${star.delay}s`,
            }}
          />
        ),
      )}
    </section>
  );
}
