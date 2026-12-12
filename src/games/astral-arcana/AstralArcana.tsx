import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameComponentProps } from '../types';
import type { Locale, ResolveBreakdown, RunState, SanctuaryState } from './engine/types';
import { ELEMENT_META, ZODIAC_BY_ID } from './data/zodiacs';
import { spreadForTier } from './data/spreads';
import { BOSSES, pickBoss, TIER_II_HAZARD } from './data/bosses';
import {
  addRunRewards,
  dewPerHour,
  harvestDew,
  litCount,
  pendingDew,
  totalDomeLevel,
  upgradeOrrery,
  upgradeZodiac,
} from './engine/sanctuary';
import {
  applyDraft,
  createRun,
  draftOptionsFor,
  flipPlacedCard,
  resolveCurrentTier,
} from './engine/runManager';
import { isFullMoonPhase, moonIllumination, seasonZodiacIdForDate } from './engine/astronomy';
import { loadSanctuary, saveSanctuary } from './storage';
import { t, ui } from './i18n';
import { SanctuaryCanvas } from './renderer/SanctuaryCanvas';
import { TarotTableView } from './components/TarotTableView';
import { DailyProphecyModal } from './components/DailyProphecyModal';
import { ZodiacUpgradeDrawer } from './components/ZodiacUpgradeDrawer';
import { GrimoireView } from './components/GrimoireView';
import { DuelView } from './components/DuelView';
import { astralSfx, disposeAstralAudio } from './renderer/soundEngine';
import { MAJOR_BY_ID, OMEN_BY_ID, RELIC_BY_ID } from './data/majorArcana';
import './AstralArcana.css';

type View = 'sanctuary' | 'table' | 'grimoire' | 'duel';

