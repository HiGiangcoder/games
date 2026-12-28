import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AxisScores, CefrLevel, ScoringMode, SpeechAnalysis, VoiceAccent } from '../engine/types';
import { getPhrasesForLevel } from '../data/phrases';
import { useSpeechTurn } from '../engine/useSpeechTurn';
import { speakText, stopSpeaking } from '../engine/tts';
import { averageAxes, alignWords } from '../engine/scoring';
import { playMissTick, playStreakChord, playUiClick, playWordChime, unlockAudioEngine } from '../renderer/soundEngine';
import { WaveformCanvas } from '../renderer/WaveformCanvas';
import { AxesBars, MicButton, ScoreChip, SentenceView } from './VoicePieces';

export interface ShadowSummary {
  axes: AxisScores;
  resonance: number;
  combo: number;
  misses: Array<{ word: string; ipa?: string }>;
  phrasesDone: number;
}

interface EchoShadowViewProps {
  level: CefrLevel;
  accent: VoiceAccent;
  scoring: ScoringMode;
  sessionSeed: number;
  suspended?: boolean;
  onSessionComplete: (summary: ShadowSummary) => void;
  onAddVaultWord: (word: string, ipa?: string) => void;
  onOpenVault: () => void;
  onProgressScore?: (score: number) => void;
}

const PHRASES_PER_SESSION = 6;
const RATES = [0.8, 1, 1.15] as const;

function buildEnvelope(stress: boolean[]): number[] {
  const length = 64;
  const out: number[] = [];
  for (let i = 0; i < length; i += 1) {
    const source = stress[Math.min(stress.length - 1, Math.floor((i / length) * stress.length))];
    const pulse = Math.abs(Math.sin(i * 0.55 + 0.7));
    out.push(Math.max(0.08, (source ? 0.72 : 0.26) * (0.45 + pulse * 0.55)));
  }
  return out;
}

