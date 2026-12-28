import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameMeta } from '@/games/types';
import {
  getAudioSettings,
  playSfx,
  setGameAudioOverride,
  subscribeAudioSettings,
} from '@/lib/audioAssets';
import { loadGameAudioPrefs, saveGameAudioPrefs, clearGameAudioPrefs } from '@/lib/gameAudio';
import { clearGameStorage } from '@/lib/storage';
import './GameSettingsMenu.css';

interface GameSettingsMenuProps {
  game: GameMeta;
  controlsOpen: boolean;
  isFullscreen: boolean;
  onToggleControls: () => void;
  onToggleFullscreen: () => void;
  onClose: () => void;
}

/**
 * Per-game settings panel (the ⚙ next to the game title in the header).
 * Combines session actions (restart/refresh/fullscreen) with this game's own
 * audio levels and a destructive reset of everything the game has saved.
 */
export function GameSettingsMenu({
  game,
  controlsOpen,
  isFullscreen,
  onToggleControls,
  onToggleFullscreen,
  onClose,
}: GameSettingsMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const resetTimerRef = useRef<number | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  // Effective levels: this game's saved prefs, else the hub's global levels.
  const [globalAudio, setGlobalAudio] = useState(() => getAudioSettings());
  useEffect(() => subscribeAudioSettings(setGlobalAudio), []);

  const saved = loadGameAudioPrefs(game.id);
  const [music, setMusic] = useState(saved?.musicVolume ?? globalAudio.musicVolume);
  const [sfx, setSfx] = useState(saved?.sfxVolume ?? globalAudio.sfxVolume);

  // Re-seed when the game changes so sliders never show another game's levels.
  const [seededFor, setSeededFor] = useState(game.id);
  if (seededFor !== game.id) {
    setSeededFor(game.id);
    const prefs = loadGameAudioPrefs(game.id);
    const hub = getAudioSettings();
    setMusic(prefs?.musicVolume ?? hub.musicVolume);
    setSfx(prefs?.sfxVolume ?? hub.sfxVolume);
    setConfirmReset(false);
    setResetDone(false);
  }

  const applyVolumes = useCallback(
    (nextMusic: number, nextSfx: number) => {
      saveGameAudioPrefs(game.id, { musicVolume: nextMusic, sfxVolume: nextSfx });
      setGameAudioOverride({ musicVolume: nextMusic, sfxVolume: nextSfx });
    },
    [game.id],
  );

  const handleMusic = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.target.value) / 100;
    setMusic(value);
    applyVolumes(value, sfx);
  };

  const handleSfx = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.target.value) / 100;
    setSfx(value);
    applyVolumes(music, value);
  };

  const previewSfx = () => playSfx('click');

  const handleRestart = () => {
    window.dispatchEvent(new Event('orz:restart-game'));
    onClose();
  };

  const handleRefresh = () => {
    window.location.reload();
  };

  const handleResetProgress = () => {
    clearGameStorage(game.id);
    clearGameAudioPrefs(game.id);
    setGameAudioOverride(null);
    const hub = getAudioSettings();
    setMusic(hub.musicVolume);
    setSfx(hub.sfxVolume);
    setConfirmReset(false);
    setResetDone(true);
    window.dispatchEvent(new Event('orz:restart-game'));
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      resetTimerRef.current = null;
      setResetDone(false);
    }, 2500);
  };

  // Close on outside click / Escape.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div ref={rootRef} className="game-settings-menu" role="dialog" aria-label={`${game.title} settings`}>
      <div className="game-settings-menu-head">
        <span className="game-settings-menu-title">
          <span aria-hidden="true">{game.icon}</span> {game.title}
        </span>
        <button
          type="button"
          className="btn btn-ghost game-settings-close"
          onClick={onClose}
          aria-label="Close game settings"
        >
          ✕
        </button>
      </div>

      <div className="game-settings-row">
        <button type="button" className="btn game-settings-action" onClick={handleRestart}>
          ↻ Restart game
        </button>
        <button
          type="button"
          className="btn game-settings-action"
          onClick={onToggleFullscreen}
          aria-pressed={isFullscreen}
        >
          {isFullscreen ? '⛶ Exit fullscreen' : '⛶ Fullscreen'}
        </button>
      </div>

      <div className="game-settings-row">
        <button type="button" className="btn game-settings-action" onClick={handleRefresh}>
          ⟳ Refresh page
        </button>
        <label className="game-settings-toggle">
          <input type="checkbox" checked={controlsOpen} onChange={onToggleControls} />
          <span>⌨ Show controls</span>
        </label>
      </div>

      {game.url && (
        <a
          className="btn game-settings-action game-settings-open-direct"
          href={game.url}
          target="_blank"
          rel="noreferrer"
        >
          Open directly ↗
        </a>
      )}

      <div className="game-settings-slider">
        <label htmlFor={`game-music-${game.id}`}>🎵 Background music</label>
        <input
          id={`game-music-${game.id}`}
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(music * 100)}
          onChange={handleMusic}
          aria-label={`Background music volume for ${game.title}`}
        />
        <span className="game-settings-slider-value">{Math.round(music * 100)}%</span>
      </div>

      <div className="game-settings-slider">
        <label htmlFor={`game-sfx-${game.id}`}>🔊 Sound effects</label>
        <input
          id={`game-sfx-${game.id}`}
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(sfx * 100)}
          onChange={handleSfx}
          onPointerUp={previewSfx}
          onKeyUp={previewSfx}
          aria-label={`Sound effects volume for ${game.title}`}
        />
        <span className="game-settings-slider-value">{Math.round(sfx * 100)}%</span>
      </div>

      <p className="game-settings-note">
        Levels are saved for this game only. Games without their own music still play the hub
        soundtrack, at this game's level.
      </p>

      <div className="game-settings-danger-zone">
        {resetDone ? (
          <p className="game-settings-reset-done" role="status">
            ✓ {game.title} progress cleared.
          </p>
        ) : confirmReset ? (
          <>
            <p className="game-settings-danger-text" role="alert">
              Erase all scores &amp; progress saved by {game.title}?
            </p>
            <div className="game-settings-row">
              <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
                Keep it
              </button>
              <button
                type="button"
                className="btn btn-danger-solid"
                onClick={handleResetProgress}
              >
                Erase progress
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-danger-ghost game-settings-danger"
            onClick={() => setConfirmReset(true)}
          >
            🗑 Reset game progress
          </button>
        )}
      </div>
    </div>
  );
}
