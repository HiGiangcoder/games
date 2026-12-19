import { backendFetch } from '@/lib/backend';
import {
  makeId,
  sendAiChatCompletion,
  type AiAgentStep,
  type AiProviderId,
  type AiProviderSettings,
} from '@/lib/aiStudio';

export interface AgentWorkspaceFile {
  path: string;
  isDir: boolean;
  sizeBytes: number;
}

export interface AgentSandboxStatus {
  ready: boolean;
  quotaGb: number;
  usedGb: number;
  workspaceBytes: number;
  venvBytes: number;
  totalAgentBytes: number;
  hasVenv: boolean;
  searchAllowed: boolean;
  searchConfigured: boolean;
  files: AgentWorkspaceFile[];
}

export interface AgentToolExecResponse {
  ok: boolean;
  tool: string;
  result?: unknown;
  error?: string;
  usedGb?: number;
}

export interface ParsedToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

const KNOWN_AGENT_TOOLS = new Set([
  'list_files',
  'read_file',
  'write_file',
  'edit_file',
  'delete_file',
  'run_python',
  'pip_install',
  'run_node',
  'web_search',
]);

const MAX_TOOL_OUTPUT_CHARS = 6_000;

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export async function getAgentSandboxStatus(): Promise<AgentSandboxStatus> {
  return backendFetch<AgentSandboxStatus>('/api/ai/agent/status');
}

export async function execAgentTool(
  tool: string,
  args: Record<string, unknown>,
): Promise<AgentToolExecResponse> {
  return backendFetch<AgentToolExecResponse>('/api/ai/agent/exec', {
    method: 'POST',
    body: JSON.stringify({ tool, args }),
  });
}

export async function resetAgentSandbox(
  target: 'venv' | 'all',
): Promise<{ ok: boolean; target: 'venv' | 'all'; usedGb: number; quotaGb: number }> {
  return backendFetch(`/api/ai/agent/sandbox?target=${encodeURIComponent(target)}`, {
    method: 'DELETE',
  });
}

export function buildAgentSystemPrompt(
  baseSystemPrompt: string,
  status: AgentSandboxStatus | null,
): string {
  const canSearch = Boolean(status?.searchAllowed && status?.searchConfigured);
  const canUseSandbox = status ? status.ready : true;

  const toolDocs: string[] = [];
  if (canUseSandbox) {
    toolDocs.push(
      `- \`list_files\`: List files/directories in your sandbox workspace.\n  Args: \`{ "path"?: string }\``,
      `- \`read_file\`: Read a text file from your sandbox workspace (optional 1-based line range).\n  Args: \`{ "path": string, "start_line"?: number, "end_line"?: number }\``,
      `- \`write_file\`: Create or overwrite a file in your sandbox workspace (max 2 MB).\n  Args: \`{ "path": string, "content": string }\``,
      `- \`edit_file\`: Replace an exact substring inside an existing workspace file.\n  Args: \`{ "path": string, "target": string, "replacement": string }\``,
      `- \`delete_file\`: Delete a file or subdirectory inside your workspace.\n  Args: \`{ "path": string }\``,
      `- \`run_python\`: Execute Python inside the user's isolated virtual environment (\`venv\`, 20s timeout). Pass either \`path\` (file in workspace) or \`code\` (inline script).\n  Args: \`{ "path"?: string, "code"?: string, "args"?: string[] }\``,
      `- \`pip_install\`: Install 1–8 Python packages into the user's isolated \`venv\` (counts toward Cloud quota, 90s timeout).\n  Args: \`{ "packages": string[] }\``,
      `- \`run_node\`: Execute a JavaScript/ESM script with Node.js inside the workspace (20s timeout).\n  Args: \`{ "path"?: string, "code"?: string, "args"?: string[] }\``,
    );
  }
  if (canSearch) {
    toolDocs.push(
      `- \`web_search\`: Search the web for up-to-date facts, docs, libraries, or answers you are unsure about.\n  Args: \`{ "query": string, "limit"?: number }\``,
    );
  }

  const quotaNote = status
    ? `Sandbox quota: ${status.usedGb.toFixed(3)} GB used / ${status.quotaGb.toFixed(2)} GB total (workspace: ${formatBytesCompact(status.workspaceBytes)}, venv: ${formatBytesCompact(status.venvBytes)}).`
    : 'Sandbox quota is enforced per account on the server.';

  const agentSection = [
    '## Autonomous Agent Mode (ReAct + Verified Tool Calling)',
    'You are operating as a careful, autonomous coding & research agent with real sandboxed tools scoped strictly to this user account.',
    quotaNote,
    '',
    '### Available Tools',
    toolDocs.length > 0 ? toolDocs.join('\n') : '(No tools currently available for this account.)',
    '',
    '### How to Call a Tool',
    'Emit one or more XML blocks with strict JSON inside (no trailing commas, properly escaped strings):',
    '<tool_call>{"name":"TOOL_NAME","arguments":{...}}</tool_call>',
    '',
    'After each turn with `<tool_call>` blocks, the runtime executes them and returns `<tool_result name="...">...</tool_result>` observations.',
    '',
    '### Agent Operating Protocol (SOTA)',
    '1. **Plan briefly** before calling tools. Keep reasoning concise and goal-directed.',
    '2. **Inspect before editing**: use `list_files` / `read_file` when modifying existing files.',
    '3. **Verify every change**: after writing or editing code, execute it (`run_python` / `run_node`) and inspect stdout/stderr.',
    '4. **Self-correct on failure**: if a tool returns an error or non-zero exit code, analyze the cause, fix the code or install missing packages, and re-run.',
    '5. **Be conservative with disk quota**: avoid installing huge unnecessary packages; `venv` and workspace files count directly against the user\'s Cloud quota.',
    canSearch
      ? '6. **Ground facts with `web_search`**: when asked about recent events, unfamiliar APIs, or live documentation, search before answering and cite URLs.'
      : '6. **No web search available**: rely on reasoning and workspace tools; clearly state if you lack live web access.',
    '7. **Never fabricate** file contents, execution outputs, or search results.',
    '8. **Finish cleanly**: once verified, write ONLY your final user-facing response with NO `<tool_call>` tags.',
  ].join('\n');

  return [baseSystemPrompt.trim(), agentSection].filter(Boolean).join('\n\n');
}

