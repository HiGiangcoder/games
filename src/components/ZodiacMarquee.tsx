import './ZodiacMarquee.css';

interface ConstellationStar {
  x: number;
  y: number;
  r?: number;
}

interface ZodiacConstellation {
  id: string;
  name: string;
  stars: ConstellationStar[];
  lines: readonly [number, number][];
}

/**
 * All 12 Zodiac star constellations rendered as glowing star-dots + golden
 * connecting lines (inspired by Constellation Canvas in example/static/app.js).
 * Coordinates are normalized within [0..1] inside each constellation box.
 */
const ZODIAC_CONSTELLATIONS: ZodiacConstellation[] = [
  {
    id: 'aries',
    name: 'Aries',
    stars: [
      { x: 0.18, y: 0.36, r: 2.5 }, // Hamal
      { x: 0.44, y: 0.44, r: 2.1 }, // Sheratan
      { x: 0.64, y: 0.58, r: 1.8 }, // Mesarthim
      { x: 0.78, y: 0.74, r: 1.6 }, // 41 Ari
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
    ],
  },
  {
    id: 'taurus',
    name: 'Taurus',
    stars: [
      { x: 0.48, y: 0.56, r: 2.6 }, // Aldebaran
      { x: 0.8, y: 0.24, r: 2.2 }, // Elnath
      { x: 0.72, y: 0.42, r: 1.9 }, // Zeta Tau
      { x: 0.34, y: 0.64, r: 1.8 }, // Hyadum I
      { x: 0.38, y: 0.48, r: 1.8 }, // Hyadum II
      { x: 0.52, y: 0.44, r: 2.0 }, // Ain
      { x: 0.2, y: 0.72, r: 1.7 },
    ],
    lines: [
      [6, 3],
      [3, 0],
      [0, 4],
      [4, 5],
      [5, 2],
      [2, 1],
      [0, 5],
    ],
  },
  {
    id: 'gemini',
    name: 'Gemini',
    stars: [
      { x: 0.36, y: 0.18, r: 2.4 }, // Castor
      { x: 0.62, y: 0.22, r: 2.5 }, // Pollux
      { x: 0.68, y: 0.66, r: 2.1 }, // Alhena
      { x: 0.54, y: 0.54, r: 1.9 }, // Wasat
      { x: 0.36, y: 0.48, r: 1.9 }, // Mebsuta
      { x: 0.28, y: 0.72, r: 1.8 }, // Tejat
    ],
    lines: [
      [0, 1],
      [0, 4],
      [4, 5],
      [1, 3],
      [3, 2],
      [4, 3],
    ],
  },
  {
    id: 'cancer',
    name: 'Cancer',
    stars: [
      { x: 0.48, y: 0.18, r: 2.0 }, // Iota Cnc
      { x: 0.5, y: 0.44, r: 2.1 }, // Asellus Borealis
      { x: 0.52, y: 0.58, r: 2.3 }, // Asellus Australis
      { x: 0.28, y: 0.78, r: 2.0 }, // Al Tarf
      { x: 0.74, y: 0.76, r: 2.0 }, // Acubens
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [2, 4],
    ],
  },
  {
    id: 'leo',
    name: 'Leo',
    stars: [
      { x: 0.48, y: 0.74, r: 2.6 }, // Regulus
      { x: 0.32, y: 0.42, r: 2.2 }, // Algieba
      { x: 0.84, y: 0.42, r: 2.3 }, // Denebola
      { x: 0.62, y: 0.44, r: 2.0 }, // Zosma
      { x: 0.38, y: 0.58, r: 1.9 }, // Eta Leo
      { x: 0.24, y: 0.26, r: 1.9 }, // Adhafera
      { x: 0.38, y: 0.2, r: 1.7 },
    ],
    lines: [
      [0, 4],
      [4, 1],
      [1, 5],
      [5, 6],
      [1, 3],
      [3, 2],
      [2, 0],
      [3, 4],
    ],
  },
  {
    id: 'virgo',
    name: 'Virgo',
    stars: [
      { x: 0.22, y: 0.32, r: 2.0 }, // Vindemiatrix
      { x: 0.4, y: 0.48, r: 2.1 }, // Porrima
      { x: 0.56, y: 0.34, r: 1.9 }, // Auva
      { x: 0.76, y: 0.4, r: 1.8 }, // Zavijava
      { x: 0.58, y: 0.62, r: 2.0 }, // Heze
      { x: 0.38, y: 0.76, r: 2.6 }, // Spica
      { x: 0.74, y: 0.72, r: 1.8 }, // Syrma
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [1, 4],
      [2, 4],
      [4, 5],
      [1, 5],
      [4, 6],
    ],
  },
  {
    id: 'libra',
    name: 'Libra',
    stars: [
      { x: 0.5, y: 0.2, r: 2.5 }, // Zubeneschamali
      { x: 0.26, y: 0.48, r: 2.4 }, // Zubenelgenubi
      { x: 0.74, y: 0.5, r: 2.0 }, // Zubenelhakrabi
      { x: 0.34, y: 0.78, r: 2.0 }, // Brachium
      { x: 0.68, y: 0.78, r: 1.8 },
    ],
    lines: [
      [0, 1],
      [0, 2],
      [1, 2],
      [1, 3],
      [2, 4],
    ],
  },
  {
    id: 'scorpius',
    name: 'Scorpius',
    stars: [
      { x: 0.2, y: 0.22, r: 2.1 }, // Graffias
      { x: 0.3, y: 0.3, r: 2.0 }, // Dschubba
      { x: 0.4, y: 0.44, r: 2.7 }, // Antares
      { x: 0.48, y: 0.58, r: 1.9 },
      { x: 0.56, y: 0.7, r: 1.9 },
      { x: 0.68, y: 0.78, r: 1.9 },
      { x: 0.78, y: 0.7, r: 2.0 },
      { x: 0.84, y: 0.58, r: 2.3 }, // Shaula
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 7],
    ],
  },
  {
    id: 'sagittarius',
    name: 'Sagittarius',
    stars: [
      { x: 0.5, y: 0.2, r: 2.1 }, // Kaus Borealis (lid)
      { x: 0.34, y: 0.42, r: 2.2 }, // Kaus Media
      { x: 0.66, y: 0.4, r: 2.3 }, // Phi / Nunki
      { x: 0.18, y: 0.58, r: 2.0 }, // Alnasl (spout)
      { x: 0.34, y: 0.74, r: 2.5 }, // Kaus Australis
      { x: 0.64, y: 0.72, r: 2.1 }, // Ascella
      { x: 0.84, y: 0.56, r: 1.9 }, // Tau Sgr (handle)
    ],
    lines: [
      [0, 1],
      [0, 2],
      [1, 2],
      [1, 3],
      [3, 4],
      [1, 4],
      [4, 5],
      [2, 5],
      [2, 6],
      [5, 6],
    ],
  },
  {
    id: 'capricorn',
    name: 'Capricorn',
    stars: [
      { x: 0.2, y: 0.32, r: 2.2 }, // Algedi
      { x: 0.34, y: 0.44, r: 2.1 }, // Dabih
      { x: 0.54, y: 0.5, r: 1.9 },
      { x: 0.82, y: 0.3, r: 2.5 }, // Deneb Algedi
      { x: 0.72, y: 0.62, r: 2.0 }, // Nashira
      { x: 0.5, y: 0.78, r: 2.1 }, // Zeta Cap
      { x: 0.32, y: 0.64, r: 1.8 },
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 0],
    ],
  },
  {
    id: 'aquarius',
    name: 'Aquarius',
    stars: [
      { x: 0.24, y: 0.32, r: 2.3 }, // Sadalsuud
      { x: 0.46, y: 0.24, r: 2.4 }, // Sadalmelik
      { x: 0.62, y: 0.38, r: 2.0 }, // Sadachbia
      { x: 0.76, y: 0.3, r: 1.8 },
      { x: 0.48, y: 0.56, r: 1.9 }, // Ancha
      { x: 0.64, y: 0.68, r: 2.2 }, // Skat
      { x: 0.8, y: 0.76, r: 1.8 },
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [1, 4],
      [4, 5],
      [5, 6],
    ],
  },
  {
    id: 'pisces',
    name: 'Pisces',
    stars: [
      { x: 0.5, y: 0.74, r: 2.4 }, // Alrescha (knot)
      { x: 0.34, y: 0.58, r: 1.9 },
      { x: 0.22, y: 0.4, r: 2.0 },
      { x: 0.14, y: 0.26, r: 1.9 },
      { x: 0.3, y: 0.24, r: 1.8 },
      { x: 0.66, y: 0.56, r: 1.9 },
      { x: 0.78, y: 0.34, r: 2.1 },
      { x: 0.86, y: 0.22, r: 1.8 },
    ],
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 2],
      [0, 5],
      [5, 6],
      [6, 7],
    ],
  },
];

