#!/usr/bin/env node
/**
 * ORZ Games Contributor CLI — optional helper for Unity / Godot / HTML5 WebGL builds.
 *
 * Remember: you don't even HAVE to run this CLI! Simply dropping `config.yml` (+ optional
 * `README.md`) inside `public/games/<game-id>/` next to `index.html` is enough.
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
import {
  detectEngineFromFiles,
  findManifestFile,
  HEX_RE,
  inspectBuildWarnings,
  loadDiscoveredGame,
  MANIFEST_CANDIDATES,
  SKIP_NAMES,
  SLUG_RE,
  titleCaseFromSlug,
  VALID_CATEGORIES,
  VALID_MP_MODES,
  VALID_STATUSES,
  walkGameFiles,
} from './orz-manifest.mjs';

const ROOT_DIR = process.cwd();
const PUBLIC_GAMES_DIR = join(ROOT_DIR, 'public', 'games');
const SRC_GAMES_DIR = join(ROOT_DIR, 'src', 'games');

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

function yamlStr(value) {
  return JSON.stringify(String(value));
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
  --category <name>     arcade | puzzle | action | strategy | casual (default: arcade)
  --engine <name>       Unity | Godot | HTML5 (auto-detected if omitted)
  --mode <mode>         offline | online | both (default: offline)
  --icon <emoji>        Card icon emoji (default: 🎮)
  --accent <#hex>       Accent color hex (default: #38bdf8)
  --entry <file>        Entry HTML filename (default: index.html)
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

  const entry =
    typeof args.entry === 'string' && args.entry.trim()
      ? args.entry.trim().replace(/^\/+/, '')
      : 'index.html';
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

  const copiedFiles = walkGameFiles(destDir);
  const detectedEngine =
    typeof args.engine === 'string' && args.engine.trim()
      ? args.engine.trim()
      : detectEngineFromFiles(copiedFiles);

  const category =
    typeof args.category === 'string' && VALID_CATEGORIES.has(args.category)
      ? args.category
      : 'casual';
  const mode =
    typeof args.mode === 'string' && VALID_MP_MODES.has(args.mode) ? args.mode : 'offline';
  const title =
    typeof args.title === 'string' && args.title.trim() ? args.title.trim() : titleCaseFromSlug(id);
  const accentColor =
    typeof args.accent === 'string' && HEX_RE.test(args.accent.trim())
      ? args.accent.trim()
      : '#38bdf8';
  const icon = typeof args.icon === 'string' && args.icon.trim() ? args.icon.trim() : '🎮';
  const tagline =
    typeof args.tagline === 'string' && args.tagline.trim()
      ? args.tagline.trim()
      : mode === 'offline'
        ? `${title} — built with ${detectedEngine}.`
        : `${title} — ${mode === 'online' ? '1v1 online' : 'solo & 1v1 online'} built with ${detectedEngine}.`;

  const tags = [detectedEngine.toLowerCase(), 'webgl'];
  if (mode !== 'offline') tags.push('multiplayer');

  const configYaml = [
    `title: ${yamlStr(title)}`,
    `tagline: ${yamlStr(tagline)}`,
    `category: ${category} # arcade | puzzle | action | strategy | casual`,
    `engine: ${yamlStr(detectedEngine)}`,
    `mode: ${mode} # offline | online | both`,
    `icon: ${yamlStr(icon)}`,
    `accentColor: ${yamlStr(accentColor)}`,
    ...(entry !== 'index.html' ? [`entry: ${yamlStr(entry)}`] : []),
    `supportsTouch: true`,
    `tags: [${tags.join(', ')}]`,
    `controls:`,
    `  - keys: "Mouse / Touch"`,
    `    action: "Play"`,
    '',
  ].join('\n');

  // A hand-written config inside the export wins — never overwrite it.
  const existingConfig = MANIFEST_CANDIDATES.map((name) => join(destDir, name)).find((p) => existsSync(p));
  if (existingConfig) {
    console.log(`Keeping your existing ${basename(existingConfig)} (not overwritten).`);
  } else {
    writeFileSync(join(destDir, 'config.yml'), configYaml, 'utf8');
  }

  const readmePath = join(destDir, 'README.md');
  if (!existsSync(readmePath)) {
    const readmeContent = [
      `## About ${title}`,
      '',
      `${tagline}`,
      '',
      `### How to Play`,
      `- Edit this \`README.md\` to explain rules, scoring, and tips (automatically rendered below the game stage).`,
      `- Customize \`config.yml\` for icon, controls, category, and \`mode: offline | online | both\`.`,
      '',
    ].join('\n');
    writeFileSync(readmePath, readmeContent, 'utf8');
  }

  const { warnings, totalMb, hasSharedArrayBufferHints } = inspectBuildWarnings(copiedFiles);

  console.log(`\n✓ Imported "${title}" (${detectedEngine}, ${mode}) -> public/games/${id}/`);
  console.log(`  Files: ${copiedFiles.length} (${totalMb.toFixed(2)} MB)`);
  console.log(`  Config: public/games/${id}/config.yml`);
  console.log(`  Guide:  public/games/${id}/README.md`);
  console.log(`  SDK:    /sdk/orz-sdk.js is auto-injected into ${entry} during dev & build.`);
  if (hasSharedArrayBufferHints) {
    console.log('  Threads: detected WASM worker files — COOP/COEP headers are automatically active.');
  }
  for (const warn of warnings) {
    console.warn(`  ⚠ Warning: ${warn}`);
  }
  console.log(`\nNext steps:`);
  console.log(`  1. Edit public/games/${id}/config.yml and public/games/${id}/README.md.`);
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
    const manifestFile = findManifestFile(folderPath);

    if (!manifestFile) {
      if (existsSync(join(folderPath, 'index.html'))) {
        warnings.push(
          `public/games/${dir.name}/ has index.html but no config.yml — add a config.yml so ORZ Games auto-discovers it.`,
        );
      }
      continue;
    }

    let loaded;
    try {
      // Same lenient loader as runtime: a missing title is derived from the
      // folder name, so validate never disagrees with what actually ships.
      loaded = loadDiscoveredGame(dir.name, folderPath);
    } catch (err) {
      errors.push(`public/games/${dir.name}/${manifestFile.name}: ${err.message}`);
      continue;
    }

    const { manifest, raw, files } = loaded;

    if (builtinIds.has(manifest.id)) {
      errors.push(
        `public/games/${dir.name}/${manifestFile.name}: id "${manifest.id}" conflicts with a built-in native game.`,
      );
    }
    if (seenIds.has(manifest.id)) {
      errors.push(
        `public/games/${dir.name}/${manifestFile.name}: duplicate external game id "${manifest.id}".`,
      );
    }
    seenIds.add(manifest.id);

    if (raw.category !== undefined && !VALID_CATEGORIES.has(raw.category)) {
      errors.push(
        `public/games/${dir.name}/${manifestFile.name}: invalid category "${raw.category}" (expected: ${[...VALID_CATEGORIES].join(', ')}).`,
      );
    }
    if (raw.status !== undefined && !VALID_STATUSES.has(raw.status)) {
      errors.push(`public/games/${dir.name}/${manifestFile.name}: invalid status "${raw.status}".`);
    }
    if (
      raw.accentColor !== undefined &&
      (typeof raw.accentColor !== 'string' || !HEX_RE.test(raw.accentColor.trim()))
    ) {
      errors.push(
        `public/games/${dir.name}/${manifestFile.name}: invalid hex accentColor "${raw.accentColor}".`,
      );
    }
    if (raw.mode !== undefined && !VALID_MP_MODES.has(String(raw.mode).trim().toLowerCase())) {
      errors.push(
        `public/games/${dir.name}/${manifestFile.name}: mode must be "offline", "online", or "both".`,
      );
    }
    if (
      raw.multiplayer !== undefined &&
      (typeof raw.multiplayer !== 'object' || !VALID_MP_MODES.has(raw.multiplayer?.mode))
    ) {
      errors.push(
        `public/games/${dir.name}/${manifestFile.name}: multiplayer.mode must be "offline", "online", or "both".`,
      );
    }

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
  console.log(`✓ Validated ${validCount} external WebGL game(s) (${warnings.length} warning(s)).`);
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
