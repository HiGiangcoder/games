import { useState } from 'react';
import type { AxisScores, PhraseWord, SpeechAnalysis, WordMatch } from '../engine/types';

function statusClass(status: WordMatch['status'] | undefined): string {
  if (status === 'exact') return 'is-exact';
  if (status === 'close') return 'is-close';
  if (status === 'miss') return 'is-miss';
  return '';
}

interface WordPillProps {
  display: string;
  word?: PhraseWord;
  match?: WordMatch;
}

function WordPill({ display, word, match }: WordPillProps) {
  const [open, setOpen] = useState(false);
  const ipa = match?.ipa ?? word?.ipa;
  const hint = word?.hint;
  const hasDetail = Boolean(ipa || hint);
  const className = [
    'ev-word',
    word?.stressed ? 'is-stressed' : '',
    statusClass(match?.status),
    hasDetail ? 'has-detail' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className="ev-word-wrap">
      <span
        className={className}
        role={hasDetail ? 'button' : undefined}
        tabIndex={hasDetail ? 0 : undefined}
        title={ipa ? `${display} ${ipa}` : undefined}
        onClick={hasDetail ? () => setOpen((value) => !value) : undefined}
        onKeyDown={
          hasDetail
            ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setOpen((value) => !value);
                }
              }
            : undefined
        }
      >
        {display}
      </span>
      {open && hasDetail && (
        <span className="ev-word-pop">
          {ipa && <strong>{ipa}</strong>}
          {hint && <span>{hint}</span>}
        </span>
      )}
    </span>
  );
}

interface SentenceViewProps {
  text: string;
  words?: PhraseWord[];
  matches?: WordMatch[];
  className?: string;
}

/** The target sentence with stressed syllables and live accuracy colours. */
export function SentenceView({ text, words, matches, className }: SentenceViewProps) {
  const display = text.split(/\s+/).filter(Boolean);
  return (
    <p className={`ev-sentence ${className ?? ''}`.trim()}>
      {display.map((token, index) => (
        <WordPill key={`${token}-${index}`} display={token} word={words?.[index]} match={matches?.[index]} />
      ))}
    </p>
  );
}

const AXIS_META: Array<{ key: keyof AxisScores; label: string; color: string }> = [
  { key: 'accuracy', label: 'Accuracy', color: '#34d399' },
  { key: 'fluency', label: 'Fluency', color: '#7dd3fc' },
  { key: 'pace', label: 'Pace', color: '#fcd34d' },
  { key: 'confidence', label: 'Confidence', color: '#a78bfa' },
];

export function AxesBars({ axes, compact }: { axes: AxisScores; compact?: boolean }) {
  return (
    <div className={`ev-axes ${compact ? 'is-compact' : ''}`.trim()}>
      {AXIS_META.map((axis) => {
        const value = Math.round(axes[axis.key]);
        return (
          <div className="ev-axis" key={axis.key}>
            <span className="ev-axis-label">{axis.label}</span>
            <span className="ev-axis-track">
              <span className="ev-axis-fill" style={{ width: `${value}%`, background: axis.color }} />
            </span>
            <span className="ev-axis-value" style={{ color: axis.color }}>
              {value}
            </span>
          </div>
        );
      })}
    </div>
  );
}

interface MicButtonProps {
  isCapturing: boolean;
  isStarting: boolean;
  onToggle: () => void;
  disabled?: boolean;
  label?: string;
  hint?: string;
}

export function MicButton({
  isCapturing,
  isStarting,
  onToggle,
  disabled,
  label,
  hint,
}: MicButtonProps) {
  return (
    <div className="ev-mic-block">
      <button
        type="button"
        className={`ev-mic-btn ${isCapturing ? 'is-live' : ''} ${isStarting ? 'is-starting' : ''}`.trim()}
        onClick={onToggle}
        disabled={disabled || isStarting}
        aria-pressed={isCapturing}
        aria-label={isCapturing ? 'Stop recording' : 'Start speaking'}
      >
        <span className="ev-mic-ring" aria-hidden="true" />
        <span className="ev-mic-icon" aria-hidden="true">
          {isCapturing ? '■' : '🎙'}
        </span>
      </button>
      <span className="ev-mic-label">{label ?? (isCapturing ? 'Tap to finish' : 'Hold / tap to speak')}</span>
      {hint && <span className="ev-mic-hint">{hint}</span>}
    </div>
  );
}

export function ScoreChip({ analysis }: { analysis: SpeechAnalysis }) {
  return (
    <span className={`ev-score-chip tone-${analysis.tone}`}>
      <strong>{analysis.resonance}</strong>
      <span>resonance</span>
    </span>
  );
}

export function StatPill({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <span className={`ev-stat-pill ${tone ?? ''}`.trim()}>
      <span className="ev-stat-label">{label}</span>
      <strong>{value}</strong>
    </span>
  );
}
