import type { Locale } from '../engine/types';
import { ui } from '../i18n';

interface HowToPlayModalProps {
  open: boolean;
  locale: Locale;
  onClose: () => void;
}

interface Step {
  icon: string;
  en: string;
  vi: string;
}

const STEPS: Step[] = [
  {
    icon: '🃏',
    en: 'Place cards — drag a card onto a glowing node, or tap a card then tap a node. Cards only reach nodes linked to something you already played.',
    vi: 'Đặt bài — kéo lá lên ô đang phát sáng, hoặc chạm lá rồi chạm ô. Lá chỉ đặt được vào ô nối với lá đã có trên bàn.',
  },
  {
    icon: '↻',
    en: 'Flip with R, right-click, double-tap or the ↻ button. Upright is safe; Reversed scores far more but adds a Void Mark.',
    vi: 'Xoay bằng phím R, chuột phải, chạm đúp hoặc nút ↻. Xuôi an toàn; Ngược được nhiều điểm hơn nhưng cộng 1 Dấu Void.',
  },
  {
    icon: '✦',
    en: 'Each card fires a Placement Spark the moment it lands: extra Starlight, draws, Echo turns, unsealing nodes…',
    vi: 'Mỗi lá bắn một Tia Lửa ngay khi đặt: thêm Ánh Sao, rút bài, lượt Echo, mở ô Phong Ấn…',
  },
  {
    icon: '✨',
    en: 'Press Resolve. The spread cascades left to right — each card lights up, then the aspect it completes detonates.',
    vi: 'Bấm Khai Mở. Tinh đồ cascade từ trái sang phải — từng lá bật sáng, rồi góc chiếu mà nó hoàn thành sẽ bùng nổ.',
  },
  {
    icon: '△',
    en: 'Aspects: Conjunction retriggers (+0.25×), Grand Trine ×3.0, Perfect Eclipse ×4.0, Modality Triad (+1 Echo), Grand Cross ×2.5.',
    vi: 'Góc chiếu: Hợp Tinh kích hoạt lại (+0.25×), Tam Hợp ×3.0, Nguyệt Thực ×4.0, Tam Giác Khởi–Cố–Biến (+1 Echo), Đại Thập Tự ×2.5.',
  },
  {
    icon: '☾',
    en: 'Void meter: 0 Reversed cards = Radiant Purity ×1.10. Three or more = Void Backlash ×0.85 — a real loss of points.',
    vi: 'Thanh Void: 0 lá Ngược = Tịnh Quang ×1.10. Ba lá trở lên = Thiêu Đốt Hư Không ×0.85 — mất điểm thật.',
  },
  {
    icon: '◈',
    en: 'Every tier has one objective (shown under the title). Complete it during the resolve for bonus Stardust, shards and essence.',
    vi: 'Mỗi tầng có 1 mục tiêu (hiện dưới tiêu đề). Hoàn thành trong lượt Khai Mở để nhận thêm Bụi Sao, mảnh và tinh hoa.',
  },
  {
    icon: '↻',
    en: 'Bad hand? Cosmic Reroll swaps all 7 cards for Stardust (free if Taurus gave you a charge).',
    vi: 'Tay bài dở? Đảo Bài Vũ Trụ đổi 7 lá bằng Bụi Sao (miễn phí nếu Kim Ngưu cho bạn lượt miễn phí).',
  },
  {
    icon: '🏆',
    en: 'Reach the goal to advance: 350 → 1,100 → 3,200 across three tiers. Clear Tier III to win; everything you earned returns to your Dome.',
    vi: 'Đạt đích để qua tầng: 350 → 1.100 → 3.200 qua ba tầng. Vượt Tầng III để thắng; mọi thu hoạch sẽ bay về Vòm Trời.',
  },
];

export function HowToPlayModal({ open, locale, onClose }: HowToPlayModalProps) {
  if (!open) return null;

  return (
    <div className="aa-modal-backdrop" role="dialog" aria-modal="true" aria-label={ui(locale, 'howToPlayTitle')}>
      <div className="aa-modal aa-help">
        <button type="button" className="aa-modal-close" onClick={onClose} aria-label={ui(locale, 'close')}>
          ✕
        </button>
        <h3>✦ {ui(locale, 'howToPlayTitle')}</h3>
        <ol className="aa-help-steps">
          {STEPS.map((step, i) => (
            <li key={i}>
              <span className="aa-help-icon" aria-hidden="true">
                {step.icon}
              </span>
              <span>{locale === 'vi' ? step.vi : step.en}</span>
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {ui(locale, 'close')}
        </button>
      </div>
    </div>
  );
}
