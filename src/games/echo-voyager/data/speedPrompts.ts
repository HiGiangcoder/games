import type { SpeedPrompt } from '../engine/types';

const QUICK: SpeedPrompt[] = [
  {
    id: 'quick-bag',
    type: 'quick',
    prompt: 'Name two things you always carry in your bag!',
    promptTranslation: 'Kể tên hai thứ bạn luôn mang trong túi!',
    keywords: ['phone', 'keys', 'wallet', 'laptop', 'water', 'book', 'charger', 'earphones', 'headphones', 'umbrella'],
    minWords: 4,
    example: 'I always carry my phone and a power bank.',
  },
  {
    id: 'quick-morning',
    type: 'quick',
    prompt: 'What is the first thing you do after waking up?',
    promptTranslation: 'Việc đầu tiên bạn làm sau khi thức dậy là gì?',
    keywords: ['wake', 'water', 'coffee', 'phone', 'shower', 'stretch', 'breakfast', 'alarm', 'brush', 'tea'],
    minWords: 4,
    example: 'I usually drink a glass of water and check my phone.',
  },
  {
    id: 'quick-food',
    type: 'quick',
    prompt: 'Describe your favourite comfort food in one sentence.',
    promptTranslation: 'Mô tả món ăn yêu thích của bạn trong một câu.',
    keywords: ['noodles', 'rice', 'soup', 'pizza', 'bread', 'coffee', 'tea', 'sweet', 'hot', 'warm', 'delicious'],
    minWords: 5,
    example: 'A hot bowl of noodle soup makes me feel at home.',
  },
  {
    id: 'quick-place',
    type: 'quick',
    prompt: 'Name a place in your city you would show a visitor.',
    promptTranslation: 'Kể một nơi ở thành phố bạn sẽ dẫn khách đến.',
    keywords: ['park', 'market', 'museum', 'river', 'cafe', 'beach', 'bridge', 'temple', 'lake', 'street'],
    minWords: 4,
    example: 'I would take them to the night market by the river.',
  },
  {
    id: 'quick-weekend',
    type: 'quick',
    prompt: 'What did you do last weekend? Tell me in one line.',
    promptTranslation: 'Cuối tuần trước bạn làm gì? Kể trong một câu.',
    keywords: ['went', 'stayed', 'watched', 'played', 'cooked', 'met', 'visited', 'worked', 'slept', 'walked'],
    minWords: 4,
    example: 'I stayed home, cooked pasta and watched a movie.',
  },
  {
    id: 'quick-learn',
    type: 'quick',
    prompt: 'What skill would you love to learn this year?',
    promptTranslation: 'Kỹ năng nào bạn muốn học trong năm nay?',
    keywords: ['english', 'guitar', 'coding', 'cook', 'draw', 'dance', 'swim', 'design', 'speak', 'write'],
    minWords: 4,
    example: 'I would love to learn how to play the guitar.',
  },
  {
    id: 'quick-advice',
    type: 'quick',
    prompt: 'Give one piece of advice to someone learning English.',
    promptTranslation: 'Đưa một lời khuyên cho người đang học tiếng Anh.',
    keywords: ['speak', 'daily', 'listen', 'practice', 'mistake', 'brave', 'slow', 'every', 'shadow', 'repeat'],
    minWords: 5,
    example: 'Speak a little every day and do not fear mistakes.',
  },
  {
    id: 'quick-music',
    type: 'quick',
    prompt: 'What kind of music do you listen to while working?',
    promptTranslation: 'Bạn nghe loại nhạc nào khi làm việc?',
    keywords: ['lofi', 'jazz', 'pop', 'rock', 'classical', 'piano', 'instrumental', 'quiet', 'ambient', 'kpop'],
    minWords: 4,
    example: 'I listen to quiet lo-fi piano while I work.',
  },
];

