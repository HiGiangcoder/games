import type {
  AnalyzeOptions,
  CaptureResult,
  CefrLevel,
  PhraseWord,
  ScoringMode,
  SpeechAnalysis,
  WordMatch,
  WordStatus,
} from './types';
import { canonicalTokens, displayTokens, normalizeWord } from './text';

const WPM_RANGE: Record<CefrLevel, [number, number]> = {
  A2: [90, 145],
  B1: [100, 155],
  B2: [110, 165],
  C1: [120, 175],
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array<number>(b.length + 1);
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

function soundex(word: string): string {
  const value = word.toUpperCase().replace(/[^A-Z]/g, '');
  if (!value) return '';
  const map: Record<string, string> = {
    B: '1', F: '1', P: '1', V: '1',
    C: '2', G: '2', J: '2', K: '2', Q: '2', S: '2', X: '2', Z: '2',
    D: '3', T: '3',
    L: '4',
    M: '5', N: '5',
    R: '6',
  };
  let result = value[0];
  let last = map[value[0]] ?? '';
  for (let i = 1; i < value.length && result.length < 4; i += 1) {
    const code = map[value[i]] ?? '';
    if (code && code !== last) result += code;
    if (value[i] !== 'H' && value[i] !== 'W') last = code;
  }
  return (result + '000').slice(0, 4);
}

function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ied')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s')) return word.slice(0, -1);
  return word;
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const stemA = stem(a);
  const stemB = stem(b);
  if (stemA === stemB) return 0.9;
  const maxLen = Math.max(a.length, b.length);
  const lev = 1 - levenshtein(a, b) / maxLen;
  let score = Math.max(0, lev);
  if (soundex(a) === soundex(b) && score >= 0.35) {
    score = Math.max(score, 0.82);
  }
  if (a[0] === b[0] && Math.abs(a.length - b.length) <= 1 && score >= 0.5) {
    score = Math.max(score, 0.72);
  }
  return clamp(score, 0, 1);
}

function wordStatus(score: number, mode: ScoringMode): WordStatus {
  const exact = mode === 'strict' ? 0.92 : 0.85;
  const close = mode === 'strict' ? 0.7 : 0.55;
  if (score >= exact) return 'exact';
  if (score >= close) return 'close';
  return 'miss';
}

function matchValue(status: WordStatus, mode: ScoringMode): number {
  if (status === 'exact') return 1;
  if (status === 'close') return mode === 'strict' ? 0.55 : 0.68;
  return 0;
}

interface TargetUnit {
  display: string;
  ipa?: string;
  tokens: string[];
}

function buildTargetUnits(text: string, words?: PhraseWord[]): TargetUnit[] {
  const displays = displayTokens(text);
  return displays.map((display, index) => ({
    display,
    ipa: words?.[index]?.ipa,
    tokens: canonicalTokens(display),
  }));
}

/**
 * Weighted alignment between the target sentence and the recognised tokens.
 * Contractions are expanded on both sides, then scores are folded back into
 * the original display words so the UI keeps a stable word-by-word layout.
 */
