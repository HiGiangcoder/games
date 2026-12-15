import { marked } from 'marked';
import katex from 'katex';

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

  // Fenced blocks first: ```lang ... ``` and ~~~ ... ~~~.
  result = result.replace(/^(```|~~~)[^\n]*\n[\s\S]*?\n\1[ \t]*$/gm, (match) => protect(match));
  // Indented code blocks (4 spaces / tab at line start).
  result = result.replace(/^(?:(?: {4}|\t).*\n?)+/gm, (match) => protect(match));
  // Inline code spans: one or more backticks on each side.
  result = result.replace(/(`+)(?!\s*$)(.+?)\1/g, (match) => protect(match));

  return result;
}

function isDigit(char: string | undefined): boolean {
  return char != null && char >= '0' && char <= '9';
}

/**
 * Extracts math segments from Markdown source.
 *
 * Supported delimiters (common in AI-chat markdown):
 *  - display: `$$...$$`, `\[...\]`
 *  - inline:  `$...$`, `\(...\)`
 *
 * Dollar rules are deliberately conservative to avoid treating prices like
 * "$5 and $10" as math: an opening `$` may not be preceded by a digit or `$`,
 * a closing `$` may not be followed by a digit or `$`, and inline math may
 * not span a blank line. Code spans/fences are protected first.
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

    // Display delimiters first (longest match wins).
    const displayDollar = rest.startsWith('$$');
    const displayBracket = rest.startsWith('\\[');
    if (displayDollar || displayBracket) {
      const closer = displayDollar ? '$$' : '\\]';
      const start = index + 2;
      const end = source.indexOf(closer, start);
      if (end !== -1) {
        const tex = source.slice(start, end);
        if (tex.trim().length > 0) {
          pushSegment(tex, true, source.slice(index, end + closer.length));
          index = end + closer.length;
          continue;
        }
      }
    }

    const inlineParen = rest.startsWith('\\(');
    if (inlineParen) {
      const start = index + 2;
      const end = source.indexOf('\\)', start);
      if (end !== -1) {
        const tex = source.slice(start, end);
        if (tex.trim().length > 0 && !/\n\s*\n/.test(tex)) {
          pushSegment(tex, false, source.slice(index, end + 2));
          index = end + 2;
          continue;
        }
      }
    }

    if (source[index] === '$') {
      const prev = index > 0 ? source[index - 1] : undefined;
      const openerOk = prev !== '$' && !isDigit(prev);
      if (openerOk) {
        let searchFrom = index + 1;
        let matched = false;
        while (!matched && searchFrom < source.length) {
          const close = source.indexOf('$', searchFrom);
          if (close === -1) break;
          const tex = source.slice(index + 1, close);
          const next = source[close + 1];
          const closerOk = next !== '$' && !isDigit(next);
          const validBody =
            tex.trim().length > 0 && !/\n\s*\n/.test(tex) && !tex.startsWith(' ') && !tex.endsWith(' ');
          // A space right after the opening $ almost always means currency/text.
          const openerNext = source[index + 1];
          const looksLikeCurrency = isDigit(openerNext) && /[A-Za-z]/.test(tex);
          if (closerOk && validBody && !looksLikeCurrency) {
            pushSegment(tex, false, source.slice(index, close + 1));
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
    const candidates = [nextDollar, nextParen, nextBracket].filter((n) => n !== -1);
    const next = candidates.length ? Math.min(...candidates) : source.length;
    const stop = next === index ? index + 1 : next;
    result += source.slice(index, stop);
    index = stop;
  }

  return result;
}

function renderMathSegment(segment: MathSegment): string {
  try {
    return katex.renderToString(segment.tex, {
      displayMode: segment.display,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    return segment.raw;
  }
}

/**
 * Renders Markdown with KaTeX math. Math inside code spans/fences is left
 * untouched, and unparseable math is kept as its original delimited text.
 */
export function renderMarkdownWithMath(source: string): string {
  const protectedCode: string[] = [];
  const withoutCode = protectCode(source, protectedCode);

  const segments: MathSegment[] = [];
  const withPlaceholders = extractMath(withoutCode, segments);

  const parsed = marked.parse(withPlaceholders, { gfm: true, breaks: true });
  let html = typeof parsed === 'string' ? parsed : '';

  segments.forEach((segment, i) => {
    html = html.split(placeholder(MATH_PLACEHOLDER_PREFIX, i)).join(renderMathSegment(segment));
  });
  protectedCode.forEach((code, i) => {
    html = html.split(placeholder(CODE_PLACEHOLDER_PREFIX, i)).join(code);
  });

  return html;
}
