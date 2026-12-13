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
  readme?: string;
  multiplayer?: {
    mode: 'offline' | 'online' | 'both';
    showInviteBar?: boolean;
    maxPlayers?: number;
  };
}

export interface LoadedDiscoveredGame {
  manifest: DiscoveredGameManifest;
  raw: Record<string, unknown>;
  folderName: string;
  folderPath: string;
  manifestFile: string;
  entry: string;
  entryFs: string;
  explicitUrl: string | null;
  injectSdk: boolean;
  readmeFile: string | null;
  files: Array<{ rel: string; full: string; size: number }>;
}

export const MANIFEST_CANDIDATES: readonly string[];
export const README_CANDIDATES: readonly string[];

export function scanDiscoveredGames(publicGamesDir: string): LoadedDiscoveredGame[];
export function injectSdkIntoHtml(html: string): { html: string; injected: boolean };