const OPPOSITE: SpeedPrompt[] = [
  {
    id: 'opposite-hot',
    type: 'opposite',
    prompt: "It's boiling hot today!",
    promptTranslation: 'Hôm nay nóng chảy mỡ!',
    target: "It's freezing cold today!",
    keywords: ['freezing', 'cold'],
    minWords: 3,
    example: "It's freezing cold today!",
  },
  {
    id: 'opposite-expensive',
    type: 'opposite',
    prompt: 'This restaurant is way too expensive.',
    promptTranslation: 'Nhà hàng này đắt quá.',
    target: 'This restaurant is really cheap and affordable.',
    keywords: ['cheap', 'affordable'],
    minWords: 3,
    example: 'This restaurant is really cheap and affordable.',
  },
  {
    id: 'opposite-early',
    type: 'opposite',
    prompt: 'The meeting starts very early tomorrow.',
    promptTranslation: 'Cuộc họp bắt đầu rất sớm vào ngày mai.',
    target: 'The meeting starts quite late tomorrow.',
    keywords: ['late'],
    minWords: 3,
    example: 'The meeting starts quite late tomorrow.',
  },
  {
    id: 'opposite-loud',
    type: 'opposite',
    prompt: 'The music in this cafe is too loud.',
    promptTranslation: 'Nhạc trong quán cà phê này quá to.',
    target: 'The music in this cafe is lovely and quiet.',
    keywords: ['quiet', 'soft'],
    minWords: 3,
    example: 'The music in this cafe is lovely and quiet.',
  },
  {
    id: 'opposite-easy',
    type: 'opposite',
    prompt: 'This exercise is incredibly easy.',
    promptTranslation: 'Bài tập này dễ một cách khó tin.',
    target: 'This exercise is surprisingly difficult.',
    keywords: ['difficult', 'hard', 'tough'],
    minWords: 3,
    example: 'This exercise is surprisingly difficult.',
  },
  {
    id: 'opposite-love',
    type: 'opposite',
    prompt: 'I absolutely love waking up at five in the morning.',
    promptTranslation: 'Mình cực kỳ thích dậy lúc 5 giờ sáng.',
    target: 'I really hate waking up at five in the morning.',
    keywords: ['hate', 'dislike'],
    minWords: 3,
    example: 'I really hate waking up at five in the morning.',
  },
  {
    id: 'opposite-crowded',
    type: 'opposite',
    prompt: 'The beach was completely crowded yesterday.',
    promptTranslation: 'Bãi biển hôm qua đông nghịt.',
    target: 'The beach was completely empty yesterday.',
    keywords: ['empty', 'quiet', 'deserted'],
    minWords: 3,
    example: 'The beach was completely empty yesterday.',
  },
  {
    id: 'opposite-fast',
    type: 'opposite',
    prompt: 'The train is moving incredibly fast.',
    promptTranslation: 'Tàu đang chạy cực nhanh.',
    target: 'The train is moving incredibly slowly.',
    keywords: ['slowly', 'slow'],
    minWords: 3,
    example: 'The train is moving incredibly slowly.',
  },
];

const FINISH: SpeedPrompt[] = [
  {
    id: 'finish-weekend',
    type: 'finish',
    prompt: 'If I had a free weekend, I would...',
    promptTranslation: 'Nếu mình có một cuối tuần rảnh, mình sẽ...',
    keywords: ['go', 'travel', 'sleep', 'read', 'watch', 'visit', 'cook', 'play', 'meet', 'learn'],
    minWords: 5,
    example: 'If I had a free weekend, I would travel to the mountains.',
  },
  {
    id: 'finish-learning',
    type: 'finish',
    prompt: 'The best way to learn a language is...',
    promptTranslation: 'Cách tốt nhất để học một ngôn ngữ là...',
    keywords: ['speak', 'practice', 'listen', 'daily', 'immerse', 'mistake', 'use', 'talk'],
    minWords: 5,
    example: 'The best way to learn a language is to speak it every day.',
  },
  {
    id: 'finish-tomorrow',
    type: 'finish',
    prompt: 'Tomorrow I am going to...',
    promptTranslation: 'Ngày mai mình sẽ...',
    keywords: ['go', 'meet', 'work', 'study', 'clean', 'call', 'visit', 'start', 'finish'],
    minWords: 4,
    example: 'Tomorrow I am going to meet a friend for coffee.',
  },
  {
    id: 'finish-cafe',
    type: 'finish',
    prompt: 'My ideal cafe would have...',
    promptTranslation: 'Quán cà phê lý tưởng của mình sẽ có...',
    keywords: ['quiet', 'music', 'coffee', 'wifi', 'view', 'seat', 'plants', 'light', 'cake'],
    minWords: 4,
    example: 'My ideal cafe would have quiet music and soft window seats.',
  },
  {
    id: 'finish-technology',
    type: 'finish',
    prompt: 'One technology I could not live without is...',
    promptTranslation: 'Một công nghệ mình không thể sống thiếu là...',
    keywords: ['phone', 'internet', 'laptop', 'music', 'camera', 'chat', 'map', 'app'],
    minWords: 4,
    example: 'One technology I could not live without is my phone.',
  },
  {
    id: 'finish-dream',
    type: 'finish',
    prompt: 'In five years, I hope I will...',
    promptTranslation: 'Trong năm năm nữa, mình hy vọng mình sẽ...',
    keywords: ['work', 'travel', 'speak', 'live', 'study', 'start', 'become', 'build', 'help'],
    minWords: 5,
    example: 'In five years, I hope I will speak English with confidence.',
  },
  {
    id: 'finish-cook',
    type: 'finish',
    prompt: 'The dish I can cook best is...',
    promptTranslation: 'Món mình nấu giỏi nhất là...',
    keywords: ['rice', 'noodles', 'soup', 'egg', 'chicken', 'pasta', 'salad', 'fish', 'cake'],
    minWords: 4,
    example: 'The dish I can cook best is garlic noodles with egg.',
  },
  {
    id: 'finish-friend',
    type: 'finish',
    prompt: 'A good friend is someone who...',
    promptTranslation: 'Một người bạn tốt là người...',
    keywords: ['listen', 'help', 'honest', 'kind', 'laugh', 'support', 'stay', 'understand'],
    minWords: 5,
    example: 'A good friend is someone who listens without judging you.',
  },
];

