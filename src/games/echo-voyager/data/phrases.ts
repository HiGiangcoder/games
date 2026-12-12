import type { CefrLevel, Idiom, Phrase, PhraseWord } from '../engine/types';
import { displayTokens, normalizeWord } from '../engine/text';

/**
 * A compact pronunciation dictionary. Only words that are genuinely useful for
 * Vietnamese learners need an entry; the UI simply hides the tooltip otherwise.
 */
const IPA: Record<string, string> = {
  actually: '/ˈæk.tʃu.ə.li/',
  breakfast: '/ˈbrek.fəst/',
  coffee: '/ˈkɒf.i/',
  comfortable: '/ˈkʌmf.tə.bəl/',
  connection: '/kəˈnek.ʃən/',
  definitely: '/ˈdef.ɪ.nət.li/',
  delicious: '/dɪˈlɪʃ.əs/',
  espresso: '/eˈspres.əʊ/',
  evening: '/ˈiːv.nɪŋ/',
  favourite: '/ˈfeɪ.vər.ɪt/',
  guitar: '/ɡɪˈtɑːr/',
  honestly: '/ˈɒn.ɪst.li/',
  interview: '/ˈɪn.tə.vjuː/',
  latte: '/ˈlɑː.teɪ/',
  leisure: '/ˈleʒ.ər/',
  literature: '/ˈlɪt.rə.tʃər/',
  minute: '/ˈmɪn.ɪt/',
  movie: '/ˈmuː.vi/',
  necessary: '/ˈnes.ə.sər.i/',
  neighbourhood: '/ˈneɪ.bə.hʊd/',
  onboarding: '/ˈɒn.bɔː.dɪŋ/',
  opportunity: '/ˌɒp.əˈtjuː.nə.ti/',
  probably: '/ˈprɒb.ə.bli/',
  recommendation: '/ˌrek.ə.menˈdeɪ.ʃən/',
  recommend: '/ˌrek.əˈmend/',
  restaurant: '/ˈres.tər.ɒnt/',
  schedule: '/ˈʃed.juːl/',
  seashells: '/ˈsiː.ʃelz/',
  seashore: '/ˈsiː.ʃɔːr/',
  station: '/ˈsteɪ.ʃən/',
  technology: '/tekˈnɒl.ə.dʒi/',
  thoroughly: '/ˈθʌr.ə.li/',
  thoughtful: '/ˈθɔːt.fəl/',
  travel: '/ˈtræv.əl/',
  vietnamese: '/ˌviː.et.nəˈmiːz/',
  weekend: '/ˌwiːkˈend/',
  wondering: '/ˈwʌn.dər.ɪŋ/',
  worthwhile: '/ˌwɜːθˈwaɪl/',
  "i'm": '/aɪm/',
  "i'd": '/aɪd/',
  "i've": '/aɪv/',
  "couldn't": '/ˈkʊd.ənt/',
  "didn't": '/ˈdɪd.ənt/',
  "wouldn't": '/ˈwʊd.ənt/',
};

function buildWords(text: string, stress: number[]): PhraseWord[] {
  const stressed = new Set(stress);
  return displayTokens(text).map((token, index) => {
    const key = normalizeWord(token);
    return {
      text: token,
      key,
      ipa: IPA[key],
      stressed: stressed.has(index),
    };
  });
}

interface PhraseSeed {
  id: string;
  level: CefrLevel;
  text: string;
  translation: string;
  focus: string;
  stress: number[];
  tags?: string[];
}

function phrase(seed: PhraseSeed): Phrase {
  return {
    id: seed.id,
    level: seed.level,
    text: seed.text,
    translation: seed.translation,
    words: buildWords(seed.text, seed.stress),
    focus: seed.focus,
    tags: seed.tags ?? ['core'],
  };
}

