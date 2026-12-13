import { memo, useEffect, useState, type CSSProperties } from 'react';
import { isAmbientActive, subscribeAmbient } from '@/lib/ambientMotion';
import './SkyBackdrop.css';

interface AmbientStar {
  id: number;
  x: number;
  y: number;
  size: number;
  opacity: number;
  duration: number;
  delay: number;
  tone: 'white' | 'ice' | 'blue';
  sparkle: boolean;
}

interface ShootingStar {
  id: number;
  x: number;
  y: number;
  length: number;
  travel: number;
  angle: number;
  durationMs: number;
  thickness: number;
  bright: boolean;
}

type ShowerPhase = 'calm' | 'burst' | 'storm';

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AMBIENT_STARS: AmbientStar[] = (() => {
  const rand = seededRandom(20261211);
  const stars: AmbientStar[] = [];
  for (let i = 0; i < 210; i++) {
    const roll = rand();
    const tone: AmbientStar['tone'] = roll < 0.48 ? 'white' : roll < 0.8 ? 'ice' : 'blue';
    const sparkle = i % 19 === 0;
    stars.push({
      id: i,
      x: Math.round(rand() * 1000) / 10,
      y: Math.round(rand() * 1000) / 10,
      size: sparkle ? 5 + Math.round(rand() * 25) / 10 : 0.9 + Math.round(rand() * 15) / 10,
      opacity: 0.3 + Math.round(rand() * 62) / 100,
      duration: 2.2 + Math.round(rand() * 44) / 10,
      delay: Math.round(rand() * 52) / 10,
      tone,
      sparkle,
    });
  }
  return stars;
})();

/**
 * Static star layer, memoized so meteor state updates never re-render the
 * ~200 spans. Plain stars have no animation at all: they are painted once and
 * never promoted to their own compositor layer.
 */
const AmbientStarfield = memo(function AmbientStarfield() {
  return (
    <div className="sky-ambient-stars">
      {AMBIENT_STARS.map((star) =>
        star.sparkle ? (
          <span
            key={star.id}
            className={`sky-ambient-sparkle sky-ambient-sparkle-${star.tone}`}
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
            className={`sky-ambient-star sky-ambient-star-${star.tone}`}
            style={{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              opacity: star.opacity,
            }}
          />
        ),
      )}
    </div>
  );
});

/**
 * Fixed night-sky atmosphere with dense blue-white stars and organic meteor
 * showers that ebb and flow between calm lone streaks, medium bursts, and
 * continuous shooting-star storms.
 */
export function SkyBackdrop() {
  const [meteors, setMeteors] = useState<ShootingStar[]>([]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    let disposed = false;
    let nextId = 1;
    let ambientActive = isAmbientActive();
    let showering = false;
    const timers = new Set<number>();

    const trackTimeout = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!disposed) fn();
      }, ms);
      timers.add(id);
    };

    const spawnMeteor = (baseAngle: number, intense = false) => {
      if (document.hidden || !ambientActive) return;
      const id = nextId++;
      const durationMs = Math.round(intense ? 780 + Math.random() * 560 : 950 + Math.random() * 650);
      const meteor: ShootingStar = {
        id,
        x: 6 + Math.random() * 88,
        y: -2 + Math.random() * 46,
        length: Math.round((intense ? 100 : 85) + Math.random() * 110),
        travel: Math.round((intense ? 340 : 280) + Math.random() * 280),
        angle: baseAngle + (Math.random() - 0.5) * 10,
        durationMs,
        thickness: (intense ? 1.5 : 1.2) + Math.random() * 1.1,
        bright: intense ? Math.random() > 0.35 : Math.random() > 0.65,
      };
      setMeteors((prev) => [...prev.slice(-9), meteor]);
      trackTimeout(() => {
        setMeteors((prev) => prev.filter((item) => item.id !== id));
      }, durationMs + 140);
    };

    // Cycle organically through: burst -> calm -> continuous storm -> burst -> calm...
    const phaseOrder: ShowerPhase[] = ['burst', 'calm', 'storm', 'calm', 'burst', 'storm'];
    let phaseIndex = 0;

    const runNextPhase = (delayMs: number) => {
      trackTimeout(() => {
        if (!ambientActive) return;
        const phase = phaseOrder[phaseIndex % phaseOrder.length];
        phaseIndex += 1;
        const sharedAngle = 132 + (Math.random() - 0.5) * 16;

        if (phase === 'calm') {
          // Light phase: 1–3 occasional lone shooting stars spaced nicely apart.
          const count = 1 + Math.floor(Math.random() * 3);
          let cursor = 0;
          for (let i = 0; i < count; i++) {
            trackTimeout(() => spawnMeteor(sharedAngle, false), cursor);
            cursor += 1600 + Math.random() * 2200;
          }
          runNextPhase(cursor + 1200 + Math.random() * 1800);
        } else if (phase === 'burst') {
          // Medium shower: lively cluster of 4–7 meteors streaking across ~2s.
          const count = 4 + Math.floor(Math.random() * 4);
          let cursor = 0;
          for (let i = 0; i < count; i++) {
            trackTimeout(() => spawnMeteor(sharedAngle, true), cursor);
            cursor += 200 + Math.random() * 340;
          }
          runNextPhase(cursor + 2400 + Math.random() * 2600);
        } else {
          // Continuous storm: sustained stream of meteors pouring across the sky for ~7–10s.
          const stormDuration = 7000 + Math.random() * 3000;
          let cursor = 0;
          while (cursor < stormDuration) {
            const offset = cursor;
            trackTimeout(() => {
              spawnMeteor(sharedAngle, true);
              if (Math.random() > 0.62) {
                trackTimeout(() => spawnMeteor(sharedAngle, true), 90 + Math.random() * 140);
              }
            }, offset);
            cursor += 340 + Math.random() * 380;
          }
          runNextPhase(stormDuration + 2800 + Math.random() * 2800);
        }
      }, delayMs);
    };

    const startShower = () => {
      if (disposed || showering || !ambientActive) return;
      showering = true;
      runNextPhase(600);
    };

    const stopShower = () => {
      showering = false;
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      setMeteors((prev) => (prev.length === 0 ? prev : []));
    };

    // No timers, no DOM churn and no paint work while the hub is idle: showers
    // exist only during the short grace window after real user input.
    const unsubscribeAmbient = subscribeAmbient((next) => {
      ambientActive = next;
      if (next) startShower();
      else stopShower();
    });
    if (ambientActive) startShower();

    return () => {
      disposed = true;
      unsubscribeAmbient();
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
    };
  }, []);

  return (
    <div className="sky-backdrop" aria-hidden="true">
      <div className="sky-nebula sky-nebula-top" />
      <div className="sky-nebula sky-nebula-horizon" />
      <AmbientStarfield />

      {/* Dynamic blue-white meteor showers */}
      <div className="sky-meteors">
        {meteors.map((meteor) => (
          <div
            key={meteor.id}
            className="sky-meteor-anchor"
            style={{
              left: `${meteor.x}%`,
              top: `${meteor.y}%`,
              transform: `rotate(${meteor.angle}deg)`,
            }}
          >
            <span
              className={`sky-meteor-streak ${meteor.bright ? 'sky-meteor-streak-bright' : ''}`}
              style={
                {
                  width: `${meteor.length}px`,
                  height: `${meteor.thickness}px`,
                  animationDuration: `${meteor.durationMs}ms`,
                  '--meteor-travel': `${meteor.travel}px`,
                } as CSSProperties
              }
            />
          </div>
        ))}
      </div>
    </div>
  );
}
