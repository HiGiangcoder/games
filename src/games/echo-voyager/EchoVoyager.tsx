import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '../types';
import type {
  AxisScores,
  CefrLevel,
  GameMode,
  LoungeState,
  ScoringMode,
  SubtitleMode,
  VoiceAccent,
} from './engine/types';
import { CITY_FREQUENCIES, LOUNGE_UPGRADES, canUnlockCity, getCity, getUpgrade } from './data/cities';
import { getIdiomOfDay } from './data/phrases';
import {
  addTrust as applyTrust,
  addVaultWord as addVaultEntry,
  buyUpgrade as purchaseUpgrade,
  clearVaultWordSuccess as clearVaultEntry,
  completeVaultClear as applyVaultBonus,
  completeWarmup as applyDailyWarmup,
  currentAxes,
  echoStorage,
  getHighScore,
  loadLounge,
  localDateKey,
  previousAxes,
  recentAxes,
  recordSession,
  removeVaultWord as removeVaultEntry,
  resetLounge as resetLoungeState,
  saveHighScore,
  saveLounge,
  type SessionInput,
  setAccent as withAccent,
  setCity as tuneCity,
  setLevel as withLevel,
  setScoring as withScoring,
  setSubtitle as withSubtitle,
  unlockCity as unlockCityFrequency,
} from './storage';
import { EchoShadowView, type ShadowSummary } from './components/EchoShadowView';
import { DialogueView, type DialogueSummary } from './components/DialogueView';
import { SpeedSignalView, type SpeedSummary } from './components/SpeedSignalView';
import { DuelVoiceView, type DuelSummary } from './components/DuelVoiceView';
import { EchoVaultDrawer } from './components/EchoVaultDrawer';
import { DailyWarmup } from './components/DailyWarmup';
import { SkyLoungeCanvas } from './renderer/SkyLoungeCanvas';
import { playRadioTune, playStreakChord, playUiClick, disposeAudioEngine } from './renderer/soundEngine';
import { disposeTts, warmUpVoices } from './engine/tts';
import { releaseAllVoiceAudio } from './engine/audioBus';
import { parseMatchParams } from '@/lib/multiplayer';
import './EchoVoyager.css';

const TABS: Array<{ id: GameMode; label: string; icon: string; hint: string }> = [
  { id: 'lounge', label: 'Lounge', icon: '🏙', hint: 'Home, cities & upgrades' },
  { id: 'shadow', label: 'Echo', icon: '🎧', hint: 'Shadow rhythm & pronunciation' },
  { id: 'dialogue', label: 'Dialogue', icon: '💬', hint: 'Branching roleplay episodes' },
  { id: 'speed', label: 'Speed', icon: '⚡', hint: '60-second reflex signals' },
  { id: 'duel', label: '1v1', icon: '⚔️', hint: 'Echo Duel & Co-op Studio' },
];

const RADAR_AXES: Array<{ key: keyof AxisScores; label: string; color: string }> = [
  { key: 'accuracy', label: 'Accuracy', color: '#34d399' },
  { key: 'fluency', label: 'Fluency', color: '#7dd3fc' },
  { key: 'pace', label: 'Pace', color: '#fcd34d' },
  { key: 'confidence', label: 'Confidence', color: '#a78bfa' },
];

interface SessionExtras {
  label?: string;
  trustCharacter?: string;
  trustAmount?: number;
  logLine?: string;
}

function radarPoint(value: number, index: number, radius: number, cx: number, cy: number): { x: number; y: number } {
  const angle = (-90 + index * 90) * (Math.PI / 180);
  const distance = (Math.max(0, Math.min(100, value)) / 100) * radius;
  return { x: cx + Math.cos(angle) * distance, y: cy + Math.sin(angle) * distance };
}

