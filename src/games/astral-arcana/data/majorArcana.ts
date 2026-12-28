import type { MajorArcanaDef, OmenDef, RelicDef } from '../engine/types';

export const MAJOR_ARCANA: MajorArcanaDef[] = [
  { id: 'fool', kind: 'major', numeral: '0', nameEn: 'The Fool', nameVi: 'Kẻ Khờ', glyph: '🃏', color: '#7dd3fc', effect: { en: 'Draw 2 cards and gain a free extra placement.', vi: 'Rút 2 lá và được đặt thêm 1 lá miễn phí.' }, power: 90 },
  { id: 'magician', kind: 'major', numeral: 'I', nameEn: 'The Magician', nameVi: 'Nhà Ảo Thuật', glyph: '✦', color: '#a78bfa', effect: { en: 'The next placed card copies the element of its strongest neighbour.', vi: 'Lá đặt kế tiếp sao chép nguyên tố của lá kề mạnh nhất.' }, power: 110 },
  { id: 'priestess', kind: 'major', numeral: 'II', nameEn: 'The High Priestess', nameVi: 'Nữ Tư Tế', glyph: '☾', color: '#93c5fd', effect: { en: 'Reveal the spread\'s hidden nodes and unseal sealed nodes.', vi: 'Tiết lộ các ô ẩn của tinh đồ và mở Ô Phong Ấn.' }, power: 100 },
  { id: 'empress', kind: 'major', numeral: 'III', nameEn: 'The Empress', nameVi: 'Nữ Hoàng', glyph: '♀', color: '#34d399', effect: { en: 'All Earth cards on the spread gain +80 Starlight.', vi: 'Mọi lá Thổ trên bàn nhận +80 Ánh Sao.' }, power: 120 },
  { id: 'emperor', kind: 'major', numeral: 'IV', nameEn: 'The Emperor', nameVi: 'Hoàng Đế', glyph: '♂', color: '#fbbf24', effect: { en: 'Remove the boss lock for this resolve and gain +15%.', vi: 'Loại bỏ khoá của Boss trong lượt này và +15%.' }, power: 130 },
  { id: 'hierophant', kind: 'major', numeral: 'V', nameEn: 'The Hierophant', nameVi: 'Giáo Hoàng', glyph: '✧', color: '#fde68a', effect: { en: 'Convert one reversed curse into bonus momentum.', vi: 'Chuyển một lời nguyền ngược thành đà thưởng.' }, power: 115 },
  { id: 'lovers', kind: 'major', numeral: 'VI', nameEn: 'The Lovers', nameVi: 'Người Tình', glyph: '♡', color: '#fb7185', effect: { en: 'Two linked cards gain each other\'s element bonus.', vi: 'Hai lá nối dây cùng hưởng bonus nguyên tố của nhau.' }, power: 125 },
  { id: 'chariot', kind: 'major', numeral: 'VII', nameEn: 'The Chariot', nameVi: 'Chiến Xa', glyph: '⚑', color: '#67e8f9', effect: { en: 'Retrigger the first placed card in this spread.', vi: 'Kích hoạt lại lá đầu tiên đã đặt trong tinh đồ này.' }, power: 140 },
  { id: 'strength', kind: 'major', numeral: 'VIII', nameEn: 'Strength', nameVi: 'Sức Mạnh', glyph: '♌', color: '#fb923c', effect: { en: 'Fire cards gain +100 and ignore boss reductions.', vi: 'Các lá Hỏa nhận +100 và bỏ qua giảm điểm của Boss.' }, power: 135 },
  { id: 'hermit', kind: 'major', numeral: 'IX', nameEn: 'The Hermit', nameVi: 'Ẩn Sĩ', glyph: '🏮', color: '#a5b4fc', effect: { en: 'Draw 1 card for each sealed or eclipse node on the spread.', vi: 'Rút 1 lá cho mỗi ô Phong Ấn hoặc Nhật Thực trên bàn.' }, power: 95 },
];

