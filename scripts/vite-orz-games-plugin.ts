import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const VIRTUAL_MODULE_ID = 'virtual:orz-external-games';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_MODULE_ID}`;
const MANIFEST_FILENAME = 'orz-game.json';

const VALID_CATEGORIES = new Set(['arcade', 'puzzle', 'action', 'strategy', 'casual']);
const VALID_STATUSES = new Set(['playable', 'beta', 'coming-soon']);
const VALID_SOURCES = new Set(['webgl', 'iframe']);
const VALID_MP_MODES = new Set(['offline', 'online', 'both']);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface DiscoveredGameManifest {
  id: string;
  title: string;
  tagline: string;
  description: string;
  category: 'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual';
  tags: string[];
  accentColor: string;
  icon: string;
  controls: Array<{ keys: string; action: string }>;
  supportsTouch?: boolean;
  status?: 'playable' | 'beta' | 'coming-soon';
  source: 'webgl' | 'iframe';
  url: string;
  engine?: string;
  muteBackgroundMusic?: boolean;
  aspectRatio?: string;
  multiplayer?: {
    mode: 'offline' | 'online' | 'both';
    showInviteBar?: boolean;
    maxPlayers?: number;
  };
}

function normalizeManifest(
  raw: Record<string, unknown>,
  folderName: string,
  folderPath: string,
): DiscoveredGameManifest | null {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : folderName;
  if (!SLUG_RE.test(id)) {
    console.warn(`[orz-games] Skipping "${folderName}/${MANIFEST_FILENAME}": invalid kebab-case id "${id}".`);
    return null;
  }

  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : null;
  if (!title) {
    console.warn(`[orz-games] Skipping "${folderName}/${MANIFEST_FILENAME}": missing "title".`);
    return null;
  }

  const entryRaw = typeof raw.entry === 'string' && raw.entry.trim() ? raw.entry.trim().replace(/^\/+/, '') : 'index.html';
  const entryFs = join(folderPath, entryRaw);
  const explicitUrl = typeof raw.url === 'string' && raw.url.trim() ? raw.url.trim() : null;
  if (!explicitUrl && !existsSync(entryFs)) {
    console.warn(`[orz-games] Skipping "${folderName}/${MANIFEST_FILENAME}": entry file "${entryRaw}" not found.`);
    return null;
  }

  const url = explicitUrl ?? `/games/${folderName}/${entryRaw}`;
  const category =
    typeof raw.category === 'string' && VALID_CATEGORIES.has(raw.category)
      ? (raw.category as DiscoveredGameManifest['category'])
      : 'casual';
  const status =
    typeof raw.status === 'string' && VALID_STATUSES.has(raw.status)
      ? (raw.status as DiscoveredGameManifest['status'])
      : 'playable';
  const source =
    typeof raw.source === 'string' && VALID_SOURCES.has(raw.source)
      ? (raw.source as DiscoveredGameManifest['source'])
      : 'webgl';

  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())
    : ['webgl'];

  const controls = Array.isArray(raw.controls)
    ? raw.controls
        .filter(
          (c): c is { keys: string; action: string } =>
            Boolean(c && typeof c === 'object' && typeof (c as Record<string, unknown>).keys === 'string' && typeof (c as Record<string, unknown>).action === 'string'),
        )
        .map((c) => ({ keys: c.keys.trim(), action: c.action.trim() }))
    : [];

  let multiplayer: DiscoveredGameManifest['multiplayer'];
  if (raw.multiplayer && typeof raw.multiplayer === 'object') {
    const mp = raw.multiplayer as Record<string, unknown>;
    const mode = typeof mp.mode === 'string' && VALID_MP_MODES.has(mp.mode)
      ? (mp.mode as 'offline' | 'online' | 'both')
      : 'offline';
    multiplayer = {
      mode,
      showInviteBar: typeof mp.showInviteBar === 'boolean' ? mp.showInviteBar : mode !== 'offline',
      ...(typeof mp.maxPlayers === 'number' && Number.isFinite(mp.maxPlayers) && mp.maxPlayers >= 2
        ? { maxPlayers: Math.round(mp.maxPlayers) }
        : {}),
    };
  }

  return {
    id,
    title,
    tagline:
      typeof raw.tagline === 'string' && raw.tagline.trim()
        ? raw.tagline.trim()
        : 'WebGL game hosted on ORZ Games.',
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim()
        : typeof raw.tagline === 'string' && raw.tagline.trim()
          ? raw.tagline.trim()
          : `${title} — exported WebGL build.`,
    category,
    tags,
    accentColor:
      typeof raw.accentColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.accentColor.trim())
        ? raw.accentColor.trim()
        : '#38bdf8',
    icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : '🎮',
    controls,
    supportsTouch: typeof raw.supportsTouch === 'boolean' ? raw.supportsTouch : true,
    status,
    source,
    url,
    ...(typeof raw.engine === 'string' && raw.engine.trim() ? { engine: raw.engine.trim() } : {}),
    ...(typeof raw.muteBackgroundMusic === 'boolean'
      ? { muteBackgroundMusic: raw.muteBackgroundMusic }
      : {}),
    ...(typeof raw.aspectRatio === 'string' && raw.aspectRatio.trim()
      ? { aspectRatio: raw.aspectRatio.trim() }
      : {}),
    ...(multiplayer ? { multiplayer } : {}),
  };
}

function scanExternalManifests(publicGamesDir: string): DiscoveredGameManifest[] {
  if (!existsSync(publicGamesDir)) return [];
  const entries = readdirSync(publicGamesDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const results: DiscoveredGameManifest[] = [];
  const seenIds = new Set<string>();

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    const folderPath = join(publicGamesDir, entry.name);
    const manifestPath = join(folderPath, MANIFEST_FILENAME);
    if (!existsSync(manifestPath)) continue;

    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        console.warn(`[orz-games] Skipping "${entry.name}/${MANIFEST_FILENAME}": root must be a JSON object.`);
        continue;
      }
      const manifest = normalizeManifest(parsed as Record<string, unknown>, entry.name, folderPath);
      if (!manifest) continue;
      if (seenIds.has(manifest.id)) {
        console.warn(`[orz-games] Skipping duplicate game id "${manifest.id}" in "${entry.name}".`);
        continue;
      }
      seenIds.add(manifest.id);
      results.push(manifest);
    } catch (err) {
      console.warn(
        `[orz-games] Failed to parse "${entry.name}/${MANIFEST_FILENAME}":`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return results;
}

function innerMimeType(pathWithoutEncoding: string): string | null {
  const lower = pathWithoutEncoding.toLowerCase();
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.data') || lower.endsWith('.pck') || lower.endsWith('.bin')) {
    return 'application/octet-stream';
  }
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
  return null;
}

/**
 * Mirrors production Nginx `/games/` behavior inside `vite dev` & `vite preview`:
 * - Cross-Origin Isolation headers (COOP/COEP) so Godot 4 & Unity WASM threads work locally.
 * - Proper `Content-Encoding` + inner `Content-Type` for Unity `.br` / `.gz` WebGL outputs.
 * - Real 404 for missing game assets instead of SPA index.html fallback.
 */
function createGamesHeadersMiddleware(publicGamesDir: string) {
  const resolvedRoot = resolve(publicGamesDir);

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url ?? '';
    const pathname = rawUrl.split('?')[0] ?? '';
    if (!pathname.startsWith('/games/')) {
      next();
      return;
    }

    // Cross-Origin Isolation for SharedArrayBuffer (Godot 4 Web threads / Unity WebGL threads)
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-cache');

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(pathname.slice('/games/'.length));
    } catch {
      res.statusCode = 400;
      res.end('Bad request');
      return;
    }

    const candidate = resolve(resolvedRoot, normalize(decodedPath));
    if (!candidate.startsWith(resolvedRoot)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    let targetFile = candidate;
    if (existsSync(targetFile) && statSync(targetFile).isDirectory()) {
      targetFile = join(targetFile, 'index.html');
    }
    if (!existsSync(targetFile)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(`Game asset not found: ${pathname}`);
      return;
    }

    const lower = targetFile.toLowerCase();
    if (lower.endsWith('.br')) {
      res.setHeader('Content-Encoding', 'br');
      const mime = innerMimeType(lower.slice(0, -3));
      if (mime) res.setHeader('Content-Type', mime);
    } else if (lower.endsWith('.gz')) {
      res.setHeader('Content-Encoding', 'gzip');
      const mime = innerMimeType(lower.slice(0, -3));
      if (mime) res.setHeader('Content-Type', mime);
    } else if (lower.endsWith('.wasm')) {
      res.setHeader('Content-Type', 'application/wasm');
    }

    next();
  };
}

export function orzGamesPlugin(): Plugin {
  let rootDir = process.cwd();

  const publicGamesDir = () => join(rootDir, 'public', 'games');

  return {
    name: 'orz-games-webgl-plugin',

    configResolved(config) {
      rootDir = config.root;
    },

    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) return RESOLVED_VIRTUAL_ID;
      return null;
    },

    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null;
      const manifests = scanExternalManifests(publicGamesDir());
      return `export const DISCOVERED_EXTERNAL_GAMES = ${JSON.stringify(manifests, null, 2)};\n`;
    },

    configureServer(server) {
      const gamesDir = publicGamesDir();
      server.middlewares.use(createGamesHeadersMiddleware(gamesDir));

      const invalidate = (filePath: string) => {
        if (!filePath.endsWith(MANIFEST_FILENAME)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: 'full-reload' });
      };

      server.watcher.on('add', invalidate);
      server.watcher.on('change', invalidate);
      server.watcher.on('unlink', invalidate);
    },

    configurePreviewServer(server) {
      server.middlewares.use(createGamesHeadersMiddleware(publicGamesDir()));
    },
  };
}
