import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AuthModal } from '@/components/AuthModal';
import { UserAvatar } from '@/components/UserAvatar';
import { FriendAction, GroupFriendAction } from '@/components/chat/FriendAction';
import { friendStatusOf, type FriendBundle, type FriendStatus } from '@/lib/friends';
import { getGameById } from '@/games/registry';
import { playSfx } from '@/lib/audioAssets';
import { isAmbientActive, subscribeAmbient, useFreezeMode } from '@/lib/ambientMotion';
import {
  CHAT_ATTACHMENT_MAX_BYTES,
  REPORT_REASON_OPTIONS,
  chatAttachmentUrl,
  formatFileSize,
  isSafeInlineImageMime,
  normalizeChatUsername,
  parseChatContent,
  parseGameInviteMessage,
  reportChatContent,
  searchChatPeers,
  verifyExistingUser,
  type ChatAttachment,
  type ChatGameInvite,
  type ChatPeer,
  type ReportReason,
} from '@/lib/chat';
import { enterMatchAsParticipant, updateInvite } from '@/lib/multiplayer';
import {
  CHAT_STICKERS,
  EMOJI_CATEGORIES,
  encodeStickerMessage,
  isJumboEmojiOnly,
  parseStickerMessage,
} from '@/lib/chatExpressions';
import { validateUsername } from '@/lib/auth';
import {
  getPresenceSnapshot,
  subscribePresence,
  type PresenceSnapshot,
} from '@/lib/presence';
import { createGameStorage } from '@/lib/storage';
import { useChat, type OpenChat } from './ChatProvider';
import './Chat.css';

const chatUiStorage = createGameStorage('chat');
const RAIL_TOP_KEY = 'railTop';
const DEFAULT_RAIL_TOP = 76;
const MIN_RAIL_TOP = 72;
const RAIL_BTN_HEIGHT = 68;
const RAIL_BOTTOM_MARGIN = 12;
const DRAG_THRESHOLD_PX = 6;

function clampRailTop(value: number): number {
  if (typeof window === 'undefined') return DEFAULT_RAIL_TOP;
  const maxTop = Math.max(MIN_RAIL_TOP, window.innerHeight - RAIL_BTN_HEIGHT - RAIL_BOTTOM_MARGIN);
  if (!Number.isFinite(value)) return DEFAULT_RAIL_TOP;
  return Math.round(Math.min(maxTop, Math.max(MIN_RAIL_TOP, value)));
}

/** Higher moon position = brighter golden light (1.0); lower = dimmer (0.14). */
function computeMoonBrightness(railTop: number, viewportHeight: number): number {
  const maxTop = Math.max(
    MIN_RAIL_TOP + 1,
    viewportHeight - RAIL_BTN_HEIGHT - RAIL_BOTTOM_MARGIN,
  );
  const t = Math.min(1, Math.max(0, (railTop - MIN_RAIL_TOP) / (maxTop - MIN_RAIL_TOP)));
  return Number((1 - Math.pow(t, 0.9) * 0.86).toFixed(3));
}

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function isCompactViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 759px)').matches;
}

function stopGameHotkeys(event: KeyboardEvent<HTMLElement>): void {
  // Prevent typing in chat inputs from bubbling up to window game listeners (Snake, Block Stack, etc.).
  event.nativeEvent.stopPropagation();
}

/** Monitor with upward arrow: universally recognizable Share Screen icon. */
function ShareScreenIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8" />
      <path d="M12 17v4" />
      <path d="M12 13V7" />
      <path d="m9 10 3-3 3 3" />
    </svg>
  );
}

/** Single circle knob sliding on a horizontal bar: intuitive volume adjustment icon. */
function VolumeSliderIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="3" y1="12" x2="21" y2="12" />
      <circle cx="14" cy="12" r="4" fill="currentColor" />
    </svg>
  );
}

/** Picture frame icon for attaching images. */
function ImageAttachIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m21 15-4.5-4.5L7 20" />
    </svg>
  );
}

/** Paperclip icon for attaching any file. */
function FileAttachIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m21.44 11.05-8.49 8.49a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.5 3.5 0 0 1 4.95 4.95l-8.49 8.49a1.5 1.5 0 0 1-2.12-2.12l7.78-7.78" />
    </svg>
  );
}

/** Plus icon that rotates cleanly when floating options menu is open. */
function PlusActionIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

/** Playful smiley face icon for Emoji & Sticker picker. */
function SmileEmojiIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8.5 14.5s1.4 2 3.5 2 3.5-2 3.5-2" />
      <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Crisp paper-plane Send icon. */
function SendPaperPlaneIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21.5 3.5 10.5 14.5" />
      <path d="m21.5 3.5-7 17.5-4-6.5-6.5-4 17.5-7Z" />
    </svg>
  );
}

function fileCategoryIcon(name: string, mime: string): string {
  const lowerMime = mime.toLowerCase();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  if (lowerMime.startsWith('image/')) return '🖼️';
  if (lowerMime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv'].includes(ext)) return '🎬';
  if (lowerMime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
    return '🎵';
  }
  if (lowerMime === 'application/pdf' || ext === 'pdf') return '📄';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'tgz'].includes(ext)) return '📦';
  if (['doc', 'docx', 'txt', 'md', 'rtf'].includes(ext)) return '📝';
  if (['xls', 'xlsx', 'csv'].includes(ext)) return '📊';
  if (['ppt', 'pptx'].includes(ext)) return '📽️';
  if (['js', 'ts', 'tsx', 'jsx', 'py', 'json', 'html', 'css', 'sql', 'sh'].includes(ext)) {
    return '💻';
  }
  return '📎';
}

/** Warm golden Full Moon paired with an unmistakable mini chat bubble (chat CLOSED). */
function FullMoonChatIcon() {
  return (
    <svg
      className="chat-moon-svg chat-moon-svg-full"
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="orz-lunar-full-grad" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#fffef4" />
          <stop offset="44%" stopColor="#fde68a" />
          <stop offset="82%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#d97706" />
        </radialGradient>
      </defs>
      {/* Golden Full Moon with subtle lunar maria craters */}
      <circle cx="17" cy="14" r="10.2" fill="url(#orz-lunar-full-grad)" />
      <ellipse cx="13.5" cy="10.6" rx="2.4" ry="2" fill="#92400e" opacity="0.24" />
      <circle cx="20.4" cy="15.8" r="2.7" fill="#92400e" opacity="0.2" />
      <circle cx="19.5" cy="9.2" r="1.4" fill="#92400e" opacity="0.22" />
      <circle cx="15.6" cy="17.6" r="1.5" fill="#92400e" opacity="0.2" />
      <circle cx="17" cy="14" r="10.2" stroke="#fef9c3" strokeOpacity="0.72" strokeWidth="0.85" />

      {/* Unmistakable speech bubble with 3 chat dots nestled at bottom-left */}
      <path
        d="M4.5 16.5C4.5 14.3 6.5 12.6 9.3 12.6H12.7C15.5 12.6 17.5 14.3 17.5 16.5C17.5 18.7 15.5 20.4 12.7 20.4H9.4L6.2 22.8L6.8 20.1C5.4 19.4 4.5 18.1 4.5 16.5Z"
        fill="#0b1533"
        stroke="#fde68a"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <circle cx="8.4" cy="16.5" r="1" fill="#fef3c7" />
      <circle cx="11" cy="16.5" r="1" fill="#fef3c7" />
      <circle cx="13.6" cy="16.5" r="1" fill="#fef3c7" />
    </svg>
  );
}

/** Warm golden Crescent Moon paired with a mini chat bubble (chat OPEN). */
function CrescentMoonChatIcon() {
  return (
    <svg
      className="chat-moon-svg chat-moon-svg-crescent"
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="orz-lunar-crescent-grad" x1="9" y1="4" x2="26" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fffef2" />
          <stop offset="55%" stopColor="#fde68a" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      {/* Graceful golden crescent moon */}
      <path
        d="M23 17.4A8.8 8.8 0 0 1 13.4 7.8a8.8 8.8 0 0 1 .7-3.4A9.8 9.8 0 1 0 26.4 16.7a8.8 8.8 0 0 1-3.4.7Z"
        fill="url(#orz-lunar-crescent-grad)"
      />
      {/* Tiny blue-white star tucked inside the crescent curve */}
      <path
        d="M22.2 7L22.7 8.4L24.1 8.9L22.7 9.4L22.2 10.8L21.7 9.4L20.3 8.9L21.7 8.4Z"
        fill="#e0f2fe"
      />

      {/* Matching chat speech bubble with 3 dots */}
      <path
        d="M4.5 16.5C4.5 14.3 6.5 12.6 9.3 12.6H12.7C15.5 12.6 17.5 14.3 17.5 16.5C17.5 18.7 15.5 20.4 12.7 20.4H9.4L6.2 22.8L6.8 20.1C5.4 19.4 4.5 18.1 4.5 16.5Z"
        fill="#0b1533"
        stroke="#fde68a"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <circle cx="8.4" cy="16.5" r="1" fill="#fef3c7" />
      <circle cx="11" cy="16.5" r="1" fill="#fef3c7" />
      <circle cx="13.6" cy="16.5" r="1" fill="#fef3c7" />
    </svg>
  );
}

interface MoonLightBeam {
  angleRad: number;
  tanSpread: number;
  lengthVmax: number;
  alpha: number;
  breatheMs: number;
  phaseMs: number;
  showDelayMs: number;
  hideDelayMs: number;
  warm: boolean;
}

interface MoonAuraLayer {
  id: number;
  originY: number;
  createdAt: number;
  fadeOutAt: number | null;
  beams: MoonLightBeam[];
}

const MOON_BEAM_SPECS: ReadonlyArray<{
  angle: number;
  spreadDeg: number;
  lengthVmax: number;
  alpha: number;
  breatheMs: number;
  warm: boolean;
}> = [
  { angle: 102, spreadDeg: 5.4, lengthVmax: 76, alpha: 0.29, breatheMs: 6_600, warm: true },
  { angle: 115, spreadDeg: 4.1, lengthVmax: 88, alpha: 0.38, breatheMs: 5_600, warm: false },
  { angle: 127, spreadDeg: 6.6, lengthVmax: 72, alpha: 0.27, breatheMs: 8_200, warm: true },
  { angle: 141, spreadDeg: 3.9, lengthVmax: 94, alpha: 0.4, breatheMs: 6_100, warm: false },
  { angle: 153, spreadDeg: 6.1, lengthVmax: 84, alpha: 0.3, breatheMs: 8_900, warm: true },
  { angle: 166, spreadDeg: 4.4, lengthVmax: 96, alpha: 0.42, breatheMs: 5_400, warm: false },
  { angle: 179, spreadDeg: 6.8, lengthVmax: 90, alpha: 0.31, breatheMs: 9_600, warm: true },
  { angle: 193, spreadDeg: 4.0, lengthVmax: 94, alpha: 0.4, breatheMs: 6_400, warm: false },
  { angle: 205, spreadDeg: 5.8, lengthVmax: 82, alpha: 0.3, breatheMs: 7_900, warm: true },
  { angle: 219, spreadDeg: 4.2, lengthVmax: 86, alpha: 0.36, breatheMs: 5_900, warm: false },
  { angle: 232, spreadDeg: 6.2, lengthVmax: 74, alpha: 0.28, breatheMs: 9_100, warm: true },
  { angle: 246, spreadDeg: 4.1, lengthVmax: 70, alpha: 0.34, breatheMs: 6_900, warm: false },
  { angle: 258, spreadDeg: 5.5, lengthVmax: 64, alpha: 0.26, breatheMs: 7_600, warm: true },
];

const MOON_BEAM_REVEAL_ORDER = [6, 3, 9, 1, 11, 5, 8, 2, 10, 4, 7, 0, 12] as const;
const MOON_FADE_CLEANUP_MS = 1280;
const MOON_FRAME_INTERVAL_MS = 50; // ~20fps is plenty for slow breathing beams and much cheaper to blend

let cachedMoonBeamSprites: { pale: HTMLCanvasElement; warm: HTMLCanvasElement } | null = null;

