import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameComponentProps } from '../types';
import type { Locale, ResolveBreakdown, RunState, SanctuaryState, TierObjective, LocalizedText } from './engine/types';
import type { CascadeStep } from './engine/cascade';
import { buildCascade, stepDurationMs } from './engine/cascade';
import { storyBeatFor, type StoryBeat } from './data/lore';
import { ZODIAC_BY_ID } from './data/zodiacs';
import { spreadForTier } from './data/spreads';
import { BOSSES, pickBoss, TIER_II_HAZARD } from './data/bosses';
import {
  addRunRewards,
  canAfford,
  dewPerHour,
  harvestDew,
  litCount,
  pendingDew,
  upgradeOrrery,
  upgradeZodiac,
} from './engine/sanctuary';
import {
  applyDraft,
  createRun,
  draftOptionsFor,
  flipHandCard,
  localDateKey,
  resolveCurrentTier,
  rerollHand,
} from './engine/runManager';
import { flipPlaced, removePlaced } from './engine/placement';
import { isFullMoonPhase, seasonZodiacIdForDate } from './engine/astronomy';
import { loadSanctuary, saveSanctuary } from './storage';
import { t, ui } from './i18n';
import { SanctuaryCanvas } from './renderer/SanctuaryCanvas';
import { TarotTableView } from './components/TarotTableView';
import { DailyProphecyModal } from './components/DailyProphecyModal';
import { ZodiacUpgradeDrawer } from './components/ZodiacUpgradeDrawer';
import { GrimoireView } from './components/GrimoireView';
import { DuelView } from './components/DuelView';
import { StoryBanner } from './components/StoryBanner';
import { astralSfx, disposeAstralAudio } from './renderer/soundEngine';
import { parseMatchParams } from '@/lib/multiplayer';
import './AstralArcana.css';

type View = 'sanctuary' | 'table' | 'grimoire' | 'duel';
type GrimoireTab = 'deck' | 'howto' | 'goals' | 'features' | 'story' | 'codex';

/** Everything a finished resolve needs, held while the cascade plays out. */
interface PendingResolve {
  nextRun: RunState;
  breakdown: ResolveBreakdown;
  passed: boolean;
  steps: CascadeStep[];
  rewardDelta: { stardust: number; moonShards: number; essence: Partial<Record<import('./engine/types').ElementId, number>> };
  objectiveReward: TierObjective['reward'] | null;
  prevTier: number;
  dailyDateKey: string;
}

