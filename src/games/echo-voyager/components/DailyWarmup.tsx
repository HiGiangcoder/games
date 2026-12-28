import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CefrLevel, Idiom, ScoringMode, SpeechAnalysis, VoiceAccent } from '../engine/types';
import { getIdiomOfDay, getTongueTwisters } from '../data/phrases';
import { useSpeechTurn } from '../engine/useSpeechTurn';
import { speakText, stopSpeaking } from '../engine/tts';
import { playStreakChord, playUiClick, unlockAudioEngine } from '../renderer/soundEngine';
import { WaveformCanvas } from '../renderer/WaveformCanvas';
import { AxesBars, MicButton, ScoreChip } from './VoicePieces';

interface WarmupStep {
  id: string;
  label: string;
  title: string;
  instruction: string;
  targetText: string;
  keywords?: string[];
  minWords?: number;
  hint?: string;
}

interface DailyWarmupProps {
  level: CefrLevel;
  accent: VoiceAccent;
  scoring: ScoringMode;
  done: boolean;
  onComplete: (idiomId: string) => void;
  onClose: () => void;
}

const CAPTURE_LIMIT_MS = 15_000;

const SITUATION_KEYWORDS = [
  'could', 'like', 'please', 'seat', 'quiet', 'window', 'coffee', 'tea',
  'order', 'thanks', 'recommend', 'muffin',
];

function pick<T>(list: T[], offset: number): T {
  return list[Math.abs(offset) % list.length];
}

