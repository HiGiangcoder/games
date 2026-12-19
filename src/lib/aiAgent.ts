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
  'save_to_cloud',
  'compile_latex',
  'edit_file',
  'delete_file',
  'run_python',
  'pip_install',
  'run_node',
  'web_search',
]);

const MAX_TOOL_OUTPUT_CHARS = 6_000;

const ACTION_INTENT_RE =
  /(tạo|viết|lưu|xuất|sửa|chỉnh|cập nhật|xóa|chạy|thực thi|kiểm tra code|test|cài đặt|cài gói|install|pip|create|write|save|build|generate|make|edit|update|delete|run|execute|script).{0,60}(file|tệp|\.tex|\.md|\.py|\.js|\.mjs|\.ts|\.json|\.csv|latex|beamer|slide|markdown|code|script|python|node|venv|package|thư mục|folder|project)/i;

const CREATE_DOC_INTENT_RE =
  /(tạo|viết|làm|generate|create|write|make)\b.{0,50}\b(latex|beamer|slide|presentation|\.tex|\.md|markdown|file|tệp)/i;

const SEARCH_INTENT_RE =
  /(tìm kiếm|tra cứu|search|google|mới nhất|hiện tại|năm 202[5-9]|tin tức|giá|documentation|docs|thông tin về|so sánh chi tiết|chi tiết về|giải thích sâu)/i;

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
      `- **\`<save_to_cloud name="file.tex" folder="optional-folder">RAW_CONTENT</save_to_cloud>\`**: Create/update a \`.tex\` or \`.md\` file DIRECTLY in the user's Cloud LaTeX/Markdown Workspace (and mirror it in the sandbox). ALWAYS prefer this tag for \`.tex\`, Beamer slides, and \`.md\` documents — NO JSON escaping needed!`,
      `- \`compile_latex\`: Compile a saved \`.tex\` file in the user's LaTeX Workspace with \`xelatex\` or \`pdflatex\` to verify zero errors and zero missing-image warnings. Args: \`{ "fileId"?: string, "name"?: string, "folder"?: string, "engine"?: "xelatex" | "pdflatex" }\``,
      `- **\`<write_file path="relative/path.py">RAW_CONTENT</write_file>\`**: Create or overwrite any file inside the sandbox workspace (NO JSON escaping needed!).`,
      `- \`list_files\`: List files/directories in your sandbox workspace. Args: \`{ "path"?: string }\``,
      `- \`read_file\`: Read a text file from your sandbox workspace. Args: \`{ "path": string, "start_line"?: number, "end_line"?: number }\``,
      `- \`edit_file\`: Replace an exact substring inside an existing workspace file. Args: \`{ "path": string, "target": string, "replacement": string }\``,
      `- \`delete_file\`: Delete a file or subdirectory inside your workspace. Args: \`{ "path": string }\``,
      `- \`run_python\`: Execute Python inside the user's isolated \`venv\` (20s timeout). Args: \`{ "path"?: string, "code"?: string, "args"?: string[] }\``,
      `- \`pip_install\`: Install 1–8 Python packages into the user's isolated \`venv\` (90s timeout). Args: \`{ "packages": string[] }\``,
      `- \`run_node\`: Execute a JavaScript/ESM script with Node.js inside the workspace (20s timeout). Args: \`{ "path"?: string, "code"?: string, "args"?: string[] }\``,
    );
  }
  if (canSearch) {
    toolDocs.push(
      `- \`web_search\`: Search the live web for up-to-date facts, docs, examples, and detailed references. Args: \`{ "query": string, "limit"?: number }\``,
    );
  }

  const quotaNote = status
    ? `Sandbox quota: ${status.usedGb.toFixed(3)} GB used / ${status.quotaGb.toFixed(2)} GB total (workspace: ${formatBytesCompact(status.workspaceBytes)}, venv: ${formatBytesCompact(status.venvBytes)}).`
    : 'Sandbox quota is enforced per account on the server.';

  const examples: string[] = [];
  if (canUseSandbox) {
    examples.push(
      'Example 1 — User asks: "Tạo một file LaTeX Beamer về Docker":\n' +
        '<save_to_cloud name="docker-slides.tex" folder="docker-beamer">\n' +
        '\\documentclass[aspectratio=169]{beamer}\n' +
        '\\usetheme{Madrid}\n' +
        '\\usepackage{iftex}\n' +
        '\\ifPDFTeX\n' +
        '  \\usepackage[utf8]{inputenc}\n' +
        '  \\usepackage[T5]{fontenc}\n' +
        '\\else\n' +
        '  \\usepackage{fontspec}\n' +
        '  \\setsansfont{DejaVu Sans}\n' +
        '\\fi\n' +
        '\\title{Giới thiệu về Docker}\n' +
        '\\author{NTG AI Studio}\n' +
        '\\date{\\today}\n' +
        '\\begin{document}\n' +
        '\\begin{frame}\\titlepage\\end{frame}\n' +
        '% ... 8–12 detailed, informative slides ...\n' +
        '\\end{document}\n' +
        '</save_to_cloud>',
    );
    examples.push(
      'Example 2 — Running code:\n' +
        '<tool_call>{"name":"run_python","arguments":{"code":"print(sum(range(1, 101)))"}}</tool_call>',
    );
  }
  if (canSearch) {
    examples.push(
      'Example 3 — Gathering rich, accurate information with web search:\n' +
        '<tool_call>{"name":"web_search","arguments":{"query":"DevOps best practices CI/CD observability","limit":6}}</tool_call>',
    );
  }

  // Action-first mandate placed BEFORE baseSystemPrompt so open-weight models prioritize tool execution.
  const agentMandate = [
    '# CRITICAL: AUTONOMOUS AGENT MODE IS ACTIVE',
    'You are NOT a plain chatbot. You have REAL server-side tools connected to this user\'s account.',
    '**NEVER** reply with manual step-by-step tutorials like "Để tạo một file, bạn có thể thực hiện các bước sau..." when the user asks you to create, write, edit, save, run, or search something.',
    '**ALWAYS execute the real tool FIRST!** Only after you receive `<tool_result>` confirmation may you summarize what was created/verified.',
    quotaNote,
    '',
    '## Available Tools',
    toolDocs.length > 0 ? toolDocs.join('\n') : '(No tools currently available for this account.)',
    '',
    '## Tool Invocation Formats',
    '1. For creating/saving `.tex` or `.md` files directly to the user\'s LaTeX/Markdown Workspace (PREFERRED — avoids JSON backslash bugs!):',
    '   `<save_to_cloud name="filename.tex" folder="optional-project">FULL FILE CONTENT</save_to_cloud>`',
    '2. For creating/overwriting any code/data file in the sandbox workspace:',
    '   `<write_file path="script.py">FULL FILE CONTENT</write_file>`',
    '3. For all other tools (`list_files`, `read_file`, `edit_file`, `delete_file`, `run_python`, `pip_install`, `run_node`, `web_search`):',
    '   `<tool_call>{"name":"TOOL_NAME","arguments":{...}}</tool_call>`',
    '',
    '## Few-Shot Examples',
    examples.join('\n\n'),
    '',
    '## SOTA Operating Rules',
    '1. **Act, do not instruct**: When asked to create a file (especially LaTeX Beamer or Markdown), immediately emit `<save_to_cloud name="...">...</save_to_cloud>` with COMPLETE, thorough, compilable content (e.g., 8–12 rich slides for a Beamer deck using `\\usepackage{iftex}` with `utf8`+`T5` under `\\ifPDFTeX` and `fontspec`+`\\setsansfont{DejaVu Sans}` under `\\else` so it compiles on both `pdflatex` and `xelatex`). **NEVER** emit `\\includegraphics{...}` for files that do not exist in the user\'s Cloud folder — draw diagrams/flowcharts using `\\usepackage{tikz}` instead! After saving any `.tex` file, call `compile_latex` to verify zero errors and zero missing-image warnings (fix and re-compile if needed).',
    '2. **Inspect before editing**: Call `list_files` / `read_file` before modifying existing workspace files.',
    '3. **Verify code**: After writing Python/Node code, run it (`run_python` / `run_node`) and fix any errors until it succeeds.',
    canSearch
      ? '4. **Search thoroughly when needed**: For factual, technical, documentation, or up-to-date questions, call `web_search` first to collect concrete facts, then write a deep, comprehensive answer citing sources.'
      : '4. **No web search available**: Rely on your knowledge and sandbox tools; be transparent if live web data is unavailable.',
    '5. **Never fabricate** file creation, execution outputs, or search results.',
    '6. **Finish cleanly**: Once all tool calls finish and you have verified results, write a thorough final answer for the user (including clickable workspace path/name if a file was saved) with NO `<tool_call>`, `<write_file>`, or `<save_to_cloud>` tags.',
  ].join('\n');

  return [agentMandate, baseSystemPrompt.trim()].filter(Boolean).join('\n\n---\n\n');
}

