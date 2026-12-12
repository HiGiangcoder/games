import type { LocalizedText } from '../engine/types';

export type ManualBlock =
  | { kind: 'heading'; text: LocalizedText }
  | { kind: 'para'; text: LocalizedText }
  | { kind: 'list'; items: LocalizedText[] }
  | { kind: 'callout'; text: LocalizedText };

export interface ManualPage {
  id: string;
  icon: string;
  title: LocalizedText;
  blocks: ManualBlock[];
}

const h = (en: string, vi: string): ManualBlock => ({ kind: 'heading', text: { en, vi } });
const p = (en: string, vi: string): ManualBlock => ({ kind: 'para', text: { en, vi } });
const li = (en: string, vi: string): ManualBlock => ({ kind: 'list', items: [{ en, vi }] });
const note = (en: string, vi: string): ManualBlock => ({ kind: 'callout', text: { en, vi } });

export const MANUAL_PAGES: ManualPage[] = [
  {
    id: 'howto',
    icon: '❓',
    title: { en: 'How to Play', vi: 'Hướng dẫn cách chơi' },
    blocks: [
      h('The core loop', 'Vòng lặp cơ bản'),
      p(
        'A run lasts three tiers — Dusk, Midnight and Zenith. On each tier you place Tarot cards onto the Celestial Spread, then press Resolve to turn the whole board into Starlight. Reach the tier goal to advance.',
        'Mỗi ván gồm ba tầng — Hoàng Hôn, Nửa Đêm và Thiên Đỉnh. Ở mỗi tầng bạn đặt bài Tarot lên Tinh Đồ rồi bấm Khai Mở để biến cả bàn thành Ánh Sao. Đạt đích tầng thì qua tầng kế.',
      ),
      h('Placing cards', 'Đặt bài'),
      li(
        'Drag a card onto a glowing node, or tap a card then tap a node. The first card may go anywhere; after that a node must be linked to something already on the board.',
        'Kéo lá lên ô đang phát sáng, hoặc chạm lá rồi chạm ô. Lá đầu tiên đặt được ở bất kỳ đâu; các lá sau phải đặt vào ô nối với lá đã có trên bàn.',
      ),
      li(
        'Sealed nodes (🔒) only open once a neighbouring card is played — or when a Placement Spark unseals them for you.',
        'Ô Phong Ấn (🔒) chỉ mở khi có lá kề được đặt — hoặc khi một Tia Lửa Spark mở khóa cho bạn.',
      ),
      li(
        'Click a card that is already on the board to flip it, or use the ✕ to take it back to your hand.',
        'Bấm một lá đã nằm trên bàn để xoay nó, hoặc dùng ✕ để gỡ lá về lại tay.',
      ),
      h('Flipping: Upright ↔ Reversed', 'Xoay bài: Xuôi ↔ Ngược'),
      li(
        'Flip with R, right-click, double-tap or the ↻ button on the card.',
        'Xoay bằng phím R, chuột phải, chạm đúp hoặc nút ↻ trên lá bài.',
      ),
      li(
        'Upright is safe and steady. Reversed cards score far more — but every Reversed card on the board adds a Void Mark.',
        'Xuôi an toàn và ổn định. Lá Ngược được nhiều điểm hơn — nhưng mỗi lá Ngược trên bàn lại cộng một Dấu Void.',
      ),
      h('Resolve — the cascade', 'Khai Mở — chuỗi cascade'),
      p(
        'When you press ✨ Resolve, the spread fires left to right: each card lights up, draws its constellation, and then the astrological aspect it completes detonates. Points tick up as it goes, and you can press Skip at any time.',
        'Khi bấm ✨ Khai Mở, tinh đồ kích hoạt từ trái sang phải: từng lá bật sáng, vẽ chòm sao của nó, rồi góc chiếu mà lá đó hoàn thành sẽ bùng nổ. Điểm nhảy dần trong lúc chạy, và bạn có thể bấm Bỏ qua bất cứ lúc nào.',
      ),
      h('The five aspects', 'Năm góc chiếu'),
      li('Conjunction — linked pairs retrigger: +0.25× each (max +0.50×).', 'Hợp Tinh — cặp nối dây kích hoạt lại: +0.25× mỗi cặp (tối đa +0.50×).'),
      li('Grand Trine — three signs of one element: ×3.0 total, plus elemental essence.', 'Tam Hợp — ba cung cùng nguyên tố: nhân ×3.0, cộng thêm tinh hoa nguyên tố.'),
      li('Perfect Eclipse — opposite signs on opposite nodes, one Upright and one Reversed: ×4.0 and a Moonlight Shard.', 'Nguyệt Thực Đối Xung — hai cung đối xứng ở hai ô đối diện, một Xuôi một Ngược: ×4.0 và một Mảnh Ánh Trăng.'),
      li('Modality Triad — Cardinal + Fixed + Mutable linked together: +1 Echo placement this tier.', 'Tam Giác Khởi–Cố–Biến — Khởi + Cố + Biến nối nhau: +1 lượt đặt Echo trong tầng này.'),
      li('Grand Cross — all four elements on the board: ×2.5 and curses are cleansed.', 'Đại Thập Tự — đủ cả bốn nguyên tố trên bàn: ×2.5 và hoá giải lời nguyền.'),
      h('Void — the real price of Reversed', 'Void — cái giá thật của Ngược'),
      li('0 Reversed cards on the board → Radiant Purity ×1.10.', '0 lá Ngược trên bàn → Tịnh Quang ×1.10.'),
      li('1–2 Reversed cards → neutral, but their bonuses still count.', '1–2 lá Ngược → trung tính, nhưng bonus của chúng vẫn được tính.'),
      li('3 or more → Void Backlash ×0.85: you really do lose points.', '3 lá trở lên → Thiêu Đốt Hư Không ×0.85: bạn thật sự mất điểm.'),
      note(
        'A Boss can also lock one face for the whole tier: a Boss with lockFactor "reversed" halves the base of every Reversed card, so watch what you flip into.',
        'Boss cũng có thể khoá một chiều bài trong cả tầng: Boss có lockFactor "reversed" sẽ cắt một nửa base của mọi lá Ngược — hãy cẩn thận với những gì bạn xoay sang.',
      ),
      h('Placement Sparks', 'Tia Lửa khi đặt'),
      p(
        'Every card does something the moment it lands, before you resolve: extra Starlight, immediate draws, an Echo turn, unsealing a node, lowering the tier goal, flipping a card in hand and more. Watch the toast that appears above the board.',
        'Mỗi lá làm một việc ngay khi đặt, trước cả lúc Khai Mở: thêm Ánh Sao, rút bài tức thì, lượt Echo, mở ô Phong Ấn, hạ đích tầng, đảo một lá trên tay và nhiều hơn nữa. Hãy chú ý thông báo hiện lên trên bàn.',
      ),
      h('Cosmic Reroll', 'Đảo Bài Vũ Trụ'),
      p(
        'Bad hand? Throw all seven away and draw seven new ones. It costs Stardust (more each time you use it), unless a Taurus Spark handed you a free charge.',
        'Tay bài dở? Bỏ cả bảy lá và rút bảy lá mới. Tốn Bụi Sao (mỗi lần dùng lại đắt hơn), trừ khi Taurus Spark cho bạn một lượt miễn phí.',
      ),
      h('Controls', 'Thao tác'),
      li('Drag / Tap — place a card.', 'Kéo / Chạm — đặt lá bài.'),
      li('R or right-click — flip the selected or hovered card.', 'R hoặc chuột phải — xoay lá đang chọn hoặc đang trỏ.'),
      li('Enter — resolve the spread.', 'Enter — khai mở tinh đồ.'),
      li('? — open this manual.', '? — mở sổ tay này.'),
    ],
  },

  {
    id: 'goals',
    icon: '🎯',
    title: { en: 'Objectives & Progression', vi: 'Mục tiêu & Tiến trình' },
    blocks: [
      h('Win a run', 'Thắng một ván'),
      p(
        'Clear all three tiers in a single run: 350 Starlight at Dusk, 1,100 at Midnight and 3,200 at Zenith. Each tier gives you a limited number of Resolve rounds — a Modality Triad grants an extra Echo round.',
        'Vượt cả ba tầng trong một ván: 350 Ánh Sao ở Hoàng Hôn, 1.100 ở Nửa Đêm và 3.200 ở Thiên Đỉnh. Mỗi tầng cho bạn một số lượt Khai Mở giới hạn — Tam Giác Khởi–Cố–Biến sẽ tặng thêm một lượt Echo.',
      ),
      h('Tier objective', 'Mục tiêu từng tầng'),
      p(
        'Every tier rolls one seeded objective — form a Grand Trine, trigger two aspects, score a threshold, and so on. It sits right under the title; complete it during the Resolve and the reward lands in your Dome immediately.',
        'Mỗi tầng nhận một mục tiêu có seed — tạo một Tam Hợp, kích hoạt hai góc chiếu, đạt một ngưỡng điểm… Nó nằm ngay dưới tiêu đề; hoàn thành nó trong lúc Khai Mở là thưởng bay thẳng về Vòm Trời.',
      ),
      h('Meta goals — the long game', 'Mục tiêu dài hạn'),
      li('Light all 12 zodiac signs to Tier 1 and beyond (Tier 5 = Ascended, Gilded foil).', 'Thắp sáng cả 12 cung hoàng đạo lên Bậc 1 và xa hơn (Bậc 5 = Thăng Hoa, lá Hoàng Kim).'),
      li('Raise the Astral Orrery from Tier 1 to Tier 10 to unlock more Major Arcana in your deck.', 'Nâng Thiên Cầu Nghi từ Bậc 1 lên Bậc 10 để mở thêm Major Arcana trong bộ bài.'),
      li('Fill the Codex: meet a card in a run to unlock its story entry.', 'Điền đầy Codex: gặp một lá trong ván để mở mục truyện của nó.'),
      li('Draw the Daily Prophecy once a day for a blessing and a Moonlight Shard.', 'Rút Quẻ Bài Định Mệnh mỗi ngày để nhận phước lành và một Mảnh Ánh Trăng.'),
      li('Beat your own best run score — it is reported to the hub HUD.', 'Đánh bại kỷ lục ván cao nhất của chính bạn — sẽ hiện ở HUD của trang chủ.'),
      h('Harvest rhythm', 'Nhịp thu hoạch'),
      p(
        'Your Dome passively gathers Starlight Dew, capped at 24 hours of accumulation. Sweep it whenever you come back — the more signs are lit, the faster it fills.',
        'Vòm Trời tự tích Sương Sao, tối đa 24 giờ. Quét lấy bất cứ khi nào bạn quay lại — cung càng sáng thì càng đầy nhanh.',
      ),
    ],
  },

  {
    id: 'features',
    icon: '⚙',
    title: { en: 'Features', vi: 'Chức năng' },
    blocks: [
      h('The Celestial Dome', 'Vòm Trời Hoàng Đạo'),
      li('Interactive Canvas dome: 12 orbiting signs, an Astral Orrery, a seasonal crown and moon phase.', 'Vòm Canvas tương tác: 12 cung quay quanh, một Thiên Cầu Nghi, vương miện mùa và pha mặt trăng.'),
      li('Upgrade each sign from Tier 0 (Hibernation) to Tier 5 (Ascended), unlocking Starfoil and Gilded art.', 'Nâng từng cung từ Bậc 0 (Giấc Ngủ Đông) lên Bậc 5 (Thăng Hoa), mở khoá nét vẽ Ánh Sao và Hoàng Kim.'),
      li('The Orrery itself has 10 tiers and unlocks Major Arcana for your deck.', 'Thiên Cầu Nghi có 10 bậc và mở khoá Major Arcana cho bộ bài.'),
      li('Starlight Dew harvest, capped at 24h.', 'Gặt Sương Sao, tối đa 24 giờ.'),
      h('Tarot run', 'Ván trải bài'),
      li('Three-tier roguelite run with mid-run drafts of Major Arcana, Astral Omens and Relics.', 'Ván roguelite 3 tầng với draft Major Arcana, Thiên Tượng và Thánh Vật giữa chừng.'),
      li('Seven-card hand with a discard pile that reshuffles itself — the deck never runs dry.', 'Tay bài 7 lá với đống Discard tự xáo lại — bộ bài không bao giờ cạn.'),
      li('Cosmic Reroll and the Void meter.', 'Đảo Bài Vũ Trụ và thanh Void.'),
      li('Bosses at Zenith with a face-locking rule.', 'Boss ở Thiên Đỉnh kèm luật khoá chiều bài.'),
      h('Compendium', 'Sổ tay & Sưu tập'),
      li('Deck builder: tune which Majors and Omens start in your deck (max 28 cards).', 'Trình dựng bộ bài: chọn Major và Omens bắt đầu trong bộ (tối đa 28 lá).'),
      li('Codex: 34 story entries that unlock as you play.', 'Codex: 34 mục truyện mở dần theo quá trình chơi.'),
      li('This manual: gameplay, objectives, features and story in one place.', 'Sổ tay này: lối chơi, mục tiêu, chức năng và cốt truyện — tất cả ở một nơi.'),
      h('Daily & social', 'Hằng ngày & xã hội'),
      li('Daily Prophecy — one card a day, seeded by the date, with a blessing.', 'Quẻ Bài Hằng Ngày — một lá mỗi ngày, seed theo ngày, kèm phước lành.'),
      li('Duel of Fate: 5-round local pass-and-play, or online via an invite link.', 'Duel of Fate: 5 vòng chuyền tay local, hoặc online qua link mời.'),
      li('Runs persist locally in your browser — no account required.', 'Tiến trình lưu ngay trong trình duyệt — không cần tài khoản.'),
      li('Language toggle: English / Vietnamese, default English.', 'Chuyển ngôn ngữ: Tiếng Anh / Tiếng Việt, mặc định Tiếng Anh.'),
    ],
  },

  {
    id: 'story',
    icon: '📜',
    title: { en: 'The Story', vi: 'Cốt truyện' },
    blocks: [
      h('The dark dome', 'Vòm trời tối'),
      p(
        'The ORZ Observatory once mapped every star above the arcade. Then the Celestial Dome went out — not broken, simply asleep — and the twelve signs that held it together drifted apart into the dark.',
        'Đài Thiên Văn ORZ từng vẽ lại từng vì sao trên bầu trời của cả trò chơi. Rồi Vòm Trời Hoàng Đạo tắt đi — không vỡ, chỉ đơn giản là ngủ — và mười hai cung từng giữ nó cùng nhau tản ra trong bóng tối.',
      ),
      p(
        'You are the last Astronomer left on duty. You do not have a telescope; you have a deck of Tarot, and a sky that answers back.',
        'Bạn là nhà thiên văn cuối cùng còn trực. Bạn không có kính thiên văn; bạn có một bộ bài Tarot, và một bầu trời biết trả lời.',
      ),
      h('Three chapters in one night', 'Ba chương trong một đêm'),
      li(
        'Dusk — the Triangle of Fate. Three empty nodes, two rounds. The sky is only beginning to remember your name.',
        'Hoàng Hôn — Tam Giác Định Mệnh. Ba ô trống, hai lượt. Bầu trời mới chỉ bắt đầu nhớ tên bạn.',
      ),
      li(
        'Midnight — the Star of Astrology opens five eyes. Mercury runs backwards here, so one card will betray you and arrive locked Reversed.',
        'Nửa Đêm — Ngôi Sao Chiêm Tinh mở năm mắt. Sao Thủy nghịch hành nơi đây, nên một lá sẽ phản bội bạn và đến trong chiều Ngược bị khoá.',
      ),
      li(
        'Zenith — the Celestial Crown. Seven nodes, three rounds, and something vast waiting at the edge of the light. This is where the Omens gather.',
        'Thiên Đỉnh — Vương Miện Tinh Tú. Bảy ô, ba lượt, và thứ gì đó khổng lồ chờ ở mép ánh sáng. Nơi các Thiên Tượng tụ họp.',
      ),
      h('The four Omens', 'Bốn Thiên Tượng'),
      li(
        'Blood Eclipse — “I have swallowed every moon you ever trusted. Show me one that cannot be devoured.”',
        'Nguyệt Thực Máu — “Ta đã nuốt mọi mặt trăng ngươi từng tin. Cho ta thấy một mặt trăng không thể bị nuốt chửng.”',
      ),
      li(
        'Ring of Saturn — “My rings grind slowly. So does your luck.”',
        'Vành Đai Thổ Tinh — “Vành đai của ta nghiền chậm. Vận may của ngươi cũng vậy.”',
      ),
      li(
        'Void Hollow — “Everything you place, I will take. Everything you take, I will keep.”',
        'Hố Đen Hư Không — “Mọi thứ ngươi đặt, ta sẽ lấy. Mọi thứ ngươi lấy, ta sẽ giữ.”',
      ),
      li(
        'Solar Storm — “Burn, little astronomer. Burn brightly enough to be remembered.”',
        'Bão Mặt Trời — “Hãy cháy đi, nhà thiên văn nhỏ bé. Cháy đủ sáng để được ghi nhớ.”',
      ),
      h('The endings', 'Những kết cục'),
      p(
        'Clear Zenith and the Dome blazes back: twelve signs ignite in sequence, and for one long moment the whole sky is yours. Fall short and the light simply fades — but the stars keep your cards, and they will be here for the next attempt.',
        'Vượt Thiên Đỉnh là Vòm Trời bừng sống: mười hai cung bật sáng nối tiếp, và trong một khoảnh khắc dài, cả bầu trời thuộc về ngươi. Thất bại thì ánh sáng chỉ tắt dần — nhưng các ngôi sao giữ lại bài của ngươi, và chúng sẽ còn đó cho lần thử sau.',
      ),
      h('Where the myths live', 'Nơi những cổ tích trú ngụ'),
      p(
        'Every one of the twelve signs has its own myth — the Golden Ram, Europa and the bull, the twins who would not part, the crab that earned a star. They are all written out in the Codex: play a card, meet a sign, and its story opens.',
        'Mười hai cung đều có cổ tích riêng — Chiên Vàng, Europa và chú bò, cặp song sinh không rời nhau, con cạp giành được một ngôi sao. Tất cả đều nằm trong Codex: chơi một lá, gặp một cung, câu chuyện của nó sẽ mở ra.',
      ),
      h('The daily ritual', 'Nghi thức hằng ngày'),
      p(
        'Once a day the deck offers three face-down cards. Choose one and it becomes your prophecy for the day — a blessing that colours every card of an element you touch, and a small offering of Moonlight.',
        'Mỗi ngày, bộ bài đưa ra ba lá úp. Chọn một lá và nó trở thành lời sấm của ngày hôm nay — một phước lành nhuộm màu mọi lá cùng nguyên tố bạn chạm vào, và một chút Mảnh Ánh Trăng cúng dường.',
      ),
    ],
  },
];

export const MANUAL_PAGE_BY_ID: Record<string, ManualPage> = Object.fromEntries(
  MANUAL_PAGES.map((page) => [page.id, page]),
);
