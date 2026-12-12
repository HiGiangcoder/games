export type CefrLevel = 'A2' | 'B1' | 'B2' | 'C1';
export type VoiceAccent = 'US' | 'UK' | 'AU';
export type SubtitleMode = 'full' | 'keywords' | 'blind';
export type ScoringMode = 'encouraging' | 'strict';
export type GameMode = 'lounge' | 'shadow' | 'dialogue' | 'speed' | 'duel';
export type WordStatus = 'exact' | 'close' | 'miss';

export interface PhraseWord {
  /** Display token (punctuation preserved). */
  text: string;
  /** Normalised token used for matching. */
  key: string;
  /** IPA hint shown in a tooltip when tapped. */
  ipa?: string;
  /** Short Vietnamese hint for difficult words. */
  hint?: string;
  stressed: boolean;
}

export interface Phrase {
  id: string;
  level: CefrLevel;
  text: string;
  translation: string;
  words: PhraseWord[];
  focus: string;
  tags: string[];
}

export interface WordMatch {
  target: string;
  heard: string | null;
  score: number;
  status: WordStatus;
  ipa?: string;
}

export interface AxisScores {
  accuracy: number;
  fluency: number;
  pace: number;
  confidence: number;
}

export interface AudioMetrics {
  /** RMS envelope sampled roughly every 50 ms (0..1). */
  envelope: number[];
  avgRms: number;
  peakRms: number;
  /** Number of silent gaps longer than 900 ms during speech. */
  pauses: number;
  speakingMs: number;
  durationMs: number;
}

export interface CaptureResult {
  transcript: string;
  confidence: number;
  durationMs: number;
  reactionMs: number | null;
  metrics: AudioMetrics;
  blob: Blob | null;
  hasAsr: boolean;
}

export interface SpeechAnalysis {
  transcript: string;
  words: WordMatch[];
  axes: AxisScores;
  resonance: number;
  wpm: number;
  durationMs: number;
  reactionMs: number | null;
  keywordHits: string[];
  hasAsr: boolean;
  tone: 'nailed' | 'close' | 'retry';
}

export interface SpeechCapabilities {
  recognition: boolean;
  recorder: boolean;
  audio: boolean;
}

export interface AnalyzeOptions {
  targetText: string;
  level: CefrLevel;
  mode: ScoringMode;
  accent?: VoiceAccent;
  selfGrade?: 'nailed' | 'almost' | 'retry';
  /** Acceptable topic words for free-speaking prompts (at least 2 should appear). */
  keywords?: string[];
  /** Minimum sensible sentence length in words for freestyle missions. */
  minWords?: number;
  /** Phrases shorter than 8 words use a wider WPM leniency window. */
  shortPhrase?: boolean;
  /** Optional display words so IPA tooltips survive scoring. */
  targetWords?: PhraseWord[];
}

export interface VaultEntry {
  word: string;
  ipa?: string;
  misses: number;
  addedAt: string;
  cleared: number;
}

export interface HistoryPoint {
  date: string;
  axes: AxisScores;
  resonance: number;
}

export interface DailyState {
  date: string;
  warmupDone: boolean;
  vaultDone: boolean;
  sessionDone: boolean;
}

export interface LoungeState {
  level: CefrLevel;
  accent: VoiceAccent;
  subtitle: SubtitleMode;
  scoring: ScoringMode;
  cityId: string;
  resonance: number;
  signal: number;
  streak: number;
  streakShields: number;
  lastPracticeDate: string | null;
  citiesUnlocked: string[];
  upgrades: string[];
  vault: VaultEntry[];
  history: HistoryPoint[];
  totalSessions: number;
  bestCombo: number;
  idiomsSeen: string[];
  daily: DailyState;
  trust: Record<string, number>;
  logbook: string[];
}

export interface DialogueBranch {
  id: string;
  tone: 'friendly' | 'funny' | 'direct';
  text: string;
  translation: string;
  /** Natural mission for Freestyle Mission mode. */
  mission: string;
  /** Target words / phrases used to recognise a spoken branch. */
  keywords: string[];
  /** NPC reply shown immediately after this choice. */
  reply: string;
  replyTranslation: string;
  trust: number;
}

export interface DialogueTurn {
  npc: string;
  npcTranslation: string;
  branches: DialogueBranch[];
}

export interface DialogueEpisode {
  id: string;
  scenarioId: string;
  title: string;
  level: CefrLevel;
  cityId: string;
  setting: string;
  character: string;
  characterBio: string;
  turns: DialogueTurn[];
}

export interface DialogueScenario {
  id: string;
  title: string;
  level: CefrLevel;
  theme: string;
  cityId: string;
  icon: string;
  description: string;
  episodes: DialogueEpisode[];
}

export interface SpeedPrompt {
  id: string;
  type: 'quick' | 'opposite' | 'finish' | 'tongue';
  prompt: string;
  promptTranslation: string;
  target?: string;
  keywords: string[];
  minWords: number;
  bonus?: boolean;
  example?: string;
}

export interface CityFrequency {
  id: string;
  name: string;
  freq: string;
  accent: VoiceAccent;
  scenarioId: string;
  costResonance: number;
  costSignal: number;
  icon: string;
  tagline: string;
  tint: string;
}

export interface LoungeUpgrade {
  id: string;
  name: string;
  description: string;
  costResonance: number;
  costSignal: number;
  icon: string;
}

export interface Idiom {
  id: string;
  phrase: string;
  meaning: string;
  meaningVi: string;
  example: string;
  exampleVi: string;
}

export interface RoleCard {
  id: string;
  title: string;
  situation: string;
  objectives: string[];
  phrases: string[];
  partnerTitle: string;
}

export interface CoopScenario {
  id: string;
  title: string;
  icon: string;
  durationSec: number;
  roles: [RoleCard, RoleCard];
}
