import { createGameStorage } from '@/lib/storage';

export interface VoiceSettings {
  /** Preferred microphone input deviceId ('' = System Default). */
  inputDeviceId: string;
  /** Preferred speaker/headphones output deviceId ('' = System Default). */
  outputDeviceId: string;
  /** Self microphone input gain (0..2.0 = 0%..200%, default 1.0 = 100%). */
  micVolume: number;
  /** Default speaker output volume (0..2.0 = 0%..200%, default 1.0 = 100%). */
  outputVolume: number;
  /** Screen share system audio playback volume (0..2.0 = 0%..200%, default 1.0 = 100%). */
  screenAudioVolume: number;
  /** Outgoing screen share system audio volume for the sharer (0..2.0 = 0%..200%, default 1.0 = 100%). */
  localScreenAudioVolume: number;
  /** Per-room (user or group) speaker switch. Missing key defaults to ON (true). */
  localSpeakers: Record<string, boolean>;
  /** Per-user volume multiplier (0..2.0 = 0%..200%, default 1.0 = 100%). Key is lowercase username. */
  userVolumes: Record<string, number>;
  /** Browser Acoustic Echo Cancellation (Discord default: ON). */
  echoCancellation: boolean;
  /** Browser + vocal-band noise suppression (Discord default: ON). */
  noiseSuppression: boolean;
  /** Automatic Gain Control + voice dynamics compressor (Discord default: ON). */
  autoGainControl: boolean;
  /** Speech-only vocal band isolation to reject system/music bleed (Discord default: ON). */
  voiceIsolation: boolean;
  /** Overall noise filtering intensity (0..100, default 75 = Optimal). */
  noiseFilterStrength: number;
  /** Voice Activity Noise Gate that mutes ambient noise between words (Discord default: ON). */
  noiseGate: boolean;
  /** Automatically adapt noise gate threshold to room/fan noise floor (Discord default: ON). */
  autoSensitivity: boolean;
  /** Suppress short mechanical keyboard clacks & mouse clicks (Discord default: ON). */
  clickSuppression: boolean;
  /** Manual noise gate opening threshold in dBFS (-65..-20) when autoSensitivity is OFF. */
  noiseGateThresholdDb: number;
}

export const DISCORD_DEFAULT_VOICE_SETTINGS: Readonly<VoiceSettings> = {
  inputDeviceId: '',
  outputDeviceId: '',
  micVolume: 1,
  outputVolume: 1,
  screenAudioVolume: 1,
  localScreenAudioVolume: 1,
  localSpeakers: {},
  userVolumes: {},
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  voiceIsolation: true,
  noiseFilterStrength: 75,
  noiseGate: true,
  autoSensitivity: true,
  clickSuppression: true,
  noiseGateThresholdDb: -52,
};

const voiceStorage = createGameStorage('settings');
const VOICE_KEY = 'voice';

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeLocalSpeakers(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === 'boolean') out[key] = val;
  }
  return out;
}

function sanitizeUserVolumes(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[key.toLowerCase()] = clamp(val, 0, 2, 1);
    }
  }
  return out;
}

function sanitizeDeviceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'default') return '';
  return trimmed.slice(0, 256);
}