export default function AstralArcana(_props: GameComponentProps) {
  const [sanctuary, setSanctuary] = useState<SanctuaryState>(() => loadSanctuary());
  const [view, setView] = useState<View>(() => {
    const { matchId, mode } = parseMatchParams();
    return matchId || mode === 'online' ? 'duel' : 'sanctuary';
  });
  const [selectedZodiacId, setSelectedZodiacId] = useState<string | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [breakdown, setBreakdown] = useState<ResolveBreakdown | null>(null);
  const [resolving, setResolving] = useState(false);
  const [draftChoices, setDraftChoices] = useState<Array<{ kind: 'major' | 'omen' | 'relic'; id: string }> | null>(null);
  const [showDaily, setShowDaily] = useState(false);
  const [grimoireTab, setGrimoireTab] = useState<GrimoireTab>('deck');
  const [dewTick, setDewTick] = useState(0);
  const [shaking, setShaking] = useState(false);
  const [cascadeSteps, setCascadeSteps] = useState<CascadeStep[]>([]);
  const [cascadeIndex, setCascadeIndex] = useState(-1);
  const [spark, setSpark] = useState<LocalizedText | null>(null);
  const [storyBeat, setStoryBeat] = useState<StoryBeat | null>(null);
  const bestRef = useRef(sanctuary.bestRunScore);
  const timersRef = useRef<number[]>([]);
  const pendingRef = useRef<PendingResolve | null>(null);
  const storyQueueRef = useRef<StoryBeat[]>([]);
  const sparkTimerRef = useRef<number | null>(null);
  const returnViewRef = useRef<View>('sanctuary');
  const selectedHandUidRef = useRef<string | null>(null);

  const locale: Locale = sanctuary.locale;
  const seasonId = seasonZodiacIdForDate(new Date());
  const fullMoon = isFullMoonPhase(new Date());
  const pending = useMemo(() => pendingDew(sanctuary), [sanctuary, dewTick]);
  void dewTick;

  const persist = useCallback((next: SanctuaryState) => {
    setSanctuary(next);
    saveSanctuary(next);
  }, []);

  // Dew ticker. Dome/Moon/Tier/Deck are shown by this game's own chrome
  // (sanctuary header + table header), never reported to the hub.
  useEffect(() => {
    const id = window.setInterval(() => setDewTick((v) => v + 1), 30_000);
    return () => {
      window.clearInterval(id);
      for (const timer of timersRef.current) window.clearTimeout(timer);
      timersRef.current = [];
      if (sparkTimerRef.current) window.clearTimeout(sparkTimerRef.current);
      disposeAstralAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pushStory = useCallback((beat: StoryBeat | null) => {
    if (!beat) return;
    storyQueueRef.current.push(beat);
    setStoryBeat((current) => current ?? storyQueueRef.current.shift() ?? null);
  }, []);

  const dismissStory = useCallback(() => {
    setStoryBeat(storyQueueRef.current.shift() ?? null);
  }, []);

  const clearCascadeTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const resetCascadeState = useCallback(() => {
    clearCascadeTimers();
    pendingRef.current = null;
    setResolving(false);
    setCascadeSteps([]);
    setCascadeIndex(-1);
    storyQueueRef.current = [];
    setStoryBeat(null);
  }, [clearCascadeTimers]);

  // Cancel any pending cascade timers when navigating away from the table.
  useEffect(() => {
    if (view !== 'table') {
      clearCascadeTimers();
      pendingRef.current = null;
      setResolving(false);
    }
  }, [clearCascadeTimers, view]);

  const startRun = useCallback(() => {
    resetCascadeState();
    const fresh = createRun(sanctuary);
    setRun(fresh);
    setBreakdown(null);
    setDraftChoices(null);
    setView('table');
    astralSfx.draw();
    pushStory(storyBeatFor('run-start'));
    // Meet the opening hand once and their Codex entries unlock.
    const zodiacs = Array.from(
      new Set([...sanctuary.seenZodiacs, ...fresh.hand.map((c) => c.zodiacId).filter((v): v is string => Boolean(v))]),
    );
    const majors = Array.from(
      new Set([...sanctuary.seenMajors, ...fresh.hand.filter((c) => c.majorId).map((c) => c.majorId as string)]),
    );
    const omens = Array.from(
      new Set([...sanctuary.seenOmens, ...fresh.hand.filter((c) => c.omenId).map((c) => c.omenId as string)]),
    );
    persist({
      ...sanctuary,
      runsPlayed: sanctuary.runsPlayed + 1,
      seenZodiacs: zodiacs,
      seenMajors: majors,
      seenOmens: omens,
    });
  }, [persist, pushStory, resetCascadeState, sanctuary]);

  const showSpark = useCallback((text: LocalizedText) => {
    setSpark(text);
    if (sparkTimerRef.current) window.clearTimeout(sparkTimerRef.current);
    sparkTimerRef.current = window.setTimeout(() => setSpark(null), 2400);
  }, []);

  /** Called when the last cascade step lands: commit rewards, run and follow-up UI. */
  const finishCascade = useCallback(() => {
    clearCascadeTimers();
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;

    const { nextRun, passed, steps, rewardDelta, breakdown: result, objectiveReward, prevTier, dailyDateKey } = pending;
    setCascadeIndex(steps.length - 1);
    setSanctuary((prev) => {
      const rewarded = addRunRewards(prev, rewardDelta);
      const dailyBest =
        prev.dailyDate === dailyDateKey ? Math.max(prev.dailyBest, nextRun.totalScore) : prev.dailyBest;
      const bestRunScore = Math.max(prev.bestRunScore, nextRun.totalScore);
      if (bestRunScore > bestRef.current) bestRef.current = bestRunScore;
      const nextSanctuary = { ...rewarded, dailyBest, bestRunScore };
      saveSanctuary(nextSanctuary);
      return nextSanctuary;
    });
    setRun(nextRun);
    setResolving(false);

    if (objectiveReward) astralSfx.objectiveChime();
    if (nextRun.finished) {
      if (nextRun.won) {
        astralSfx.win();
        pushStory(storyBeatFor('win'));
      } else {
        pushStory(storyBeatFor('lose'));
      }
    } else if (passed && nextRun.tier > prevTier) {
      const extraChoice =
        nextRun.relics.includes('comet-core') && result.aspects.some((a) => a.kind === 'grandCross');
      setDraftChoices(draftOptionsFor(nextRun.seed + nextRun.tier * 131, nextRun.relics, extraChoice));
      pushStory(storyBeatFor(`tier-${nextRun.tier}` as 'tier-1' | 'tier-2' | 'tier-3'));
      if (nextRun.tier === 3) pushStory(storyBeatFor('boss', pickBoss(nextRun.seed + 3 * 7919).id));
    }
  }, [clearCascadeTimers, pushStory]);

  const handleResolve = useCallback(() => {
    if (!run || resolving || run.finished || draftChoices) return;
    const { run: nextRun, breakdown: result, passed, objectiveReward } = resolveCurrentTier(
      run,
      sanctuary,
    );

    const spread = spreadForTier(run.tier);
    const steps = buildCascade(result, spread, run.placed);

    const rewardDelta = {
      stardust: result.stardustEarned + (objectiveReward?.stardust ?? 0),
      moonShards: result.moonShardsEarned + (objectiveReward?.moonShards ?? 0),
      essence: {
        ...result.essenceEarned,
        ...Object.fromEntries(
          Object.entries(objectiveReward?.essence ?? {}).map(([el, amount]) => [
            el,
            (result.essenceEarned[el as keyof typeof result.essenceEarned] ?? 0) + (amount ?? 0),
          ]),
        ),
      },
    };

    pendingRef.current = {
      nextRun,
      breakdown: result,
      passed,
      steps,
      rewardDelta,
      objectiveReward,
      prevTier: run.tier,
      dailyDateKey: localDateKey(),
    };

    setResolving(true);
    setBreakdown(result);
    setCascadeSteps(steps);
    setCascadeIndex(-1);
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
    astralSfx.resolveGood();

    clearCascadeTimers();
    let elapsed = 0;
    steps.forEach((step, i) => {
      elapsed += stepDurationMs(step);
      const id = window.setTimeout(() => {
        setCascadeIndex(i);
        if (step.kind === 'card') astralSfx.cascadeCard(i);
        else if (step.kind === 'aspect') astralSfx.aspectBell(step.aspect.kind, i);
        else if (step.kind === 'objective') astralSfx.objectiveChime();
        if (i === steps.length - 1) finishCascade();
      }, elapsed);
      timersRef.current.push(id);
    });
  }, [clearCascadeTimers, draftChoices, finishCascade, resolving, run, sanctuary]);

  /** Fast-forward the cascade (button or click on the board while resolving). */
  const skipCascade = useCallback(() => {
    if (!pendingRef.current) return;
    clearCascadeTimers();
    finishCascade();
  }, [clearCascadeTimers, finishCascade]);

  const rerollCost = 40 + 20 * (run?.rerollsUsed ?? 0);
  const canReroll = Boolean(run && !resolving && (run.freeRerolls > 0 || sanctuary.stardust >= rerollCost));

  const handleReroll = useCallback(() => {
    if (!run || resolving) return;
    const useFree = run.freeRerolls > 0;
    const cost = useFree ? 0 : 40 + 20 * run.rerollsUsed;
    if (!useFree && sanctuary.stardust < cost) {
      astralSfx.error();
      showSpark({ en: 'Not enough Stardust to reroll.', vi: 'Không đủ Bụi Sao để đảo bài.' });
      return;
    }
    const next = rerollHand(run, useFree);
    if (!next) {
      astralSfx.error();
      return;
    }
    setRun(next);
    if (!useFree) persist({ ...sanctuary, stardust: sanctuary.stardust - cost });
    astralSfx.reroll();
    showSpark({
      en: useFree ? `Free reroll — ${next.hand.length} new cards.` : `Reroll (-${cost} ✨) — ${next.hand.length} new cards.`,
      vi: useFree ? `Reroll miễn phí — ${next.hand.length} lá mới.` : `Đảo bài (-${cost} ✨) — ${next.hand.length} lá mới.`,
    });
  }, [persist, resolving, run, sanctuary, showSpark]);

  const handleDraftPick = useCallback(
    (choice: { kind: 'major' | 'omen' | 'relic'; id: string }) => {
      if (!run) return;
      const next = applyDraft(run, choice);
      setRun(next);
      setDraftChoices(null);
      setBreakdown(null);
      astralSfx.place();
      // Meeting a Major/Omen in a run unlocks its Codex entry.
      if (choice.kind === 'major') {
        const list = Array.from(new Set([...sanctuary.seenMajors, choice.id]));
        if (list.length !== sanctuary.seenMajors.length) {
          persist({ ...sanctuary, seenMajors: list });
        }
      } else if (choice.kind === 'omen') {
        const list = Array.from(new Set([...sanctuary.seenOmens, choice.id]));
        if (list.length !== sanctuary.seenOmens.length) {
          persist({ ...sanctuary, seenOmens: list });
        }
      }
    },
    [persist, run, sanctuary],
  );

  /** Every card that reaches your hand or the table unlocks its Codex entry. */
  const handleRunChange = useCallback(
    (next: RunState) => {
      setRun(next);
      const seen = [...next.hand, ...next.placed.map((p) => p.card)];
      const zodiacs = seen.map((c) => c.zodiacId).filter((v): v is string => Boolean(v));
      const majors = seen.map((c) => c.majorId).filter((v): v is string => Boolean(v));
      const omens = seen.map((c) => c.omenId).filter((v): v is string => Boolean(v));
      const nextZ = Array.from(new Set([...sanctuary.seenZodiacs, ...zodiacs]));
      const nextM = Array.from(new Set([...sanctuary.seenMajors, ...majors]));
      const nextO = Array.from(new Set([...sanctuary.seenOmens, ...omens]));
      if (
        nextZ.length !== sanctuary.seenZodiacs.length ||
        nextM.length !== sanctuary.seenMajors.length ||
        nextO.length !== sanctuary.seenOmens.length
      ) {
        persist({ ...sanctuary, seenZodiacs: nextZ, seenMajors: nextM, seenOmens: nextO });
      }
    },
    [persist, sanctuary],
  );

  const handleHarvest = useCallback(() => {
    const { state, amount } = harvestDew(sanctuary);
    if (amount > 0) {
      persist(state);
      astralSfx.resolveGood();
    }
  }, [persist, sanctuary]);

  const handleUpgradeZodiac = useCallback(
    (id: string) => {
      const next = upgradeZodiac(sanctuary, id);
      if (!next) {
        astralSfx.error();
        return;
      }
      persist(next);
      astralSfx.win();
    },
    [persist, sanctuary],
  );

  const handleUpgradeOrrery = useCallback(() => {
    const next = upgradeOrrery(sanctuary);
    if (!next) {
      astralSfx.error();
      return;
    }
    persist(next);
    astralSfx.win();
  }, [persist, sanctuary]);

  const handleDailyDraw = useCallback(
    (zodiacOrMajorId: string) => {
      const key = localDateKey();
      const isZodiac = Boolean(ZODIAC_BY_ID[zodiacOrMajorId]);
      persist({
        ...sanctuary,
        dailyDate: key,
        dailyCardId: zodiacOrMajorId,
        dailyBlessing: isZodiac ? zodiacOrMajorId : null,
        moonShards: sanctuary.moonShards + 1,
      });
    },
    [persist, sanctuary],
  );

  const toggleLocale = useCallback(() => {
    persist({ ...sanctuary, locale: locale === 'en' ? 'vi' : 'en' });
  }, [locale, persist, sanctuary]);

  const toggleDeckZodiac = useCallback(
    (id: string) => {
      const has = sanctuary.deckZodiacs.includes(id);
      const nextList = has ? sanctuary.deckZodiacs.filter((x) => x !== id) : [...sanctuary.deckZodiacs, id];
      if (!has && 12 + nextList.length + sanctuary.deckMajors.length + sanctuary.deckOmens.length > 28) return;
      persist({ ...sanctuary, deckZodiacs: nextList });
    },
    [persist, sanctuary],
  );

  const toggleDeckMajor = useCallback(
    (id: string) => {
      const has = sanctuary.deckMajors.includes(id);
      const nextList = has ? sanctuary.deckMajors.filter((x) => x !== id) : [...sanctuary.deckMajors, id];
      if (!has && 12 + sanctuary.deckZodiacs.length + nextList.length + sanctuary.deckOmens.length > 28) return;
      persist({ ...sanctuary, deckMajors: nextList });
    },
    [persist, sanctuary],
  );

  const toggleDeckOmen = useCallback(
    (id: string) => {
      const has = sanctuary.deckOmens.includes(id);
      const nextList = has ? sanctuary.deckOmens.filter((x) => x !== id) : [...sanctuary.deckOmens, id];
      if (!has && 12 + sanctuary.deckZodiacs.length + sanctuary.deckMajors.length + nextList.length > 28) return;
      persist({ ...sanctuary, deckOmens: nextList });
    },
    [persist, sanctuary],
  );

  useEffect(() => {
    if (view !== 'table') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        returnViewRef.current = 'table';
        setGrimoireTab('howto');
        setView('grimoire');
        return;
      }
      if (e.code === 'KeyR' && run && !resolving && !run.finished && !draftChoices && run.hand.length > 0) {
        e.preventDefault();
        const targetUid =
          selectedHandUidRef.current && run.hand.some((c) => c.uid === selectedHandUidRef.current)
            ? selectedHandUidRef.current
            : run.hand[0].uid;
        const card = run.hand.find((c) => c.uid === targetUid);
        if (!card) return;
        const nextRun = flipHandCard(run, card.uid);
        const flipped = nextRun.hand.find((c) => c.uid === card.uid);
        if (flipped && flipped.face !== card.face) {
          astralSfx.flip(card.face === 'upright');
          setRun(nextRun);
        } else {
          astralSfx.error();
        }
        return;
      }
      if (e.code === 'Enter' && run && run.placed.length > 0 && !resolving && !run.finished && !draftChoices) {
        if (target?.closest('button, a, [role="button"]')) return;
        e.preventDefault();
        handleResolve();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draftChoices, handleResolve, resolving, run, view]);

  const currentSpread = run ? spreadForTier(run.tier) : spreadForTier(1);
  const tierBoss = run && run.tier === 3 ? pickBoss(run.seed + 3 * 7919) : null;
  const bossForDisplay = tierBoss ?? (run?.tier === 2 ? (BOSSES[run.seed % BOSSES.length] ?? null) : null);
  void bossForDisplay;
  void canAfford;

  const handleFlipPlaced = useCallback(
    (nodeId: number) => {
      if (!run || resolving || run.finished || draftChoices) return;
      setRun(flipPlaced(run, nodeId));
      setBreakdown(null);
    },
    [draftChoices, resolving, run],
  );

  /** Undo a mis-placed card: put it back in hand and clear any pending score. */
  const handleRemovePlaced = useCallback(
    (nodeId: number) => {
      if (!run || resolving || run.finished || draftChoices) return;
      const next = removePlaced(run, nodeId);
      if (!next) return;
      setRun(next);
      setBreakdown(null);
    },
    [draftChoices, resolving, run],
  );

  const lit = litCount(sanctuary);
  const seasonZodiac = ZODIAC_BY_ID[seasonId];

  return (
    <div className="aa-root" key={undefined}>
      <header className="aa-head">
        <span className="aa-head-title">✦ Astral Arcana</span>
        <div className="aa-resources" aria-label="Resources">
          <span title={ui(locale, 'stardust')}>✨ {sanctuary.stardust.toLocaleString()}</span>
          <span>🔥 {sanctuary.essence.fire} 🌿 {sanctuary.essence.earth} 💨 {sanctuary.essence.air} 🌊 {sanctuary.essence.water}</span>
          <span title={ui(locale, 'moonShards')}>🌙 {sanctuary.moonShards}</span>
        </div>
        <div className="aa-head-actions">
          <button type="button" className="btn aa-locale-btn" onClick={toggleLocale} aria-label="Toggle language">
            {locale === 'en' ? 'VI' : 'EN'}
          </button>
          <button type="button" className="btn" onClick={() => setShowDaily(true)}>🔮 {ui(locale, 'daily')}</button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              returnViewRef.current = view === 'table' && run && !run.finished ? 'table' : 'sanctuary';
              setGrimoireTab('deck');
              setView('grimoire');
            }}
          >
            📖 {ui(locale, 'grimoire')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              returnViewRef.current = view === 'table' && run && !run.finished ? 'table' : 'sanctuary';
              setView('duel');
            }}
          >
            ⚔️ {ui(locale, 'duel')}
          </button>
        </div>
      </header>

      {view === 'sanctuary' && (
        <>
          <div className="aa-main">
            <div className="aa-stage-panel">
              <SanctuaryCanvas
                sanctuary={sanctuary}
                selectedZodiacId={selectedZodiacId}
                onSelectZodiac={(id) => setSelectedZodiacId(id)}
                onHarvestReady={handleHarvest}
              />
            </div>
            <ZodiacUpgradeDrawer
              locale={locale}
              sanctuary={sanctuary}
              zodiacId={selectedZodiacId}
              onClose={() => setSelectedZodiacId(null)}
              onUpgradeZodiac={handleUpgradeZodiac}
              onUpgradeOrrery={handleUpgradeOrrery}
            />
          </div>
          <div className="aa-sanctuary-foot">
            <div>
              <strong>{lit}/12</strong> <span className="aa-muted">{locale === 'vi' ? 'cung đã thắp sáng' : 'signs lit'}</span>
              <span className="aa-muted"> · {seasonZodiac ? `${seasonZodiac.glyph} ${locale === 'vi' ? seasonZodiac.nameVi : seasonZodiac.nameEn}` : ''} {ui(locale, 'seasonCrown')}</span>
              {fullMoon && <span className="aa-muted"> · 🌕 {ui(locale, 'fullMoon')}</span>}
              <span className="aa-muted"> · {locale === 'vi' ? 'Sương' : 'Dew'}: +{dewPerHour(sanctuary)}/h</span>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={handleHarvest} disabled={pending <= 0}>
                ✦ {ui(locale, 'harvest')} (+{pending})
              </button>
              {run && !run.finished && (
                <button type="button" className="btn" onClick={() => setView('table')}>
                  ▶ {locale === 'vi' ? 'Tiếp tục ván' : 'Resume Run'}
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={startRun}>
                🃏 {ui(locale, 'play')}
              </button>
            </div>
          </div>
        </>
      )}

      {view === 'table' && run && (
        <div
          className={`aa-play ${shaking ? 'aa-shake' : ''}`}
          onAnimationEnd={() => setShaking(false)}
        >
          <TarotTableView
            run={run}
            sanctuary={sanctuary}
            locale={locale}
            spread={currentSpread}
            bossName={
              run.tier === 3 && tierBoss
                ? t(locale, tierBoss.name)
                : run.tier === 2
                  ? t(locale, TIER_II_HAZARD.name)
                  : null
            }
            bossDescription={
              run.tier === 3 && tierBoss
                ? t(locale, tierBoss.description)
                : run.tier === 2
                  ? t(locale, TIER_II_HAZARD.description)
                  : null
            }
            resolving={resolving}
            breakdown={breakdown}
            cascadeSteps={cascadeSteps}
            cascadeIndex={cascadeIndex}
            spark={spark}
            draftChoices={run.finished ? null : draftChoices}
            finished={run.finished ? { won: run.won, score: run.totalScore } : null}
            onSpark={showSpark}
            onDraftPick={handleDraftPick}
            onBackToSanctuary={() => {
              resetCascadeState();
              setView('sanctuary');
              setRun(null);
              setBreakdown(null);
              setDraftChoices(null);
            }}
            onNewRun={startRun}
            onOpenHelp={() => {
              returnViewRef.current = 'table';
              setGrimoireTab('howto');
              setView('grimoire');
            }}
            onSelectedUidChange={(uid) => {
              selectedHandUidRef.current = uid;
            }}
            onSkip={skipCascade}
            onReroll={handleReroll}
            rerollCost={rerollCost}
            canReroll={canReroll}
            onRunChange={handleRunChange}
            onResolve={handleResolve}
            onFlipPlaced={handleFlipPlaced}
            onRemovePlaced={handleRemovePlaced}
          />

          <StoryBanner beat={storyBeat} locale={locale} onDismiss={dismissStory} />
        </div>
      )}

      {view === 'table' && !run && (
        <div className="aa-draft">
          <p>{locale === 'vi' ? 'Chưa có ván nào đang mở.' : 'No active spread.'}</p>
          <button type="button" className="btn btn-primary" onClick={startRun}>{ui(locale, 'play')}</button>
        </div>
      )}

      {view === 'grimoire' && (
        <GrimoireView
          key={grimoireTab}
          locale={locale}
          sanctuary={sanctuary}
          initialTab={grimoireTab}
          onToggleZodiac={toggleDeckZodiac}
          onToggleMajor={toggleDeckMajor}
          onToggleOmen={toggleDeckOmen}
          onBack={() => setView(returnViewRef.current === 'table' && run && !run.finished ? 'table' : 'sanctuary')}
        />
      )}

      {view === 'duel' && (
        <DuelView
          locale={locale}
          sanctuary={sanctuary}
          onBack={() => setView(returnViewRef.current === 'table' && run && !run.finished ? 'table' : 'sanctuary')}
        />
      )}

      <DailyProphecyModal
        open={showDaily}
        locale={locale}
        sanctuary={sanctuary}
        onClose={() => setShowDaily(false)}
        onDraw={handleDailyDraw}
      />
    </div>
  );
}