export default function AstralArcana({ onScoreChange, onHighScoreChange, onExtraStatsChange }: GameComponentProps) {
  const [sanctuary, setSanctuary] = useState<SanctuaryState>(() => loadSanctuary());
  const [view, setView] = useState<View>('sanctuary');
  const [selectedZodiacId, setSelectedZodiacId] = useState<string | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [breakdown, setBreakdown] = useState<ResolveBreakdown | null>(null);
  const [resolving, setResolving] = useState(false);
  const [draftChoices, setDraftChoices] = useState<Array<{ kind: 'major' | 'omen' | 'relic'; id: string }> | null>(null);
  const [showDaily, setShowDaily] = useState(false);
  const [dewTick, setDewTick] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const bestRef = useRef(sanctuary.bestRunScore);

  const locale: Locale = sanctuary.locale;
  const seasonId = seasonZodiacIdForDate(new Date());
  const fullMoon = isFullMoonPhase(new Date());
  const pending = useMemo(() => pendingDew(sanctuary), [sanctuary, dewTick]);
  void dewTick;

  const persist = useCallback((next: SanctuaryState) => {
    setSanctuary(next);
    saveSanctuary(next);
  }, []);

  // Initial score reporting + dew ticker
  useEffect(() => {
    onScoreChange?.(totalDomeLevel(sanctuary));
    onExtraStatsChange?.([
      { label: 'Dome', value: `${litCount(sanctuary)}/12 · Lv ${totalDomeLevel(sanctuary)}` },
      { label: 'Moon', value: `${Math.round(moonIllumination(new Date()) * 100)}%` },
    ]);
    const id = window.setInterval(() => setDewTick((v) => v + 1), 30_000);
    return () => {
      window.clearInterval(id);
      disposeAstralAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (view === 'table' && run) {
      onScoreChange?.(run.totalScore);
      const spread = spreadForTier(run.tier);
      onExtraStatsChange?.([
        { label: 'Tier', value: `${run.tier} · ${run.tierScore}/${spread.goal}` },
        { label: 'Deck', value: String(run.deck.length + run.hand.length) },
      ]);
    } else if (view === 'sanctuary') {
      onScoreChange?.(totalDomeLevel(sanctuary));
    }
  }, [view, run, sanctuary, onScoreChange, onExtraStatsChange]);

  const startRun = useCallback(() => {
    const fresh = createRun(sanctuary);
    setRun(fresh);
    setBreakdown(null);
    setDraftChoices(null);
    setView('table');
    astralSfx.draw();
    const next = { ...sanctuary, runsPlayed: sanctuary.runsPlayed + 1 };
    persist(next);
  }, [persist, sanctuary]);

  const handleResolve = useCallback(() => {
    if (!run || resolving) return;
    setResolving(true);
    astralSfx.resolveGood();
    const { run: nextRun, breakdown: result, passed } = resolveCurrentTier(run, sanctuary);
    setBreakdown(result);

    const hasBigAspect = result.aspects.some((a) => a.multiplier >= 3);
    if (hasBigAspect) {
      setShakeKey((k) => k + 1);
      astralSfx.eclipse();
    } else {
      result.aspects.forEach((_, i) => window.setTimeout(() => astralSfx.comboStep(i), i * 160));
    }

    const rewarded = addRunRewards(sanctuary, {
      stardust: result.stardustEarned,
      moonShards: result.moonShardsEarned,
      essence: result.essenceEarned,
    });
    const isDailyDay = sanctuary.dailyDate === new Date().toISOString().slice(0, 10);
    const dailyBest = isDailyDay ? Math.max(sanctuary.dailyBest, nextRun.totalScore) : sanctuary.dailyBest;
    const bestRunScore = Math.max(sanctuary.bestRunScore, nextRun.totalScore);
    if (bestRunScore > bestRef.current) {
      bestRef.current = bestRunScore;
      onHighScoreChange?.(bestRunScore);
    }
    persist({ ...rewarded, dailyBest, bestRunScore });

    window.setTimeout(() => {
      setResolving(false);
      setRun(nextRun);
      onScoreChange?.(nextRun.totalScore);
      if (nextRun.finished) {
        if (nextRun.won) astralSfx.win();
        setBreakdown(result);
      } else if (passed && nextRun.tier > run.tier) {
        setDraftChoices(draftOptionsFor(nextRun.seed + nextRun.tier * 131));
        setBreakdown(result);
      } else {
        setBreakdown(result);
      }
    }, 450);
  }, [onHighScoreChange, onScoreChange, persist, resolving, run, sanctuary]);

  const handleDraftPick = useCallback(
    (choice: { kind: 'major' | 'omen' | 'relic'; id: string }) => {
      if (!run) return;
      const next = applyDraft(run, choice);
      setRun(next);
      setDraftChoices(null);
      setBreakdown(null);
      astralSfx.place();
    },
    [run],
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
      const today = new Date();
      const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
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
      if (nextList.length + sanctuary.deckMajors.length + sanctuary.deckOmens.length + 12 > 28 && !has) return;
      persist({ ...sanctuary, deckZodiacs: nextList });
    },
    [persist, sanctuary],
  );

  const toggleDeckMajor = useCallback(
    (id: string) => {
      const has = sanctuary.deckMajors.includes(id);
      const nextList = has ? sanctuary.deckMajors.filter((x) => x !== id) : [...sanctuary.deckMajors, id];
      if (12 + nextList.length + sanctuary.deckOmens.length > 28) return;
      persist({ ...sanctuary, deckMajors: nextList });
    },
    [persist, sanctuary],
  );

  const toggleDeckOmen = useCallback(
    (id: string) => {
      const has = sanctuary.deckOmens.includes(id);
      const nextList = has ? sanctuary.deckOmens.filter((x) => x !== id) : [...sanctuary.deckOmens, id];
      if (12 + sanctuary.deckMajors.length + nextList.length > 28) return;
      persist({ ...sanctuary, deckOmens: nextList });
    },
    [persist, sanctuary],
  );

  useEffect(() => {
    if (view !== 'table') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.code === 'KeyR' && run && run.hand.length > 0) {
        e.preventDefault();
        const first = run.hand[0];
        if (first) {
          astralSfx.flip(first.face === 'upright');
          setRun({
            ...run,
            hand: run.hand.map((c) => (c.uid === first.uid ? { ...c, face: c.face === 'upright' ? 'reversed' : 'upright' } : c)),
          });
        }
      }
      if (e.code === 'Enter' && run && run.placed.length > 0 && !resolving) {
        e.preventDefault();
        handleResolve();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleResolve, resolving, run, view]);

  const currentSpread = run ? spreadForTier(run.tier) : spreadForTier(1);
  const tierBoss = run && run.tier === 3 ? pickBoss(run.seed + 3 * 7919) : null;
  const bossForDisplay = tierBoss ?? (run?.tier === 2 ? (BOSSES[run.seed % BOSSES.length] ?? null) : null);
  void bossForDisplay;

  const handleFlipPlaced = useCallback(
    (nodeId: number) => {
      if (!run) return;
      setRun(flipPlacedCard(run, nodeId));
      setBreakdown(null);
    },
    [run],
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
          <button type="button" className="btn" onClick={() => setView('grimoire')}>📖 {ui(locale, 'grimoire')}</button>
          <button type="button" className="btn btn-primary" onClick={() => setView('duel')}>⚔️ {ui(locale, 'duel')}</button>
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
              <button type="button" className="btn btn-primary" onClick={startRun}>
                🃏 {ui(locale, 'play')}
              </button>
            </div>
          </div>
        </>
      )}

      {view === 'table' && run && (
        <div key={shakeKey} className={shakeKey > 0 ? 'aa-shake' : undefined} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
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
            onRunChange={setRun}
            onResolve={handleResolve}
            onFlipPlaced={handleFlipPlaced}
          />

          {draftChoices && !run.finished && (
            <div className="aa-draft" role="dialog" aria-label={ui(locale, 'chooseDraft')}>
              <strong>{ui(locale, 'chooseDraft')}</strong>
              <div className="aa-draft-row">
                {draftChoices.map((choice) => {
                  const label =
                    choice.kind === 'major'
                      ? `${MAJOR_BY_ID[choice.id]?.glyph ?? '✦'} ${locale === 'vi' ? MAJOR_BY_ID[choice.id]?.nameVi : MAJOR_BY_ID[choice.id]?.nameEn}`
                      : choice.kind === 'omen'
                        ? `${OMEN_BY_ID[choice.id]?.glyph ?? '✦'} ${locale === 'vi' ? OMEN_BY_ID[choice.id]?.nameVi : OMEN_BY_ID[choice.id]?.nameEn}`
                        : `${RELIC_BY_ID[choice.id]?.glyph ?? '🏺'} ${locale === 'vi' ? RELIC_BY_ID[choice.id]?.nameVi : RELIC_BY_ID[choice.id]?.nameEn}`;
                  const desc =
                    choice.kind === 'major'
                      ? t(locale, MAJOR_BY_ID[choice.id]?.effect ?? { en: '', vi: '' })
                      : choice.kind === 'omen'
                        ? t(locale, OMEN_BY_ID[choice.id]?.effect ?? { en: '', vi: '' })
                        : t(locale, RELIC_BY_ID[choice.id]?.description ?? { en: '', vi: '' });
                  return (
                    <button key={`${choice.kind}-${choice.id}`} type="button" className="aa-draft-choice" onClick={() => handleDraftPick(choice)}>
                      <strong>{label}</strong>
                      <span className="aa-muted small">{desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {run.finished && (
            <div className="aa-draft" role="status">
              <strong>
                {run.won
                  ? `${ui(locale, 'passed')} ✨ ${run.totalScore.toLocaleString()}`
                  : `${ui(locale, 'failed')} ✨ ${run.totalScore.toLocaleString()}`}
              </strong>
              <p className="aa-muted">
                {locale === 'vi'
                  ? 'Tinh hoa đã bay về Vòm Trời. Nâng cấp một cung rồi trải ván mới nhé.'
                  : 'Essence has flowed back to your Dome. Upgrade a sign, then deal a new spread.'}
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn" onClick={() => { setView('sanctuary'); setRun(null); setBreakdown(null); }}>
                  {ui(locale, 'backToSanctuary')}
                </button>
                <button type="button" className="btn btn-primary" onClick={startRun}>
                  {ui(locale, 'newRun')}
                </button>
              </div>
            </div>
          )}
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
          locale={locale}
          sanctuary={sanctuary}
          onToggleZodiac={toggleDeckZodiac}
          onToggleMajor={toggleDeckMajor}
          onToggleOmen={toggleDeckOmen}
          onBack={() => setView('sanctuary')}
        />
      )}

      {view === 'duel' && <DuelView locale={locale} sanctuary={sanctuary} onBack={() => setView('sanctuary')} />}

      <p className="aa-muted" style={{ textAlign: 'center', margin: 0 }}>
        {ELEMENT_META.fire.glyph} {locale === 'vi' ? 'Hỏa' : 'Fire'} · {ELEMENT_META.earth.glyph} {locale === 'vi' ? 'Thổ' : 'Earth'} · {ELEMENT_META.air.glyph} {locale === 'vi' ? 'Khí' : 'Air'} · {ELEMENT_META.water.glyph}
        {locale === 'vi' ? 'Thủy' : 'Water'} — {locale === 'vi' ? 'Tam Hợp ×3 · Nguyệt Thực ×4 · Đại Thập Tự ×2.5' : 'Trine ×3 · Eclipse ×4 · Grand Cross ×2.5'}
      </p>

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