const SHADOW_SEEDS: PhraseSeed[] = [
  // A2 — everyday survival English
  {
    id: 'a2-coffee',
    level: 'A2',
    text: 'Hi, could I get a large iced latte, please?',
    translation: 'Chào bạn, cho mình một ly latte đá lớn nhé?',
    focus: 'Polite requests · rising intonation',
    stress: [2, 5, 7, 8],
  },
  {
    id: 'a2-station',
    level: 'A2',
    text: 'Excuse me, where is the nearest train station?',
    translation: 'Xin lỗi, ga tàu gần nhất ở đâu vậy?',
    focus: 'Wh-questions · clear final consonants',
    stress: [1, 2, 5, 7],
  },
  {
    id: 'a2-tonight',
    level: 'A2',
    text: "I'd love to, but I'm really busy tonight.",
    translation: 'Mình rất muốn, nhưng tối nay mình thật sự bận.',
    focus: 'Soft refusal · linking I’d / I’m',
    stress: [1, 2, 3, 6, 7],
  },
  {
    id: 'a2-breakfast',
    level: 'A2',
    text: 'Can you recommend a good place for breakfast?',
    translation: 'Bạn có thể gợi ý một chỗ ăn sáng ngon không?',
    focus: 'Recommend · consonant clusters',
    stress: [1, 2, 4, 6],
  },
  {
    id: 'a2-again',
    level: 'A2',
    text: "Sorry, I didn't catch that. Could you say it again?",
    translation: 'Xin lỗi, mình chưa nghe rõ. Bạn nói lại được không?',
    focus: 'Clarifying · didn’t / could you',
    stress: [0, 2, 3, 4, 6, 8],
  },
  {
    id: 'a2-evening',
    level: 'A2',
    text: 'It was nice meeting you. Have a great evening!',
    translation: 'Rất vui được gặp bạn. Chúc bạn một buổi tối tuyệt vời!',
    focus: 'Friendly farewell · warm stress',
    stress: [2, 3, 6, 7, 8],
  },

  // B1 — travel, plans, small talk
  {
    id: 'b1-coffee',
    level: 'B1',
    text: "To be honest, I've never tried Vietnamese coffee before.",
    translation: 'Thành thật mà nói, mình chưa từng thử cà phê Việt Nam bao giờ.',
    focus: 'Present perfect · never / before',
    stress: [1, 2, 3, 6, 7],
  },
  {
    id: 'b1-trip',
    level: 'B1',
    text: "I'm thinking of taking a short trip next weekend.",
    translation: 'Mình đang tính đi một chuyến ngắn vào cuối tuần tới.',
    focus: 'Future intention · thinking of + V-ing',
    stress: [1, 2, 4, 6, 7],
  },
  {
    id: 'b1-window',
    level: 'B1',
    text: 'Do you mind if I open the window for a minute?',
    translation: 'Bạn có phiền không nếu mình mở cửa sổ một lát?',
    focus: 'Polite permission · linking if I',
    stress: [1, 3, 5, 7, 9],
  },
  {
    id: 'b1-flight',
    level: 'B1',
    text: 'The flight was delayed, so I missed my connection.',
    translation: 'Chuyến bay bị hoãn nên mình đã lỡ chuyến nối tiếp.',
    focus: 'Past simple · cause and result',
    stress: [1, 2, 3, 5, 6, 8],
  },
  {
    id: 'b1-tonight',
    level: 'B1',
    text: "I'd rather stay in tonight and watch a movie.",
    translation: 'Mình thà ở nhà tối nay và xem một bộ phim.',
    focus: 'Preference · would rather + bare verb',
    stress: [1, 2, 3, 5, 7, 8],
  },
  {
    id: 'b1-greatidea',
    level: 'B1',
    text: "That sounds like a great idea, but I'm not sure I can make it.",
    translation: 'Nghe như một ý hay, nhưng mình không chắc mình đến được.',
    focus: 'Hedging · but / sure / make it',
    stress: [1, 2, 4, 6, 7, 8, 10, 11],
  },

  // B2 — opinions, work, nuanced conversation
  {
    id: 'b2-guitar',
    level: 'B2',
    text: 'If I had more free time, I would probably learn to play the guitar.',
    translation: 'Nếu mình có nhiều thời gian rảnh hơn, mình có lẽ sẽ học chơi guitar.',
    focus: 'Second conditional · stress on would',
    stress: [1, 3, 4, 6, 8, 10, 12],
  },
  {
    id: 'b2-ending',
    level: 'B2',
    text: "I couldn't agree more — the ending completely caught me off guard.",
    translation: 'Mình hoàn toàn đồng ý — cái kết khiến mình bất ngờ hoàn toàn.',
    focus: 'Agreement idiom · caught off guard',
    stress: [1, 2, 4, 6, 7, 9, 11, 12],
  },
  {
    id: 'b2-remote',
    level: 'B2',
    text: 'From my point of view, remote work has more benefits than drawbacks.',
    translation: 'Theo quan điểm của mình, làm việc từ xa có nhiều lợi ích hơn hạn chế.',
    focus: 'Opinion signposting · contrast stress',
    stress: [1, 3, 5, 7, 8, 10, 12],
  },
  {
    id: 'b2-deadline',
    level: 'B2',
    text: 'We need to come up with a solution before the deadline on Friday.',
    translation: 'Chúng ta cần nghĩ ra giải pháp trước hạn chót vào thứ Sáu.',
    focus: 'Phrasal verb · deadline negotiation',
    stress: [1, 3, 5, 6, 8, 10, 12],
  },
  {
    id: 'b2-onboarding',
    level: 'B2',
    text: 'I was wondering whether you could walk me through the onboarding process.',
    translation: 'Mình đang tự hỏi liệu bạn có thể hướng dẫn mình quy trình nhận việc không.',
    focus: 'Indirect request · whether you could',
    stress: [3, 4, 5, 7, 9, 11, 12],
  },
  {
    id: 'b2-darkmode',
    level: 'B2',
    text: 'Although the app is user-friendly, it still lacks a proper dark mode.',
    translation: 'Mặc dù ứng dụng thân thiện với người dùng, nó vẫn thiếu chế độ tối tử tế.',
    focus: 'Concession · although / still',
    stress: [1, 4, 6, 7, 9, 11, 12],
  },

  // C1 — advanced rhythm and discourse
  {
    id: 'c1-traffic',
    level: 'C1',
    text: 'Had I known about the traffic, I would have left an hour earlier.',
    translation: 'Nếu mình biết đường tắc, mình đã rời đi sớm hơn một tiếng.',
    focus: 'Inverted conditional · would have + V3',
    stress: [1, 3, 5, 7, 8, 9, 11, 12],
  },
  {
    id: 'c1-proposal',
    level: 'C1',
    text: "The proposal is compelling, but I'm concerned about the long-term costs.",
    translation: 'Đề xuất rất hấp dẫn, nhưng mình lo về chi phí dài hạn.',
    focus: 'Diplomatic concern · long-term',
    stress: [1, 3, 5, 7, 8, 10, 11],
  },
  {
    id: 'c1-strikes',
    level: 'C1',
    text: 'What strikes me most is how effortlessly she commands the room.',
    translation: 'Điều khiến mình ấn tượng nhất là cô ấy thu hút cả căn phòng một cách nhẹ nhàng.',
    focus: 'Cleft sentence · effortless rhythm',
    stress: [1, 3, 4, 6, 7, 8, 10, 11],
  },
  {
    id: 'c1-communication',
    level: 'C1',
    text: "It's not so much a technical issue as a matter of communication.",
    translation: 'Đó không hẳn là vấn đề kỹ thuật mà là vấn đề giao tiếp.',
    focus: 'Not so much… as · thought groups',
    stress: [1, 3, 4, 6, 8, 9, 11],
  },
  {
    id: 'c1-conclusions',
    level: 'C1',
    text: 'We should be cautious about jumping to conclusions at this stage.',
    translation: 'Chúng ta nên thận trọng về việc vội kết luận ở giai đoạn này.',
    focus: 'Cautious register · idiomatic phrase',
    stress: [1, 2, 4, 6, 7, 8, 10, 12],
  },
  {
    id: 'c1-outweigh',
    level: 'C1',
    text: "I'd argue that the benefits considerably outweigh the initial inconvenience.",
    translation: 'Mình cho rằng lợi ích lớn hơn đáng kể so với bất tiện ban đầu.',
    focus: 'Academic argument · considerably',
    stress: [1, 2, 4, 6, 7, 8, 10, 11],
  },

  // Extra practice lines per level
  {
    id: 'a2-slower',
    level: 'A2',
    text: 'Could you speak a little more slowly, please?',
    translation: 'Bạn có thể nói chậm hơn một chút được không?',
    focus: 'Clarifying · polite rising request',
    stress: [1, 3, 4, 5, 6],
    tags: ['core', 'clarifying'],
  },
  {
    id: 'a2-simcard',
    level: 'A2',
    text: "I'm looking for somewhere to buy a SIM card.",
    translation: 'Mình đang tìm chỗ mua thẻ SIM.',
    focus: 'Looking for + noun · linking I’m',
    stress: [1, 2, 5, 6, 7],
    tags: ['core', 'travel'],
  },
  {
    id: 'b1-meaning',
    level: 'B1',
    text: "I've been meaning to call you, but this week got away from me.",
    translation: 'Mình định gọi cho bạn, nhưng tuần này trôi qua nhanh quá.',
    focus: 'Present perfect continuous · get away from',
    stress: [1, 2, 3, 5, 8, 9],
    tags: ['core', 'small-talk'],
  },
  {
    id: 'b1-museum',
    level: 'B1',
    text: 'Do you know if the museum is open on Sundays?',
    translation: 'Bạn có biết bảo tàng có mở cửa vào Chủ nhật không?',
    focus: 'Embedded question · rising then falling',
    stress: [1, 2, 4, 6, 8, 9],
    tags: ['core', 'travel'],
  },
  {
    id: 'b2-frustrating',
    level: 'B2',
    text: 'What I find most frustrating is how vague the feedback was.',
    translation: 'Điều mình thấy bực nhất là phản hồi mơ hồ đến vậy.',
    focus: 'Cleft sentence · stress on vague',
    stress: [1, 3, 4, 6, 7, 9, 10],
    tags: ['core', 'work'],
  },
  {
    id: 'b2-quieter',
    level: 'B2',
    text: 'It is worth considering how this change affects quieter users.',
    translation: 'Đáng để cân nhắc thay đổi này ảnh hưởng thế nào đến những người dùng ít nói.',
    focus: 'It is worth + V-ing · thought groups',
    stress: [2, 3, 5, 7, 8, 10],
    tags: ['core', 'debate'],
  },
  {
    id: 'c1-rarely',
    level: 'C1',
    text: 'Rarely have I seen a team recover so gracefully from a setback.',
    translation: 'Hiếm khi mình thấy một đội hồi phục duyên dáng đến vậy sau thất bại.',
    focus: 'Inversion · graceful recovery',
    stress: [1, 2, 3, 5, 6, 9, 10, 11],
    tags: ['core', 'work'],
  },
  {
    id: 'c1-fine-line',
    level: 'C1',
    text: 'There is a fine line between confidence and overconfidence.',
    translation: 'Có một ranh giới mong manh giữa tự tin và tự tin quá mức.',
    focus: 'Abstract argument · fine line',
    stress: [2, 4, 5, 7, 9],
    tags: ['core', 'debate'],
  },
];

