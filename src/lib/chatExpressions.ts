export interface EmojiCategory {
  id: string;
  icon: string;
  label: string;
  emojis: readonly string[];
}

export type StickerAnim = 'bounce' | 'wiggle' | 'float' | 'pulse' | 'shake' | 'launch';

export interface ChatSticker {
  id: string;
  emoji: string;
  label: string;
  accent: string;
  anim: StickerAnim;
}

export const STICKER_ENVELOPE_PREFIX = '[[ORZ_STK]]';

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: 'funny',
    icon: '😂',
    label: 'Funny',
    emojis: [
      '😂', '🤣', '💀', '🤡', '🫠', '🫣', '🤪', '😈',
      '👻', '🗿', '🧢', '🤨', '🧐', '😏', '😮‍💨', '🤯',
      '🥶', '🥵', '🤢', '🤧', '😴', '🤤', '🤠', '🥸',
    ],
  },
  {
    id: 'vibes',
    icon: '🥹',
    label: 'Moods',
    emojis: [
      '🥹', '🥰', '😍', '🤩', '🥳', '😎', '🤓', '🫡',
      '😤', '😡', '🤬', '😭', '😱', '😳', '🥺', '😬',
      '😇', '🤫', '🤭', '😶‍🌫️', '🫶', '❤️‍🔥', '💔', '✨',
    ],
  },
  {
    id: 'gaming',
    icon: '🎮',
    label: 'Gaming',
    emojis: [
      '🎮', '🏆', '🥇', '🔥', '⚡', '💥', '🎯', '🚀',
      '👑', '💎', '🎲', '🃏', '♟️', '⚔️', '🛡️', '💣',
      '🕹️', '🧠', '💯', '👏', '🙌', '🤝', '👀', '🚩',
    ],
  },
  {
    id: 'critters',
    icon: '🦆',
    label: 'Chaos',
    emojis: [
      '🦆', '🐸', '🐱', '🐶', '🦊', '🐼', '🦄', '🦖',
      '🐙', '🐝', '🦋', '🐧', '🦈', '🦝', '🦥', '🐒',
      '🍕', '🧋', '🍜', '🍔', '🍟', '🍩', '☕', '🎉',
    ],
  },
  {
    id: 'cosmic',
    icon: '🌙',
    label: 'Cosmic',
    emojis: [
      '🌙', '⭐', '🌟', '💫', '☄️', '🌌', '🔮', '🎴',
      '🪐', '🛸', '🌠', '☀️', '🌈', '❄️', '🌊', '🌸',
      '🍀', '🍄', '🦋', '💎', '🕯️', '🔔', '🎵', '🎶',
    ],
  },
];

export const CHAT_STICKERS: readonly ChatSticker[] = [
  { id: 'gg', emoji: '🏆', label: 'GG EZ!', accent: '#fbbf24', anim: 'bounce' },
  { id: 'clutch', emoji: '🔥', label: 'CLUTCH!', accent: '#fb923c', anim: 'wiggle' },
  { id: 'rip', emoji: '💀', label: 'R.I.P', accent: '#94a3b8', anim: 'shake' },
  { id: 'sus', emoji: '👀', label: 'SUS...', accent: '#38bdf8', anim: 'wiggle' },
  { id: 'clown', emoji: '🤡', label: 'CLOWN', accent: '#f43f5e', anim: 'bounce' },
  { id: 'brain', emoji: '🧠', label: '200 IQ', accent: '#e879f9', anim: 'pulse' },
  { id: 'melt', emoji: '🫠', label: 'MELTING', accent: '#facc15', anim: 'float' },
  { id: 'bonk', emoji: '🔨', label: 'BONK!', accent: '#f97316', anim: 'shake' },
  { id: 'letsgo', emoji: '🚀', label: "LET'S GO", accent: '#60a5fa', anim: 'launch' },
  { id: 'hehe', emoji: '😈', label: 'HEHE', accent: '#a855f7', anim: 'wiggle' },
  { id: 'quack', emoji: '🦆', label: 'QUACK!', accent: '#34d399', anim: 'bounce' },
  { id: 'vibe', emoji: '🧋', label: 'CHILL', accent: '#f59e0b', anim: 'float' },
  { id: 'mindblown', emoji: '🤯', label: 'NO WAY!', accent: '#fb7185', anim: 'shake' },
  { id: 'love', emoji: '🫶', label: 'AWWW', accent: '#ec4899', anim: 'pulse' },
  { id: 'cap', emoji: '🧢', label: 'CAP!', accent: '#3b82f6', anim: 'wiggle' },
  { id: 'fate', emoji: '🔮', label: 'DESTINY', accent: '#c084fc', anim: 'float' },
];

const STICKER_BY_ID = new Map<string, ChatSticker>(
  CHAT_STICKERS.map((sticker) => [sticker.id, sticker]),
);

export function encodeStickerMessage(stickerId: string): string {
  return `${STICKER_ENVELOPE_PREFIX}${JSON.stringify({ id: stickerId })}`;
}

export function parseStickerMessage(body: string): ChatSticker | null {
  if (!body.startsWith(STICKER_ENVELOPE_PREFIX)) return null;
  try {
    const parsed = JSON.parse(body.slice(STICKER_ENVELOPE_PREFIX.length)) as { id?: unknown };
    if (typeof parsed?.id !== 'string') return null;
    return STICKER_BY_ID.get(parsed.id) ?? null;
  } catch {
    return null;
  }
}

const JUMBO_EMOJI_RE =
  /^(?:(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*|\p{Regional_Indicator}{2})\s*){1,3}$/u;

/** True when a message consists purely of 1–3 emojis (so it renders extra-large in chat). */
export function isJumboEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 36) return false;
  return JUMBO_EMOJI_RE.test(trimmed);
}
