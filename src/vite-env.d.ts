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
  export const DISCOVERED_EXTERNAL_GAMES: readonly ExternalGameConfig[];
}
