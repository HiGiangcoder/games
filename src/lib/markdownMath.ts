import { marked } from 'marked';
import katex from 'katex';
import 'katex/contrib/mhchem';

interface MathSegment {
  tex: string;
  display: boolean;
  raw: string;
}

const CODE_PLACEHOLDER_PREFIX = '\uE000CODE';
const MATH_PLACEHOLDER_PREFIX = '\uE001MATH';
const TOKEN_SUFFIX = '\uE010';

function placeholder(prefix: string, index: number): string {
  return `${prefix}${index}${TOKEN_SUFFIX}`;
}

function protectCode(source: string, protectedChunks: string[]): string {
  let result = source;

  const protect = (value: string) => {
    const token = placeholder(CODE_PLACEHOLDER_PREFIX, protectedChunks.length);
    protectedChunks.push(value);
    return token;
  };

  // Fenced code blocks first: 3+ backticks or tildes (handles empty blocks too).
  result = result.replace(/^([ \t]{0,3})(`{3,}|~{3,})[^\n]*\n(?:[\s\S]*?\n)?[ \t]{0,3}\2[ \t]*$/gm, (match) =>
    protect(match),
  );
  // Indented code blocks only at start of document or after a blank line
  // (avoids capturing indented list items containing math).
  result = result.replace(/(^|\n\n)((?:(?: {4}|\t)(?!\s*(?:[-*+]|\d+[.)])\s).*(?:\n|$))+)/g, (_m, lead, block) => {
    return `${lead}${protect(block)}`;
  });
  // Inline code spans: one or more backticks on each side.
  result = result.replace(/(`+)(?!`)(.+?)(?<!`)\1/g, (match) => protect(match));

  return result;
}

function isDigit(char: string | undefined): boolean {
  return char != null && char >= '0' && char <= '9';
}

