import type { SpreadDef } from '../engine/types';

export const SPREADS: SpreadDef[] = [
  {
    tier: 1,
    name: { en: 'Dusk Triangle', vi: 'Tam Giác Định Mệnh' },
    subtitle: { en: 'Tier I · 3 nodes', vi: 'Tầng I · 3 ô' },
    goal: 350,
    turns: 2,
    nodes: [
      { id: 0, x: 0.18, y: 0.72, label: { en: 'Past', vi: 'Quá Khứ' } },
      { id: 1, x: 0.5, y: 0.24, label: { en: 'Present', vi: 'Hiện Tại' } },
      { id: 2, x: 0.82, y: 0.72, label: { en: 'Future', vi: 'Tương Lai' }, covenant: 'fire' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [0, 2],
    ],
    oppositePairs: [[0, 2]],
  },
  {
    tier: 2,
    name: { en: 'Midnight Star', vi: 'Ngôi Sao Chiêm Tinh' },
    subtitle: { en: 'Tier II · 5 nodes', vi: 'Tầng II · 5 ô' },
    goal: 1100,
    turns: 2,
    nodes: [
      { id: 0, x: 0.12, y: 0.52, label: { en: 'East', vi: 'Đông' } },
      // Zenith / Core / Abyss are vertically stacked, so they are nudged apart
      // horizontally to guarantee they never overlap on a short board.
      { id: 1, x: 0.36, y: 0.14, label: { en: 'Zenith', vi: 'Thiên Đỉnh' }, covenant: 'air' },
      { id: 2, x: 0.5, y: 0.52, label: { en: 'Core', vi: 'Tâm' }, prism: true },
      { id: 3, x: 0.88, y: 0.52, label: { en: 'West', vi: 'Tây' } },
      { id: 4, x: 0.64, y: 0.88, label: { en: 'Abyss', vi: 'Vực Sâu' }, eclipse: true },
    ],
    edges: [
      [0, 2],
      [2, 3],
      [1, 2],
      [2, 4],
      [0, 1],
      [1, 3],
      [3, 4],
      [4, 0],
    ],
    oppositePairs: [
      [0, 3],
      [1, 4],
    ],
  },
  {
    tier: 3,
    name: { en: 'Celestial Crown', vi: 'Vương Miện Tinh Tú' },
    subtitle: { en: 'Tier III · 7 nodes', vi: 'Tầng III · 7 ô' },
    goal: 3200,
    turns: 3,
    nodes: [
      { id: 0, x: 0.12, y: 0.3, label: { en: 'North-West', vi: 'Tây Bắc' } },
      { id: 1, x: 0.38, y: 0.12, label: { en: 'North', vi: 'Bắc' }, covenant: 'earth' },
      { id: 2, x: 0.62, y: 0.12, label: { en: 'North-East', vi: 'Đông Bắc' }, prism: true },
      { id: 3, x: 0.88, y: 0.3, label: { en: 'East', vi: 'Đông' } },
      { id: 4, x: 0.5, y: 0.48, label: { en: 'Heart', vi: 'Tim' }, eclipse: true },
      { id: 5, x: 0.24, y: 0.78, label: { en: 'South-West', vi: 'Tây Nam' }, sealed: true },
      { id: 6, x: 0.76, y: 0.78, label: { en: 'South-East', vi: 'Đông Nam' }, covenant: 'water' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [0, 4],
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 5],
      [4, 6],
      [5, 6],
      [0, 5],
      [3, 6],
    ],
    oppositePairs: [
      [0, 3],
      [1, 6],
      [2, 5],
    ],
  },
];

export function spreadForTier(tier: 1 | 2 | 3): SpreadDef {
  return SPREADS[tier - 1];
}
