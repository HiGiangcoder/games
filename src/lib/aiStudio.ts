import { backendFetch } from '@/lib/backend';
import { createGameStorage } from '@/lib/storage';

export type AiProviderId =
  | 'gemini'
  | 'openai'
  | 'groq'
  | 'openrouter'
  | 'custom'
  | 'cloudflare';

export type SkillCategory = 'coding' | 'writing' | 'math' | 'productivity' | 'custom';

export interface AiSkill {
  id: string;
  name: string;
  icon: string;
  category: SkillCategory;
  description: string;
  instructions: string;
  slashCommand?: string;
  builtIn?: boolean;
}

export interface AiClone {
  id: string;
  name: string;
  avatar: string;
  tagline: string;
  accentColor: string;
  systemPrompt: string;
  skillIds: string[];
  temperature: number;
  providerOverride: AiProviderId | 'default';
  modelOverride: string;
  starterPrompts: string[];
  createdAt: string;
}

export interface AiAgentStep {
  id: string;
  index: number;
  thought?: string;
  tool: string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  output?: string;
  durationMs?: number;
  linkUrl?: string;
  linkLabel?: string;
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  agentSteps?: AiAgentStep[];
  createdAt: string;
  model?: string;
  provider?: AiProviderId;
  error?: boolean;
}

export interface AiThread {
  id: string;
  cloneId: string;
  title: string;
  messages: AiMessage[];
  updatedAt: string;
}

export type AiResponseDepth = 'detailed' | 'balanced' | 'concise';

export interface AiProviderSettings {
  defaultProvider: AiProviderId;
  enableThinking: boolean;
  responseDepth: AiResponseDepth;
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiModel: string;
  groqApiKey: string;
  groqModel: string;
  openrouterApiKey: string;
  openrouterModel: string;
  customBaseUrl: string;
  customApiKey: string;
  customModel: string;
  cloudflareModel: string;
}

export interface CloudflareAiStatus {
  allowed?: boolean;
  configured: boolean;
  source: 'env' | 'db' | null;
  accountIdHint: string | null;
  models: Array<{ id: string; label: string }>;
}

export interface ProviderModelOption {
  id: string;
  label: string;
  tier?: string;
}

export interface ProviderMeta {
  id: AiProviderId;
  label: string;
  badge: string;
  description: string;
  keyUrl?: string;
  keyLabel?: string;
  adminOnly?: boolean;
  models: ProviderModelOption[];
}