function isEscaped(source: string, pos: number): boolean {
  let backslashes = 0;
  for (let i = pos - 1; i >= 0 && source[i] === '\\'; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function findUnescaped(source: string, needle: string, from: number): number {
  let pos = from;
  while (pos < source.length) {
    const idx = source.indexOf(needle, pos);
    if (idx === -1) return -1;
    if (!isEscaped(source, idx)) return idx;
    pos = idx + 1;
  }
  return -1;
}

const MATH_ENV_RE =
  /^\\begin\{(equation\*?|align\*?|aligned|gather\*?|gathered|multline\*?|eqnarray\*?|split|cases|rcases|dcases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|array|CD)\}/;

/**
 * Extracts math segments from Markdown source.
 *
 * Supported delimiters:
 *  - display: `$$...$$`, `\[...\]`, and top-level LaTeX math environments (`\begin{align}...\end{align}`, etc.)
 *  - inline:  `$...$`, `\(...\)`
 *
 * Dollar rules avoid treating prices like "$5 and $10" as math while still
 * supporting common LaTeX like "$2x + 1$", "$10\text{ kg}$", and "$ x^2 $".
 */
function extractMath(source: string, segments: MathSegment[]): string {
  let result = '';
  let index = 0;

  const pushSegment = (tex: string, display: boolean, raw: string) => {
    const token = placeholder(MATH_PLACEHOLDER_PREFIX, segments.length);
    segments.push({ tex, display, raw });
    result += token;
  };

  while (index < source.length) {
    const rest = source.slice(index);

    // 1) Display delimiters: $$...$$ and \[...\]
    const displayDollar = rest.startsWith('$$') && !isEscaped(source, index);
    const displayBracket = rest.startsWith('\\[') && !isEscaped(source, index);
    if (displayDollar || displayBracket) {
      const closer = displayDollar ? '$$' : '\\]';
      const start = index + 2;
      const end = findUnescaped(source, closer, start);
      if (end !== -1) {
        const tex = source.slice(start, end);
        if (tex.trim().length > 0) {
          pushSegment(tex, true, source.slice(index, end + closer.length));
          index = end + closer.length;
          continue;
        }
      }
    }

    // 2) Top-level LaTeX math environments without surrounding $$...$$
    if (rest.startsWith('\\begin{') && !isEscaped(source, index)) {
      const envMatch = MATH_ENV_RE.exec(rest);
      if (envMatch) {
        const envName = envMatch[1];
        const endTag = `\\end{${envName}}`;
        const end = source.indexOf(endTag, index + envMatch[0].length);
        if (end !== -1) {
          const fullEnv = source.slice(index, end + endTag.length);
          pushSegment(fullEnv, true, fullEnv);
          index = end + endTag.length;
          continue;
        }
      }
    }

    // 3) Inline \(...\)
    const inlineParen = rest.startsWith('\\(') && !isEscaped(source, index);
    if (inlineParen) {
      const start = index + 2;
      const end = findUnescaped(source, '\\)', start);
      if (end !== -1) {
        const tex = source.slice(start, end);
        if (tex.trim().length > 0 && !/\n\s*\n/.test(tex)) {
          pushSegment(tex, false, source.slice(index, end + 2));
          index = end + 2;
          continue;
        }
      }
    }

    // 4) Inline $...$
    if (source[index] === '$') {
      const prev = index > 0 ? source[index - 1] : undefined;
      const openerOk = prev !== '$' && !isEscaped(source, index) && !isDigit(prev);
      if (openerOk) {
        let searchFrom = index + 1;
        let matched = false;
        while (!matched && searchFrom < source.length) {
          const close = findUnescaped(source, '$', searchFrom);
          if (close === -1) break;
          const tex = source.slice(index + 1, close);
          const next = source[close + 1];
          const closerOk = next !== '$' && !isDigit(next);
          const trimmed = tex.trim();
          const hasBlankLine = /\n\s*\n/.test(tex);
          const hasMathSignal = /[\\^_{}=<>+\-*/|()]/.test(trimmed);
          const paddedOk = (!tex.startsWith(' ') && !tex.endsWith(' ')) || hasMathSignal;
          // Avoid treating currency like "$5 and $10" or "$100 per month" as math,
          // while allowing "$2x + 1$", "$3a^2$", "$10\text{ km}$", "$0 \le x \le 1$".
          const openerNext = trimmed[0];
          const looksLikeCurrency =
            isDigit(openerNext) && /\s+[A-Za-z]{2,}/.test(trimmed) && !/[\\^_{}=<>]/.test(trimmed);
          if (closerOk && trimmed.length > 0 && !hasBlankLine && paddedOk && !looksLikeCurrency) {
            pushSegment(trimmed, false, source.slice(index, close + 1));
            index = close + 1;
            matched = true;
          } else {
            searchFrom = close + 1;
          }
        }
        if (matched) continue;
      }
      // Not math: emit the dollar sign as-is and move on.
      result += '$';
      index += 1;
      continue;
    }

    // Copy a chunk up to the next possible delimiter start.
    const nextDollar = source.indexOf('$', index);
    const nextParen = source.indexOf('\\(', index);
    const nextBracket = source.indexOf('\\[', index);
    const nextBegin = source.indexOf('\\begin{', index);
    const candidates = [nextDollar, nextParen, nextBracket, nextBegin].filter((n) => n !== -1);
    const next = candidates.length ? Math.min(...candidates) : source.length;
    const stop = next === index ? index + 1 : next;
    result += source.slice(index, stop);
    index = stop;
  }

  return result;
}

const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div',
  'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img',
  'input', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 's', 'samp', 'small',
  'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot',
  'th', 'thead', 'tr', 'u', 'ul',
]);

const DROP_WITH_CONTENT_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'applet', 'noscript', 'template', 'svg', 'math',
]);

const ALLOWED_ATTRS = new Set([
  'href', 'src', 'alt', 'title', 'class', 'id', 'align', 'colspan', 'rowspan',
  'start', 'type', 'checked', 'disabled', 'open', 'target', 'rel',
]);

function isSafeUrl(raw: string, allowDataImage: boolean): boolean {
  const value = raw.trim().replace(/[\u0000-\u001f\u007f\s]+/g, '');
  if (!value) return true;
  if (value.startsWith('#') || value.startsWith('/') || value.startsWith('./') || value.startsWith('../')) {
    return !value.startsWith('//');
  }
  const lower = value.toLowerCase();
  if (lower.startsWith('http:') || lower.startsWith('https:') || lower.startsWith('mailto:')) {
    return true;
  }
  if (allowDataImage && /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.test(value)) {
    return true;
  }
  return false;
}

function sanitizeMarkdownHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const cleanNode = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (DROP_WITH_CONTENT_TAGS.has(tag)) {
        el.remove();
        continue;
      }
      if (!ALLOWED_TAGS.has(tag)) {
        // Unwrap unknown tags, preserving safe text/children.
        cleanNode(el);
        while (el.firstChild) {
          node.insertBefore(el.firstChild, el);
        }
        el.remove();
        continue;
      }

      if (tag === 'input' && el.getAttribute('type')?.toLowerCase() !== 'checkbox') {
        el.remove();
        continue;
      }

      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || !ALLOWED_ATTRS.has(name)) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (name === 'href' && !isSafeUrl(attr.value, false)) {
          el.removeAttribute(attr.name);
        } else if (name === 'src' && !isSafeUrl(attr.value, tag === 'img')) {
          el.removeAttribute(attr.name);
        }
      }

      if (tag === 'a') {
        const href = el.getAttribute('href') ?? '';
        if (/^https?:/i.test(href)) {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      } else if (tag === 'input') {
        el.setAttribute('disabled', '');
      }

      cleanNode(el);
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

function normalizeTexForKatex(tex: string): string {
  // KaTeX does not natively support eqnarray / multline; map them cleanly to align/gathered.
  return tex
    .replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{multline\*?\}/g, '\\begin{gathered}')
    .replace(/\\end\{multline\*?\}/g, '\\end{gathered}');
}

function renderMathSegment(segment: MathSegment, macros: Record<string, string>): string {
  try {
    return katex.renderToString(normalizeTexForKatex(segment.tex), {
      displayMode: segment.display,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      macros,
    });
  } catch {
    return segment.raw;
  }
}

/**
 * Renders Markdown with KaTeX math. Math inside code spans/fences is left
 * untouched, code blocks are parsed normally by marked, user HTML is sanitized
 * to prevent XSS, and unparseable math is kept as its original delimited text.
 */
export function renderMarkdownWithMath(source: string): string {
  const normalized = source.replace(/\r\n?/g, '\n');
  const protectedCode: string[] = [];
  const withoutCode = protectCode(normalized, protectedCode);

  const segments: MathSegment[] = [];
  let withMathPlaceholders = extractMath(withoutCode, segments);

  // Restore code BEFORE marked.parse so fenced/indented/inline code is parsed
  // into <pre><code> / <code> with proper HTML escaping.
  for (let i = protectedCode.length - 1; i >= 0; i -= 1) {
    withMathPlaceholders = withMathPlaceholders
      .split(placeholder(CODE_PLACEHOLDER_PREFIX, i))
      .join(protectedCode[i]);
  }

  const parsed = marked.parse(withMathPlaceholders, { gfm: true, breaks: true });
  let html = sanitizeMarkdownHtml(typeof parsed === 'string' ? parsed : '');

  const macros: Record<string, string> = {};
  for (let i = 0; i < segments.length; i += 1) {
    html = html
      .split(placeholder(MATH_PLACEHOLDER_PREFIX, i))
      .join(renderMathSegment(segments[i], macros));
  }

  return html;
}

/**
 * Splits a Markdown document into presentation slides on standalone `---` lines,
 * ignoring `---` inside fenced code blocks and stripping optional leading YAML frontmatter.
 */
export function splitMarkdownSlides(source: string): string[] {
  const normalized = source.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  let startLine = 0;

  // Skip leading YAML frontmatter (`---` on line 0 closed by `---`).
  if (lines.length >= 3 && lines[0].trim() === '---') {
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i].trim() === '---') {
        startLine = i + 1;
        break;
      }
    }
  }

  const slides: string[] = [];
  let current: string[] = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (fenceChar) {
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(trimmed)) {
        fenceChar = null;
        fenceLen = 0;
      }
      current.push(line);
      continue;
    }

    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      fenceChar = fenceMatch[1][0] as '`' | '~';
      fenceLen = fenceMatch[1].length;
      current.push(line);
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      slides.push(current.join('\n').trim());
      current = [];
      continue;
    }

    current.push(line);
  }

  slides.push(current.join('\n').trim());
  const nonEmpty = slides.filter((s) => s.length > 0);
  return nonEmpty.length > 0 ? nonEmpty : [''];
}
