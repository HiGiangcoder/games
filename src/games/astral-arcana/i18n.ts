import type { LocalizedText, Locale } from './engine/types';

export function t(locale: Locale, text: LocalizedText): string {
  return locale === 'vi' ? text.vi : text.en;
}

export const UI = {
  sanctuary: { en: 'Celestial Dome', vi: 'Vòm Trời' },
  play: { en: 'Begin Tarot Spread', vi: 'Bắt Đầu Trải Bài' },
  continueSanctuary: { en: 'Continue Sanctuary', vi: 'Tiếp Tục Vòm Trời' },
  grimoire: { en: 'Grimoire', vi: 'Sổ Tay' },
  duel: { en: '1v1 Duel of Fate', vi: 'Đấu Bài Định Mệnh 1v1' },
  daily: { en: 'Daily Prophecy', vi: 'Quẻ Ngày' },
  harvest: { en: 'Harvest Stardust', vi: 'Gặt Sương Sao' },
  resolve: { en: 'Resolve Spread', vi: 'Khai Mở Tinh Đồ' },
  flip: { en: 'Flip', vi: 'Xoay' },
  upright: { en: 'Upright', vi: 'Xuôi' },
  reversed: { en: 'Reversed', vi: 'Ngược' },
  goal: { en: 'Goal', vi: 'Đích' },
  round: { en: 'Round', vi: 'Lượt' },
  deck: { en: 'Deck', vi: 'Bộ bài' },
  hand: { en: 'Hand', vi: 'Tay bài' },
  placedHint: { en: 'Drag a card onto a glowing node, or tap a card then a node. Press R or Flip to reverse a card.', vi: 'Kéo lá bài lên ô phát sáng, hoặc chạm lá rồi chạm ô. Nhấn R hoặc Flip để xoay ngược.' },
  noCards: { en: 'Your hand is empty. Resolve the spread to draw more.', vi: 'Tay bài trống. Hãy khai mở để rút thêm.' },
  chooseOne: { en: 'Choose 1', vi: 'Chọn 1' },
  stardust: { en: 'Stardust', vi: 'Bụi Sao' },
  moonShards: { en: 'Moonlight Shards', vi: 'Mảnh Ánh Trăng' },
  tier: { en: 'Tier', vi: 'Bậc' },
  upgrade: { en: 'Upgrade', vi: 'Nâng cấp' },
  locked: { en: 'Not enough resources', vi: 'Chưa đủ tài nguyên' },
  backToSanctuary: { en: 'Back to Dome', vi: 'Về Vòm Trời' },
  newRun: { en: 'New Spread', vi: 'Ván Mới' },
  passed: { en: 'Tier cleared!', vi: 'Vượt tầng!' },
  failed: { en: 'Spread faded…', vi: 'Tinh đồ tàn dần…' },
  chooseDraft: { en: 'Choose a reward', vi: 'Chọn phần thưởng' },
  seasonCrown: { en: 'Seasonal crown', vi: 'Vương miện mùa' },
  fullMoon: { en: 'Full Moon blessing', vi: 'Phước Trăng Tròn' },
  codex: { en: 'Codex', vi: 'Codex' },
  deckTab: { en: 'Deck', vi: 'Bộ bài' },
  loreLocked: { en: 'Locked', vi: 'Chưa mở' },
  unlockSign: { en: 'Light this sign to Tier 1', vi: 'Thắp cung này lên Bậc 1' },
  unlockCard: { en: 'Meet this card in a run', vi: 'Gặp lá này trong một ván' },
  reroll: { en: 'Cosmic Reroll', vi: 'Đảo Bài Vũ Trụ' },
  rerollFree: { en: 'Free Reroll', vi: 'Reroll miễn phí' },
  rerollCost: { en: 'Cost', vi: 'Chi phí' },
  voidMeter: { en: 'Void', vi: 'Void' },
  voidSafe: { en: 'safe', vi: 'an toàn' },
  voidPurity: { en: 'Radiant Purity ×1.1', vi: 'Tịnh Quang ×1.1' },
  voidBacklash: { en: 'Void Backlash ×0.85', vi: 'Thiêu Đốt Hư Không ×0.85' },
  objective: { en: 'Objective', vi: 'Mục tiêu' },
  objectiveDone: { en: 'Objective complete', vi: 'Hoàn thành mục tiêu' },
  skip: { en: 'Skip', vi: 'Bỏ qua' },
  resolving: { en: 'Resolving…', vi: 'Đang khai mở…' },
  placementSpark: { en: 'Spark', vi: 'Tia lửa' },
  myth: { en: 'Myth', vi: 'Cổ tích' },
  divination: { en: 'Divination', vi: 'Chiêm tinh' },
  journey: { en: "The Fool's Journey", vi: 'Hành trình Kẻ Khờ' },
  loreLockedHint: { en: 'This entry has not revealed itself yet.', vi: 'Mục này chưa tự hé lộ.' },
  deckEmpty: { en: 'No cards left', vi: 'Hết bài' },
  howToPlay: { en: 'How to play', vi: 'Hướng dẫn cách chơi' },
  howToPlayTitle: { en: 'How to play ASTRAL ARCANA', vi: 'Cách chơi ASTRAL ARCANA' },
  close: { en: 'Close', vi: 'Đóng' },
} as const satisfies Record<string, LocalizedText>;

export type UiKey = keyof typeof UI;

export function ui(locale: Locale, key: UiKey): string {
  return t(locale, UI[key]);
}
