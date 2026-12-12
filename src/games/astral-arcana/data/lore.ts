import type { LocalizedText, SanctuaryState } from '../engine/types';

export interface ZodiacLore {
  id: string;
  myth: LocalizedText;
  tarotMeaning: LocalizedText;
  flavorUpright: LocalizedText;
  flavorReversed: LocalizedText;
}

export interface MajorLore {
  id: string;
  journey: LocalizedText;
  meaning: LocalizedText;
  flavor: LocalizedText;
}

export interface OmenLore {
  id: string;
  meaning: LocalizedText;
  flavor: LocalizedText;
}

export type StoryBeatWhen =
  | 'run-start'
  | 'tier-1'
  | 'tier-2'
  | 'tier-3'
  | 'boss'
  | 'win'
  | 'lose';

export interface StoryBeat {
  id: string;
  when: StoryBeatWhen;
  bossId?: string;
  text: LocalizedText;
}

export const ZODIAC_LORE: ZodiacLore[] = [
  {
    id: 'aries',
    myth: {
      en: 'The Golden Ram of Phrixus flew across the heavens to save him from his stepmother. When it landed in Colchis its fleece became the prize Jason and the Argonauts sailed so far to win.',
      vi: 'Chiên Vàng của Phrixus bay ngang bầu trời để cứu cậu khỏi mẹ kế. Khi đáp xuống Colchis, bộ lông của nó trở thành báu vật mà Jason cùng Argonaut vượt biển xa để giành.',
    },
    tarotMeaning: {
      en: 'Cardinal Fire, ruled by Mars: initiative, courage, and the spark that begins things.',
      vi: 'Hỏa Khởi dưới cai quản Sao Hỏa: khởi đầu, can đảm, và tia lửa khai sinh mọi việc.',
    },
    flavorUpright: { en: 'The ram leaps first — fortune favours those who start.', vi: 'Con chiên lao trước — vận may mến người chủ động.' },
    flavorReversed: { en: 'Headlong charge; the horns turn back on their owner.', vi: 'Tấn công mù quáng; sừng quay lại đâm chính chủ nhân.' },
  },
  {
    id: 'taurus',
    myth: {
      en: 'Zeus took the form of a bull so gentle that Europa climbed onto his back. Then he carried her across the sea to Crete — and a continent took her name.',
      vi: 'Zeus hóa thành bò trắng hiền lành đến mức Europa trèo lên lưng nó. Rồi nó đưa nàng vượt biển tới Crete — và cả một châu lục mang tên nàng.',
    },
    tarotMeaning: {
      en: 'Fixed Earth, ruled by Venus: patience, worth, and the things we refuse to let go.',
      vi: 'Thổ Cố dưới cai quản Sao Kim: kiên nhẫn, giá trị, và những thứ ta không chịu buông.',
    },
    flavorUpright: { en: 'Steady ground; what endures is what grows.', vi: 'Vững chắc; thứ bền vững mới là thứ lớn lên.' },
    flavorReversed: { en: 'Stubborn as stone — and just as slow to forgive.', vi: 'Cứng đầu như đá — và cũng chậm tha thứ như vậy.' },
  },
  {
    id: 'gemini',
    myth: {
      en: 'Castor was mortal and Pollux divine. When Castor died, Pollux begged to share his immortality, so Zeus let them alternate between Olympus and the Underworld — twins who are never apart.',
      vi: 'Castor bất tử, Pollux thần thánh. Khi Castor chết, Pollux cầu xin chia sẻ sự bất tử, và Zeus cho họ luân phiên giữa Olympus và Âm Phủ — cặp song sinh không bao giờ rời nhau.',
    },
    tarotMeaning: {
      en: 'Mutable Air, ruled by Mercury: speech, trade, and the double edge of every question.',
      vi: 'Khí Biến dưới cai quản Sao Thủy: lời nói, giao dịch, và lưỡi đôi của mọi câu hỏi.',
    },
    flavorUpright: { en: 'Two voices, one mind — say it twice and it lands.', vi: 'Hai tiếng nói, một cái đầu — nói hai lần mới thấm.' },
    flavorReversed: { en: 'The mirror cracks; one twin speaks against the other.', vi: 'Gương vỡ; một người nói chống lại người kia.' },
  },
  {
    id: 'cancer',
    myth: {
      en: 'A crab scuttled at Heracles\' feet during his fight with the Hydra and pinched him hard enough to earn a place among the stars for its trouble.',
      vi: 'Con cạp bò quanh chân Heracles khi ông chiến đấu với Hydra và kẹp đủ đau để được đặt lên bầu trời sao.',
    },
    tarotMeaning: {
      en: 'Cardinal Water, ruled by the Moon: home, memory, and the shell we carry.',
      vi: 'Thủy Khởi dưới cai quản Mặt Trăng: mái nhà, ký ức, và chiếc vỏ ta mang theo.',
    },
    flavorUpright: { en: 'The tide comes in; what you sheltered, you keep.', vi: 'Thủy triều lên; thứ ta che chở sẽ được giữ.' },
    flavorReversed: { en: 'The tide pulls back and leaves the shore bare.', vi: 'Thủy triều rút, để lại bờ biển trống.' },
  },
  {
    id: 'leo',
    myth: {
      en: 'The Nemean Lion had a hide no weapon could pierce. Heracles slew it with its own claws, wore the skin as armour, and set the beast in the sky.',
      vi: 'Sư Tử Nemea có bộ lông không vũ khí nào xuyên được. Heracles giết nó bằng chính móng vuốt, mặc da làm giáp, rồi đặt con thú lên bầu trời.',
    },
    tarotMeaning: {
      en: 'Fixed Fire, ruled by the Sun: pride, generosity, and the centre of the room.',
      vi: 'Hỏa Cố dưới cai quản Mặt Trời: kiêu hãnh, hào phóng, và tâm điểm của căn phòng.',
    },
    flavorUpright: { en: 'Stand at the centre and the light will find you.', vi: 'Đứng vào tâm điểm, ánh sáng sẽ tìm thấy ngươi.' },
    flavorReversed: { en: 'A crown worn too tightly draws blood.', vi: 'Vương miện đeo quá chặt sẽ rỉ máu.' },
  },
  {
    id: 'virgo',
    myth: {
      en: 'Astraea, goddess of justice, was the last of the immortals to leave an increasingly wicked earth. She became the Maiden in the sky, still weighing the world in her scales.',
      vi: 'Astraea, nữ thần công lý, là bất tử cuối cùng rời khỏi thế gian ngày càng xấu đi. Nàng hóa thành Xử Nữ trên bầu trời, vẫn cân đo thế giới bằng chiếc cân của mình.',
    },
    tarotMeaning: {
      en: 'Mutable Earth, ruled by Mercury: craft, discernment, and the honest edit.',
      vi: 'Thổ Biến dưới cai quản Sao Thủy: kỹ nghệ, phân biệt, và lời biên tập trung thực.',
    },
    flavorUpright: { en: 'Measure twice; the harvest rewards the careful hand.', vi: 'Đo hai lần; mùa gặt thưởng cho bàn tay cẩn trọng.' },
    flavorReversed: { en: 'Perfectionism curdles into paralysis.', vi: 'Sự cầu toàn hóa thành tê liệt.' },
  },
  {
    id: 'libra',
    myth: {
      en: 'When Astraea departed she left her scales behind — the only sign of the zodiac that is an object rather than a creature, hanging in the sky to weigh every deed.',
      vi: 'Khi Astraea ra đi, nàng để lại chiếc cân — cung hoàng đạo duy nhất là vật thể chứ không phải sinh vật, treo trên bầu trời để đo mọi hành vi.',
    },
    tarotMeaning: {
      en: 'Cardinal Air, ruled by Venus: harmony, fairness, and the cost of pleasing everyone.',
      vi: 'Khí Khởi dưới cai quản Sao Kim: hòa hợp, công bằng, và cái giá của việc làm vừa mọi người.',
    },
    flavorUpright: { en: 'Even weight on both sides; peace follows.', vi: 'Cân đều hai đĩa; hòa bình sẽ tới.' },
    flavorReversed: { en: 'The beam snaps and both pans hit the floor.', vi: 'Thanh cân gãy, cả hai đĩa rơi xuống sàn.' },
  },
  {
    id: 'scorpius',
    myth: {
      en: 'Orion boasted he would kill every creature on earth, so Gaia sent a tiny scorpion. It stung him, and the two were set on opposite sides of the sky so they can never meet.',
      vi: 'Orion khoe sẽ giết mọi sinh vật trên trời đất, nên Gaia sai một con bọ cạp nhỏ. Nó đốt ông, và cả hai bị đặt ở hai đầu đối diện bầu trời để không bao giờ gặp nhau.',
    },
    tarotMeaning: {
      en: 'Fixed Water, ruled by Pluto and Mars: secrecy, obsession, and what lies beneath.',
      vi: 'Thủy Cố dưới cai quản Diêm Vương và Sao Hỏa: bí mật, ám ảnh, và thứ ẩn dưới bề mặt.',
    },
    flavorUpright: { en: 'The sting is patient; so is the revenge.', vi: 'Nọc độc nhẫn nại; sự trả thù cũng vậy.' },
    flavorReversed: { en: 'Venom turned inward eats its own vessel.', vi: 'Nọc quay vào trong, ăn mòn chính chiếc bình.' },
  },
  {
    id: 'sagittarius',
    myth: {
      en: 'Chiron, the wisest of the centaurs, was accidentally wounded by a poisoned arrow of Heracles. He gave his immortality to Prometheus and became the Archer in the sky.',
      vi: 'Chiron, bậc trí tuệ nhất trong các nhân mã, vô tình trúng mũi tên độc của Heracles. Ông trao sự bất tử cho Prometheus và hóa thành Nhân Mã trên bầu trời.',
    },
    tarotMeaning: {
      en: 'Mutable Fire, ruled by Jupiter: travel, faith, and the arrow released without looking back.',
      vi: 'Hỏa Biến dưới cai quản Mộc Tinh: hành trình, đức tin, và mũi tên bắn ra không ngoái nhìn.',
    },
    flavorUpright: { en: 'Loose the arrow; the horizon is closer than it looks.', vi: 'Bắn mũi tên đi; đường chân trời gần hơn vẻ ngoài.' },
    flavorReversed: { en: 'The shot wanders and the archer blames the wind.', vi: 'Mũi tên lệch hướng, người bắn lại đổ cho gió.' },
  },
  {
    id: 'capricorn',
    myth: {
      en: 'When Typhon attacked the gods, Pan leapt into the Nile and his lower half became a fish — the Sea-Goat, climbing the zodiac with horns above and tail below.',
      vi: 'Khi Typhon tấn công các thần, Pan nhảy xuống sông Nile và nửa dưới hóa thành cá — Dê Biển, leo lên vòng hoàng đạo với sừng ở trên và đuôi ở dưới.',
    },
    tarotMeaning: {
      en: 'Cardinal Earth, ruled by Saturn: ambition, time, and the long climb.',
      vi: 'Thổ Khởi dưới cai quản Thổ Tinh: tham vọng, thời gian, và chặng leo dài.',
    },
    flavorUpright: { en: 'Slow is still forward. The summit keeps its own clock.', vi: 'Chậm vẫn là tiến. Đỉnh núi giữ giờ của nó.' },
    flavorReversed: { en: 'Climb long enough and the mountain becomes a cage.', vi: 'Leo đủ lâu, ngọn núi hóa thành chiếc lồng.' },
  },
  {
    id: 'aquarius',
    myth: {
      en: 'Ganymede, a prince of Troy, was carried to Olympus by Zeus in the form of an eagle to pour wine for the gods — the Water-Bearer who never spills.',
      vi: 'Ganymede, hoàng tử Troia, bị Zeus hóa thành đại bàng mang lên Olympus để rót rượu cho các thần — Người Mang Nước không bao giờ đổ một giọt.',
    },
    tarotMeaning: {
      en: 'Fixed Air, ruled by Uranus: rebellion, networks, and the future arriving early.',
      vi: 'Khí Cố dưới cai quản Thiên Vương: nổi loạn, mạng lưới, và tương lai đến sớm.',
    },
    flavorUpright: { en: 'Pour it out — an idea shared becomes a current.', vi: 'Rót ra đi — ý tưởng chia sẻ sẽ thành dòng chảy.' },
    flavorReversed: { en: 'The water freezes inside the jar.', vi: 'Nước đóng băng trong bình.' },
  },
  {
    id: 'pisces',
    myth: {
      en: 'Aphrodite and Eros tied themselves together with a cord and fled Typhon as two fishes. The cord became the star that binds the pair at the tail.',
      vi: 'Aphrodite và Eros buộc mình bằng sợi dây rồi hóa thành hai con cá trốn Typhon. Sợi dây thành ngôi sao buộc đuôi cặp đôi.',
    },
    tarotMeaning: {
      en: 'Mutable Water, ruled by Neptune: dream, sacrifice, dissolution and mercy.',
      vi: 'Thủy Biến dưới cai quản Hải Vương: giấc mơ, hy sinh, hòa tan và lòng từ bi.',
    },
    flavorUpright: { en: 'Two fish, one cord — drift together or not at all.', vi: 'Hai con cá, một sợi dây — cùng trôi hoặc không trôi gì cả.' },
    flavorReversed: { en: 'The cord snaps and the current takes both.', vi: 'Sợi dây đứt, dòng nước cuốn cả hai.' },
  },
];