function ConstellationGraphic({ constellation }: { constellation: ZodiacConstellation }) {
  const width = 220;
  const height = 148;
  const padX = 20;
  const padY = 16;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = constellation.stars.map((s) => ({
    cx: padX + s.x * innerW,
    cy: padY + s.y * innerH,
    r: (s.r ?? 2) * 1.45,
  }));

  return (
    <svg
      className="zodiac-constellation-svg"
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
    >
      {/* Blue-white starlight connecting lines + soft glacial outer aura */}
      {constellation.lines.map(([aIdx, bIdx], idx) => {
        const a = coords[aIdx];
        const b = coords[bIdx];
        if (!a || !b) return null;
        return (
          <g key={idx}>
            <line
              x1={a.cx}
              y1={a.cy}
              x2={b.cx}
              y2={b.cy}
              stroke="rgba(96, 165, 250, 0.22)"
              strokeWidth="5.2"
              strokeLinecap="round"
            />
            <line
              x1={a.cx}
              y1={a.cy}
              x2={b.cx}
              y2={b.cy}
              stroke="rgba(219, 240, 255, 0.56)"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </g>
        );
      })}

      {/* Luminous blue-white star-dots: soft cyan-blue halo + ice-blue ring + pure white core */}
      {coords.map((pt, idx) => (
        <g
          key={idx}
          className="zodiac-star-node"
          style={{
            animationDelay: `${((idx * 0.7 + constellation.name.length * 0.3) % 4).toFixed(2)}s`,
          }}
        >
          <circle cx={pt.cx} cy={pt.cy} r={pt.r * 4.2} fill="url(#orz-constellation-star-glow)" />
          <circle cx={pt.cx} cy={pt.cy} r={pt.r} fill="#bae6fd" fillOpacity="0.95" />
          <circle cx={pt.cx} cy={pt.cy} r={pt.r * 0.6} fill="#ffffff" />
        </g>
      ))}
    </svg>
  );
}

