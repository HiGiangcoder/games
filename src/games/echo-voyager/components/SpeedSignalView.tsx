import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AxisScores, CefrLevel, ScoringMode, SpeedPrompt, SpeechAnalysis, VoiceAccent } from '../engine/types';
import { buildSpeedDeck } from '../data/speedPrompts';
import { useSpeechTurn } from '../engine/useSpeechTurn';
import { speakText, stopSpeaking } from '../engine/tts';
import { averageAxes } from '../engine/scoring';
import { playMissTick, playStreakChord, playUiClick, unlockAudioEngine } from '../renderer/soundEngine';
import { WaveformCanvas } from '../renderer/WaveformCanvas';
import { AxesBars, MicButton, ScoreChip } from './VoicePieces';

export interface SpeedSummary {
  axes: AxisScores;
  resonance: number;
  score: number;
  combo: number;
  promptsDone: number;
  averageReactionMs: number;
  misses: Array<{ word: string; ipa?: string }>;
}

interface SpeedSignalViewProps {
  level: CefrLevel;
  accent: VoiceAccent;
  scoring: ScoringMode;
  sessionSeed: number;
  suspended?: boolean;
  onSessionComplete: (summary: SpeedSummary) => void;
  onAddVaultWord: (word: string, ipa?: string) => void;
  onOpenVault: () => void;
  onProgressScore?: (score: number) => void;
}

const TOTAL_SECONDS = 60;
const PROMPT_SECONDS = 8;
const CAPTURE_LIMIT_MS = 6_000;

const TYPE_META: Record<SpeedPrompt['type'], { label: string; icon: string; tone: string }> = {
  quick: { label: 'Quick Answer', icon: '⚡', tone: 'cyan' },
  opposite: { label: 'Opposite Flash', icon: '🔄', tone: 'gold' },
  finish: { label: 'Finish the Sentence', icon: '…', tone: 'violet' },
  tongue: { label: 'Tongue Twister ×2', icon: '🌀', tone: 'rose' },
};

