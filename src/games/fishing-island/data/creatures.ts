/**
 * Every catchable creature / relic. Single source of truth for the client;
 * the server mirrors id + base price for sell validation (see
 * server/src/fishingData.mjs — keep ids and prices in sync).
 */

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export type ZoneId = 'beach' | 'lake' | 'deep';

export type CreatureKind = 'fish' | 'crab' | 'shrimp' | 'relic';

export interface CreatureDef {
  id: string;
  name: { en: string; vi: string };
  kind: CreatureKind;
  rarity: Rarity;
  zones: ZoneId[];
  /** Base sell price in coins (before weight multiplier). */
  value: number;
  /** Weight range in kg. */
  weight: [number, number];
  /** Fight duration multiplier + tension volatility (1 = average fish). */
  fight: number;
  /** 3D body color (hex). */
  color: number;
  /** Optional bait affinity: this bait id weights the creature heavier. */
  baitAffinity?: string;
  lore: { en: string; vi: string };
}

export const ZONE_LABEL: Record<ZoneId, { en: string; vi: string }> = {
  beach: { en: 'Beach', vi: 'Bãi biển' },
  lake: { en: 'Lake', vi: 'Hồ trong' },
  deep: { en: 'Rocks & Pier', vi: 'Bãi đá / Cầu gỗ' },
};

export const RARITY_LABEL: Record<Rarity, { en: string; vi: string }> = {
  common: { en: 'Common', vi: 'Phổ thông' },
  rare: { en: 'Rare', vi: 'Quý' },
  epic: { en: 'Epic', vi: 'Hiếm' },
  legendary: { en: 'Legendary', vi: 'Huyền thoại' },
};

export const RARITY_COLOR: Record<Rarity, string> = {
  common: '#94a3b8',
  rare: '#38bdf8',
  epic: '#c084fc',
  legendary: '#fbbf24',
};