export const MAJOR_LORE: MajorLore[] = [
  { id: 'fool', journey: { en: 'At the cliff\'s edge the Fool steps forward with nothing but a white rose and a dog at his heel.', vi: 'Ở bờ vực, Kẻ Khờ bước tới chỉ với một bông hồng trắng và con chó bên gót.' }, meaning: { en: 'New beginnings, faith in the leap, innocence before experience.', vi: 'Khởi đầu mới, niềm tin vào cú nhảy, trong sạch trước kinh nghiệm.' }, flavor: { en: 'The fall is the flight.', vi: 'Cú rơi chính là chuyến bay.' } },
  { id: 'magician', journey: { en: 'The Magician gathers the four elements on one table and shows that will can make them obey.', vi: 'Nhà Ảo Thuật gom bốn nguyên tố lên một bàn và cho thấy ý chí có thể khiến chúng tuân theo.' }, meaning: { en: 'Resourcefulness, skill, turning potential into act.', vi: 'Khéo léo, tài nghệ, biến tiềm năng thành hành động.' }, flavor: { en: 'Nothing up the sleeve but focus.', vi: 'Trong tay áo không có gì ngoài sự tập trung.' } },
  { id: 'priestess', journey: { en: 'The High Priestess sits between the pillars, holding a scroll no one else may read.', vi: 'Nữ Tư Tế ngồi giữa hai cột trụ, giữ cuộn giấy mà không ai khác được đọc.' }, meaning: { en: 'Intuition, hidden knowledge, the answer felt before it is known.', vi: 'Trực giác, tri thức ẩn giấu, đáp án cảm nhận trước khi được biết.' }, flavor: { en: 'She already knows.', vi: 'Bà đã biết rồi.' } },
  { id: 'empress', journey: { en: 'The Empress rules a garden that grows without being asked.', vi: 'Nữ Hoàng cai trị một khu vườn lớn lên mà không cần ai hỏi.' }, meaning: { en: 'Abundance, nurture, creation that continues after you leave.', vi: 'Phì nhiêu, nuôi dưỡng, sáng tạo tiếp diễn sau khi ngươi rời đi.' }, flavor: { en: 'Everything you touch ripens.', vi: 'Mọi thứ ngươi chạm vào đều chín.' } },
  { id: 'emperor', journey: { en: 'The Emperor builds the throne room that makes order possible.', vi: 'Hoàng Đế xây nên điện ngai làm cho trật tự trở nên khả thi.' }, meaning: { en: 'Structure, authority, the discipline that protects.', vi: 'Cấu trúc, uy quyền, kỷ luật bảo vệ.' }, flavor: { en: 'Law is a kind of shelter.', vi: 'Luật pháp cũng là một dạng mái che.' } },
  { id: 'hierophant', journey: { en: 'The Hierophant passes down what was taught to him, keys and all.', vi: 'Giáo Hoàng truyền lại những gì được dạy cho mình, kèm cả chiếc chìa khóa.' }, meaning: { en: 'Tradition, mentorship, the ritual that binds a group.', vi: 'Truyền thống, người dẫn dắt, nghi lễ gắn kết tập thể.' }, flavor: { en: 'Old keys still open old doors.', vi: 'Chìa khóa cũ vẫn mở được cửa cũ.' } },
  { id: 'lovers', journey: { en: 'Two figures stand beneath an angel, choosing each other in front of the whole sky.', vi: 'Hai hình người đứng dưới thiên thần, chọn nhau trước cả bầu trời.' }, meaning: { en: 'Union, values in conflict, a decision made with the heart.', vi: 'Hợp nhất, giá trị xung đột, quyết định bằng trái tim.' }, flavor: { en: 'Choose once, choose fully.', vi: 'Chọn một lần, chọn trọn vẹn.' } },
  { id: 'chariot', journey: { en: 'The Charioteer drives two sphinxes pulling in opposite directions — and wins anyway.', vi: 'Người Xe Chariot điều khiển hai nhân sư kéo về hai hướng ngược — mà vẫn thắng.' }, meaning: { en: 'Willpower, direction, momentum under control.', vi: 'Ý chí, hướng đi, đà được kiểm soát.' }, flavor: { en: 'Harness the opposition.', vi: 'Nắm giữ sự đối kháng.' } },
  { id: 'strength', journey: { en: 'A figure closes the lion\'s mouth with bare hands, patiently, without cruelty.', vi: 'Một hình người dùng tay không khép miệng sư tử, kiên nhẫn, không độc ác.' }, meaning: { en: 'Courage, compassion, gentle mastery over instinct.', vi: 'Dũng cảm, từ bi, làm chủ bản năng một cách dịu dàng.' }, flavor: { en: 'Soft hands, unbreakable hold.', vi: 'Bàn tay mềm, sức nắm không thể gãy.' } },
  { id: 'hermit', journey: { en: 'The Hermit climbs alone with a lantern, looking for the answer rather than the audience.', vi: 'Ẩn Sĩ leo lên một mình với ngọn đèn, tìm đáp án chứ không tìm khán giả.' }, meaning: { en: 'Solitude, inner guidance, the slow honest search.', vi: 'Tịch lặng, chỉ dẫn nội tâm, cuộc tìm kiếm chậm rãi và trung thực.' }, flavor: { en: 'The light you carry is enough.', vi: 'Ánh sáng ngươi mang theo là đủ.' } },
];

