import { createGameStorage } from '@/lib/storage';
import type {
  AxisScores,
  CefrLevel,
  DailyState,
  HistoryPoint,
  LoungeState,
  ScoringMode,
  SubtitleMode,
  VaultEntry,
  VoiceAccent,
} from './engine/types';
import { canUnlockCity, getCity, getUpgrade } from './data/cities';

const storage = createGameStorage('echo-voyager');
const LOUNGE_KEY = 'lounge-v1';
const MAX_VAULT = 25;
const MAX_HISTORY = 45;
const MAX_LOGBOOK = 80;

export function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function yesterdayKey(date = new Date()): string {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() - 1);
  return localDateKey(copy);
}

function daysBetween(a: string, b: string): number {
  const first = new Date(`${a}T00:00:00`);
  const second = new Date(`${b}T00:00:00`);
  return Math.round((second.getTime() - first.getTime()) / 86_400_000);
}

function freshDaily(): DailyState {
  return { date: localDateKey(), warmupDone: false, vaultDone: false, sessionDone: false };
}

export function defaultLounge(): LoungeState {
  return {
    level: 'A2',
    accent: 'US',
    subtitle: 'full',
    scoring: 'encouraging',
    cityId: 'london',
    resonance: 0,
    signal: 0,
    streak: 0,
    streakShields: 0,
    lastPracticeDate: null,
    citiesUnlocked: ['london'],
    upgrades: [],
    vault: [],
    history: [],
    totalSessions: 0,
    bestCombo: 0,
    idiomsSeen: [],
    daily: freshDaily(),
    trust: {},
    logbook: [],
  };
}

function isLevel(value: unknown): value is CefrLevel {
  return value === 'A2' || value === 'B1' || value === 'B2' || value === 'C1';
}

function isAccent(value: unknown): value is VoiceAccent {
  return value === 'US' || value === 'UK' || value === 'AU';
}

function isSubtitle(value: unknown): value is SubtitleMode {
  return value === 'full' || value === 'keywords' || value === 'blind';
}

function isScoring(value: unknown): value is ScoringMode {
  return value === 'encouraging' || value === 'strict';
}

function sanitizeVault(raw: unknown): VaultEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is VaultEntry => {
      if (!item || typeof item !== 'object') return false;
      const entry = item as Partial<VaultEntry>;
      return typeof entry.word === 'string' && entry.word.trim().length > 0;
    })
    .slice(0, MAX_VAULT)
    .map((entry) => ({
      word: entry.word,
      ipa: typeof entry.ipa === 'string' ? entry.ipa : undefined,
      misses: Number.isFinite(entry.misses) ? Math.max(1, Math.round(entry.misses)) : 1,
      addedAt: typeof entry.addedAt === 'string' ? entry.addedAt : new Date().toISOString(),
      cleared: Number.isFinite(entry.cleared) ? Math.max(0, Math.round(entry.cleared)) : 0,
    }));
}

function sanitizeHistory(raw: unknown): HistoryPoint[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is HistoryPoint => {
      if (!item || typeof item !== 'object') return false;
      const point = item as Partial<HistoryPoint>;
      return typeof point.date === 'string' && Boolean(point.axes);
    })
    .slice(-MAX_HISTORY)
    .map((point) => ({
      date: point.date,
      resonance: Number.isFinite(point.resonance) ? Math.round(point.resonance) : 0,
      axes: {
        accuracy: clampAxis(point.axes.accuracy),
        fluency: clampAxis(point.axes.fluency),
        pace: clampAxis(point.axes.pace),
        confidence: clampAxis(point.axes.confidence),
      },
    }));
}

function clampAxis(value: unknown): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.min(100, Math.max(0, Math.round(number)));
}