export function EchoShadowView({
  level,
  accent,
  scoring,
  sessionSeed,
  suspended = false,
  onSessionComplete,
  onAddVaultWord,
  onOpenVault,
  onProgressScore,
}: EchoShadowViewProps) {
  const [runSeed, setRunSeed] = useState(0);
  const phrases = useMemo(() => {
    const base = getPhrasesForLevel(level);
    if (base.length === 0) return [];
    const offset = Math.abs(sessionSeed + runSeed * 3) % base.length;
    return [...base.slice(offset), ...base.slice(0, offset)].slice(0, PHRASES_PER_SESSION);
  }, [level, sessionSeed, runSeed]);

  const [index, setIndex] = useState(0);
  const [combo, setCombo] = useState(0);
  const [, setBestCombo] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [rate, setRate] = useState<number>(1);
  const [showTranslation, setShowTranslation] = useState(false);
  const [isModelSpeaking, setIsModelSpeaking] = useState(false);
  const [summary, setSummary] = useState<ShadowSummary | null>(null);

  const comboRef = useRef(0);
  const bestComboRef = useRef(0);
  const resultsRef = useRef<Array<SpeechAnalysis | null>>([]);
  const completedRef = useRef(false);
  const autoStopRef = useRef<number | null>(null);
  const finishRef = useRef<() => void>(() => undefined);

  const speech = useSpeechTurn();
  const phrase = phrases[index];
  const currentResult = speech.result;

  const envelope = useMemo(() => {
    if (!phrase) return [];
    return buildEnvelope(phrase.words.map((word) => word.stressed));
  }, [phrase]);

  const liveMatches = useMemo(() => {
    if (!phrase || !speech.isCapturing || !speech.liveTranscript) return undefined;
    return alignWords(phrase.text, speech.liveTranscript, scoring, phrase.words);
  }, [phrase, scoring, speech.isCapturing, speech.liveTranscript]);

  useEffect(() => {
    resultsRef.current = [];
    completedRef.current = false;
    comboRef.current = 0;
    bestComboRef.current = 0;
    setIndex(0);
    setCombo(0);
    setBestCombo(0);
    setAttempts(0);
    setSummary(null);
    speech.reset();
    // Reset only when the learning level changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level]);

  useEffect(() => {
    return () => {
      if (autoStopRef.current !== null) window.clearTimeout(autoStopRef.current);
      stopSpeaking();
    };
  }, []);

  const clearAutoStop = () => {
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
  };

  const commitAnalysis = useCallback(
    (analysis: SpeechAnalysis, addMisses: boolean) => {
      const currentIndex = index;
      resultsRef.current[currentIndex] = analysis;
      const nextCombo = analysis.resonance >= 80 ? comboRef.current + 1 : 0;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      bestComboRef.current = Math.max(bestComboRef.current, nextCombo);
      setBestCombo(bestComboRef.current);

      if (analysis.resonance >= 80) {
        playStreakChord(Math.min(4, nextCombo));
      } else if (analysis.resonance < 58) {
        playMissTick();
      } else {
        playWordChime(analysis.axes.accuracy > 70 ? 3 : 1);
      }

      if (addMisses) {
        analysis.words
          .filter((word) => word.status !== 'exact')
          .slice(0, 4)
          .forEach((word) => onAddVaultWord(word.target, word.ipa));
      }

      const collected = resultsRef.current.filter((item): item is SpeechAnalysis => Boolean(item));
      if (collected.length > 0 && onProgressScore) {
        const score = Math.round(
          collected.reduce((sum, item) => sum + item.resonance, 0) / collected.length,
        );
        onProgressScore(score);
      }
    },
    [index, onAddVaultWord, onProgressScore],
  );

  const finishTurn = useCallback(async () => {
    if (!phrase || !speech.isCapturing) return;
    clearAutoStop();
    const analysis = await speech.stop({
      targetText: phrase.text,
      level,
      mode: scoring,
      targetWords: phrase.words,
    });
    setAttempts((value) => value + 1);
    if (analysis) commitAnalysis(analysis, true);
  }, [commitAnalysis, level, phrase, scoring, speech]);

  finishRef.current = () => {
    void finishTurn();
  };

  const handleListen = useCallback(async () => {
    if (!phrase) return;
    unlockAudioEngine();
    if (speech.isCapturing) {
      speech.cancel();
    }
    setIsModelSpeaking(true);
    playUiClick();
    await speakText(phrase.text, { accent, rate });
    setIsModelSpeaking(false);
  }, [accent, phrase, rate, speech]);

  const handleToggleMic = useCallback(async () => {
    if (!phrase || summary) return;
    unlockAudioEngine();
    if (speech.isCapturing) {
      await finishTurn();
      return;
    }
    if (speech.isStarting) return;
    stopSpeaking();
    const started = await speech.start({ accent });
    if (started) {
      clearAutoStop();
      autoStopRef.current = window.setTimeout(() => finishRef.current(), 18_000);
    }
  }, [accent, finishTurn, phrase, speech, summary]);

  const handleRetry = () => {
    speech.reset();
    playUiClick();
  };

  const handleSelfGrade = (grade: 'nailed' | 'almost' | 'retry') => {
    if (!phrase) return;
    const analysis = speech.grade(grade, {
      targetText: phrase.text,
      level,
      mode: scoring,
      targetWords: phrase.words,
    });
    if (analysis) commitAnalysis(analysis, false);
  };

  const finishSession = useCallback(() => {
    if (completedRef.current) return;
    const collected = resultsRef.current.filter((item): item is SpeechAnalysis => Boolean(item));
    if (collected.length === 0) {
      setIndex(0);
      return;
    }
    completedRef.current = true;
    const axes = averageAxes(collected.map((item) => item.axes));
    const resonance = Math.round(
      collected.reduce((sum, item) => sum + item.resonance, 0) / collected.length,
    );
    const misses = collected
      .flatMap((item) => item.words.filter((word) => word.status !== 'exact'))
      .slice(0, 8)
      .map((word) => ({ word: word.target, ipa: word.ipa }));
    const nextSummary: ShadowSummary = {
      axes,
      resonance,
      combo: bestComboRef.current,
      misses,
      phrasesDone: collected.length,
    };
    setSummary(nextSummary);
    onSessionComplete(nextSummary);
  }, [onSessionComplete]);

  const handleNext = () => {
    clearAutoStop();
    playUiClick();
    if (index >= phrases.length - 1) {
      finishSession();
      return;
    }
    setIndex((value) => value + 1);
    setAttempts(0);
    speech.reset();
  };

  const handleRestartSet = () => {
    setSummary(null);
    setRunSeed((value) => value + 1);
    completedRef.current = false;
    resultsRef.current = [];
    comboRef.current = 0;
    bestComboRef.current = 0;
    setIndex(0);
    setCombo(0);
    setBestCombo(0);
    setAttempts(0);
    speech.reset();
  };

  useEffect(() => {
    if (suspended) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (event.key === ' ') {
        event.preventDefault();
        void handleToggleMic();
      } else if (event.key.toLowerCase() === 'l') {
        event.preventDefault();
        void handleListen();
      } else if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        speech.replay();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (summary) handleRestartSet();
        else if (currentResult || attempts >= 2) handleNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const cancel = speech.cancel;
    return () => cancel();
  }, [speech.cancel]);

  if (!phrase) {
    return (
      <div className="ev-empty">
        <p>No shadowing phrases are available for this level yet.</p>
      </div>
    );
  }

  if (summary) {
    return (
      <div className="ev-view ev-summary">
        <div className="ev-summary-glow" aria-hidden="true" />
        <p className="ev-eyebrow">Session complete · {summary.phrasesDone} phrases</p>
        <h2>Your voice made the stars brighter.</h2>
        <div className="ev-summary-grid">
          <div className="ev-summary-score">
            <span>Resonance</span>
            <strong>{summary.resonance}</strong>
            <span className={`ev-tone tone-${summary.resonance >= 80 ? 'nailed' : summary.resonance >= 58 ? 'close' : 'retry'}`}>
              {summary.resonance >= 80 ? 'Nailed it' : summary.resonance >= 58 ? 'Almost there' : 'Keep glowing'}
            </span>
          </div>
          <AxesBars axes={summary.axes} />
        </div>
        <div className="ev-summary-stats">
          <span>🔥 Best combo ×{summary.combo}</span>
          {summary.misses.length > 0 && <span>◈ {summary.misses.length} words to revisit</span>}
          {summary.axes.accuracy >= 85 && <span>🏙️ City frequency boost</span>}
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
        <div className="ev-btn-row">
          <button type="button" className="btn btn-primary" onClick={handleRestartSet}>
            🔁 New six-phrase set
          </button>
          {summary.misses.length > 0 && (
            <button type="button" className="btn" onClick={onOpenVault}>
              ⚡ Practise the words I missed
            </button>
          )}
        </div>
      </div>
    );
  }

  const canAccept = attempts >= 2;

  return (
    <div className="ev-view ev-shadow">
      <div className="ev-view-head">
        <div>
          <p className="ev-eyebrow">Echo Shadow · {level}</p>
          <h2>{phrase.focus}</h2>
        </div>
        <div className="ev-head-tools">
          <span className="ev-progress-pill">
            {index + 1} / {phrases.length}
          </span>
          <div className="ev-rate-group" role="group" aria-label="Model speed">
            {RATES.map((value) => (
              <button
                key={value}
                type="button"
                className={`ev-rate ${rate === value ? 'is-active' : ''}`}
                onClick={() => setRate(value)}
              >
                {value}×
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="ev-stage-card">
        <div className="ev-stage-top">
          <span className="ev-live-dot" data-live={speech.isCapturing} />
          <span>{speech.isCapturing ? 'Listening to your voice…' : isModelSpeaking ? 'Native model speaking…' : 'Listen once, then echo it back'}</span>
          <span className="ev-combo">🔥 {combo} combo</span>
        </div>

        <div className="ev-sentence-wrap">
          <SentenceView
            text={phrase.text}
            words={phrase.words}
            matches={currentResult?.words ?? liveMatches}
          />
          <button
            type="button"
            className="ev-hint-toggle"
            onClick={() => setShowTranslation((value) => !value)}
          >
            🇻🇳 {showTranslation ? 'Hide hint' : 'Hint'}
          </button>
          {showTranslation && <p className="ev-translation">{phrase.translation}</p>}
        </div>

        <WaveformCanvas
          levelRef={speech.levelRef}
          active={speech.isCapturing}
          combo={combo}
          targetEnvelope={envelope}
          accentColor="#7dd3fc"
        />

        {speech.isCapturing && (
          <p className="ev-live-transcript">
            {speech.liveTranscript || 'Say the line naturally — rhythm matters more than perfection.'}
          </p>
        )}

        {currentResult && !speech.isCapturing && (
          <div className="ev-result-panel">
            <div className="ev-result-head">
              <ScoreChip analysis={currentResult} />
              <span className="ev-wpm">
                {currentResult.wpm} WPM · {Math.round(currentResult.durationMs / 100) / 10}s
              </span>
              {currentResult.reactionMs !== null && (
                <span className="ev-reaction">⚡ {currentResult.reactionMs} ms</span>
              )}
            </div>
            <AxesBars axes={currentResult.axes} compact />
            <p className="ev-heard">
              <span>Heard:</span> {currentResult.transcript || (currentResult.hasAsr ? '(nothing recognised)' : '(audio only)')}
            </p>
            {!currentResult.hasAsr && (
              <div className="ev-studio-grade">
                <span>Studio mode — how did that feel?</span>
                <div className="ev-btn-row">
                  <button type="button" className="btn" onClick={() => handleSelfGrade('nailed')}>😄 Nailed it</button>
                  <button type="button" className="btn" onClick={() => handleSelfGrade('almost')}>🙂 Almost</button>
                  <button type="button" className="btn" onClick={() => handleSelfGrade('retry')}>🔁 Retry</button>
                </div>
              </div>
            )}
          </div>
        )}

        {speech.error && (
          <p className="ev-error" role="alert">
            {speech.error}{' '}
            <button type="button" className="ev-link" onClick={speech.clearError}>
              Dismiss
            </button>
          </p>
        )}

        <div className="ev-controls">
          <button type="button" className="btn" onClick={() => void handleListen()} disabled={speech.isCapturing}>
            🔊 Listen <span className="ev-kbd">L</span>
          </button>
          <MicButton
            isCapturing={speech.isCapturing}
            isStarting={speech.isStarting}
            onToggle={() => void handleToggleMic()}
            hint="Space"
          />
          <button
            type="button"
            className="btn"
            onClick={speech.replay}
            disabled={!speech.replayUrl}
            title="Replay your own voice (kept only in this tab)"
          >
            ▶ Hear yourself <span className="ev-kbd">R</span>
          </button>
        </div>

        <div className="ev-controls ev-controls-secondary">
          <button type="button" className="btn btn-ghost" onClick={handleRetry} disabled={!currentResult}>
            ↻ Try again
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onAddVaultWord(phrase.words.find((word) => word.stressed)?.text ?? phrase.text.split(' ')[0]);
              onOpenVault();
            }}
          >
            ◈ Save a tricky word
          </button>
          {(currentResult || canAccept) && (
            <button type="button" className="btn btn-primary" onClick={handleNext}>
              {index >= phrases.length - 1 ? 'Finish session' : 'Next phrase'} <span className="ev-kbd">Enter</span>
            </button>
          )}
          {canAccept && !currentResult && (
            <button type="button" className="btn" onClick={handleNext}>
              ▸ Skip / accept
            </button>
          )}
        </div>
      </div>

      <p className="ev-tip-line">
        Tip: stress the gold words, connect the small ones, and let the cyan wave ride the gold curve.
      </p>
    </div>
  );
}