export function DailyWarmup({ level, accent, scoring, done, onComplete, onClose }: DailyWarmupProps) {
  const idiom: Idiom = useMemo(() => getIdiomOfDay(new Date()), []);
  const tongueTwister = useMemo(() => {
    const pool = getTongueTwisters();
    const matching = pool.filter((phrase) => phrase.level === level);
    return pick(matching.length > 0 ? matching : pool, new Date().getDate());
  }, [level]);

  const steps = useMemo<WarmupStep[]>(
    () => [
      {
        id: 'tongue',
        label: '1 · Tongue warmup',
        title: tongueTwister.text,
        instruction: 'Say it twice. Crisp consonants, steady breath — do not rush the ending.',
        targetText: tongueTwister.text,
        hint: tongueTwister.focus,
      },
      {
        id: 'idiom',
        label: '2 · Idiom of the day',
        title: idiom.phrase,
        instruction: `Use it naturally: “${idiom.example}”`,
        targetText: idiom.example,
        hint: `${idiom.meaning} · ${idiom.meaningVi}`,
      },
      {
        id: 'situation',
        label: '3 · Mini situation',
        title: 'Order a drink and ask for a quiet seat.',
        instruction:
          'The barista asks what you would like. Answer in your own words, then ask for a quieter seat by the window.',
        targetText: '',
        keywords: SITUATION_KEYWORDS,
        minWords: 8,
      },
    ],
    [idiom, tongueTwister],
  );

  const [stepIndex, setStepIndex] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [result, setResult] = useState<SpeechAnalysis | null>(null);
  const [finished, setFinished] = useState(false);
  const speech = useSpeechTurn();
  const autoStopRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const alreadyDoneRef = useRef(done);
  const finishRef = useRef<() => void>(() => undefined);
  const step = steps[stepIndex];

  const clearAutoStop = useCallback(() => {
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
  }, []);

  useEffect(() => {
    const cancel = speech.cancel;
    return () => {
      clearAutoStop();
      cancel();
      stopSpeaking();
    };
  }, [clearAutoStop, speech.cancel]);

  const finishTurn = useCallback(async () => {
    if (!step || !speech.isCapturing) return;
    clearAutoStop();
    const analysis = await speech.stop({
      targetText: step.targetText,
      level,
      mode: scoring,
      keywords: step.keywords,
      minWords: step.minWords,
      shortPhrase: step.targetText.split(/\s+/).filter(Boolean).length < 8,
    });
    if (analysis) {
      setResult(analysis);
      setAttempts((value) => value + 1);
      if (analysis.resonance >= 72) playStreakChord(2);
    }
  }, [clearAutoStop, level, scoring, speech, step]);

  finishRef.current = () => {
    void finishTurn();
  };

  const handleToggleMic = useCallback(async () => {
    if (finished || !step) return;
    unlockAudioEngine();
    if (speech.isCapturing) {
      await finishTurn();
      return;
    }
    if (speech.isStarting) return;
    stopSpeaking();
    setResult(null);
    const started = await speech.start({ accent });
    if (started) {
      autoStopRef.current = window.setTimeout(() => finishRef.current(), CAPTURE_LIMIT_MS);
    }
  }, [accent, finishTurn, finished, speech, step]);

  const listen = () => {
    if (!step) return;
    unlockAudioEngine();
    playUiClick();
    void speakText(step.targetText || step.instruction, { accent, rate: 0.9 });
  };

  const finishWarmup = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearAutoStop();
    speech.cancel();
    stopSpeaking();
    setFinished(true);
    playStreakChord(4);
    if (!done) onComplete(idiom.id);
  }, [clearAutoStop, done, idiom.id, onComplete, speech]);

  const handleNext = () => {
    if (!step) return;
    clearAutoStop();
    stopSpeaking();
    if (stepIndex >= steps.length - 1) {
      finishWarmup();
      return;
    }
    setStepIndex((value) => value + 1);
    setResult(null);
    setAttempts(0);
    speech.reset();
  };

  const handleRestart = () => {
    completedRef.current = false;
    setFinished(false);
    setStepIndex(0);
    setResult(null);
    setAttempts(0);
    speech.reset();
  };

  if (finished) {
    return (
      <div className="ev-modal-backdrop" role="presentation" onClick={onClose}>
        <div className="ev-modal ev-warmup" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <p className="ev-eyebrow">Daily 3-minute ritual</p>
          <h2>Warmup complete 🌙</h2>
          <p className="ev-lead">
            {alreadyDoneRef.current
              ? 'You already banked today’s warmup bonus. This run was extra practice — your vocal cords thank you.'
              : 'Your daily bonus is banked. The idiom is now saved in your constellation of familiar phrases.'}
          </p>
          <div className="ev-warmup-finish-grid">
            <div>
              <span className="ev-eyebrow">Today’s idiom</span>
              <strong>{idiom.phrase}</strong>
              <em>{idiom.meaning}</em>
              <p>{idiom.example}</p>
            </div>
            <div>
              <span className="ev-eyebrow">Tongue twister</span>
              <strong>{tongueTwister.text}</strong>
              <em>{tongueTwister.focus}</em>
            </div>
          </div>
          <div className="ev-btn-row">
            <button type="button" className="btn btn-primary" onClick={handleRestart}>
              🔁 Repeat warmup
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Back to the lounge
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!step) return null;
  const passed = result && result.resonance >= 62;

  return (
    <div className="ev-modal-backdrop" role="presentation" onClick={onClose}>
      <div className="ev-modal ev-warmup" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <header className="ev-modal-head">
          <div>
            <p className="ev-eyebrow">Daily warmup · {step.label}</p>
            <h2>{step.title}</h2>
          </div>
          <button type="button" className="ev-vault-close" onClick={onClose} aria-label="Close warmup">
            ✕
          </button>
        </header>

        <div className="ev-warmup-steps">
          {steps.map((item, index) => (
            <span
              key={item.id}
              className={`ev-warmup-step ${index === stepIndex ? 'is-active' : ''} ${index < stepIndex ? 'is-done' : ''}`.trim()}
            >
              {index < stepIndex ? '✓' : index + 1}
            </span>
          ))}
        </div>

        <p className="ev-lead">{step.instruction}</p>
        {step.hint && <p className="ev-warmup-hint">{step.hint}</p>}

        <WaveformCanvas
          levelRef={speech.levelRef}
          active={speech.isCapturing}
          accentColor="#fcd34d"
          targetEnvelope={[]}
        />

        {speech.isCapturing && (
          <p className="ev-live-transcript">🎙 {speech.liveTranscript || 'Take a breath and begin.'}</p>
        )}

        {result && !speech.isCapturing && (
          <div className="ev-warmup-result">
            <ScoreChip analysis={result} />
            <span className="ev-heard">
              Heard: {result.transcript || (result.hasAsr ? '(nothing recognised)' : '(audio only)')}
            </span>
            <AxesBars axes={result.axes} compact />
            {!result.hasAsr && (
              <p className="ev-notice">
                No speech recognition here, so the score uses rhythm and energy. Tap “Next” when you are happy.
              </p>
            )}
          </div>
        )}

        <div className="ev-controls">
          <button type="button" className="btn" onClick={listen}>
            🔊 Listen
          </button>
          <MicButton
            isCapturing={speech.isCapturing}
            isStarting={speech.isStarting}
            onToggle={() => void handleToggleMic()}
            label="Speak the warmup"
            hint="Tap"
          />
          {result ? (
            <button type="button" className="btn btn-primary" onClick={handleNext}>
              {stepIndex >= steps.length - 1 ? 'Finish warmup' : 'Next step →'}
            </button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={handleNext} disabled={attempts === 0}>
              Skip step
            </button>
          )}
        </div>

        {result && !passed && (
          <p className="ev-warmup-soft">Soft feedback: relax your jaw and let the sentence flow. You can always try again.</p>
        )}

        {speech.error && (
          <p className="ev-error" role="alert">
            {speech.error}{' '}
            <button type="button" className="ev-link" onClick={speech.clearError}>
              Dismiss
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