function loadVoiceSettings(): VoiceSettings {
  const raw = voiceStorage.get<Partial<VoiceSettings>>(VOICE_KEY, {});
  return {
    inputDeviceId: sanitizeDeviceId(raw.inputDeviceId),
    outputDeviceId: sanitizeDeviceId(raw.outputDeviceId),
    micVolume: clamp(Number(raw.micVolume), 0, 2, DISCORD_DEFAULT_VOICE_SETTINGS.micVolume),
    outputVolume: clamp(
      Number(raw.outputVolume),
      0,
      2,
      DISCORD_DEFAULT_VOICE_SETTINGS.outputVolume,
    ),
    screenAudioVolume: clamp(
      Number(raw.screenAudioVolume),
      0,
      2,
      DISCORD_DEFAULT_VOICE_SETTINGS.screenAudioVolume,
    ),
    localScreenAudioVolume: clamp(
      Number(raw.localScreenAudioVolume),
      0,
      2,
      DISCORD_DEFAULT_VOICE_SETTINGS.localScreenAudioVolume,
    ),
    localSpeakers: sanitizeLocalSpeakers(raw.localSpeakers),
    userVolumes: sanitizeUserVolumes(raw.userVolumes),
    echoCancellation:
      typeof raw.echoCancellation === 'boolean'
        ? raw.echoCancellation
        : DISCORD_DEFAULT_VOICE_SETTINGS.echoCancellation,
    noiseSuppression:
      typeof raw.noiseSuppression === 'boolean'
        ? raw.noiseSuppression
        : DISCORD_DEFAULT_VOICE_SETTINGS.noiseSuppression,
    autoGainControl:
      typeof raw.autoGainControl === 'boolean'
        ? raw.autoGainControl
        : DISCORD_DEFAULT_VOICE_SETTINGS.autoGainControl,
    voiceIsolation:
      typeof raw.voiceIsolation === 'boolean'
        ? raw.voiceIsolation
        : DISCORD_DEFAULT_VOICE_SETTINGS.voiceIsolation,
    noiseFilterStrength: clamp(
      Number(raw.noiseFilterStrength),
      0,
      100,
      DISCORD_DEFAULT_VOICE_SETTINGS.noiseFilterStrength,
    ),
    noiseGate:
      typeof raw.noiseGate === 'boolean'
        ? raw.noiseGate
        : DISCORD_DEFAULT_VOICE_SETTINGS.noiseGate,
    autoSensitivity:
      typeof raw.autoSensitivity === 'boolean'
        ? raw.autoSensitivity
        : DISCORD_DEFAULT_VOICE_SETTINGS.autoSensitivity,
    clickSuppression:
      typeof raw.clickSuppression === 'boolean'
        ? raw.clickSuppression
        : DISCORD_DEFAULT_VOICE_SETTINGS.clickSuppression,
    noiseGateThresholdDb: clamp(
      Number(raw.noiseGateThresholdDb),
      -65,
      -20,
      DISCORD_DEFAULT_VOICE_SETTINGS.noiseGateThresholdDb,
    ),
  };
}

let currentSettings: VoiceSettings = loadVoiceSettings();
const listeners = new Set<(next: VoiceSettings) => void>();

export function getVoiceSettings(): VoiceSettings {
  return currentSettings;
}

/**
 * Group rooms are keyed `group:<id>`; anything else is a DM (a lowercase
 * username). Kept as a local check so this module never imports `chat.ts`.
 */
function isGroupRoomKey(roomKey: string): boolean {
  return roomKey.startsWith('group:');
}

/** DMs start audible; a group you were invited into starts muted until you opt in. */
function defaultSpeakerFor(roomKey: string): boolean {
  return !isGroupRoomKey(roomKey);
}

/** Whether a specific user/group room's speaker is enabled. */
export function isLocalSpeakerEnabled(settings: VoiceSettings, roomKey: string): boolean {
  const stored = settings.localSpeakers[roomKey];
  return typeof stored === 'boolean' ? stored : defaultSpeakerFor(roomKey);
}

/** Individual peer volume multiplier (0..2.0 = 0%..200%, default 1.0 = 100%). */
export function getUserVolume(settings: VoiceSettings, username: string): number {
  const key = username.trim().toLowerCase();
  return settings.userVolumes[key] ?? 1;
}