export const SHADOW_PHRASES: Phrase[] = SHADOW_SEEDS.map(phrase);

const TONGUE_TWISTERS: PhraseSeed[] = [
  {
    id: 'tt-seashells',
    level: 'A2',
    text: 'She sells seashells by the seashore.',
    translation: 'Cô ấy bán vỏ sò bên bờ biển.',
    focus: 'S /ʃ/ contrast · steady rhythm',
    stress: [1, 2, 4, 6],
    tags: ['tongue-twister', 'warmup'],
  },
  {
    id: 'tt-lorry',
    level: 'A2',
    text: 'Red lorry, yellow lorry, red lorry, yellow lorry.',
    translation: 'Xe tải đỏ, xe tải vàng, xe tải đỏ, xe tải vàng.',
    focus: 'R /l/ switching · clean consonants',
    stress: [0, 1, 2, 3, 4, 5, 6, 7],
    tags: ['tongue-twister', 'warmup'],
  },
  {
    id: 'tt-wood',
    level: 'B1',
    text: 'How much wood would a woodchuck chuck if a woodchuck could chuck wood?',
    translation: 'Một con woodchuck sẽ ném bao nhiêu gỗ nếu nó có thể ném gỗ?',
    focus: 'W /tʃ/ clusters · long breath control',
    stress: [1, 2, 3, 4, 6, 7, 9, 10, 11, 13, 14],
    tags: ['tongue-twister', 'warmup'],
  },
  {
    id: 'tt-peter',
    level: 'B1',
    text: 'Peter Piper picked a peck of pickled peppers.',
    translation: 'Peter Piper nhặt một đấu ớt ngâm.',
    focus: 'P plosives · crisp word endings',
    stress: [0, 1, 2, 4, 5, 7, 8],
    tags: ['tongue-twister', 'warmup'],
  },
  {
    id: 'tt-sheikh',
    level: 'B2',
    text: "The sixth sick sheikh's sixth sheep's sick.",
    translation: 'Con cừu thứ sáu của vị tù trưởng ốm thứ sáu bị ốm.',
    focus: 'θ /s /ʃ density · precise tongue placement',
    stress: [1, 2, 3, 4, 6, 7],
    tags: ['tongue-twister', 'warmup'],
  },
  {
    id: 'tt-york',
    level: 'B2',
    text: 'Unique New York, you know you need unique New York.',
    translation: 'New York độc đáo, bạn biết bạn cần New York độc đáo.',
    focus: 'U /n /j transitions · linking',
    stress: [0, 1, 3, 4, 6, 7, 9, 10],
    tags: ['tongue-twister', 'warmup'],
  },
  {
    id: 'tt-butter',
    level: 'A2',
    text: 'Betty Botter bought some butter, but the butter was bitter.',
    translation: 'Betty Botter mua bơ, nhưng bơ bị đắng.',
    focus: 'B /t/ plosives · even rhythm',
    stress: [0, 1, 2, 3, 5, 7, 8, 9],
    tags: ['tongue-twister', 'warmup'],
  },
  {
    id: 'tt-thieves',
    level: 'B1',
    text: 'Thirty-three thieves thought that they thrilled the throne.',
    translation: 'Ba mươi ba tên trộm nghĩ rằng chúng đã làm vui lòng ngai vàng.',
    focus: 'θ /r/ contrast · clear endings',
    stress: [0, 1, 2, 3, 5, 7, 8],
    tags: ['tongue-twister', 'warmup'],
  },
];

