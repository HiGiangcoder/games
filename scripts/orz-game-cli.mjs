#!/usr/bin/env node
/**
 * ORZ Games Contributor CLI — zero-dependency helper for Unity / Godot / HTML5 WebGL builds.
 *
 * Commands:
 *   npm run game:import -- --src <export-dir> --id <slug> [--title "..."] [--engine Unity|Godot|HTML5] [--mode offline|online|both] [--category arcade] [--force]
 *   npm run game:validate
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ROOT_DIR = process.cwd();
const PUBLIC_GAMES_DIR = join(ROOT_DIR, 'public', 'games');
const SRC_GAMES_DIR = join(ROOT_DIR, 'src', 'games');
const MANIFEST_NAME = 'orz-game.json';
const SDK_SCRIPT_TAG = '<script src="/sdk/orz-sdk.js"></script>';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_RE = /^#[0-9a-fA-F]{3,8}$/;
const VALID_CATEGORIES = new Set(['arcade', 'puzzle', 'action', 'strategy', 'casual']);
const VALID_STATUSES = new Set(['playable', 'beta', 'coming-soon']);
const VALID_MP_MODES = new Set(['offline', 'online', 'both']);
const SKIP_NAMES = new Set(['.DS_Store', 'Thumbs.db', '.git', '.gitignore']);

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') continue;
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        args[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          args[key] = next;
          i++;
        } else {
          args[key] = true;
        }
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function titleCaseFromSlug(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function listBuiltinGameIds() {
  const ids = new Set();
  if (!existsSync(SRC_GAMES_DIR)) return ids;
  for (const entry of readdirSync(SRC_GAMES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
    const metaPath = join(SRC_GAMES_DIR, entry.name, 'meta.ts');
    if (!existsSync(metaPath)) continue;
    const text = readFileSync(metaPath, 'utf8');
    const match = /\bid\s*:\s*['"]([a-z0-9-]+)['"]/.exec(text);
    if (match) ids.add(match[1]);
  }
  return ids;
}

function walkFiles(dir, prefix = '') {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_NAMES.has(entry.name)) continue;
    const full = join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, rel));
    } else if (entry.isFile()) {
      out.push({ rel, full, size: statSync(full).size });
    }
  }
  return out;
}

function detectEngine(files) {
  const rels = files.map((f) => f.rel.toLowerCase());
  if (
    rels.some((r) => r.startsWith('build/') && r.endsWith('.loader.js')) ||
    rels.some((r) => r.startsWith('templatedata/')) ||
    rels.some((r) => r.endsWith('.framework.js') || r.endsWith('.framework.js.br') || r.endsWith('.framework.js.gz'))
  ) {
    return 'Unity';
  }
  if (rels.some((r) => r.endsWith('.pck')) || rels.some((r) => r.includes('godot'))) {
    return 'Godot';
  }
  return 'HTML5';
}

function inspectBuildWarnings(files) {
  const warnings = [];
  let totalBytes = 0;
  let hasPrecompressed = false;
  let hasUnityWebDecomp = false;
  let hasSharedArrayBufferHints = false;

  for (const f of files) {
    totalBytes += f.size;
    const lower = f.rel.toLowerCase();
    if (lower.endsWith('.wasm.br') || lower.endsWith('.data.br') || lower.endsWith('.framework.js.br') ||
        lower.endsWith('.wasm.gz') || lower.endsWith('.data.gz') || lower.endsWith('.framework.js.gz')) {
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

function injectSdkScript(htmlPath) {
  const html = readFileSync(htmlPath, 'utf8');
  if (html.includes('/sdk/orz-sdk.js')) {
    return false;
  }
  let updated;
  if (/<head[^>]*>/i.test(html)) {
    updated = html.replace(/<head([^>]*)>/i, `<head$1>\n    ${SDK_SCRIPT_TAG}`);
  } else if (/<\/head>/i.test(html)) {
    updated = html.replace(/<\/head>/i, `    ${SDK_SCRIPT_TAG}\n  </head>`);
  } else {
    updated = `${SDK_SCRIPT_TAG}\n${html}`;
  }
  writeFileSync(htmlPath, updated, 'utf8');
  return true;
}

function runImport(args) {
  const srcRaw = typeof args.src === 'string' ? args.src : args._[1];
  const idRaw = typeof args.id === 'string' ? args.id : args._[2];

  if (!srcRaw || !idRaw) {
    console.error(`Usage:
  npm run game:import -- --src <export-folder> --id <game-slug> [options]

Options:
  --title <text>        Display title (default: Title Case of --id)
  --tagline <text>      Short one-line hook
  --description <text>  Longer game description
  --category <name>     arcade | puzzle | action | strategy | casual (default: arcade)
  --engine <name>       Unity | Godot | HTML5 (auto-detected if omitted)
  --mode <mode>         offline | online | both (default: offline)
  --icon <emoji>        Card icon emoji (default: 🎮)
  --accent <#hex>       Accent color hex (default: #38bdf8)
  --entry <file>        Entry HTML filename (default: index.html)
  --no-sdk              Do not inject <script src="/sdk/orz-sdk.js"></script>
  --force               Overwrite existing public/games/<id>/ folder`);
    process.exit(1);
  }

  const id = String(idRaw).trim().toLowerCase();
  if (!SLUG_RE.test(id)) {
    console.error(`Error: --id "${id}" must be lowercase kebab-case (e.g. "space-runner").`);
    process.exit(1);
  }

  const builtinIds = listBuiltinGameIds();
  if (builtinIds.has(id)) {
    console.error(`Error: game id "${id}" is already used by a built-in native game.`);
    process.exit(1);
  }

  const srcDir = resolve(srcRaw);
  if (!existsSync(srcDir) || !statSync(srcDir).isDirectory()) {
    console.error(`Error: source directory not found: ${srcDir}`);
    process.exit(1);
  }

  const entry = typeof args.entry === 'string' && args.entry.trim() ? args.entry.trim().replace(/^\/+/, '') : 'index.html';
  if (!existsSync(join(srcDir, entry))) {
    console.error(`Error: entry file "${entry}" was not found inside ${srcDir}`);
    process.exit(1);
  }

  const destDir = join(PUBLIC_GAMES_DIR, id);
  if (existsSync(destDir)) {
    if (!args.force) {
      console.error(`Error: destination already exists: ${destDir}\nPass --force to overwrite it.`);
      process.exit(1);
    }
    rmSync(destDir, { recursive: true, force: true });
  }

  mkdirSync(destDir, { recursive: true });
  cpSync(srcDir, destDir, {
    recursive: true,
    filter: (sourcePath) => !SKIP_NAMES.has(basename(sourcePath)),
  });

  const copiedFiles = walkFiles(destDir);
  const detectedEngine =
    typeof args.engine === 'string' && args.engine.trim() ? args.engine.trim() : detectEngine(copiedFiles);

  const category =
    typeof args.category === 'string' && VALID_CATEGORIES.has(args.category) ? args.category : 'arcade';
  const mode =
    typeof args.mode === 'string' && VALID_MP_MODES.has(args.mode) ? args.mode : 'offline';
  const title =
    typeof args.title === 'string' && args.title.trim() ? args.title.trim() : titleCaseFromSlug(id);
  const accentColor =
    typeof args.accent === 'string' && HEX_RE.test(args.accent.trim()) ? args.accent.trim() : '#38bdf8';
  const icon = typeof args.icon === 'string' && args.icon.trim() ? args.icon.trim() : '🎮';
  const tagline =
    typeof args.tagline === 'string' && args.tagline.trim()
      ? args.tagline.trim()
      : mode === 'offline'
        ? `${title} — built with ${detectedEngine}.`
        : `${title} — ${mode === 'online' ? '1v1 online' : 'solo & 1v1 online'} built with ${detectedEngine}.`;
  const description =
    typeof args.description === 'string' && args.description.trim()
      ? args.description.trim()
      : `${tagline} Exported for WebGL and hosted on ORZ Games.`;

  const tags = [detectedEngine.toLowerCase(), 'webgl'];
  if (mode !== 'offline') tags.push('multiplayer');

  const manifest = {
    id,
    title,
    tagline,
    description,
    category,
    tags,
    accentColor,
    icon,
    engine: detectedEngine,
    source: 'webgl',
    entry,
    status: 'playable',
    supportsTouch: true,
    muteBackgroundMusic: true,
    controls: [
      { keys: 'Mouse / Touch', action: 'Play' },
    ],
    multiplayer: {
      mode,
      showInviteBar: mode !== 'offline',
    },
  };

  writeFileSync(join(destDir, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  let sdkInjected = false;
  if (!args['no-sdk']) {
    sdkInjected = injectSdkScript(join(destDir, entry));
  }

  const { warnings, totalMb, hasSharedArrayBufferHints } = inspectBuildWarnings(copiedFiles);

  console.log(`\n✓ Imported "${title}" (${detectedEngine}, ${mode}) -> public/games/${id}/`);
  console.log(`  Files: ${copiedFiles.length} (${totalMb.toFixed(2)} MB)`);
  console.log(`  Manifest: public/games/${id}/${MANIFEST_NAME}`);
  console.log(
    `  ORZ SDK: ${sdkInjected ? 'injected <script src="/sdk/orz-sdk.js"></script> into ' + entry : 'already present or skipped'}`,
  );
  if (hasSharedArrayBufferHints) {
    console.log('  Threads: detected WASM worker files — COOP/COEP headers are automatically active in dev & prod.');
  }
  for (const warn of warnings) {
    console.warn(`  ⚠ Warning: ${warn}`);
  }
  console.log(`\nNext steps:`);
  console.log(`  1. Customize public/games/${id}/${MANIFEST_NAME} (controls, tagline, icon, tags).`);
  console.log(`  2. Run: npm run game:validate`);
  console.log(`  3. Run: npm run dev  -> open http://localhost:5173/play/${id}\n`);
}

function runValidate() {
  const errors = [];
  const warnings = [];
  const builtinIds = listBuiltinGameIds();
  const seenIds = new Set();
  let validCount = 0;

  if (!existsSync(PUBLIC_GAMES_DIR)) {
    console.log('No public/games/ directory found — nothing to validate.');
    return;
  }

  const dirs = readdirSync(PUBLIC_GAMES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_'))
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const dir of dirs) {
    const folderPath = join(PUBLIC_GAMES_DIR, dir.name);
    const manifestPath = join(folderPath, MANIFEST_NAME);

    if (!existsSync(manifestPath)) {
      if (existsSync(join(folderPath, 'index.html'))) {
        warnings.push(
          `public/games/${dir.name}/ has index.html but no ${MANIFEST_NAME} — it will NOT auto-register unless listed in src/games/external.ts.`,
        );
      }
      continue;
    }

    let raw;
    try {
      raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: invalid JSON (${err.message}).`);
      continue;
    }

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: root must be a JSON object.`);
      continue;
    }

    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : dir.name;
    if (!SLUG_RE.test(id)) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: invalid kebab-case id "${id}".`);
    }
    if (builtinIds.has(id)) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: id "${id}" conflicts with a built-in native game.`);
    }
    if (seenIds.has(id)) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: duplicate external game id "${id}".`);
    }
    seenIds.add(id);

    if (typeof raw.title !== 'string' || !raw.title.trim()) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: missing non-empty "title".`);
    }
    if (raw.category !== undefined && !VALID_CATEGORIES.has(raw.category)) {
      errors.push(
        `public/games/${dir.name}/${MANIFEST_NAME}: invalid category "${raw.category}" (expected: ${[...VALID_CATEGORIES].join(', ')}).`,
      );
    }
    if (raw.status !== undefined && !VALID_STATUSES.has(raw.status)) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: invalid status "${raw.status}".`);
    }
    if (raw.accentColor !== undefined && (typeof raw.accentColor !== 'string' || !HEX_RE.test(raw.accentColor.trim()))) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: invalid hex accentColor "${raw.accentColor}".`);
    }
    if (raw.multiplayer !== undefined) {
      if (typeof raw.multiplayer !== 'object' || !VALID_MP_MODES.has(raw.multiplayer?.mode)) {
        errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: multiplayer.mode must be "offline", "online", or "both".`);
      }
    }

    const entry = typeof raw.entry === 'string' && raw.entry.trim() ? raw.entry.trim().replace(/^\/+/, '') : 'index.html';
    const entryPath = join(folderPath, entry);
    if (!raw.url && !existsSync(entryPath)) {
      errors.push(`public/games/${dir.name}/${MANIFEST_NAME}: entry file "${entry}" does not exist.`);
    } else if (existsSync(entryPath)) {
      const html = readFileSync(entryPath, 'utf8');
      if (!html.includes('/sdk/orz-sdk.js') && !html.includes('orz:score')) {
        warnings.push(
          `public/games/${dir.name}/${entry}: does not reference /sdk/orz-sdk.js (HUD score/storage/multiplayer bridge inactive).`,
        );
      }
    }

    const files = walkFiles(folderPath);
    const buildCheck = inspectBuildWarnings(files);
    for (const w of buildCheck.warnings) {
      warnings.push(`public/games/${dir.name}: ${w}`);
    }

    validCount++;
  }

  for (const w of warnings) console.warn(`⚠ ${w}`);
  for (const e of errors) console.error(`✗ ${e}`);

  if (errors.length > 0) {
    console.error(`\nValidation failed with ${errors.length} error(s).`);
    process.exit(1);
  }
  console.log(`✓ Validated ${validCount} external WebGL game manifest(s) (${warnings.length} warning(s)).`);
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];

if (cmd === 'import') {
  runImport(args);
} else if (cmd === 'validate') {
  runValidate();
} else {
  console.error('Usage: node scripts/orz-game-cli.mjs <import|validate> [options]');
  process.exit(1);
}
