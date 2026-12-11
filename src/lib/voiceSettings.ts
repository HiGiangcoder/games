import { createGameStorage } from '@/lib/storage';

export interface VoiceSettings {
  /** Global master microphone switch (ON = allowed to talk when local mic is enabled; OFF = mute all). */
  globalMicEnabled: boolean;
  /** Global master speaker switch to hear incoming voice across all chats/groups (default: ON). */
  speakerEnabled: boolean;
  /** Per-room (user or group) local speaker overrides. Missing key defaults to ON (true). */
  localSpeakers: Record<string, boolean>;
  /** Output volume multiplier (0..1, default 1.0 = 100%). */
  outputVolume: number;
  /** Browser Acoustic Echo Cancellation (Discord default: ON). */
  echoCancellation: boolean;
  /** Browser + High-pass rumble noise suppression (Discord default: ON). */
  noiseSuppression: boolean;
  /** Automatic Gain Control + voice dynamics compressor (Discord default: ON). */
  autoGainControl: boolean;
  /** Voice Activity Noise Gate that mutes background noise between words (Discord default: ON). */
  noiseGate: boolean;
  /** Noise gate opening threshold in dBFS (-65..-20, Discord-like default: -45 dB). */
  noiseGateThresholdDb: number;
}

export const DISCORD_DEFAULT_VOICE_SETTINGS: Readonly<VoiceSettings> = {
  globalMicEnabled: true,
  speakerEnabled: true,
  localSpeakers: {},
  outputVolume: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  noiseGate: true,
  noiseGateThresholdDb: -45,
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

function loadVoiceSettings(): VoiceSettings {
  const raw = voiceStorage.get<Partial<VoiceSettings>>(VOICE_KEY, {});
  return {
    globalMicEnabled:
      typeof raw.globalMicEnabled === 'boolean'
        ? raw.globalMicEnabled
        : DISCORD_DEFAULT_VOICE_SETTINGS.globalMicEnabled,
    speakerEnabled:
      typeof raw.speakerEnabled === 'boolean'
        ? raw.speakerEnabled
        : DISCORD_DEFAULT_VOICE_SETTINGS.speakerEnabled,
    localSpeakers: sanitizeLocalSpeakers(raw.localSpeakers),
    outputVolume: clamp(
      Number(raw.outputVolume),
      0,
      1,
      DISCORD_DEFAULT_VOICE_SETTINGS.outputVolume,
    ),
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
    noiseGate:
      typeof raw.noiseGate === 'boolean'
        ? raw.noiseGate
        : DISCORD_DEFAULT_VOICE_SETTINGS.noiseGate,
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

/** Whether a specific user/group room's local speaker toggle is ON (default: true). */
export function isLocalSpeakerEnabled(
  settings: VoiceSettings,
  roomKey: string,
): boolean {
  return settings.localSpeakers[roomKey] ?? true;
}

/** Effective speaker state for a room: both Global Speaker AND Local Speaker must be ON. */
export function isEffectiveSpeakerEnabled(
  settings: VoiceSettings,
  roomKey: string,
): boolean {
  return settings.speakerEnabled && isLocalSpeakerEnabled(settings, roomKey);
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
    globalMicEnabled:
      typeof patch.globalMicEnabled === 'boolean'
        ? patch.globalMicEnabled
        : currentSettings.globalMicEnabled,
    speakerEnabled:
      typeof patch.speakerEnabled === 'boolean'
        ? patch.speakerEnabled
        : currentSettings.speakerEnabled,
    localSpeakers:
      patch.localSpeakers !== undefined
        ? sanitizeLocalSpeakers(patch.localSpeakers)
        : currentSettings.localSpeakers,
    outputVolume:
      patch.outputVolume !== undefined
        ? clamp(patch.outputVolume, 0, 1, currentSettings.outputVolume)
        : currentSettings.outputVolume,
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
    noiseGate:
      typeof patch.noiseGate === 'boolean'
        ? patch.noiseGate
        : currentSettings.noiseGate,
    noiseGateThresholdDb:
      patch.noiseGateThresholdDb !== undefined
        ? clamp(patch.noiseGateThresholdDb, -65, -20, currentSettings.noiseGateThresholdDb)
        : currentSettings.noiseGateThresholdDb,
  };
  return commit(next);
}

/** Toggle or set the local speaker switch for a single user or group room. */
export function setLocalSpeakerEnabled(roomKey: string, enabled: boolean): VoiceSettings {
  const nextLocal = { ...currentSettings.localSpeakers };
  if (enabled) {
    // True is the default; keeping storage tidy removes redundant true entries.
    delete nextLocal[roomKey];
  } else {
    nextLocal[roomKey] = false;
  }
  return commit({ ...currentSettings, localSpeakers: nextLocal });
}

export function resetVoiceSettings(): VoiceSettings {
  return commit({
    ...DISCORD_DEFAULT_VOICE_SETTINGS,
    localSpeakers: { ...currentSettings.localSpeakers },
  });
}
