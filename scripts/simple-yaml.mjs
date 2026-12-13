/**
 * Zero-dependency YAML parser for contributor `config.yml` game manifests.
 * Supports: comments (#), scalars (string/quoted/bool/number/null), inline arrays `[a, b]`,
 * block arrays (`- value`), arrays of objects (`- keys: WASD\n  action: Move`),
 * nested objects, and block text scalars (`|` / `>`).
 */

function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && quote === '"') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitTopLevel(text, delimiter = ',') {
  const parts = [];
  let current = '';
  let quote = null;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && quote === '"' && i + 1 < text.length) {
        current += text[++i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[' || ch === '{') {
      depth++;
      current += ch;
    } else if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === delimiter && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0 || parts.length > 0) {
    parts.push(current);
  }
  return parts;
}

function parseScalar(raw) {
  const value = raw.trim();
  if (value === '' || value === 'null' || value === '~') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;

  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    if (value.startsWith('"')) {
      try {
        return JSON.parse(value);
      } catch {
        return value.slice(1, -1);
      }
    }
    return value.slice(1, -1).replace(/''/g, "'");
  }

  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .map((item) => parseScalar(item));
  }

  if (value.startsWith('{') && value.endsWith('}')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const pair of splitTopLevel(inner, ',')) {
      const idx = findKeyColon(pair);
      if (idx === -1) continue;
      const k = parseKey(pair.slice(0, idx));
      const v = parseScalar(pair.slice(idx + 1));
      if (k) obj[k] = v;
    }
    return obj;
  }

  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    const num = Number(value);
    if (Number.isFinite(num)) return num;
  }

  return value;
}

function findKeyColon(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ':' && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
      return i;
    }
  }
  return -1;
}

function parseKey(raw) {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function tokenize(source) {
  const rawLines = source.replace(/\r\n?/g, '\n').split('\n');
  const lines = [];
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const withoutComment = stripComment(raw);
    if (withoutComment.trim() === '') continue;
    let indent = 0;
    while (indent < withoutComment.length && withoutComment[indent] === ' ') {
      indent++;
    }
    if (withoutComment[indent] === '\t') {
      throw new Error(`Line ${i + 1}: Tabs are not allowed for indentation in YAML (use spaces).`);
    }
    lines.push({
      lineNo: i + 1,
      indent,
      text: withoutComment.slice(indent).trimEnd(),
      raw,
    });
  }
  return { rawLines, lines };
}

function readBlockScalar(rawLines, startLineNo, parentIndent, folded) {
  const collected = [];
  let blockIndent = null;
  let lineIdx = startLineNo; // 1-based next line index in rawLines is `startLineNo`

  while (lineIdx < rawLines.length) {
    const line = rawLines[lineIdx];
    if (line.trim() === '') {
      collected.push('');
      lineIdx++;
      continue;
    }
    let indent = 0;
    while (indent < line.length && line[indent] === ' ') indent++;
    if (indent <= parentIndent) break;
    if (blockIndent === null) blockIndent = indent;
    collected.push(line.slice(Math.min(blockIndent, indent)));
    lineIdx++;
  }

  while (collected.length > 0 && collected[collected.length - 1] === '') {
    collected.pop();
  }

  const text = folded
    ? collected
        .reduce((acc, item) => {
          if (item === '') return `${acc}\n\n`;
          if (!acc || acc.endsWith('\n\n')) return `${acc}${item}`;
          return `${acc} ${item}`;
        }, '')
        .trim()
    : collected.join('\n');

  return { text, endLineNo: lineIdx };
}

