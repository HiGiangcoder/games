/**
 * Shared loader & validator for `public/games/<game-id>/` contributor folders.
 * Supports:
 *   1. `config.yml` / `config.yaml` (recommended, ultra-simple YAML!)
 *   2. `orz-game.json` (JSON alternative, backwards-compatible)
 *   3. Optional `README.md` / `about.md` / `description.md` inside the same folder
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseSimpleYaml } from './simple-yaml.mjs';

export const MANIFEST_CANDIDATES = ['config.yml', 'config.yaml', 'orz-game.json'];
export const README_CANDIDATES = ['README.md', 'readme.md', 'about.md', 'description.md'];
export const SDK_SCRIPT_TAG = '<script src="/sdk/orz-sdk.js"></script>';

export const VALID_CATEGORIES = new Set(['arcade', 'puzzle', 'action', 'strategy', 'casual']);
export const VALID_STATUSES = new Set(['playable', 'beta', 'coming-soon']);
export const VALID_SOURCES = new Set(['webgl', 'iframe', 'native']);
export const VALID_MP_MODES = new Set(['offline', 'online', 'both']);
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const HEX_RE = /^#[0-9a-fA-F]{3,8}$/;
export const SKIP_NAMES = new Set(['.DS_Store', 'Thumbs.db', '.git', '.gitignore']);

export function titleCaseFromSlug(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Native entry component: the single `.tsx` file at the folder root, named
 * after the folder when possible (PascalCase of the slug), else any root .tsx.
 * Returns a folder-relative path like `SnakeGame.tsx`, or null.
 */
export function findNativeEntryComponent(folderPath) {
  if (!existsSync(folderPath)) return null;
  const rootFiles = readdirSync(folderPath, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.tsx$/i.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
  if (rootFiles.length === 0) return null;
  const folderName = folderPath.replace(/[/\\]+$/, '').split(/[/\\]/).pop() ?? '';
  const preferred = `${titleCaseFromSlug(folderName).replace(/ /g, '')}.tsx`;
  return rootFiles.find((name) => name.toLowerCase() === preferred.toLowerCase()) ?? rootFiles[0];
}

export function walkGameFiles(dir, prefix = '') {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_NAMES.has(entry.name)) continue;
    const full = join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...walkGameFiles(full, rel));
    } else if (entry.isFile()) {
      out.push({ rel, full, size: statSync(full).size });
    }
  }
  return out;
}

export function detectEngineFromFiles(files) {
  const rels = files.map((f) => f.rel.toLowerCase());
  if (
    rels.some((r) => r.startsWith('build/') && r.endsWith('.loader.js')) ||
    rels.some((r) => r.startsWith('templatedata/')) ||
    rels.some(
      (r) =>
        r.endsWith('.framework.js') ||
        r.endsWith('.framework.js.br') ||
        r.endsWith('.framework.js.gz'),
    )
  ) {
    return 'Unity';
  }
  if (rels.some((r) => r.endsWith('.pck')) || rels.some((r) => r.includes('godot'))) {
    return 'Godot';
  }
  return 'HTML5';
}

export function inspectBuildWarnings(files) {
  const warnings = [];
  let totalBytes = 0;
  let hasPrecompressed = false;
  let hasUnityWebDecomp = false;
  let hasSharedArrayBufferHints = false;

  for (const f of files) {
    totalBytes += f.size;
    const lower = f.rel.toLowerCase();
    if (
      lower.endsWith('.wasm.br') ||
      lower.endsWith('.data.br') ||
      lower.endsWith('.framework.js.br') ||
      lower.endsWith('.wasm.gz') ||
      lower.endsWith('.data.gz') ||
      lower.endsWith('.framework.js.gz')
    ) {
      hasPrecompressed = true;
    }
    if (lower.endsWith('.unityweb')) {
      hasUnityWebDecomp = true;
    }
    if (lower.endsWith('.worker.js') || lower.endsWith('.audio.worklet.js')) {
      hasSharedArrayBufferHints = true;
    }
  }

  if (hasPrecompressed && !hasUnityWebDecomp) {
    warnings.push(
      'Detected pre-compressed Unity files (.br/.gz) without Decompression Fallback. ' +
        'Production Nginx does not set Content-Encoding on .br/.gz by default — in Unity WebGL Publishing Settings, ' +
        'set Compression Format = Disabled (recommended) or enable Decompression Fallback.',
    );
  }

  const totalMb = totalBytes / (1024 * 1024);
  if (totalMb > 50) {
    warnings.push(
      `Build folder is ${totalMb.toFixed(1)} MB (> 50 MB). Consider stripping unused assets or lowering texture sizes so players load faster.`,
    );
  }

  return { warnings, totalMb, hasSharedArrayBufferHints };
}

