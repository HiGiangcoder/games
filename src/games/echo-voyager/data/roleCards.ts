import type { CoopScenario } from '../engine/types';

export const COOP_SCENARIOS: CoopScenario[] = [
  {
    id: 'coop-interview',
    title: 'Interviewer & Candidate',
    icon: '💼',
    durationSec: 180,
    roles: [
      {
        id: 'interviewer',
        title: 'Interviewer',
        situation: 'You are hiring a junior developer. Make the candidate feel welcome, then dig into one project.',
        objectives: [
          'Ask a warm opening question.',
          'Probe one real example, not a general answer.',
          'Explain the next step before you finish.',
        ],
        phrases: [
          'Could you walk me through...',
          'What was the hardest trade-off?',
          'That is a strong answer.',
          'How would you approach...',
          'We will get back to you by...',
        ],
        partnerTitle: 'Candidate',
      },
      {
        id: 'candidate',
        title: 'Candidate',
        situation: 'You are interviewing for a junior developer role. Be clear, specific and curious.',
        objectives: [
          'Introduce yourself in two sentences.',
          'Give one concrete project example with a result.',
          'Ask one thoughtful question at the end.',
        ],
        phrases: [
          "I'm a developer who...",
          'In my last project, I...',
          'The biggest challenge was...',
          'I would probably start by...',
          'Could you tell me more about...',
        ],
        partnerTitle: 'Interviewer',
      },
    ],
  },
  {
    id: 'coop-barista',
    title: 'Barista & Customer',
    icon: '☕',
    durationSec: 180,
    roles: [
      {
        id: 'barista',
        title: 'Barista',
        situation: 'A busy morning. Serve quickly, recommend one item, and recover from a small mistake.',
        objectives: [
          'Greet and take the order.',
          'Recommend one drink or snack.',
          'Fix one small mistake politely.',
        ],
        phrases: [
          'What can I get started for you?',
          'Would you like that to stay or to go?',
          'I would recommend...',
          'I am so sorry about that.',
          'Let me remake it right away.',
        ],
        partnerTitle: 'Customer',
      },
      {
        id: 'customer',
        title: 'Customer',
        situation: 'You want a drink, a quiet seat, and maybe a snack. Be friendly but specific.',
        objectives: [
          'Order with a polite request.',
          'Ask for a recommendation or a seat.',
          'React naturally to one mistake.',
        ],
        phrases: [
          'Could I get...',
          'What would you recommend?',
          'Is there a seat by the window?',
          'That is not quite what I ordered.',
          'No worries, thanks for fixing it.',
        ],
        partnerTitle: 'Barista',
      },
    ],
  },
  {
    id: 'coop-travel',
    title: 'Travel Agent & Tourist',
    icon: '✈️',
    durationSec: 180,
    roles: [
      {
        id: 'agent',
        title: 'Travel Agent',
        situation: 'A tourist has three days and a flexible budget. Build a plan with one clear compromise.',
        objectives: [
          'Ask about priorities and budget.',
          'Offer two options with a trade-off.',
          'Confirm the final plan clearly.',
        ],
        phrases: [
          'What matters most to you?',
          'You could either... or...',
          'The trade-off is...',
          'I would suggest...',
          'So, just to confirm...',
        ],
        partnerTitle: 'Tourist',
      },
      {
        id: 'tourist',
        title: 'Tourist',
        situation: 'You have three days, love food, and hate early mornings. Ask useful questions.',
        objectives: [
          'Explain your priorities.',
          'Ask about time and cost.',
          'Agree or negotiate one change.',
        ],
        phrases: [
          'I am mostly interested in...',
          'How long does that take?',
          'Is that within my budget?',
          'Could we do that later in the day?',
          'That sounds perfect.',
        ],
        partnerTitle: 'Travel Agent',
      },
    ],
  },
  {
    id: 'coop-friends',
    title: 'Two Friends Catching Up',
    icon: '🫶',
    durationSec: 180,
    roles: [
      {
        id: 'friend-a',
        title: 'Friend A',
        situation: 'You have not seen your friend for a month. Share one update and invite them somewhere.',
        objectives: [
          'Share one real update.',
          'Ask a follow-up question.',
          'Make a low-pressure invitation.',
        ],
        phrases: [
          'You will not believe...',
          'How is everything with...',
          'We should catch up properly.',
          'No pressure, but...',
          'Let me know what works.',
        ],
        partnerTitle: 'Friend B',
      },
      {
        id: 'friend-b',
        title: 'Friend B',
        situation: 'You are happy to see them but a bit tired. Be honest and warm about your week.',
        objectives: [
          'React to their update.',
          'Share one honest feeling.',
          'Accept, decline or adjust the plan.',
        ],
        phrases: [
          'That is amazing!',
          'Honestly, this week has been...',
          'I would love to, but...',
          'Could we do it another day?',
          'Count me in.',
        ],
        partnerTitle: 'Friend A',
      },
    ],
  },
];

export function getCoopScenario(id: string): CoopScenario {
  return COOP_SCENARIOS.find((scenario) => scenario.id === id) ?? COOP_SCENARIOS[0];
}
