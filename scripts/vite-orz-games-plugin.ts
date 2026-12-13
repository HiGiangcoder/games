import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, normalize, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import {
  injectSdkIntoHtml,
  MANIFEST_CANDIDATES,
  README_CANDIDATES,
  scanDiscoveredGames,
  scanNativeGames,
  type LoadedDiscoveredGame,
} from './orz-manifest.mjs';

const VIRTUAL_MODULE_ID = 'virtual:orz-external-games';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_MODULE_ID}`;

const WATCHED_FILES = new Set([...MANIFEST_CANDIDATES, ...README_CANDIDATES]);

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
 * - Auto-injects `<script src="/sdk/orz-sdk.js"></script>` into discovered games' entry HTML
 *   so contributors never have to manually modify their exported `index.html`.
 * - Real 404 for missing game assets instead of SPA index.html fallback.
 */
function createGamesMiddleware(
  publicGamesDir: string,
  getDiscovered: () => LoadedDiscoveredGame[],
) {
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

    // Auto-inject `/sdk/orz-sdk.js` into discovered games' HTML entry point on the fly.
    const lower = targetFile.toLowerCase();
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      const match = getDiscovered().find(
        (g) => g.injectSdk && !g.explicitUrl && resolve(g.entryFs) === targetFile,
      );
      if (match) {
        const { html } = injectSdkIntoHtml(readFileSync(targetFile, 'utf8'));
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(html);
        return;
      }
    }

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
  let outDir = 'dist';
  let cachedGames: LoadedDiscoveredGame[] | null = null;

  const publicGamesDir = () => join(rootDir, 'public', 'games');

  const getDiscovered = (): LoadedDiscoveredGame[] => {
    const cached = cachedGames;
    if (cached) return cached;
    const fresh = scanDiscoveredGames(publicGamesDir());
    cachedGames = fresh;
    return fresh;
  };

  return {
    name: 'orz-games-webgl-plugin',

    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir || 'dist';
      cachedGames = null;
    },

    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) return RESOLVED_VIRTUAL_ID;
      return null;
    },

    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null;
      const games = scanDiscoveredGames(publicGamesDir());
      cachedGames = games;
      const manifests = games.map((g) => g.manifest);
      const nativeGames = scanNativeGames(join(rootDir, 'src', 'games')).map((g) => ({
        manifest: g.manifest,
        folderName: g.folderName,
        entry: g.entry,
      }));
      return (
        `export const DISCOVERED_EXTERNAL_GAMES = ${JSON.stringify(manifests, null, 2)};\n` +
        `export const DISCOVERED_NATIVE_GAMES = ${JSON.stringify(nativeGames, null, 2)};\n`
      );
    },

    configureServer(server) {
      const gamesDir = publicGamesDir();
      server.middlewares.use(createGamesMiddleware(gamesDir, getDiscovered));

      const invalidate = (filePath: string) => {
        const resolved = resolve(filePath);
        if (!resolved.startsWith(resolve(gamesDir))) return;
        const name = basename(resolved);
        if (!WATCHED_FILES.has(name) && !name.toLowerCase().endsWith('.md')) return;
        cachedGames = null;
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
      server.middlewares.use(createGamesMiddleware(publicGamesDir(), getDiscovered));
    },

    closeBundle() {
      // During production build, automatically inject `/sdk/orz-sdk.js` into `dist/games/<folder>/<entry>`
      // so contributors never need to manually edit Unity/Godot exported HTML files.
      const distGamesRoot = resolve(rootDir, outDir, 'games');
      if (!existsSync(distGamesRoot)) return;
      const games = scanDiscoveredGames(publicGamesDir());
      for (const game of games) {
        if (!game.injectSdk || game.explicitUrl) continue;
        const distEntry = join(distGamesRoot, game.folderName, game.entry);
        if (!existsSync(distEntry)) continue;
        const raw = readFileSync(distEntry, 'utf8');
        const { html, injected } = injectSdkIntoHtml(raw);
        if (injected) {
          writeFileSync(distEntry, html, 'utf8');
        }
      }
    },
  };
}