export default function EchoVoyager(_props: GameComponentProps) {
  const [lounge, setLounge] = useState<LoungeState>(() => loadLounge());
  const loungeRef = useRef(lounge);
  const [tab, setTab] = useState<GameMode>(() => {
    const { matchId, mode } = parseMatchParams();
    return matchId || mode === 'online' ? 'duel' : 'lounge';
  });
  const [vaultOpen, setVaultOpen] = useState(false);
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [mobileTuningOpen, setMobileTuningOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [, setScore] = useState(0);
  const [best, setBest] = useState(() => getHighScore());
  const [sessionSeed] = useState(() => Date.now());
  const bestRef = useRef(best);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    loungeRef.current = lounge;
    saveLounge(lounge);
  }, [lounge]);

  useEffect(() => {
    warmUpVoices();
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      disposeTts();
      disposeAudioEngine();
      releaseAllVoiceAudio();
    };
  }, []);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4400);
  }, []);

  const updateLounge = useCallback((updater: (state: LoungeState) => LoungeState) => {
    const next = updater(loungeRef.current);
    if (next === loungeRef.current) return;
    loungeRef.current = next;
    setLounge(next);
  }, []);

  // The game owns its numbers: resonance is already shown in the lounge, and
  // the best session is persisted here — nothing is reported to the hub.
  const reportScore = useCallback((nextScore: number) => {
    const rounded = Math.max(0, Math.round(nextScore));
    setScore(rounded);
    if (rounded > bestRef.current) {
      bestRef.current = rounded;
      setBest(rounded);
      saveHighScore(rounded);
    }
  }, []);

  const applySession = useCallback(
    (input: SessionInput, extras: SessionExtras = {}) => {
      let base = loungeRef.current;
      if (extras.trustCharacter) {
        base = applyTrust(base, extras.trustCharacter, extras.trustAmount ?? 1, extras.logLine);
      } else if (extras.logLine) {
        base = { ...base, logbook: [...base.logbook, extras.logLine].slice(-80) };
      }
      const { state, reward } = recordSession(base, input);
      loungeRef.current = state;
      setLounge(state);
      const bits = [`+${reward.resonance} ♪ Resonance`];
      if (reward.signal > 0) bits.push(`+${reward.signal} ◈ Signal`);
      if (reward.shieldEarned) bits.push('🛡 Streak shield earned');
      if (reward.antennaBonus) bits.push('📡 Antenna boost');
      showToast(`${extras.label ?? 'Session'} complete · ${bits.join(' · ')}`);
    },
    [showToast],
  );

  const handleShadowComplete = useCallback(
    (summary: ShadowSummary) => {
      applySession(
        { axes: summary.axes, resonance: summary.resonance, combo: summary.combo },
        { label: 'Echo Shadow' },
      );
      reportScore(summary.resonance);
    },
    [applySession, reportScore],
  );

  const handleDialogueComplete = useCallback(
    (summary: DialogueSummary) => {
      applySession(
        {
          axes: summary.axes,
          resonance: summary.resonance,
          bonus: Math.min(18, summary.trust * 3),
        },
        {
          label: `Episode with ${summary.character}`,
          trustCharacter: summary.character,
          trustAmount: Math.min(3, Math.max(1, summary.trust)),
          logLine: summary.logLine,
        },
      );
      reportScore(summary.resonance);
    },
    [applySession, reportScore],
  );

  const handleSpeedComplete = useCallback(
    (summary: SpeedSummary) => {
      applySession(
        {
          axes: summary.axes,
          resonance: summary.resonance,
          combo: summary.combo,
          bonus: Math.min(24, Math.round(summary.score / 35)),
        },
        { label: 'Speed Signal' },
      );
      reportScore(summary.score);
    },
    [applySession, reportScore],
  );

  const handleDuelComplete = useCallback(
    (summary: DuelSummary) => {
      applySession(
        { axes: summary.axes, resonance: summary.resonance, bonus: summary.mode === 'duel' ? 12 : 8 },
        {
          label: summary.mode === 'coop' ? 'Co-op studio' : 'Echo Duel',
          logLine:
            summary.mode === 'duel'
              ? `Duel: ${summary.p1Name} ${summary.p1Score} — ${summary.p2Score} ${summary.p2Name}.`
              : `Co-op studio: ${summary.p1Name} & ${summary.p2Name}.`,
        },
      );
      reportScore(summary.resonance);
    },
    [applySession, reportScore],
  );

  const handleAddVaultWord = useCallback(
    (word: string, ipa?: string) => {
      updateLounge((state) => addVaultEntry(state, word, ipa));
    },
    [updateLounge],
  );

  const handleWordCleared = useCallback(
    (word: string) => {
      updateLounge((state) => clearVaultEntry(state, word));
    },
    [updateLounge],
  );

  const handleRemoveVaultWord = useCallback(
    (word: string) => {
      updateLounge((state) => removeVaultEntry(state, word));
    },
    [updateLounge],
  );

  const handleVaultSessionComplete = useCallback(() => {
    const before = loungeRef.current;
    const next = applyVaultBonus(before);
    loungeRef.current = next;
    setLounge(next);
    if (next.resonance > before.resonance) showToast('Echo Vault cleared · +12 ♪ Resonance');
  }, [showToast]);

  const handleWarmupComplete = useCallback(
    (idiomId: string) => {
      const before = loungeRef.current;
      const next = applyDailyWarmup(before, idiomId);
      loungeRef.current = next;
      setLounge(next);
      const gained = next.resonance - before.resonance;
      showToast(
        gained > 0
          ? `Daily warmup complete · +${gained} ♪ Resonance`
          : 'Daily warmup practiced · tomorrow’s bonus awaits',
      );
      playStreakChord(2);
    },
    [showToast],
  );

  const handleUnlockCity = useCallback(
    (cityId: string) => {
      const before = loungeRef.current;
      const next = unlockCityFrequency(before, cityId);
      if (next === before) {
        const city = getCity(cityId);
        showToast(`Need ${city.costResonance} ♪ and ${city.costSignal} ◈ to tune ${city.name}.`);
        return;
      }
      loungeRef.current = next;
      setLounge(next);
      playRadioTune();
      const city = getCity(cityId);
      showToast(`Tuning ${city.freq} · welcome to ${city.name}`);
    },
    [showToast],
  );

  const handleTuneCity = useCallback(
    (cityId: string) => {
      const next = tuneCity(loungeRef.current, cityId);
      if (next === loungeRef.current) return;
      loungeRef.current = next;
      setLounge(next);
      playRadioTune();
      const city = getCity(cityId);
      showToast(`Now broadcasting from ${city.name} ${city.freq}`);
    },
    [showToast],
  );

  const handleBuyUpgrade = useCallback(
    (upgradeId: string) => {
      const upgrade = getUpgrade(upgradeId);
      if (!upgrade) return;
      const before = loungeRef.current;
      const next = purchaseUpgrade(before, upgradeId);
      if (next === before) {
        showToast(`Need ${upgrade.costResonance} ♪ and ${upgrade.costSignal} ◈ for ${upgrade.name}.`);
        return;
      }
      loungeRef.current = next;
      setLounge(next);
      playStreakChord(2);
      showToast(`${upgrade.icon} ${upgrade.name} added to your Sky Lounge`);
    },
    [showToast],
  );

  const handleReset = useCallback(() => {
    const confirmed = window.confirm(
      'Reset the entire Sky Lounge? Cities, upgrades, vault, streak and history will be cleared.',
    );
    if (!confirmed) return;
    const fresh = resetLoungeState();
    echoStorage.remove('high-score');
    bestRef.current = 0;
    setBest(0);
    loungeRef.current = fresh;
    setLounge(fresh);
    setScore(0);
    showToast('Sky Lounge reset. A fresh constellation awaits.');
  }, [showToast]);

  const selectTab = (next: GameMode) => {
    if (tab === next) return;
    playUiClick();
    setTab(next);
    if (next === 'lounge') {
      setScore(0);
    }
  };

  const city = getCity(lounge.cityId);
  const axes = currentAxes(lounge);
  const previous = previousAxes(lounge);
  const history = recentAxes(lounge, 14);
  const idiom = getIdiomOfDay(new Date());
  const unlockedCities = lounge.citiesUnlocked.length;
  const listedTrust = Object.entries(lounge.trust).filter((entry) => entry[1] > 0);
  const logLines = lounge.logbook.slice(-6).reverse();

  const radarSize = 220;
  const center = radarSize / 2;
  const radarRadius = 78;
  const currentPolygon = RADAR_AXES.map((axis, index) => {
    const point = radarPoint(axes[axis.key], index, radarRadius, center, center);
    return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }).join(' ');
  const previousPolygon = RADAR_AXES.map((axis, index) => {
    const point = radarPoint(previous[axis.key], index, radarRadius, center, center);
    return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }).join(' ');

  const isToday = lounge.daily.date === localDateKey();
  const modalOpen = vaultOpen || warmupOpen;

  return (
    <div className="ev-root">
      <aside className="ev-sidebar">
        <div className="ev-brand">
          <span className="ev-brand-mark" aria-hidden="true">📡</span>
          <div>
            <strong>Echo Voyager</strong>
            <em>Midnight speaking lounge</em>
          </div>
        </div>

        <nav className="ev-tabs" aria-label="Echo Voyager modes">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ev-tab ${tab === item.id ? 'is-active' : ''}`.trim()}
              onClick={() => selectTab(item.id)}
              title={item.hint}
            >
              <span aria-hidden="true">{item.icon}</span>
              <strong>{item.label}</strong>
            </button>
          ))}
        </nav>

        <details className="ev-settings" open>
          <summary>🎛 Tuning</summary>
          <div className="ev-field">
            <span className="ev-field-label">Level</span>
            <div className="ev-pill-row">
              {(['A2', 'B1', 'B2', 'C1'] as CefrLevel[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  className={`ev-pill ${lounge.level === level ? 'is-active' : ''}`.trim()}
                  onClick={() => updateLounge((state) => withLevel(state, level))}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>
          <div className="ev-field">
            <span className="ev-field-label">Voice</span>
            <div className="ev-pill-row">
              {(['US', 'UK', 'AU'] as VoiceAccent[]).map((accent) => (
                <button
                  key={accent}
                  type="button"
                  className={`ev-pill ${lounge.accent === accent ? 'is-active' : ''}`.trim()}
                  onClick={() => updateLounge((state) => withAccent(state, accent))}
                >
                  {accent}
                </button>
              ))}
            </div>
          </div>
          <div className="ev-field">
            <span className="ev-field-label">Subtitles</span>
            <div className="ev-pill-row">
              {([
                ['full', 'Full'],
                ['keywords', 'Key'],
                ['blind', 'Blind'],
              ] as Array<[SubtitleMode, string]>).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`ev-pill ${lounge.subtitle === value ? 'is-active' : ''}`.trim()}
                  onClick={() => updateLounge((state) => withSubtitle(state, value))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="ev-field">
            <span className="ev-field-label">Scoring</span>
            <div className="ev-pill-row">
              {([
                ['encouraging', 'Encouraging'],
                ['strict', 'Strict'],
              ] as Array<[ScoringMode, string]>).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`ev-pill ${lounge.scoring === value ? 'is-active' : ''}`.trim()}
                  onClick={() => updateLounge((state) => withScoring(state, value))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </details>

        <section className="ev-side-axes" aria-label="Voice constellation summary">
          {RADAR_AXES.map((axis) => (
            <span className="ev-side-axis" key={axis.key}>
              <em>{axis.label}</em>
              <span className="ev-side-axis-track">
                <i style={{ width: `${axes[axis.key]}%`, background: axis.color }} />
              </span>
              <strong style={{ color: axis.color }}>{axes[axis.key]}</strong>
            </span>
          ))}
        </section>

        <div className="ev-side-actions">
          <button type="button" className="ev-side-action" onClick={() => setVaultOpen(true)}>
            <span>◈ Echo Vault</span>
            <strong>{lounge.vault.length}</strong>
          </button>
          <button type="button" className="ev-side-action" onClick={() => selectTab('lounge')}>
            <span>🏙 Sky Lounge</span>
            <strong>{unlockedCities}/8</strong>
          </button>
        </div>

        <button type="button" className="ev-reset-link" onClick={handleReset}>
          Reset lounge progress
        </button>
      </aside>

      <main className="ev-main">
        <header className="ev-topbar">
          <div className="ev-onair">
            <span className="ev-onair-dot" aria-hidden="true" />
            <strong>{city.name}</strong>
            <em>{city.freq}</em>
            <span className="ev-topbar-divider" aria-hidden="true">·</span>
            <span>{lounge.level}</span>
            <span className="ev-topbar-divider" aria-hidden="true">·</span>
            <span>🎙 {lounge.accent}</span>
          </div>
          <div className="ev-topbar-stats">
            <button
              type="button"
              className="ev-mobile-tuning-btn"
              onClick={() => setMobileTuningOpen((open) => !open)}
              aria-expanded={mobileTuningOpen}
            >
              🎛 {lounge.level} · {lounge.accent}
            </button>
            <span title="Resonance">♪ {lounge.resonance}</span>
            <span title="Signal crystals">◈ {lounge.signal}</span>
            <span title="Practice streak">🔥 {lounge.streak}</span>
            {lounge.streakShields > 0 && <span title="Streak shields">🛡 {lounge.streakShields}</span>}
          </div>
        </header>

        {mobileTuningOpen && (
          <div className="ev-mobile-tuning-panel">
            <div className="ev-field">
              <span className="ev-field-label">Level</span>
              <div className="ev-pill-row">
                {(['A2', 'B1', 'B2', 'C1'] as CefrLevel[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={`ev-pill ${lounge.level === level ? 'is-active' : ''}`.trim()}
                    onClick={() => updateLounge((state) => withLevel(state, level))}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
            <div className="ev-field">
              <span className="ev-field-label">Voice</span>
              <div className="ev-pill-row">
                {(['US', 'UK', 'AU'] as VoiceAccent[]).map((accent) => (
                  <button
                    key={accent}
                    type="button"
                    className={`ev-pill ${lounge.accent === accent ? 'is-active' : ''}`.trim()}
                    onClick={() => updateLounge((state) => withAccent(state, accent))}
                  >
                    {accent}
                  </button>
                ))}
              </div>
            </div>
            <div className="ev-field">
              <span className="ev-field-label">Subtitles</span>
              <div className="ev-pill-row">
                {([
                  ['full', 'Full'],
                  ['keywords', 'Key'],
                  ['blind', 'Blind'],
                ] as Array<[SubtitleMode, string]>).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`ev-pill ${lounge.subtitle === value ? 'is-active' : ''}`.trim()}
                    onClick={() => updateLounge((state) => withSubtitle(state, value))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ev-field">
              <span className="ev-field-label">Scoring</span>
              <div className="ev-pill-row">
                {([
                  ['encouraging', 'Encouraging'],
                  ['strict', 'Strict'],
                ] as Array<[ScoringMode, string]>).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`ev-pill ${lounge.scoring === value ? 'is-active' : ''}`.trim()}
                    onClick={() => updateLounge((state) => withScoring(state, value))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'lounge' && (
          <div className="ev-lounge">
            <section className="ev-hero">
              <SkyLoungeCanvas
                upgrades={lounge.upgrades}
                tint={city.tint}
                resonance={lounge.resonance}
                streak={lounge.streak}
              />
              <div className="ev-hero-copy">
                <p className="ev-eyebrow">{city.icon} {city.name} · {city.freq} · {lounge.level}</p>
                <h1>Midnight Sky Lounge</h1>
                <p className="ev-hero-tagline">{city.tagline}</p>
                <div className="ev-hero-actions">
                  <button type="button" className="ev-mode-card" onClick={() => selectTab('shadow')}>
                    <span aria-hidden="true">🎧</span>
                    <strong>Echo Shadow</strong>
                    <em>Rhythm & shadowing</em>
                  </button>
                  <button type="button" className="ev-mode-card" onClick={() => selectTab('dialogue')}>
                    <span aria-hidden="true">💬</span>
                    <strong>Dialogue</strong>
                    <em>Branching roleplay</em>
                  </button>
                  <button type="button" className="ev-mode-card" onClick={() => selectTab('speed')}>
                    <span aria-hidden="true">⚡</span>
                    <strong>Speed Signal</strong>
                    <em>60-second reflex</em>
                  </button>
                  <button type="button" className="ev-mode-card" onClick={() => selectTab('duel')}>
                    <span aria-hidden="true">⚔️</span>
                    <strong>1v1 & Co-op</strong>
                    <em>Speak with a friend</em>
                  </button>
                </div>
              </div>
            </section>

            <div className="ev-lounge-grid">
              <section className="ev-panel ev-daily-panel">
                <header className="ev-panel-head">
                  <div>
                    <p className="ev-eyebrow">Daily ritual</p>
                    <h2>Three minutes, no pressure.</h2>
                  </div>
                  <span className="ev-streak-badge">🔥 {lounge.streak} day streak</span>
                </header>

                <div className="ev-daily-rows">
                  <div className={`ev-daily-row ${lounge.daily.warmupDone ? 'is-done' : ''}`.trim()}>
                    <span className="ev-daily-icon" aria-hidden="true">☀️</span>
                    <div>
                      <strong>Daily warmup</strong>
                      <em>Tongue twister · idiom of the day · mini situation</em>
                    </div>
                    <button type="button" className="btn" onClick={() => setWarmupOpen(true)}>
                      {lounge.daily.warmupDone ? 'Replay' : 'Start'}
                    </button>
                  </div>
                  <div className={`ev-daily-row ${lounge.daily.vaultDone ? 'is-done' : ''}`.trim()}>
                    <span className="ev-daily-icon" aria-hidden="true">◈</span>
                    <div>
                      <strong>Echo Vault</strong>
                      <em>{lounge.vault.length} words waiting · 60-second clear</em>
                    </div>
                    <button type="button" className="btn" onClick={() => setVaultOpen(true)}>
                      {lounge.vault.length > 0 ? 'Clear' : 'Open'}
                    </button>
                  </div>
                  <div className={`ev-daily-row ${lounge.daily.sessionDone ? 'is-done' : ''}`.trim()}>
                    <span className="ev-daily-icon" aria-hidden="true">🌙</span>
                    <div>
                      <strong>Speaking session</strong>
                      <em>{isToday && lounge.daily.sessionDone ? 'Banked for today' : 'Any mode counts'}</em>
                    </div>
                    <span className="ev-daily-check">{lounge.daily.sessionDone ? '✓' : '—'}</span>
                  </div>
                </div>

                <p className="ev-idiom-line">
                  <span className="ev-eyebrow">Idiom of the day</span>
                  <strong>{idiom.phrase}</strong> — {idiom.meaning}
                  <em>{idiom.example}</em>
                </p>
              </section>

              <section className="ev-panel ev-constellation-panel">
                <header className="ev-panel-head">
                  <div>
                    <p className="ev-eyebrow">Voice constellation</p>
                    <h2>Four axes, one growing sky.</h2>
                  </div>
                  <span className="ev-subtitle-badge">Last {history.length} session{history.length === 1 ? '' : 's'}</span>
                </header>

                <div className="ev-radar-wrap">
                  <svg className="ev-radar" viewBox={`0 0 ${radarSize} ${radarSize}`} role="img" aria-label="Voice constellation radar">
                    {[0.25, 0.5, 0.75, 1].map((ring) => (
                      <circle
                        key={ring}
                        cx={center}
                        cy={center}
                        r={radarRadius * ring}
                        fill="none"
                        stroke="rgba(148, 190, 255, 0.16)"
                        strokeWidth={1}
                      />
                    ))}
                    {RADAR_AXES.map((axis, index) => {
                      const edge = radarPoint(100, index, radarRadius, center, center);
                      return (
                        <line
                          key={axis.key}
                          x1={center}
                          y1={center}
                          x2={edge.x}
                          y2={edge.y}
                          stroke="rgba(148, 190, 255, 0.18)"
                          strokeWidth={1}
                        />
                      );
                    })}
                    {history.length > 0 && (
                      <polygon points={previousPolygon} fill="rgba(148, 163, 184, 0.08)" stroke="rgba(148, 163, 184, 0.4)" strokeWidth={1} />
                    )}
                    <polygon
                      points={currentPolygon}
                      fill="rgba(125, 211, 252, 0.2)"
                      stroke="#7dd3fc"
                      strokeWidth={2}
                    />
                    {RADAR_AXES.map((axis, index) => {
                      const point = radarPoint(axes[axis.key], index, radarRadius, center, center);
                      const label = radarPoint(118, index, radarRadius, center, center);
                      return (
                        <g key={axis.key}>
                          <circle cx={point.x} cy={point.y} r={3} fill={axis.color} />
                          <text
                            x={label.x}
                            y={label.y}
                            fill={axis.color}
                            fontSize={10}
                            textAnchor="middle"
                            dominantBaseline="middle"
                          >
                            {axis.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>

                  <div className="ev-history-bars" aria-label="Recent resonance history">
                    {history.length === 0 && <p className="ev-muted">Finish a session to light the first star.</p>}
                    {history.map((point, index) => (
                      <span
                        key={`${point.date}-${index}`}
                        className="ev-history-bar"
                        style={{ height: `${Math.max(8, point.resonance)}%` }}
                        title={`${point.date} · ${point.resonance} resonance`}
                      />
                    ))}
                  </div>
                </div>

                <div className="ev-axes-readout">
                  {RADAR_AXES.map((axis) => (
                    <span key={axis.key}>
                      <i style={{ background: axis.color }} />
                      {axis.label} <strong>{axes[axis.key]}</strong>
                    </span>
                  ))}
                </div>
              </section>

              <section className="ev-panel ev-city-panel">
                <header className="ev-panel-head">
                  <div>
                    <p className="ev-eyebrow">World tuner</p>
                    <h2>Eight city frequencies.</h2>
                  </div>
                  <span className="ev-subtitle-badge">{unlockedCities} / 8 tuned</span>
                </header>

                <div className="ev-city-grid">
                  {CITY_FREQUENCIES.map((frequency) => {
                    const unlocked = lounge.citiesUnlocked.includes(frequency.id);
                    const active = lounge.cityId === frequency.id;
                    const affordable = canUnlockCity(lounge, frequency.id);
                    return (
                      <article
                        key={frequency.id}
                        className={`ev-city ${unlocked ? 'is-unlocked' : ''} ${active ? 'is-active' : ''}`.trim()}
                      >
                        <header>
                          <span className="ev-city-icon" aria-hidden="true">{frequency.icon}</span>
                          <div>
                            <strong>{frequency.name}</strong>
                            <em>{frequency.freq}</em>
                          </div>
                        </header>
                        <p>{frequency.tagline}</p>
                        {active ? (
                          <span className="ev-city-on">● On air</span>
                        ) : unlocked ? (
                          <button type="button" className="btn btn-ghost" onClick={() => handleTuneCity(frequency.id)}>
                            📻 Tune in
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn"
                            disabled={!affordable}
                            onClick={() => handleUnlockCity(frequency.id)}
                          >
                            🔒 {frequency.costResonance} ♪{frequency.costSignal > 0 ? ` · ${frequency.costSignal} ◈` : ''}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
                <p className="ev-panel-note">Cities unlock in order. Each one changes the room tint, default accent and available dialogue stories.</p>
              </section>

              <section className="ev-panel ev-upgrade-panel">
                <header className="ev-panel-head">
                  <div>
                    <p className="ev-eyebrow">Sky Lounge builder</p>
                    <h2>Make the room yours.</h2>
                  </div>
                  <span className="ev-subtitle-badge">{lounge.upgrades.length} / {LOUNGE_UPGRADES.length} built</span>
                </header>

                <div className="ev-upgrade-grid">
                  {LOUNGE_UPGRADES.map((upgrade) => {
                    const owned = lounge.upgrades.includes(upgrade.id);
                    const affordable =
                      lounge.resonance >= upgrade.costResonance && lounge.signal >= upgrade.costSignal;
                    return (
                      <article key={upgrade.id} className={`ev-upgrade ${owned ? 'is-owned' : ''}`.trim()}>
                        <span className="ev-upgrade-icon" aria-hidden="true">{upgrade.icon}</span>
                        <div>
                          <strong>{upgrade.name}</strong>
                          <p>{upgrade.description}</p>
                          {owned ? (
                            <span className="ev-owned">✓ In the lounge</span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              disabled={!affordable}
                              onClick={() => handleBuyUpgrade(upgrade.id)}
                            >
                              {upgrade.costResonance} ♪{upgrade.costSignal > 0 ? ` · ${upgrade.costSignal} ◈` : ''}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              <section className="ev-panel ev-log-panel">
                <header className="ev-panel-head">
                  <div>
                    <p className="ev-eyebrow">Traveler logbook</p>
                    <h2>People met along the way.</h2>
                  </div>
                  <span className="ev-subtitle-badge">{lounge.totalSessions} sessions</span>
                </header>

                <div className="ev-trust-grid">
                  {listedTrust.length === 0 && <p className="ev-muted">Complete a dialogue episode and the first guest will remember you.</p>}
                  {listedTrust.map(([character, trust]) => (
                    <div key={character} className="ev-trust-person">
                      <strong>{character}</strong>
                      <span className="ev-stars" aria-label={`${trust} of 5 trust stars`}>
                        {'★'.repeat(trust)}
                        <em>{'★'.repeat(Math.max(0, 5 - trust))}</em>
                      </span>
                    </div>
                  ))}
                </div>

                <div className="ev-log-lines">
                  {logLines.length === 0 && <p className="ev-muted">Your story starts with one spoken line.</p>}
                  {logLines.map((line, index) => (
                    <p key={`${line}-${index}`}>· {line}</p>
                  ))}
                </div>

                <div className="ev-hero-footer">
                  <span>Best resonance session: {best > 0 ? best : '—'}</span>
                  <span>Best combo: ×{lounge.bestCombo}</span>
                  <span>Vault: {lounge.vault.length} / 25</span>
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === 'shadow' && (
          <EchoShadowView
            level={lounge.level}
            accent={lounge.accent}
            scoring={lounge.scoring}
            sessionSeed={sessionSeed}
            suspended={modalOpen}
            onSessionComplete={handleShadowComplete}
            onAddVaultWord={handleAddVaultWord}
            onOpenVault={() => setVaultOpen(true)}
            onProgressScore={reportScore}
          />
        )}

        {tab === 'dialogue' && (
          <DialogueView
            level={lounge.level}
            accent={lounge.accent}
            subtitle={lounge.subtitle}
            scoring={lounge.scoring}
            citiesUnlocked={lounge.citiesUnlocked}
            suspended={modalOpen}
            onAddVaultWord={handleAddVaultWord}
            onOpenVault={() => setVaultOpen(true)}
            onCompleteEpisode={handleDialogueComplete}
            onProgressScore={reportScore}
          />
        )}

        {tab === 'speed' && (
          <SpeedSignalView
            level={lounge.level}
            accent={lounge.accent}
            scoring={lounge.scoring}
            sessionSeed={sessionSeed}
            suspended={modalOpen}
            onSessionComplete={handleSpeedComplete}
            onAddVaultWord={handleAddVaultWord}
            onOpenVault={() => setVaultOpen(true)}
            onProgressScore={reportScore}
          />
        )}

        {tab === 'duel' && (
          <DuelVoiceView
            level={lounge.level}
            accent={lounge.accent}
            scoring={lounge.scoring}
            sessionSeed={sessionSeed}
            onSessionComplete={handleDuelComplete}
            onAddVaultWord={handleAddVaultWord}
            onOpenVault={() => setVaultOpen(true)}
          />
        )}
      </main>

      <EchoVaultDrawer
        open={vaultOpen}
        vault={lounge.vault}
        level={lounge.level}
        accent={lounge.accent}
        scoring={lounge.scoring}
        onClose={() => setVaultOpen(false)}
        onWordCleared={handleWordCleared}
        onRemoveWord={handleRemoveVaultWord}
        onCompleteSession={handleVaultSessionComplete}
      />

      {warmupOpen && (
        <DailyWarmup
          level={lounge.level}
          accent={lounge.accent}
          scoring={lounge.scoring}
          done={lounge.daily.warmupDone}
          onComplete={handleWarmupComplete}
          onClose={() => setWarmupOpen(false)}
        />
      )}

      {toast && (
        <div className="ev-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