export function parseSimpleYaml(source) {
  const { rawLines, lines } = tokenize(source);
  if (lines.length === 0) return {};

  let pos = 0;

  function skipUntilLine(endLineNo) {
    while (pos < lines.length && lines[pos].lineNo <= endLineNo) {
      pos++;
    }
  }

  function parseBlock(minIndent) {
    if (pos >= lines.length || lines[pos].indent < minIndent) return {};
    const isList = lines[pos].text === '-' || lines[pos].text.startsWith('- ');
    return isList ? parseArray(lines[pos].indent) : parseObject(lines[pos].indent);
  }

  function parseArray(listIndent) {
    const arr = [];
    while (pos < lines.length) {
      const cur = lines[pos];
      if (cur.indent < listIndent) break;
      if (cur.indent > listIndent) {
        throw new Error(`Line ${cur.lineNo}: Unexpected indentation inside list.`);
      }
      if (cur.text !== '-' && !cur.text.startsWith('- ')) break;

      const rest = cur.text === '-' ? '' : cur.text.slice(2).trim();
      pos++;

      if (!rest) {
        if (pos < lines.length && lines[pos].indent > listIndent) {
          arr.push(parseBlock(lines[pos].indent));
        } else {
          arr.push(null);
        }
        continue;
      }

      if (rest === '|' || rest === '>') {
        const block = readBlockScalar(rawLines, cur.lineNo, listIndent, rest === '>');
        skipUntilLine(block.endLineNo);
        arr.push(block.text);
        continue;
      }

      const colonIdx = findKeyColon(rest);
      if (colonIdx !== -1) {
        const obj = {};
        const firstKey = parseKey(rest.slice(0, colonIdx));
        const firstValRaw = rest.slice(colonIdx + 1).trim();
        const itemIndent = listIndent + 2;

        if (firstValRaw === '|' || firstValRaw === '>') {
          const block = readBlockScalar(rawLines, cur.lineNo, itemIndent, firstValRaw === '>');
          skipUntilLine(block.endLineNo);
          obj[firstKey] = block.text;
        } else if (firstValRaw === '') {
          if (pos < lines.length && lines[pos].indent > itemIndent) {
            obj[firstKey] = parseBlock(lines[pos].indent);
          } else {
            obj[firstKey] = null;
          }
        } else {
          obj[firstKey] = parseScalar(firstValRaw);
        }

        // Read sibling keys aligned under this list item
        while (pos < lines.length && lines[pos].indent >= itemIndent) {
          const sib = lines[pos];
          if (sib.text === '-' || sib.text.startsWith('- ')) break;
          const sibColon = findKeyColon(sib.text);
          if (sibColon === -1) {
            throw new Error(`Line ${sib.lineNo}: Expected "key: value" inside list object.`);
          }
          const k = parseKey(sib.text.slice(0, sibColon));
          const vRaw = sib.text.slice(sibColon + 1).trim();
          pos++;
          if (vRaw === '|' || vRaw === '>') {
            const block = readBlockScalar(rawLines, sib.lineNo, sib.indent, vRaw === '>');
            skipUntilLine(block.endLineNo);
            obj[k] = block.text;
          } else if (vRaw === '') {
            if (pos < lines.length && lines[pos].indent > sib.indent) {
              obj[k] = parseBlock(lines[pos].indent);
            } else {
              obj[k] = null;
            }
          } else {
            obj[k] = parseScalar(vRaw);
          }
        }

        arr.push(obj);
      } else {
        arr.push(parseScalar(rest));
      }
    }
    return arr;
  }

  function parseObject(objIndent) {
    const obj = {};
    while (pos < lines.length) {
      const cur = lines[pos];
      if (cur.indent < objIndent) break;
      if (cur.indent > objIndent) {
        throw new Error(`Line ${cur.lineNo}: Unexpected indentation.`);
      }
      if (cur.text === '-' || cur.text.startsWith('- ')) break;

      const colonIdx = findKeyColon(cur.text);
      if (colonIdx === -1) {
        throw new Error(`Line ${cur.lineNo}: Expected "key: value", got "${cur.text}".`);
      }
      const key = parseKey(cur.text.slice(0, colonIdx));
      const valRaw = cur.text.slice(colonIdx + 1).trim();
      pos++;

      if (valRaw === '|' || valRaw === '>') {
        const block = readBlockScalar(rawLines, cur.lineNo, objIndent, valRaw === '>');
        skipUntilLine(block.endLineNo);
        obj[key] = block.text;
      } else if (valRaw === '') {
        if (pos < lines.length && lines[pos].indent > objIndent) {
          obj[key] = parseBlock(lines[pos].indent);
        } else {
          obj[key] = null;
        }
      } else {
        obj[key] = parseScalar(valRaw);
      }
    }
    return obj;
  }

  return parseBlock(lines[0].indent);
}