export function findManifestFile(folderPath) {
  for (const name of MANIFEST_CANDIDATES) {
    const full = join(folderPath, name);
    if (existsSync(full)) return { name, path: full };
  }
  return null;
}

export function readGameReadme(folderPath, explicitFile) {
  const candidates = explicitFile ? [explicitFile, ...README_CANDIDATES] : README_CANDIDATES;
  for (const rel of candidates) {
    const clean = String(rel).trim().replace(/^\/+/, '');
    if (!clean || clean.includes('..')) continue;
    const full = join(folderPath, clean);
    if (existsSync(full) && statSync(full).isFile()) {
      const content = readFileSync(full, 'utf8').trim();
      if (content) return { file: clean, content };
    }
  }
  return null;
}

/** Extract a clean plain-text summary (first non-heading paragraph) from Markdown for cards/fallback description. */
export function summarizeMarkdown(markdown, maxLen = 220) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const paragraph = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (paragraph.length > 0) break;
      continue;
    }
    if (line.startsWith('#') || line.startsWith('```') || line === '---' || line === '***') {
      if (paragraph.length > 0) break;
      continue;
    }
    const cleaned = line
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*_~]/g, '');
    paragraph.push(cleaned);
  }
  const joined = paragraph.join(' ').replace(/\s+/g, ' ').trim();
  if (!joined) return '';
  return joined.length > maxLen ? `${joined.slice(0, maxLen - 1).trimEnd()}…` : joined;
}

export function parseManifestText(fileName, text) {
  if (fileName.endsWith('.json')) {
    return JSON.parse(text);
  }
  return parseSimpleYaml(text);
}

function normalizeControls(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const idx = item.indexOf(':');
      if (idx > 0) {
        const keys = item.slice(0, idx).trim();
        const action = item.slice(idx + 1).trim();
        if (keys && action) out.push({ keys, action });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const keys = typeof item.keys === 'string' ? item.keys.trim() : '';
      const action = typeof item.action === 'string' ? item.action.trim() : '';
      if (keys && action) out.push({ keys, action });
    }
  }
  return out;
}