export const OMEN_LORE: OmenLore[] = [
  { id: 'star-bridge', meaning: { en: 'Joins what was never meant to meet.', vi: 'Nối những thứ chưa từng được định gặp nhau.' }, flavor: { en: 'Build the bridge and the distance forgets itself.', vi: 'Xây cây cầu, khoảng cách tự quên mình.' } },
  { id: 'element-shift', meaning: { en: 'Rewrites one card\'s nature to complete a pattern.', vi: 'Viết lại bản chất một lá để hoàn thiện khuôn mẫu.' }, flavor: { en: 'Change the element, change the outcome.', vi: 'Đổi nguyên tố, đổi kết cục.' } },
  { id: 'veil-shield', meaning: { en: 'Hides a card from the omen\'s reach.', vi: 'Che một lá khỏi tầm với của Thiên Tượng.' }, flavor: { en: 'What cannot be seen cannot be struck.', vi: 'Thứ không nhìn thấy thì không thể bị đánh.' } },
  { id: 'lumen-surge', meaning: { en: 'Adds a quarter of the spread\'s current momentum.', vi: 'Cộng một phần tư đà hiện tại của tinh đồ.' }, flavor: { en: 'Borrow light from what is already burning.', vi: 'Mượn ánh sáng từ thứ đã đang cháy.' } },
  { id: 'moon-tide', meaning: { en: 'Counts one extra card as upright.', vi: 'Tính thêm một lá như đang ở chiều Xuôi.' }, flavor: { en: 'The moon decides which way is up.', vi: 'Mặt trăng quyết định hướng nào là lên.' } },
  { id: 'comet-tail', meaning: { en: 'The last card fires again.', vi: 'Lá cuối cùng được kích hoạt lại.' }, flavor: { en: 'What trails the comet still burns.', vi: 'Thứ đi theo sao băng vẫn còn cháy.' } },
  { id: 'prism-vein', meaning: { en: 'Doubles the leyline bonus through the centre.', vi: 'Nhân đôi bonus dây sao đi qua ô Tâm.' }, flavor: { en: 'One beam, split into many.', vi: 'Một tia, tách thành nhiều.' } },
  { id: 'dawn-anchor', meaning: { en: 'Protects the first card placed this tier.', vi: 'Bảo vệ lá đầu tiên đặt trong tầng này.' }, flavor: { en: 'Anchor the first light of day.', vi: 'Cắm neo cho ánh sáng đầu ngày.' } },
  { id: 'eclipse-veil', meaning: { en: 'Treats the weakest card as reversed for Eclipse checks.', vi: 'Tính lá yếu nhất như đang Ngược khi xét Nguyệt Thực.' }, flavor: { en: 'A shadow borrowed makes an eclipse.', vi: 'Bóng vay mượn tạo nên nhật thực.' } },
  { id: 'wind-thread', meaning: { en: 'Air counts as linked to everything.', vi: 'Khí được tính là nối với mọi thứ.' }, flavor: { en: 'The wind touches all it passes.', vi: 'Gió chạm mọi thứ nó đi qua.' } },
  { id: 'stone-heart', meaning: { en: 'Earth keeps its momentum even if the spread fails.', vi: 'Thổ giữ đà dù lượt này không đạt.' }, flavor: { en: 'Stone remembers what wind forgets.', vi: 'Đá nhớ thứ gió quên.' } },
  { id: 'dream-shard', meaning: { en: 'Grants a Moonlight Shard when any aspect fires.', vi: 'Tặng Mảnh Ánh Trăng khi kích hoạt bất kỳ góc chiếu nào.' }, flavor: { en: 'Even dreams leave fragments.', vi: 'Ngay cả giấc mơ cũng để lại mảnh vỡ.' } },
];

