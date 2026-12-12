import type { BossDef } from '../engine/types';

export const BOSSES: BossDef[] = [
  {
    id: 'blood-eclipse',
    name: { en: 'Blood Eclipse', vi: 'Nguyệt Thực Máu' },
    description: { en: 'The spread dims: all Starlight is reduced unless a Trine or Eclipse is formed.', vi: 'Tinh đồ tối lại: Ánh Sao bị giảm trừ khi không tạo được Tam Hợp hoặc Nguyệt Thực.' },
    glyph: '🌑',
    color: '#fb7185',
    scoreMultiplier: 0.85,
    lockFactor: 'none',
  },
  {
    id: 'saturn-ring',
    name: { en: 'Ring of Saturn', vi: 'Vành Đai Thổ Tinh' },
    description: { en: 'Heavy rings crush momentum: reversed cards score less this tier.', vi: 'Vành đai nặng ép đà: các lá Ngược bị giảm điểm trong tầng này.' },
    glyph: '🪐',
    color: '#d6d3d1',
    scoreMultiplier: 0.92,
    lockFactor: 'reversed',
  },
  {
    id: 'void-hole',
    name: { en: 'Void Hollow', vi: 'Hố Đen Hư Không' },
    description: { en: 'The void swallows weak spreads: upright bonuses are suppressed.', vi: 'Hố đen nuốt những trải bài yếu: phần thưởng Xuôi bị triệt tiêu.' },
    glyph: '🕳',
    color: '#a78bfa',
    scoreMultiplier: 0.9,
    lockFactor: 'upright',
  },
  {
    id: 'solar-storm',
    name: { en: 'Solar Storm', vi: 'Bão Mặt Trời' },
    description: { en: 'A fierce storm: only a Grand Cross or Eclipse fully calms its fury.', vi: 'Cơn bão dữ dội: chỉ Đại Thập Tự hoặc Nguyệt Thực mới làm dịu được nó.' },
    glyph: '☀',
    color: '#fbbf24',
    scoreMultiplier: 0.88,
    lockFactor: 'none',
  },
];

export const TIER_II_HAZARD = {
  name: { en: 'Mercury Retrograde', vi: 'Sao Thủy Nghịch Hành' },
  description: {
    en: 'One drawn card is locked Reversed this tier.',
    vi: 'Một lá rút lên bị khoá ở chiều Ngược trong tầng này.',
  },
};

export function pickBoss(seed: number): BossDef {
  const index = Math.abs(Math.floor(seed)) % BOSSES.length;
  return BOSSES[index];
}
