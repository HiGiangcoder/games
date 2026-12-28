import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InvitePanel } from '@/components/InvitePanel';
import { getAuthUsername } from '@/lib/auth';
import { createGameStorage } from '@/lib/storage';
import {
  enterMatchAsParticipant,
  parseMatchParams,
  subscribeToMatch,
  updateMatchState,
  type MatchParticipantRole,
  type MatchRow,
} from '@/lib/multiplayer';
import type {
  AxisScores,
  CefrLevel,
  CoopScenario,
  RoleCard,
  ScoringMode,
  SpeechAnalysis,
  VoiceAccent,
} from '../engine/types';
import { COOP_SCENARIOS, getCoopScenario } from '../data/roleCards';
import { getPhrasesForLevel, getTongueTwisters } from '../data/phrases';
import { buildSpeedDeck } from '../data/speedPrompts';
import { useSpeechTurn } from '../engine/useSpeechTurn';
import { averageAxes } from '../engine/scoring';
import { speakText, stopSpeaking } from '../engine/tts';
import {
  playMissTick,
  playRadioTune,
  playStreakChord,
  playUiClick,
  unlockAudioEngine,
} from '../renderer/soundEngine';
import { WaveformCanvas } from '../renderer/WaveformCanvas';
import { AxesBars, MicButton, ScoreChip } from './VoicePieces';
import { VoiceRoomBar } from './VoiceRoomBar';

interface DuelVoiceViewProps {
  level: CefrLevel;
  accent: VoiceAccent;
  scoring: ScoringMode;
  sessionSeed: number;
  onSessionComplete: (summary: DuelSummary) => void;
  onAddVaultWord: (word: string, ipa?: string) => void;
  onOpenVault: () => void;
}

export interface DuelSummary {
  mode: 'duel' | 'coop';
  axes: AxisScores;
  resonance: number;
  turns: number;
  winner: 'p1' | 'p2' | 'draw';
  p1Name: string;
  p2Name: string;
  p1Score: number;
  p2Score: number;
}

interface DuelRound {
  id: string;
  title: string;
  icon: string;
  instruction: string;
  target: string;
  keywords?: string[];
  minWords?: number;
}

type OnlineDuelState = {
  hostClient: string;
  hostName: string;
  guestName: string;
  round: number;
  turn: 'host' | 'guest';
  hostScore: number;
  guestScore: number;
  phase: 'waiting' | 'playing' | 'done';
};

type Stage = 'setup' | 'playing' | 'summary';
type PlayerKey = 'p1' | 'p2';

const CAPTURE_LIMIT_MS = 14_000;

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function pick<T>(list: T[], offset: number): T {
  return list[Math.abs(offset) % list.length];
}

function buildDuelRounds(level: CefrLevel, seed: number): DuelRound[] {
  const phrases = getPhrasesForLevel(level);
  const twisters = getTongueTwisters();
  const twisterPool = twisters.filter((item) => item.level === level);
  const twister = pick(twisterPool.length > 0 ? twisterPool : twisters, seed);
  const speedDeck = buildSpeedDeck(seed + 29);
  const speed = speedDeck.find((item) => item.type === 'opposite' || item.type === 'tongue') ?? speedDeck[0];
  const offset = seed % Math.max(1, phrases.length);
  const first = pick(phrases, offset);
  const second = pick(phrases, offset + 2);
  const boss = pick(phrases, offset + 4);

  return [
    {
      id: 'shadow',
      title: 'Shadowing',
      icon: '🎧',
      instruction: 'Echo the line with the same stress and melody.',
      target: first.text,
    },
    {
      id: 'tongue',
      title: 'Tongue Twister',
      icon: '🌀',
      instruction: 'Clean consonants beat speed. Say it twice.',
      target: twister.text,
    },
    {
      id: 'speed',
      title: 'Speed Flash',
      icon: '⚡',
      instruction: speed.type === 'opposite' ? 'Flip the meaning as fast as you can.' : 'Answer before the signal fades.',
      target: speed.target ?? speed.prompt,
      keywords: speed.keywords,
      minWords: speed.minWords,
    },
    {
      id: 'intonation',
      title: 'Intonation Match',
      icon: '🎵',
      instruction: 'Match the rise and fall, not just the words.',
      target: second.text,
    },
    {
      id: 'boss',
      title: 'Final Boss Phrase',
      icon: '👑',
      instruction: 'One last performance. Breathe first, then own the sentence.',
      target: boss.text,
    },
  ];
}