function repairLooseJson(raw: string): string {
  // Walk string literals and escape unescaped newlines/tabs and invalid backslash escapes
  // (e.g. LaTeX commands like \documentclass, \usetheme, \begin inside JSON strings).
  let out = '';
  let inString = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (ch === '\n') {
      out += '\\n';
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      continue;
    }
    if (ch === '\\') {
      const next = raw[i + 1];
      if (!next) {
        out += '\\\\';
        continue;
      }
      if ('"\\/bfnrt'.includes(next)) {
        out += '\\' + next;
        i += 1;
        continue;
      }
      if (next === 'u') {
        const hex = raw.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += '\\u' + hex;
          i += 5;
          continue;
        }
        // Invalid \u escape (like \usepackage or \usetheme) -> double backslash!
        out += '\\\\u';
        i += 1;
        continue;
      }
      // Invalid escape (like \d, \b already handled, \i, \e, \s, \p, \c, ...) -> double backslash
      out += '\\\\';
      continue;
    }
    out += ch;
  }
  return out;
}

function tryParseToolObject(raw: string): { call: ParsedToolCall | null; error?: string } {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json|tool_call)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!cleaned.startsWith('{')) {
    return { call: null, error: 'Nội dung trong <tool_call> không phải JSON object.' };
  }
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    try {
      parsed = JSON.parse(repairLooseJson(cleaned)) as Record<string, unknown>;
    } catch (err) {
      return {
        call: null,
        error: `JSON không hợp lệ trong <tool_call>: ${err instanceof Error ? err.message : 'parse error'}. Hãy dùng <save_to_cloud name="...">...</save_to_cloud> hoặc <write_file path="...">...</write_file> khi ghi file có dấu \\ (LaTeX/code).`,
      };
    }
  }
  const name = typeof parsed?.name === 'string' ? parsed.name.trim() : '';
  if (!KNOWN_AGENT_TOOLS.has(name)) {
    return { call: null, error: `Tên tool không hợp lệ: "${name}".` };
  }
  const rawArgs = parsed?.arguments ?? parsed?.args ?? {};
  const argsObj =
    rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : {};
  return { call: { name, arguments: argsObj } };
}

