import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Link } from 'react-router-dom';
import 'katex/dist/katex.min.css';
import { getProfile, subscribeProfile } from '@/lib/auth';
import { backendUrl } from '@/lib/backend';
import { createCloudFile, getCloudRoots } from '@/lib/cloudFiles';
import { renderMarkdownWithMath } from '@/lib/markdownMath';
import {
  formatBytesCompact,
  getAgentSandboxStatus,
  resetAgentSandbox,
  runAiAgentLoop,
  type AgentSandboxStatus,
} from '@/lib/aiAgent';
import { createGameStorage } from '@/lib/storage';
import {
  AI_PROVIDERS,
  BUILT_IN_SKILLS,
  compileCloneSystemPrompt,
  fetchGeminiModels,
  fetchOpenRouterModels,
  getCloudflareAiStatus,
  isProviderReady,
  loadAiClones,
  loadAiSettings,
  loadAiSkills,
  loadAiThreads,
  makeId,
  resolveEffectiveProvider,
  saveAiClones,
  saveAiSettings,
  saveAiSkills,
  saveAiThreads,
  saveCloudflareAiConfig,
  sendAiChatCompletion,
  threadToMarkdown,
  type AiAgentStep,
  type AiClone,
  type AiMessage,
  type AiProviderId,
  type AiProviderSettings,
  type AiResponseDepth,
  type AiSkill,
  type AiThread,
  type CloudflareAiStatus,
  type ProviderModelOption,
  type SkillCategory,
} from '@/lib/aiStudio';
import './AiChatPage.css';

const aiUiStorage = createGameStorage('ai-studio');

