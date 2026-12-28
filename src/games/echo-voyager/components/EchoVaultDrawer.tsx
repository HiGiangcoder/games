import { useCallback, useEffect, useRef, useState } from 'react';
import type { CefrLevel, ScoringMode, VaultEntry, VoiceAccent } from '../engine/types';
import { useSpeechTurn } from '../engine/useSpeechTurn';
import { speakText, stopSpeaking } from '../engine/tts';
import { playMissTick, playStreakChord, playUiClick, unlockAudioEngine } from '../renderer/soundEngine';
import { MicButton } from './VoicePieces';

interface EchoVaultDrawerProps {
  open: boolean;
  vault: VaultEntry[];
  level: CefrLevel;
  accent: VoiceAccent;
  scoring: ScoringMode;
  onClose: () => void;
  onWordCleared: (word: string) => void;
  onRemoveWord: (word: string) => void;
  onCompleteSession: () => void;
}

const SESSION_SECONDS = 60;
const CAPTURE_LIMIT_MS = 6_000;

export function EchoVaultDrawer({
  open,
  vault,
  level,
  accent,
  scoring,
  onClose,
  onWordCleared,
  onRemoveWord,
  onCompleteSession,
}: EchoVaultDrawerProps) {
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(SESSION_SECONDS);
  const [queue, setQueue] = useState<VaultEntry[]>([]);
  const [index, setIndex] = useState(0);
  const [cleared, setCleared] = useState(0);
  const [done, setDone] = useState(false);
  const [lastHeard, setLastHeard] = useState<string | null>(null);
  const [wordFailed, setWordFailed] = useState(false);
  const speech = useSpeechTurn();

  const timeRef = useRef(SESSION_SECONDS);
  const completedRef = useRef(false);
  const clearedRef = useRef(0);
  const autoStopRef = useRef<number | null>(null);
  const finishRef = useRef<() => void>(() => undefined);
  const current = queue[index] ?? null;

  const clearAutoStop = useCallback(() => {
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
  }, []);

  const resetSession = useCallback(() => {
    clearAutoStop();
    speech.cancel();
    setRunning(false);
    setDone(false);
    setQueue([]);
    setIndex(0);
    setCleared(0);
    clearedRef.current = 0;
    setLastHeard(null);
    setWordFailed(false);
    timeRef.current = SESSION_SECONDS;
    setTimeLeft(SESSION_SECONDS);
  }, [clearAutoStop, speech.cancel]);

  useEffect(() => {
    if (!open) resetSession();
  }, [open, resetSession]);

  useEffect(() => {
    const cancel = speech.cancel;
    return () => {
      clearAutoStop();
      cancel();
      stopSpeaking();
    };
  }, [clearAutoStop, speech.cancel]);

  const finishSession = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearAutoStop();
    speech.cancel();
    stopSpeaking();
    setRunning(false);
    setDone(true);
    playStreakChord(2);
    if (clearedRef.current > 0) {
      onCompleteSession();
    }
  }, [clearAutoStop, onCompleteSession, speech]);

  finishRef.current = finishSession;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      timeRef.current = Math.max(0, timeRef.current - 0.1);
      setTimeLeft(timeRef.current);
      if (timeRef.current <= 0.05) finishRef.current();
    }, 100);
    return () => window.clearInterval(id);
  }, [running]);

  const advance = useCallback(() => {
    clearAutoStop();
    setWordFailed(false);
    setLastHeard(null);
    speech.reset();
    if (index + 1 >= queue.length) {
      finishRef.current();
      return;
    }
    setIndex(index + 1);
  }, [clearAutoStop, index, queue.length, speech]);

  const markCleared = useCallback(() => {
    if (!current) return;
    playStreakChord(3);
    onWordCleared(current.word);
    clearedRef.current += 1;
    setCleared((value) => value + 1);
    advance();
  }, [advance, current, onWordCleared]);

  const startSession = () => {
    unlockAudioEngine();
    playUiClick();
    speech.reset();
    clearAutoStop();
    completedRef.current = false;
    setQueue([...vault]);
    setIndex(0);
    setCleared(0);
    clearedRef.current = 0;
    setDone(false);
    setLastHeard(null);
    setWordFailed(false);
    timeRef.current = SESSION_SECONDS;
    setTimeLeft(SESSION_SECONDS);
    setRunning(true);
  };

  const finishTurn = useCallback(async () => {
    if (!current || !speech.isCapturing) return;
    clearAutoStop();
    const analysis = await speech.stop({
      targetText: current.word,
      level,
      mode: scoring,
      shortPhrase: true,
    });
    if (!analysis) return;
    setLastHeard(analysis.transcript || '(audio captured)');
    const passed = analysis.resonance >= 66 || analysis.axes.accuracy >= 78;
    if (passed) {
      markCleared();
    } else {
      setWordFailed(true);
      playMissTick();
    }
  }, [clearAutoStop, current, level, markCleared, scoring, speech]);

  const finishTurnRef = useRef<() => void>(() => undefined);
  finishTurnRef.current = () => {
    void finishTurn();
  };

  const handleToggleMic = useCallback(async () => {
    if (!current || done) return;
    unlockAudioEngine();
    if (speech.isCapturing) {
      await finishTurn();
      return;
    }
    if (speech.isStarting) return;
    stopSpeaking();
    const started = await speech.start({ accent });
    if (started) {
      autoStopRef.current = window.setTimeout(() => finishTurnRef.current(), CAPTURE_LIMIT_MS);
    }
  }, [accent, current, done, finishTurn, speech]);

  const listen = (text: string, rate = 0.75) => {
    unlockAudioEngine();
    void speakText(text, { accent, rate });
  };

  const close = () => {
    resetSession();
    stopSpeaking();
    onClose();
  };

  if (!open) return null;

  return (
    <div className="ev-vault-backdrop" role="presentation" onClick={close}>
      <aside
        className="ev-vault-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Echo Vault"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="ev-vault-head">
          <div>
            <p className="ev-eyebrow">◈ Echo Vault</p>
            <h2>Words that wobbled</h2>
            <p className="ev-vault-sub">
              A word leaves the vault as soon as you say it clearly. Everything stays on this device.
            </p>
          </div>
          <button type="button" className="ev-vault-close" onClick={close} aria-label="Close Echo Vault">
            ✕
          </button>
        </header>

        {!running && !done && (
          <>
            <div className="ev-vault-toolbar">
              <span>{vault.length} / 25 words saved</span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={startSession}
                disabled={vault.length === 0}
              >
                ⚡ 60s Clear Vault
              </button>
            </div>

            {vault.length === 0 ? (
              <div className="ev-vault-empty">
                <span aria-hidden="true">✨</span>
                <p>No wobbles saved yet. Missed words land here automatically during practice.</p>
              </div>
            ) : (
              <ul className="ev-vault-list">
                {vault.map((entry) => (
                  <li key={entry.word} className="ev-vault-entry">
                    <div className="ev-vault-word">
                      <strong>{entry.word}</strong>
                      {entry.ipa && <em>{entry.ipa}</em>}
                      <span>
                        {entry.misses} miss{entry.misses === 1 ? '' : 'es'}
                        {entry.cleared > 0 ? ` · ${entry.cleared} clear` : ''}
                      </span>
                    </div>
                    <div className="ev-vault-entry-actions">
                      <button type="button" className="ev-mini-btn" onClick={() => listen(entry.word)}>
                        🐢 0.75×
                      </button>
                      <button type="button" className="ev-mini-btn" onClick={() => listen(entry.word, 1)}>
                        🔊
                      </button>
                      <button
                        type="button"
                        className="ev-mini-btn"
                        onClick={() => onRemoveWord(entry.word)}
                        aria-label={`Remove ${entry.word}`}
                      >
                        🗑
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="ev-vault-privacy">
              Replay clips never leave RAM. Echo Vault only stores words, IPA and miss counts in local storage.
            </p>
          </>
        )}

        {running && (
          <div className="ev-vault-session">
            <div className="ev-vault-timer">
              <span className="ev-vault-timer-fill" style={{ width: `${(timeLeft / SESSION_SECONDS) * 100}%` }} />
              <strong>{Math.ceil(timeLeft)}s</strong>
              <span>{cleared} cleared</span>
              <button type="button" className="btn btn-ghost" onClick={finishSession}>
                Finish
              </button>
            </div>

            {current ? (
              <div className="ev-vault-card">
                <p className="ev-eyebrow">
                  Word {index + 1} / {queue.length}
                </p>
                <h3>{current.word}</h3>
                {current.ipa && <p className="ev-vault-ipa">{current.ipa}</p>}
                <span className="ev-vault-misses">{current.misses} recent misses</span>

                <div className="ev-controls">
                  <button type="button" className="btn" onClick={() => listen(current.word)}>
                    🐢 Hear slowly
                  </button>
                  <MicButton
                    isCapturing={speech.isCapturing}
                    isStarting={speech.isStarting}
                    onToggle={() => void handleToggleMic()}
                    label="Say it clearly"
                    hint="Tap"
                  />
                  <button type="button" className="btn btn-ghost" onClick={advance}>
                    Skip →
                  </button>
                </div>

                {speech.isCapturing && (
                  <p className="ev-live-transcript">🎙 {speech.liveTranscript || 'Say the word once, clearly.'}</p>
                )}

                {wordFailed && !speech.isCapturing && (
                  <div className="ev-vault-miss">
                    <p>
                      Heard: <strong>{lastHeard || 'silence'}</strong>. One more try?
                    </p>
                    <div className="ev-btn-row">
                      <button type="button" className="btn" onClick={() => void handleToggleMic()}>
                        🎙 Try again
                      </button>
                      {!speech.capabilities.recognition && (
                        <button type="button" className="btn btn-primary" onClick={markCleared}>
                          ✅ I said it clearly
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost" onClick={advance}>
                        Keep for later →
                      </button>
                    </div>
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
              </div>
            ) : (
              <div className="ev-vault-empty">
                <p>Vault cleared. Beautiful work.</p>
                <button type="button" className="btn" onClick={finishSession}>
                  Finish session
                </button>
              </div>
            )}
          </div>
        )}

        {done && (
          <div className="ev-vault-summary">
            <span className="ev-vault-summary-glow" aria-hidden="true" />
            <p className="ev-eyebrow">Vault run complete</p>
            <h3>{cleared} word{cleared === 1 ? '' : 's'} released into stardust</h3>
            <p>
              Daily vault bonus is banked. Come back tomorrow to keep the streak alive — skipped words stay safely in
              the vault.
            </p>
            <div className="ev-btn-row">
              <button type="button" className="btn btn-primary" onClick={startSession} disabled={vault.length === 0}>
                ⚡ Another 60s
              </button>
              <button type="button" className="btn" onClick={close}>
                Back to the lounge
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
