import { backendFetchOrNull } from '@/lib/backend';

export interface StorageQuota {
  /** Quota in GB granted by an admin; 0 until one is assigned. */
  quotaGb: number;
}

/**
 * Where a cloud file comes from. The Cloud workspace is the single manager
 * for every file in the product: LaTeX documents saved from the workspace,
 * attachments sent in chats, and direct uploads.
 */
export type CloudFileSource = 'latex' | 'chat' | 'upload';

export const CLOUD_FILE_SOURCES: ReadonlyArray<{
  id: CloudFileSource;
  icon: string;
  name: string;
  description: string;
}> = [
  {
    id: 'latex',
    icon: '📝',
    name: 'LaTeX documents',
    description: 'Documents saved from the LaTeX workspace.',
  },
  {
    id: 'chat',
    icon: '💬',
    name: 'Chat attachments',
    description: 'Files sent in direct and group chats.',
  },
  {
    id: 'upload',
    icon: '📁',
    name: 'Uploads',
    description: 'Files you upload directly to your cloud.',
  },
];

/**
 * Fetch the signed-in account's storage quota. New accounts start at 0 GB;
 * a specific amount is granted by an admin. Falls back to 0 offline.
 */
export async function fetchStorageQuota(): Promise<number> {
  const result = await backendFetchOrNull<StorageQuota>('/api/cloud/quota');
  if (!result || typeof result.quotaGb !== 'number' || !Number.isFinite(result.quotaGb)) {
    return 0;
  }
  return Math.max(0, result.quotaGb);
}