function tryParseToolObject(raw: string): ParsedToolCall | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json|tool_call)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!cleaned.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    if (!KNOWN_AGENT_TOOLS.has(name)) return null;
    const rawArgs = parsed.arguments ?? parsed.args ?? {};
    const argsObj =
      rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : {};
    return { name, arguments: argsObj };
  } catch {
    return null;
  }
}

export function parseAgentToolCalls(text: string): { thought: string; calls: ParsedToolCall[] } {
  const calls: ParsedToolCall[] = [];
  const xmlRe = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let thought = text;
  let match: RegExpExecArray | null;

  while ((match = xmlRe.exec(text)) !== null) {
    const parsed = tryParseToolObject(match[1]);
    if (parsed) {
      calls.push(parsed);
      thought = thought.replace(match[0], '');
    }
  }

  // Fallback for weaker/free models emitting fenced JSON tool calls.
  if (calls.length === 0) {
    const fenceRe = /```(?:tool_call|json)\s*\n([\s\S]*?)\n```/gi;
    while ((match = fenceRe.exec(text)) !== null) {
      const parsed = tryParseToolObject(match[1]);
      if (parsed) {
        calls.push(parsed);
        thought = thought.replace(match[0], '');
      }
    }
  }

  return {
    thought: thought.trim(),
    calls,
  };
}

function formatToolResultForModel(res: AgentToolExecResponse): string {
  const payload = res.ok ? { ok: true, result: res.result } : { ok: false, error: res.error };
  let serialized = '';
  try {
    serialized = JSON.stringify(payload, null, 2);
  } catch {
    serialized = String(res.error ?? res.result ?? '');
  }
  if (serialized.length > MAX_TOOL_OUTPUT_CHARS) {
    serialized = serialized.slice(0, MAX_TOOL_OUTPUT_CHARS) + '\n...[output truncated]';
  }
  return serialized;
}

function formatToolOutputForUi(res: AgentToolExecResponse): string {
  if (!res.ok) {
    if (res.result && typeof res.result === 'object') {
      const r = res.result as Record<string, unknown>;
      const parts: string[] = [];
      if (res.error) parts.push(`Lỗi: ${res.error}`);
      if (typeof r.exitCode === 'number') parts.push(`exitCode: ${r.exitCode}`);
      if (r.timedOut) parts.push('⏱ Quá thời gian thực thi');
      if (typeof r.warning === 'string' && r.warning) parts.push(`⚠ ${r.warning}`);
      if (typeof r.stdout === 'string' && r.stdout.trim()) parts.push(`STDOUT:\n${r.stdout.trim()}`);
      if (typeof r.stderr === 'string' && r.stderr.trim()) parts.push(`STDERR:\n${r.stderr.trim()}`);
      if (parts.length > 0) return parts.join('\n\n');
    }
    return res.error || 'Thực thi thất bại.';
  }
  if (res.tool === 'run_python' || res.tool === 'run_node' || res.tool === 'pip_install') {
    const r = (res.result ?? {}) as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof r.exitCode === 'number') {
      parts.push(`exitCode: ${r.exitCode}${typeof r.durationMs === 'number' ? ` · ${r.durationMs}ms` : ''}`);
    }
    if (typeof r.warning === 'string' && r.warning) parts.push(`⚠ ${r.warning}`);
    if (typeof r.stdout === 'string' && r.stdout.trim()) parts.push(r.stdout.trim());
    if (typeof r.stderr === 'string' && r.stderr.trim()) parts.push(`STDERR:\n${r.stderr.trim()}`);
    return parts.join('\n\n') || '(Không có output)';
  }
  try {
    const raw = JSON.stringify(res.result, null, 2);
    return raw.length > 4000 ? raw.slice(0, 4000) + '\n...[truncated]' : raw;
  } catch {
    return String(res.result ?? '');
  }
}