export const STORY_BEATS: StoryBeat[] = [
  {
    id: 'run-start',
    when: 'run-start',
    text: {
      en: 'You are the last Astronomer of the ORZ Observatory. The Celestial Dome has gone dark, and only a reader of the stars can relight it. Deal the spread — the sky is listening.',
      vi: 'Ngươi là nhà thiên văn cuối cùng của Đài Thiên Văn ORZ. Vòm Trời đã tắt, và chỉ người đọc được sao mới thắp lại được. Hãy trải bài đi — bầu trời đang lắng nghe.',
    },
  },
  {
    id: 'tier-1',
    when: 'tier-1',
    text: {
      en: 'Dusk. The Triangle of Fate wakes: three nodes, two rounds. Lay your first cards gently — the sky remembers every hand.',
      vi: 'Hoàng Hôn. Tam Giác Định Mệnh thức dậy: ba ô, hai lượt. Đặt những lá đầu tiên nhẹ nhàng — bầu trời ghi nhớ mọi ván bài.',
    },
  },
  {
    id: 'tier-2',
    when: 'tier-2',
    text: {
      en: 'Midnight. The Star of Astrology opens its five eyes. Mercury runs backwards here — one card will be locked Reversed.',
      vi: 'Nửa Đêm. Ngôi Sao Chiêm Tinh mở năm mắt. Sao Thủy nghịch hành nơi đây — một lá sẽ bị khoá ở chiều Ngược.',
    },
  },
  {
    id: 'tier-3',
    when: 'tier-3',
    text: {
      en: 'Zenith. The Celestial Crown: seven nodes, three rounds, and something vast waiting at the edge of the light. An Astral Omen is coming.',
      vi: 'Thiên Đỉnh. Vương Miện Tinh Tú: bảy ô, ba lượt, và thứ gì đó khổng lồ chờ ở mép ánh sáng. Một Thiên Tượng sắp đến.',
    },
  },
  {
    id: 'boss-blood-eclipse',
    when: 'boss',
    bossId: 'blood-eclipse',
    text: {
      en: '“I have swallowed every moon you ever trusted. Show me one that cannot be devoured.”',
      vi: '“Ta đã nuốt mọi mặt trăng ngươi từng tin. Cho ta thấy một mặt trăng không thể bị nuốt chửng.”',
    },
  },
  {
    id: 'boss-saturn-ring',
    when: 'boss',
    bossId: 'saturn-ring',
    text: { en: '“My rings grind slowly. So does your luck.”', vi: '“Vành đai của ta nghiền chậm. Vận may của ngươi cũng vậy.”' },
  },
  {
    id: 'boss-void-hole',
    when: 'boss',
    bossId: 'void-hole',
    text: { en: '“Everything you place, I will take. Everything you take, I will keep.”', vi: '“Mọi thứ ngươi đặt, ta sẽ lấy. Mọi thứ ngươi lấy, ta sẽ giữ.”' },
  },
  {
    id: 'boss-solar-storm',
    when: 'boss',
    bossId: 'solar-storm',
    text: { en: '“Burn, little astronomer. Burn brightly enough to be remembered.”', vi: '“Hãy cháy đi, nhà thiên văn nhỏ bé. Cháy đủ sáng để được ghi nhớ.”' },
  },
  {
    id: 'win',
    when: 'win',
    text: {
      en: 'The Dome blazes back to life. Twelve signs ignite in sequence, and for one long moment the whole sky is yours.',
      vi: 'Vòm Trời bừng sống trở lại. Mười hai cung bật sáng nối tiếp, và trong một khoảnh khắc dài, cả bầu trời thuộc về ngươi.',
    },
  },
  {
    id: 'lose',
    when: 'lose',
    text: {
      en: 'The light fades before the crown. The stars keep your cards — they will be here for the next attempt.',
      vi: 'Ánh sáng tắt trước vương miện. Các ngôi sao giữ lại lá bài của ngươi — chúng sẽ còn đó cho lần thử sau.',
    },
  },
];