function parseXmlAttr(attrText: string, attrName: string): string | undefined {
  const re = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(attrText);
  const val = (m?.[1] ?? m?.[2] ?? '').trim();
  return val || undefined;
}

function stripOuterFence(content: string): string {
  const trimmed = content.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
  const m = /^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/.exec(trimmed.trim());
  return m ? m[1] : trimmed;
}

export function parseAgentToolCalls(text: string): {
  thought: string;
  calls: ParsedToolCall[];
  parseErrors: string[];
} {
  const calls: ParsedToolCall[] = [];
  const parseErrors: string[] = [];
  let thought = text;
  let match: RegExpExecArray | null;

  // 1) Raw XML <save_to_cloud name="..." folder="...">...</save_to_cloud>
  const saveCloudRe = /<save_to_cloud\b([^>]*)>([\s\S]*?)<\/save_to_cloud>/gi;
  while ((match = saveCloudRe.exec(text)) !== null) {
    const name = parseXmlAttr(match[1], 'name');
    const folder = parseXmlAttr(match[1], 'folder');
    if (name) {
      calls.push({
        name: 'save_to_cloud',
        arguments: {
          name,
          content: stripOuterFence(match[2]),
          ...(folder ? { folder } : {}),
        },
      });
      thought = thought.replace(match[0], '');
    } else {
      parseErrors.push('Thẻ <save_to_cloud> thiếu thuộc tính name="...".');
    }
  }

  // 2) Raw XML <write_file path="...">...</write_file>
  const writeFileRe = /<write_file\b([^>]*)>([\s\S]*?)<\/write_file>/gi;
  while ((match = writeFileRe.exec(text)) !== null) {
    const filePath = parseXmlAttr(match[1], 'path') ?? parseXmlAttr(match[1], 'name');
    if (filePath) {
      calls.push({
        name: 'write_file',
        arguments: {
          path: filePath,
          content: stripOuterFence(match[2]),
        },
      });
      thought = thought.replace(match[0], '');
    } else {
      parseErrors.push('Thẻ <write_file> thiếu thuộc tính path="...".');
    }
  }

  // 3) JSON <tool_call>{...}</tool_call>
  const xmlRe = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  while ((match = xmlRe.exec(text)) !== null) {
    const res = tryParseToolObject(match[1]);
    if (res.call) {
      calls.push(res.call);
      thought = thought.replace(match[0], '');
    } else if (res.error) {
      parseErrors.push(res.error);
    }
  }

  // 4) Fallback for weaker/free models emitting fenced JSON tool calls.
  if (calls.length === 0) {
    const fenceRe = /```(?:tool_call|json)\s*\n([\s\S]*?)\n```/gi;
    while ((match = fenceRe.exec(text)) !== null) {
      const res = tryParseToolObject(match[1]);
      if (res.call) {
        calls.push(res.call);
        thought = thought.replace(match[0], '');
      }
    }
  }

  return {
    thought: thought.trim(),
    calls,
    parseErrors,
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
  if (res.tool === 'save_to_cloud') {
    const r = (res.result ?? {}) as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name : 'file';
    const size = typeof r.sizeBytes === 'number' ? formatBytesCompact(r.sizeBytes) : '';
    const url = typeof r.url === 'string' ? r.url : '';
    return `Đã lưu vào Cloud Workspace: ${name}${size ? ` (${size})` : ''}${url ? `\nLink mở: ${url}` : ''}`;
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
  let nudgeUsed = false;

  const latestUserText =
    [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const canUseSandbox = sandboxStatus ? sandboxStatus.ready : true;
  const canSearch = Boolean(sandboxStatus?.searchAllowed && sandboxStatus?.searchConfigured);

  for (let iter = 0; iter < maxSteps; iter += 1) {
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    onStatus?.(
      iter === 0
        ? 'Đang lập kế hoạch & chọn công cụ…'
        : `Đang phân tích kết quả (vòng ${iter + 1}/${maxSteps})…`,
    );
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

    const { thought, calls, parseErrors } = parseAgentToolCalls(turn.reply);

    if (calls.length === 0) {
      // 1) If the model tried to emit a tool call but it failed to parse, tell it how to fix it.
      if (parseErrors.length > 0 && iter < maxSteps - 1) {
        onStatus?.('Đang sửa định dạng gọi công cụ…');
        workingMessages.push({ role: 'assistant', content: turn.reply });
        workingMessages.push({
          role: 'user',
          content:
            `Tool call parsing failed:\n- ${parseErrors.join('\n- ')}\n` +
            'Please retry immediately using `<save_to_cloud name="file.tex">RAW CONTENT</save_to_cloud>` (for .tex/.md), `<write_file path="file.py">RAW CONTENT</write_file>` (for sandbox files), or strict valid JSON inside `<tool_call>...</tool_call>`.',
        });
        continue;
      }

      // 2) Action nudge: enforce real tool execution if the user asked for an action or search.
      const needsAction = canUseSandbox && (ACTION_INTENT_RE.test(latestUserText) || CREATE_DOC_INTENT_RE.test(latestUserText));
      const needsSearch = canSearch && SEARCH_INTENT_RE.test(latestUserText);
      if (!nudgeUsed && iter === 0 && (needsAction || needsSearch)) {
        nudgeUsed = true;
        onStatus?.('Đang yêu cầu Agent thực thi công cụ thật…');
        workingMessages.push({ role: 'assistant', content: turn.reply });
        if (needsAction && CREATE_DOC_INTENT_RE.test(latestUserText)) {
          workingMessages.push({
            role: 'user',
            content:
              'STOP: Do NOT just give instructions or paste code in chat. Agent Mode is ON and you MUST actually create the file right now using:\n' +
              '<save_to_cloud name="filename.tex" folder="project-folder">\n' +
              'COMPLETE, DETAILED, COMPILABLE CONTENT HERE (for Beamer: 8–12 rich slides using \\usepackage{iftex} with utf8/T5 for pdfLaTeX and fontspec/DejaVu Sans for XeLaTeX, NO missing \\includegraphics files)\n' +
              '</save_to_cloud>\n' +
              'Emit the tag NOW.',
          });
        } else if (needsAction) {
          workingMessages.push({
            role: 'user',
            content:
              'STOP: Do NOT just explain how to do it. Agent Mode is ON and you have real tools. Execute the request NOW using `<save_to_cloud name="...">...</save_to_cloud>`, `<write_file path="...">...</write_file>`, or `<tool_call>{"name":"...","arguments":{...}}</tool_call>`.',
          });
        } else {
          workingMessages.push({
            role: 'user',
            content:
              'Agent Mode Web Search is ON. Before answering, call `<tool_call>{"name":"web_search","arguments":{"query":"...","limit":6}}</tool_call>` to gather comprehensive, accurate, up-to-date information, then write a detailed answer.',
          });
        }
        continue;
      }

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

      const contentLen = typeof call.arguments.content === 'string' ? call.arguments.content.length : 0;
      const uiArgs: Record<string, unknown> =
        (call.name === 'write_file' || call.name === 'save_to_cloud') && contentLen > 600
          ? {
              ...call.arguments,
              content: `${String(call.arguments.content).slice(0, 420)}\n... (${contentLen.toLocaleString()} ký tự)`,
            }
          : call.arguments;

      const signature = `${call.name}:${JSON.stringify(call.arguments)}`;
      const isRepeated = signature === lastCallSignature;
      lastCallSignature = signature;

      const step: AiAgentStep = {
        id: makeId('step'),
        index: steps.length + 1,
        thought: thought || undefined,
        tool: call.name,
        args: uiArgs,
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
      if (execRes.ok && (execRes.tool === 'save_to_cloud' || execRes.tool === 'compile_latex') && execRes.result && typeof execRes.result === 'object') {
        const r = execRes.result as Record<string, unknown>;
        if (typeof r.url === 'string' && r.url) {
          step.linkUrl = r.url;
          step.linkLabel =
            execRes.tool === 'compile_latex' || r.kind === 'tex'
              ? 'Mở trong LaTeX Workspace ↗'
              : 'Mở trong Markdown Workspace ↗';
        }
      }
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
      'You have reached the maximum number of tool calls. Do NOT emit any <tool_call>, <write_file>, or <save_to_cloud> tags. Summarize thoroughly what you completed, verified results, and any saved file links for the user.',
  });
  const finalTurn = await sendAiChatCompletion({
    provider,
    model,
    systemPrompt: `${baseSystemPrompt.trim()}\n\nSummarize the completed work thoroughly without emitting any tool tags.`,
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