export function SpeedSignalView({
  level,
  accent,
  scoring,
  sessionSeed,
  suspended = false,
  onSessionComplete,
  onAddVaultWord,
  onOpenVault,
  onProgressScore,
}: SpeedSignalViewProps) {
  const [runSeed, setRunSeed] = useState(0);
  const deck = useMemo(() => buildSpeedDeck(sessionSeed + 17 + runSeed * 31), [sessionSeed, runSeed]);
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(TOTAL_SECONDS);
  const [promptTime, setPromptTime] = useState(PROMPT_SECONDS);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [lastAnalysis, setLastAnalysis] = useState<SpeechAnalysis | null>(null);
  const [lastPoints, setLastPoints] = useState(0);
  const [summary, setSummary] = useState<SpeedSummary | null>(null);
  const [showVi, setShowVi] = useState(false);

  const speech = useSpeechTurn();
  const prompt = deck[index % deck.length];
  const promptShownAtRef = useRef(0);
  const indexRef = useRef(0);
  const timeLeftRef = useRef(TOTAL_SECONDS);
  const promptTimeRef = useRef(PROMPT_SECONDS);
  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const bestComboRef = useRef(0);
  const resultsRef = useRef<SpeechAnalysis[]>([]);
  const reactionsRef = useRef<number[]>([]);
  const missesRef = useRef<Array<{ word: string; ipa?: string }>>([]);
  const finishRef = useRef<() => void>(() => undefined);
  const finishTurnRef = useRef<() => Promise<void>>(async () => undefined);
  const advanceRef = useRef<(scored: boolean) => void>(() => undefined);
  const autoStopRef = useRef<number | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const completedRef = useRef(false);

  const clearTimers = () => {
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimers();
      stopSpeaking();
    };
  }, []);

  const moveToPrompt = useCallback((nextIndex: number) => {
    clearTimers();
    indexRef.current = nextIndex;
    setIndex(nextIndex);
    promptTimeRef.current = PROMPT_SECONDS;
    setPromptTime(PROMPT_SECONDS);
    setLastAnalysis(null);
    setLastPoints(0);
    promptShownAtRef.current = performance.now();
    speech.reset();
  }, [speech]);

  const finishSession = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearTimers();
    speech.cancel();
    setRunning(false);
    const collected = resultsRef.current;
    const axes = collected.length > 0
      ? averageAxes(collected.map((item) => item.axes))
      : { accuracy: 0, fluency: 0, pace: 0, confidence: 0 };
    const resonance = collected.length > 0
      ? Math.round(collected.reduce((sum, item) => sum + item.resonance, 0) / collected.length)
      : 0;
    const reactions = reactionsRef.current;
    const nextSummary: SpeedSummary = {
      axes,
      resonance,
      score: scoreRef.current,
      combo: bestComboRef.current,
      promptsDone: collected.length,
      averageReactionMs: reactions.length > 0
        ? Math.round(reactions.reduce((sum, value) => sum + value, 0) / reactions.length)
        : 0,
      misses: missesRef.current,
    };
    setSummary(nextSummary);
    if (collected.length > 0) {
      onSessionComplete(nextSummary);
      onProgressScore?.(scoreRef.current);
    }
  }, [onProgressScore, onSessionComplete, speech]);

  finishRef.current = finishSession;

  const applyResult = useCallback(
    (analysis: SpeechAnalysis, currentPrompt: SpeedPrompt) => {
      const points = Math.round(analysis.resonance * (currentPrompt.bonus ? 2 : 1));
      const nextCombo = analysis.resonance >= 70 ? comboRef.current + 1 : 0;
      comboRef.current = nextCombo;
      bestComboRef.current = Math.max(bestComboRef.current, nextCombo);
      scoreRef.current += points;
      resultsRef.current.push(analysis);
      if (analysis.reactionMs !== null) reactionsRef.current.push(analysis.reactionMs);
      setScore(scoreRef.current);
      setCombo(nextCombo);
      setBestCombo(bestComboRef.current);
      setLastAnalysis(analysis);
      setLastPoints(points);
      onProgressScore?.(scoreRef.current);

      if (analysis.resonance >= 80) {
        playStreakChord(Math.min(4, nextCombo));
        const timeBonus = analysis.resonance >= 88 ? 5 : 3;
        timeLeftRef.current += timeBonus;
        setTimeLeft(timeLeftRef.current);
      } else if (analysis.resonance < 55) {
        playMissTick();
      } else {
        playUiClick();
      }

      analysis.words
        .filter((word) => word.status !== 'exact')
        .slice(0, 2)
        .forEach((word) => {
          missesRef.current = [...missesRef.current, { word: word.target, ipa: word.ipa }].slice(-8);
          onAddVaultWord(word.target, word.ipa);
        });

      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = window.setTimeout(() => {
        advanceRef.current(true);
      }, 1600);
    },
    [onAddVaultWord, onProgressScore],
  );

  const finishTurn = useCallback(async () => {
    if (!speech.isCapturing) return;
    clearTimers();
    const analysis = await speech.stop({
      targetText: prompt.target ?? '',
      level,
      mode: scoring,
      accent,
      keywords: prompt.keywords,
      minWords: prompt.minWords,
      shortPhrase: true,
    });
    if (analysis) applyResult(analysis, prompt);
    else {
      advanceTimerRef.current = window.setTimeout(() => advanceRef.current(false), 400);
    }
  }, [accent, applyResult, level, prompt, scoring, speech]);

  finishTurnRef.current = finishTurn;

  const handleToggleMic = useCallback(async () => {
    if (!running || lastAnalysis) return;
    unlockAudioEngine();
    if (speech.isCapturing) {
      await finishTurn();
      return;
    }
    if (speech.isStarting) return;
    stopSpeaking();
    const started = await speech.start({
      accent,
      reactionOffsetMs: Math.round(performance.now() - promptShownAtRef.current),
    });
    if (started) {
      autoStopRef.current = window.setTimeout(() => {
        void finishTurnRef.current();
      }, CAPTURE_LIMIT_MS);
    }
  }, [accent, finishTurn, lastAnalysis, running, speech]);

  const advance = useCallback((scored: boolean) => {
    clearTimers();
    if (!scored) playMissTick();
    moveToPrompt(indexRef.current + 1);
  }, [moveToPrompt]);

  advanceRef.current = advance;

  const beginRun = () => {
    unlockAudioEngine();
    playUiClick();
    clearTimers();
    setRunSeed((value) => value + 1);
    setRunning(true);
    timeLeftRef.current = TOTAL_SECONDS;
    promptTimeRef.current = PROMPT_SECONDS;
    indexRef.current = 0;
    setTimeLeft(TOTAL_SECONDS);
    setPromptTime(PROMPT_SECONDS);
    setIndex(0);
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setLastAnalysis(null);
    setLastPoints(0);
    setSummary(null);
    scoreRef.current = 0;
    comboRef.current = 0;
    bestComboRef.current = 0;
    resultsRef.current = [];
    reactionsRef.current = [];
    missesRef.current = [];
    completedRef.current = false;
    promptShownAtRef.current = performance.now();
    speech.reset();
  };

  // Master 60-second clock.
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      timeLeftRef.current = Math.max(0, timeLeftRef.current - 0.1);
      setTimeLeft(timeLeftRef.current);
      if (timeLeftRef.current <= 0.05) finishRef.current();
    }, 100);
    return () => window.clearInterval(id);
  }, [running]);

  // Per-prompt countdown pauses while the player is speaking.
  useEffect(() => {
    if (!running || speech.isCapturing || lastAnalysis) return;
    const id = window.setInterval(() => {
      promptTimeRef.current = Math.max(0, promptTimeRef.current - 0.1);
      setPromptTime(promptTimeRef.current);
      if (promptTimeRef.current <= 0.05) {
        promptTimeRef.current = PROMPT_SECONDS;
        advanceRef.current(false);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [running, speech.isCapturing, lastAnalysis]);

  useEffect(() => {
    if (suspended) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (event.key === ' ') {
        event.preventDefault();
        if (!running) beginRun();
        else void handleToggleMic();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (!running) beginRun();
        else if (!lastAnalysis) advanceRef.current(false);
        else advanceRef.current(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const cancel = speech.cancel;
    return () => cancel();
  }, [speech.cancel]);

  if (summary) {
    return (
      <div className="ev-view ev-summary">
        <div className="ev-summary-glow" aria-hidden="true" />
        <p className="ev-eyebrow">Speed Signal complete · {summary.promptsDone} prompts</p>
        <h2>{summary.score} signal points</h2>
        <div className="ev-summary-grid">
          <div className="ev-summary-score">
            <span>Avg resonance</span>
            <strong>{summary.resonance}</strong>
            <span className={`ev-tone tone-${summary.resonance >= 80 ? 'nailed' : summary.resonance >= 58 ? 'close' : 'retry'}`}>
              {summary.resonance >= 80 ? 'Lightning reflex' : summary.resonance >= 58 ? 'Good signal' : 'Warm up again'}
            </span>
          </div>
          <AxesBars axes={summary.axes} />
        </div>
        <div className="ev-summary-stats">
          <span>⚡ {summary.averageReactionMs > 0 ? `${summary.averageReactionMs} ms avg reaction` : 'No reaction data'}</span>
          <span>🔥 Best combo ×{summary.combo}</span>
          <span>🎯 {summary.promptsDone} answered</span>
        </div>
        <div className="ev-btn-row">
          <button type="button" className="btn btn-primary" onClick={beginRun}>🔁 Run another 60s</button>
          <button type="button" className="btn" onClick={onOpenVault}>◈ Echo Vault</button>
        </div>
        {summary.misses.length > 0 && (
          <div className="ev-miss-list">
            {summary.misses.map((word, missIndex) => (
              <button type="button" key={`${word.word}-${missIndex}`} className="ev-miss-chip" onClick={onOpenVault}>
                {word.word}
                {word.ipa && <em>{word.ipa}</em>}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!running) {
    return (
      <div className="ev-view ev-speed-intro">
        <p className="ev-eyebrow">Speed Signal · 60 seconds</p>
        <h2>Stop translating. Start answering.</h2>
        <p className="ev-lead">
          Eight seconds per signal. Quick answers, opposite flashes, sentence finishers and bonus tongue twisters.
          Good answers buy you extra time. Reaction time is measured from the moment the prompt appears.
        </p>
        <div className="ev-speed-rules">
          <span>⚡ Quick answer: at least 4 natural words</span>
          <span>🌀 Tongue twister: double points</span>
          <span>⏱️ Fast + accurate = +3 to +5 seconds</span>
        </div>
        <button type="button" className="btn btn-primary ev-big-start" onClick={beginRun}>
          🎙 Start 60-second run
        </button>
        <p className="ev-tip-line">Tip: press Space to start, Space again to answer.</p>
        {!speech.capabilities.recognition && (
          <p className="ev-notice">
            Speech recognition is unavailable in this browser. Speed Signal will use Studio mode (pace / energy) — use
            Chrome or Edge for full word scoring.
          </p>
        )}
      </div>
    );
  }

  const meta = TYPE_META[prompt.type];
  const timePct = Math.max(0, Math.min(100, (timeLeft / TOTAL_SECONDS) * 100));
  const promptPct = Math.max(0, Math.min(100, (promptTime / PROMPT_SECONDS) * 100));

  return (
    <div className={`ev-view ev-speed tone-${meta.tone}`}>
      <div className="ev-speed-hud">
        <span className="ev-speed-timer">
          <span className="ev-speed-timer-fill" style={{ width: `${timePct}%` }} />
          <strong>{Math.ceil(timeLeft)}s</strong>
        </span>
        <span className="ev-speed-score">{score} pts</span>
        <span className="ev-combo">🔥 {combo}</span>
        <button type="button" className="btn btn-ghost" onClick={finishSession}>Finish</button>
      </div>

      <div className="ev-signal-card">
        <div className="ev-signal-head">
          <span className={`ev-type-pill ${meta.tone}`}>{meta.icon} {meta.label}</span>
          <span className="ev-prompt-clock">{Math.ceil(promptTime)}s</span>
        </div>
        <span className="ev-prompt-track"><span style={{ width: `${promptPct}%` }} /></span>
        <h2 className="ev-prompt-text">{prompt.prompt}</h2>
        {showVi && <p className="ev-translation">{prompt.promptTranslation}</p>}
        <div className="ev-prompt-meta">
          <button type="button" className="ev-mini-btn" onClick={() => setShowVi((value) => !value)}>
            🇻🇳 {showVi ? 'Hide hint' : 'Hint'}
          </button>
          {(prompt.example || prompt.target) && (
            <button
              type="button"
              className="ev-mini-btn"
              onClick={() => {
                unlockAudioEngine();
                void speakText(prompt.target ?? prompt.example ?? prompt.prompt, {
                  accent,
                  rate: 0.95,
                });
              }}
            >
              🔊 Example
            </button>
          )}
          <span className="ev-keyword-line">
            {prompt.keywords.slice(0, 5).map((keyword) => (
              <span key={keyword} className="ev-keyword">{keyword}</span>
            ))}
          </span>
        </div>

        {speech.isCapturing && (
          <div className="ev-speed-live">
            <WaveformCanvas
              levelRef={speech.levelRef}
              active
              combo={combo}
              accentColor="#fcd34d"
            />
            <p className="ev-live-transcript">
              🎙 {speech.liveTranscript || 'Go — say the first thing that comes to mind!'}
            </p>
          </div>
        )}

        {lastAnalysis && (
          <div className="ev-signal-result">
            <ScoreChip analysis={lastAnalysis} />
            <span className="ev-points">+{lastPoints} pts</span>
            {lastAnalysis.reactionMs !== null && <span className="ev-reaction">⚡ {lastAnalysis.reactionMs} ms</span>}
            <span className="ev-heard">{lastAnalysis.transcript || '(audio captured)'}</span>
          </div>
        )}

        {!lastAnalysis && (
          <div className="ev-controls ev-speed-controls">
            <MicButton
              isCapturing={speech.isCapturing}
              isStarting={speech.isStarting}
              onToggle={() => void handleToggleMic()}
              label={speech.isCapturing ? 'Tap to stop' : 'Tap to answer'}
              hint="Space"
            />
            {!speech.isCapturing && (
              <button type="button" className="btn btn-ghost" onClick={() => advanceRef.current(false)}>
                Skip signal
              </button>
            )}
          </div>
        )}

        {lastAnalysis && (
          <button type="button" className="btn" onClick={() => advanceRef.current(true)}>
            Next signal →
          </button>
        )}

        {speech.error && (
          <p className="ev-error" role="alert">
            {speech.error} <button type="button" className="ev-link" onClick={speech.clearError}>Dismiss</button>
          </p>
        )}
      </div>

      <div className="ev-speed-footer">
        <span>{bestCombo > 0 ? `Best combo ×${bestCombo}` : 'Build a combo by scoring 70+'}</span>
        <span>{RESULTS_TIP}</span>
      </div>
    </div>
  );
}

const RESULTS_TIP = 'Aim for the sweet spot: 110–165 WPM, no long “um…” gaps.';