export function subscribeVoiceSettings(listener: (next: VoiceSettings) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function commit(next: VoiceSettings): VoiceSettings {
  currentSettings = next;
  voiceStorage.set(VOICE_KEY, next);
  for (const listener of listeners) listener(next);
  return next;
}

export function updateVoiceSettings(patch: Partial<VoiceSettings>): VoiceSettings {
  const next: VoiceSettings = {
    inputDeviceId:
      patch.inputDeviceId !== undefined
        ? sanitizeDeviceId(patch.inputDeviceId)
        : currentSettings.inputDeviceId,
    outputDeviceId:
      patch.outputDeviceId !== undefined
        ? sanitizeDeviceId(patch.outputDeviceId)
        : currentSettings.outputDeviceId,
    micVolume:
      patch.micVolume !== undefined
        ? clamp(patch.micVolume, 0, 2, currentSettings.micVolume)
        : currentSettings.micVolume,
    outputVolume:
      patch.outputVolume !== undefined
        ? clamp(patch.outputVolume, 0, 2, currentSettings.outputVolume)
        : currentSettings.outputVolume,
    screenAudioVolume:
      patch.screenAudioVolume !== undefined
        ? clamp(patch.screenAudioVolume, 0, 2, currentSettings.screenAudioVolume)
        : currentSettings.screenAudioVolume,
    localScreenAudioVolume:
      patch.localScreenAudioVolume !== undefined
        ? clamp(patch.localScreenAudioVolume, 0, 2, currentSettings.localScreenAudioVolume)
        : currentSettings.localScreenAudioVolume,
    localSpeakers:
      patch.localSpeakers !== undefined
        ? sanitizeLocalSpeakers(patch.localSpeakers)
        : currentSettings.localSpeakers,
    userVolumes:
      patch.userVolumes !== undefined
        ? sanitizeUserVolumes(patch.userVolumes)
        : currentSettings.userVolumes,
    echoCancellation:
      typeof patch.echoCancellation === 'boolean'
        ? patch.echoCancellation
        : currentSettings.echoCancellation,
    noiseSuppression:
      typeof patch.noiseSuppression === 'boolean'
        ? patch.noiseSuppression
        : currentSettings.noiseSuppression,
    autoGainControl:
      typeof patch.autoGainControl === 'boolean'
        ? patch.autoGainControl
        : currentSettings.autoGainControl,
    voiceIsolation:
      typeof patch.voiceIsolation === 'boolean'
        ? patch.voiceIsolation
        : currentSettings.voiceIsolation,
    noiseFilterStrength:
      patch.noiseFilterStrength !== undefined
        ? clamp(patch.noiseFilterStrength, 0, 100, currentSettings.noiseFilterStrength)
        : currentSettings.noiseFilterStrength,
    noiseGate:
      typeof patch.noiseGate === 'boolean'
        ? patch.noiseGate
        : currentSettings.noiseGate,
    autoSensitivity:
      typeof patch.autoSensitivity === 'boolean'
        ? patch.autoSensitivity
        : currentSettings.autoSensitivity,
    clickSuppression:
      typeof patch.clickSuppression === 'boolean'
        ? patch.clickSuppression
        : currentSettings.clickSuppression,
    noiseGateThresholdDb:
      patch.noiseGateThresholdDb !== undefined
        ? clamp(patch.noiseGateThresholdDb, -65, -20, currentSettings.noiseGateThresholdDb)
        : currentSettings.noiseGateThresholdDb,
  };
  return commit(next);
}

/** Toggle or set the speaker switch for a single user or group room. */
export function setLocalSpeakerEnabled(roomKey: string, enabled: boolean): VoiceSettings {
  const nextLocal = { ...currentSettings.localSpeakers };
  // Only persist a value that differs from this room type's default, so a DM
  // that is turned back on clears its override instead of storing `true`.
  if (enabled === defaultSpeakerFor(roomKey)) delete nextLocal[roomKey];
  else nextLocal[roomKey] = enabled;
  return commit({ ...currentSettings, localSpeakers: nextLocal });
}

/** Set an individual user's volume (0..2.0 = 0%..200%, default 1.0 = 100%). */
export function setUserVolume(username: string, volume: number): VoiceSettings {
  const key = username.trim().toLowerCase();
  if (!key) return currentSettings;
  const clamped = clamp(volume, 0, 2, 1);
  const nextVolumes = { ...currentSettings.userVolumes };
  if (Math.abs(clamped - 1) < 0.005) delete nextVolumes[key];
  else nextVolumes[key] = Math.round(clamped * 100) / 100;
  return commit({ ...currentSettings, userVolumes: nextVolumes });
}

export function resetVoiceSettings(): VoiceSettings {
  return commit({
    ...DISCORD_DEFAULT_VOICE_SETTINGS,
    localSpeakers: { ...currentSettings.localSpeakers },
    userVolumes: { ...currentSettings.userVolumes },
  });
}