export function alignWords(
  targetText: string,
  transcript: string,
  mode: ScoringMode,
  targetWords?: PhraseWord[],
): WordMatch[] {
  const units = buildTargetUnits(targetText, targetWords);
  const flat: Array<{ token: string; unit: number }> = [];
  units.forEach((unit, unitIndex) => {
    for (const token of unit.tokens) flat.push({ token, unit: unitIndex });
  });
  const heard = canonicalTokens(transcript);

  if (flat.length === 0) return [];
  const cols = heard.length + 1;
  const rows = flat.length + 1;
  const dp = Array.from({ length: rows }, () => new Float32Array(cols));
  const move = Array.from({ length: rows }, () => new Int8Array(cols));
  const GAP = -0.5;
  const INSERT = -0.22;

  for (let i = 1; i < rows; i += 1) {
    dp[i][0] = dp[i - 1][0] + GAP;
    move[i][0] = 1;
  }
  for (let j = 1; j < cols; j += 1) {
    dp[0][j] = dp[0][j - 1] + INSERT;
    move[0][j] = 2;
  }

  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const sim = similarity(flat[i - 1].token, heard[j - 1]);
      const diag = dp[i - 1][j - 1] + sim * 1.15;
      const up = dp[i - 1][j] + GAP;
      const left = dp[i][j - 1] + INSERT;
      if (diag >= up && diag >= left) {
        dp[i][j] = diag;
        move[i][j] = 0;
      } else if (up >= left) {
        dp[i][j] = up;
        move[i][j] = 1;
      } else {
        dp[i][j] = left;
        move[i][j] = 2;
      }
    }
  }

  const tokenScores: Array<{ score: number; heard: string | null }> = flat.map(() => ({ score: 0, heard: null }));
  let i = flat.length;
  let j = heard.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && move[i][j] === 0) {
      const sim = similarity(flat[i - 1].token, heard[j - 1]);
      const status = wordStatus(sim, mode);
      tokenScores[i - 1] = { score: matchValue(status, mode), heard: heard[j - 1] };
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || move[i][j] === 1)) {
      tokenScores[i - 1] = { score: 0, heard: null };
      i -= 1;
    } else {
      j -= 1;
    }
  }

  const perUnit = units.map(() => ({ total: 0, count: 0, heard: [] as string[] }));
  flat.forEach((entry, flatIndex) => {
    const bucket = perUnit[entry.unit];
    bucket.total += tokenScores[flatIndex].score;
    bucket.count += 1;
    if (tokenScores[flatIndex].heard) bucket.heard.push(tokenScores[flatIndex].heard ?? '');
  });

  return units.map((unit, unitIndex) => {
    const bucket = perUnit[unitIndex];
    const rawScore = bucket.count > 0 ? bucket.total / bucket.count : 0;
    const status = wordStatus(rawScore, mode);
    return {
      target: unit.display,
      heard: bucket.heard.length > 0 ? bucket.heard.join(' ') : null,
      score: rawScore,
      status,
      ipa: unit.ipa,
    };
  });
}

function countFillers(transcript: string): number {
  const tokens = canonicalTokens(transcript);
  const fillers = new Set(['um', 'uh', 'er', 'ah', 'eh', 'erm', 'hmm', 'like']);
  return tokens.filter((token) => fillers.has(token)).length;
}

function keywordHits(keywords: string[] | undefined, transcript: string): string[] {
  if (!keywords || keywords.length === 0) return [];
  const heard = canonicalTokens(transcript);
  const hits: string[] = [];
  for (const keyword of keywords) {
    const needle = normalizeWord(keyword);
    if (!needle) continue;
    const found = heard.some(
      (token) =>
        token === needle ||
        (token.length >= 3 && needle.length >= 3 && (token.startsWith(needle) || needle.startsWith(token))),
    );
    if (found) hits.push(keyword);
  }
  return hits;
}

function paceScore(wpm: number, level: CefrLevel, shortPhrase: boolean): number {
  if (!Number.isFinite(wpm) || wpm <= 0) return 30;
  const [min, max] = WPM_RANGE[level];
  const lower = shortPhrase ? min - 15 : min;
  const upper = shortPhrase ? max + 15 : max;
  if (wpm >= lower && wpm <= upper) return 100;
  if (wpm < lower) return clamp(100 - (lower - wpm) * 0.9, 25, 100);
  return clamp(100 - (wpm - upper) * 1.1, 25, 100);
}

function confidenceScore(result: CaptureResult): number {
  const { avgRms, peakRms, durationMs } = result.metrics;
  if (durationMs <= 0) return 20;
  if (avgRms <= 0.0008) return 15;
  const loudness = clamp((avgRms / 0.045) * 100, 15, 100);
  const contrast = peakRms > 0 ? clamp(((peakRms - avgRms) / peakRms) * 130, 0, 100) : 35;
  const steadiness = 100 - clamp((peakRms - avgRms) * 800, 0, 55);
  return clamp(loudness * 0.55 + contrast * 0.2 + steadiness * 0.25, 10, 100);
}