function normalizeLounge(raw: Partial<LoungeState> | null | undefined): LoungeState {
  const base = defaultLounge();
  if (!raw || typeof raw !== 'object') return base;
  const today = localDateKey();
  const daily = raw.daily && typeof raw.daily === 'object' ? raw.daily : base.daily;
  const cities = Array.isArray(raw.citiesUnlocked)
    ? raw.citiesUnlocked.filter((id): id is string => typeof id === 'string')
    : base.citiesUnlocked;
  return {
    level: isLevel(raw.level) ? raw.level : base.level,
    accent: isAccent(raw.accent) ? raw.accent : base.accent,
    subtitle: isSubtitle(raw.subtitle) ? raw.subtitle : base.subtitle,
    scoring: isScoring(raw.scoring) ? raw.scoring : base.scoring,
    cityId: typeof raw.cityId === 'string' ? raw.cityId : base.cityId,
    resonance: Number.isFinite(raw.resonance) ? Math.max(0, Math.round(raw.resonance ?? 0)) : 0,
    signal: Number.isFinite(raw.signal) ? Math.max(0, Math.round(raw.signal ?? 0)) : 0,
    streak: Number.isFinite(raw.streak) ? Math.max(0, Math.round(raw.streak ?? 0)) : 0,
    streakShields: Number.isFinite(raw.streakShields)
      ? Math.min(2, Math.max(0, Math.round(raw.streakShields ?? 0)))
      : 0,
    lastPracticeDate: typeof raw.lastPracticeDate === 'string' ? raw.lastPracticeDate : null,
    citiesUnlocked: Array.from(new Set(['london', ...cities])),
    upgrades: Array.isArray(raw.upgrades)
      ? raw.upgrades.filter((id): id is string => typeof id === 'string')
      : [],
    vault: sanitizeVault(raw.vault),
    history: sanitizeHistory(raw.history),
    totalSessions: Number.isFinite(raw.totalSessions) ? Math.max(0, Math.round(raw.totalSessions ?? 0)) : 0,
    bestCombo: Number.isFinite(raw.bestCombo) ? Math.max(0, Math.round(raw.bestCombo ?? 0)) : 0,
    idiomsSeen: Array.isArray(raw.idiomsSeen)
      ? raw.idiomsSeen.filter((id): id is string => typeof id === 'string')
      : [],
    daily: daily.date === today ? { ...freshDaily(), ...daily, date: today } : freshDaily(),
    trust: raw.trust && typeof raw.trust === 'object' && !Array.isArray(raw.trust)
      ? Object.fromEntries(
          Object.entries(raw.trust)
            .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))
            .map(([key, value]) => [key, Math.min(5, Math.max(0, Math.round(value)))]),
        )
      : {},
    logbook: Array.isArray(raw.logbook)
      ? raw.logbook.filter((line): line is string => typeof line === 'string').slice(-MAX_LOGBOOK)
      : [],
  };
}

export function loadLounge(): LoungeState {
  return normalizeLounge(storage.get<Partial<LoungeState> | null>(LOUNGE_KEY, null));
}

export function saveLounge(state: LoungeState): void {
  storage.set(LOUNGE_KEY, state);
}

export function resetLounge(): LoungeState {
  const fresh = defaultLounge();
  saveLounge(fresh);
  return fresh;
}

export function setLevel(state: LoungeState, level: CefrLevel): LoungeState {
  return { ...state, level };
}

export function setAccent(state: LoungeState, accent: VoiceAccent): LoungeState {
  return { ...state, accent };
}

export function setSubtitle(state: LoungeState, subtitle: SubtitleMode): LoungeState {
  return { ...state, subtitle };
}

export function setScoring(state: LoungeState, scoring: ScoringMode): LoungeState {
  return { ...state, scoring };
}

export function setCity(state: LoungeState, cityId: string): LoungeState {
  if (!state.citiesUnlocked.includes(cityId)) return state;
  return { ...state, cityId, accent: getCity(cityId).accent };
}

export interface SessionReward {
  resonance: number;
  signal: number;
  streak: number;
  shieldEarned: boolean;
  antennaBonus: boolean;
}

export interface SessionInput {
  axes: AxisScores;
  resonance: number;
  combo?: number;
  /** Dialogue trust or extra mission bonus. */
  bonus?: number;
}

/** Record a completed practice session and return the updated lounge + economy. */
export function recordSession(
  state: LoungeState,
  input: SessionInput,
  now = new Date(),
): { state: LoungeState; reward: SessionReward } {
  const today = localDateKey(now);
  const antenna = state.upgrades.includes('antenna');
  const base = Math.round(input.resonance * 0.6 + 8 + (input.bonus ?? 0));
  const earned = Math.max(3, Math.round(base * (antenna ? 1.15 : 1)));
  const signalEarned =
    (input.axes.accuracy >= 85 || input.resonance >= 85 ? 1 : 0) +
    ((state.totalSessions + 1) % 4 === 0 ? 1 : 0);

  let streak = state.streak;
  let shields = state.streakShields;
  let shieldEarned = false;
  if (state.lastPracticeDate !== today) {
    if (state.lastPracticeDate === yesterdayKey(now)) {
      streak = state.streak + 1;
    } else if (state.lastPracticeDate && daysBetween(state.lastPracticeDate, today) >= 2) {
      if (shields > 0) {
        shields -= 1;
        streak = Math.max(1, state.streak + 1);
      } else {
        streak = 1;
      }
    } else {
      streak = Math.max(1, state.streak);
    }
    if (streak > 0 && streak % 5 === 0 && shields < 2) {
      shields += 1;
      shieldEarned = true;
    }
  }

  const historyPoint: HistoryPoint = {
    date: today,
    axes: {
      accuracy: Math.round(input.axes.accuracy),
      fluency: Math.round(input.axes.fluency),
      pace: Math.round(input.axes.pace),
      confidence: Math.round(input.axes.confidence),
    },
    resonance: Math.round(input.resonance),
  };

  const dailyBase = state.daily.date === today ? state.daily : freshDaily();
  const next: LoungeState = {
    ...state,
    resonance: state.resonance + earned,
    signal: state.signal + signalEarned,
    streak,
    streakShields: shields,
    lastPracticeDate: today,
    history: [...state.history, historyPoint].slice(-MAX_HISTORY),
    totalSessions: state.totalSessions + 1,
    bestCombo: Math.max(state.bestCombo, input.combo ?? 0),
    daily: { ...dailyBase, date: today, sessionDone: true },
  };

  return {
    state: next,
    reward: { resonance: earned, signal: signalEarned, streak, shieldEarned, antennaBonus: antenna },
  };
}