function AgentStepsTrace({
  steps,
  live = false,
  statusText,
}: {
  steps: AiAgentStep[];
  live?: boolean;
  statusText?: string;
}) {
  if (steps.length === 0 && !live) return null;
  const toolSummary = Array.from(new Set(steps.map((s) => s.tool))).slice(0, 3).join(', ');
  const summaryLabel = live
    ? statusText || `Agent đang chạy (${steps.length} bước)…`
    : `🤖 Đã chạy ${steps.length} bước Agent${toolSummary ? ` (${toolSummary}${steps.length > 3 ? '…' : ''})` : ''}`;

  return (
    <details className={`ai-agent-trace ${live ? 'is-live' : ''}`} open={live || undefined}>
      <summary>{summaryLabel}</summary>
      <ol className="ai-agent-steps">
        {steps.map((step) => {
          const icon = step.status === 'running' ? '⏳' : step.status === 'ok' ? '✓' : '✕';
          let argsText = '';
          try {
            argsText = JSON.stringify(step.args, null, 2);
          } catch {
            argsText = '';
          }
          return (
            <li key={step.id} className={`ai-agent-step is-${step.status}`}>
              <div className="ai-agent-step-head">
                <span className="ai-agent-step-icon" aria-hidden="true">
                  {icon}
                </span>
                <strong>{step.tool}</strong>
                {typeof step.durationMs === 'number' && (
                  <span className="ai-agent-step-ms">{step.durationMs}ms</span>
                )}
              </div>
              {argsText && argsText !== '{}' && (
                <pre className="ai-agent-step-code">{argsText}</pre>
              )}
              {step.output && <pre className="ai-agent-step-output">{step.output}</pre>}
              {step.linkUrl && (
                <div className="ai-agent-step-link-row">
                  <Link to={step.linkUrl} className="btn btn-primary ai-sm-btn ai-agent-open-link">
                    {step.linkLabel || 'Mở file trong Workspace ↗'}
                  </Link>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

const AVATAR_PRESETS = ['✨', '💻', '📐', '📝', '🧠', '🎨', '🔬', '🚀', '🦉', '⚡', '🦊', '🌐'];
const ACCENT_PRESETS = ['#7dd3fc', '#34d399', '#c4b5fd', '#fcd34d', '#fb7185', '#f97316'];

function MarkdownBubble({ text }: { text: string }) {
  const deferred = useDeferredValue(text);
  const html = useMemo(() => renderMarkdownWithMath(deferred), [deferred]);
  return <div className="ai-md-body" dangerouslySetInnerHTML={{ __html: html }} />;
}

type SettingsTab = 'clone' | 'skills' | 'provider';

export default function AiChatPage() {
  const [isAdmin, setIsAdmin] = useState<boolean>(() => getProfile().role === 'admin');
  const [isSignedIn, setIsSignedIn] = useState<boolean>(() => Boolean(getProfile().username));
  const [clones, setClones] = useState<AiClone[]>(() => loadAiClones());
  const [skills, setSkills] = useState<AiSkill[]>(() => loadAiSkills());
  const [threads, setThreads] = useState<AiThread[]>(() => loadAiThreads());
  const [settings, setSettings] = useState<AiProviderSettings>(() => loadAiSettings());

  const [activeCloneId, setActiveCloneId] = useState<string>(() => loadAiClones()[0]?.id ?? 'clone-nova');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Minimalist overlays: both hidden by default!
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('clone');
  const [showKey, setShowKey] = useState(false);
  const [showCompiledPrompt, setShowCompiledPrompt] = useState(false);

  // Skill editor state
  const [editingSkill, setEditingSkill] = useState<AiSkill | null>(null);

  // Admin Cloudflare Workers AI state
  const [cfStatus, setCfStatus] = useState<CloudflareAiStatus | null>(null);
  const [cfAccountId, setCfAccountId] = useState('');
  const [cfApiToken, setCfApiToken] = useState('');
  const [cfSaving, setCfSaving] = useState(false);

  // Live Google AI Studio model list fetched from the user's API key
  const [liveGeminiModels, setLiveGeminiModels] = useState<Array<{ id: string; label: string }> | null>(null);
  const [loadingGeminiModels, setLoadingGeminiModels] = useState(false);

  // Live OpenRouter model list fetched from GET /api/v1/models (filtered to models the API key can use)
  const [liveOpenrouterModels, setLiveOpenrouterModels] = useState<ProviderModelOption[] | null>(null);
  const [loadingOpenrouterModels, setLoadingOpenrouterModels] = useState(false);
  const loadedOpenrouterKeyRef = useRef('');

  // Autonomous Agent Mode (sandboxed workspace + Python venv + Web Search)
  const [agentMode, setAgentMode] = useState<boolean>(() => aiUiStorage.get<boolean>('agentMode', false));
  const [agentStatus, setAgentStatus] = useState<AgentSandboxStatus | null>(null);
  const [agentPanelOpen, setAgentPanelOpen] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [liveAgentSteps, setLiveAgentSteps] = useState<AiAgentStep[]>([]);
  const [agentLiveStatus, setAgentLiveStatus] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    document.title = 'AI Studio — ORZ Games';
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(
    () =>
      subscribeProfile((profile) => {
        setIsAdmin(profile.role === 'admin');
        setIsSignedIn(Boolean(profile.username));
      }),
    [],
  );

  useEffect(() => {
    if (!isSignedIn) {
      setCfStatus(null);
      return;
    }
    let cancelled = false;
    void getCloudflareAiStatus()
      .then((status) => {
        if (cancelled) return;
        setCfStatus(status);
        if (status.allowed && status.configured) {
          setSettings((prev) =>
            prev.defaultProvider === 'gemini' && !prev.geminiApiKey.trim()
              ? { ...prev, defaultProvider: 'cloudflare' }
              : prev,
          );
        }
      })
      .catch(() => {
        if (!cancelled) setCfStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isSignedIn, isAdmin]);

  useEffect(() => saveAiClones(clones), [clones]);
  useEffect(() => saveAiSkills(skills), [skills]);
  useEffect(() => saveAiThreads(threads), [threads]);
  useEffect(() => saveAiSettings(settings), [settings]);
  useEffect(() => aiUiStorage.set('agentMode', agentMode), [agentMode]);

  const refreshAgentStatus = useCallback(async () => {
    if (!isSignedIn) {
      setAgentStatus(null);
      return;
    }
    try {
      const next = await getAgentSandboxStatus();
      setAgentStatus(next);
    } catch {
      setAgentStatus(null);
    }
  }, [isSignedIn]);

  useEffect(() => {
    if (!isSignedIn) {
      setAgentStatus(null);
      return;
    }
    if (agentMode || agentPanelOpen) {
      void refreshAgentStatus();
    }
  }, [isSignedIn, agentMode, agentPanelOpen, refreshAgentStatus]);

  // Auto-load usable OpenRouter models for the configured API key when opening Providers tab
  useEffect(() => {
    const key = settings.openrouterApiKey.trim();
    if (!key) {
      loadedOpenrouterKeyRef.current = '';
      setLiveOpenrouterModels(null);
      return;
    }
    if (!settingsOpen || settingsTab !== 'provider') return;
    if (loadedOpenrouterKeyRef.current === key) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingOpenrouterModels(true);
      void fetchOpenRouterModels(key)
        .then((list) => {
          if (cancelled) return;
          loadedOpenrouterKeyRef.current = key;
          setLiveOpenrouterModels(list);
          setSettings((prev) =>
            list.some((m) => m.id === prev.openrouterModel)
              ? prev
              : { ...prev, openrouterModel: list[0].id },
          );
        })
        .catch(() => {
          // Silent on background auto-fetch; manual refresh shows error banner.
        })
        .finally(() => {
          if (!cancelled) setLoadingOpenrouterModels(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [settingsOpen, settingsTab, settings.openrouterApiKey]);

  // Auto-dismiss transient toast notice
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(t);
  }, [notice]);

  const activeClone = useMemo(
    () => clones.find((c) => c.id === activeCloneId) ?? clones[0],
    [clones, activeCloneId],
  );

  const cloneThreads = useMemo(
    () =>
      threads
        .filter((t) => t.cloneId === activeClone.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [threads, activeClone.id],
  );

  const activeThread = useMemo(
    () => cloneThreads.find((t) => t.id === activeThreadId) ?? null,
    [cloneThreads, activeThreadId],
  );

  useEffect(() => {
    if (activeThreadId && cloneThreads.some((t) => t.id === activeThreadId)) return;
    setActiveThreadId(cloneThreads[0]?.id ?? null);
  }, [activeClone.id, cloneThreads, activeThreadId]);

  const messages = activeThread?.messages ?? [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending, streamingText]);

  const canUseCloudflare = isAdmin || Boolean(cfStatus?.allowed);

  const effective = useMemo(
    () => resolveEffectiveProvider(activeClone, settings, canUseCloudflare),
    [activeClone, settings, canUseCloudflare],
  );

  const providerReady = useMemo(
    () => isProviderReady(effective.provider, settings, cfStatus),
    [effective.provider, settings, cfStatus],
  );

  const activeSkills = useMemo(() => {
    const idSet = new Set(activeClone.skillIds);
    return skills.filter((s) => idSet.has(s.id));
  }, [activeClone.skillIds, skills]);

  const visibleProviders = useMemo(
    () => AI_PROVIDERS.filter((p) => (p.id === 'cloudflare' ? canUseCloudflare : !p.adminOnly || isAdmin)),
    [canUseCloudflare, isAdmin],
  );

  const compiledPromptPreview = useMemo(
    () => compileCloneSystemPrompt(activeClone, skills, '', settings.responseDepth),
    [activeClone, skills, settings.responseDepth],
  );

  const openSettings = (tab: SettingsTab) => {
    if (settingsOpen && settingsTab === tab) {
      setSettingsOpen(false);
      return;
    }
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  // ── Clone CRUD ────────────────────────────────────────────────────────────
  const updateActiveClone = useCallback(
    (patch: Partial<AiClone>) => {
      setClones((prev) => prev.map((c) => (c.id === activeClone.id ? { ...c, ...patch } : c)));
    },
    [activeClone.id],
  );

  const handleCreateClone = () => {
    const id = makeId('clone');
    const created: AiClone = {
      id,
      name: `Clone #${clones.length + 1}`,
      avatar: AVATAR_PRESETS[clones.length % AVATAR_PRESETS.length],
      tagline: 'Trợ lý AI tùy chỉnh',
      accentColor: ACCENT_PRESETS[clones.length % ACCENT_PRESETS.length],
      systemPrompt:
        'You are a helpful, concise AI assistant. Follow attached skills and answer clearly in Markdown.',
      skillIds: ['skill-vietnamese'],
      temperature: 0.7,
      providerOverride: 'default',
      modelOverride: '',
      starterPrompts: ['Hãy giới thiệu cách bạn có thể giúp tôi hôm nay'],
      createdAt: new Date().toISOString(),
    };
    setClones((prev) => [created, ...prev]);
    setActiveCloneId(id);
    setActiveThreadId(null);
    openSettings('clone');
    setNotice(`Đã tạo clone "${created.name}".`);
  };

  const handleDuplicateClone = () => {
    const id = makeId('clone');
    const copy: AiClone = {
      ...activeClone,
      id,
      name: `${activeClone.name} (Copy)`,
      createdAt: new Date().toISOString(),
    };
    setClones((prev) => [copy, ...prev]);
    setActiveCloneId(id);
    setActiveThreadId(null);
    setNotice(`Đã nhân bản clone "${activeClone.name}".`);
  };

  const handleDeleteClone = () => {
    if (clones.length <= 1) {
      setError('Cần giữ lại ít nhất 1 AI clone.');
      return;
    }
    if (!window.confirm(`Xóa clone "${activeClone.name}" và toàn bộ đoạn chat của clone này?`)) return;
    const remaining = clones.filter((c) => c.id !== activeClone.id);
    setClones(remaining);
    setThreads((prev) => prev.filter((t) => t.cloneId !== activeClone.id));
    setActiveCloneId(remaining[0].id);
    setActiveThreadId(null);
  };

  // ── Skill CRUD ────────────────────────────────────────────────────────────
  const toggleCloneSkill = (skillId: string) => {
    const exists = activeClone.skillIds.includes(skillId);
    const next = exists
      ? activeClone.skillIds.filter((id) => id !== skillId)
      : [...activeClone.skillIds, skillId];
    updateActiveClone({ skillIds: next });
  };

  const startNewSkill = () => {
    setEditingSkill({
      id: makeId('skill'),
      name: '',
      icon: '🧩',
      category: 'custom',
      slashCommand: '',
      description: '',
      instructions: '',
    });
  };

  const saveSkillDraft = () => {
    if (!editingSkill) return;
    const cleanName = editingSkill.name.trim();
    const cleanInstructions = editingSkill.instructions.trim();
    if (!cleanName || !cleanInstructions) {
      setError('Skill cần có tên và hướng dẫn (instructions).');
      return;
    }
    const slash = editingSkill.slashCommand?.trim();
    const normalized: AiSkill = {
      ...editingSkill,
      name: cleanName,
      icon: editingSkill.icon.trim() || '🧩',
      description: editingSkill.description.trim() || cleanName,
      instructions: cleanInstructions,
      slashCommand: slash ? (slash.startsWith('/') ? slash : `/${slash}`) : undefined,
    };
    setSkills((prev) => {
      const exists = prev.some((s) => s.id === normalized.id);
      return exists ? prev.map((s) => (s.id === normalized.id ? normalized : s)) : [normalized, ...prev];
    });
    if (!activeClone.skillIds.includes(normalized.id)) {
      updateActiveClone({ skillIds: [...activeClone.skillIds, normalized.id] });
    }
    setEditingSkill(null);
    setError(null);
    setNotice(`Đã lưu skill "${normalized.name}".`);
  };

  const deleteSkill = (skill: AiSkill) => {
    if (!window.confirm(`Xóa skill "${skill.name}"?`)) return;
    setSkills((prev) => prev.filter((s) => s.id !== skill.id));
    setClones((prev) =>
      prev.map((c) => ({ ...c, skillIds: c.skillIds.filter((id) => id !== skill.id) })),
    );
    if (editingSkill?.id === skill.id) setEditingSkill(null);
  };

  const resetBuiltInSkills = () => {
    setSkills((prev) => {
      const custom = prev.filter((s) => !s.builtIn);
      return [...BUILT_IN_SKILLS, ...custom];
    });
    setNotice('Đã khôi phục bộ Skills mặc định.');
  };

  // ── Thread & Chat logic ───────────────────────────────────────────────────
  const createNewThread = useCallback((): string => {
    const id = makeId('thr');
    const thread: AiThread = {
      id,
      cloneId: activeClone.id,
      title: 'Cuộc trò chuyện mới',
      messages: [],
      updatedAt: new Date().toISOString(),
    };
    setThreads((prev) => [thread, ...prev]);
    setActiveThreadId(id);
    return id;
  }, [activeClone.id]);

  const deleteThread = (threadId: string) => {
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) setActiveThreadId(null);
  };

  const clearActiveThread = () => {
    if (!activeThread || activeThread.messages.length === 0) return;
    if (!window.confirm('Xóa toàn bộ tin nhắn trong cuộc trò chuyện này?')) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id ? { ...t, messages: [], updatedAt: new Date().toISOString() } : t,
      ),
    );
  };

  const runCompletion = useCallback(
    async (threadId: string, historyForApi: AiMessage[], latestUserText: string) => {
      setSending(true);
      setStreamingText('');
      setLiveAgentSteps([]);
      setAgentLiveStatus('');
      setError(null);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const systemPrompt = compileCloneSystemPrompt(
          activeClone,
          skills,
          latestUserText,
          settings.responseDepth,
        );
        const apiMessages = historyForApi
          .filter((m) => !m.error)
          .map((m) => ({ role: m.role, content: m.content }));

        if (agentMode) {
          let currentSandbox = agentStatus;
          if (isSignedIn && !currentSandbox) {
            currentSandbox = await getAgentSandboxStatus().catch(() => null);
            if (currentSandbox) setAgentStatus(currentSandbox);
          }
          const result = await runAiAgentLoop({
            provider: effective.provider,
            model: effective.model,
            baseSystemPrompt: systemPrompt,
            messages: apiMessages,
            temperature: activeClone.temperature,
            settings,
            sandboxStatus: currentSandbox,
            signal: controller.signal,
            onStepUpdate: (nextSteps) => setLiveAgentSteps(nextSteps),
            onStatus: (statusText) => setAgentLiveStatus(statusText),
          });
          const assistantMsg: AiMessage = {
            id: makeId('msg'),
            role: 'assistant',
            content: result.reply,
            thinking: result.thinking,
            agentSteps: result.steps.length > 0 ? result.steps : undefined,
            createdAt: new Date().toISOString(),
            provider: effective.provider,
            model: result.model,
          };
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? { ...t, messages: [...t.messages, assistantMsg], updatedAt: new Date().toISOString() }
                : t,
            ),
          );
          if (isSignedIn) void refreshAgentStatus();
        } else {
          const { reply, thinking, model } = await sendAiChatCompletion({
            provider: effective.provider,
            model: effective.model,
            systemPrompt,
            messages: apiMessages,
            temperature: activeClone.temperature,
            settings,
            signal: controller.signal,
            onDelta: (partial) => setStreamingText(partial),
          });
          const assistantMsg: AiMessage = {
            id: makeId('msg'),
            role: 'assistant',
            content: reply,
            thinking,
            createdAt: new Date().toISOString(),
            provider: effective.provider,
            model,
          };
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? { ...t, messages: [...t.messages, assistantMsg], updatedAt: new Date().toISOString() }
                : t,
            ),
          );
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          setNotice('Đã dừng phản hồi.');
        } else {
          const msg = err instanceof Error ? err.message : 'Gọi AI thất bại.';
          setError(msg);
          const errMsg: AiMessage = {
            id: makeId('msg'),
            role: 'assistant',
            content: `⚠️ **Lỗi:** ${msg}`,
            createdAt: new Date().toISOString(),
            provider: effective.provider,
            model: effective.model,
            error: true,
          };
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? { ...t, messages: [...t.messages, errMsg], updatedAt: new Date().toISOString() }
                : t,
            ),
          );
        }
      } finally {
        abortRef.current = null;
        setStreamingText('');
        setLiveAgentSteps([]);
        setAgentLiveStatus('');
        setSending(false);
      }
    },
    [
      activeClone,
      agentMode,
      agentStatus,
      effective.model,
      effective.provider,
      isSignedIn,
      refreshAgentStatus,
      settings,
      skills,
    ],
  );

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;
    if (!providerReady) {
      openSettings('provider');
      return;
    }
    setError(null);
    if (!overrideText) setInput('');

    let threadId = activeThread?.id ?? null;
    let existingMessages = activeThread?.messages ?? [];
    if (!threadId) {
      threadId = createNewThread();
      existingMessages = [];
    }

    const userMsg: AiMessage = {
      id: makeId('msg'),
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const nextMessages = [...existingMessages, userMsg];
    const nextTitle =
      existingMessages.length === 0 ? text.slice(0, 48) + (text.length > 48 ? '…' : '') : undefined;

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              title: nextTitle ?? t.title,
              messages: nextMessages,
              updatedAt: new Date().toISOString(),
            }
          : t,
      ),
    );

    await runCompletion(threadId, nextMessages, text);
  };

  const handleRegenerate = async () => {
    if (!activeThread || sending) return;
    const lastUserIdx = [...activeThread.messages].map((m) => m.role).lastIndexOf('user');
    if (lastUserIdx === -1) return;
    const trimmed = activeThread.messages.slice(0, lastUserIdx + 1);
    const lastUser = trimmed[lastUserIdx];
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? { ...t, messages: trimmed, updatedAt: new Date().toISOString() }
          : t,
      ),
    );
    await runCompletion(activeThread.id, trimmed, lastUser.content);
  };

  const handleDeleteMessage = (msgId: string) => {
    if (!activeThread) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? { ...t, messages: t.messages.filter((m) => m.id !== msgId) }
          : t,
      ),
    );
  };

  const handleExportMarkdown = () => {
    if (!activeThread || activeThread.messages.length === 0) return;
    const md = threadToMarkdown(activeClone, activeThread);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeClone.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-chat.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToCloud = async () => {
    if (!activeThread || activeThread.messages.length === 0) return;
    setError(null);
    try {
      const roots = await getCloudRoots();
      const rootKey = roots[0]?.key ?? 'home';
      const md = threadToMarkdown(activeClone, activeThread);
      const stamp = new Date().toISOString().slice(0, 10);
      const safeName = `${activeClone.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_${stamp}.md`;
      await createCloudFile({
        rootKey,
        folderId: null,
        name: safeName,
        source: 'markdown',
        content: md,
      });
      setNotice(`Đã lưu đoạn chat vào Cloud (${safeName}).`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không lưu được vào Cloud (hãy đăng nhập và đảm bảo có dung lượng Cloud).',
      );
    }
  };

  const handleSaveCfConfig = async () => {
    setCfSaving(true);
    setError(null);
    try {
      const next = await saveCloudflareAiConfig(cfAccountId.trim(), cfApiToken.trim());
      setCfStatus((prev) => ({
        configured: next.configured,
        source: next.source ?? null,
        accountIdHint: next.accountIdHint ?? null,
        models: prev?.models ?? AI_PROVIDERS.find((p) => p.id === 'cloudflare')!.models,
      }));
      setCfApiToken('');
      setNotice(
        next.configured
          ? 'Đã lưu Cloudflare Workers AI (mã hóa AES-256-GCM trên server).'
          : 'Đã xóa cấu hình Cloudflare Workers AI.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu cấu hình Cloudflare thất bại.');
    } finally {
      setCfSaving(false);
    }
  };

  const handleExportStudioJson = () => {
    const payload = JSON.stringify({ version: 1, clones, skills }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ntg-ai-studio-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportStudioJson = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { clones?: AiClone[]; skills?: AiSkill[] };
      if (Array.isArray(parsed.skills) && parsed.skills.length > 0) setSkills(parsed.skills);
      if (Array.isArray(parsed.clones) && parsed.clones.length > 0) {
        setClones(parsed.clones);
        setActiveCloneId(parsed.clones[0].id);
      }
      setNotice('Đã import Clones & Skills thành công.');
    } catch {
      setError('File JSON không hợp lệ.');
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const slashSkills = activeSkills.filter((s) => s.slashCommand);

  return (
    <main className="ai-page">
      {/* Floating minimal toast */}
      {notice && (
        <div className="ai-toast" role="status">
          {notice}
        </div>
      )}

      {/* Ultra-minimal top bar */}
      <header className="ai-bar">
        <div className="ai-bar-left">
          <button
            type="button"
            className={`ai-ghost-btn ${drawerOpen ? 'is-active' : ''}`}
            onClick={() => setDrawerOpen((v) => !v)}
            aria-expanded={drawerOpen}
            title="Lịch sử & Danh sách Clone"
            aria-label="Bật/tắt lịch sử và clones"
          >
            ☰
          </button>

          <label className="ai-clone-picker" aria-label="Chọn AI Clone">
            <span className="ai-clone-picker-avatar" aria-hidden="true">
              {activeClone.avatar}
            </span>
            <select
              value={activeClone.id}
              onChange={(e) => setActiveCloneId(e.target.value)}
            >
              {clones.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="ai-ghost-btn"
            onClick={() => createNewThread()}
            title="Cuộc trò chuyện mới"
          >
            ＋ Mới
          </button>
        </div>

        <div className="ai-bar-right">
          <button
            type="button"
            className={`ai-model-chip ${providerReady ? '' : 'is-warn'}`}
            onClick={() => openSettings('provider')}
            title="Đổi Model / API Key"
          >
            <span className={`ai-dot ${providerReady ? 'is-ok' : 'is-warn'}`} />
            <span>{effective.model}</span>
          </button>

          <button
            type="button"
            className={`ai-ghost-btn ${settingsOpen ? 'is-active' : ''}`}
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
            title="Cài đặt Clone, Skills & API"
          >
            ⚙ Cài đặt
          </button>
        </div>
      </header>

      <div className="ai-body">
        {/* LEFT DOCKED PANEL: Clones & Thread History (non-blocking, hidden by default) */}
        {drawerOpen && (
          <aside className="ai-panel ai-panel-left" aria-label="Lịch sử & Clones">
            <div className="ai-drawer-head">
              <strong>AI Studio</strong>
              <button type="button" className="ai-ghost-btn" onClick={() => setDrawerOpen(false)} aria-label="Đóng">
                ✕
              </button>
            </div>

            <div className="ai-drawer-section">
              <div className="ai-drawer-row-head">
                <span>Clones</span>
                <button type="button" className="ai-link-btn" onClick={handleCreateClone}>
                  + Tạo Clone
                </button>
              </div>
              <div className="ai-drawer-list">
                {clones.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`ai-drawer-item ${c.id === activeClone.id ? 'is-active' : ''}`}
                    onClick={() => setActiveCloneId(c.id)}
                  >
                    <span>{c.avatar}</span>
                    <span className="ai-drawer-item-text">{c.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="ai-drawer-section ai-drawer-threads">
              <div className="ai-drawer-row-head">
                <span>Hội thoại ({activeClone.name})</span>
                <button type="button" className="ai-link-btn" onClick={() => createNewThread()}>
                  + Chat mới
                </button>
              </div>
              <div className="ai-drawer-list">
                {cloneThreads.length === 0 ? (
                  <p className="ai-muted-note">Chưa có cuộc trò chuyện nào.</p>
                ) : (
                  cloneThreads.map((t) => (
                    <div
                      key={t.id}
                      className={`ai-drawer-thread ${activeThread?.id === t.id ? 'is-active' : ''}`}
                    >
                      <button
                        type="button"
                        className="ai-drawer-item-text"
                        onClick={() => setActiveThreadId(t.id)}
                      >
                        {t.title}
                      </button>
                      <button
                        type="button"
                        className="ai-drawer-del"
                        onClick={() => deleteThread(t.id)}
                        aria-label="Xóa hội thoại"
                      >
                        ✕
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="ai-drawer-foot">
              <button
                type="button"
                className="btn ai-sm-btn"
                disabled={messages.length === 0}
                onClick={() => void handleSaveToCloud()}
              >
                ☁️ Lưu Cloud
              </button>
              <button
                type="button"
                className="btn ai-sm-btn"
                disabled={messages.length === 0}
                onClick={handleExportMarkdown}
              >
                ⤓ Tải .md
              </button>
              <button
                type="button"
                className="btn ai-sm-btn"
                disabled={messages.length === 0}
                onClick={clearActiveThread}
              >
                Xóa chat
              </button>
              <button
                type="button"
                className="btn btn-primary ai-sm-btn"
                onClick={() => openSettings('clone')}
              >
                ⚙ Cài đặt
              </button>
            </div>
          </aside>
        )}

        {/* CENTER: Pure chat canvas (always interactive!) */}
        <section className="ai-canvas" aria-label="Hội thoại">
          {error && (
            <div className="ai-inline-err" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} aria-label="Đóng lỗi">
                ✕
              </button>
            </div>
          )}
        <div className="ai-stream">
          {messages.length === 0 && !sending ? (
            <div className="ai-empty">
              <div
                className="ai-empty-mark"
                style={{ ['--clone-accent' as string]: activeClone.accentColor }}
                aria-hidden="true"
              >
                {activeClone.avatar}
              </div>
              <h1>{activeClone.name}</h1>
              <p className="ai-empty-sub">{activeClone.tagline}</p>

              {!providerReady ? (
                <div className="ai-empty-setup">
                  <p>Dán API Key miễn phí để bắt đầu chat ngay.</p>
                  <div className="ai-row-actions">
                    <a
                      className="btn ai-sm-btn"
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Lấy Key Google Free ↗
                    </a>
                    <button
                      type="button"
                      className="btn btn-primary ai-sm-btn"
                      onClick={() => openSettings('provider')}
                    >
                      ⚙ Mở Cài đặt API
                    </button>
                  </div>
                </div>
              ) : (
                activeClone.starterPrompts.length > 0 && (
                  <div className="ai-starters">
                    {activeClone.starterPrompts.slice(0, 3).map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="ai-starter-pill"
                        onClick={() => void handleSend(prompt)}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )
              )}
            </div>
          ) : (
            <div className="ai-msg-list">
              {messages.map((msg, idx) => {
                const isLastAssistant = msg.role === 'assistant' && idx === messages.length - 1;
                return (
                  <article
                    key={msg.id}
                    className={`ai-turn ai-turn-${msg.role} ${msg.error ? 'is-error' : ''}`}
                  >
                    {msg.role === 'assistant' && (
                      <span className="ai-turn-avatar" aria-hidden="true">
                        {activeClone.avatar}
                      </span>
                    )}
                    <div className="ai-turn-body">
                      {msg.thinking && (
                        <details className="ai-thought-box">
                          <summary>💭 Quá trình suy luận</summary>
                          <div className="ai-thought-text">{msg.thinking}</div>
                        </details>
                      )}
                      {msg.agentSteps && msg.agentSteps.length > 0 && (
                        <AgentStepsTrace steps={msg.agentSteps} />
                      )}
                      {msg.role === 'assistant' ? (
                        <MarkdownBubble text={msg.content} />
                      ) : (
                        <div className="ai-user-bubble">{msg.content}</div>
                      )}
                      <div className="ai-turn-actions">
                        <button
                          type="button"
                          onClick={() =>
                            void navigator.clipboard
                              ?.writeText(msg.content)
                              .then(() => setNotice('Đã copy.'))
                              .catch(() => undefined)
                          }
                        >
                          Copy
                        </button>
                        {msg.role === 'user' && (
                          <button type="button" onClick={() => setInput(msg.content)}>
                            Sửa
                          </button>
                        )}
                        {isLastAssistant && !sending && (
                          <button type="button" onClick={() => void handleRegenerate()}>
                            ↻ Tạo lại
                          </button>
                        )}
                        <button type="button" onClick={() => handleDeleteMessage(msg.id)}>
                          Xóa
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}

              {sending && (
                <article className="ai-turn ai-turn-assistant">
                  <span className="ai-turn-avatar" aria-hidden="true">
                    {activeClone.avatar}
                  </span>
                  <div className="ai-turn-body">
                    {agentMode && (liveAgentSteps.length > 0 || agentLiveStatus) && (
                      <AgentStepsTrace
                        steps={liveAgentSteps}
                        live
                        statusText={agentLiveStatus}
                      />
                    )}
                    {streamingText ? (
                      <MarkdownBubble text={streamingText} />
                    ) : (
                      <div className="ai-typing" role="status" aria-live="polite">
                        <span />
                        <span />
                        <span />
                      </div>
                    )}
                  </div>
                </article>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Floating minimal composer */}
        <div className="ai-composer-shell">
          <div className="ai-agent-bar">
            <button
              type="button"
              className={`ai-agent-toggle ${agentMode ? 'is-active' : ''}`}
              onClick={() => setAgentMode((v) => !v)}
              title="Bật Agent Mode để AI tự tạo file, chạy Python (venv riêng) / Node và tìm kiếm web"
            >
              🤖 Agent Mode {agentMode ? '· Bật' : ''}
            </button>
            {agentMode && isSignedIn && agentStatus && (
              <>
                <button
                  type="button"
                  className={`ai-agent-pill ${agentStatus.quotaGb <= 0 ? 'is-warn' : ''}`}
                  onClick={() => setAgentPanelOpen((v) => !v)}
                  title="Xem file trong workspace sandbox và quản lý venv"
                >
                  📦 {formatBytesCompact(agentStatus.totalAgentBytes)} / {agentStatus.quotaGb.toFixed(2)} GB
                </button>
                <span
                  className={`ai-agent-pill ${agentStatus.searchAllowed && agentStatus.searchConfigured ? 'is-ok' : 'is-muted'}`}
                >
                  🔍{' '}
                  {agentStatus.searchAllowed && agentStatus.searchConfigured
                    ? 'Web Search: Bật'
                    : agentStatus.searchAllowed
                      ? 'Web Search: Chưa có key'
                      : 'Web Search: Chưa cấp quyền'}
                </span>
              </>
            )}
            {agentMode && !isSignedIn && (
              <span className="ai-agent-pill is-warn">⚠ Cần đăng nhập để dùng Sandbox</span>
            )}
          </div>

          {agentMode && agentPanelOpen && isSignedIn && agentStatus && (
            <div className="ai-agent-panel" role="region" aria-label="Agent Sandbox">
              <div className="ai-agent-panel-head">
                <strong>Sandbox Workspace ({agentStatus.files.length} mục)</strong>
                <div className="ai-row-actions">
                  <button
                    type="button"
                    className="btn ai-sm-btn"
                    disabled={agentBusy}
                    onClick={() => void refreshAgentStatus()}
                  >
                    ↻
                  </button>
                  <button
                    type="button"
                    className="btn ai-sm-btn"
                    disabled={agentBusy || !agentStatus.hasVenv}
                    onClick={() => {
                      if (!window.confirm('Xóa Python venv của tài khoản để giải phóng dung lượng?')) return;
                      setAgentBusy(true);
                      void resetAgentSandbox('venv')
                        .then(() => refreshAgentStatus())
                        .then(() => setNotice('Đã xóa Python venv.'))
                        .catch((err: unknown) =>
                          setError(err instanceof Error ? err.message : 'Không xóa được venv.'),
                        )
                        .finally(() => setAgentBusy(false));
                    }}
                  >
                    🗑 Xóa venv ({formatBytesCompact(agentStatus.venvBytes)})
                  </button>
                  <button
                    type="button"
                    className="btn ai-sm-btn ai-btn-danger"
                    disabled={agentBusy || agentStatus.totalAgentBytes === 0}
                    onClick={() => {
                      if (!window.confirm('Reset toàn bộ workspace & venv của Agent?')) return;
                      setAgentBusy(true);
                      void resetAgentSandbox('all')
                        .then(() => refreshAgentStatus())
                        .then(() => setNotice('Đã reset toàn bộ Agent Sandbox.'))
                        .catch((err: unknown) =>
                          setError(err instanceof Error ? err.message : 'Không reset được sandbox.'),
                        )
                        .finally(() => setAgentBusy(false));
                    }}
                  >
                    Reset sandbox
                  </button>
                  <button
                    type="button"
                    className="btn ai-sm-btn"
                    onClick={() => setAgentPanelOpen(false)}
                  >
                    ✕
                  </button>
                </div>
              </div>
              <p className="ai-muted-note">
                Cloud đã dùng: <strong>{agentStatus.usedGb.toFixed(3)} GB</strong> /{' '}
                {agentStatus.quotaGb.toFixed(2)} GB (bao gồm file workspace:{' '}
                {formatBytesCompact(agentStatus.workspaceBytes)} + venv:{' '}
                {formatBytesCompact(agentStatus.venvBytes)}).
              </p>
              {agentStatus.files.length === 0 ? (
                <p className="ai-muted-note">Workspace trống — AI sẽ tự tạo file khi chạy Agent Mode.</p>
              ) : (
                <ul className="ai-agent-file-list">
                  {agentStatus.files.slice(0, 60).map((f) => (
                    <li key={f.path}>
                      {f.isDir ? (
                        <span>📁 {f.path}</span>
                      ) : (
                        <a
                          className="ai-agent-file-link"
                          href={backendUrl(`/api/ai/agent/file?path=${encodeURIComponent(f.path)}`)}
                          target="_blank"
                          rel="noreferrer"
                          title={`Tải xuống ${f.path}`}
                        >
                          📄 {f.path}
                        </a>
                      )}
                      {!f.isDir && (
                        <span className="ai-muted-note">{formatBytesCompact(f.sizeBytes)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {slashSkills.length > 0 && (
            <div className="ai-slash-bar">
              {slashSkills.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="ai-slash-chip"
                  title={s.description}
                  onClick={() => setInput((prev) => `${s.slashCommand} ${prev}`.trimStart())}
                >
                  {s.icon} {s.slashCommand}
                </button>
              ))}
            </div>
          )}
          <div className="ai-composer-box">
            <textarea
              className="ai-composer-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={`Nhắn cho ${activeClone.name}…`}
              aria-label="Nhập tin nhắn"
            />
            {sending ? (
              <button
                type="button"
                className="ai-send-circle is-stop"
                onClick={() => abortRef.current?.abort()}
                title="Dừng"
                aria-label="Dừng phản hồi"
              >
                ■
              </button>
            ) : (
              <button
                type="button"
                className="ai-send-circle"
                disabled={!input.trim()}
                onClick={() => void handleSend()}
                title="Gửi (Enter)"
                aria-label="Gửi tin nhắn"
              >
                ↑
              </button>
            )}
          </div>
        </div>
      </section>

      {/* RIGHT DOCKED PANEL: Settings (non-blocking, hidden by default) */}
      {settingsOpen && (
        <aside className="ai-panel ai-panel-right" aria-label="Cài đặt AI Studio">
          <div className="ai-modal-head">
              <div className="ai-modal-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === 'clone'}
                  className={`ai-tab-btn ${settingsTab === 'clone' ? 'is-active' : ''}`}
                  onClick={() => setSettingsTab('clone')}
                >
                  Clone
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === 'skills'}
                  className={`ai-tab-btn ${settingsTab === 'skills' ? 'is-active' : ''}`}
                  onClick={() => setSettingsTab('skills')}
                >
                  Skills ({activeClone.skillIds.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === 'provider'}
                  className={`ai-tab-btn ${settingsTab === 'provider' ? 'is-active' : ''}`}
                  onClick={() => setSettingsTab('provider')}
                >
                  API &amp; Model
                </button>
              </div>
              <button
                type="button"
                className="ai-ghost-btn"
                onClick={() => setSettingsOpen(false)}
                aria-label="Đóng cài đặt"
              >
                ✕
              </button>
            </div>

            <div className="ai-modal-body">
              {/* TAB 1: CLONE CONFIG */}
              {settingsTab === 'clone' && (
                <div className="ai-form">
                  <div className="ai-row-between">
                    <label className="ai-field" style={{ flex: 1 }}>
                      <span>Đang chỉnh sửa Clone</span>
                      <select
                        value={activeClone.id}
                        onChange={(e) => setActiveCloneId(e.target.value)}
                      >
                        {clones.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.avatar} {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className="btn btn-primary ai-sm-btn"
                      style={{ alignSelf: 'flex-end' }}
                      onClick={handleCreateClone}
                    >
                      + Tạo Clone
                    </button>
                  </div>

                  <div className="ai-grid-2">
                    <label className="ai-field">
                      <span>Tên Clone</span>
                      <input
                        type="text"
                        value={activeClone.name}
                        onChange={(e) => updateActiveClone({ name: e.target.value })}
                        maxLength={40}
                      />
                    </label>
                    <label className="ai-field">
                      <span>Vai trò ngắn</span>
                      <input
                        type="text"
                        value={activeClone.tagline}
                        onChange={(e) => updateActiveClone({ tagline: e.target.value })}
                        maxLength={80}
                      />
                    </label>
                  </div>

                  <div className="ai-field">
                    <span>Icon &amp; Màu</span>
                    <div className="ai-preset-row">
                      {AVATAR_PRESETS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          className={`ai-emoji-btn ${activeClone.avatar === em ? 'is-active' : ''}`}
                          onClick={() => updateActiveClone({ avatar: em })}
                        >
                          {em}
                        </button>
                      ))}
                      {ACCENT_PRESETS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          className={`ai-color-btn ${activeClone.accentColor === color ? 'is-active' : ''}`}
                          style={{ backgroundColor: color }}
                          aria-label={color}
                          onClick={() => updateActiveClone({ accentColor: color })}
                        />
                      ))}
                    </div>
                  </div>

                  <label className="ai-field">
                    <span>System Prompt</span>
                    <textarea
                      rows={5}
                      value={activeClone.systemPrompt}
                      onChange={(e) => updateActiveClone({ systemPrompt: e.target.value })}
                      placeholder="Tính cách, chuyên môn và quy tắc trả lời của clone này..."
                    />
                  </label>

                  <div className="ai-grid-2">
                    <label className="ai-field">
                      <span>Temperature: {activeClone.temperature.toFixed(2)}</span>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.05}
                        value={activeClone.temperature}
                        onChange={(e) => updateActiveClone({ temperature: Number(e.target.value) })}
                      />
                    </label>
                    <label className="ai-field">
                      <span>Provider riêng</span>
                      <select
                        value={activeClone.providerOverride}
                        onChange={(e) =>
                          updateActiveClone({
                            providerOverride: e.target.value as AiProviderId | 'default',
                            modelOverride: '',
                          })
                        }
                      >
                        <option value="default">Mặc định ({settings.defaultProvider})</option>
                        {visibleProviders.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {activeClone.providerOverride !== 'default' && (
                    <label className="ai-field">
                      <span>Model riêng (tùy chọn)</span>
                      <input
                        type="text"
                        value={activeClone.modelOverride}
                        onChange={(e) => updateActiveClone({ modelOverride: e.target.value })}
                        placeholder="Để trống để dùng model mặc định của provider"
                      />
                    </label>
                  )}

                  <label className="ai-field">
                    <span>Gợi ý mở đầu (mỗi dòng 1 câu)</span>
                    <textarea
                      rows={3}
                      value={activeClone.starterPrompts.join('\n')}
                      onChange={(e) =>
                        updateActiveClone({
                          starterPrompts: e.target.value
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .slice(0, 6),
                        })
                      }
                    />
                  </label>

                  <div className="ai-row-actions">
                    <button type="button" className="btn ai-sm-btn" onClick={handleDuplicateClone}>
                      ⧉ Nhân bản
                    </button>
                    <button
                      type="button"
                      className="btn ai-sm-btn ai-btn-danger"
                      onClick={handleDeleteClone}
                    >
                      🗑 Xóa Clone
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: SKILLS */}
              {settingsTab === 'skills' && (
                <div className="ai-form">
                  <div className="ai-row-between">
                    <span className="ai-muted-note">
                      Chọn Skills cho <strong>{activeClone.name}</strong> hoặc tạo mới.
                    </span>
                    <button type="button" className="btn btn-primary ai-sm-btn" onClick={startNewSkill}>
                      + Thêm Skill
                    </button>
                  </div>

                  {editingSkill && (
                    <div className="ai-skill-editor">
                      <strong>
                        {skills.some((s) => s.id === editingSkill.id) ? 'Sửa Skill' : 'Tạo Skill mới'}
                      </strong>
                      <div className="ai-skill-editor-row">
                        <input
                          type="text"
                          className="ai-skill-icon-input"
                          value={editingSkill.icon}
                          onChange={(e) => setEditingSkill({ ...editingSkill, icon: e.target.value })}
                          maxLength={4}
                          aria-label="Icon"
                        />
                        <input
                          type="text"
                          value={editingSkill.name}
                          onChange={(e) => setEditingSkill({ ...editingSkill, name: e.target.value })}
                          placeholder="Tên skill"
                        />
                      </div>
                      <div className="ai-skill-editor-row">
                        <select
                          value={editingSkill.category}
                          onChange={(e) =>
                            setEditingSkill({
                              ...editingSkill,
                              category: e.target.value as SkillCategory,
                            })
                          }
                        >
                          <option value="custom">Tùy chỉnh</option>
                          <option value="coding">Coding</option>
                          <option value="writing">Viết lách</option>
                          <option value="math">Toán / LaTeX</option>
                          <option value="productivity">Năng suất</option>
                        </select>
                        <input
                          type="text"
                          value={editingSkill.slashCommand ?? ''}
                          onChange={(e) =>
                            setEditingSkill({ ...editingSkill, slashCommand: e.target.value })
                          }
                          placeholder="Lệnh nhanh (vd: /dich)"
                        />
                      </div>
                      <input
                        type="text"
                        value={editingSkill.description}
                        onChange={(e) =>
                          setEditingSkill({ ...editingSkill, description: e.target.value })
                        }
                        placeholder="Mô tả ngắn"
                      />
                      <textarea
                        rows={4}
                        value={editingSkill.instructions}
                        onChange={(e) =>
                          setEditingSkill({ ...editingSkill, instructions: e.target.value })
                        }
                        placeholder="Hướng dẫn nạp vào System Prompt..."
                      />
                      <div className="ai-row-actions">
                        <button type="button" className="btn btn-primary ai-sm-btn" onClick={saveSkillDraft}>
                          Lưu Skill
                        </button>
                        <button type="button" className="btn ai-sm-btn" onClick={() => setEditingSkill(null)}>
                          Hủy
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="ai-skill-list">
                    {skills.map((skill) => {
                      const enabled = activeClone.skillIds.includes(skill.id);
                      return (
                        <div key={skill.id} className={`ai-skill-card ${enabled ? 'is-enabled' : ''}`}>
                          <label className="ai-skill-toggle">
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleCloneSkill(skill.id)}
                            />
                            <span className="ai-skill-card-head">
                              <span>
                                {skill.icon} <strong>{skill.name}</strong>
                              </span>
                              {skill.slashCommand && <code>{skill.slashCommand}</code>}
                            </span>
                          </label>
                          <p className="ai-skill-desc">{skill.description}</p>
                          <div className="ai-skill-card-actions">
                            <button type="button" onClick={() => setEditingSkill(skill)}>
                              Sửa
                            </button>
                            <button type="button" onClick={() => deleteSkill(skill)}>
                              Xóa
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="ai-row-actions">
                    <button
                      type="button"
                      className="btn ai-sm-btn"
                      onClick={() => setShowCompiledPrompt((v) => !v)}
                    >
                      {showCompiledPrompt ? 'Ẩn' : 'Xem'} Prompt tổng hợp
                    </button>
                    <button type="button" className="btn ai-sm-btn" onClick={resetBuiltInSkills}>
                      ↺ Khôi phục Skills gốc
                    </button>
                  </div>
                  {showCompiledPrompt && (
                    <pre className="ai-compiled-prompt">{compiledPromptPreview || '(Trống)'}</pre>
                  )}
                </div>
              )}

              {/* TAB 3: API & MODEL */}
              {settingsTab === 'provider' && (
                <div className="ai-form">
                  <div className="ai-grid-2">
                    <label className="ai-field">
                      <span>Provider mặc định</span>
                      <select
                        value={settings.defaultProvider}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            defaultProvider: e.target.value as AiProviderId,
                          }))
                        }
                      >
                        {visibleProviders.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label} — {p.badge}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="ai-field">
                      <span>Chế độ tốc độ / suy luận</span>
                      <select
                        value={settings.enableThinking ? 'deep' : 'fast'}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, enableThinking: e.target.value === 'deep' }))
                        }
                      >
                        <option value="fast">⚡ Trả lời nhanh (tắt Thinking)</option>
                        <option value="deep">🧠 Suy luận sâu (bật Thinking)</option>
                      </select>
                    </label>
                  </div>

                  <label className="ai-field">
                    <span>Độ chi tiết câu trả lời</span>
                    <select
                      value={settings.responseDepth}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          responseDepth: e.target.value as AiResponseDepth,
                        }))
                      }
                    >
                      <option value="detailed">📚 Chi tiết &amp; Đầy đủ (mặc định — phân tích sâu, code/slide hoàn chỉnh)</option>
                      <option value="balanced">⚖️ Cân bằng (rõ ràng, vừa đủ)</option>
                      <option value="concise">⚡ Ngắn gọn (đi thẳng vào ý chính)</option>
                    </select>
                  </label>

                  {/* ADMIN / SHARED: CLOUDFLARE WORKERS AI */}
                  {canUseCloudflare && (
                    <div className="ai-provider-box ai-provider-cf">
                      <div className="ai-provider-box-head">
                        <strong>
                          ⚡ Cloudflare Workers AI ({isAdmin ? 'Admin · Free Neurons' : 'Được Admin chia sẻ'})
                        </strong>
                        <span className={`ai-status-dot ${cfStatus?.configured ? 'is-ok' : ''}`}>
                          {cfStatus?.configured
                            ? isAdmin
                              ? `Sẵn sàng (${cfStatus.source === 'env' ? '.env' : cfStatus.accountIdHint})`
                              : 'Sẵn sàng'
                            : 'Chưa cấu hình'}
                        </span>
                      </div>
                      <label className="ai-field">
                        <span>Model (@cf/...)</span>
                        <select
                          value={settings.cloudflareModel}
                          onChange={(e) =>
                            setSettings((s) => ({ ...s, cloudflareModel: e.target.value }))
                          }
                        >
                          {(cfStatus?.models ?? AI_PROVIDERS.find((p) => p.id === 'cloudflare')!.models).map(
                            (m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      {isAdmin && cfStatus?.source !== 'env' && (
                        <div className="ai-grid-2">
                          <label className="ai-field">
                            <span>Account ID</span>
                            <input
                              type="text"
                              value={cfAccountId}
                              onChange={(e) => setCfAccountId(e.target.value)}
                              placeholder="32 ký tự hex"
                            />
                          </label>
                          <label className="ai-field">
                            <span>API Token</span>
                            <input
                              type={showKey ? 'text' : 'password'}
                              value={cfApiToken}
                              onChange={(e) => setCfApiToken(e.target.value)}
                              placeholder="Mã hóa AES-256-GCM"
                            />
                          </label>
                        </div>
                      )}
                      {isAdmin && cfStatus?.source !== 'env' && (
                        <button
                          type="button"
                          className="btn btn-primary ai-sm-btn"
                          disabled={cfSaving}
                          onClick={() => void handleSaveCfConfig()}
                        >
                          {cfSaving ? 'Đang lưu…' : 'Lưu cấu hình Cloudflare'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* GOOGLE AI STUDIO */}
                  <div className="ai-provider-box">
                    <div className="ai-provider-box-head">
                      <strong>Google AI Studio (Gemma / Gemini Free)</strong>
                      <a
                        className="ai-ext-link"
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Lấy Key Free ↗
                      </a>
                    </div>
                    <label className="ai-field">
                      <span>API Key</span>
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={settings.geminiApiKey}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, geminiApiKey: e.target.value }))
                        }
                        placeholder="AIza..."
                      />
                    </label>
                    <div className="ai-row-actions">
                      <button
                        type="button"
                        className={`btn ai-sm-btn ${settings.geminiModel === 'gemma-4-31b-it' ? 'btn-primary' : ''}`}
                        onClick={() => setSettings((s) => ({ ...s, geminiModel: 'gemma-4-31b-it' }))}
                      >
                        ⚡ Dùng nhiều (Gemma 4 31B)
                      </button>
                      <button
                        type="button"
                        className={`btn ai-sm-btn ${settings.geminiModel === 'gemini-3.5-flash-lite' ? 'btn-primary' : ''}`}
                        onClick={() => setSettings((s) => ({ ...s, geminiModel: 'gemini-3.5-flash-lite' }))}
                      >
                        ⚖️ Cân bằng (3.5 Lite)
                      </button>
                      <button
                        type="button"
                        className={`btn ai-sm-btn ${settings.geminiModel === 'gemini-3.8-flash' ? 'btn-primary' : ''}`}
                        onClick={() => setSettings((s) => ({ ...s, geminiModel: 'gemini-3.8-flash' }))}
                      >
                        🧠 Mạnh (3.8 Flash)
                      </button>
                    </div>
                    <div className="ai-row-between">
                      <label className="ai-field" style={{ flex: 1 }}>
                        <span>Model chi tiết</span>
                        <select
                          value={settings.geminiModel}
                          onChange={(e) =>
                            setSettings((s) => ({ ...s, geminiModel: e.target.value }))
                          }
                        >
                          {liveGeminiModels ? (
                            liveGeminiModels.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))
                          ) : (
                            Array.from(
                              AI_PROVIDERS.find((p) => p.id === 'gemini')!.models.reduce((map, m) => {
                                const tier = m.tier ?? 'Khác';
                                const list = map.get(tier) ?? [];
                                list.push(m);
                                map.set(tier, list);
                                return map;
                              }, new Map<string, Array<{ id: string; label: string }>>()),
                            ).map(([tier, items]) => (
                              <optgroup key={tier} label={tier}>
                                {items.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                              </optgroup>
                            ))
                          )}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="btn ai-sm-btn"
                        style={{ alignSelf: 'flex-end' }}
                        disabled={loadingGeminiModels || !settings.geminiApiKey.trim()}
                        onClick={() => {
                          setLoadingGeminiModels(true);
                          setError(null);
                          void fetchGeminiModels(settings.geminiApiKey)
                            .then((list) => {
                              setLiveGeminiModels(list);
                              setNotice(`Đã tải ${list.length} model từ Google AI Studio.`);
                            })
                            .catch((err: unknown) => {
                              setError(err instanceof Error ? err.message : 'Không tải được DS model.');
                            })
                            .finally(() => setLoadingGeminiModels(false));
                        }}
                      >
                        {loadingGeminiModels ? '…' : '↻ Tải DS'}
                      </button>
                    </div>
                  </div>

                  {/* OTHER PROVIDERS IN CLEAN COLLAPSIBLE DETAILS */}
                  <details className="ai-more-providers">
                    <summary>Provider khác (Groq, OpenRouter, OpenAI, Ollama/Local)</summary>
                    <div className="ai-form" style={{ marginTop: 10 }}>
                      <div className="ai-provider-box">
                        <div className="ai-provider-box-head">
                          <strong>Groq Cloud (Free &amp; Nhanh)</strong>
                          <a className="ai-ext-link" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">
                            Lấy Key ↗
                          </a>
                        </div>
                        <div className="ai-grid-2">
                          <label className="ai-field">
                            <span>API Key</span>
                            <input
                              type={showKey ? 'text' : 'password'}
                              value={settings.groqApiKey}
                              onChange={(e) => setSettings((s) => ({ ...s, groqApiKey: e.target.value }))}
                              placeholder="gsk_..."
                            />
                          </label>
                          <label className="ai-field">
                            <span>Model</span>
                            <select
                              value={settings.groqModel}
                              onChange={(e) => setSettings((s) => ({ ...s, groqModel: e.target.value }))}
                            >
                              {AI_PROVIDERS.find((p) => p.id === 'groq')!.models.map((m) => (
                                <option key={m.id} value={m.id}>{m.label}</option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>

                      <div className="ai-provider-box">
                        <div className="ai-provider-box-head">
                          <strong>OpenRouter</strong>
                          <a className="ai-ext-link" href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">
                            Lấy Key ↗
                          </a>
                        </div>
                        <label className="ai-field">
                          <span>API Key (tự lọc model khả dụng theo key qua /api/v1/models)</span>
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={settings.openrouterApiKey}
                            onChange={(e) => setSettings((s) => ({ ...s, openrouterApiKey: e.target.value }))}
                            placeholder="sk-or-..."
                          />
                        </label>
                        <div className="ai-row-between">
                          <label className="ai-field" style={{ flex: 1 }}>
                            <span>
                              Model{' '}
                              {liveOpenrouterModels
                                ? `(${liveOpenrouterModels.length} model khả dụng)`
                                : '(mặc định)'}
                            </span>
                            <select
                              value={settings.openrouterModel}
                              onChange={(e) => setSettings((s) => ({ ...s, openrouterModel: e.target.value }))}
                            >
                              {(() => {
                                const source =
                                  liveOpenrouterModels ??
                                  AI_PROVIDERS.find((p) => p.id === 'openrouter')!.models;
                                const hasSelected = source.some((m) => m.id === settings.openrouterModel);
                                const grouped = Array.from(
                                  source.reduce((map, m) => {
                                    const tier = m.tier ?? 'Gợi ý mặc định';
                                    const list = map.get(tier) ?? [];
                                    list.push(m);
                                    map.set(tier, list);
                                    return map;
                                  }, new Map<string, ProviderModelOption[]>()),
                                );
                                return (
                                  <>
                                    {!hasSelected && settings.openrouterModel && (
                                      <option value={settings.openrouterModel}>
                                        {settings.openrouterModel}
                                      </option>
                                    )}
                                    {liveOpenrouterModels ? (
                                      grouped.map(([tier, items]) => (
                                        <optgroup key={tier} label={tier}>
                                          {items.map((m) => (
                                            <option key={m.id} value={m.id}>
                                              {m.label}
                                            </option>
                                          ))}
                                        </optgroup>
                                      ))
                                    ) : (
                                      source.map((m) => (
                                        <option key={m.id} value={m.id}>
                                          {m.label}
                                        </option>
                                      ))
                                    )}
                                  </>
                                );
                              })()}
                            </select>
                          </label>
                          <button
                            type="button"
                            className="btn ai-sm-btn"
                            style={{ alignSelf: 'flex-end' }}
                            disabled={loadingOpenrouterModels || !settings.openrouterApiKey.trim()}
                            onClick={() => {
                              const key = settings.openrouterApiKey.trim();
                              setLoadingOpenrouterModels(true);
                              setError(null);
                              void fetchOpenRouterModels(key)
                                .then((list) => {
                                  loadedOpenrouterKeyRef.current = key;
                                  setLiveOpenrouterModels(list);
                                  setSettings((prev) =>
                                    list.some((m) => m.id === prev.openrouterModel)
                                      ? prev
                                      : { ...prev, openrouterModel: list[0].id },
                                  );
                                  setNotice(`Đã tải ${list.length} model khả dụng từ OpenRouter.`);
                                })
                                .catch((err: unknown) => {
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Không tải được DS model OpenRouter.',
                                  );
                                })
                                .finally(() => setLoadingOpenrouterModels(false));
                            }}
                          >
                            {loadingOpenrouterModels ? '…' : '↻ Tải DS'}
                          </button>
                        </div>
                      </div>

                      <div className="ai-provider-box">
                        <div className="ai-provider-box-head">
                          <strong>OpenAI (ChatGPT API)</strong>
                          <a className="ai-ext-link" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">
                            API Keys ↗
                          </a>
                        </div>
                        <div className="ai-grid-2">
                          <label className="ai-field">
                            <span>API Key</span>
                            <input
                              type={showKey ? 'text' : 'password'}
                              value={settings.openaiApiKey}
                              onChange={(e) => setSettings((s) => ({ ...s, openaiApiKey: e.target.value }))}
                              placeholder="sk-..."
                            />
                          </label>
                          <label className="ai-field">
                            <span>Model</span>
                            <select
                              value={settings.openaiModel}
                              onChange={(e) => setSettings((s) => ({ ...s, openaiModel: e.target.value }))}
                            >
                              {AI_PROVIDERS.find((p) => p.id === 'openai')!.models.map((m) => (
                                <option key={m.id} value={m.id}>{m.label}</option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>

                      <div className="ai-provider-box">
                        <div className="ai-provider-box-head">
                          <strong>Custom / Local (Ollama, DeepSeek...)</strong>
                        </div>
                        <div className="ai-grid-2">
                          <label className="ai-field">
                            <span>Base URL</span>
                            <input
                              type="text"
                              value={settings.customBaseUrl}
                              onChange={(e) => setSettings((s) => ({ ...s, customBaseUrl: e.target.value }))}
                              placeholder="http://localhost:11434/v1"
                            />
                          </label>
                          <label className="ai-field">
                            <span>Model</span>
                            <input
                              type="text"
                              value={settings.customModel}
                              onChange={(e) => setSettings((s) => ({ ...s, customModel: e.target.value }))}
                              placeholder="llama3.2"
                            />
                          </label>
                        </div>
                        <label className="ai-field">
                          <span>API Key (tùy chọn)</span>
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={settings.customApiKey}
                            onChange={(e) => setSettings((s) => ({ ...s, customApiKey: e.target.value }))}
                          />
                        </label>
                      </div>
                    </div>
                  </details>

                  <div className="ai-row-between">
                    <label className="ai-radio">
                      <input
                        type="checkbox"
                        checked={showKey}
                        onChange={(e) => setShowKey(e.target.checked)}
                      />
                      Hiện API Key
                    </label>
                    <div className="ai-row-actions">
                      <button type="button" className="btn ai-sm-btn" onClick={handleExportStudioJson}>
                        ⤓ Backup
                      </button>
                      <button
                        type="button"
                        className="btn ai-sm-btn"
                        onClick={() => importInputRef.current?.click()}
                      >
                        ⤒ Import
                      </button>
                      <input
                        ref={importInputRef}
                        type="file"
                        accept="application/json,.json"
                        hidden
                        onChange={(e) => {
                          void handleImportStudioJson(e.target.files?.[0] ?? null);
                          e.target.value = '';
                        }}
                      />
                    </div>
                  </div>
                  <p className="ai-muted-note">
                    🔒 API key cá nhân chỉ lưu cục bộ trên trình duyệt của bạn.
                  </p>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </main>
  );
}
