import type { GameMeta } from '../types';

export const echoVoyagerMeta: GameMeta = {
  id: 'echo-voyager',
  title: 'Echo Voyager',
  tagline: 'Speak English under the midnight stars.',
  description:
    'A cozy voice-first English lounge in the sky. Shadow natural sentences, roleplay branching conversations, chase 60-second reflex prompts, and duel a friend 1v1 over live voice. Collect Resonance, unlock eight world city frequencies, upgrade your Sky Lounge, and watch your voice constellation grow from A2 to C1.',
  category: 'casual',
  tags: ['english', 'speaking', 'voice', 'learn', 'roleplay'],
  accentColor: '#7dd3fc',
  icon: '📡',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Space / 🎙', action: 'Start / stop speaking' },
    { keys: 'L', action: 'Listen to the native model' },
    { keys: 'R', action: 'Replay your own voice' },
    { keys: 'Enter', action: 'Continue to the next line' },
  ],
};
