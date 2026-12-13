/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_FORCE_LOCAL_AUTH?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module 'virtual:orz-external-games' {
  import type { ExternalGameConfig } from '@/games/external';
  import type { GameMeta } from '@/games/types';

  export const DISCOVERED_EXTERNAL_GAMES: readonly ExternalGameConfig[];

  /** Native games discovered from `src/games/<id>/config.yml` (+ their entry component file). */
  export interface DiscoveredNativeGame {
    manifest: GameMeta;
    folderName: string;
    entry: string;
  }

  export const DISCOVERED_NATIVE_GAMES: readonly DiscoveredNativeGame[];
}