export async function runAiAgentLoop(params: {
  provider: AiProviderId;
  model: string;
  baseSystemPrompt: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  temperature: number;
  settings: AiProviderSettings;
  sandboxStatus: AgentSandboxStatus | null;
  maxSteps?: number;
  signal?: AbortSignal;
  onStepUpdate?: (steps: AiAgentStep[]) => void;
  onStatus?: (statusText: string) => void;
}): Promise<{
  reply: string;
  thinking?: string;
  model: string;
  steps: AiAgentStep[];
}> {
  const {
    provider,
    model,
    baseSystemPrompt,
    messages,
    temperature,
    settings,
    sandboxStatus,
    maxSteps = 10,
    signal,
    onStepUpdate,
    onStatus,
  } = params;

  const systemPrompt = buildAgentSystemPrompt(baseSystemPrompt, sandboxStatus);
  const workingMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [...messages];
  const steps: AiAgentStep[] = [];
  const thoughts: string[] = [];
  let lastCallSignature = '';
  let resolvedModel = model;

  for (let iter = 0; iter < maxSteps; iter += 1) {
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    onStatus?.(iter === 0 ? 'Đang lập kế hoạch…' : `Đang phân tích kết quả (vòng ${iter + 1}/${maxSteps})…`);
    const turn = await sendAiChatCompletion({
      provider,
      model,
      systemPrompt,
      messages: workingMessages,
      temperature,
      settings,
      signal,
    });
    resolvedModel = turn.model;
    if (turn.thinking?.trim()) thoughts.push(turn.thinking.trim());

    const { thought, calls } = parseAgentToolCalls(turn.reply);
    if (calls.length === 0) {
      return {
        reply: turn.reply,
        thinking: thoughts.length > 0 ? thoughts.join('\n\n---\n\n') : undefined,
        model: resolvedModel,
        steps,
      };
    }

    if (thought) thoughts.push(thought);
    workingMessages.push({ role: 'assistant', content: turn.reply });

    const observationParts: string[] = [];
    for (const call of calls) {
      if (signal?.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const signature = `${call.name}:${JSON.stringify(call.arguments)}`;
      const isRepeated = signature === lastCallSignature;
      lastCallSignature = signature;

      const step: AiAgentStep = {
        id: makeId('step'),
        index: steps.length + 1,
        thought: thought || undefined,
        tool: call.name,
        args: call.arguments,
        status: 'running',
      };
      steps.push(step);
      onStepUpdate?.([...steps]);
      onStatus?.(`Đang chạy ${call.name}…`);

      const started = performance.now();
      let execRes: AgentToolExecResponse;
      try {
        execRes = await execAgentTool(call.name, call.arguments);
      } catch (err) {
        execRes = {
          ok: false,
          tool: call.name,
          error: err instanceof Error ? err.message : 'Không gọi được backend Agent.',
        };
      }
      step.durationMs = Math.round(performance.now() - started);
      step.status = execRes.ok ? 'ok' : 'error';
      step.output = formatToolOutputForUi(execRes);
      onStepUpdate?.([...steps]);

      const formatted = formatToolResultForModel(execRes);
      observationParts.push(
        `<tool_result name="${call.name}">\n${formatted}\n</tool_result>`,
      );
      if (isRepeated) {
        observationParts.push(
          '(Hint: You called this exact tool with identical arguments twice in a row. Try a different approach or provide your final answer.)',
        );
      }
    }

    workingMessages.push({
      role: 'user',
      content: observationParts.join('\n\n'),
    });
  }

  // Max steps reached — force a concise final synthesis without tool calls.
  onStatus?.('Đang tổng hợp kết quả cuối cùng…');
  workingMessages.push({
    role: 'user',
    content:
      'You have reached the maximum number of tool calls. Do NOT emit any <tool_call> tags. Summarize what you completed, verified results, and any remaining next steps clearly for the user.',
  });
  const finalTurn = await sendAiChatCompletion({
    provider,
    model,
    systemPrompt: `${baseSystemPrompt.trim()}\n\nSummarize the completed work clearly without emitting any <tool_call> tags.`,
    messages: workingMessages,
    temperature,
    settings,
    signal,
  });
  if (finalTurn.thinking?.trim()) thoughts.push(finalTurn.thinking.trim());

  return {
    reply: finalTurn.reply,
    thinking: thoughts.length > 0 ? thoughts.join('\n\n---\n\n') : undefined,
    model: finalTurn.model,
    steps,
  };
}
