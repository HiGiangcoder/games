/**
 * Built-in preset avatars and client-side square image processor for user avatars.
 * Stored values use either:
 *   - `preset:<id>` for built-in arcade avatars
 *   - `data:image/...` for compressed 96x96 uploaded images
 */

export interface AvatarPreset {
  id: string;
  label: string;
  emoji: string;
  bg: string;
  border: string;
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { id: 'cyber-fox', label: 'Cyber Fox', emoji: '🦊', bg: 'linear-gradient(135deg, #f97316, #db2777)', border: '#fb923c' },
  { id: 'neon-cat', label: 'Neon Cat', emoji: '🐱', bg: 'linear-gradient(135deg, #38bdf8, #6366f1)', border: '#7dd3fc' },
  { id: 'pixel-bot', label: 'Pixel Bot', emoji: '🤖', bg: 'linear-gradient(135deg, #10b981, #0ea5e9)', border: '#34d399' },
  { id: 'astro', label: 'Astronaut', emoji: '🧑‍🚀', bg: 'linear-gradient(135deg, #6366f1, #a855f7)', border: '#a78bfa' },
  { id: 'ninja', label: 'Shadow Ninja', emoji: '🥷', bg: 'linear-gradient(135deg, #334155, #0f172a)', border: '#94a3b8' },
  { id: 'dragon', label: 'Arcade Dragon', emoji: '🐉', bg: 'linear-gradient(135deg, #059669, #eab308)', border: '#4ade80' },
  { id: 'crown', label: 'Champion', emoji: '👑', bg: 'linear-gradient(135deg, #f59e0b, #ef4444)', border: '#fbbf24' },
  { id: 'rocket', label: 'Star Pilot', emoji: '🚀', bg: 'linear-gradient(135deg, #0284c7, #7c3aed)', border: '#38bdf8' },
  { id: 'alien', label: 'Space Invader', emoji: '👾', bg: 'linear-gradient(135deg, #a855f7, #ec4899)', border: '#e879f9' },
  { id: 'ghost', label: 'Neon Ghost', emoji: '👻', bg: 'linear-gradient(135deg, #06b6d4, #3b82f6)', border: '#67e8f9' },
  { id: 'wizard', label: 'Cyber Mage', emoji: '🧙', bg: 'linear-gradient(135deg, #7c3aed, #2563eb)', border: '#c084fc' },
  { id: 'gamepad', label: 'Pro Gamer', emoji: '🎮', bg: 'linear-gradient(135deg, #14b8a6, #6366f1)', border: '#2dd4bf' },
];

export const AVATAR_PRESET_PREFIX = 'preset:';
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const TARGET_SIZE_PX = 96;

export function presetValue(id: string): string {
  return `${AVATAR_PRESET_PREFIX}${id}`;
}

export function findAvatarPreset(value: string | null | undefined): AvatarPreset | null {
  if (!value || !value.startsWith(AVATAR_PRESET_PREFIX)) return null;
  const id = value.slice(AVATAR_PRESET_PREFIX.length);
  return AVATAR_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function isImageAvatar(value: string | null | undefined): value is string {
  if (!value) return false;
  return (
    value.startsWith('data:image/') ||
    value.startsWith('https://') ||
    value.startsWith('http://')
  );
}

/**
 * Center-crop and compress an uploaded image file into a tiny 96x96 WebP/JPEG data URL
 * suitable for localStorage, Supabase user_metadata, and profile syncing.
 */
export async function processAvatarUpload(file: File): Promise<{ dataUrl?: string; error?: string }> {
  if (!file.type.startsWith('image/')) {
    return { error: 'Please select a valid image file (PNG, JPG, WebP, GIF).' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { error: 'Image is too large (max 5 MB).' };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    if (side <= 0) return { error: 'Invalid image dimensions.' };

    const sx = Math.floor(((img.naturalWidth || img.width) - side) / 2);
    const sy = Math.floor(((img.naturalHeight || img.height) - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE_PX;
    canvas.height = TARGET_SIZE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { error: 'Could not process image in this browser.' };

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);

    let dataUrl = canvas.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    }
    return { dataUrl };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to process avatar image.' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