export function completeWarmup(state: LoungeState, idiomId: string, now = new Date()): LoungeState {
  const today = localDateKey(now);
  const dailyBase = state.daily.date === today ? state.daily : freshDaily();
  const bonus = dailyBase.warmupDone ? 0 : 18;
  return {
    ...state,
    resonance: state.resonance + bonus,
    daily: { ...dailyBase, date: today, warmupDone: true },
    idiomsSeen: Array.from(new Set([...state.idiomsSeen, idiomId])).slice(-40),
  };
}

export function completeVaultClear(state: LoungeState, now = new Date()): LoungeState {
  const today = localDateKey(now);
  const dailyBase = state.daily.date === today ? state.daily : freshDaily();
  const bonus = dailyBase.vaultDone ? 0 : 12;
  return {
    ...state,
    resonance: state.resonance + bonus,
    daily: { ...dailyBase, date: today, vaultDone: true },
  };
}

export function addVaultWord(state: LoungeState, word: string, ipa?: string): LoungeState {
  const cleaned = word.replace(/[^a-zA-Z'-\s]/g, '').trim();
  if (!cleaned) return state;
  const existing = state.vault.find((entry) => entry.word.toLowerCase() === cleaned.toLowerCase());
  let vault: VaultEntry[];
  if (existing) {
    vault = state.vault.map((entry) =>
      entry === existing ? { ...entry, misses: entry.misses + 1, addedAt: new Date().toISOString() } : entry,
    );
  } else {
    vault = [
      ...state.vault,
      {
        word: cleaned,
        ipa,
        misses: 1,
        addedAt: new Date().toISOString(),
        cleared: 0,
      },
    ];
  }
  vault.sort((a, b) => b.misses - a.misses || b.addedAt.localeCompare(a.addedAt));
  return { ...state, vault: vault.slice(0, MAX_VAULT) };
}

export function removeVaultWord(state: LoungeState, word: string): LoungeState {
  return {
    ...state,
    vault: state.vault.filter((entry) => entry.word.toLowerCase() !== word.toLowerCase()),
  };
}

export function clearVaultWordSuccess(state: LoungeState, word: string): LoungeState {
  const entry = state.vault.find((item) => item.word.toLowerCase() === word.toLowerCase());
  if (!entry) return state;
  const nextCleared = entry.cleared + 1;
  if (nextCleared >= 1) {
    return removeVaultWord(state, word);
  }
  return {
    ...state,
    vault: state.vault.map((item) => (item === entry ? { ...item, cleared: nextCleared } : item)),
  };
}

export function unlockCity(state: LoungeState, cityId: string): LoungeState {
  if (!canUnlockCity(state, cityId)) return state;
  const city = getCity(cityId);
  return {
    ...state,
    resonance: state.resonance - city.costResonance,
    signal: state.signal - city.costSignal,
    citiesUnlocked: [...state.citiesUnlocked, cityId],
    cityId,
    accent: city.accent,
  };
}

export function buyUpgrade(state: LoungeState, upgradeId: string): LoungeState {
  if (state.upgrades.includes(upgradeId)) return state;
  const upgrade = getUpgrade(upgradeId);
  if (!upgrade) return state;
  if (state.resonance < upgrade.costResonance || state.signal < upgrade.costSignal) return state;
  return {
    ...state,
    resonance: state.resonance - upgrade.costResonance,
    signal: state.signal - upgrade.costSignal,
    upgrades: [...state.upgrades, upgradeId],
  };
}

export function addTrust(state: LoungeState, character: string, amount: number, logLine?: string): LoungeState {
  const current = state.trust[character] ?? 0;
  const nextTrust = Math.min(5, Math.max(0, current + amount));
  const logbook = logLine ? [...state.logbook, logLine].slice(-MAX_LOGBOOK) : state.logbook;
  return {
    ...state,
    trust: { ...state.trust, [character]: nextTrust },
    logbook,
  };
}

export function currentAxes(state: LoungeState): AxisScores {
  const last = state.history[state.history.length - 1];
  if (last) return last.axes;
  return { accuracy: 0, fluency: 0, pace: 0, confidence: 0 };
}

export function previousAxes(state: LoungeState): AxisScores {
  const last = state.history[state.history.length - 2];
  if (last) return last.axes;
  return currentAxes(state);
}

export function recentAxes(state: LoungeState, days = 14): HistoryPoint[] {
  return state.history.slice(-days);
}

export function saveHighScore(score: number): boolean {
  return storage.saveHighScore(score);
}

export function getHighScore(): number {
  return storage.getHighScore();
}

export { storage as echoStorage };