export const TONGUE_TWISTERS_PHRASES: Phrase[] = TONGUE_TWISTERS.map(phrase);

export const ALL_PHRASES: Phrase[] = [...SHADOW_PHRASES, ...TONGUE_TWISTERS_PHRASES];

export function getPhrasesForLevel(level: CefrLevel): Phrase[] {
  return SHADOW_PHRASES.filter((item) => item.level === level);
}

export function getTongueTwisters(): Phrase[] {
  return TONGUE_TWISTERS_PHRASES;
}

export const IDIOMS: Idiom[] = [
  {
    id: 'rain-check',
    phrase: 'take a rain check',
    meaning: 'politely postpone an invitation to another time',
    meaningVi: 'khất lời mời sang dịp khác một cách lịch sự',
    example: "I'd love to join, but can I take a rain check?",
    exampleVi: 'Mình rất muốn tham gia, nhưng mình khất sang lần khác nhé?',
  },
  {
    id: 'off-guard',
    phrase: 'catch someone off guard',
    meaning: 'surprise someone when they are not prepared',
    meaningVi: 'khiến ai đó bất ngờ vì chưa chuẩn bị',
    example: 'Her question caught me completely off guard.',
    exampleVi: 'Câu hỏi của cô ấy khiến mình hoàn toàn bất ngờ.',
  },
  {
    id: 'on-the-fence',
    phrase: 'sit on the fence',
    meaning: 'avoid choosing a side',
    meaningVi: 'trung lập, chưa chọn phe',
    example: "I'm still sitting on the fence about the new plan.",
    exampleVi: 'Mình vẫn còn đang cân nhắc về kế hoạch mới.',
  },
  {
    id: 'cut-corners',
    phrase: 'cut corners',
    meaning: 'do something quickly or cheaply by skipping quality',
    meaningVi: 'làm qua loa, bỏ bớt bước để nhanh hoặc rẻ',
    example: 'We cannot cut corners on testing.',
    exampleVi: 'Chúng ta không thể làm qua loa khâu kiểm thử.',
  },
  {
    id: 'touch-base',
    phrase: 'touch base',
    meaning: 'make brief contact to share updates',
    meaningVi: 'liên lạc nhanh để cập nhật tình hình',
    example: "Let's touch base again on Thursday.",
    exampleVi: 'Thứ Năm mình liên lạc lại nhé.',
  },
  {
    id: 'under-the-weather',
    phrase: 'under the weather',
    meaning: 'feeling slightly ill',
    meaningVi: 'hơi mệt, không khỏe',
    example: "I'm a bit under the weather today.",
    exampleVi: 'Hôm nay mình hơi mệt một chút.',
  },
  {
    id: 'by-the-way',
    phrase: 'by the way',
    meaning: 'used to introduce a side comment',
    meaningVi: 'nhân tiện, tiện thể',
    example: 'By the way, your coffee is ready.',
    exampleVi: 'Nhân tiện, cà phê của bạn xong rồi.',
  },
  {
    id: 'no-big-deal',
    phrase: 'no big deal',
    meaning: 'not important; do not worry',
    meaningVi: 'không có gì to tát',
    example: "It's no big deal — we can fix it.",
    exampleVi: 'Không có gì to tát — chúng ta có thể sửa được.',
  },
  {
    id: 'sleep-on-it',
    phrase: 'sleep on it',
    meaning: 'wait until tomorrow before deciding',
    meaningVi: 'để mai quyết định',
    example: 'The offer is interesting; let me sleep on it.',
    exampleVi: 'Lời đề nghị khá thú vị; để mình suy nghĩ đến mai.',
  },
  {
    id: 'lose-track',
    phrase: 'lose track of time',
    meaning: 'not notice how much time has passed',
    meaningVi: 'quên mất thời gian',
    example: 'We were talking and I completely lost track of time.',
    exampleVi: 'Chúng mình nói chuyện và mình quên mất thời gian.',
  },
  {
    id: 'get-the-hang',
    phrase: 'get the hang of it',
    meaning: 'learn how to do something with practice',
    meaningVi: 'dần quen và làm được sau khi luyện tập',
    example: 'You will get the hang of it after a few tries.',
    exampleVi: 'Bạn sẽ quen sau vài lần thử.',
  },
  {
    id: 'long-story-short',
    phrase: 'long story short',
    meaning: 'summarise a long story quickly',
    meaningVi: 'nói ngắn gọn lại',
    example: 'Long story short, we missed the last train.',
    exampleVi: 'Nói ngắn gọn, chúng mình lỡ chuyến tàu cuối.',
  },
  {
    id: 'break-the-ice',
    phrase: 'break the ice',
    meaning: 'start a conversation in a relaxed way',
    meaningVi: 'phá tan bầu không khí ngượng ngùng',
    example: 'A small joke helped break the ice.',
    exampleVi: 'Một câu đùa nhỏ giúp phá tan không khí ngượng.',
  },
  {
    id: 'in-the-loop',
    phrase: 'keep someone in the loop',
    meaning: 'keep someone informed',
    meaningVi: 'giữ ai đó trong vòng thông tin',
    example: 'Please keep me in the loop about the schedule.',
    exampleVi: 'Hãy cập nhật cho mình về lịch trình nhé.',
  },
  {
    id: 'same-page',
    phrase: 'be on the same page',
    meaning: 'share the same understanding of a plan',
    meaningVi: 'hiểu giống nhau về một kế hoạch',
    example: 'Before we start, let us make sure we are on the same page.',
    exampleVi: 'Trước khi bắt đầu, hãy chắc là chúng ta hiểu giống nhau nhé.',
  },
  {
    id: 'bite-the-bullet',
    phrase: 'bite the bullet',
    meaning: 'accept a difficult thing you have been avoiding',
    meaningVi: 'cắn răng chịu đựng việc khó mà mình vẫn né tránh',
    example: 'I bit the bullet and finally called the client.',
    exampleVi: 'Mình cắn răng và cuối cùng đã gọi cho khách.',
  },
  {
    id: 'ball-in-court',
    phrase: 'the ball is in your court',
    meaning: 'it is your turn to act or decide',
    meaningVi: 'giờ là lượt bạn hành động hoặc quyết định',
    example: 'We sent the offer, so the ball is in their court now.',
    exampleVi: 'Tụi mình đã gửi đề nghị, giờ là lượt họ quyết định.',
  },
  {
    id: 'beat-around-bush',
    phrase: 'beat around the bush',
    meaning: 'avoid saying the important thing directly',
    meaningVi: 'nói vòng vo, né tránh điều quan trọng',
    example: 'Let us not beat around the bush — the deadline slipped.',
    exampleVi: 'Đừng nói vòng vo nữa — hạn chót đã bị trượt.',
  },
];

export function getIdiomOfDay(date: Date): Idiom {
  const start = new Date(date.getFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - start.getTime()) / 86_400_000);
  return IDIOMS[day % IDIOMS.length];
}

export function getPhraseById(id: string): Phrase | undefined {
  return ALL_PHRASES.find((item) => item.id === id);
}