const TONGUE: SpeedPrompt[] = [
  {
    id: 'speed-tt-seashells',
    type: 'tongue',
    prompt: 'She sells seashells by the seashore.',
    promptTranslation: 'Cô ấy bán vỏ sò bên bờ biển.',
    target: 'She sells seashells by the seashore.',
    keywords: ['seashells', 'seashore'],
    minWords: 6,
    bonus: true,
    example: 'Say it twice for the bonus.',
  },
  {
    id: 'speed-tt-lorry',
    type: 'tongue',
    prompt: 'Red lorry, yellow lorry.',
    promptTranslation: 'Xe tải đỏ, xe tải vàng.',
    target: 'Red lorry, yellow lorry.',
    keywords: ['lorry', 'yellow'],
    minWords: 4,
    bonus: true,
  },
  {
    id: 'speed-tt-wood',
    type: 'tongue',
    prompt: 'How much wood would a woodchuck chuck?',
    promptTranslation: 'Con woodchuck sẽ ném bao nhiêu gỗ?',
    target: 'How much wood would a woodchuck chuck?',
    keywords: ['wood', 'woodchuck', 'chuck'],
    minWords: 7,
    bonus: true,
  },
  {
    id: 'speed-tt-peter',
    type: 'tongue',
    prompt: 'Peter Piper picked a peck of pickled peppers.',
    promptTranslation: 'Peter Piper nhặt một đấu ớt ngâm.',
    target: 'Peter Piper picked a peck of pickled peppers.',
    keywords: ['peter', 'piper', 'peppers'],
    minWords: 7,
    bonus: true,
  },
  {
    id: 'speed-tt-york',
    type: 'tongue',
    prompt: 'Unique New York, you know you need unique New York.',
    promptTranslation: 'New York độc đáo, bạn biết bạn cần New York độc đáo.',
    target: 'Unique New York, you know you need unique New York.',
    keywords: ['unique', 'york'],
    minWords: 8,
    bonus: true,
  },
];

export const SPEED_PROMPTS: SpeedPrompt[] = [...QUICK, ...OPPOSITE, ...FINISH, ...TONGUE];

export function getSpeedPromptById(id: string): SpeedPrompt | undefined {
  return SPEED_PROMPTS.find((prompt) => prompt.id === id);
}

export function buildSpeedDeck(seed = Date.now()): SpeedPrompt[] {
  const pool = [...SPEED_PROMPTS];
  // Deterministic-ish shuffle so each 60-second run feels fresh but fair.
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.abs((Math.imul(seed ^ (i + 1), 2654435761) >>> 0) % (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  // Guarantee a tongue-twister bonus appears in the first six prompts.
  const tongueIndex = pool.findIndex((p) => p.type === 'tongue');
  if (tongueIndex > 5) {
    const tmp = pool[3];
    pool[3] = pool[tongueIndex];
    pool[tongueIndex] = tmp;
  }
  return pool;
}