export const ASTRAL_OMENS: OmenDef[] = [
  { id: 'star-bridge', kind: 'omen', nameEn: 'Star Bridge', nameVi: 'Cầu Sao', glyph: '✧', color: '#7dd3fc', effect: { en: 'Links two non-adjacent placed cards as if connected.', vi: 'Nối 2 lá không kề nhau như thể đang nối dây.' } },
  { id: 'element-shift', kind: 'omen', nameEn: 'Element Shift', nameVi: 'Đổi Nguyên Tố', glyph: '⟳', color: '#a78bfa', effect: { en: 'Changes a placed card\'s element to complete a Trine.', vi: 'Đổi nguyên tố của 1 lá đã đặt để hoàn thiện Tam Hợp.' } },
  { id: 'veil-shield', kind: 'omen', nameEn: 'Veil Shield', nameVi: 'Khiên Màn Sao', glyph: '⛨', color: '#34d399', effect: { en: 'Protects a placed card from the boss this tier.', vi: 'Bảo vệ 1 lá đã đặt khỏi Boss trong tầng này.' } },
  { id: 'lumen-surge', kind: 'omen', nameEn: 'Lumen Surge', nameVi: 'Dồn Năng Lượng', glyph: '⚡', color: '#fbbf24', effect: { en: 'Adds +25% of the spread\'s current momentum.', vi: 'Cộng +25% đà hiện tại của tinh đồ.' } },
  { id: 'moon-tide', kind: 'omen', nameEn: 'Moon Tide Omen', nameVi: 'Triều Trăng', glyph: '🌙', color: '#93c5fd', effect: { en: 'Counts one extra card as upright for aspect checks.', vi: 'Tính thêm 1 lá như đang ở chiều Xuôi khi xét góc chiếu.' } },
  { id: 'comet-tail', kind: 'omen', nameEn: 'Comet Tail', nameVi: 'Đuôi Sao Băng', glyph: '☄', color: '#fb923c', effect: { en: 'The last placed card retriggers once.', vi: 'Lá đặt cuối cùng được kích hoạt lại một lần.' } },
  { id: 'prism-vein', kind: 'omen', nameEn: 'Prism Vein', nameVi: 'Mạch Lăng Kính', glyph: '◆', color: '#67e8f9', effect: { en: 'Doubles the leyline bonus through the centre node.', vi: 'Nhân đôi bonus dây sao đi qua ô Tâm.' } },
  { id: 'dawn-anchor', kind: 'omen', nameEn: 'Dawn Anchor', nameVi: 'Mỏ Neo Bình Minh', glyph: '⚓', color: '#fde68a', effect: { en: 'The first card placed this tier cannot be cursed.', vi: 'Lá đầu tiên đặt trong tầng này miễn nhiễm lời nguyền.' } },
  { id: 'eclipse-veil', kind: 'omen', nameEn: 'Eclipse Veil', nameVi: 'Màn Nhật Thực', glyph: '◐', color: '#c084fc', effect: { en: 'Counts the weakest placed card as reversed for Eclipse checks.', vi: 'Tính lá yếu nhất như đang ở chiều Ngược khi xét Nguyệt Thực.' } },
  { id: 'wind-thread', kind: 'omen', nameEn: 'Wind Thread', nameVi: 'Sợi Gió', glyph: '≋', color: '#a5f3fc', effect: { en: 'Air cards count as linked to every other card this resolve.', vi: 'Các lá Khí được tính là nối với mọi lá khác trong lượt này.' } },
  { id: 'stone-heart', kind: 'omen', nameEn: 'Stone Heart', nameVi: 'Trái Tim Đá', glyph: '⬢', color: '#a3e635', effect: { en: 'Earth cards keep their momentum even if the spread fails.', vi: 'Các lá Thổ vẫn giữ đà dù lượt này không đạt đích.' } },
  { id: 'dream-shard', kind: 'omen', nameEn: 'Dream Shard', nameVi: 'Mảnh Mộng', glyph: '✦', color: '#f9a8d4', effect: { en: 'Gain 1 Moonlight Shard if any aspect triggers.', vi: 'Nhận 1 Mảnh Ánh Trăng nếu kích hoạt bất kỳ góc chiếu nào.' } },
];

export const RELIC_POOL: RelicDef[] = [
  { id: 'gilded-compass', nameEn: 'Gilded Compass', nameVi: 'La Bàn Mạ Vàng', glyph: '🧭', description: { en: 'Conjunctions trigger twice.', vi: 'Hợp Tinh được kích hoạt hai lần.' }, multiplier: 1.15 },
  { id: 'lunar-lens', nameEn: 'Lunar Lens', nameVi: 'Thấu Kính Nguyệt', glyph: '🌙', description: { en: 'Perfect Eclipse also grants +150% Moonlight Shards.', vi: 'Nguyệt Thực Đối Xung cho thêm +150% Mảnh Ánh Trăng.' }, multiplier: 1.1 },
  { id: 'solar-hourglass', nameEn: 'Solar Hourglass', nameVi: 'Đồng Hồ Cát Thái Dương', glyph: '⏳', description: { en: 'Capricorn gains double its per-round bonus.', vi: 'Ma Kết nhận gấp đôi bonus mỗi lượt đã trôi qua.' }, multiplier: 1.12 },
  { id: 'comet-core', nameEn: 'Comet Core', nameVi: 'Nhân Sao Băng', glyph: '☄', description: { en: 'Grand Cross grants an extra draft choice next tier.', vi: 'Đại Thập Tự cho thêm một lựa chọn draft ở tầng kế.' }, multiplier: 1.2 },
  { id: 'void-cradle', nameEn: 'Void Cradle', nameVi: 'Nôi Hư Không', glyph: '🕳', description: { en: 'Boss reductions are halved.', vi: 'Giảm một nửa mức trừ điểm của Boss.' }, multiplier: 1.18 },
  { id: 'starweaver-gloves', nameEn: 'Starweaver Gloves', nameVi: 'Găng Tay Dệt Sao', glyph: '🧤', description: { en: 'Retrigger effects also add +40 base per retrigger.', vi: 'Mỗi lần kích hoạt lại cộng thêm +40 gốc.' }, multiplier: 1.08 },
];

export const MAJOR_BY_ID: Record<string, MajorArcanaDef> = Object.fromEntries(
  MAJOR_ARCANA.map((m) => [m.id, m]),
) as Record<string, MajorArcanaDef>;

export const OMEN_BY_ID: Record<string, OmenDef> = Object.fromEntries(
  ASTRAL_OMENS.map((o) => [o.id, o]),
) as Record<string, OmenDef>;

export const RELIC_BY_ID: Record<string, RelicDef> = Object.fromEntries(
  RELIC_POOL.map((r) => [r.id, r]),
) as Record<string, RelicDef>;