export function loadDiscoveredGame(folderName, folderPath, options = {}) {
  const manifestFile = findManifestFile(folderPath);
  if (!manifestFile) return null;

  const parsed = parseManifestText(manifestFile.name, readFileSync(manifestFile.path, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${manifestFile.name} must contain a key-value object at the root.`);
  }

  const raw = parsed;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : folderName;
  if (!SLUG_RE.test(id)) {
    throw new Error(`Invalid kebab-case id "${id}".`);
  }

  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : options.strictTitle
        ? null
        : titleCaseFromSlug(id);
  if (!title) {
    throw new Error('Missing non-empty "title".');
  }

  // Native games (src/games/<id>/): the payload is a React component, not an
  // HTML entry. Detected by an explicit `entry:` ending in .tsx/.ts, or by the
  // caller passing { native: true }.
  const rawEntry = typeof raw.entry === 'string' && raw.entry.trim() ? raw.entry.trim().replace(/^\/+/, '') : null;
  const isNative =
    options.native === true || (rawEntry !== null && /\.(tsx|ts)$/i.test(rawEntry));

  const entry = rawEntry ?? (isNative ? findNativeEntryComponent(folderPath) : 'index.html');
  if (!entry) {
    throw new Error('No entry component found (expected one .tsx file at the folder root, or set `entry:`).');
  }
  const entryFs = join(folderPath, entry);
  const explicitUrl = typeof raw.url === 'string' && raw.url.trim() ? raw.url.trim() : null;
  if (!explicitUrl && !existsSync(entryFs)) {
    throw new Error(`Entry file "${entry}" not found.`);
  }

  const files = walkGameFiles(folderPath);
  const engine =
    typeof raw.engine === 'string' && raw.engine.trim()
      ? raw.engine.trim()
      : detectEngineFromFiles(files);

  const category =
    typeof raw.category === 'string' && VALID_CATEGORIES.has(raw.category)
      ? raw.category
      : 'casual';
  const status =
    typeof raw.status === 'string' && VALID_STATUSES.has(raw.status) ? raw.status : 'playable';
  const source =
    typeof raw.source === 'string' && VALID_SOURCES.has(raw.source)
      ? raw.source
      : isNative
        ? 'native'
        : 'webgl';

  // Accept BOTH shorthand top-level `mode: offline | online | both` AND nested `multiplayer: { mode, showInviteBar }`!
  const rawMp = raw.multiplayer && typeof raw.multiplayer === 'object' ? raw.multiplayer : null;
  const rawMode =
    typeof raw.mode === 'string'
      ? raw.mode.trim().toLowerCase()
      : rawMp && typeof rawMp.mode === 'string'
        ? rawMp.mode.trim().toLowerCase()
        : 'offline';
  const mpMode = VALID_MP_MODES.has(rawMode) ? rawMode : 'offline';
  const showInviteBar =
    typeof raw.showInviteBar === 'boolean'
      ? raw.showInviteBar
      : rawMp && typeof rawMp.showInviteBar === 'boolean'
        ? rawMp.showInviteBar
        : mpMode !== 'offline';
  const maxPlayers =
    rawMp && typeof rawMp.maxPlayers === 'number' && Number.isFinite(rawMp.maxPlayers) && rawMp.maxPlayers >= 2
      ? Math.round(rawMp.maxPlayers)
      : undefined;

  const readmeDoc = readGameReadme(
    folderPath,
    typeof raw.readme === 'string' ? raw.readme : undefined,
  );
  const readmeSummary = readmeDoc ? summarizeMarkdown(readmeDoc.content) : '';

  const tagline =
    typeof raw.tagline === 'string' && raw.tagline.trim()
      ? raw.tagline.trim()
      : readmeSummary || `${title} — built with ${engine}.`;

  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim()
      : readmeSummary || tagline;

  const defaultTags = [engine.toLowerCase(), 'webgl'];
  if (mpMode !== 'offline') defaultTags.push('multiplayer');
  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .filter((t) => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim())
    : defaultTags;

  const accentColor =
    typeof raw.accentColor === 'string' && HEX_RE.test(raw.accentColor.trim())
      ? raw.accentColor.trim()
      : '#38bdf8';

  const icon = typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : '🎮';
  const controls = normalizeControls(raw.controls);
  const injectSdk = raw.injectSdk !== false;

  // Optional minimum play-window size (px). Values are floors: the stage still
  // shrinks to fit smaller screens. Absent dimension = default stage sizing.
  const winRaw =
    raw.window && typeof raw.window === 'object' && !Array.isArray(raw.window) ? raw.window : null;
  const winDim = (v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 240 ? Math.round(v) : undefined;
  const windowSize = winRaw
    ? {
        ...(winDim(winRaw.width) !== undefined ? { width: winDim(winRaw.width) } : {}),
        ...(winDim(winRaw.height) !== undefined ? { height: winDim(winRaw.height) } : {}),
      }
    : undefined;

  // Per-game music playlist: catalog ids only (deduped, max 4). Existence in
  // the runtime catalog is re-checked by the audio engine, so a typo degrades
  // to the hub soundtrack instead of breaking the game.
  const musicPlaylist = (() => {
    if (!Array.isArray(raw.music)) return undefined;
    const out = [];
    for (const item of raw.music) {
      if (typeof item !== 'string') continue;
      const id = item.trim();
      if (!SLUG_RE.test(id) || out.includes(id)) continue;
      out.push(id);
      if (out.length >= 4) break;
    }
    return out.length > 0 ? out : undefined;
  })();

  const manifest = {
    id,
    title,
    tagline,
    description,
    category,
    tags,
    accentColor,
    icon,
    controls,
    supportsTouch: typeof raw.supportsTouch === 'boolean' ? raw.supportsTouch : true,
    status,
    source,
    // Native games have no embed URL; the component is loaded lazily instead.
    ...(isNative && !explicitUrl ? {} : { url: explicitUrl ?? `/games/${folderName}/${entry}` }),
    engine,
    ...(typeof raw.muteBackgroundMusic === 'boolean'
      ? { muteBackgroundMusic: raw.muteBackgroundMusic }
      : {}),
    ...(typeof raw.aspectRatio === 'string' && raw.aspectRatio.trim()
      ? { aspectRatio: raw.aspectRatio.trim() }
      : {}),
    ...(windowSize && Object.keys(windowSize).length > 0 ? { window: windowSize } : {}),
    ...(musicPlaylist ? { music: musicPlaylist } : {}),
    ...(readmeDoc ? { readme: readmeDoc.content } : {}),
    multiplayer: {
      mode: mpMode,
      showInviteBar,
      ...(maxPlayers ? { maxPlayers } : {}),
    },
  };

  return {
    manifest,
    raw,
    folderName,
    folderPath,
    manifestFile: manifestFile.name,
    entry,
    entryFs,
    explicitUrl,
    injectSdk,
    readmeFile: readmeDoc?.file ?? null,
    files,
  };
}

export function scanDiscoveredGames(publicGamesDir) {
  if (!existsSync(publicGamesDir)) return [];
  const entries = readdirSync(publicGamesDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const results = [];
  const seenIds = new Set();

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    const folderPath = join(publicGamesDir, entry.name);
    if (!findManifestFile(folderPath)) continue;

    try {
      const loaded = loadDiscoveredGame(entry.name, folderPath);
      if (!loaded) continue;
      if (seenIds.has(loaded.manifest.id)) {
        console.warn(`[orz-games] Skipping duplicate game id "${loaded.manifest.id}" in "${entry.name}".`);
        continue;
      }
      seenIds.add(loaded.manifest.id);
      results.push(loaded);
    } catch (err) {
      console.warn(
        `[orz-games] Skipping "${entry.name}":`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return results;
}

/**
 * Native games live in `src/games/<id>/` with a `config.yml` beside their
 * React component. Same loader, same defaults — only the payload differs
 * (a `.tsx` entry instead of an exported `index.html`).
 */
export function scanNativeGames(srcGamesDir) {
  if (!existsSync(srcGamesDir)) return [];
  const entries = readdirSync(srcGamesDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const results = [];
  const seenIds = new Set();

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    const folderPath = join(srcGamesDir, entry.name);
    if (!findManifestFile(folderPath)) continue;

    try {
      const loaded = loadDiscoveredGame(entry.name, folderPath, { native: true });
      if (!loaded) continue;
      if (seenIds.has(loaded.manifest.id)) {
        console.warn(`[orz-games] Skipping duplicate native game id "${loaded.manifest.id}" in "${entry.name}".`);
        continue;
      }
      seenIds.add(loaded.manifest.id);
      results.push(loaded);
    } catch (err) {
      console.warn(
        `[orz-games] Skipping native game "${entry.name}":`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return results;
}

/** Idempotently inject `<script src="/sdk/orz-sdk.js"></script>` into an HTML string. */
export function injectSdkIntoHtml(html) {
  if (html.includes('/sdk/orz-sdk.js')) return { html, injected: false };
  if (/<head[^>]*>/i.test(html)) {
    return {
      html: html.replace(/<head([^>]*)>/i, `<head$1>\n    ${SDK_SCRIPT_TAG}`),
      injected: true,
    };
  }
  if (/<\/head>/i.test(html)) {
    return {
      html: html.replace(/<\/head>/i, `    ${SDK_SCRIPT_TAG}\n  </head>`),
      injected: true,
    };
  }
  return { html: `${SDK_SCRIPT_TAG}\n${html}`, injected: true };
}