function isOnlineDuelState(raw: Record<string, unknown>): raw is Record<string, unknown> & OnlineDuelState {
  return (
    typeof raw.hostClient === 'string' &&
    typeof raw.hostName === 'string' &&
    typeof raw.guestName === 'string' &&
    typeof raw.round === 'number' &&
    (raw.turn === 'host' || raw.turn === 'guest') &&
    typeof raw.hostScore === 'number' &&
    typeof raw.guestScore === 'number' &&
    (raw.phase === 'waiting' || raw.phase === 'playing' || raw.phase === 'done')
  );
}

function createOnlineState(clientId: string, hostName: string): OnlineDuelState {
  return {
    hostClient: clientId,
    hostName,
    guestName: 'Opponent',
    round: 0,
    turn: 'host',
    hostScore: 0,
    guestScore: 0,
    phase: 'playing',
  };
}

function winnerOf(p1Score: number, p2Score: number): PlayerKey | 'draw' {
  if (p1Score === p2Score) return 'draw';
  return p1Score > p2Score ? 'p1' : 'p2';
}

export function DuelVoiceView({
  level,
  accent,
  scoring,
  sessionSeed,
  onSessionComplete,
  onAddVaultWord,
  onOpenVault,
}: DuelVoiceViewProps) {
  const [tab, setTab] = useState<'duel' | 'coop'>('duel');
  const [current, setCurrent] = useState<SpeechAnalysis | null>(null);
  const [summary, setSummary] = useState<DuelSummary | null>(null);

  const speech = useSpeechTurn();
  const resultsRef = useRef<SpeechAnalysis[]>([]);
  const autoStopRef = useRef<number | null>(null);
  const finishTurnRef = useRef<() => void>(() => undefined);
  const lastTurnKeyRef = useRef<string>('');

  // Persistent client id so invite links preserve host vs guest identity across reloads/rejoins
  // even when players are not signed in.
  const [clientId] = useState(() => {
    const store = createGameStorage('echo-voyager');
    const saved = store.get<string>('duelClientId', '');
    if (saved) return saved;
    const fresh = `c_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
    store.set('duelClientId', fresh);
    return fresh;
  });
  const playerName = useMemo(
    () => getAuthUsername() ?? `Guest-${clientId.slice(-4).toUpperCase()}`,
    [clientId],
  );

  const [matchId, setMatchId] = useState<string | null>(null);
  const [onlineMatch, setOnlineMatch] = useState<MatchRow | null>(null);
  const [onlineRole, setOnlineRole] = useState<MatchParticipantRole | null>(null);
  const [onlineNotice, setOnlineNotice] = useState<string | null>(null);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const onlineReportedRef = useRef(false);

  const onlineState = useMemo(() => {
    if (!onlineMatch || !isOnlineDuelState(onlineMatch.state)) return null;
    return onlineMatch.state;
  }, [onlineMatch]);

  const isHost =
    onlineRole === 'host' ||
    (onlineRole === null && Boolean(onlineState && onlineState.hostClient === clientId));
  const myOnlineRole: 'host' | 'guest' = isHost ? 'host' : 'guest';
  const myOnlineTurn = Boolean(
    onlineState && onlineRole !== null && onlineState.phase !== 'done' && onlineState.turn === myOnlineRole,
  );

  const roundSeed = matchId ? hashString(matchId) : sessionSeed;
  const rounds = useMemo(() => buildDuelRounds(level, roundSeed), [level, roundSeed]);

  const onlineRound = rounds[(onlineState?.round ?? 0) % rounds.length];

  useEffect(() => {
    const params = parseMatchParams();
    if (params.matchId) {
      setMatchId(params.matchId);
    }
  }, []);

  useEffect(() => {
    if (!matchId) return;
    let cancelled = false;
    const load = async () => {
      const entered = await enterMatchAsParticipant(matchId, playerName);
      if (cancelled) return;
      if (!entered.match || !entered.role) {
        setOnlineNotice(
          entered.error ?? 'This duel room is full or expired. Create a new room to play.',
        );
        return;
      }
      const match = entered.match;
      const resolvedRole: MatchParticipantRole =
        isOnlineDuelState(match.state) && match.state.hostClient === clientId
          ? 'host'
          : entered.role;
      setOnlineRole(resolvedRole);
      setOnlineMatch(match);

      if (!isOnlineDuelState(match.state)) return;
      if (resolvedRole === 'guest') {
        const currentGuest = match.state.guestName;
        const guestName =
          match.guestUsername && match.guestUsername !== 'unknown'
            ? match.guestUsername
            : playerName;
        if ((!currentGuest || currentGuest === 'Opponent') && guestName && match.state.guestName !== guestName) {
          const updated = await updateMatchState(matchId, {
            statePatch: { guestName },
            status: 'playing',
          });
          if (!cancelled && updated) setOnlineMatch(updated);
        }
      }
    };
    void load();
    const unsubscribe = subscribeToMatch(matchId, (match) => {
      if (!cancelled) setOnlineMatch(match);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [clientId, matchId, playerName]);

  useEffect(() => {
    return () => {
      if (autoStopRef.current !== null) window.clearTimeout(autoStopRef.current);
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    const cancel = speech.cancel;
    return () => cancel();
  }, [speech.cancel]);

  // Announce the winner once when the synced room finishes.
  useEffect(() => {
    if (!onlineState || onlineState.phase !== 'done') return;
    if (onlineReportedRef.current) return;
    onlineReportedRef.current = true;
    const results = resultsRef.current;
    const axes = results.length > 0 ? averageAxes(results.map((item) => item.axes)) : {
      accuracy: 0,
      fluency: 0,
      pace: 0,
      confidence: 0,
    };
    const winner = winnerOf(onlineState.hostScore, onlineState.guestScore);
    const nextSummary: DuelSummary = {
      mode: 'duel',
      axes,
      resonance: Math.round((onlineState.hostScore + onlineState.guestScore) / 10),
      turns: rounds.length * 2,
      winner,
      p1Name: onlineState.hostName,
      p2Name: onlineState.guestName,
      p1Score: onlineState.hostScore,
      p2Score: onlineState.guestScore,
    };
    setSummary(nextSummary);
    onSessionComplete(nextSummary);
  }, [onSessionComplete, onlineState, rounds.length]);

  // Clear the local result only when the player's next round/turn begins,
  // keeping their just-finished score visible during the opponent's turn.
  useEffect(() => {
    const turnKey = onlineState ? `${onlineState.round}:${onlineState.turn}` : '';
    const isNowMyTurn = Boolean(onlineState && onlineState.turn === myOnlineRole);
    if (isNowMyTurn && turnKey && turnKey !== lastTurnKeyRef.current) {
      setCurrent(null);
      speech.reset();
    }
    lastTurnKeyRef.current = turnKey;
  }, [myOnlineRole, onlineState, speech.reset]);

  const clearAutoStop = useCallback(() => {
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
  }, []);

  const rememberMisses = useCallback(
    (analysis: SpeechAnalysis) => {
      analysis.words
        .filter((word) => word.status !== 'exact')
        .slice(0, 2)
        .forEach((word) => onAddVaultWord(word.target, word.ipa));
    },
    [onAddVaultWord],
  );

  const handleOnlineTurnFinishRef = useRef<() => Promise<void>>(async () => undefined);

  finishTurnRef.current = () => {
    void handleOnlineTurnFinishRef.current();
  };

  const submitOnlineScore = useCallback(
    async (analysis: SpeechAnalysis) => {
      if (!matchId || !onlineState || !myOnlineTurn) return;
      const next: OnlineDuelState = { ...onlineState };
      if (myOnlineRole === 'host') {
        next.hostScore += analysis.resonance;
        next.turn = 'guest';
        next.guestName = onlineState.guestName;
      } else {
        next.guestScore += analysis.resonance;
        next.round += 1;
        next.turn = 'host';
      }
      if (next.round >= rounds.length) next.phase = 'done';
      setOnlineBusy(true);
      const updated = await updateMatchState(matchId, {
        state: next,
        status: next.phase === 'done' ? 'finished' : 'playing',
      });
      if (updated) setOnlineMatch(updated);
      setOnlineBusy(false);
    },
    [matchId, myOnlineRole, myOnlineTurn, onlineState, rounds.length],
  );

  const handleOnlineTurnFinish = useCallback(async () => {
    if (!speech.isCapturing || !onlineRound || !myOnlineTurn) return;
    clearAutoStop();
    const analysis = await speech.stop({
      targetText: onlineRound.target,
      level,
      mode: scoring,
      keywords: onlineRound.keywords,
      minWords: onlineRound.minWords,
      shortPhrase: onlineRound.target.split(/\s+/).filter(Boolean).length < 8,
    });
    if (!analysis) return;
    setCurrent(analysis);
    resultsRef.current = [...resultsRef.current, analysis];
    rememberMisses(analysis);
    if (analysis.resonance >= 78) playStreakChord(3);
    else if (analysis.resonance < 55) playMissTick();
    else playUiClick();
    await submitOnlineScore(analysis);
  }, [clearAutoStop, level, myOnlineTurn, onlineRound, rememberMisses, scoring, speech, submitOnlineScore]);

  handleOnlineTurnFinishRef.current = handleOnlineTurnFinish;

  const handleOnlineMic = useCallback(async () => {
    if (!myOnlineTurn || current || onlineBusy) return;
    unlockAudioEngine();
    if (speech.isCapturing) {
      await handleOnlineTurnFinish();
      return;
    }
    if (speech.isStarting) return;
    stopSpeaking();
    const started = await speech.start({ accent });
    if (started) {
      autoStopRef.current = window.setTimeout(() => finishTurnRef.current(), CAPTURE_LIMIT_MS);
    }
  }, [accent, current, handleOnlineTurnFinish, myOnlineTurn, onlineBusy, speech]);

  const handleOnlineSelfGrade = (grade: 'nailed' | 'almost' | 'retry') => {
    if (!onlineRound || current || !myOnlineTurn || onlineBusy) return;
    const baseScore = grade === 'nailed' ? 92 : grade === 'almost' ? 74 : 46;
    const existing = speech.grade(grade, {
      targetText: onlineRound.target,
      level,
      mode: scoring,
      keywords: onlineRound.keywords,
      minWords: onlineRound.minWords,
    });
    const analysis: SpeechAnalysis = existing ?? {
      transcript: '',
      words: [],
      axes: { accuracy: baseScore, fluency: baseScore, pace: baseScore, confidence: baseScore },
      resonance: baseScore,
      wpm: 0,
      durationMs: 0,
      reactionMs: null,
      keywordHits: [],
      hasAsr: false,
      tone: grade === 'nailed' ? 'nailed' : grade === 'almost' ? 'close' : 'retry',
    };
    setCurrent(analysis);
    resultsRef.current = [...resultsRef.current, analysis];
    void submitOnlineScore(analysis);
  };

  const onlineRoundNumber = Math.min(rounds.length, Math.floor((onlineState?.round ?? 0)) + 1);

  // ------------------------------- Co-op studio -------------------------------
  const [coopScenarioId, setCoopScenarioId] = useState(COOP_SCENARIOS[0].id);
  const [coopStage, setCoopStage] = useState<Stage>('setup');
  const [coopLeft, setCoopLeft] = useState(COOP_SCENARIOS[0].durationSec);
  const [coopSwapped, setCoopSwapped] = useState(false);
  const [coopGoals, setCoopGoals] = useState<Record<string, boolean>>({});
  const [coopPhrases, setCoopPhrases] = useState<Record<string, boolean>>({});
  const [coopRoom, setCoopRoom] = useState(
    () => `echo-coop-${Math.random().toString(36).slice(2, 7)}`,
  );
  const [coopRoomDraft, setCoopRoomDraft] = useState(coopRoom);
  const coopScenario = getCoopScenario(coopScenarioId);
  const coopReportedRef = useRef(false);
  const coopFinishRef = useRef<() => void>(() => undefined);

  const finishCoop = useCallback(() => {
    if (coopReportedRef.current) return;
    coopReportedRef.current = true;
    const goals = Object.values(coopGoals).filter(Boolean).length;
    const phrases = Object.values(coopPhrases).filter(Boolean).length;
    const resonance = Math.min(100, 55 + goals * 4 + phrases * 2);
    const axes: AxisScores = {
      accuracy: resonance,
      fluency: Math.min(100, resonance + 4),
      pace: Math.min(100, 70 + goals * 3),
      confidence: resonance,
    };
    const nextSummary: DuelSummary = {
      mode: 'coop',
      axes,
      resonance,
      turns: goals + phrases,
      winner: 'draw',
      p1Name: `${coopScenario.roles[0].title}`,
      p2Name: `${coopScenario.roles[1].title}`,
      p1Score: goals,
      p2Score: phrases,
    };
    setCoopStage('summary');
    playStreakChord(3);
    onSessionComplete(nextSummary);
  }, [coopGoals, coopPhrases, coopScenario, onSessionComplete]);

  coopFinishRef.current = finishCoop;

  useEffect(() => {
    if (coopStage !== 'playing') return;
    const id = window.setInterval(() => {
      setCoopLeft((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [coopStage]);

  useEffect(() => {
    if (coopStage === 'playing' && coopLeft <= 0) coopFinishRef.current();
  }, [coopLeft, coopStage]);

  const startCoop = () => {
    playUiClick();
    unlockAudioEngine();
    setCoopStage('playing');
    setCoopLeft(coopScenario.durationSec);
    setCoopSwapped(false);
    setCoopGoals({});
    setCoopPhrases({});
    coopReportedRef.current = false;
  };

  const resetCoop = () => {
    setCoopStage('setup');
    setCoopLeft(coopScenario.durationSec);
    setCoopSwapped(false);
    setCoopGoals({});
    setCoopPhrases({});
  };

  const toggleGoal = (roleId: string, index: number) => {
    const key = `${roleId}:goal:${index}`;
    setCoopGoals((value) => ({ ...value, [key]: !value[key] }));
    playUiClick();
  };

  const togglePhrase = (roleId: string, index: number) => {
    const key = `${roleId}:phrase:${index}`;
    setCoopPhrases((value) => ({ ...value, [key]: !value[key] }));
    playUiClick();
  };

  const switchTab = useCallback((next: 'duel' | 'coop') => {
    if (next === tab) return;
    clearAutoStop();
    speech.cancel();
    stopSpeaking();
    setCoopStage((prev) => (prev === 'playing' ? 'setup' : prev));
    setTab(next);
  }, [clearAutoStop, speech, tab]);

  const coopRoles: [RoleCard, RoleCard] = coopSwapped
    ? [coopScenario.roles[1], coopScenario.roles[0]]
    : coopScenario.roles;
  const coopElapsedPct = Math.max(0, Math.min(100, (coopLeft / coopScenario.durationSec) * 100));
  const coopGoalCount = Object.values(coopGoals).filter(Boolean).length;
  const coopPhraseCount = Object.values(coopPhrases).filter(Boolean).length;

  const renderRoleCard = (role: RoleCard, index: number) => {
    const goalPrefix = `${role.id}:goal:`;
    const phrasePrefix = `${role.id}:phrase:`;
    return (
      <section className={`ev-role-card role-${index}`} key={role.id}>
        <header>
          <span className="ev-role-label">{index === 0 ? 'Role A' : 'Role B'}</span>
          <h3>{role.title}</h3>
          <p>{role.situation}</p>
        </header>
        <div className="ev-role-section">
          <span className="ev-eyebrow">Conversation goals</span>
          <ul>
            {role.objectives.map((objective, objectiveIndex) => {
              const checked = Boolean(coopGoals[`${goalPrefix}${objectiveIndex}`]);
              return (
                <li key={objective}>
                  <button
                    type="button"
                    className={`ev-obj ${checked ? 'is-checked' : ''}`.trim()}
                    onClick={() => toggleGoal(role.id, objectiveIndex)}
                  >
                    <span className="ev-obj-box" aria-hidden="true">{checked ? '✓' : ''}</span>
                    {objective}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="ev-role-section">
          <span className="ev-eyebrow">Useful phrases</span>
          <div className="ev-role-phrases">
            {role.phrases.map((phrase, phraseIndex) => {
              const used = Boolean(coopPhrases[`${phrasePrefix}${phraseIndex}`]);
              return (
                <button
                  type="button"
                  key={phrase}
                  className={`ev-phrase-toggle ${used ? 'is-used' : ''}`.trim()}
                  onClick={() => togglePhrase(role.id, phraseIndex)}
                >
                  {phrase}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  if (tab === 'coop') {
    const scenarioList: CoopScenario[] = COOP_SCENARIOS;
    return (
      <div className="ev-view ev-coop">
        <div className="ev-view-head">
          <div>
            <p className="ev-eyebrow">Co-op Roleplay Studio · no score pressure</p>
            <h2>Two voices, one little world.</h2>
          </div>
          <div className="ev-seg" role="group" aria-label="Practice mode">
            <button type="button" className="ev-seg-btn" onClick={() => switchTab('duel')}>
              ⚔️ Echo Duel
            </button>
            <button type="button" className="ev-seg-btn is-active" onClick={() => switchTab('coop')}>
              🫶 Co-op Studio
            </button>
          </div>
        </div>

        <VoiceRoomBar
          roomKey={coopRoom}
          topic={`echo-coop:${coopRoom}`}
          username={playerName}
          label="Optional co-op voice room"
        />
        <div className="ev-coop-room-row">
          <label htmlFor="ev-coop-room">Voice room code</label>
          <input
            id="ev-coop-room"
            value={coopRoomDraft}
            onChange={(event) => setCoopRoomDraft(event.target.value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 28))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && coopRoomDraft.trim().length >= 3) {
                setCoopRoom(coopRoomDraft.trim());
              }
            }}
          />
          <button
            type="button"
            className="btn btn-ghost"
            disabled={coopRoomDraft.trim().length < 3 || coopRoomDraft.trim() === coopRoom}
            onClick={() => setCoopRoom(coopRoomDraft.trim())}
          >
            Join room
          </button>
          <span>Share this code with your partner, then both tap Join voice.</span>
        </div>

        {coopStage === 'setup' && (
          <>
            <div className="ev-coop-scenarios">
              {scenarioList.map((scenario) => (
                <button
                  type="button"
                  key={scenario.id}
                  className={`ev-coop-scenario ${scenario.id === coopScenarioId ? 'is-active' : ''}`.trim()}
                  onClick={() => {
                    setCoopScenarioId(scenario.id);
                    setCoopLeft(scenario.durationSec);
                    playUiClick();
                  }}
                >
                  <span aria-hidden="true">{scenario.icon}</span>
                  <strong>{scenario.title}</strong>
                  <em>{Math.round(scenario.durationSec / 60)} min · 2 roles</em>
                </button>
              ))}
            </div>
            <div className="ev-coop-brief">
              <div>
                <span className="ev-eyebrow">This studio</span>
                <h3>{coopScenario.title}</h3>
                <p>
                  Each person gets a role card with three goals and five useful phrases. Tick them off as you talk, or
                  just enjoy the conversation. Swap roles halfway whenever you like.
                </p>
              </div>
              <div className="ev-coop-brief-roles">
                {coopScenario.roles.map((role) => (
                  <span key={role.id}>{role.title}</span>
                ))}
              </div>
              <button type="button" className="btn btn-primary ev-big-start" onClick={startCoop}>
                ▶ Start 3-minute studio
              </button>
            </div>
          </>
        )}

        {coopStage === 'playing' && (
          <>
            <div className="ev-coop-toolbar">
              <span className="ev-coop-timer">
                <span className="ev-coop-timer-fill" style={{ width: `${coopElapsedPct}%` }} />
                <strong>{Math.floor(coopLeft / 60)}:{`${coopLeft % 60}`.padStart(2, '0')}</strong>
              </span>
              <span className="ev-coop-counts">
                ✓ {coopGoalCount} goals · 💬 {coopPhraseCount} phrases
              </span>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setCoopSwapped((value) => !value);
                  playRadioTune();
                }}
              >
                🔄 Swap roles
              </button>
              <button type="button" className="btn btn-ghost" onClick={finishCoop}>
                Finish studio
              </button>
            </div>
            <div className="ev-coop-roles">{coopRoles.map((role, index) => renderRoleCard(role, index))}</div>
            <p className="ev-tip-line">
              Phrase ideas are scaffolding, not a script. Follow the conversation wherever it wants to go.
            </p>
          </>
        )}

        {coopStage === 'summary' && (
          <div className="ev-summary ev-coop-summary">
            <div className="ev-summary-glow" aria-hidden="true" />
            <p className="ev-eyebrow">Studio complete · {coopScenario.title}</p>
            <h2>Beautiful conversation.</h2>
            <AxesBars axes={{
              accuracy: Math.min(100, 55 + coopGoalCount * 4 + coopPhraseCount * 2),
              fluency: Math.min(100, 59 + coopGoalCount * 4 + coopPhraseCount * 2),
              pace: Math.min(100, 70 + coopGoalCount * 3),
              confidence: Math.min(100, 55 + coopGoalCount * 4 + coopPhraseCount * 2),
            }} />
            <div className="ev-summary-stats">
              <span>✓ {coopGoalCount} conversation goals</span>
              <span>💬 {coopPhraseCount} target phrases used</span>
              <span>🔄 Roles swapped {coopSwapped ? 'once' : 'not yet'}</span>
            </div>
            <div className="ev-btn-row">
              <button type="button" className="btn btn-primary" onClick={startCoop}>
                🔁 Run this studio again
              </button>
              <button type="button" className="btn" onClick={resetCoop}>
                Choose another scenario
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // --------------------------------- Echo Duel (Online 1v1) -------------------
  const onlineFinished = onlineState?.phase === 'done';
  const onlineSummary = summary && onlineState ? summary : null;
  const waitingForGuest =
    onlineRole !== 'guest' &&
    !onlineMatch?.guestUsername &&
    (!onlineState || onlineState.guestName === 'Opponent');
  const canStartDuel = Boolean(onlineState && !waitingForGuest);

  return (
    <div className="ev-view ev-duel">
      <div className="ev-view-head">
        <div>
          <p className="ev-eyebrow">Echo Duel · online 1v1</p>
          <h2>Two players. Five signals. One winner.</h2>
        </div>
        <div className="ev-seg" role="group" aria-label="Practice mode">
          <button type="button" className="ev-seg-btn is-active" onClick={() => switchTab('duel')}>
            ⚔️ Echo Duel
          </button>
          <button type="button" className="ev-seg-btn" onClick={() => switchTab('coop')}>
            🫶 Co-op Studio
          </button>
        </div>
      </div>

      {!matchId && (
        <>
          <p className="ev-lead">
            Five online speaking rounds: shadowing, a tongue twister, a speed flash, an intonation match, and a final
            boss phrase. Create a room and invite your partner to duel live.
          </p>
          <div className="ev-duel-rounds-preview">
            {rounds.map((round) => (
              <span key={round.id}>
                {round.icon} {round.title}
              </span>
            ))}
          </div>
        </>
      )}

      {waitingForGuest && (
        <div className="ev-online-panel">
          <InvitePanel
            gameId="echo-voyager"
            initialState={createOnlineState(clientId, playerName)}
            onMatchCreated={(createdId) => {
              setMatchId(createdId);
              setOnlineRole('host');
              setSummary(null);
              resultsRef.current = [];
              lastTurnKeyRef.current = '';
              onlineReportedRef.current = false;
              setOnlineNotice('Room ready. Share the invite link — your partner joins on their own device.');
            }}
          />
          {onlineNotice && <p className="ev-notice">{onlineNotice}</p>}
        </div>
      )}

      {matchId && (
        <VoiceRoomBar
          roomKey={`echo-duel-${matchId}`}
          topic={`echo-duel:${matchId}`}
          username={playerName}
          label="Duel voice channel"
        />
      )}

      {matchId && !onlineState && (
        <div className="ev-empty">
          <p>Looking for the duel room…</p>
        </div>
      )}

      {onlineState && !onlineFinished && (
        <div className="ev-duel-stage">
          <div className="ev-duel-players">
            <div className={`ev-duel-player ${onlineState.turn === 'host' ? 'is-active' : ''}`}>
              <span>Host</span>
              <strong>{onlineState.hostName}</strong>
              <em>{onlineState.hostScore} pts</em>
            </div>
            <div className={`ev-duel-player ${onlineState.turn === 'guest' ? 'is-active' : ''}`}>
              <span>Guest</span>
              <strong>{onlineState.guestName}</strong>
              <em>{onlineState.guestScore} pts</em>
            </div>
            <span className="ev-round-pill">Round {onlineRoundNumber} / {rounds.length}</span>
          </div>

          <div className="ev-duel-card">
            <div className="ev-duel-card-head">
              <span className="ev-type-pill cyan">
                {onlineRound.icon} {onlineRound.title}
              </span>
              <span className="ev-duel-whose">
                {onlineFinished ? 'Finished' : myOnlineTurn ? 'Your turn' : 'Waiting for partner'}
              </span>
            </div>
            <p className="ev-duel-instruction">{onlineRound.instruction}</p>
            <h3 className="ev-duel-target">{onlineRound.target}</h3>
            {onlineRound.keywords && (
              <div className="ev-branch-keywords">
                {onlineRound.keywords.map((keyword) => (
                  <span className="ev-keyword" key={keyword}>{keyword}</span>
                ))}
              </div>
            )}

            {speech.isCapturing && (
              <>
                <WaveformCanvas levelRef={speech.levelRef} active accentColor="#7dd3fc" />
                <p className="ev-live-transcript">🎙 {speech.liveTranscript || 'Take the signal.'}</p>
              </>
            )}

            {current && (
              <div className="ev-duel-result">
                <ScoreChip analysis={current} />
                <span className="ev-heard">Heard: {current.transcript || '(audio captured)'}</span>
              </div>
            )}

            {!onlineFinished && (
              <div className="ev-controls">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    unlockAudioEngine();
                    void speakText(onlineRound.target, { accent, rate: 0.95 });
                  }}
                >
                  🔊 Model
                </button>
                <MicButton
                  isCapturing={speech.isCapturing}
                  isStarting={speech.isStarting}
                  onToggle={() => void handleOnlineMic()}
                  disabled={!myOnlineTurn || !canStartDuel || Boolean(current) || onlineBusy}
                  label={!canStartDuel ? 'Waiting for partner…' : myOnlineTurn ? 'Speak your round' : 'Opponent’s turn'}
                />
                {!speech.capabilities.recognition && myOnlineTurn && canStartDuel && !current && (
                  <button type="button" className="btn" onClick={() => handleOnlineSelfGrade('nailed')}>
                    ✅ Studio: I said it
                  </button>
                )}
              </div>
            )}

            {onlineBusy && <p className="ev-notice">Sending your score to the other side…</p>}
            {speech.error && (
              <p className="ev-error" role="alert">
                {speech.error}{' '}
                <button type="button" className="ev-link" onClick={speech.clearError}>Dismiss</button>
              </p>
            )}
          </div>
        </div>
      )}

      {onlineSummary && onlineFinished && (
        <div className="ev-summary">
          <div className="ev-summary-glow" aria-hidden="true" />
          <p className="ev-eyebrow">Echo Duel complete</p>
          <h2>
            {onlineSummary.winner === 'draw'
              ? 'Perfect draw!'
              : onlineSummary.winner === 'p1'
                ? `${onlineSummary.p1Name} wins!`
                : `${onlineSummary.p2Name} wins!`}
          </h2>
          <div className="ev-duel-final-scores">
            <span>{onlineSummary.p1Name}<strong>{onlineSummary.p1Score}</strong></span>
            <em>vs</em>
            <span>{onlineSummary.p2Name}<strong>{onlineSummary.p2Score}</strong></span>
          </div>
          <AxesBars axes={onlineSummary.axes} />
          <div className="ev-btn-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setMatchId(null);
                setOnlineMatch(null);
                setOnlineRole(null);
                setSummary(null);
                resultsRef.current = [];
                lastTurnKeyRef.current = '';
                onlineReportedRef.current = false;
              }}
            >
              🔁 New online room
            </button>
            <button type="button" className="btn" onClick={onOpenVault}>
              ◈ Echo Vault
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
