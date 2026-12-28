import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AxisScores,
  CefrLevel,
  DialogueBranch,
  DialogueEpisode,
  ScoringMode,
  SpeechAnalysis,
  SubtitleMode,
  VoiceAccent,
} from '../engine/types';
import { DIALOGUE_SCENARIOS, getScenario } from '../data/dialogues';
import { getCity } from '../data/cities';
import { useSpeechTurn } from '../engine/useSpeechTurn';
import { speakText, stopSpeaking } from '../engine/tts';
import { alignWords, averageAxes } from '../engine/scoring';
import { spokenWordCount, canonicalTokens } from '../engine/text';
import { playMissTick, playRadioTune, playStreakChord, playUiClick, unlockAudioEngine } from '../renderer/soundEngine';
import { WaveformCanvas } from '../renderer/WaveformCanvas';
import { AxesBars, MicButton, ScoreChip } from './VoicePieces';

export interface DialogueSummary {
  character: string;
  episodeId: string;
  episodeTitle: string;
  axes: AxisScores;
  resonance: number;
  trust: number;
  turns: number;
  misses: Array<{ word: string; ipa?: string }>;
  logLine: string;
}

interface DialogueViewProps {
  level: CefrLevel;
  accent: VoiceAccent;
  subtitle: SubtitleMode;
  scoring: ScoringMode;
  citiesUnlocked: string[];
  suspended?: boolean;
  onAddVaultWord: (word: string, ipa?: string) => void;
  onOpenVault: () => void;
  onCompleteEpisode: (summary: DialogueSummary) => void;
  onProgressScore?: (score: number) => void;
}

type MissionMode = 'guided' | 'freestyle';

interface BranchScore {
  branch: DialogueBranch;
  score: number;
  accuracy: number;
  coverage: number;
}

const STOPWORDS = new Set([
  'the', 'and', 'but', 'with', 'that', 'this', 'have', 'your', 'you', 'for', 'are', 'was',
  'were', 'what', 'when', 'where', 'who', 'how', 'why', 'not', 'can', 'could', 'would',
  'should', 'about', 'just', 'like', 'from', 'they', 'them', 'there', 'here', 'very', 'really',
  'today', 'tonight', 'tomorrow', 'please', 'thanks', 'hello', 'sorry', 'okay', 'well',
]);

function npcKeywords(text: string): string[] {
  return canonicalTokens(text)
    .filter((word) => word.length > 3 && !STOPWORDS.has(word))
    .slice(0, 5);
}

function toneLabel(tone: DialogueBranch['tone']): string {
  if (tone === 'friendly') return 'Friendly';
  if (tone === 'funny') return 'Playful';
  return 'Direct';
}

function evaluateBranches(
  branches: DialogueBranch[],
  transcript: string,
  mode: MissionMode,
  scoring: ScoringMode,
): BranchScore[] {
  const heard = canonicalTokens(transcript);
  const wordCount = spokenWordCount(transcript);
  return branches.map((branch) => {
    const matches = alignWords(branch.text, transcript, scoring);
    const accuracy = matches.length > 0
      ? matches.reduce((sum, word) => sum + word.score, 0) / matches.length
      : 0;
    const hits = branch.keywords.filter((keyword) => {
      const needle = keyword.toLowerCase();
      return heard.some(
        (token) =>
          token === needle ||
          (token.length >= 3 && needle.length >= 3 && (token.startsWith(needle) || needle.startsWith(token))),
      );
    });
    const coverage = hits.length / Math.max(1, Math.min(3, branch.keywords.length));
    const lengthScore = Math.min(1, wordCount / Math.max(4, branch.keywords.length + 2));
    const score = mode === 'guided'
      ? accuracy * 0.72 + coverage * 0.22 + lengthScore * 0.06
      : coverage * 0.55 + lengthScore * 0.3 + accuracy * 0.15;
    return { branch, score, accuracy, coverage };
  });
}