export const CREATURES: CreatureDef[] = [
  // ---- Common (beach) ------------------------------------------------------
  {
    id: 'tiny-perch', kind: 'fish', rarity: 'common', zones: ['beach', 'lake', 'deep'], value: 8,
    weight: [0.1, 0.5], fight: 0.7, color: 0x7dd3fc,
    name: { en: 'Tiny Perch', vi: 'Cá rô nhỏ' },
    lore: { en: 'First fish everyone ever catches.', vi: 'Con cá đầu tiên ai cũng câu được.' },
  },
  {
    id: 'mud-carp', kind: 'fish', rarity: 'common', zones: ['beach', 'lake', 'deep'], value: 10,
    weight: [0.2, 0.9], fight: 0.8, color: 0xa8a29e,
    name: { en: 'Mud Carp', vi: 'Cá chép bùn' },
    lore: { en: 'Lives where the water turns brown.', vi: 'Sống ở nơi nước đục.' },
  },
  {
    id: 'sand-goby', kind: 'fish', rarity: 'common', zones: ['beach'], value: 7,
    weight: [0.05, 0.4], fight: 0.6, color: 0xfde68a,
    name: { en: 'Sand Goby', vi: 'Cá bống cát' },
    lore: { en: 'Camouflages against the beach sand.', vi: 'Ngụy trang cùng màu cát biển.' },
  },
  {
    id: 'baby-catfish', kind: 'fish', rarity: 'common', zones: ['beach', 'lake', 'deep'], value: 12,
    weight: [0.3, 1.2], fight: 0.9, color: 0x64748b,
    name: { en: 'Baby Catfish', vi: 'Cá trê con' },
    lore: { en: 'Whiskers longer than its body. Almost.', vi: 'Râu dài gần bằng thân.' },
  },
  {
    id: 'shore-crab', kind: 'crab', rarity: 'common', zones: ['beach'], value: 9,
    weight: [0.1, 0.6], fight: 0.8, color: 0xf97316, baitAffinity: 'shrimp',
    name: { en: 'Shore Crab', vi: 'Cua biển' },
    lore: { en: 'Sidesteps every centred cast.', vi: 'Luôn đi ngang né mọi đường quăng.' },
  },
  {
    id: 'river-shrimp', kind: 'shrimp', rarity: 'common', zones: ['beach', 'lake', 'deep'], value: 8,
    weight: [0.02, 0.2], fight: 0.5, color: 0xfda4af, baitAffinity: 'shrimp',
    name: { en: 'River Shrimp', vi: 'Tôm sông' },
    lore: { en: 'Tiny, quick, and oddly confident.', vi: 'Nhỏ xíu nhưng rất tự tin.' },
  },
  // ---- Rare ----------------------------------------------------------------
  {
    id: 'king-carp', kind: 'fish', rarity: 'rare', zones: ['lake'], value: 65,
    weight: [1.2, 3.5], fight: 1.15, color: 0xfbbf24,
    name: { en: 'King Carp', vi: 'Cá chép vua' },
    lore: { en: 'Golden scales that flash at dawn.', vi: 'Vảy vàng ánh lúc bình minh.' },
  },
  {
    id: 'snakehead', kind: 'fish', rarity: 'rare', zones: ['lake'], value: 55,
    weight: [0.8, 2.4], fight: 1.25, color: 0x34d399,
    name: { en: 'Snakehead', vi: 'Cá lóc' },
    lore: { en: 'Ambushes dragonflies from the reeds.', vi: 'Phục kích chuồn chuồn trong bụi sậy.' },
  },
  {
    id: 'sea-bass', kind: 'fish', rarity: 'rare', zones: ['beach', 'lake'], value: 75,
    weight: [0.9, 3.0], fight: 1.2, color: 0x94a3b8, baitAffinity: 'minnow',
    name: { en: 'Sea Bass', vi: 'Cá chẽm' },
    lore: { en: 'A silver torpedo with opinions.', vi: 'Ngư lôi bạc đầy chủ kiến.' },
  },
  {
    id: 'lobster', kind: 'shrimp', rarity: 'rare', zones: ['beach', 'deep'], value: 110,
    weight: [0.5, 1.6], fight: 1.35, color: 0xef4444, baitAffinity: 'shrimp',
    name: { en: 'Lobster', vi: 'Tôm hùm' },
    lore: { en: 'The beach in armour.', vi: 'Bãi biển mặc giáp sắt.' },
  },
  {
    id: 'pearl-oyster', kind: 'crab', rarity: 'rare', zones: ['deep'], value: 95,
    weight: [0.4, 1.1], fight: 0.9, color: 0xe2e8f0,
    name: { en: 'Pearl Oyster', vi: 'Sò ngọc trai' },
    lore: { en: 'Sometimes hides a perfect pearl.', vi: 'Thi thoảng giấu một viên ngọc hoàn hảo.' },
  },
  // ---- Epic ----------------------------------------------------------------
  {
    id: 'moon-koi', kind: 'fish', rarity: 'epic', zones: ['lake', 'deep'], value: 420,
    weight: [1.8, 5.0], fight: 1.5, color: 0xf8fafc,
    name: { en: 'Moon Koi', vi: 'Cá chép trăng' },
    lore: { en: 'Swims only where moonlight touches.', vi: 'Chỉ bơi nơi ánh trăng chạm xuống.' },
  },
  {
    id: 'golden-tuna', kind: 'fish', rarity: 'epic', zones: ['deep'], value: 650,
    weight: [3.0, 9.0], fight: 1.7, color: 0xfacc15, baitAffinity: 'minnow',
    name: { en: 'Golden Tuna', vi: 'Cá ngừ vàng' },
    lore: { en: 'Rare enough that old fishers argue it exists.', vi: 'Hiếm tới mức ngư phủ già cãi nhau về sự tồn tại của nó.' },
  },
  {
    id: 'broken-vase', kind: 'relic', rarity: 'epic', zones: ['deep'], value: 520,
    weight: [1.0, 3.0], fight: 0.7, color: 0xb45309,
    name: { en: 'Broken Vase', vi: 'Bình gốm vỡ' },
    lore: { en: 'A shard of someone’s feast, centuries ago.', vi: 'Mảnh vỡ của một bữa tiệc từ nhiều thế kỷ trước.' },
  },
  {
    id: 'old-coin', kind: 'relic', rarity: 'epic', zones: ['deep', 'lake'], value: 480,
    weight: [0.05, 0.3], fight: 0.6, color: 0xd6d3d1,
    name: { en: 'Ancient Coin', vi: 'Đồng xu cổ' },
    lore: { en: 'Still spends, if you know the right stall.', vi: 'Vẫn tiêu được, nếu biết đúng quầy.' },
  },
  // ---- Legendary -----------------------------------------------------------
  {
    id: 'king-of-the-lake', kind: 'fish', rarity: 'legendary', zones: ['deep'], value: 3200,
    weight: [8.0, 22.0], fight: 2.2, color: 0x818cf8,
    name: { en: 'King of the Lake', vi: 'Vua Hồ Sâu' },
    lore: { en: 'One per island. The logbook says someone always loses it.', vi: 'Mỗi đảo một con. Sổ tay ghi: luôn có người sổng mất nó.' },
  },
  {
    id: 'rusty-key', kind: 'relic', rarity: 'legendary', zones: ['deep'], value: 2600,
    weight: [0.2, 0.8], fight: 0.8, color: 0x92400e,
    name: { en: 'Rusty Key', vi: 'Chìa khóa rỉ' },
    lore: { en: 'Nobody knows what door. Everybody wants it.', vi: 'Không ai biết mở cửa nào. Ai cũng muốn có.' },
  },
  {
    id: 'stone-statue', kind: 'relic', rarity: 'legendary', zones: ['deep'], value: 4200,
    weight: [4.0, 12.0], fight: 1.1, color: 0x78716c,
    name: { en: 'Stone Statue', vi: 'Tượng đá nhỏ' },
    lore: { en: 'A guardian of the old pier, now retired.', vi: 'Thần canh cầu gỗ cũ, nay đã về hưu.' },
  },
];

const BY_ID = new Map(CREATURES.map((c) => [c.id, c]));

export function creatureById(id: string): CreatureDef | undefined {
  return BY_ID.get(id);
}

export function creaturesForZone(zone: ZoneId): CreatureDef[] {
  return CREATURES.filter((c) => c.zones.includes(zone));
}
