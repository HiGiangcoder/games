import type { ZodiacDef } from '../engine/types';

const RAW_CONSTELLATIONS = [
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

const byId = new Map(RAW_CONSTELLATIONS.map((c) => [c.id, c]));

function stars(id: string) {
  return byId.get(id)?.stars ?? [];
}
function lines(id: string) {
  return (byId.get(id)?.lines ?? []) as unknown as readonly [number, number][];
}

export const ZODIACS: ZodiacDef[] = [
  {
    id: 'aries', order: 1, nameEn: 'Aries', nameVi: 'Bạch Dương', glyph: '♈', element: 'fire', modality: 'cardinal',
    color: '#fb7185', planet: 'Mars · Sao Hỏa', baseStarlight: 120,
    wonder: { en: 'Solar Forge', vi: 'Lò Rèn Thái Dương' },
    stars: stars('aries'), lines: lines('aries'),
    upright: { nameEn: 'Pioneer', nameVi: 'Tiên Phong', en: 'If placed first this turn: +120 Starlight and +0.6× momentum for later Fire cards.', vi: 'Nếu đặt đầu lượt: +120 Ánh Sao và tạo đà +0.6× cho các lá Hỏa đặt sau.' },
    reversed: { nameEn: 'Kindling', nameVi: 'Thiêu Đốt', en: 'Burn momentum for a ×2.2 burst on Aries itself.', vi: 'Đốt đà để bùng nổ ×2.2 điểm cho chính Bạch Dương.' },
  },
  {
    id: 'taurus', order: 2, nameEn: 'Taurus', nameVi: 'Kim Ngưu', glyph: '♉', element: 'earth', modality: 'fixed',
    color: '#34d399', planet: 'Venus · Sao Kim', baseStarlight: 110,
    wonder: { en: 'Emerald Monolith', vi: 'Đền Tinh Thể Cổ' },
    stars: stars('taurus'), lines: lines('taurus'),
    upright: { nameEn: 'Endurance', nameVi: 'Bền Vững', en: 'Stays on the spread next round and gains +80 each round it persists.', vi: 'Giữ nguyên trên bàn sang lượt kế và cộng dồn +80 mỗi lượt tồn tại.' },
    reversed: { nameEn: 'Crystallize', nameVi: 'Hóa Tinh Thể', en: 'Converts a neighbouring card momentum into bonus Stardust.', vi: 'Chuyển đà của lá kề bên thành Bụi Sao thưởng.' },
  },
  {
    id: 'gemini', order: 3, nameEn: 'Gemini', nameVi: 'Song Tử', glyph: '♊', element: 'air', modality: 'mutable',
    color: '#7dd3fc', planet: 'Mercury · Sao Thủy', baseStarlight: 100,
    wonder: { en: 'Twin Spire', vi: 'Tháp Gương Song Tinh' },
    stars: stars('gemini'), lines: lines('gemini'),
    upright: { nameEn: 'Mirror', nameVi: 'Phản Chiếu', en: 'Copies the momentum of the nearest placed card to its left.', vi: 'Sao chép đà của lá đã đặt gần nhất phía bên trái.' },
    reversed: { nameEn: 'Twin Swap', nameVi: 'Phân Thân Nghịch', en: 'Swaps the face-up/down state of two linked cards and draws 2.', vi: 'Hoán đổi xuôi/ngược của 2 lá nối dây và rút thêm 2 lá.' },
  },
  {
    id: 'cancer', order: 4, nameEn: 'Cancer', nameVi: 'Cự Giải', glyph: '♋', element: 'water', modality: 'cardinal',
    color: '#93c5fd', planet: 'Moon · Mặt Trăng', baseStarlight: 105,
    wonder: { en: 'Lunar Tidepool', vi: 'Hồ Nguyệt Triều' },
    stars: stars('cancer'), lines: lines('cancer'),
    upright: { nameEn: 'Moon Tide', nameVi: 'Triều Trăng', en: 'Shields neighbouring cards and adds +50 for each upright card on the spread.', vi: 'Bảo vệ các lá kề bên và cộng +50 cho mỗi lá Xuôi trên bàn.' },
    reversed: { nameEn: 'Ebb Tide', nameVi: 'Thủy Triều Rút', en: 'Returns a placed card to hand at half value to place elsewhere.', vi: 'Thu hồi 1 lá đã đặt về tay ở nửa giá trị để đặt lại chỗ khác.' },
  },
  {
    id: 'leo', order: 5, nameEn: 'Leo', nameVi: 'Sư Tử', glyph: '♌', element: 'fire', modality: 'fixed',
    color: '#fbbf24', planet: 'Sun · Mặt Trời', baseStarlight: 140,
    wonder: { en: 'Sunlion Citadel', vi: 'Thành Quách Thái Dương' },
    stars: stars('leo'), lines: lines('leo'),
    upright: { nameEn: 'Solar Crown', nameVi: 'Vương Miện Mặt Trời', en: '+45 for each card linked to Leo; doubled from the centre node.', vi: '+45 cho mỗi lá nối với Sư Tử; nhân đôi nếu đặt ở ô Tâm.' },
    reversed: { nameEn: 'Eclipse Pride', nameVi: 'Kiêu Hãnh Nhật Thực', en: 'Absorbs momentum from non-Fire cards into a ×1.5 surge.', vi: 'Hấp thụ đà của các lá không phải Hỏa để tạo cú nổ ×1.5.' },
  },
  {
    id: 'virgo', order: 6, nameEn: 'Virgo', nameVi: 'Xử Nữ', glyph: '♍', element: 'earth', modality: 'mutable',
    color: '#a3e635', planet: 'Mercury · Sao Thủy', baseStarlight: 105,
    wonder: { en: 'Astral Conservatory', vi: 'Vườn Thiên Văn Học' },
    stars: stars('virgo'), lines: lines('virgo'),
    upright: { nameEn: 'Alignment', nameVi: 'Chỉnh Đốn Tinh Đồ', en: 'Boosts two neighbouring cards by +60 and cleanses a curse.', vi: 'Tăng +60 cho 2 lá liền kề và thanh tẩy 1 lời nguyền.' },
    reversed: { nameEn: 'Pure Division', nameVi: 'Phân Tách Tinh Khiết', en: 'If no two neighbouring cards share an element, the whole spread gains ×1.2.', vi: 'Nếu không có 2 lá kề trùng nguyên tố, toàn bàn +1.2×.' },
  },
  {
    id: 'libra', order: 7, nameEn: 'Libra', nameVi: 'Thiên Bình', glyph: '♎', element: 'air', modality: 'cardinal',
    color: '#fde68a', planet: 'Venus · Sao Kim', baseStarlight: 115,
    wonder: { en: 'Crystal Astrolabe', vi: 'Thiên Xứng Pha Lê' },
    stars: stars('libra'), lines: lines('libra'),
    upright: { nameEn: 'Perfect Balance', nameVi: 'Cân Bằng Tuyệt Đối', en: 'Raises the weaker linked card to match the stronger one.', vi: 'Nâng lá nối dây yếu hơn lên bằng đúng lá mạnh hơn.' },
    reversed: { nameEn: 'Broken Scale', nameVi: 'Phá Vỡ Cán Cân', en: 'If upright and reversed count are equal, trigger ×2.5 for the spread.', vi: 'Nếu số lá Xuôi bằng số lá Ngược trên bàn, kích hoạt ×2.5 toàn bàn.' },
  },
  {
    id: 'scorpius', order: 8, nameEn: 'Scorpius', nameVi: 'Bọ Cạp', glyph: '♏', element: 'water', modality: 'fixed',
    color: '#c084fc', planet: 'Pluto · Diêm Vương', baseStarlight: 125,
    wonder: { en: 'Obsidian Sanctum', vi: 'Thánh Điện Hắc Nguyệt' },
    stars: stars('scorpius'), lines: lines('scorpius'),
    upright: { nameEn: 'Venom Star', nameVi: 'Ám Tinh Tích Lũy', en: 'Marks the omen: this spread needs 12% less Starlight to pass.', vi: 'Gắn dấu lên Thiên Tượng: lượt này cần ít hơn 12% Ánh Sao để đạt đích.' },
    reversed: { nameEn: 'Piercing Dark', nameVi: 'Đâm Xuyên Bóng Tối', en: 'Turns every curse/lock on the spread into +0.8× momentum each.', vi: 'Chuyển mọi lời nguyền/khoá trên bàn thành +0.8× mỗi dấu.' },
  },
  {
    id: 'sagittarius', order: 9, nameEn: 'Sagittarius', nameVi: 'Nhân Mã', glyph: '♐', element: 'fire', modality: 'mutable',
    color: '#fb923c', planet: 'Jupiter · Mộc Tinh', baseStarlight: 120,
    wonder: { en: 'Comet Archway', vi: 'Cung Đài Sao Băng' },
    stars: stars('sagittarius'), lines: lines('sagittarius'),
    upright: { nameEn: 'Piercing Arrow', nameVi: 'Mũi Tên Xuyên Tinh', en: 'Retriggers the next card on its leyline once more.', vi: 'Kích hoạt lại lá kế tiếp trên đường dây thêm một lần.' },
    reversed: { nameEn: 'Fated Miss', nameVi: 'Bắn Lệch Định Mệnh', en: 'Three star-arrows strike random nodes: +90 each and unseal sealed nodes.', vi: 'Ba mũi tên sao bắn vào 3 ô ngẫu nhiên: +90 mỗi mũi và mở Ô Phong Ấn.' },
  },
  {
    id: 'capricorn', order: 10, nameEn: 'Capricorn', nameVi: 'Ma Kết', glyph: '♑', element: 'earth', modality: 'cardinal',
    color: '#d6d3d1', planet: 'Saturn · Thổ Tinh', baseStarlight: 115,
    wonder: { en: 'Saturn Obelisk', vi: 'Đài Đá Thổ Tinh' },
    stars: stars('capricorn'), lines: lines('capricorn'),
    upright: { nameEn: 'Summit of Time', nameVi: 'Đỉnh Núi Thời Gian', en: '+45 permanent Starlight for each round already survived this run.', vi: '+45 Ánh Sao vĩnh viễn cho mỗi lượt đã trôi qua trong ván này.' },
    reversed: { nameEn: 'Saturn Pact', nameVi: 'Khế Ước Thổ Tinh', en: 'Forgo your next redraw bonus for ×1.4 on this spread.', vi: 'Bỏ lượt rút bù kế tiếp để nhận ×1.4 cho lượt giải quyết này.' },
  },
  {
    id: 'aquarius', order: 11, nameEn: 'Aquarius', nameVi: 'Bảo Bình', glyph: '♒', element: 'air', modality: 'fixed',
    color: '#67e8f9', planet: 'Uranus · Thiên Vương', baseStarlight: 120,
    wonder: { en: 'Nebula Conduit', vi: 'Tháp Tinh Vân' },
    stars: stars('aquarius'), lines: lines('aquarius'),
    upright: { nameEn: 'Nebula Flow', nameVi: 'Dòng Chảy Tinh Vân', en: 'All Air cards on the spread count as linked to Aquarius.', vi: 'Mọi lá Khí trên bàn đều tính như đang nối dây với Bảo Bình.' },
    reversed: { nameEn: 'Cosmic Paradox', nameVi: 'Nghịch Lý Vũ Trụ', en: 'Reverses cascade order and retriggers the last card twice.', vi: 'Đảo ngược thứ tự kích hoạt và kích hoạt lại lá cuối cùng hai lần.' },
  },
  {
    id: 'pisces', order: 12, nameEn: 'Pisces', nameVi: 'Song Ngư', glyph: '♓', element: 'water', modality: 'mutable',
    color: '#7dd3fc', planet: 'Neptune · Hải Vương', baseStarlight: 110,
    wonder: { en: "Dreamer's Lagoon", vi: 'Đầm Mộng Tinh Tú' },
    stars: stars('pisces'), lines: lines('pisces'),
    upright: { nameEn: 'Ocean Dream', nameVi: 'Giấc Mơ Đại Dương', en: 'Draw an ethereal Major Arcana usable this turn.', vi: 'Rút 1 lá Major Arcana ảo dùng ngay trong lượt này.' },
    reversed: { nameEn: 'Dissolve to Stars', nameVi: 'Hòa Tan Vào Sao', en: 'Becomes any element (Wildcard) to complete a Trine or Grand Cross.', vi: 'Trở thành Nguyên Tố Bất Kỳ (Wildcard) để hoàn thiện Tam Hợp hoặc Đại Thập Tự.' },
  },
];

export const ZODIAC_BY_ID: Record<string, ZodiacDef> = Object.fromEntries(
  ZODIACS.map((z) => [z.id, z]),
) as Record<string, ZodiacDef>;

export const ELEMENT_META: Record<ZodiacDef['element'], { glyph: string; color: string; labelEn: string; labelVi: string }> = {
  fire: { glyph: '🔥', color: '#fb7185', labelEn: 'Fire', labelVi: 'Hỏa' },
  earth: { glyph: '🌿', color: '#34d399', labelEn: 'Earth', labelVi: 'Thổ' },
  air: { glyph: '💨', color: '#7dd3fc', labelEn: 'Air', labelVi: 'Khí' },
  water: { glyph: '🌊', color: '#93c5fd', labelEn: 'Water', labelVi: 'Thủy' },
};

export const MODALITY_META: Record<ZodiacDef['modality'], { glyph: string; labelEn: string; labelVi: string }> = {
  cardinal: { glyph: '◈', labelEn: 'Cardinal', labelVi: 'Khởi' },
  fixed: { glyph: '⬣', labelEn: 'Fixed', labelVi: 'Cố' },
  mutable: { glyph: '△', labelEn: 'Mutable', labelVi: 'Biến' },
};