export function DialogueView({
  level,
  accent,
  subtitle,
  scoring,
  citiesUnlocked,
  suspended = false,
  onAddVaultWord,
  onOpenVault,
  onCompleteEpisode,
  onProgressScore,
}: DialogueViewProps) {
  const [activeEpisode, setActiveEpisode] = useState<DialogueEpisode | null>(null);
  const [turnIndex, setTurnIndex] = useState(0);
  const [missionMode, setMissionMode] = useState<MissionMode>(
    level === 'B2' || level === 'C1' ? 'freestyle' : 'guided',
  );
  const [phase, setPhase] = useState<'choosing' | 'reply' | 'summary'>('choosing');
  const [selected, setSelected] = useState<BranchScore | null>(null);
  const [showVi, setShowVi] = useState(false);
  const [revealNpc, setRevealNpc] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [summary, setSummary] = useState<DialogueSummary | null>(null);
  const [isNpcSpeaking, setIsNpcSpeaking] = useState(false);

  const speech = useSpeechTurn();
  const resultsRef = useRef<SpeechAnalysis[]>([]);
  const missesRef = useRef<Array<{ word: string; ipa?: string }>>([]);
  const trustRef = useRef(0);
  const completedRef = useRef(false);
  const autoStopRef = useRef<number | null>(null);
  const finishRef = useRef<() => void>(() => undefined);

  const scenario = activeEpisode ? getScenario(activeEpisode.scenarioId) : undefined;
  const turn = activeEpisode?.turns[turnIndex];
  const city = activeEpisode ? getCity(activeEpisode.cityId) : undefined;

  const keywords = useMemo(() => (turn ? npcKeywords(turn.npc) : []), [turn]);

  useEffect(() => {
    setMissionMode(level === 'B2' || level === 'C1' ? 'freestyle' : 'guided');
  }, [level]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (autoStopRef.current !== null) window.clearTimeout(autoStopRef.current);
    };
  }, []);

  const speakNpc = useCallback(async () => {
    if (!turn) return;
    unlockAudioEngine();
    playRadioTune();
    setIsNpcSpeaking(true);
    await speakText(turn.npc, { accent, rate: 1 });
    setIsNpcSpeaking(false);
  }, [accent, turn]);

  const startEpisode = (episode: DialogueEpisode) => {
    playUiClick();
    setActiveEpisode(episode);
    setTurnIndex(0);
    setPhase('choosing');
    setSelected(null);
    setAttempts(0);
    setNotice(null);
    setSummary(null);
    setRevealNpc(false);
    resultsRef.current = [];
    missesRef.current = [];
    trustRef.current = 0;
    completedRef.current = false;
    speech.reset();
    setMissionMode(episode.level === 'B2' || episode.level === 'C1' ? 'freestyle' : 'guided');
  };

  useEffect(() => {
    if (!activeEpisode || phase !== 'choosing' || !turn) return;
    void speakNpc();
    // Play the new NPC line once per turn / episode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEpisode?.id, turnIndex]);

  const chooseBranch = useCallback(
    (branchScore: BranchScore, spoken: boolean, transcript?: string) => {
      if (!turn) return;
      if (autoStopRef.current !== null) {
        window.clearTimeout(autoStopRef.current);
        autoStopRef.current = null;
      }
      speech.cancel();
      setSelected(branchScore);
      setPhase('reply');
      setNotice(null);
      trustRef.current += branchScore.branch.trust;
      if (branchScore.branch.trust >= 2) {
        playStreakChord(2);
      } else {
        playUiClick();
      }
      if (spoken && missionMode === 'guided') {
        const heardText = transcript ?? speech.liveTranscript;
        const matches = alignWords(branchScore.branch.text, heardText, scoring);
        matches
          .filter((word) => word.status !== 'exact')
          .slice(0, 3)
          .forEach((word) => {
            const entry = { word: word.target, ipa: word.ipa };
            missesRef.current = [...missesRef.current, entry].slice(-8);
            onAddVaultWord(word.target, word.ipa);
          });
        if (branchScore.score < 0.42) playMissTick();
      }
    },
    [missionMode, onAddVaultWord, scoring, speech, turn],
  );

  const evaluate = useCallback(
    (analysis: SpeechAnalysis) => {
      if (!turn) return;
      const scores = evaluateBranches(turn.branches, analysis.transcript, missionMode, scoring);
      const best = [...scores].sort((a, b) => b.score - a.score)[0];
      const threshold = missionMode === 'guided' ? 0.4 : 0.36;
      if (!best || best.score < threshold) {
        setNotice(
          `I heard “${analysis.transcript || 'silence'}”. Try one more time, or tap a reply card to lock it in.`,
        );
        if (analysis.resonance < 55) playMissTick();
        return;
      }
      chooseBranch(best, true, analysis.transcript);
    },
    [chooseBranch, missionMode, scoring, turn],
  );

  const finishTurn = useCallback(async () => {
    if (!turn || !speech.isCapturing) return;
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    const analysis = await speech.stop({
      targetText: '',
      level: activeEpisode?.level ?? level,
      mode: scoring,
      minWords: missionMode === 'guided' ? 5 : 8,
      keywords: turn.branches.flatMap((branch) => branch.keywords),
    });
    setAttempts((value) => value + 1);
    if (analysis) {
      resultsRef.current.push(analysis);
      onProgressScore?.(analysis.resonance);
      evaluate(analysis);
    }
  }, [activeEpisode?.level, evaluate, level, missionMode, onProgressScore, scoring, speech, turn]);

  finishRef.current = () => {
    void finishTurn();
  };

  const handleToggleMic = useCallback(async () => {
    if (!turn || phase !== 'choosing') return;
    unlockAudioEngine();
    if (speech.isCapturing) {
      await finishTurn();
      return;
    }
    if (speech.isStarting) return;
    stopSpeaking();
    setIsNpcSpeaking(false);
    const started = await speech.start({ accent });
    if (started) {
      setNotice(null);
      autoStopRef.current = window.setTimeout(() => finishRef.current(), 16_000);
    }
  }, [accent, finishTurn, phase, speech, turn]);

  const handleNext = () => {
    if (!activeEpisode) return;
    playUiClick();
    if (turnIndex >= activeEpisode.turns.length - 1) {
      finishEpisode();
      return;
    }
    setTurnIndex((value) => value + 1);
    setSelected(null);
    setPhase('choosing');
    setAttempts(0);
    setNotice(null);
    setRevealNpc(false);
    speech.reset();
  };

  const finishEpisode = useCallback(() => {
    if (!activeEpisode || completedRef.current) return;
    completedRef.current = true;
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    speech.cancel();
    stopSpeaking();
    const collected = resultsRef.current;
    const axes = collected.length > 0
      ? averageAxes(collected.map((item) => item.axes))
      : { accuracy: 0, fluency: 0, pace: 0, confidence: 0 };
    const resonance = collected.length > 0
      ? Math.round(collected.reduce((sum, item) => sum + item.resonance, 0) / collected.length)
      : 0;
    const misses = missesRef.current.slice(0, 6);
    const nextSummary: DialogueSummary = {
      character: activeEpisode.character,
      episodeId: activeEpisode.id,
      episodeTitle: activeEpisode.title,
      axes,
      resonance,
      trust: trustRef.current,
      turns: collected.length,
      misses,
      logLine: `Roleplayed “${activeEpisode.title}” with ${activeEpisode.character} (+${trustRef.current} trust).`,
    };
    setSummary(nextSummary);
    setPhase('summary');
    if (resonance > 0) onCompleteEpisode(nextSummary);
  }, [activeEpisode, onCompleteEpisode]);

  const handleBranchTap = (branchScore: BranchScore) => {
    if (phase !== 'choosing') return;
    chooseBranch(branchScore, false);
  };

  const backToPicker = () => {
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    stopSpeaking();
    speech.cancel();
    speech.reset();
    setActiveEpisode(null);
    setSummary(null);
    setPhase('choosing');
    setSelected(null);
    setTurnIndex(0);
    completedRef.current = false;
    resultsRef.current = [];
    missesRef.current = [];
    trustRef.current = 0;
  };

  const replayEpisode = () => {
    if (!activeEpisode) return;
    startEpisode(activeEpisode);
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
        void speakNpc();
      } else if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        speech.replay();
      } else if (event.key === 'Enter' && phase === 'reply') {
        event.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const cancel = speech.cancel;
    return () => cancel();
  }, [speech.cancel]);

  // ---------------------------------- picker ---------------------------------
  if (!activeEpisode) {
    return (
      <div className="ev-view ev-dialogue-picker">
        <div className="ev-view-head">
          <div>
            <p className="ev-eyebrow">Midnight Dialogue · {level}</p>
            <h2>Six real-life worlds, one voice at a time.</h2>
          </div>
          <span className="ev-subtitle-badge">Subtitle: {subtitle === 'full' ? 'Full' : subtitle === 'keywords' ? 'Keywords' : 'Audio only'}</span>
        </div>
        <p className="ev-lead">
          Pick an episode, listen to the guest, then answer out loud. In <strong>Freestyle</strong> only a mission and
          target words appear — choose the branch by speaking your own version.
        </p>
        <div className="ev-scenario-grid">
          {DIALOGUE_SCENARIOS.map((item) => {
            const locked = !citiesUnlocked.includes(item.cityId);
            const cityInfo = getCity(item.cityId);
            return (
              <section className={`ev-scenario ${locked ? 'is-locked' : ''}`.trim()} key={item.id}>
                <header>
                  <span className="ev-scenario-icon" aria-hidden="true">{item.icon}</span>
                  <div>
                    <h3>{item.title}</h3>
                    <p>{item.level} · {cityInfo.name} {cityInfo.freq}</p>
                  </div>
                  <span className="ev-scenario-city" style={{ color: cityInfo.tint }}>{cityInfo.icon}</span>
                </header>
                <p className="ev-scenario-desc">{item.description}</p>
                {locked ? (
                  <p className="ev-locked-note">🔒 Tune {cityInfo.name} in the Sky Lounge to unlock these episodes.</p>
                ) : (
                  <div className="ev-episode-list">
                    {item.episodes.map((episode) => (
                      <button
                        type="button"
                        key={episode.id}
                        className="ev-episode-card"
                        onClick={() => startEpisode(episode)}
                      >
                        <strong>{episode.title}</strong>
                        <span>{episode.character} · {episode.level}</span>
                        <em>{episode.setting}</em>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    );
  }

  // --------------------------------- summary ---------------------------------
  if (phase === 'summary' && summary) {
    return (
      <div className="ev-view ev-summary">
        <div className="ev-summary-glow" aria-hidden="true" />
        <p className="ev-eyebrow">Episode complete · {summary.character}</p>
        <h2>{summary.episodeTitle}</h2>
        <div className="ev-summary-grid">
          <div className="ev-summary-score">
            <span>Resonance</span>
            <strong>{summary.resonance}</strong>
            <span className={`ev-tone tone-${summary.resonance >= 80 ? 'nailed' : summary.resonance >= 58 ? 'close' : 'retry'}`}>
              {summary.resonance >= 80 ? 'In character' : summary.resonance >= 58 ? 'Good connection' : 'Keep practising'}
            </span>
          </div>
          <AxesBars axes={summary.axes} />
        </div>
        <div className="ev-trust-row">
          <span>Trust with {summary.character}</span>
          <span className="ev-stars" aria-label={`${Math.min(5, summary.trust)} out of 5 trust stars`}>
            {'★'.repeat(Math.min(5, summary.trust))}
            <em>{'★'.repeat(Math.max(0, 5 - Math.min(5, summary.trust)))}</em>
          </span>
          <span>{summary.turns > 0 ? `${summary.turns} spoken turns` : 'Tap-through run'}</span>
        </div>
        {summary.misses.length > 0 && (
          <div className="ev-miss-list">
            {summary.misses.map((word, index) => (
              <button type="button" key={`${word.word}-${index}`} className="ev-miss-chip" onClick={onOpenVault}>
                {word.word}
                {word.ipa && <em>{word.ipa}</em>}
              </button>
            ))}
          </div>
        )}
        <div className="ev-btn-row">
          <button type="button" className="btn btn-primary" onClick={replayEpisode}>
            🔁 Replay this episode
          </button>
          <button type="button" className="btn" onClick={backToPicker}>
            Choose another story
          </button>
        </div>
      </div>
    );
  }

  if (!turn) {
    return (
      <div className="ev-empty">
        <p>This episode has no scenes yet.</p>
        <button type="button" className="btn" onClick={backToPicker}>Back to stories</button>
      </div>
    );
  }

  const currentTurnNumber = turnIndex + 1;
  const fallbackBranch = turn.branches[0]
    ? { branch: turn.branches[0], score: 1, accuracy: 1, coverage: 1 }
    : null;

  return (
    <div className="ev-view ev-dialogue">
      <div className="ev-view-head">
        <div>
          <p className="ev-eyebrow">
            {scenario?.icon} {scenario?.title} · {city?.freq}
          </p>
          <h2>{activeEpisode.title}</h2>
        </div>
        <div className="ev-head-tools">
          <span className="ev-progress-pill">{currentTurnNumber} / {activeEpisode.turns.length}</span>
          <div className="ev-rate-group" role="group" aria-label="Mission mode">
            <button
              type="button"
              className={`ev-rate ${missionMode === 'guided' ? 'is-active' : ''}`}
              onClick={() => setMissionMode('guided')}
            >
              Guided
            </button>
            <button
              type="button"
              className={`ev-rate ${missionMode === 'freestyle' ? 'is-active' : ''}`}
              onClick={() => setMissionMode('freestyle')}
            >
              Freestyle
            </button>
          </div>
          <button type="button" className="btn btn-ghost" onClick={backToPicker}>← Stories</button>
        </div>
      </div>

      <div className="ev-dialogue-npc">
        <div className="ev-npc-avatar" aria-hidden="true">
          <span>{activeEpisode.character.slice(0, 1)}</span>
        </div>
        <div className="ev-npc-bubble">
          <div className="ev-npc-name">
            {activeEpisode.character} <em>{city?.name}</em>
          </div>
          {subtitle === 'blind' && !revealNpc ? (
            <p className="ev-npc-text is-hidden">
              {isNpcSpeaking ? 'Listening…' : 'Audio-only mode — tap Listen, then reveal if you need it.'}
            </p>
          ) : subtitle === 'keywords' && !revealNpc ? (
            <p className="ev-npc-keywords">{keywords.join(' · ')}</p>
          ) : (
            <p className="ev-npc-text">{turn.npc}</p>
          )}
          {showVi && (subtitle !== 'blind' || revealNpc) && <p className="ev-translation">{turn.npcTranslation}</p>}
          <div className="ev-npc-controls">
            <button type="button" className="ev-mini-btn" onClick={() => void speakNpc()}>🔊 Listen L</button>
            {(subtitle === 'blind' || subtitle === 'keywords') && (
              <button type="button" className="ev-mini-btn" onClick={() => setRevealNpc((value) => !value)}>
                {revealNpc ? 'Hide line' : 'Reveal line'}
              </button>
            )}
            <button type="button" className="ev-mini-btn" onClick={() => setShowVi((value) => !value)}>
              🇻🇳 {showVi ? 'Hide hint' : 'Hint'}
            </button>
            <span className="ev-npc-sub">{subtitle === 'full' ? 'Full subtitle' : subtitle === 'keywords' ? 'Keywords only' : 'Audio only'}</span>
          </div>
        </div>
      </div>

      <WaveformCanvas
        levelRef={speech.levelRef}
        active={speech.isCapturing}
        accentColor="#a78bfa"
        targetEnvelope={[]}
      />

      {phase === 'choosing' && (
        <div className="ev-branch-area">
          <div className="ev-branch-head">
            <p>
              {missionMode === 'guided'
                ? 'Pick a reply and say it out loud — or tap a card to lock it in.'
                : 'Your mission: speak your own reply. Only the mission and target words are shown.'}
            </p>
            {missionMode === 'freestyle' && (
              <span className="ev-mission-badge">Freestyle mission</span>
            )}
          </div>
          <div className="ev-branch-grid">
            {turn.branches.map((branch, index) => {
              return (
                <div
                  key={`${branch.id}-${index}`}
                  className={`ev-branch tone-${branch.tone}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleBranchTap({ branch, score: 1, accuracy: 1, coverage: 1 })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      handleBranchTap({ branch, score: 1, accuracy: 1, coverage: 1 });
                    }
                  }}
                >
                  <div className="ev-branch-top">
                    <span className="ev-tone-pill">{toneLabel(branch.tone)}</span>
                    <button
                      type="button"
                      className="ev-mini-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        unlockAudioEngine();
                        stopSpeaking();
                        void speakText(branch.text, { accent });
                      }}
                    >
                      🔊
                    </button>
                  </div>
                  {missionMode === 'guided' ? (
                    <p className="ev-branch-text">{branch.text}</p>
                  ) : (
                    <p className="ev-branch-mission">{branch.mission}</p>
                  )}
                  {showVi && (
                    <p className="ev-branch-vi">{branch.translation}</p>
                  )}
                  <div className="ev-branch-keywords">
                    {branch.keywords.map((keyword) => (
                      <span key={keyword} className="ev-keyword">{keyword}</span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {speech.isCapturing && (
            <p className="ev-live-transcript">
              🎙 {speech.liveTranscript || 'Speak your reply — natural is better than perfect.'}
            </p>
          )}

          {notice && (
            <p className="ev-notice" role="status">
              {notice}{' '}
              {attempts >= 2 && fallbackBranch && (
                <button type="button" className="ev-link" onClick={() => chooseBranch(fallbackBranch, false)}>
                  Accept friendly option
                </button>
              )}
            </p>
          )}

          <div className="ev-controls">
            <MicButton
              isCapturing={speech.isCapturing}
              isStarting={speech.isStarting}
              onToggle={() => void handleToggleMic()}
              hint="Space"
            />
            <button type="button" className="btn" onClick={speech.replay} disabled={!speech.replayUrl}>
              ▶ Hear yourself
            </button>
            {attempts >= 2 && fallbackBranch && (
              <button type="button" className="btn" onClick={() => chooseBranch(fallbackBranch, false)}>
                ▸ Skip / accept
              </button>
            )}
          </div>
          {speech.error && (
            <p className="ev-error" role="alert">
              {speech.error} <button type="button" className="ev-link" onClick={speech.clearError}>Dismiss</button>
            </p>
          )}
        </div>
      )}

      {phase === 'reply' && selected && (
        <div className="ev-reply-area">
          <div className="ev-reply-your-line">
            <span>You said</span>
            <p>{missionMode === 'guided' ? selected.branch.text : speech.liveTranscript || selected.branch.mission}</p>
            {selected.branch.trust >= 2 && <em>+2 trust</em>}
          </div>
          <div className="ev-reply-npc">
            <span className="ev-npc-name">{activeEpisode.character}</span>
            <p>{selected.branch.reply}</p>
            {showVi && <p className="ev-translation">{selected.branch.replyTranslation}</p>}
          </div>
          {speech.result && (
            <div className="ev-reply-score">
              <ScoreChip analysis={speech.result} />
              <span>Accuracy feels natural · {speech.result.wpm} WPM</span>
            </div>
          )}
          <div className="ev-btn-row">
            <button type="button" className="btn btn-primary" onClick={handleNext}>
              {turnIndex >= activeEpisode.turns.length - 1 ? 'Finish episode' : 'Continue'} <span className="ev-kbd">Enter</span>
            </button>
            <button type="button" className="btn" onClick={() => void speakNpc()}>🔊 Listen again</button>
            <button type="button" className="btn btn-ghost" onClick={onOpenVault}>◈ Echo Vault</button>
          </div>
        </div>
      )}
    </div>
  );
}