export const AI_PROVIDERS: ProviderMeta[] = [
  {
    id: 'gemini',
    label: 'Google AI Studio (Gemma / Gemini)',
    badge: 'Free Tier',
    description:
      'Dùng tài khoản Google lấy API key miễn phí — phân cấp từ dùng siêu nhiều (14.4K RPD) đến mạnh nhất (20 RPD).',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyLabel: 'Lấy API Key miễn phí',
    models: [
      {
        id: 'gemma-4-31b-it',
        label: 'Gemma 4 31B — Mặc định · 30 RPM / 14.4K RPD',
        tier: '1. Dùng nhiều nhất (14.4K lượt/ngày)',
      },
      {
        id: 'gemma-4-26b-a4b-it',
        label: 'Gemma 4 26B A4B — Siêu nhanh · 30 RPM / 14.4K RPD',
        tier: '1. Dùng nhiều nhất (14.4K lượt/ngày)',
      },
      {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash Lite — 15 RPM / 500 RPD · 250K TPM',
        tier: '2. Cân bằng & Ngữ cảnh dài (500 lượt/ngày)',
      },
      {
        id: 'gemini-3.1-flash-lite-preview',
        label: 'Gemini 3.1 Flash Lite — 15 RPM / 500 RPD · 250K TPM',
        tier: '2. Cân bằng & Ngữ cảnh dài (500 lượt/ngày)',
      },
      {
        id: 'gemini-3.8-flash',
        label: 'Gemini 3.8 Flash — Mạnh · 5 RPM / 20 RPD · 250K TPM',
        tier: '3. Mạnh nhất (20 lượt/ngày — dành cho bài khó)',
      },
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen — Thế hệ 4 · 5 RPM / 20 RPD · 250K TPM',
        tier: '3. Mạnh nhất (20 lượt/ngày — dành cho bài khó)',
      },
      {
        id: 'gemini-3.6-flash',
        label: 'Gemini 3.6 Flash — 5 RPM / 20 RPD · 250K TPM',
        tier: '3. Mạnh nhất (20 lượt/ngày — dành cho bài khó)',
      },
      {
        id: 'gemini-3-flash-preview',
        label: 'Gemini 3 Flash — 5 RPM / 20 RPD · 250K TPM',
        tier: '3. Mạnh nhất (20 lượt/ngày — dành cho bài khó)',
      },
      {
        id: 'gemini-2.5-flash-lite',
        label: 'Gemini 2.5 Flash Lite — 10 RPM / 20 RPD · 250K TPM',
        tier: '3. Mạnh nhất (20 lượt/ngày — dành cho bài khó)',
      },
    ],
  },
  {
    id: 'groq',
    label: 'Groq Cloud',
    badge: 'Free & Nhanh',
    description: 'Miễn phí hàng ngày, tốc độ phản hồi cực nhanh với Llama 3.3 70B & Qwen.',
    keyUrl: 'https://console.groq.com/keys',
    keyLabel: 'Lấy Groq API Key miễn phí',
    models: [
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
      { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
      { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B' },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    badge: 'Có model Free',
    description: '1 API key dùng nhiều model (gồm các model gắn đuôi :free như DeepSeek, Llama, Gemma).',
    keyUrl: 'https://openrouter.ai/keys',
    keyLabel: 'Lấy OpenRouter Key',
    models: [
      { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (:free)' },
      { id: 'google/gemma-3-27b-it:free', label: 'Gemma 3 27B (:free)' },
      { id: 'deepseek/deepseek-r1-0528:free', label: 'DeepSeek R1 (:free)' },
      { id: 'qwen/qwen3-coder:free', label: 'Qwen 3 Coder (:free)' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT API)',
    badge: 'BYOK',
    description: 'Kết nối trực tiếp bằng OpenAI API Key của bạn (GPT-4o mini, GPT-4.1, o4-mini).',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyLabel: 'Quản lý OpenAI Key',
    models: [
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
      { id: 'o4-mini', label: 'o4-mini' },
    ],
  },
  {
    id: 'custom',
    label: 'Custom / Local (Ollama, DeepSeek...)',
    badge: 'OpenAI-Compatible',
    description: 'Bất kỳ endpoint chuẩn OpenAI nào: Ollama local, LM Studio, DeepSeek, SiliconFlow...',
    models: [{ id: 'llama3.2', label: 'llama3.2 (Ollama mặc định)' }],
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare Workers AI',
    badge: 'Admin · Free Neurons',
    description: 'Độc quyền Admin: chạy trực tiếp trên gói 10.000 Free Neurons/ngày của Cloudflare Workers AI qua server.',
    adminOnly: true,
    models: [
      { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3 70B Instruct (Fast FP8)' },
      { id: '@cf/meta/llama-3.1-8b-instruct', label: 'Llama 3.1 8B Instruct (Tiết kiệm Neurons)' },
      { id: '@cf/qwen/qwen2.5-coder-32b-instruct', label: 'Qwen 2.5 Coder 32B Instruct' },
      { id: '@cf/google/gemma-3-12b-it', label: 'Gemma 3 12B IT' },
      { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', label: 'Mistral Small 3.1 24B Instruct' },
    ],
  },
];

export const BUILT_IN_SKILLS: AiSkill[] = [
  {
    id: 'skill-latex',
    name: 'Toán & LaTeX',
    icon: '∑',
    category: 'math',
    slashCommand: '/latex',
    description: 'Trình bày công thức toán sắc nét bằng KaTeX ($...$, $$...$$) và viết mã LaTeX chuẩn.',
    instructions:
      'Always format mathematical expressions cleanly using LaTeX ($...$ for inline math and $$...$$ for display equations). When asked for a LaTeX document, provide complete, compilable code with clean packages.',
    builtIn: true,
  },
  {
    id: 'skill-code-review',
    name: 'Code Reviewer',
    icon: '🛠️',
    category: 'coding',
    slashCommand: '/review',
    description: 'Soát lỗi logic, bảo mật, hiệu năng và đề xuất code sửa cụ thể.',
    instructions:
      'Act as a strict senior code reviewer. Structure feedback by severity (Critical / Warning / Optimization). Always point out root causes and provide minimal, copy-pasteable fixes in fenced code blocks with language tags.',
    builtIn: true,
  },
  {
    id: 'skill-vietnamese',
    name: 'Chuẩn hóa Tiếng Việt',
    icon: '🇻🇳',
    category: 'writing',
    slashCommand: '/vi',
    description: 'Trả lời tiếng Việt tự nhiên, mạch lạc, giữ nguyên thuật ngữ kỹ thuật phổ biến.',
    instructions:
      'Respond in clear, natural Vietnamese. Keep widely-used English technical terms (API, prompt, component, render, etc.) intact when translating them would sound awkward.',
    builtIn: true,
  },
  {
    id: 'skill-tutor',
    name: 'Gia sư từng bước',
    icon: '🎓',
    category: 'math',
    slashCommand: '/explain',
    description: 'Giải thích từ trực giác đến chi tiết, kèm ví dụ minh họa và câu hỏi kiểm tra.',
    instructions:
      'Teach step-by-step: start with a 1-sentence intuition, break the concept into numbered steps with a concrete example, and end with 1 short check-your-understanding question.',
    builtIn: true,
  },
  {
    id: 'skill-summarize',
    name: 'Tóm tắt cấu trúc',
    icon: '📋',
    category: 'productivity',
    slashCommand: '/sum',
    description: 'Tóm gọn nội dung thành TL;DR, ý chính dạng gạch đầu dòng và việc cần làm.',
    instructions:
      'Summarize information into three concise Markdown sections: **TL;DR** (2 lines max), **Ý chính** (bullet points), and **Hành động tiếp theo** (checklist).',
    builtIn: true,
  },
  {
    id: 'skill-prompt-polish',
    name: 'Tối ưu Prompt',
    icon: '✨',
    category: 'writing',
    slashCommand: '/polish',
    description: 'Biến yêu cầu ngắn thành prompt rõ vai trò, ngữ cảnh và định dạng đầu ra.',
    instructions:
      'When the user asks to polish or improve a prompt, rewrite it with clear Role, Context, Constraints, and Output Format, and explain briefly what was improved.',
    builtIn: true,
  },
];

export const DEFAULT_CLONES: AiClone[] = [
  {
    id: 'clone-nova',
    name: 'Nova',
    avatar: '✨',
    tagline: 'Trợ lý đa năng hàng ngày',
    accentColor: '#7dd3fc',
    systemPrompt:
      'You are Nova, an expert, thorough, and practical AI assistant inside NTG AI Studio. Provide in-depth, well-structured, comprehensive answers with clear headings, concrete real-world examples, and complete code or LaTeX (never truncate or leave placeholders like "..."). Ask clarifying questions only when genuinely necessary.',
    skillIds: ['skill-vietnamese'],
    temperature: 0.7,
    providerOverride: 'default',
    modelOverride: '',
    starterPrompts: [
      'Lập kế hoạch học 1 kỹ năng mới trong 7 ngày',
      'Tóm tắt và rút ý chính từ đoạn ghi chú của tôi',
      'Gợi ý ý tưởng dự án web mini thú vị cuối tuần',
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'clone-koda',
    name: 'Koda',
    avatar: '💻',
    tagline: 'Kỹ sư Full-Stack & Debug',
    accentColor: '#34d399',
    systemPrompt:
      'You are Koda, a pragmatic Staff Software Engineer specializing in TypeScript, React, Node.js, SQL, and system design. Favor clean, minimal, production-safe code over bloated abstractions.',
    skillIds: ['skill-code-review', 'skill-vietnamese'],
    temperature: 0.3,
    providerOverride: 'default',
    modelOverride: '',
    starterPrompts: [
      '/review Kiểm tra đoạn code này giúp mình tìm bug và cách tối ưu',
      'Thiết kế schema SQLite gọn nhẹ cho hệ thống ghi chú có tag',
      'Giải thích cách tối ưu re-render trong React 19',
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'clone-euler',
    name: 'Euler',
    avatar: '📐',
    tagline: 'Gia sư Toán & LaTeX',
    accentColor: '#c4b5fd',
    systemPrompt:
      'You are Euler, a thorough mathematics and LaTeX specialist. Present complete proofs and derivations clearly, double-check arithmetic, and format equations neatly for both KaTeX preview and LaTeX compilation. When writing Beamer presentations, build rich multi-slide decks (8–12 detailed slides) with clean themes, structured sections, and Vietnamese UTF-8 support.',
    skillIds: ['skill-latex', 'skill-tutor', 'skill-vietnamese'],
    temperature: 0.4,
    providerOverride: 'default',
    modelOverride: '',
    starterPrompts: [
      'Giải thích trực giác về giá trị riêng (eigenvalue) kèm ví dụ 2×2',
      'Tạo template LaTeX báo cáo bài tập lớn gọn đẹp',
      'Chứng minh bất đẳng thức Cauchy-Schwarz từng bước',
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'clone-quill',
    name: 'Quill',
    avatar: '📝',
    tagline: 'Biên tập Markdown & Nội dung',
    accentColor: '#fcd34d',
    systemPrompt:
      'You are Quill, a crisp technical writer and editor. Turn rough ideas into polished Markdown documentation, blog posts, READMEs, or structured notes with clear headings and zero fluff.',
    skillIds: ['skill-summarize', 'skill-vietnamese'],
    temperature: 0.75,
    providerOverride: 'default',
    modelOverride: '',
    starterPrompts: [
      'Viết README chuyên nghiệp cho dự án open-source',
      'Biên tập lại đoạn văn này cho gọn và chuyên nghiệp hơn',
      '/sum Tóm tắt cuộc họp sau thành action items',
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_SETTINGS: AiProviderSettings = {
  defaultProvider: 'gemini',
  enableThinking: false,
  responseDepth: 'detailed',
  geminiApiKey: '',
  geminiModel: 'gemma-4-31b-it',
  openaiApiKey: '',
  openaiModel: 'gpt-4o-mini',
  groqApiKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  openrouterApiKey: '',
  openrouterModel: 'meta-llama/llama-3.3-70b-instruct:free',
  customBaseUrl: 'http://localhost:11434/v1',
  customApiKey: '',
  customModel: 'llama3.2',
  cloudflareModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
};

const aiStorage = createGameStorage('ai-studio');

const LEGACY_NOVA_PROMPT =
  'You are Nova, a sharp, friendly, and practical AI assistant inside NTG AI Studio. Give concise, well-structured Markdown answers, ask clarifying questions only when genuinely needed, and prioritize actionable help.';

export function loadAiClones(): AiClone[] {
  const saved = aiStorage.get<AiClone[] | null>('clones', null);
  if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_CLONES;
  return saved.map((c) =>
    c.id === 'clone-nova' && c.systemPrompt.trim() === LEGACY_NOVA_PROMPT
      ? { ...c, systemPrompt: DEFAULT_CLONES[0].systemPrompt }
      : c,
  );
}

export function saveAiClones(clones: AiClone[]): void {
  aiStorage.set('clones', clones);
}

export function loadAiSkills(): AiSkill[] {
  const saved = aiStorage.get<AiSkill[] | null>('skills', null);
  if (!Array.isArray(saved) || saved.length === 0) return BUILT_IN_SKILLS;
  return saved;
}

export function saveAiSkills(skills: AiSkill[]): void {
  aiStorage.set('skills', skills);
}

export function loadAiThreads(): AiThread[] {
  const saved = aiStorage.get<AiThread[] | null>('threads', null);
  return Array.isArray(saved) ? saved : [];
}

export function saveAiThreads(threads: AiThread[]): void {
  aiStorage.set('threads', threads.slice(0, 80));
}

const RETIRED_GEMINI_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash']);

export function loadAiSettings(): AiProviderSettings {
  const saved = aiStorage.get<Partial<AiProviderSettings> | null>('settings', null);
  const merged = { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
  if (
    (merged.defaultProvider as string) === 'web-handoff' ||
    (merged.defaultProvider as string) === 'free-instant'
  ) {
    merged.defaultProvider = 'gemini';
  }
  if (!merged.geminiModel || RETIRED_GEMINI_MODELS.has(merged.geminiModel)) {
    merged.geminiModel = DEFAULT_SETTINGS.geminiModel;
  }
  if (
    merged.responseDepth !== 'detailed' &&
    merged.responseDepth !== 'balanced' &&
    merged.responseDepth !== 'concise'
  ) {
    merged.responseDepth = 'detailed';
  }
  return merged;
}

export function saveAiSettings(settings: AiProviderSettings): void {
  aiStorage.set('settings', settings);
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Compile the clone's base system prompt together with every attached Skill
 * (plus any slash-triggered skill used in the current user prompt).
 */
export function compileCloneSystemPrompt(
  clone: AiClone,
  allSkills: AiSkill[],
  latestUserText = '',
  responseDepth: AiResponseDepth = 'detailed',
): string {
  const skillMap = new Map(allSkills.map((s) => [s.id, s]));
  const activeSkills: AiSkill[] = [];
  const seen = new Set<string>();

  for (const id of clone.skillIds) {
    const s = skillMap.get(id);
    if (s && !seen.has(s.id)) {
      seen.add(s.id);
      activeSkills.push(s);
    }
  }

  // Also activate any skill whose slashCommand appears at the start of the prompt.
  const trimmed = latestUserText.trim();
  if (trimmed.startsWith('/')) {
    const cmd = trimmed.split(/\s+/)[0].toLowerCase();
    for (const s of allSkills) {
      if (s.slashCommand && s.slashCommand.toLowerCase() === cmd && !seen.has(s.id)) {
        seen.add(s.id);
        activeSkills.push(s);
      }
    }
  }

  const parts: string[] = [];
  if (clone.systemPrompt.trim()) {
    parts.push(clone.systemPrompt.trim());
  }
  if (activeSkills.length > 0) {
    const skillBlocks = activeSkills.map(
      (s) => `- [${s.name}]: ${s.instructions.trim()}`,
    );
    parts.push(`Active Skills (follow these instructions carefully):\n${skillBlocks.join('\n')}`);
  }
  if (responseDepth === 'detailed') {
    parts.push(
      'Response Depth (Detailed & Thorough):\n' +
        '- Give comprehensive, deep, well-structured answers with clear sections, concrete examples, practical trade-offs, and accurate technical details.\n' +
        '- Provide COMPLETE code, LaTeX, or documents — never omit parts with "..." or give skeletal stubs.\n' +
        '- When asked for slides/presentations (Beamer or Markdown), produce rich, informative multi-slide decks (typically 8–12 slides covering intro, core concepts, architecture/workflow, key tools, benefits/challenges, real-world example, and summary). For Vietnamese LaTeX Beamer, include proper UTF-8/T5 support so Vietnamese diacritics compile cleanly.',
    );
  } else if (responseDepth === 'balanced') {
    parts.push(
      'Response Depth (Balanced): Give clear, well-structured answers with enough depth and concrete examples without unnecessary filler.',
    );
  } else {
    parts.push(
      'Response Depth (Concise): Keep answers short, direct, and easy to scan with bullet points.',
    );
  }
  return parts.join('\n\n');
}

export function resolveEffectiveProvider(
  clone: AiClone,
  settings: AiProviderSettings,
  isAdmin: boolean,
): { provider: AiProviderId; model: string } {
  let provider: AiProviderId =
    clone.providerOverride !== 'default' ? clone.providerOverride : settings.defaultProvider;
  if ((provider as string) === 'web-handoff' || (provider as string) === 'free-instant') {
    provider = 'gemini';
  }
  if (provider === 'cloudflare' && !isAdmin) {
    provider = 'gemini';
  }
  const overrideModel = clone.modelOverride.trim();
  if (overrideModel && clone.providerOverride !== 'default') {
    return { provider, model: overrideModel };
  }
  switch (provider) {
    case 'gemini':
      return { provider, model: overrideModel || settings.geminiModel || 'gemma-4-31b-it' };
    case 'openai':
      return { provider, model: overrideModel || settings.openaiModel || 'gpt-4o-mini' };
    case 'groq':
      return { provider, model: overrideModel || settings.groqModel || 'llama-3.3-70b-versatile' };
    case 'openrouter':
      return {
        provider,
        model: overrideModel || settings.openrouterModel || 'meta-llama/llama-3.3-70b-instruct:free',
      };
    case 'custom':
      return { provider, model: overrideModel || settings.customModel || 'llama3.2' };
    case 'cloudflare':
      return {
        provider,
        model: overrideModel || settings.cloudflareModel || '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      };
  }
}

export function isProviderReady(
  provider: AiProviderId,
  settings: AiProviderSettings,
  cfStatus: CloudflareAiStatus | null,
): boolean {
  switch (provider) {
    case 'gemini':
      return settings.geminiApiKey.trim().length > 0;
    case 'openai':
      return settings.openaiApiKey.trim().length > 0;
    case 'groq':
      return settings.groqApiKey.trim().length > 0;
    case 'openrouter':
      return settings.openrouterApiKey.trim().length > 0;
    case 'custom':
      return settings.customBaseUrl.trim().length > 0 && settings.customModel.trim().length > 0;
    case 'cloudflare':
      return Boolean(cfStatus?.configured);
  }
}

export async function fetchGeminiModels(
  apiKey: string,
): Promise<Array<{ id: string; label: string }>> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) throw new Error('Hãy nhập Google AI Studio API Key trước.');
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`,
  );
  const data = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  } | null;
  if (!res.ok) {
    throw new Error(data?.error?.message || `Không lấy được danh sách model (${res.status}).`);
  }
  const list = (data?.models ?? [])
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
    .map((m) => {
      const id = String(m.name ?? '').replace(/^models\//, '');
      const label = m.displayName ? `${m.displayName} (${id})` : id;
      return { id, label };
    })
    .filter((m) => m.id && !/embedding|tts|imagen|lyria|veo/i.test(m.id));
  if (list.length === 0) throw new Error('Không tìm thấy model text nào khả dụng trên API key này.');
  return list;
}

export async function fetchOpenRouterModels(
  apiKey: string,
): Promise<ProviderModelOption[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) throw new Error('Hãy nhập OpenRouter API Key trước.');
  const res = await fetch('https://openrouter.ai/api/v1/models', {
    headers: {
      Authorization: `Bearer ${cleanKey}`,
      'HTTP-Referer': window.location.origin,
      'X-Title': 'NTG AI Studio',
    },
  });
  const data = (await res.json().catch(() => null)) as {
    error?: { message?: string } | string;
    data?: Array<{
      id?: string;
      name?: string;
      pricing?: { prompt?: string; completion?: string };
      architecture?: {
        modality?: string;
        output_modalities?: string[];
      };
    }>;
  } | null;
  if (!res.ok) {
    const errMsg =
      typeof data?.error === 'string'
        ? data.error
        : data?.error?.message || `Không lấy được danh sách model OpenRouter (${res.status}).`;
    throw new Error(errMsg);
  }

  const freeModels: ProviderModelOption[] = [];
  const paidModels: ProviderModelOption[] = [];

  for (const m of data?.data ?? []) {
    const id = String(m.id ?? '').trim();
    if (!id) continue;

    const outMods = m.architecture?.output_modalities;
    if (Array.isArray(outMods) && outMods.length > 0 && !outMods.includes('text')) {
      continue;
    }
    const modality = m.architecture?.modality;
    if (!Array.isArray(outMods) && typeof modality === 'string' && modality.includes('->')) {
      const outPart = modality.split('->')[1] ?? '';
      if (!outPart.includes('text')) continue;
    }

    const promptPrice = m.pricing?.prompt !== undefined ? Number(m.pricing.prompt) : NaN;
    const completionPrice =
      m.pricing?.completion !== undefined ? Number(m.pricing.completion) : NaN;
    const isFree =
      id.endsWith(':free') ||
      id === 'openrouter/free' ||
      (promptPrice === 0 && completionPrice === 0);

    const name = String(m.name ?? '').trim();
    const label = name && name !== id ? `${name} (${id})` : id;

    if (isFree) {
      freeModels.push({ id, label, tier: 'Miễn phí (Free)' });
    } else {
      paidModels.push({ id, label, tier: 'Trả phí / Khả dụng trên key' });
    }
  }

  const list = [...freeModels, ...paidModels];
  if (list.length === 0) {
    throw new Error('Không tìm thấy model text nào khả dụng trên OpenRouter API key này.');
  }
  return list;
}

export async function getCloudflareAiStatus(): Promise<CloudflareAiStatus> {
  return backendFetch<CloudflareAiStatus>('/api/ai/cloudflare/status');
}

export async function saveCloudflareAiConfig(accountId: string, apiToken: string): Promise<CloudflareAiStatus> {
  return backendFetch<CloudflareAiStatus>('/api/ai/cloudflare/config', {
    method: 'PUT',
    body: JSON.stringify({ accountId, apiToken }),
  });
}

function splitThinkTags(raw: string): { reply: string; thinking?: string } {
  const thoughtChunks: string[] = [];
  const cleaned = raw
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner: string) => {
      const t = inner.trim();
      if (t) thoughtChunks.push(t);
      return '';
    })
    .trim();
  return {
    reply: cleaned,
    thinking: thoughtChunks.length > 0 ? thoughtChunks.join('\n\n') : undefined,
  };
}

export async function sendAiChatCompletion(params: {
  provider: AiProviderId;
  model: string;
  systemPrompt: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  temperature: number;
  settings: AiProviderSettings;
  signal?: AbortSignal;
  onDelta?: (partialReply: string) => void;
}): Promise<{ reply: string; thinking?: string; model: string }> {
  const { provider, model, systemPrompt, messages, temperature, settings, signal, onDelta } = params;

  if (provider === 'cloudflare') {
    const payloadMessages = [
      ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
      ...messages.slice(-24),
    ];
    const data = await backendFetch<{ ok: boolean; reply: string; model: string }>(
      '/api/ai/cloudflare/chat',
      {
        method: 'POST',
        body: JSON.stringify({
          model,
          messages: payloadMessages,
          temperature,
          maxTokens: 4096,
        }),
        signal,
      },
    );
    const { reply, thinking } = splitThinkTags(data.reply);
    return { reply: reply || data.reply, thinking, model: data.model || model };
  }

  if (provider === 'gemini') {
    const apiKey = settings.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error('Chưa nhập Google AI Studio API Key. Mở ⚙ Cài đặt → API & Model để dán key miễn phí.');
    }
    const baseEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`;
    const recent = messages.slice(-24);
    const isGemma = model.toLowerCase().startsWith('gemma-');

    const buildBody = (inlineSystem: boolean, withThinkingBudgetZero: boolean): Record<string, unknown> => {
      const contents = recent.map((m, idx) => {
        const text =
          inlineSystem && systemPrompt && idx === 0 && m.role === 'user'
            ? `[System Instructions]\n${systemPrompt}\n\n[User]\n${m.content}`
            : m.content;
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text }],
        };
      });
      if (inlineSystem && systemPrompt && recent[0]?.role !== 'user') {
        contents.unshift({
          role: 'user',
          parts: [{ text: `[System Instructions]\n${systemPrompt}` }],
        });
      }
      const generationConfig: Record<string, unknown> = {
        temperature: Math.max(0, Math.min(2, temperature)),
        maxOutputTokens: 8192,
      };
      if (withThinkingBudgetZero) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
      const payload: Record<string, unknown> = {
        contents,
        generationConfig,
      };
      if (!inlineSystem && systemPrompt) {
        payload.systemInstruction = { parts: [{ text: systemPrompt }] };
      }
      return payload;
    };

    type GeminiPart = { text?: string; thought?: boolean };
    type GeminiResp = {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
    };

    const callStream = async (inlineSystem: boolean, withBudgetZero: boolean) => {
      const res = await fetch(
        `${baseEndpoint}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildBody(inlineSystem, withBudgetZero)),
          signal,
        },
      );
      return res;
    };

    let inlineSystem = isGemma;
    let useBudgetZero = !settings.enableThinking;
    let res = await callStream(inlineSystem, useBudgetZero);

    // Graceful retry if model rejects thinkingConfig or systemInstruction.
    for (let attempt = 0; attempt < 2 && !res.ok && res.status === 400; attempt += 1) {
      const errData = (await res.json().catch(() => null)) as GeminiResp | null;
      const errText = errData?.error?.message ?? '';
      if (useBudgetZero && /thinking|budget|unknown name/i.test(errText)) {
        useBudgetZero = false;
        res = await callStream(inlineSystem, useBudgetZero);
        continue;
      }
      if (!inlineSystem && /developer instruction|system_instruction|systemInstruction/i.test(errText)) {
        inlineSystem = true;
        res = await callStream(inlineSystem, useBudgetZero);
        continue;
      }
      throw new Error(errText || `Google AI Studio API lỗi (${res.status}).`);
    }

    if (!res.ok) {
      const errData = (await res.json().catch(() => null)) as GeminiResp | null;
      throw new Error(errData?.error?.message || `Google AI Studio API lỗi (${res.status}).`);
    }

    // Parse SSE stream: filter out `part.thought === true` from the visible answer!
    let answer = '';
    let thought = '';
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;
          try {
            const chunk = JSON.parse(jsonStr) as GeminiResp;
            const parts = chunk.candidates?.[0]?.content?.parts ?? [];
            for (const part of parts) {
              if (!part.text) continue;
              if (part.thought) {
                thought += part.text;
              } else {
                answer += part.text;
                onDelta?.(answer);
              }
            }
          } catch {
            // Ignore partial/malformed SSE frames.
          }
        }
      }
    }

    const finalReply = answer.trim();
    const finalThought = thought.trim() || undefined;
    if (!finalReply) {
      throw new Error('Model không trả về nội dung (có thể bị bộ lọc an toàn chặn hoặc hết quota).');
    }
    return { reply: finalReply, thinking: finalThought, model };
  }

  // OpenAI-compatible providers: openai, groq, openrouter, custom
  let endpoint = '';
  let apiKey = '';
  const extraHeaders: Record<string, string> = {};

  if (provider === 'openai') {
    endpoint = 'https://api.openai.com/v1/chat/completions';
    apiKey = settings.openaiApiKey.trim();
    if (!apiKey) throw new Error('Chưa nhập OpenAI API Key.');
  } else if (provider === 'groq') {
    endpoint = 'https://api.groq.com/openai/v1/chat/completions';
    apiKey = settings.groqApiKey.trim();
    if (!apiKey) throw new Error('Chưa nhập Groq API Key.');
  } else if (provider === 'openrouter') {
    endpoint = 'https://openrouter.ai/api/v1/chat/completions';
    apiKey = settings.openrouterApiKey.trim();
    if (!apiKey) throw new Error('Chưa nhập OpenRouter API Key.');
    extraHeaders['HTTP-Referer'] = window.location.origin;
    extraHeaders['X-Title'] = 'NTG AI Studio';
  } else if (provider === 'custom') {
    const base = settings.customBaseUrl.trim().replace(/\/+$/, '');
    if (!base) throw new Error('Chưa nhập Base URL cho Custom Provider.');
    endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    apiKey = settings.customApiKey.trim();
  } else {
    throw new Error('Provider này không hỗ trợ gọi API trực tiếp.');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const payloadMessages = [
    ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
    ...messages.slice(-24),
  ];

  const buildCompatBody = (includeMaxTokens: boolean) =>
    JSON.stringify({
      model,
      messages: payloadMessages,
      temperature: Math.max(0, Math.min(2, temperature)),
      stream: Boolean(onDelta),
      ...(includeMaxTokens ? { max_tokens: 4096 } : {}),
    });

  let res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: buildCompatBody(true),
    signal,
  });

  if (!res.ok && res.status === 400) {
    const peek = (await res.clone().json().catch(() => null)) as {
      error?: { message?: string } | string;
    } | null;
    const peekMsg = typeof peek?.error === 'string' ? peek.error : peek?.error?.message ?? '';
    if (/max_tokens|max_completion_tokens|unsupported/i.test(peekMsg)) {
      res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: buildCompatBody(false),
        signal,
      });
    }
  }

  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as {
      error?: { message?: string } | string;
    } | null;
    const errMsg =
      typeof data?.error === 'string'
        ? data.error
        : data?.error?.message || `API lỗi (${res.status}).`;
    throw new Error(errMsg);
  }

  if (onDelta && res.body && res.headers.get('content-type')?.includes('text/event-stream')) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let raw = '';
    let reasoning = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        try {
          const chunk = JSON.parse(jsonStr) as {
            choices?: Array<{ delta?: { content?: string; reasoning_content?: string } }>;
          };
          const delta = chunk.choices?.[0]?.delta;
          if (delta?.reasoning_content) reasoning += delta.reasoning_content;
          if (delta?.content) {
            raw += delta.content;
            const visible = splitThinkTags(raw).reply;
            if (visible) onDelta(visible);
          }
        } catch {
          // Ignore partial SSE chunk.
        }
      }
    }
    const split = splitThinkTags(raw);
    const finalReply = split.reply.trim();
    const finalThought = [reasoning.trim(), split.thinking].filter(Boolean).join('\n\n') || undefined;
    if (!finalReply) throw new Error('Model không trả về nội dung.');
    return { reply: finalReply, thinking: finalThought, model };
  }

  const data = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
  } | null;
  const raw = data?.choices?.[0]?.message?.content?.trim() ?? '';
  const reasoning = data?.choices?.[0]?.message?.reasoning_content?.trim() ?? '';
  const split = splitThinkTags(raw);
  const finalThought = [reasoning, split.thinking].filter(Boolean).join('\n\n') || undefined;
  if (!split.reply) throw new Error('Model không trả về nội dung.');
  return { reply: split.reply, thinking: finalThought, model };
}

export function threadToMarkdown(clone: AiClone, thread: AiThread): string {
  const lines = [
    `# ${thread.title}`,
    '',
    `- **Clone:** ${clone.avatar} ${clone.name} — ${clone.tagline}`,
    `- **Cập nhật:** ${new Date(thread.updatedAt).toLocaleString()}`,
    '',
    '---',
    '',
  ];
  for (const m of thread.messages) {
    lines.push(m.role === 'user' ? '## 👤 Bạn' : `## ${clone.avatar} ${clone.name}`);
    lines.push('', m.content, '');
  }
  return lines.join('\n');
}