function ZodiacTrackGroup({ suffix, ariaHidden }: { suffix: string; ariaHidden?: boolean }) {
  return (
    <div className="zodiac-track-group" aria-hidden={ariaHidden}>
      {ZODIAC_CONSTELLATIONS.map((constellation) => (
        <div key={`${constellation.id}-${suffix}`} className="zodiac-item">
          <ConstellationGraphic constellation={constellation} />
          <span className="zodiac-name">{constellation.name}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Dreamy left-to-right zodiac star constellations submerged behind the hero title
 * ("Pick a game. Play instantly."), styled with glowing star-dots & golden lines.
 */
export function ZodiacMarquee() {
  return (
    <div className="zodiac-backdrop" aria-hidden="true">
      {/* Shared SVG gradient definition for glowing blue-white constellation star-dots */}
      <svg className="zodiac-svg-defs" width="0" height="0" aria-hidden="true">
        <defs>
          <radialGradient id="orz-constellation-star-glow">
            <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.82" />
            <stop offset="40%" stopColor="#7dd3fc" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </radialGradient>
        </defs>
      </svg>

      <div className="zodiac-viewport">
        <div className="zodiac-track">
          <ZodiacTrackGroup suffix="a" />
          <ZodiacTrackGroup suffix="b" ariaHidden />
        </div>
      </div>
    </div>
  );
}