export function analyzeSpeech(result: CaptureResult, options: AnalyzeOptions): SpeechAnalysis {
  const {
    targetText,
    level,
    mode,
    selfGrade,
    keywords,
    minWords = 0,
    shortPhrase = false,
    targetWords,
  } = options;

  const transcript = result.transcript.trim();
  const heardCount = canonicalTokens(transcript).length;
  const durationMs = Math.max(500, result.durationMs);
  const wpm = heardCount > 0 ? Math.round((heardCount / durationMs) * 60_000) : 0;
  const hits = keywordHits(keywords, transcript);
  const audioOnly = !result.hasAsr;
  const pauses = result.metrics.pauses;
  const speakingRatio = clamp(result.metrics.speakingMs / durationMs, 0, 1);

  let words: WordMatch[] = [];
  let accuracy: number;

  if (targetText.trim()) {
    words = alignWords(targetText, transcript, mode, targetWords);
    const total = words.reduce((sum, word) => sum + word.score, 0);
    accuracy = words.length > 0 ? (total / words.length) * 100 : 0;
  } else {
    const coverage = keywords && keywords.length > 0
      ? clamp(hits.length / Math.min(3, keywords.length), 0, 1)
      : clamp(heardCount / Math.max(4, minWords || 4), 0, 1);
    const lengthRatio = minWords > 0 ? clamp(heardCount / minWords, 0, 1) : 1;
    accuracy = (coverage * 0.65 + lengthRatio * 0.35) * 100;
    if (heardCount === 0) accuracy = 0;
  }

  let confidence = confidenceScore(result);

  if (selfGrade) {
    accuracy = selfGrade === 'nailed' ? 95 : selfGrade === 'almost' ? 74 : 46;
  } else if (audioOnly) {
    accuracy = speakingRatio > 0.08
      ? clamp(48 + speakingRatio * 34 + (confidence - 50) * 0.2, 35, 82)
      : 18;
  }

  const fillers = countFillers(transcript);
  let fluency = 100 - pauses * 9 - fillers * 7;
  if (speakingRatio < 0.22) fluency -= 22;
  if (audioOnly) {
    fluency = speakingRatio > 0.08 ? clamp(100 - pauses * 9 - Math.max(0, 0.35 - speakingRatio) * 65, 25, 95) : 15;
  } else if (heardCount === 0) {
    fluency = 10;
  }
  fluency = clamp(fluency, 0, 100);

  let pace: number;
  if (audioOnly) {
    const expectedMs = targetText.trim()
      ? Math.max(1200, displayTokens(targetText).length * 420)
      : Math.max(1800, (minWords || 5) * 420);
    const ratio = durationMs / expectedMs;
    pace = speakingRatio > 0.08
      ? clamp(100 - Math.abs(1 - ratio) * 45, 35, 95)
      : 20;
  } else {
    pace = paceScore(wpm, level, shortPhrase || (targetText ? displayTokens(targetText).length < 8 : false));
  }

  if (mode === 'encouraging' && (heardCount > 0 || (audioOnly && speakingRatio > 0.08))) {
    accuracy = clamp(accuracy * 1.08 + 3, 0, 100);
    fluency = clamp(fluency * 1.05 + 5, 0, 100);
    pace = clamp(pace * 1.04 + 4, 0, 100);
    confidence = clamp(confidence * 1.03 + 3, 0, 100);
  }

  const axes = {
    accuracy: Math.round(accuracy),
    fluency: Math.round(fluency),
    pace: Math.round(pace),
    confidence: Math.round(confidence),
  };

  let resonance = Math.round(
    axes.accuracy * 0.4 + axes.fluency * 0.25 + axes.pace * 0.2 + axes.confidence * 0.15,
  );
  if (result.hasAsr && heardCount === 0) resonance = Math.min(resonance, 25);
  resonance = clamp(resonance, 0, 100);

  const nailedAt = mode === 'strict' ? 86 : 80;
  const closeAt = mode === 'strict' ? 66 : 58;

  return {
    transcript,
    words,
    axes,
    resonance,
    wpm,
    durationMs,
    reactionMs: result.reactionMs,
    keywordHits: hits,
    hasAsr: result.hasAsr,
    tone: resonance >= nailedAt ? 'nailed' : resonance >= closeAt ? 'close' : 'retry',
  };
}

export function resonanceForRun(axes: { accuracy: number; fluency: number; pace: number; confidence: number }): number {
  return Math.round(axes.accuracy * 0.4 + axes.fluency * 0.25 + axes.pace * 0.2 + axes.confidence * 0.15);
}

export function averageAxes(list: Array<{ accuracy: number; fluency: number; pace: number; confidence: number }>) {
  if (list.length === 0) return { accuracy: 0, fluency: 0, pace: 0, confidence: 0 };
  const total = list.reduce(
    (acc, item) => ({
      accuracy: acc.accuracy + item.accuracy,
      fluency: acc.fluency + item.fluency,
      pace: acc.pace + item.pace,
      confidence: acc.confidence + item.confidence,
    }),
    { accuracy: 0, fluency: 0, pace: 0, confidence: 0 },
  );
  return {
    accuracy: Math.round(total.accuracy / list.length),
    fluency: Math.round(total.fluency / list.length),
    pace: Math.round(total.pace / list.length),
    confidence: Math.round(total.confidence / list.length),
  };
}