export const ZODIAC_LORE_BY_ID: Record<string, ZodiacLore> = Object.fromEntries(
  ZODIAC_LORE.map((l) => [l.id, l]),
) as Record<string, ZodiacLore>;
export const MAJOR_LORE_BY_ID: Record<string, MajorLore> = Object.fromEntries(
  MAJOR_LORE.map((l) => [l.id, l]),
) as Record<string, MajorLore>;
export const OMEN_LORE_BY_ID: Record<string, OmenLore> = Object.fromEntries(
  OMEN_LORE.map((l) => [l.id, l]),
) as Record<string, OmenLore>;

/** Signs unlock once lit to Tier 1 or played in a run; cards unlock the first time you meet them. */
export function isZodiacLoreUnlocked(sanctuary: SanctuaryState, id: string): boolean {
  return (sanctuary.zodiacTiers[id] ?? 0) >= 1 || sanctuary.seenZodiacs.includes(id);
}
export function isMajorLoreUnlocked(sanctuary: SanctuaryState, id: string): boolean {
  return sanctuary.seenMajors.includes(id);
}
export function isOmenLoreUnlocked(sanctuary: SanctuaryState, id: string): boolean {
  return sanctuary.seenOmens.includes(id);
}

export function storyBeatFor(when: StoryBeatWhen, bossId?: string): StoryBeat | null {
  if (when === 'boss') {
    return STORY_BEATS.find((b) => b.when === 'boss' && b.bossId === bossId) ?? null;
  }
  return STORY_BEATS.find((b) => b.when === when) ?? null;
}