/** Pre-render a tiny 256x128 feathered optical light cone sprite once (256 KB total). */
function createMoonBeamSprite(warm: boolean): HTMLCanvasElement {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const halfH = height * 0.5;
  const maxTheta = Math.atan2(halfH, width);

  for (let y = 0; y < height; y += 1) {
    const dy = y - halfH + 0.5;
    for (let x = 0; x < width; x += 1) {
      const dx = x + 0.5;
      const r = Math.hypot(dx, dy) / width;
      if (r >= 1) continue;

      const angNorm = Math.abs(Math.atan2(dy, dx)) / maxTheta;
      if (angNorm >= 1) continue;

      // Gaussian-like angular feathering to 0 at cone edge (zero hard edges).
      const ang = Math.pow(Math.cos(angNorm * Math.PI * 0.5), 2.3);
      // Bright rich gold near moon edge (0..14%), steep falloff into blue theme further out.
      const rad =
        r < 0.04 ? 0.62 + 0.38 * (r / 0.04) : Math.pow(1 - (r - 0.04) / 0.96, 3.2);
      const alpha = ang * rad;
      if (alpha <= 0.001) continue;

      const core = Math.pow(ang, 1.8);
      const red = warm ? 245 + 9 * ang : 250 + 5 * ang;
      const green = warm ? 158 + 82 * ang : 204 + 48 * ang;
      const blue = warm ? 11 + 127 * core : 21 + 207 * core;

      const idx = (y * width + x) * 4;
      data[idx] = Math.round(red);
      data[idx + 1] = Math.round(green);
      data[idx + 2] = Math.round(blue);
      data[idx + 3] = Math.round(Math.min(1, alpha) * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function getMoonBeamSprites(): { pale: HTMLCanvasElement; warm: HTMLCanvasElement } {
  if (!cachedMoonBeamSprites) {
    cachedMoonBeamSprites = {
      pale: createMoonBeamSprite(false),
      warm: createMoonBeamSprite(true),
    };
  }
  return cachedMoonBeamSprites;
}

function smoothstep01(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function buildMoonAuraLayer(id: number, originY: number, now: number): MoonAuraLayer {
  const rankByIndex = new Map<number, number>();
  MOON_BEAM_REVEAL_ORDER.forEach((beamIndex, rank) => {
    rankByIndex.set(beamIndex, rank);
  });

  const beams: MoonLightBeam[] = MOON_BEAM_SPECS.map((spec, idx) => {
    const rank = rankByIndex.get(idx) ?? idx;
    const angleDeg = spec.angle + (Math.random() - 0.5) * 2.8;
    return {
      angleRad: (angleDeg * Math.PI) / 180,
      tanSpread: Math.tan((spec.spreadDeg * Math.PI) / 180),
      lengthVmax: spec.lengthVmax,
      alpha: spec.alpha,
      breatheMs: spec.breatheMs,
      phaseMs: ((idx * 0.61803398875) % 1) * spec.breatheMs * 2,
      showDelayMs: rank * 52,
      hideDelayMs: (MOON_BEAM_SPECS.length - 1 - rank) * 44,
      warm: spec.warm,
    };
  });

  return { id, originY, createdAt: now, fadeOutAt: null, beams };
}

/**
 * Single lightweight soft-resolution <canvas> renderer for the Full Moon's golden light beams
 * (z-index: 1, screen-blended). Replaces 13 huge CSS GPU compositor layers (~80-300 MB VRAM)
 * with ONE ~2 MB canvas and pauses automatically when hidden or when chat is open.
 */
function MoonRaysBackdrop({
  railTop,
  visible,
  dragging,
  brightness,
}: {
  railTop: number;
  visible: boolean;
  dragging: boolean;
  brightness: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layersRef = useRef<MoonAuraLayer[]>([]);
  const layerSeqRef = useRef(0);
  const activeLayerIdRef = useRef<number | null>(null);
  const activeOriginYRef = useRef<number | null>(null);
  const targetBrightnessRef = useRef(brightness);
  const currentBrightnessRef = useRef(brightness);
  const wakeLoopRef = useRef<(() => void) | null>(null);

  targetBrightnessRef.current = brightness;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (
      !canvas ||
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const sprites = getMoonBeamSprites();

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let scale = 0.5;
    let rafId = 0;
    let lastDrawAt = 0;
    let disposed = false;
    let ambientActive = isAmbientActive();

    const resize = () => {
      vw = Math.max(1, window.innerWidth);
      vh = Math.max(1, window.innerHeight);
      // Soft backing buffer capped at 760px longest side (~1.2 MB VRAM even on 4K Retina!).
      scale = Math.min(0.75, Math.max(0.35, 760 / Math.max(vw, vh, 1)));
      const targetW = Math.max(1, Math.round(vw * scale));
      const targetH = Math.max(1, Math.round(vh * scale));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      lastDrawAt = 0;
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      if (disposed) return;
      if (document.hidden) return;

      if (now - lastDrawAt < MOON_FRAME_INTERVAL_MS && lastDrawAt > 0) {
        rafId = window.requestAnimationFrame(drawFrame);
        return;
      }
      lastDrawAt = now;

      // Prune fully dissolved layers.
      const liveLayers = layersRef.current.filter(
        (layer) => layer.fadeOutAt === null || now - layer.fadeOutAt < MOON_FADE_CLEANUP_MS,
      );
      layersRef.current = liveLayers;

      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, vw, vh);

      if (liveLayers.length === 0) {
        return; // Sleep at 0% CPU/GPU when no moonlight layers are visible.
      }

      // Smoothly interpolate altitude brightness as user drags moon up/down.
      const targetB = targetBrightnessRef.current;
      currentBrightnessRef.current += (targetB - currentBrightnessRef.current) * 0.25;
      const masterB = currentBrightnessRef.current;

      const vmax = Math.max(vw, vh) / 100;
      const originX = vw - 29;
      ctx.globalCompositeOperation = 'screen';

      for (const layer of liveLayers) {
        // 1. Rich golden edge halo concentrated right beside the closed Full Moon.
        const haloBloom = smoothstep01((now - layer.createdAt) / 780);
        const haloFade =
          layer.fadeOutAt === null ? 1 : 1 - smoothstep01((now - layer.fadeOutAt - 60) / 680);
        const haloWave = 0.5 + 0.5 * Math.cos(((now - layer.createdAt) / 7500) * Math.PI);
        const haloAlpha = haloBloom * haloFade * (0.66 + 0.34 * haloWave) * masterB;

        if (haloAlpha > 0.004) {
          const haloRadius = 22 * vmax * (1 + 0.06 * (1 - haloWave));
          const grad = ctx.createRadialGradient(
            originX,
            layer.originY,
            0,
            originX,
            layer.originY,
            haloRadius,
          );
          grad.addColorStop(0, 'rgba(255, 251, 224, 0.56)');
          grad.addColorStop(0.15, 'rgba(253, 224, 71, 0.34)');
          grad.addColorStop(0.34, 'rgba(250, 204, 21, 0.14)');
          grad.addColorStop(0.56, 'rgba(245, 158, 11, 0.04)');
          grad.addColorStop(0.84, 'rgba(245, 158, 11, 0)');
          ctx.globalAlpha = haloAlpha;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(originX, layer.originY, haloRadius, 0, Math.PI * 2);
          ctx.fill();
        }

        // 2. 13 soft optical light beams continuously pulsing bright <-> dark.
        for (const beam of layer.beams) {
          const bloom = smoothstep01((now - layer.createdAt - beam.showDelayMs) / 760);
          if (bloom <= 0.002) continue;
          const fade =
            layer.fadeOutAt === null
              ? 1
              : 1 - smoothstep01((now - layer.fadeOutAt - beam.hideDelayMs) / 560);
          if (fade <= 0.002) continue;

          const wave = 0.5 - 0.5 * Math.cos(((now + beam.phaseMs) / beam.breatheMs) * Math.PI);
          const beamAlpha = beam.alpha * (0.06 + 0.94 * wave) * bloom * fade * masterB;
          if (beamAlpha <= 0.003) continue;

          const len = beam.lengthVmax * vmax * (0.84 + 0.22 * wave);
          const halfH = len * beam.tanSpread * (0.92 + 0.12 * wave);
          const sprite = beam.warm ? sprites.warm : sprites.pale;

          ctx.save();
          ctx.translate(originX, layer.originY);
          ctx.rotate(beam.angleRad);
          ctx.globalAlpha = beamAlpha;
          ctx.drawImage(sprite, 0, -halfH, len, halfH * 2);
          ctx.restore();
        }
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      // At rest we keep the last painted frame and stop requesting frames.
      if (ambientActive) rafId = window.requestAnimationFrame(drawFrame);
    };

    const wakeLoop = () => {
      if (disposed || document.hidden || rafId !== 0) return;
      lastDrawAt = 0;
      rafId = window.requestAnimationFrame(drawFrame);
    };
    wakeLoopRef.current = wakeLoop;

    // One static frame renders on demand; continuous pulsing only while the
    // ambient governor is active.
    const unsubscribeAmbient = subscribeAmbient((next) => {
      ambientActive = next;
      if (next) {
        if (layersRef.current.length > 0) wakeLoop();
      } else if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    });

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (layersRef.current.length > 0) {
        wakeLoop();
      }
    };

    const onResize = () => {
      resize();
      if (layersRef.current.length > 0) wakeLoop();
    };

    resize();
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    if (layersRef.current.length > 0) wakeLoop();

    return () => {
      disposed = true;
      wakeLoopRef.current = null;
      unsubscribeAmbient();
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      activeLayerIdRef.current = null;
      activeOriginYRef.current = null;
      layersRef.current = [];
      return;
    }

    const now = performance.now();

    if (!visible) {
      if (activeLayerIdRef.current !== null) {
        activeLayerIdRef.current = null;
        activeOriginYRef.current = null;
        layersRef.current = layersRef.current.map((layer) =>
          layer.fadeOutAt !== null ? layer : { ...layer, fadeOutAt: now },
        );
        wakeLoopRef.current?.();
      }
      return;
    }

    // While dragging the moon button, keep existing light beams completely stationary.
    if (dragging) return;

    const targetOriginY = railTop + 26;
    const activeY = activeOriginYRef.current;
    if (activeY !== null && Math.abs(targetOriginY - activeY) <= 10) {
      return;
    }

    layerSeqRef.current += 1;
    const nextLayer = buildMoonAuraLayer(layerSeqRef.current, targetOriginY, now);
    activeLayerIdRef.current = nextLayer.id;
    activeOriginYRef.current = targetOriginY;

    const faded = layersRef.current
      .slice(-2)
      .map((layer) => (layer.fadeOutAt !== null ? layer : { ...layer, fadeOutAt: now }));
    layersRef.current = [...faded, nextLayer];
    wakeLoopRef.current?.();
  }, [visible, dragging, railTop]);

  return <canvas ref={canvasRef} className="chat-moon-rays-layer" aria-hidden="true" />;
}

function ScreenVideo({ stream, className }: { stream: MediaStream; className: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    const tryPlay = () => {
      void el.play().catch(() => undefined);
    };
    tryPlay();
    el.addEventListener('loadedmetadata', tryPlay);
    stream.addEventListener('addtrack', tryPlay);
    return () => {
      el.removeEventListener('loadedmetadata', tryPlay);
      stream.removeEventListener('addtrack', tryPlay);
      el.srcObject = null;
    };
  }, [stream]);

  // Always muted on the <video> tag: screen system audio is played by VoiceRoomSession's dedicated audio chain!
  return <video ref={videoRef} className={className} autoPlay playsInline muted />;
}

function ChatWindow({
  chat,
  onlineUsernames,
}: {
  chat: OpenChat;
  onlineUsernames: ReadonlySet<string>;
}) {
  const {
    me,
    online,
    canChat,
    setPanelOpen,
    messagesFor,
    sendMessage,
    sendAttachment,
    addGroupMember,
    closeChat,
    toggleChat,
    markRead,
    unreadFor,
    voiceSettings,
    toggleLocalMicFor,
    toggleLocalSpeakerFor,
    isLocalSpeakerOn,
    switchVoiceFocusTo,
    userVolumeFor,
    setUserVolumeFor,
    setMyMicVolume,
    setLocalScreenVolume,
    setRemoteScreenVolume,
    watchRemoteScreenFor,
    toggleScreenShareFor,
    toggleShareAudioFor,
    toggleRemoteScreenAudioFor,
    voiceFor,
    unlockVoiceFor,
    retryVoiceFor,
    avatarForUsername,
    canShareMediaWith,
    canVoiceWith,
  } = useChat();
  const navigate = useNavigate();
  /** Images/files and mic are reserved for friends; group rooms stay open. */
  const friendGateNote = 'Add this player as a friend to send images, files, or use your mic with them.';
  const mediaAllowed = canShareMediaWith(chat.key);
  const micAllowed = canVoiceWith(chat.key);
  const [draft, setDraft] = useState('');
  const [joiningInviteId, setJoiningInviteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<ChatAttachment | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [exprOpen, setExprOpen] = useState(false);
  const [exprTab, setExprTab] = useState<'emoji' | 'sticker'>('emoji');
  const [emojiCategory, setEmojiCategory] = useState(EMOJI_CATEGORIES[0].id);
  const [micBusy, setMicBusy] = useState(false);
  const [screenBusy, setScreenBusy] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [dmVolumeOpen, setDmVolumeOpen] = useState(false);
  const [localWindowOpen, setLocalWindowOpen] = useState(false);
  const [localWindowCollapsed, setLocalWindowCollapsed] = useState(false);
  const [remoteWindowOpen, setRemoteWindowOpen] = useState(false);
  const [remoteWindowCollapsed, setRemoteWindowCollapsed] = useState(false);
  const [expandedTarget, setExpandedTarget] = useState<'local' | 'remote' | null>(null);
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [newMember, setNewMember] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ messageId: string; fromUsername: string } | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>('prohibited_content');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const composerWrapRef = useRef<HTMLDivElement | null>(null);
  const imagePickerRef = useRef<HTMLInputElement | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const isGroup = chat.kind === 'group';
  const list = messagesFor(chat.key);
  const unread = unreadFor(chat.key);
  const voice = voiceFor(chat.key);
  const speakerOn = isLocalSpeakerOn(chat.key);
  const peerNeedsAccount = !isGroup && online && !chat.userId;
  const dmAvatar = !isGroup ? (chat.avatar ?? avatarForUsername(chat.username)) : null;
  const remoteSharerName = voice.remoteScreen?.from ?? voice.remoteScreenSharer;

  useEffect(() => {
    if (chat.collapsed || document.visibilityState !== 'visible') return;
    markRead(chat.key);
  }, [chat.collapsed, chat.key, list.length, markRead]);

  useEffect(() => {
    if (chat.collapsed) return;
    const element = listRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [chat.collapsed, list.length]);

  useEffect(() => {
    if (chat.collapsed || chat.focusSeq <= 0) return;
    inputRef.current?.focus();
  }, [chat.collapsed, chat.focusSeq]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !chat.collapsed) markRead(chat.key);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [chat.collapsed, chat.key, markRead]);

  useEffect(() => {
    if (!remoteSharerName) {
      setRemoteWindowOpen(false);
      setRemoteWindowCollapsed(false);
      setExpandedTarget((prev) => (prev === 'remote' ? null : prev));
    }
  }, [remoteSharerName]);

  useEffect(() => {
    if (voice.screenSharing) {
      setLocalWindowOpen(true);
      setLocalWindowCollapsed(false);
    } else {
      setLocalWindowOpen(false);
      setLocalWindowCollapsed(false);
      setExpandedTarget((prev) => (prev === 'local' ? null : prev));
    }
  }, [voice.screenSharing]);

  useEffect(() => {
    if (!expandedTarget) {
      setWindowMaximized(false);
      return;
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpandedTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expandedTarget]);

  useEffect(() => {
    if (!pendingFile || !isSafeInlineImageMime(pendingFile.type)) {
      setPendingPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(pendingFile);
    setPendingPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [pendingFile]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage]);

  // Auto-resize composer textarea cleanly between 1 line and ~4 lines (92px max)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 92)}px`;
  }, [draft, chat.collapsed]);

  // Close floating options / emoji popover when clicking outside or pressing Escape
  useEffect(() => {
    if (!optionsOpen && !exprOpen) return;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const wrap = composerWrapRef.current;
      if (wrap && event.target instanceof Node && !wrap.contains(event.target)) {
        setOptionsOpen(false);
        setExprOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOptionsOpen(false);
        setExprOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [optionsOpen, exprOpen]);

  const stageAttachmentFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!mediaAllowed) {
      setStatus(friendGateNote);
      return;
    }
    if (file.size <= 0) {
      setStatus('Cannot attach an empty file.');
      return;
    }
    if (file.size > CHAT_ATTACHMENT_MAX_BYTES) {
      setStatus(`File is too large (max ${formatFileSize(CHAT_ATTACHMENT_MAX_BYTES)}).`);
      return;
    }
    setStatus(null);
    setOptionsOpen(false);
    setExprOpen(false);
    setPendingFile(file);
    inputRef.current?.focus();
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    stageAttachmentFile(picked);
  };

  const handleComposerPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!canChat || busy) return;
    const pastedFiles = event.clipboardData?.files;
    if (pastedFiles && pastedFiles.length > 0) {
      event.preventDefault();
      stageAttachmentFile(pastedFiles[0]);
      return;
    }
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          stageAttachmentFile(file);
          return;
        }
      }
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const maxLen = pendingFile ? 360 : 1000;
    if (!el) {
      setDraft((prev) => `${prev}${emoji}`.slice(0, maxLen));
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`.slice(0, maxLen);
    setDraft(next);
    window.requestAnimationFrame(() => {
      const pos = Math.min(next.length, start + emoji.length);
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSubmitReport = async (event: FormEvent) => {
    event.preventDefault();
    if (!reportTarget || reportBusy) return;
    setReportBusy(true);
    setStatus(null);
    const result = await reportChatContent({
      messageId: reportTarget.messageId,
      targetUsername: reportTarget.fromUsername,
      reason: reportReason,
      details: reportDetails,
    });
    setReportBusy(false);
    if (!result.ok) {
      setStatus(result.error ?? 'Could not submit report.');
      return;
    }
    setReportTarget(null);
    setReportDetails('');
    setStatus(`Report submitted against @${reportTarget.fromUsername}. Thank you for keeping ORZ Games safe.`);
    playSfx('confirmation');
  };

  const handleJoinGameInvite = async (
    messageId: string,
    invite: ChatGameInvite,
    isMine: boolean,
  ) => {
    if (joiningInviteId) return;
    setJoiningInviteId(messageId);
    try {
      playSfx('confirmation');
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => undefined);
      }
      if (!isMine && invite.matchId) {
        await enterMatchAsParticipant(invite.matchId, me ?? 'unknown').catch(() => null);
      }
      if (invite.inviteId) {
        void updateInvite(invite.inviteId, {
          status: 'accepted',
          readAt: new Date().toISOString(),
        }).catch(() => undefined);
      }
      if (isCompactViewport()) {
        setPanelOpen(false);
        toggleChat(chat.key);
      }
      navigate(`/play/${encodeURIComponent(invite.gameId)}?match=${encodeURIComponent(invite.matchId)}&mode=online`);
    } finally {
      setJoiningInviteId(null);
    }
  };

  const handleSendSticker = async (stickerId: string) => {
    if (busy || !canChat) return;
    setBusy(true);
    setStatus(null);
    setExprOpen(false);
    setOptionsOpen(false);
    const error = await sendMessage(chat.key, encodeStickerMessage(stickerId));
    setBusy(false);
    if (error) setStatus(error);
    else inputRef.current?.focus();
  };

  const handleDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!canChat || chat.collapsed) return;
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!canChat || chat.collapsed) return;
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (!canChat || busy || chat.collapsed) return;
    const dropped = event.dataTransfer.files?.[0];
    stageAttachmentFile(dropped);
  };

  const submitCurrentMessage = async () => {
    if (busy || (!draft.trim() && !pendingFile)) return;
    setBusy(true);
    setStatus(null);
    setOptionsOpen(false);
    setExprOpen(false);

    let error: string | null = null;
    if (pendingFile) {
      setUploadProgress(0);
      error = await sendAttachment(chat.key, pendingFile, draft, (pct) => setUploadProgress(pct));
      setUploadProgress(null);
      if (!error) {
        setPendingFile(null);
        setDraft('');
      }
    } else {
      error = await sendMessage(chat.key, draft);
      if (!error) setDraft('');
    }

    setBusy(false);
    if (error) {
      setStatus(error);
    } else {
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitCurrentMessage();
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    stopGameHotkeys(event);
    // Enter sends; Shift+Enter inserts a newline; ignore IME composition (Vietnamese Telex/VNI).
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      event.preventDefault();
      void submitCurrentMessage();
    }
  };

  const handleToggleMic = async () => {
    if (micBusy || !canChat) return;
    setMicBusy(true);
    await toggleLocalMicFor(chat.key);
    setMicBusy(false);
  };

  const handleToggleScreen = async () => {
    if (screenBusy || !canChat) return;
    setScreenBusy(true);
    await toggleScreenShareFor(chat.key);
    setScreenBusy(false);
  };

  const handleAddMember = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (addingMember || !newMember.trim()) return;
    setAddingMember(true);
    setMemberError(null);
    const err = await addGroupMember(chat.key, newMember);
    setAddingMember(false);
    if (err) setMemberError(err);
    else setNewMember('');
  };

  let voiceLabel = 'Voice ready';
  let voiceTone: 'idle' | 'live' | 'muted' | 'connecting' = 'idle';

  const isRelay = voice.transportMode === 'relay';

  if (
    voice.error &&
    voice.status !== 'connected' &&
    (voice.micOn || voice.remoteMicOn || voice.screenSharing || voice.remoteScreenSharer)
  ) {
    voiceLabel = 'Voice connection issue';
    voiceTone = 'muted';
  } else if (voice.micOn && voice.remoteMicOn) {
    const count = voice.remoteActivePeers.length + 1;
    voiceLabel =
      voice.status === 'connected'
        ? isGroup
          ? `Group voice (${count} live${isRelay ? ' · Relay' : ''})`
          : isRelay
            ? 'Voice live (Relay)'
            : 'Voice live (2-way)'
        : 'Connecting voice…';
    voiceTone = voice.status === 'connected' ? 'live' : 'connecting';
  } else if (voice.micOn) {
    voiceLabel = isRelay
      ? voice.localSpeaking
        ? 'Mic ON · Speaking (Relay)'
        : 'Mic ON · Relay'
      : voice.localSpeaking
        ? 'Mic ON · Speaking'
        : 'Mic ON · Voice only';
    voiceTone = 'live';
  } else if (voice.remoteMicOn) {
    const speakers =
      voice.remoteSpeakingPeers.length > 0
        ? voice.remoteSpeakingPeers
        : voice.remoteActivePeers;
    const who =
      speakers.length > 1
        ? `${speakers[0]} +${speakers.length - 1}`
        : speakers[0] ?? chat.title;
    if (!speakerOn) {
      voiceLabel = `${who} on voice (Speaker OFF)`;
      voiceTone = 'muted';
    } else if (voice.pausedByOtherRoom) {
      voiceLabel = `${who} on voice (paused)`;
      voiceTone = 'connecting';
    } else {
      voiceLabel = voice.remoteSpeaking ? `${who} speaking…` : `${who} on voice`;
      voiceTone = 'live';
    }
  } else if (!speakerOn) {
    voiceLabel = 'Speaker OFF';
    voiceTone = 'muted';
  }

  const speakingSet = new Set(voice.remoteSpeakingPeers.map((u) => u.toLowerCase()));
  const activeMicSet = new Set(voice.remoteActivePeers.map((u) => u.toLowerCase()));
  const dmPeerVolPct = Math.round(userVolumeFor(chat.username) * 100);
  const myMicVolPct = Math.round(voiceSettings.micVolume * 100);
  const localScreenVolPct = Math.round(voiceSettings.localScreenAudioVolume * 100);
  const remoteScreenVolPct = Math.round(voiceSettings.screenAudioVolume * 100);

  const openRemoteWatch = (maximizeWindow = false) => {
    watchRemoteScreenFor(chat.key);
    setRemoteWindowOpen(true);
    setRemoteWindowCollapsed(false);
    if (maximizeWindow) {
      setExpandedTarget('remote');
      setWindowMaximized(true);
    }
  };

  return (
    <>
      {/* Dedicated Pop-Out Window for Local Shared Screen (collapsible like a chat window) */}
      {voice.screenSharing && localWindowOpen && (
        <div
          role="region"
          className={`chat-screen-window ${localWindowCollapsed ? 'chat-screen-window-collapsed' : ''}`}
          aria-label={`Your shared screen in ${chat.title}`}
          onKeyDown={stopGameHotkeys}
        >
          <header
            className="chat-window-head chat-screen-window-head"
            onClick={() => {
              if (localWindowCollapsed) setLocalWindowCollapsed(false);
            }}
          >
            <span className="chat-screen-live-dot" aria-hidden="true" />
            <ShareScreenIcon size={15} />
            <span className="chat-window-title">
              <span className="chat-window-name">Your screen · {chat.title}</span>
            </span>
            <span className="chat-window-actions">
              {voice.localScreenStream && (
                <button
                  type="button"
                  className="chat-window-btn"
                  aria-label="Expand your shared screen to fill window"
                  title="Expand across browser window"
                  onClick={(event) => {
                    event.stopPropagation();
                    setExpandedTarget('local');
                    setWindowMaximized(true);
                  }}
                >
                  ⛶
                </button>
              )}
              <button
                type="button"
                className="chat-window-btn"
                aria-label={localWindowCollapsed ? 'Show screen preview' : 'Hide screen preview'}
                title={localWindowCollapsed ? 'Show' : 'Hide down'}
                onClick={(event) => {
                  event.stopPropagation();
                  setLocalWindowCollapsed((prev) => !prev);
                }}
              >
                {localWindowCollapsed ? '▴' : '▾'}
              </button>
              <button
                type="button"
                className="chat-window-btn"
                aria-label="Close screen preview window"
                title="Close preview window (keeps sharing)"
                onClick={(event) => {
                  event.stopPropagation();
                  setLocalWindowOpen(false);
                }}
              >
                ✕
              </button>
            </span>
          </header>

          {!localWindowCollapsed && (
            <>
              <div
                className="chat-screen-window-body"
                onClick={() => {
                  if (voice.localScreenStream) {
                    setExpandedTarget('local');
                    setWindowMaximized(false);
                  }
                }}
                title="Click to enlarge your shared screen preview"
              >
                {voice.localScreenStream ? (
                  <ScreenVideo
                    stream={voice.localScreenStream}
                    className="chat-screen-window-video"
                  />
                ) : (
                  <div className="chat-screen-connecting">Preparing screen preview…</div>
                )}
              </div>

              <div className="chat-screen-window-foot">
                {voice.screenHasAudio ? (
                  <div className="chat-screen-audio-row chat-screen-audio-row-inline">
                    <button
                      type="button"
                      className={`chat-screen-audio-btn ${voice.screenAudioEnabled ? 'chat-screen-audio-on' : 'chat-screen-audio-off'}`}
                      onClick={() => toggleShareAudioFor(chat.key)}
                      title="Toggle sharing system audio (separate from your mic)"
                    >
                      {voice.screenAudioEnabled ? '🔊 Audio' : '🔇 Off'}
                    </button>
                    <label
                      className="chat-screen-vol-slider"
                      title="Adjust volume of your shared screen audio sent to viewers (0%-200%)"
                    >
                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={5}
                        disabled={!voice.screenAudioEnabled}
                        value={localScreenVolPct}
                        onChange={(e) => setLocalScreenVolume(Number(e.target.value) / 100)}
                        aria-label="Shared screen outgoing audio volume"
                      />
                      <span className="chat-member-vol-val">{localScreenVolPct}%</span>
                    </label>
                  </div>
                ) : (
                  <span className="chat-screen-no-audio">No system audio</span>
                )}
                <button
                  type="button"
                  className="chat-screen-stop-btn"
                  onClick={() => void handleToggleScreen()}
                >
                  Stop
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Dedicated Pop-Out Window for Watching Remote Shared Screen (collapsible like a chat window) */}
      {remoteSharerName && remoteWindowOpen && (
        <div
          role="region"
          className={`chat-screen-window chat-screen-window-remote ${remoteWindowCollapsed ? 'chat-screen-window-collapsed' : ''}`}
          aria-label={`${remoteSharerName}'s shared screen`}
          onKeyDown={stopGameHotkeys}
        >
          <header
            className="chat-window-head chat-screen-window-head chat-screen-window-head-remote"
            onClick={() => {
              if (remoteWindowCollapsed) {
                watchRemoteScreenFor(chat.key);
                setRemoteWindowCollapsed(false);
              }
            }}
          >
            <span className="chat-screen-live-dot" aria-hidden="true" />
            <ShareScreenIcon size={15} />
            <span className="chat-window-title">
              <span className="chat-window-name">@{remoteSharerName}&apos;s screen</span>
            </span>
            <span className="chat-window-actions">
              <button
                type="button"
                className="chat-window-btn"
                aria-label="Expand shared screen across browser window"
                title="Expand across browser window (not fullscreen)"
                onClick={(event) => {
                  event.stopPropagation();
                  watchRemoteScreenFor(chat.key);
                  setExpandedTarget('remote');
                  setWindowMaximized(true);
                }}
              >
                ⛶
              </button>
              <button
                type="button"
                className="chat-window-btn"
                aria-label={remoteWindowCollapsed ? 'Show shared screen' : 'Hide shared screen'}
                title={remoteWindowCollapsed ? 'Show' : 'Hide down'}
                onClick={(event) => {
                  event.stopPropagation();
                  setRemoteWindowCollapsed((prev) => !prev);
                }}
              >
                {remoteWindowCollapsed ? '▴' : '▾'}
              </button>
              <button
                type="button"
                className="chat-window-btn"
                aria-label="Close shared screen window"
                title="Close screen viewer"
                onClick={(event) => {
                  event.stopPropagation();
                  setRemoteWindowOpen(false);
                }}
              >
                ✕
              </button>
            </span>
          </header>

          {!remoteWindowCollapsed && (
            <>
              <div
                className="chat-screen-window-body"
                onClick={() => {
                  watchRemoteScreenFor(chat.key);
                  setExpandedTarget('remote');
                  setWindowMaximized(false);
                }}
                title="Click to enlarge shared screen"
              >
                {voice.remoteScreen ? (
                  <ScreenVideo
                    stream={voice.remoteScreen.stream}
                    className="chat-screen-window-video"
                  />
                ) : (
                  <div className="chat-screen-connecting">
                    Connecting to @{remoteSharerName}&apos;s screen…
                  </div>
                )}
              </div>

              <div className="chat-screen-window-foot">
                {voice.remoteScreen?.hasAudio ? (
                  <div className="chat-screen-audio-row chat-screen-audio-row-inline">
                    <button
                      type="button"
                      className={`chat-screen-audio-btn ${
                        voice.remoteScreenAudioEnabled && voice.remoteScreen.sharerAudioEnabled
                          ? 'chat-screen-audio-on'
                          : 'chat-screen-audio-off'
                      }`}
                      disabled={!voice.remoteScreen.sharerAudioEnabled}
                      onClick={() => toggleRemoteScreenAudioFor(chat.key)}
                      title={
                        voice.remoteScreen.sharerAudioEnabled
                          ? 'Toggle screen share system audio (independent of voice speaker)'
                          : 'Sharer muted screen audio'
                      }
                    >
                      {!voice.remoteScreen.sharerAudioEnabled
                        ? '🔇 Sharer muted'
                        : voice.remoteScreenAudioEnabled
                          ? '🔊 Audio'
                          : '🔇 Muted'}
                    </button>
                    <label
                      className="chat-screen-vol-slider"
                      title="Adjust shared screen playback volume (0%-200%)"
                    >
                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={5}
                        disabled={
                          !voice.remoteScreen.sharerAudioEnabled || !voice.remoteScreenAudioEnabled
                        }
                        value={remoteScreenVolPct}
                        onChange={(e) => setRemoteScreenVolume(Number(e.target.value) / 100)}
                        aria-label="Remote shared screen audio volume"
                      />
                      <span className="chat-member-vol-val">{remoteScreenVolPct}%</span>
                    </label>
                  </div>
                ) : (
                  <span className="chat-screen-no-audio">Screen audio not shared</span>
                )}
                <button
                  type="button"
                  className="chat-screen-expand-btn"
                  onClick={() => {
                    watchRemoteScreenFor(chat.key);
                    setExpandedTarget('remote');
                    setWindowMaximized(true);
                  }}
                  title="Expand across browser window"
                >
                  ⬜ Full Window
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <section
        className={`chat-window ${isGroup ? 'chat-window-group' : ''} ${chat.collapsed ? 'chat-window-collapsed' : ''} ${dragActive ? 'chat-window-drag-active' : ''}`}
        aria-label={isGroup ? `Group chat ${chat.title}` : `Chat with ${chat.title}`}
        onKeyDown={stopGameHotkeys}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <header
          className={`chat-window-head ${isGroup ? 'chat-window-head-group' : ''}`}
          onClick={() => {
            if (chat.collapsed) toggleChat(chat.key);
          }}
        >
          <span className="chat-avatar-status-wrap">
            <UserAvatar
              label={chat.title}
              avatar={dmAvatar}
              isGroup={isGroup}
              speaking={voice.remoteSpeaking}
            />
            {!isGroup && onlineUsernames.has(chat.username.toLowerCase()) && (
              <span
                className="chat-avatar-online-dot"
                title="Online now"
                aria-label="Online"
              />
            )}
          </span>
          <span className="chat-window-title">
            <span className="chat-window-name" title={chat.displayName ?? chat.title}>
              {chat.title}
            </span>
            {isGroup && (
              <button
                type="button"
                className={`chat-member-chip ${membersOpen ? 'chat-member-chip-open' : ''}`}
                title="View group members & adjust per-user volume (0%-200%)"
                onClick={(event) => {
                  event.stopPropagation();
                  if (chat.collapsed) toggleChat(chat.key);
                  setMembersOpen((prev) => !prev);
                }}
              >
                👥 {chat.members.length}
              </button>
            )}
            {chat.collapsed && (voice.micOn || voice.remoteMicOn) && (
              <span className="chat-voice-pill" title="Voice active">
                🎙
              </span>
            )}
            {chat.collapsed && (voice.screenSharing || voice.remoteScreen) && (
              <span className="chat-voice-pill chat-screen-pill" title="Screen sharing">
                <ShareScreenIcon size={11} />
              </span>
            )}
            {chat.collapsed && unread > 0 && (
              <span className="chat-unread-dot">{unread > 9 ? '9+' : unread}</span>
            )}
          </span>
          <span className="chat-window-actions">
            {!chat.collapsed &&
              (isGroup
                ? chat.groupId && <GroupFriendAction groupId={chat.groupId} />
                : <FriendAction username={chat.username} />)}
            <button
              type="button"
              className="chat-window-btn"
              aria-label={chat.collapsed ? `Expand ${chat.title}` : `Minimize ${chat.title}`}
              onClick={(event) => {
                event.stopPropagation();
                toggleChat(chat.key);
              }}
            >
              {chat.collapsed ? '▴' : '▾'}
            </button>
            <button
              type="button"
              className="chat-window-btn"
              aria-label={`Close ${chat.title}`}
              onClick={(event) => {
                event.stopPropagation();
                closeChat(chat.key);
              }}
            >
              ✕
            </button>
          </span>
        </header>

        {!chat.collapsed && (
          <>
            <div className="chat-voice-bar">
              {voice.autoplayBlocked ? (
                <button
                  type="button"
                  className="chat-voice-unlock"
                  onClick={() => unlockVoiceFor(chat.key)}
                >
                  🔊 Tap to hear audio
                </button>
              ) : voice.pausedByOtherRoom && voice.remoteMicOn ? (
                <button
                  type="button"
                  className="chat-voice-unlock"
                  onClick={() => switchVoiceFocusTo(chat.key)}
                  title="Another chat currently holds voice focus — click to switch audio here"
                >
                  🔊 Switch voice here
                </button>
              ) : (
                <span className={`chat-voice-status chat-voice-status-${voiceTone}`}>
                  <span
                    className={`chat-voice-dot ${voice.localSpeaking || voice.remoteSpeaking ? 'chat-voice-dot-speaking' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="chat-voice-label">{voiceLabel}</span>
                </span>
              )}

              <span className="chat-voice-controls">
                <button
                  type="button"
                  className={`chat-voice-btn ${voice.micOn ? 'chat-voice-btn-mic-on' : ''} ${voice.localSpeaking ? 'chat-voice-btn-speaking' : ''}`}
                  aria-label={
                    voice.micOn
                      ? `Turn off voice mic for ${chat.title}`
                      : `Turn on voice mic for ${chat.title}`
                  }
                  aria-pressed={voice.micOn}
                  title={
                    !micAllowed
                      ? friendGateNote
                      : voice.micOn
                        ? `Mic ON in ${chat.title} (click to turn off)`
                        : `Turn ON Mic in ${chat.title}`
                  }
                  disabled={!canChat || micBusy || !micAllowed}
                  onClick={() => void handleToggleMic()}
                >
                  {micBusy ? '…' : '🎙'}
                </button>
                <button
                  type="button"
                  className={`chat-voice-btn ${
                    speakerOn && !voice.pausedByOtherRoom
                      ? 'chat-voice-btn-spk-on'
                      : voice.pausedByOtherRoom
                        ? 'chat-voice-btn-dimmed'
                        : 'chat-voice-btn-spk-off'
                  }`}
                  aria-label={
                    speakerOn
                      ? `Mute speaker for ${chat.title}`
                      : `Unmute speaker for ${chat.title}`
                  }
                  aria-pressed={speakerOn}
                  title={
                    voice.pausedByOtherRoom
                      ? 'Audio paused by another active voice chat — click to switch speaker here'
                      : speakerOn
                        ? `Speaker ON for ${chat.title}`
                        : `Speaker OFF for ${chat.title}`
                  }
                  onClick={() => toggleLocalSpeakerFor(chat.key)}
                >
                  {speakerOn ? '🔊' : '🔇'}
                </button>
                <button
                  type="button"
                  className={`chat-voice-btn ${voice.screenSharing ? 'chat-voice-btn-screen-on' : ''}`}
                  aria-label={
                    voice.screenSharing
                      ? 'Stop sharing screen'
                      : `Share screen in ${chat.title}`
                  }
                  aria-pressed={voice.screenSharing}
                  title={voice.screenSharing ? 'Stop screen share' : 'Share screen (with system audio option)'}
                  disabled={!canChat || screenBusy}
                  onClick={() => void handleToggleScreen()}
                >
                  {screenBusy ? '…' : <ShareScreenIcon />}
                </button>
                {isGroup ? (
                  <button
                    type="button"
                    className={`chat-voice-btn ${membersOpen ? 'chat-voice-btn-active' : ''}`}
                    aria-label="Group members and per-user volume"
                    aria-expanded={membersOpen}
                    title="Members & per-user volume (0%-200%)"
                    onClick={() => setMembersOpen((prev) => !prev)}
                  >
                    <VolumeSliderIcon />
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`chat-voice-btn ${dmVolumeOpen ? 'chat-voice-btn-active' : ''}`}
                    aria-label={`Adjust volume for ${chat.username}`}
                    aria-expanded={dmVolumeOpen}
                    title={`Adjust ${chat.username}'s volume (0%-200%)`}
                    onClick={() => setDmVolumeOpen((prev) => !prev)}
                  >
                    <VolumeSliderIcon />
                  </button>
                )}
              </span>
            </div>

            {voice.error && (
              <div className="chat-voice-error" role="alert">
                <span>{voice.error}</span>
                <button
                  type="button"
                  className="chat-voice-retry-btn"
                  onClick={() => void retryVoiceFor(chat.key)}
                >
                  ↻ Retry
                </button>
              </div>
            )}

            {/* Always-visible compact members bar in Group chats */}
            {isGroup && (
              <button
                type="button"
                className="chat-group-strip"
                onClick={() => setMembersOpen((prev) => !prev)}
                aria-expanded={membersOpen}
                title="Click to view members, add friends, and adjust each member's volume (0%-200%)"
              >
                <span className="chat-group-strip-names">
                  Members ({chat.members.length}):{' '}
                  {chat.members
                    .map((m) =>
                      me && m.username.toLowerCase() === me.toLowerCase()
                        ? `${m.username} (you)`
                        : m.username,
                    )
                    .join(', ')}
                </span>
                <span className="chat-group-strip-caret" aria-hidden="true">
                  {membersOpen ? '▴' : '▾'}
                </span>
              </button>
            )}

            {/* Group Members + Individual Volume Controls (0%-200%) + Add Member */}
            {isGroup && membersOpen && (
              <div className="chat-group-members">
                <ul className="chat-group-member-rows">
                  {chat.members.map((member) => {
                    const lower = member.username.toLowerCase();
                    const isMe = me != null && lower === me.toLowerCase();
                    const volPct = isMe ? myMicVolPct : Math.round(userVolumeFor(member.username) * 100);
                    const isSpeaking = isMe ? voice.localSpeaking : speakingSet.has(lower);
                    const isMicLive = isMe ? voice.micOn : activeMicSet.has(lower);
                    return (
                      <li key={lower} className="chat-group-member-row">
                        <div className="chat-group-member-info">
                          <span className="chat-avatar-status-wrap">
                            <UserAvatar
                              label={member.username}
                              avatar={avatarForUsername(member.username)}
                              size="xs"
                              speaking={isSpeaking}
                            />
                            {(isMe || onlineUsernames.has(lower)) && (
                              <span
                                className="chat-avatar-online-dot chat-avatar-online-dot-xs"
                                title="Online now"
                                aria-label="Online"
                              />
                            )}
                          </span>
                          <span className="chat-group-member-name">
                            @{member.username}
                            {isMe && <span className="chat-group-you-tag"> (you · mic)</span>}
                          </span>
                          {isMicLive && (
                            <span className="chat-voice-pill" title="Mic ON">
                              🎙
                            </span>
                          )}
                          {!isMe && <FriendAction username={member.username} />}
                        </div>
                        <label
                          className="chat-member-vol"
                          title={
                            isMe
                              ? 'Adjust your own microphone volume (0%-200%)'
                              : `Adjust @${member.username}'s volume (0%-200%)`
                          }
                        >
                          <input
                            type="range"
                            min={0}
                            max={200}
                            step={5}
                            value={volPct}
                            onChange={(e) => {
                              const nextVol = Number(e.target.value) / 100;
                              if (isMe) setMyMicVolume(nextVol);
                              else setUserVolumeFor(member.username, nextVol);
                            }}
                            aria-label={isMe ? 'Your microphone volume' : `Volume for ${member.username}`}
                          />
                          <span className="chat-member-vol-val">{volPct}%</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <form
                  className="chat-group-add-form"
                  onSubmit={(event) => void handleAddMember(event)}
                >
                  <input
                    type="text"
                    className="chat-group-add-input"
                    value={newMember}
                    maxLength={21}
                    onChange={(e) => {
                      setNewMember(e.target.value);
                      setMemberError(null);
                    }}
                    placeholder="Add @username to group…"
                    aria-label="Add username to group"
                    disabled={addingMember}
                  />
                  <button
                    type="submit"
                    className="btn chat-group-add-btn"
                    disabled={addingMember || !newMember.trim()}
                  >
                    + Add
                  </button>
                </form>
                {memberError && (
                  <p className="chat-new-error" role="status">
                    {memberError}
                  </p>
                )}
              </div>
            )}

            {/* Personal 1-1 Peer & Self Mic Volume Sliders (0%-200%) */}
            {!isGroup && dmVolumeOpen && (
              <div className="chat-dm-volume">
                <label className="chat-voice-slider">
                  <span className="chat-voice-slider-row">
                    <span>@{chat.username} speaker volume</span>
                    <span className="chat-member-vol-val">{dmPeerVolPct}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={5}
                    value={dmPeerVolPct}
                    onChange={(e) =>
                      setUserVolumeFor(chat.username, Number(e.target.value) / 100)
                    }
                    aria-label={`Volume for ${chat.username}`}
                  />
                </label>
                <label className="chat-voice-slider">
                  <span className="chat-voice-slider-row">
                    <span>
                      🎙 Your mic volume {voice.micOn ? '(Live)' : '(Mic off)'}
                    </span>
                    <span className="chat-member-vol-val">{myMicVolPct}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={5}
                    value={myMicVolPct}
                    onChange={(e) => setMyMicVolume(Number(e.target.value) / 100)}
                    aria-label="Your microphone volume"
                  />
                </label>
              </div>
            )}

            {/* Compact 1-line Screen Share Status Strips inside chat (video lives in its own pop-out window!) */}
            {voice.screenSharing && !localWindowOpen && (
              <div className="chat-screen-banner">
                <span className="chat-screen-banner-text">
                  <span className="chat-screen-live-dot" aria-hidden="true" />
                  <ShareScreenIcon size={13} />
                  <span>Sharing screen</span>
                </span>
                <span className="chat-screen-banner-actions">
                  <button
                    type="button"
                    className="chat-screen-watch-btn"
                    onClick={() => {
                      setLocalWindowOpen(true);
                      setLocalWindowCollapsed(false);
                    }}
                    title="Open your shared screen preview window"
                  >
                    👁 Check
                  </button>
                  <button
                    type="button"
                    className="chat-screen-stop-btn"
                    onClick={() => void handleToggleScreen()}
                  >
                    Stop
                  </button>
                </span>
              </div>
            )}

            {remoteSharerName && !remoteWindowOpen && (
              <div className="chat-screen-banner chat-screen-banner-remote">
                <span className="chat-screen-banner-text">
                  <span className="chat-screen-live-dot" aria-hidden="true" />
                  <ShareScreenIcon size={13} />
                  <span>@{remoteSharerName} is sharing screen</span>
                </span>
                <span className="chat-screen-banner-actions">
                  <button
                    type="button"
                    className="chat-screen-watch-btn chat-screen-watch-primary"
                    onClick={() => openRemoteWatch(false)}
                    title={`Open @${remoteSharerName}'s shared screen window`}
                  >
                    👁 Watch
                  </button>
                  <button
                    type="button"
                    className="chat-screen-expand-btn"
                    onClick={() => openRemoteWatch(true)}
                    title="Watch expanded across the browser window"
                  >
                    ⛶
                  </button>
                </span>
              </div>
            )}

            <div className="chat-window-messages" ref={listRef}>
              {list.length === 0 ? (
                <p className="chat-window-empty">
                  {peerNeedsAccount
                    ? `${chat.title} needs to sign in before you can chat online.`
                    : isGroup
                      ? `Group "${chat.title}" is ready 👋`
                      : `Say hi to ${chat.title} 👋`}
                </p>
              ) : (
                list.map((message) => {
                  const mine =
                    me != null && message.fromUsername.toLowerCase() === me.toLowerCase();
                  const gameInvite = parseGameInviteMessage(message.body);
                  if (gameInvite) {
                    const gameMeta = getGameById(gameInvite.gameId);
                    const gameTitle = gameMeta?.title ?? gameInvite.gameTitle ?? gameInvite.gameId;
                    const gameIcon = gameMeta?.icon ?? '🎮';
                    const gameAccent = gameMeta?.accentColor ?? '#7dd3fc';
                    const isJoining = joiningInviteId === message.id;
                    return (
                      <div
                        key={message.id}
                        className={`chat-bubble chat-bubble-invite ${mine ? 'chat-bubble-mine' : ''}`}
                        style={{ '--inv-accent': gameAccent } as CSSProperties}
                      >
                        {isGroup && !mine && (
                          <span className="chat-bubble-sender">@{message.fromUsername}</span>
                        )}
                        <button
                          type="button"
                          className="chat-invite-card"
                          disabled={isJoining}
                          onClick={() => void handleJoinGameInvite(message.id, gameInvite, mine)}
                          title={`Click to enter ${gameTitle} match directly`}
                        >
                          <span className="chat-invite-head">
                            <span className="chat-invite-icon" aria-hidden="true">
                              {gameIcon}
                            </span>
                            <span className="chat-invite-info">
                              <span className="chat-invite-kicker">⚔️ 1v1 Game Invite</span>
                              <strong className="chat-invite-title">{gameTitle}</strong>
                              <span className="chat-invite-sub">
                                {mine
                                  ? 'You sent a match invite'
                                  : `@${message.fromUsername} invited you to play`}
                              </span>
                            </span>
                          </span>
                          <span className="chat-invite-cta">
                            {isJoining
                              ? 'Joining match…'
                              : mine
                                ? '↩ Open Match'
                                : '▶ Join & Play'}
                          </span>
                        </button>
                        <span className="chat-bubble-time">{formatClock(message.createdAt)}</span>
                      </div>
                    );
                  }

                  const sticker = parseStickerMessage(message.body);
                  if (sticker) {
                    return (
                      <div
                        key={message.id}
                        className={`chat-bubble chat-bubble-sticker ${mine ? 'chat-bubble-mine' : ''}`}
                        style={{ '--stk-accent': sticker.accent } as CSSProperties}
                      >
                        {isGroup && !mine && (
                          <span className="chat-bubble-sender">@{message.fromUsername}</span>
                        )}
                        <div className="chat-sticker-card" title={sticker.label}>
                          <span
                            className={`chat-sticker-emoji chat-sticker-anim-${sticker.anim}`}
                            aria-hidden="true"
                          >
                            {sticker.emoji}
                          </span>
                          <span className="chat-sticker-label">{sticker.label}</span>
                        </div>
                        <span className="chat-bubble-foot">
                          <span className="chat-bubble-time">{formatClock(message.createdAt)}</span>
                          {!mine && online && canChat && (
                            <button
                              type="button"
                              className="chat-report-btn"
                              title={`Report message from @${message.fromUsername}`}
                              aria-label={`Report message from @${message.fromUsername}`}
                              onClick={() => {
                                setReportTarget({ messageId: message.id, fromUsername: message.fromUsername });
                                setReportReason('prohibited_content');
                                setReportDetails('');
                              }}
                            >
                              ⚑
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  }

                  const { text, attachment } = parseChatContent(message.body);
                  const isImage = Boolean(attachment && isSafeInlineImageMime(attachment.mime));
                  const jumboEmoji = !attachment && isJumboEmojiOnly(text);
                  return (
                    <div
                      key={message.id}
                      className={`chat-bubble ${mine ? 'chat-bubble-mine' : ''} ${attachment ? 'chat-bubble-attachment' : ''} ${jumboEmoji ? 'chat-bubble-emoji-only' : ''}`}
                    >
                      {isGroup && !mine && (
                        <span className="chat-bubble-sender">@{message.fromUsername}</span>
                      )}
                      {attachment && isImage && (
                        <button
                          type="button"
                          className="chat-att-image-btn"
                          onClick={() => setLightboxImage(attachment)}
                          title={`Open ${attachment.name} (${formatFileSize(attachment.size)})`}
                        >
                          <img
                            src={chatAttachmentUrl(attachment.id)}
                            alt={attachment.name}
                            className="chat-att-image"
                            loading="lazy"
                            onLoad={() => {
                              const el = listRef.current;
                              if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 180) {
                                el.scrollTop = el.scrollHeight;
                              }
                            }}
                          />
                        </button>
                      )}
                      {attachment && !isImage && (
                        <a
                          href={chatAttachmentUrl(attachment.id, true)}
                          download={attachment.name}
                          className="chat-att-file"
                          title={`Download ${attachment.name} (${formatFileSize(attachment.size)})`}
                        >
                          <span className="chat-att-file-icon" aria-hidden="true">
                            {fileCategoryIcon(attachment.name, attachment.mime)}
                          </span>
                          <span className="chat-att-file-meta">
                            <span className="chat-att-file-name">{attachment.name}</span>
                            <span className="chat-att-file-size">
                              {formatFileSize(attachment.size)}
                            </span>
                          </span>
                          <span className="chat-att-file-dl" aria-hidden="true">
                            ⬇
                          </span>
                        </a>
                      )}
                      {text && (
                        <p className={`chat-bubble-text ${jumboEmoji ? 'chat-bubble-text-jumbo' : ''}`}>
                          {text}
                        </p>
                      )}
                      <span className="chat-bubble-foot">
                        <span className="chat-bubble-time">{formatClock(message.createdAt)}</span>
                        {!mine && online && canChat && (
                          <button
                            type="button"
                            className="chat-report-btn"
                            title={`Report message from @${message.fromUsername}`}
                            aria-label={`Report message from @${message.fromUsername}`}
                            onClick={() => {
                              setReportTarget({ messageId: message.id, fromUsername: message.fromUsername });
                              setReportReason('prohibited_content');
                              setReportDetails('');
                            }}
                          >
                            ⚑
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {reportTarget && (
              <form className="chat-report-bar" onSubmit={(e) => void handleSubmitReport(e)}>
                <div className="chat-report-head">
                  <strong>⚑ Report @{reportTarget.fromUsername}</strong>
                  <button
                    type="button"
                    className="chat-pending-remove"
                    aria-label="Cancel report"
                    onClick={() => setReportTarget(null)}
                  >
                    ✕
                  </button>
                </div>
                <select
                  className="chat-report-select"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value as ReportReason)}
                  aria-label="Report reason"
                >
                  {REPORT_REASON_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  className="chat-report-input"
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  maxLength={300}
                  placeholder="Optional details for moderators…"
                />
                <div className="chat-report-actions">
                  <button type="submit" className="btn btn-primary" disabled={reportBusy}>
                    {reportBusy ? 'Sending…' : 'Submit report'}
                  </button>
                  <button type="button" className="btn" onClick={() => setReportTarget(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {dragActive && (
              <div className="chat-drop-overlay" aria-hidden="true">
                <span>📎 Drop image or file to attach (max 100 MB)</span>
              </div>
            )}

            {pendingFile && (
              <div className="chat-pending-att">
                {pendingPreviewUrl ? (
                  <img
                    src={pendingPreviewUrl}
                    alt={pendingFile.name}
                    className="chat-pending-thumb"
                  />
                ) : (
                  <span className="chat-pending-icon" aria-hidden="true">
                    {fileCategoryIcon(pendingFile.name, pendingFile.type)}
                  </span>
                )}
                <div className="chat-pending-info">
                  <span className="chat-pending-name" title={pendingFile.name}>
                    {pendingFile.name}
                  </span>
                  <span className="chat-pending-sub">
                    {uploadProgress !== null
                      ? `Uploading ${uploadProgress}%…`
                      : formatFileSize(pendingFile.size)}
                  </span>
                  {uploadProgress !== null && (
                    <span className="chat-pending-bar">
                      <span
                        className="chat-pending-bar-fill"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="chat-pending-remove"
                  disabled={busy}
                  aria-label="Remove pending attachment"
                  title="Remove attachment"
                  onClick={() => setPendingFile(null)}
                >
                  ✕
                </button>
              </div>
            )}

            <div className="chat-composer-wrap" ref={composerWrapRef}>
              {optionsOpen && !exprOpen && (
                <div
                  className="chat-options-float"
                  role="menu"
                  aria-label="Message actions"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-option-pill chat-option-pill-emoji"
                    onClick={() => {
                      setOptionsOpen(false);
                      setExprOpen(true);
                    }}
                  >
                    <SmileEmojiIcon size={15} />
                    <span>Emoji</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-option-pill chat-option-pill-image"
                    disabled={!mediaAllowed}
                    title={mediaAllowed ? 'Attach an image' : friendGateNote}
                    onClick={() => {
                      setOptionsOpen(false);
                      imagePickerRef.current?.click();
                    }}
                  >
                    <ImageAttachIcon size={15} />
                    <span>Image</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-option-pill chat-option-pill-file"
                    disabled={!mediaAllowed}
                    title={mediaAllowed ? 'Attach a file' : friendGateNote}
                    onClick={() => {
                      setOptionsOpen(false);
                      filePickerRef.current?.click();
                    }}
                  >
                    <FileAttachIcon size={15} />
                    <span>File</span>
                  </button>
                </div>
              )}

              {exprOpen && (
                <div
                  className="chat-expr-popover"
                  role="dialog"
                  aria-label="Choose emoji or fun sticker"
                >
                  <div className="chat-expr-head">
                    <div className="chat-expr-tabs" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={exprTab === 'emoji'}
                        className={`chat-expr-tab ${exprTab === 'emoji' ? 'chat-expr-tab-active' : ''}`}
                        onClick={() => setExprTab('emoji')}
                      >
                        😂 Emojis
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={exprTab === 'sticker'}
                        className={`chat-expr-tab ${exprTab === 'sticker' ? 'chat-expr-tab-active' : ''}`}
                        onClick={() => setExprTab('sticker')}
                      >
                        ✨ Stickers
                      </button>
                    </div>
                    <button
                      type="button"
                      className="chat-window-btn"
                      aria-label="Close expressions"
                      onClick={() => setExprOpen(false)}
                    >
                      ✕
                    </button>
                  </div>

                  {exprTab === 'emoji' ? (
                    <>
                      <div className="chat-expr-cats" role="tablist" aria-label="Emoji categories">
                        {EMOJI_CATEGORIES.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            role="tab"
                            aria-selected={emojiCategory === cat.id}
                            className={`chat-expr-cat ${emojiCategory === cat.id ? 'chat-expr-cat-active' : ''}`}
                            title={cat.label}
                            onClick={() => setEmojiCategory(cat.id)}
                          >
                            <span>{cat.icon}</span>
                            <span className="chat-expr-cat-label">{cat.label}</span>
                          </button>
                        ))}
                      </div>
                      <div className="chat-emoji-grid">
                        {(
                          EMOJI_CATEGORIES.find((c) => c.id === emojiCategory) ??
                          EMOJI_CATEGORIES[0]
                        ).emojis.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            className="chat-emoji-cell"
                            onClick={() => insertEmoji(emoji)}
                            aria-label={`Insert ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="chat-sticker-grid">
                      {CHAT_STICKERS.map((sticker) => (
                        <button
                          key={sticker.id}
                          type="button"
                          className="chat-sticker-pick"
                          style={{ '--stk-accent': sticker.accent } as CSSProperties}
                          disabled={busy}
                          onClick={() => void handleSendSticker(sticker.id)}
                          title={`Send ${sticker.label}`}
                        >
                          <span
                            className={`chat-sticker-pick-emoji chat-sticker-anim-${sticker.anim}`}
                            aria-hidden="true"
                          >
                            {sticker.emoji}
                          </span>
                          <span className="chat-sticker-pick-label">{sticker.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <form className="chat-window-composer" onSubmit={handleSubmit}>
                <input
                  ref={imagePickerRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/*"
                  className="sr-only"
                  tabIndex={-1}
                  onChange={handleFileInputChange}
                />
                <input
                  ref={filePickerRef}
                  type="file"
                  className="sr-only"
                  tabIndex={-1}
                  onChange={handleFileInputChange}
                />
                <button
                  type="button"
                  className={`chat-plus-btn ${optionsOpen || exprOpen ? 'chat-plus-btn-open' : ''}`}
                  disabled={!canChat || busy}
                  aria-label="Open emoji, image, and file options"
                  aria-expanded={optionsOpen || exprOpen}
                  title="Emoji, stickers, images & files"
                  onClick={() => {
                    if (exprOpen) {
                      setExprOpen(false);
                      setOptionsOpen(false);
                    } else {
                      setOptionsOpen((prev) => !prev);
                    }
                  }}
                >
                  <PlusActionIcon size={16} />
                </button>
                <textarea
                  ref={inputRef}
                  rows={1}
                  className="chat-composer-input"
                  value={draft}
                  maxLength={pendingFile ? 360 : 1000}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  onPaste={handleComposerPaste}
                  placeholder={
                    !canChat
                      ? 'Sign in to chat…'
                      : peerNeedsAccount
                        ? 'Player not signed in'
                        : pendingFile
                          ? 'Caption (optional)…'
                          : isGroup
                            ? `Message ${chat.title}…`
                            : 'Message…'
                  }
                  title="Enter to send · Shift+Enter for new line"
                  aria-label={`Message ${chat.title}`}
                  disabled={!canChat || busy}
                />
                <button
                  type="submit"
                  className="btn btn-primary chat-send-btn"
                  aria-label="Send message"
                  title="Send (Enter)"
                  disabled={!canChat || busy || (!draft.trim() && !pendingFile)}
                >
                  {busy && uploadProgress !== null ? (
                    <span className="chat-send-pct">{uploadProgress}%</span>
                  ) : (
                    <SendPaperPlaneIcon size={15} />
                  )}
                </button>
              </form>
            </div>
            {status && (
              <p className="chat-window-status" role="status">
                {status}
              </p>
            )}
            <p className="chat-window-note">Messages are retained under the service retention policy (see Privacy).</p>
          </>
        )}
      </section>

      {expandedTarget &&
        ((expandedTarget === 'local' && voice.localScreenStream) ||
          (expandedTarget === 'remote' && remoteSharerName)) &&
        createPortal(
          <div
            className={`chat-screen-modal ${windowMaximized ? 'chat-screen-modal-maximized' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={
              expandedTarget === 'local'
                ? 'Your shared screen preview'
                : `${remoteSharerName}'s shared screen`
            }
            onClick={() => setExpandedTarget(null)}
          >
            <div className="chat-screen-modal-box" onClick={(e) => e.stopPropagation()}>
              <div className="chat-screen-modal-head">
                <span className="chat-screen-modal-title">
                  <span className="chat-screen-live-dot" aria-hidden="true" />
                  <ShareScreenIcon size={16} />
                  <span>
                    {expandedTarget === 'local'
                      ? 'Your shared screen (Preview)'
                      : `@${remoteSharerName}'s screen`}
                  </span>
                </span>
                <div className="chat-screen-modal-controls">
                  {expandedTarget === 'local' && voice.screenHasAudio && (
                    <div className="chat-screen-modal-audio">
                      <button
                        type="button"
                        className={`chat-screen-audio-btn ${
                          voice.screenAudioEnabled
                            ? 'chat-screen-audio-on'
                            : 'chat-screen-audio-off'
                        }`}
                        onClick={() => toggleShareAudioFor(chat.key)}
                      >
                        {voice.screenAudioEnabled ? '🔊 Share Audio' : '🔇 Audio Off'}
                      </button>
                      <label
                        className="chat-screen-vol-slider"
                        title="Outgoing shared screen volume (0%-200%)"
                      >
                        <input
                          type="range"
                          min={0}
                          max={200}
                          step={5}
                          disabled={!voice.screenAudioEnabled}
                          value={localScreenVolPct}
                          onChange={(e) => setLocalScreenVolume(Number(e.target.value) / 100)}
                          aria-label="Outgoing shared screen volume"
                        />
                        <span className="chat-member-vol-val">{localScreenVolPct}%</span>
                      </label>
                    </div>
                  )}
                  {expandedTarget === 'remote' && voice.remoteScreen?.hasAudio && (
                    <div className="chat-screen-modal-audio">
                      <button
                        type="button"
                        className={`chat-screen-audio-btn ${
                          voice.remoteScreenAudioEnabled && voice.remoteScreen.sharerAudioEnabled
                            ? 'chat-screen-audio-on'
                            : 'chat-screen-audio-off'
                        }`}
                        disabled={!voice.remoteScreen.sharerAudioEnabled}
                        onClick={() => toggleRemoteScreenAudioFor(chat.key)}
                      >
                        {!voice.remoteScreen.sharerAudioEnabled
                          ? '🔇 Sharer muted'
                          : voice.remoteScreenAudioEnabled
                            ? '🔊 Screen Audio'
                            : '🔇 Screen Muted'}
                      </button>
                      <label
                        className="chat-screen-vol-slider"
                        title="Shared screen playback volume (0%-200%)"
                      >
                        <input
                          type="range"
                          min={0}
                          max={200}
                          step={5}
                          disabled={
                            !voice.remoteScreen.sharerAudioEnabled || !voice.remoteScreenAudioEnabled
                          }
                          value={remoteScreenVolPct}
                          onChange={(e) => setRemoteScreenVolume(Number(e.target.value) / 100)}
                          aria-label="Remote shared screen volume"
                        />
                        <span className="chat-member-vol-val">{remoteScreenVolPct}%</span>
                      </label>
                    </div>
                  )}
                  <button
                    type="button"
                    className="chat-screen-expand-btn"
                    onClick={() => setWindowMaximized((prev) => !prev)}
                    title={
                      windowMaximized
                        ? 'Restore theater size'
                        : 'Expand across the full browser window (not fullscreen)'
                    }
                  >
                    {windowMaximized ? '🗗 Restore' : '⬜ Full Window'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost chat-icon-btn"
                    onClick={() => setExpandedTarget(null)}
                    aria-label="Close expanded screen"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="chat-screen-modal-body">
                {expandedTarget === 'local' && voice.localScreenStream ? (
                  <ScreenVideo
                    stream={voice.localScreenStream}
                    className="chat-screen-modal-video"
                  />
                ) : expandedTarget === 'remote' && voice.remoteScreen ? (
                  <ScreenVideo
                    stream={voice.remoteScreen.stream}
                    className="chat-screen-modal-video"
                  />
                ) : (
                  <div className="chat-screen-connecting chat-screen-connecting-lg">
                    Connecting to @{remoteSharerName}&apos;s screen…
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {lightboxImage &&
        createPortal(
          <div
            className="chat-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={`Image preview: ${lightboxImage.name}`}
            onClick={() => setLightboxImage(null)}
          >
            <div className="chat-lightbox-box" onClick={(e) => e.stopPropagation()}>
              <div className="chat-lightbox-head">
                <span className="chat-lightbox-title" title={lightboxImage.name}>
                  🖼️ {lightboxImage.name}
                  <span className="chat-lightbox-size">
                    ({formatFileSize(lightboxImage.size)})
                  </span>
                </span>
                <div className="chat-lightbox-actions">
                  <a
                    href={chatAttachmentUrl(lightboxImage.id, true)}
                    download={lightboxImage.name}
                    className="btn chat-lightbox-dl"
                  >
                    ⬇ Download
                  </a>
                  <button
                    type="button"
                    className="btn btn-ghost chat-icon-btn"
                    onClick={() => setLightboxImage(null)}
                    aria-label="Close image preview"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="chat-lightbox-body">
                <img
                  src={chatAttachmentUrl(lightboxImage.id)}
                  alt={lightboxImage.name}
                  className="chat-lightbox-img"
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

type ChatPanelTab = 'friends' | 'recent' | 'online';

interface ChatListRowItem {
  key: string;
  kind: 'dm' | 'group';
  title: string;
  username: string;
  userId: string | null;
  displayName: string | null;
  avatar: string | null;
  groupId: string | null;
  members: Array<{ username: string; userId: string | null }>;
  lastMessage: string;
  lastSender: string | null;
  lastFromMe: boolean;
  lastAt: string;
  hasMessages: boolean;
  isOpen: boolean;
  voiceActive: boolean;
  screenActive: boolean;
  unread: number;
  isOnline: boolean;
  activity: string | null;
  friendStatus: FriendStatus;
  invitedGroup: boolean;
}

export function ChatDock() {
  const {
    me,
    canChat,
    online,
    panelOpen,
    setPanelOpen,
    conversations,
    openChats,
    openChat,
    openGroupChat,
    startChatByUsername,
    createGroup,
    unreadFor,
    totalUnread,
    activeVoiceCount,
    avatarForUsername,
    friends,
    pendingIn,
    pendingOut,
    friendGroupIds,
    respondToFriendRequest,
  } = useChat();

  const [target, setTarget] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [suggestions, setSuggestions] = useState<ChatPeer[]>([]);
  const [searchState, setSearchState] = useState<'idle' | 'searching' | 'done'>('idle');
  const [authOpen, setAuthOpen] = useState(false);
  // CPU & RAM saver: drop the moon light-ray canvas entirely while frozen.
  const frozen = useFreezeMode();

  // Taskbar tab: Friends (left) | Recent (middle) | Online (right)
  const [presence, setPresence] = useState<PresenceSnapshot>(getPresenceSnapshot);
  const [activeTab, setActiveTab] = useState<ChatPanelTab>('friends');

  // Create Group form state
  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupMemberInput, setGroupMemberInput] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [groupSuggestions, setGroupSuggestions] = useState<ChatPeer[]>([]);
  const [groupSearchState, setGroupSearchState] = useState<'idle' | 'searching' | 'done'>('idle');
  const [groupCheckingMember, setGroupCheckingMember] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);

  // Draggable rail button state (default top-right below Header)
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window === 'undefined' ? 900 : window.innerHeight,
  );
  const [railTop, setRailTop] = useState<number>(() => {
    const saved = chatUiStorage.get<number | null>(RAIL_TOP_KEY, null);
    return clampRailTop(typeof saved === 'number' ? saved : DEFAULT_RAIL_TOP);
  });
  const [railDragging, setRailDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startTop: number;
    currentTop: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const onResize = () => {
      setViewportHeight(window.innerHeight);
      setRailTop((prev) => clampRailTop(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const moonBrightness = computeMoonBrightness(railTop, viewportHeight);

  useEffect(() => subscribePresence(setPresence), []);

  // Clicking the Header's "N Online" pill opens Chat straight to Online players.
  useEffect(() => {
    const onOpenActive = () => {
      setPanelOpen(true);
      setActiveTab('online');
    };
    window.addEventListener('orz:open-active-chat', onOpenActive);
    return () => window.removeEventListener('orz:open-active-chat', onOpenActive);
  }, [setPanelOpen]);

  const meLower = me?.toLowerCase() ?? null;
  const recommendedUsers = useMemo(
    () =>
      presence.onlineUsers.filter(
        (entry) => entry.username && entry.username.toLowerCase() !== meLower,
      ),
    [meLower, presence.onlineUsers],
  );
  const onlineUsernamesSet = useMemo(
    () =>
      new Set(
        presence.onlineUsers
          .map((entry) => entry.username?.toLowerCase())
          .filter((name): name is string => Boolean(name)),
      ),
    [presence.onlineUsers],
  );
  const presenceByUser = useMemo(() => {
    const map = new Map<string, (typeof recommendedUsers)[number]>();
    for (const entry of recommendedUsers) {
      if (entry.username) map.set(entry.username.toLowerCase(), entry);
    }
    return map;
  }, [recommendedUsers]);

  const friendBundle = useMemo<FriendBundle>(
    () => ({ friends, pendingIn, pendingOut }),
    [friends, pendingIn, pendingOut],
  );
  const friendUsernamesSet = useMemo(
    () => new Set(friends.map((entry) => entry.username.toLowerCase())),
    [friends],
  );
  const friendGroupIdsSet = useMemo(() => new Set(friendGroupIds), [friendGroupIds]);

  const { friendItems, recentItems, friendsUnreadCount, recentUnreadCount } = useMemo(() => {
    const convByKey = new Map(conversations.map((conv) => [conv.key, conv]));
    const nextFriends: ChatListRowItem[] = [];
    const nextRecent: ChatListRowItem[] = [];

    // 1. All accepted friends belong in the Friends tab (even before any messages).
    for (const entry of friends) {
      const key = entry.username.toLowerCase();
      if (meLower && key === meLower) continue;
      const conv = convByKey.get(key);
      const live = presenceByUser.get(key);
      const unread = unreadFor(key);
      nextFriends.push({
        key,
        kind: 'dm',
        title: conv?.title ?? entry.username,
        username: conv?.username ?? entry.username,
        userId: conv?.userId ?? entry.userId ?? live?.userId ?? null,
        displayName: conv?.displayName ?? live?.displayName ?? null,
        avatar: conv?.avatar ?? live?.avatar ?? avatarForUsername(entry.username),
        groupId: null,
        members: [],
        lastMessage: conv?.lastMessage ?? '',
        lastSender: conv?.lastSender ?? null,
        lastFromMe: conv?.lastFromMe ?? false,
        lastAt: conv?.lastAt ?? entry.createdAt ?? '',
        hasMessages: Boolean(conv?.hasMessages),
        isOpen: Boolean(conv?.isOpen),
        voiceActive: Boolean(conv?.voiceActive),
        screenActive: Boolean(conv?.screenActive),
        unread,
        isOnline: onlineUsernamesSet.has(key),
        activity: live?.activity ?? null,
        friendStatus: 'friends',
        invitedGroup: false,
      });
    }

    // 2. Partition existing conversations: added groups -> Friends; non-friend DMs & invited groups -> Recent.
    const recentDmKeys = new Set<string>();
    for (const conv of conversations) {
      const unread = unreadFor(conv.key);
      if (conv.kind === 'group') {
        const addedToFriends = Boolean(conv.groupId && friendGroupIdsSet.has(conv.groupId));
        const item: ChatListRowItem = {
          key: conv.key,
          kind: 'group',
          title: conv.title,
          username: conv.username,
          userId: null,
          displayName: null,
          avatar: null,
          groupId: conv.groupId,
          members: conv.members,
          lastMessage: conv.lastMessage,
          lastSender: conv.lastSender,
          lastFromMe: conv.lastFromMe,
          lastAt: conv.lastAt,
          hasMessages: conv.hasMessages,
          isOpen: conv.isOpen,
          voiceActive: conv.voiceActive,
          screenActive: conv.screenActive,
          unread,
          isOnline: false,
          activity: null,
          friendStatus: 'none',
          invitedGroup: !addedToFriends,
        };
        if (addedToFriends) nextFriends.push(item);
        else nextRecent.push(item);
        continue;
      }

      if (friendUsernamesSet.has(conv.key)) continue;
      recentDmKeys.add(conv.key);
      const live = presenceByUser.get(conv.key);
      nextRecent.push({
        key: conv.key,
        kind: 'dm',
        title: conv.title,
        username: conv.username,
        userId: conv.userId ?? live?.userId ?? null,
        displayName: conv.displayName ?? live?.displayName ?? null,
        avatar: conv.avatar ?? live?.avatar ?? avatarForUsername(conv.username),
        groupId: null,
        members: [],
        lastMessage: conv.lastMessage,
        lastSender: conv.lastSender,
        lastFromMe: conv.lastFromMe,
        lastAt: conv.lastAt,
        hasMessages: conv.hasMessages,
        isOpen: conv.isOpen,
        voiceActive: conv.voiceActive,
        screenActive: conv.screenActive,
        unread,
        isOnline: onlineUsernamesSet.has(conv.key),
        activity: live?.activity ?? null,
        friendStatus: friendStatusOf(friendBundle, conv.username),
        invitedGroup: false,
      });
    }

    // 3. Ensure pending incoming & outgoing friend requests also show in Recent even without DM history.
    for (const [list, status] of [
      [pendingIn, 'pending-in'] as const,
      [pendingOut, 'pending-out'] as const,
    ]) {
      for (const entry of list) {
        const key = entry.username.toLowerCase();
        if ((meLower && key === meLower) || friendUsernamesSet.has(key) || recentDmKeys.has(key)) {
          continue;
        }
        recentDmKeys.add(key);
        const live = presenceByUser.get(key);
        nextRecent.push({
          key,
          kind: 'dm',
          title: entry.username,
          username: entry.username,
          userId: entry.userId ?? live?.userId ?? null,
          displayName: live?.displayName ?? null,
          avatar: live?.avatar ?? avatarForUsername(entry.username),
          groupId: null,
          members: [],
          lastMessage: '',
          lastSender: null,
          lastFromMe: false,
          lastAt: entry.createdAt ?? '',
          hasMessages: false,
          isOpen: false,
          voiceActive: false,
          screenActive: false,
          unread: unreadFor(key),
          isOnline: onlineUsernamesSet.has(key),
          activity: live?.activity ?? null,
          friendStatus: status,
          invitedGroup: false,
        });
      }
    }

    // Sort Friends: active voice/screen -> unread -> messages (newest) -> online -> alphabetical.
    nextFriends.sort((a, b) => {
      const aLive = a.voiceActive || a.screenActive ? 1 : 0;
      const bLive = b.voiceActive || b.screenActive ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      if ((a.unread > 0) !== (b.unread > 0)) return b.unread - a.unread;
      if (a.hasMessages !== b.hasMessages) return a.hasMessages ? -1 : 1;
      if (a.hasMessages && b.hasMessages && a.lastAt !== b.lastAt) {
        return b.lastAt.localeCompare(a.lastAt);
      }
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      if (a.lastAt !== b.lastAt) return b.lastAt.localeCompare(a.lastAt);
      return a.title.localeCompare(b.title);
    });

    // Sort Recent: incoming requests -> active voice/screen -> unread -> newest activity.
    nextRecent.sort((a, b) => {
      const aReq = a.friendStatus === 'pending-in' ? 1 : 0;
      const bReq = b.friendStatus === 'pending-in' ? 1 : 0;
      if (aReq !== bReq) return bReq - aReq;
      const aLive = a.voiceActive || a.screenActive ? 1 : 0;
      const bLive = b.voiceActive || b.screenActive ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      if ((a.unread > 0) !== (b.unread > 0)) return b.unread - a.unread;
      if (a.lastAt !== b.lastAt) return b.lastAt.localeCompare(a.lastAt);
      return a.title.localeCompare(b.title);
    });

    const fUnread = nextFriends.reduce((sum, item) => sum + item.unread, 0);
    const rUnread = nextRecent.reduce((sum, item) => sum + item.unread, 0) + pendingIn.length;

    return {
      friendItems: nextFriends,
      recentItems: nextRecent,
      friendsUnreadCount: fUnread,
      recentUnreadCount: rUnread,
    };
  }, [
    avatarForUsername,
    conversations,
    friendBundle,
    friendGroupIdsSet,
    friendUsernamesSet,
    friends,
    meLower,
    onlineUsernamesSet,
    pendingIn,
    pendingOut,
    presenceByUser,
    unreadFor,
  ]);

  const cleanSearch = normalizeChatUsername(target);
  const searchLower = cleanSearch.toLowerCase();

  const matchesListItem = (item: ChatListRowItem, query: string): boolean => {
    if (!query) return true;
    if (item.title.toLowerCase().includes(query)) return true;
    if (item.username.toLowerCase().includes(query)) return true;
    if (item.displayName && item.displayName.toLowerCase().includes(query)) return true;
    if (item.kind === 'group') {
      if (item.members.some((m) => m.username.toLowerCase().includes(query))) return true;
    }
    if (item.lastMessage && item.lastMessage.toLowerCase().includes(query)) return true;
    return false;
  };

  const filteredFriendItems = useMemo(
    () => (searchLower ? friendItems.filter((item) => matchesListItem(item, searchLower)) : friendItems),
    [friendItems, searchLower],
  );
  const filteredRecentItems = useMemo(
    () => (searchLower ? recentItems.filter((item) => matchesListItem(item, searchLower)) : recentItems),
    [recentItems, searchLower],
  );
  const filteredOnlineUsers = useMemo(() => {
    if (!searchLower) return recommendedUsers;
    return recommendedUsers.filter((entry) => {
      const uname = (entry.username ?? '').toLowerCase();
      const dname = (entry.displayName ?? '').toLowerCase();
      const act = (entry.activity ?? '').toLowerCase();
      return uname.includes(searchLower) || dname.includes(searchLower) || act.includes(searchLower);
    });
  }, [recommendedUsers, searchLower]);

  const handleRailPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTop: railTop,
      currentTop: railTop,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleRailPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
      setRailDragging(true);
    }
    if (!drag.moved) return;
    const nextTop = clampRailTop(drag.startTop + dy);
    drag.currentTop = nextTop;
    setRailTop(nextTop);
  };

  const finishRailDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.moved) {
      suppressClickRef.current = true;
      chatUiStorage.set(RAIL_TOP_KEY, drag.currentTop);
    }
    setRailDragging(false);
  };

  const handleRailClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setPanelOpen(!panelOpen);
  };

  // Live username discovery for Friends / Recent tabs (Online tab strictly searches live online players).
  useEffect(() => {
    const query = normalizeChatUsername(target);
    if (!panelOpen || !me || !canChat || activeTab === 'online' || query.length < 1) {
      setSuggestions([]);
      setSearchState('idle');
      return;
    }

    let cancelled = false;
    setSearchState('searching');
    const timer = window.setTimeout(() => {
      void searchChatPeers(query, me, 5).then((results) => {
        if (!cancelled) {
          setSuggestions(results);
          setSearchState('done');
        }
      });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, canChat, me, panelOpen, target]);

  const extraSuggestions = useMemo(() => {
    if (!searchLower || activeTab === 'online') return [];
    const shownKeys = new Set(
      (activeTab === 'friends' ? filteredFriendItems : filteredRecentItems)
        .filter((item) => item.kind === 'dm')
        .map((item) => item.key),
    );
    return suggestions.filter((peer) => !shownKeys.has(peer.username.toLowerCase()));
  }, [activeTab, filteredFriendItems, filteredRecentItems, searchLower, suggestions]);

  // Live username search inside Create Group member picker (online & offline).
  useEffect(() => {
    const query = normalizeChatUsername(groupMemberInput);
    if (!panelOpen || !groupFormOpen || !me || !canChat || query.length < 1) {
      setGroupSuggestions([]);
      setGroupSearchState('idle');
      return;
    }

    let cancelled = false;
    setGroupSearchState('searching');
    const timer = window.setTimeout(() => {
      void searchChatPeers(query, me, 5).then((results) => {
        if (!cancelled) {
          const picked = new Set(groupMembers.map((m) => m.toLowerCase()));
          setGroupSuggestions(results.filter((p) => !picked.has(p.username.toLowerCase())));
          setGroupSearchState('done');
        }
      });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canChat, groupFormOpen, groupMemberInput, groupMembers, me, panelOpen]);

  const handleOpenPeer = (peer: ChatPeer) => {
    setTarget('');
    setTargetError(null);
    setSuggestions([]);
    void openChat(peer);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const handleOpenGroup = (groupId: string) => {
    openGroupChat(groupId);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const handleStartChat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (starting || !target.trim()) return;
    if (activeTab === 'online') {
      const firstOnline = filteredOnlineUsers[0];
      if (firstOnline?.username) {
        handleOpenPeer({
          username: firstOnline.username,
          userId: firstOnline.userId,
          displayName: firstOnline.displayName,
          avatar: firstOnline.avatar ?? avatarForUsername(firstOnline.username),
        });
      }
      return;
    }
    if (activeTab === 'friends' && filteredFriendItems.length === 1) {
      const only = filteredFriendItems[0];
      if (only.kind === 'group' && only.groupId) {
        handleOpenGroup(only.groupId);
      } else {
        handleOpenPeer({
          username: only.username,
          userId: only.userId,
          displayName: only.displayName,
          avatar: only.avatar,
        });
      }
      return;
    }
    setStarting(true);
    setTargetError(null);
    const result = await startChatByUsername(target);
    setStarting(false);
    if (result.error) {
      setTargetError(result.error);
      return;
    }
    setTarget('');
    setSuggestions([]);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const addDraftMember = async (raw: string, alreadyVerified = false) => {
    const clean = normalizeChatUsername(raw);
    if (!clean) return;
    if (me && clean.toLowerCase() === me.toLowerCase()) {
      setGroupError('You are automatically included in the group.');
      return;
    }
    if (groupMembers.some((m) => m.toLowerCase() === clean.toLowerCase())) {
      setGroupMemberInput('');
      setGroupSuggestions([]);
      setGroupSearchState('idle');
      return;
    }

    let canonicalName = clean;
    if (!alreadyVerified) {
      const validationErr = validateUsername(clean);
      if (validationErr) {
        setGroupError(validationErr);
        return;
      }
      setGroupCheckingMember(true);
      setGroupError(null);
      const existing = await verifyExistingUser(clean);
      setGroupCheckingMember(false);
      if (!existing) {
        setGroupError(`User "@${clean}" does not exist.`);
        return;
      }
      canonicalName = existing.username;
    }

    setGroupMembers((prev) =>
      prev.some((m) => m.toLowerCase() === canonicalName.toLowerCase())
        ? prev
        : [...prev, canonicalName],
    );
    setGroupMemberInput('');
    setGroupSuggestions([]);
    setGroupSearchState('idle');
    setGroupError(null);
  };

  const handleCreateGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (groupBusy) return;
    const allMembers = [...groupMembers];
    const pending = normalizeChatUsername(groupMemberInput);
    if (pending && !allMembers.some((m) => m.toLowerCase() === pending.toLowerCase())) {
      allMembers.push(pending);
    }
    setGroupBusy(true);
    setGroupError(null);
    const result = await createGroup(groupName, allMembers);
    setGroupBusy(false);
    if (result.error) {
      setGroupError(result.error);
      return;
    }
    setGroupName('');
    setGroupMemberInput('');
    setGroupMembers([]);
    setGroupSuggestions([]);
    setGroupFormOpen(false);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    stopGameHotkeys(event);
    if (event.key === 'Escape' && panelOpen) {
      setPanelOpen(false);
    }
  };

  const renderConversationRow = (item: ChatListRowItem) => {
    const isGroup = item.kind === 'group';
    const preview = item.hasMessages
      ? item.lastFromMe
        ? `You: ${item.lastMessage}`
        : isGroup && item.lastSender
          ? `${item.lastSender}: ${item.lastMessage}`
          : item.lastMessage
      : isGroup
        ? item.invitedGroup
          ? `${item.members.length} members · Invited group`
          : `${item.members.length} members · Say hi`
        : item.friendStatus === 'pending-in'
          ? 'Sent you a friend request'
          : item.friendStatus === 'pending-out'
            ? 'Friend request sent'
            : item.isOnline && item.activity
              ? item.activity
              : item.friendStatus === 'friends'
                ? 'Friend · Say hi'
                : 'New chat · Say hi';

    return (
      <li key={item.key} className="chat-conversation-row">
        <button
          type="button"
          className={`chat-conversation ${item.unread > 0 ? 'chat-conversation-unread' : ''} ${item.isOpen ? 'chat-conversation-active' : ''}`}
          onClick={() => {
            if (isGroup && item.groupId) {
              handleOpenGroup(item.groupId);
            } else {
              handleOpenPeer({
                username: item.username,
                userId: item.userId,
                displayName: item.displayName,
                avatar: item.avatar,
              });
            }
          }}
        >
          <span className="chat-avatar-status-wrap">
            <UserAvatar
              label={item.title}
              avatar={item.avatar}
              isGroup={isGroup}
              speaking={item.voiceActive}
            />
            {!isGroup && item.isOnline && (
              <span className="chat-avatar-online-dot" title="Online now" aria-label="Online" />
            )}
          </span>
          <span className="chat-conversation-main">
            <span className="chat-conversation-name-row">
              <span className="chat-conversation-name">{item.title}</span>
              {isGroup && (
                <span className="chat-group-count-badge">{item.members.length}</span>
              )}
              {item.voiceActive && (
                <span className="chat-voice-pill" title="Voice active">
                  🎙
                </span>
              )}
              {item.screenActive && (
                <span className="chat-voice-pill chat-screen-pill" title="Screen share active">
                  <ShareScreenIcon size={11} />
                </span>
              )}
            </span>
            <span
              className={`chat-conversation-preview ${!item.hasMessages ? 'chat-conversation-preview-empty' : ''}`}
            >
              {preview}
            </span>
          </span>
          <span className="chat-conversation-meta">
            {item.hasMessages && <span>{formatClock(item.lastAt)}</span>}
            {item.unread > 0 && (
              <span className="chat-unread-dot">{item.unread > 9 ? '9+' : item.unread}</span>
            )}
          </span>
        </button>
        {isGroup ? (
          item.groupId && <GroupFriendAction groupId={item.groupId} />
        ) : (
          <FriendAction username={item.username} />
        )}
      </li>
    );
  };

  const searchPlaceholder =
    activeTab === 'friends'
      ? '🔍 Search friends & groups…'
      : activeTab === 'online'
        ? '🔍 Search online players…'
        : '🔍 Search recent chats or @user…';

  const searchAriaLabel =
    activeTab === 'friends'
      ? 'Search friends and saved groups'
      : activeTab === 'online'
        ? 'Search online players'
        : 'Search recent chats or find a username';

  return (
    <>
      {!frozen && (
        <MoonRaysBackdrop
          railTop={railTop}
          visible={!panelOpen}
          dragging={railDragging}
          brightness={moonBrightness}
        />
      )}

      <button
        type="button"
        className={`chat-rail-btn ${panelOpen ? 'chat-rail-btn-active chat-rail-btn-moon-crescent' : 'chat-rail-btn-moon-full'} ${railDragging ? 'chat-rail-btn-dragging' : ''}`}
        style={
          {
            top: `${railTop}px`,
            '--moon-brightness': moonBrightness,
          } as CSSProperties
        }
        onPointerDown={handleRailPointerDown}
        onPointerMove={handleRailPointerMove}
        onPointerUp={finishRailDrag}
        onPointerCancel={finishRailDrag}
        onClick={handleRailClick}
        aria-label={panelOpen ? 'Close chats' : 'Open chats'}
        aria-expanded={panelOpen}
        title="Chat, Voice & Screen Share (drag up/down to move)"
      >
        <span className="chat-moon-icon-wrap" aria-hidden="true">
          {panelOpen ? <CrescentMoonChatIcon /> : <FullMoonChatIcon />}
        </span>
        <span className="chat-rail-label" aria-hidden="true">
          Chat
        </span>
        <span className="chat-rail-grip" aria-hidden="true" />
        {me && activeVoiceCount > 0 && (
          <span className="chat-rail-voice-dot" aria-label="Voice or screen active" />
        )}
        {me && totalUnread > 0 && (
          <span className="chat-rail-badge">{totalUnread > 9 ? '9+' : totalUnread}</span>
        )}
      </button>

      <aside
        className={`chat-panel ${panelOpen ? 'chat-panel-open' : ''}`}
        aria-label="Chats"
        aria-hidden={!panelOpen}
        inert={!panelOpen}
        onKeyDown={handlePanelKeyDown}
      >
        <header className="chat-panel-head">
          <div>
            <h2 className="chat-panel-title">Chats</h2>
            <p className="chat-panel-sub">
              {presence.totalOnline} online · messages are retained securely.
            </p>
          </div>
          <div className="chat-panel-head-actions">
            {me && (!online || canChat) && (
              <button
                type="button"
                className={`btn chat-group-toggle-btn ${groupFormOpen ? 'btn-primary' : ''}`}
                onClick={() => {
                  setGroupFormOpen((prev) => !prev);
                  setGroupError(null);
                }}
                aria-expanded={groupFormOpen}
              >
                + Group
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost chat-icon-btn"
              onClick={() => setPanelOpen(false)}
              aria-label="Close chat list"
            >
              ✕
            </button>
          </div>
        </header>

        {me && pendingIn.length > 0 && activeTab !== 'recent' && (
          <ul className="chat-friend-requests" role="status" aria-label="Friend requests">
            {pendingIn.map((request) => (
              <li key={request.id}>
                <span className="chat-friend-request-text">
                  <strong>@{request.username}</strong> wants to be friends
                </span>
                <button
                  type="button"
                  className="chat-friend-btn chat-friend-accept"
                  onClick={() => void respondToFriendRequest(request.id, true)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="chat-friend-btn chat-friend-decline"
                  onClick={() => void respondToFriendRequest(request.id, false)}
                >
                  Decline
                </button>
              </li>
            ))}
          </ul>
        )}

        {!me ? (
          <>
            <div className="chat-view-tabs chat-view-tabs-3" role="tablist" aria-label="Switch chat view">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'friends'}
                className={`chat-view-tab chat-view-tab-friends ${activeTab === 'friends' ? 'chat-view-tab-active' : ''}`}
                onClick={() => setActiveTab('friends')}
              >
                <span>Friends</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'recent'}
                className={`chat-view-tab ${activeTab === 'recent' ? 'chat-view-tab-active' : ''}`}
                onClick={() => setActiveTab('recent')}
              >
                <span>Recent</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'online'}
                className={`chat-view-tab chat-view-tab-online ${activeTab === 'online' ? 'chat-view-tab-active' : ''}`}
                onClick={() => setActiveTab('online')}
              >
                <span className="chat-online-mini-dot" aria-hidden="true" />
                <span>Online</span>
                <span className="chat-view-tab-count">{recommendedUsers.length}</span>
              </button>
            </div>

            {activeTab === 'online' ? (
              recommendedUsers.length === 0 ? (
                <p className="chat-panel-empty">
                  No signed-in players are online right now ({presence.totalOnline} online).
                </p>
              ) : (
                <ul className="chat-conversation-list chat-active-list" role="tabpanel">
                  {recommendedUsers.map((entry) => {
                    const uname = entry.username ?? '';
                    return (
                      <li key={uname.toLowerCase()} className="chat-active-row">
                        <button
                          type="button"
                          className="chat-active-item"
                          onClick={() => setAuthOpen(true)}
                        >
                          <span className="chat-avatar-status-wrap">
                            <UserAvatar
                              label={entry.displayName ?? uname}
                              avatar={entry.avatar ?? avatarForUsername(uname)}
                            />
                            <span
                              className="chat-avatar-online-dot"
                              title="Online now"
                              aria-label="Online"
                            />
                          </span>
                          <span className="chat-active-item-text">
                            <span className="chat-active-item-name">
                              @{uname}
                              {entry.displayName && entry.displayName !== uname && (
                                <span className="chat-active-item-display">
                                  {' '}
                                  · {entry.displayName}
                                </span>
                              )}
                            </span>
                            <span className="chat-active-item-activity">{entry.activity}</span>
                          </span>
                          <span className="chat-suggestion-cta">Login</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : (
              <div className="chat-signin-card" role="tabpanel">
                <p className="chat-panel-hint">
                  Sign in with a username to add friends, create groups, talk over voice, and share your screen.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setAuthOpen(true)}
                >
                  Login / Register
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Collapsible Create Group Panel */}
            {groupFormOpen && (
              <form
                className="chat-create-group"
                onSubmit={(event) => void handleCreateGroup(event)}
              >
                <div className="chat-create-group-head">
                  <span>Create Group</span>
                </div>
                <input
                  type="text"
                  className="chat-group-field"
                  value={groupName}
                  maxLength={32}
                  onChange={(e) => {
                    setGroupName(e.target.value);
                    setGroupError(null);
                  }}
                  placeholder="Group name (e.g. Squad)"
                  aria-label="Group name"
                  disabled={groupBusy}
                />
                <div className="chat-group-member-picker">
                  <input
                    type="text"
                    className="chat-group-field"
                    value={groupMemberInput}
                    maxLength={21}
                    onChange={(e) => {
                      setGroupMemberInput(e.target.value);
                      setGroupError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && groupMemberInput.trim()) {
                        e.preventDefault();
                        void addDraftMember(groupMemberInput);
                      }
                    }}
                    placeholder="Add member @username"
                    aria-label="Add group member username"
                    disabled={groupBusy || groupCheckingMember}
                  />
                  <button
                    type="button"
                    className="btn chat-group-add-btn"
                    disabled={groupBusy || groupCheckingMember || !groupMemberInput.trim()}
                    onClick={() => void addDraftMember(groupMemberInput)}
                  >
                    {groupCheckingMember ? '…' : '+'}
                  </button>
                </div>

                {groupSuggestions.length > 0 ? (
                  <ul className="chat-suggestions" role="listbox" aria-label="Suggested members">
                    {groupSuggestions.map((peer) => (
                      <li key={peer.username.toLowerCase()}>
                        <button
                          type="button"
                          className="chat-suggestion-item"
                          onClick={() => void addDraftMember(peer.username, true)}
                        >
                          <span className="chat-avatar-status-wrap">
                            <UserAvatar label={peer.username} avatar={peer.avatar} />
                            {onlineUsernamesSet.has(peer.username.toLowerCase()) && (
                              <span
                                className="chat-avatar-online-dot"
                                title="Online now"
                                aria-label="Online"
                              />
                            )}
                          </span>
                          <span className="chat-suggestion-text">
                            <span className="chat-suggestion-user">@{peer.username}</span>
                          </span>
                          <span className="chat-suggestion-cta">+ Add</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : groupSearchState === 'searching' ? (
                  <p className="chat-search-feedback" role="status">
                    Searching users…
                  </p>
                ) : groupSearchState === 'done' && normalizeChatUsername(groupMemberInput).length >= 1 ? (
                  <p className="chat-search-feedback chat-search-not-found" role="status">
                    No user found for &ldquo;@{normalizeChatUsername(groupMemberInput)}&rdquo;.
                  </p>
                ) : null}

                {groupMembers.length > 0 && (
                  <div className="chat-group-chips">
                    {groupMembers.map((member) => (
                      <span key={member.toLowerCase()} className="chat-group-chip">
                        @{member}
                        <button
                          type="button"
                          aria-label={`Remove ${member}`}
                          onClick={() =>
                            setGroupMembers((prev) =>
                              prev.filter((m) => m.toLowerCase() !== member.toLowerCase()),
                            )
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {groupError && (
                  <p className="chat-new-error" role="status">
                    {groupError}
                  </p>
                )}

                <div className="chat-create-group-actions">
                  <button
                    type="button"
                    className="btn btn-ghost chat-group-cancel-btn"
                    onClick={() => setGroupFormOpen(false)}
                    disabled={groupBusy}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary chat-group-submit-btn"
                    disabled={
                      groupBusy ||
                      !groupName.trim() ||
                      (groupMembers.length === 0 && !groupMemberInput.trim())
                    }
                  >
                    {groupBusy ? 'Creating…' : 'Create'}
                  </button>
                </div>
              </form>
            )}

            {online && !canChat ? (
              <p className="chat-panel-hint">Restoring your chat session…</p>
            ) : (
              <>
                {/* 3-Tab Taskbar: Friends | Recent | Online */}
                <div className="chat-view-tabs chat-view-tabs-3" role="tablist" aria-label="Switch chat view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'friends'}
                    className={`chat-view-tab chat-view-tab-friends ${activeTab === 'friends' ? 'chat-view-tab-active' : ''}`}
                    onClick={() => setActiveTab('friends')}
                  >
                    <span>Friends</span>
                    <span className="chat-view-tab-count">{friendItems.length}</span>
                    {friendsUnreadCount > 0 && activeTab !== 'friends' && (
                      <span className="chat-view-tab-alert" aria-label={`${friendsUnreadCount} unread`} />
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'recent'}
                    className={`chat-view-tab ${activeTab === 'recent' ? 'chat-view-tab-active' : ''}`}
                    onClick={() => setActiveTab('recent')}
                  >
                    <span>Recent</span>
                    <span className="chat-view-tab-count">{recentItems.length}</span>
                    {recentUnreadCount > 0 && activeTab !== 'recent' && (
                      <span className="chat-view-tab-alert" aria-label={`${recentUnreadCount} updates`} />
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'online'}
                    className={`chat-view-tab chat-view-tab-online ${activeTab === 'online' ? 'chat-view-tab-active' : ''}`}
                    onClick={() => setActiveTab('online')}
                  >
                    <span className="chat-online-mini-dot" aria-hidden="true" />
                    <span>Online</span>
                    <span className="chat-view-tab-count">{recommendedUsers.length}</span>
                  </button>
                </div>

                {/* Scoped Search Bar: filters the active tab (Friends / Recent / Online) */}
                <div className="chat-new-wrap">
                  <form className="chat-new-form" onSubmit={(event) => void handleStartChat(event)}>
                    <input
                      type="search"
                      className="chat-new-input"
                      value={target}
                      maxLength={32}
                      onChange={(event) => {
                        setTarget(event.target.value);
                        setTargetError(null);
                      }}
                      placeholder={searchPlaceholder}
                      aria-label={searchAriaLabel}
                      autoComplete="off"
                      disabled={starting}
                    />
                    {activeTab !== 'online' && target.trim().length > 0 && (
                      <button
                        type="submit"
                        className="btn btn-primary chat-new-btn"
                        disabled={starting}
                      >
                        {starting ? '…' : 'Chat'}
                      </button>
                    )}
                  </form>
                </div>

                {targetError && (
                  <p className="chat-new-error" role="status">
                    {targetError}
                  </p>
                )}

                {activeTab === 'online' ? (
                  filteredOnlineUsers.length === 0 ? (
                    <p className="chat-panel-empty" role="tabpanel">
                      {searchLower
                        ? `No online players match "${cleanSearch}".`
                        : `No other signed-in players are online right now (${presence.totalOnline} online).`}
                    </p>
                  ) : (
                    <ul className="chat-conversation-list chat-active-list" role="tabpanel">
                      {filteredOnlineUsers.map((entry) => {
                        const uname = entry.username ?? '';
                        const isFriend = friendUsernamesSet.has(uname.toLowerCase());
                        return (
                          <li key={uname.toLowerCase()} className="chat-active-row">
                            <button
                              type="button"
                              className="chat-active-item"
                              onClick={() =>
                                handleOpenPeer({
                                  username: uname,
                                  userId: entry.userId,
                                  displayName: entry.displayName,
                                  avatar: entry.avatar ?? avatarForUsername(uname),
                                })
                              }
                            >
                              <span className="chat-avatar-status-wrap">
                                <UserAvatar
                                  label={entry.displayName ?? uname}
                                  avatar={entry.avatar ?? avatarForUsername(uname)}
                                />
                                <span
                                  className="chat-avatar-online-dot"
                                  title="Online now"
                                  aria-label="Online"
                                />
                              </span>
                              <span className="chat-active-item-text">
                                <span className="chat-active-item-name">
                                  @{uname}
                                  {isFriend && (
                                    <span className="chat-friend-tag" title="Friend">
                                      Friend
                                    </span>
                                  )}
                                  {entry.displayName && entry.displayName !== uname && (
                                    <span className="chat-active-item-display">
                                      {' '}
                                      · {entry.displayName}
                                    </span>
                                  )}
                                </span>
                                <span className="chat-active-item-activity">{entry.activity}</span>
                              </span>
                            </button>
                            <FriendAction username={uname} />
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : activeTab === 'friends' ? (
                  <div className="chat-tab-body" role="tabpanel">
                    {filteredFriendItems.length > 0 ? (
                      <ul className="chat-conversation-list">
                        {filteredFriendItems.map(renderConversationRow)}
                      </ul>
                    ) : !searchLower ? (
                      <p className="chat-panel-empty">
                        No friends or saved groups yet. Add friends from <strong>Recent</strong> or{' '}
                        <strong>Online</strong>, or search a username above.
                      </p>
                    ) : extraSuggestions.length === 0 && searchState !== 'searching' ? (
                      <p className="chat-panel-empty">
                        {me && searchLower === me.toLowerCase()
                          ? 'That is your own username.'
                          : `No friends or groups match "${cleanSearch}".`}
                      </p>
                    ) : null}

                    {searchLower && (extraSuggestions.length > 0 || searchState === 'searching') && (
                      <div className="chat-discovery-section">
                        <span className="chat-discovery-label">
                          {searchState === 'searching' ? 'Finding users…' : 'Find new friends'}
                        </span>
                        {extraSuggestions.length > 0 && (
                          <ul className="chat-suggestions" role="listbox" aria-label="Matching users">
                            {extraSuggestions.map((peer) => (
                              <li key={peer.username.toLowerCase()} className="chat-suggestion-row">
                                <button
                                  type="button"
                                  className="chat-suggestion-item"
                                  onClick={() => handleOpenPeer(peer)}
                                >
                                  <span className="chat-avatar-status-wrap">
                                    <UserAvatar label={peer.username} avatar={peer.avatar} />
                                    {onlineUsernamesSet.has(peer.username.toLowerCase()) && (
                                      <span
                                        className="chat-avatar-online-dot"
                                        title="Online now"
                                        aria-label="Online"
                                      />
                                    )}
                                  </span>
                                  <span className="chat-suggestion-text">
                                    <span className="chat-suggestion-user">@{peer.username}</span>
                                    {peer.displayName && peer.displayName !== peer.username && (
                                      <span className="chat-suggestion-display">{peer.displayName}</span>
                                    )}
                                  </span>
                                </button>
                                <FriendAction username={peer.username} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="chat-tab-body" role="tabpanel">
                    {filteredRecentItems.length > 0 ? (
                      <ul className="chat-conversation-list">
                        {filteredRecentItems.map(renderConversationRow)}
                      </ul>
                    ) : !searchLower ? (
                      <p className="chat-panel-empty">
                        No recent non-friend chats or pending group invites. Search a username above or
                        click <strong>+ Group</strong> to start chatting.
                      </p>
                    ) : extraSuggestions.length === 0 && searchState !== 'searching' ? (
                      <p className="chat-panel-empty">
                        {me && searchLower === me.toLowerCase()
                          ? 'That is your own username.'
                          : `No recent chats match "${cleanSearch}".`}
                      </p>
                    ) : null}

                    {searchLower && (extraSuggestions.length > 0 || searchState === 'searching') && (
                      <div className="chat-discovery-section">
                        <span className="chat-discovery-label">
                          {searchState === 'searching' ? 'Finding users…' : 'Start new chat'}
                        </span>
                        {extraSuggestions.length > 0 && (
                          <ul className="chat-suggestions" role="listbox" aria-label="Matching users">
                            {extraSuggestions.map((peer) => (
                              <li key={peer.username.toLowerCase()} className="chat-suggestion-row">
                                <button
                                  type="button"
                                  className="chat-suggestion-item"
                                  onClick={() => handleOpenPeer(peer)}
                                >
                                  <span className="chat-avatar-status-wrap">
                                    <UserAvatar label={peer.username} avatar={peer.avatar} />
                                    {onlineUsernamesSet.has(peer.username.toLowerCase()) && (
                                      <span
                                        className="chat-avatar-online-dot"
                                        title="Online now"
                                        aria-label="Online"
                                      />
                                    )}
                                  </span>
                                  <span className="chat-suggestion-text">
                                    <span className="chat-suggestion-user">@{peer.username}</span>
                                    {peer.displayName && peer.displayName !== peer.username && (
                                      <span className="chat-suggestion-display">{peer.displayName}</span>
                                    )}
                                  </span>
                                </button>
                                <FriendAction username={peer.username} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        <p className="chat-panel-foot">
          Messages are retained to provide the service and may be kept or deleted under the retention policy, a lawful request, or a valid user request.
        </p>
      </aside>

      {me && openChats.length > 0 && (
        <div
          className={`chat-windows ${panelOpen ? 'chat-windows-shifted' : ''}`}
          aria-live="polite"
        >
          {openChats.map((chat) => (
            <ChatWindow key={chat.key} chat={chat} onlineUsernames={onlineUsernamesSet} />
          ))}
        </div>
      )}

      <div onKeyDown={stopGameHotkeys}>
        <AuthModal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          onSuccess={() => setAuthOpen(false)}
        />
      </div>
    </>
  );
}
