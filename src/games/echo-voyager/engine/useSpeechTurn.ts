import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { AnalyzeOptions, CaptureResult, SpeechAnalysis, SpeechCapabilities, VoiceAccent } from './types';
import { SpeechCapture, getSpeechCapabilities } from './speechCapture';
import { analyzeSpeech } from './scoring';
import { holdVoiceAudio } from './audioBus';

export interface StartOptions {
  accent: VoiceAccent;
  reactionOffsetMs?: number;
  onSpeechStart?: () => void;
}

export interface SpeechTurnHook {
  isCapturing: boolean;
  isStarting: boolean;
  liveTranscript: string;
  result: SpeechAnalysis | null;
  replayUrl: string | null;
  error: string | null;
  capabilities: SpeechCapabilities;
  levelRef: MutableRefObject<number>;
  start: (options: StartOptions) => Promise<boolean>;
  stop: (options: AnalyzeOptions) => Promise<SpeechAnalysis | null>;
  grade: (selfGrade: 'nailed' | 'almost' | 'retry', options: AnalyzeOptions) => SpeechAnalysis | null;
  cancel: () => void;
  reset: () => void;
  replay: () => void;
  stopReplay: () => void;
  clearError: () => void;
}

/**
 * One reusable speaking turn: acquire mic + ASR, stop, score, keep a RAM-only
 * replay clip, and clean every URL / stream on unmount.
 */
export function useSpeechTurn(): SpeechTurnHook {
  const [isCapturing, setIsCapturing] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [result, setResult] = useState<SpeechAnalysis | null>(null);
  const [replayUrl, setReplayUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [capabilities] = useState<SpeechCapabilities>(() => getSpeechCapabilities());

  const captureRef = useRef<SpeechCapture | null>(null);
  const lastCaptureRef = useRef<CaptureResult | null>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const levelRef = useRef(0);
  const replayUrlRef = useRef<string | null>(null);
  const replayAudioRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);

  const revokeReplay = useCallback(() => {
    if (replayUrlRef.current) {
      URL.revokeObjectURL(replayUrlRef.current);
      replayUrlRef.current = null;
    }
    setReplayUrl(null);
  }, []);

  const stopReplay = useCallback(() => {
    if (replayAudioRef.current) {
      replayAudioRef.current.pause();
      replayAudioRef.current.src = '';
      replayAudioRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    captureRef.current?.abort();
    captureRef.current = null;
    lastCaptureRef.current = null;
    setIsCapturing(false);
    setIsStarting(false);
    levelRef.current = 0;
    releaseRef.current?.();
    releaseRef.current = null;
  }, []);

  const reset = useCallback(() => {
    cancel();
    stopReplay();
    revokeReplay();
    setResult(null);
    setLiveTranscript('');
    setError(null);
  }, [cancel, revokeReplay, stopReplay]);

  const start = useCallback(
    async (options: StartOptions): Promise<boolean> => {
      if (captureRef.current) return false;
      setError(null);
      setResult(null);
      setLiveTranscript('');
      stopReplay();
      revokeReplay();
      levelRef.current = 0;
      setIsStarting(true);
      const capture = new SpeechCapture();
      captureRef.current = capture;
      const release = holdVoiceAudio();
      releaseRef.current = release;
      try {
        await capture.start(
          {
            onTranscript: (text) => {
              if (mountedRef.current && captureRef.current === capture) setLiveTranscript(text);
            },
            onLevel: (rms) => {
              levelRef.current = Math.min(1, rms * 7);
            },
            onSpeechStart: options.onSpeechStart,
            onError: (message) => {
              if (message && mountedRef.current && captureRef.current === capture) setError(message);
            },
          },
          { accent: options.accent, reactionOffsetMs: options.reactionOffsetMs },
        );
        if (!mountedRef.current || captureRef.current !== capture) {
          capture.abort();
          return false;
        }
        setIsCapturing(true);
        setIsStarting(false);
        return true;
      } catch (err) {
        if (captureRef.current === capture) {
          captureRef.current = null;
          releaseRef.current?.();
          releaseRef.current = null;
          if (mountedRef.current) {
            setIsCapturing(false);
            setIsStarting(false);
            setError(err instanceof Error ? err.message : 'Could not start the microphone.');
          }
          levelRef.current = 0;
        }
        return false;
      }
    },
    [revokeReplay, stopReplay],
  );

  const stop = useCallback(
    async (options: AnalyzeOptions): Promise<SpeechAnalysis | null> => {
      const capture = captureRef.current;
      if (!capture) return null;
      captureRef.current = null;
      setIsCapturing(false);
      setIsStarting(false);
      levelRef.current = 0;
      let raw: CaptureResult | null;
      try {
        raw = await capture.stop();
      } catch {
        raw = null;
      }
      releaseRef.current?.();
      releaseRef.current = null;
      if (!raw) {
        if (mountedRef.current) setError('The recording ended unexpectedly. Please try again.');
        return null;
      }
      if (!mountedRef.current) return null;
      lastCaptureRef.current = raw;
      const analysis = analyzeSpeech(raw, options);
      setResult(analysis);
      setLiveTranscript(raw.transcript);
      if (replayUrlRef.current) {
        URL.revokeObjectURL(replayUrlRef.current);
        replayUrlRef.current = null;
      }
      if (raw.blob) {
        const url = URL.createObjectURL(raw.blob);
        replayUrlRef.current = url;
        setReplayUrl(url);
      } else {
        setReplayUrl(null);
      }
      return analysis;
    },
    [],
  );

  const grade = useCallback(
    (selfGrade: 'nailed' | 'almost' | 'retry', options: AnalyzeOptions): SpeechAnalysis | null => {
      const raw = lastCaptureRef.current;
      if (!raw) return null;
      const analysis = analyzeSpeech(raw, { ...options, selfGrade });
      setResult(analysis);
      return analysis;
    },
    [],
  );

  const replay = useCallback(() => {
    if (!replayUrlRef.current) return;
    stopReplay();
    const audio = new Audio(replayUrlRef.current);
    audio.volume = 1;
    replayAudioRef.current = audio;
    audio.onended = () => {
      if (replayAudioRef.current === audio) replayAudioRef.current = null;
    };
    void audio.play().catch(() => undefined);
  }, [stopReplay]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      captureRef.current?.abort();
      captureRef.current = null;
      stopReplay();
      if (replayUrlRef.current) {
        URL.revokeObjectURL(replayUrlRef.current);
        replayUrlRef.current = null;
      }
      releaseRef.current?.();
      releaseRef.current = null;
    };
  }, [stopReplay]);

  return {
    isCapturing,
    isStarting,
    liveTranscript,
    result,
    replayUrl,
    error,
    capabilities,
    levelRef,
    start,
    stop,
    grade,
    cancel,
    reset,
    replay,
    stopReplay,
    clearError,
  };
}
