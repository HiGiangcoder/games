import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  getProfile,
  subscribeProfile,
  updateDisplayName,
  updatePassword,
  updateUsername,
  validateDisplayName,
  validateUsername,
  type AuthProfile,
} from '@/lib/auth';
import { isOnlineEnabled } from '@/lib/supabase';
import {
  getAudioSettings,
  playSfx,
  resetAudioSettings,
  setMusicVolume,
  setSfxVolume,
  type AudioSettings,
} from '@/lib/audioAssets';
import { createProcessedMic, type ProcessedMicHandle } from '@/lib/voice';
import {
  getVoiceSettings,
  resetVoiceSettings,
  subscribeVoiceSettings,
  updateVoiceSettings,
  type VoiceSettings,
} from '@/lib/voiceSettings';
import './SettingsPage.css';

function Message({ kind, text }: { kind: 'success' | 'error'; text: string }) {
  return (
    <p className={`settings-msg settings-msg-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {text}
    </p>
  );
}

export function SettingsPage() {
  const [profile, setProfile] = useState<AuthProfile>(getProfile);
  const [audio, setAudio] = useState<AudioSettings>(getAudioSettings);
  const [voice, setVoice] = useState<VoiceSettings>(getVoiceSettings);
  const [micTesting, setMicTesting] = useState(false);
  const [micTestError, setMicTestError] = useState<string | null>(null);
  const [micDb, setMicDb] = useState(-100);
  const [micSpeaking, setMicSpeaking] = useState(false);
  const micHandleRef = useRef<ProcessedMicHandle | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [displayMsg, setDisplayMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [displayBusy, setDisplayBusy] = useState(false);

  const [username, setUsername] = useState('');
  const [usernameMsg, setUsernameMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [usernameBusy, setUsernameBusy] = useState(false);

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => {
    document.title = 'Settings — ORZ Games';
    const unsubscribe = subscribeProfile((next) => {
      setProfile(next);
      setDisplayName(next.displayName ?? '');
      setUsername(next.username ?? '');
    });
    const unsubscribeVoice = subscribeVoiceSettings((next) => {
      setVoice(next);
      micHandleRef.current?.updateSettings(next);
    });
    return () => {
      unsubscribe();
      unsubscribeVoice();
      micHandleRef.current?.stop();
      micHandleRef.current = null;
    };
  }, []);

  const signedOut = !profile.username;

  const handleDisplaySubmit = async (event: FormEvent) => {
    event.preventDefault();
    const err = validateDisplayName(displayName);
    if (err) {
      setDisplayMsg({ kind: 'error', text: err });
      return;
    }
    setDisplayBusy(true);
    const result = await updateDisplayName(displayName);
    setDisplayBusy(false);
    setDisplayMsg(
      result
        ? { kind: 'error', text: result }
        : { kind: 'success', text: 'Display name updated.' },
    );
    if (!result) playSfx('confirmation');
  };

  const handleUsernameSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const err = validateUsername(username);
    if (err) {
      setUsernameMsg({ kind: 'error', text: err });
      return;
    }
    setUsernameBusy(true);
    const result = await updateUsername(username);
    setUsernameBusy(false);
    setUsernameMsg(
      result
        ? { kind: 'error', text: result }
        : { kind: 'success', text: `Username changed to ${username.trim()}. Use it to sign in from now on.` },
    );
    if (!result) playSfx('confirmation');
  };

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (newPw !== confirmPw) {
      setPwMsg({ kind: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setPwBusy(true);
    const result = await updatePassword(currentPw, newPw);
    setPwBusy(false);
    if (result) {
      setPwMsg({ kind: 'error', text: result });
      return;
    }
    setCurrentPw('');
    setNewPw('');
    setConfirmPw('');
    setPwMsg({ kind: 'success', text: 'Password changed. Use it the next time you sign in.' });
    playSfx('confirmation');
  };

  const handleMusicChange = (value: number) => {
    setMusicVolume(value / 100);
    setAudio(getAudioSettings());
  };

  const handleSfxChange = (value: number) => {
    setSfxVolume(value / 100);
    setAudio(getAudioSettings());
  };

  const handleVoicePatch = (patch: Partial<VoiceSettings>) => {
    const next = updateVoiceSettings(patch);
    setVoice(next);
    micHandleRef.current?.updateSettings(next);
  };

  const handleToggleMicTest = async () => {
    if (micHandleRef.current) {
      micHandleRef.current.stop();
      micHandleRef.current = null;
      setMicTesting(false);
      setMicDb(-100);
      setMicSpeaking(false);
      return;
    }
    setMicTestError(null);
    try {
      const handle = await createProcessedMic(
        getVoiceSettings(),
        (db, speaking) => {
          setMicDb(db);
          setMicSpeaking(speaking);
        },
        { ignoreGlobalMute: true },
      );
      micHandleRef.current = handle;
      setMicTesting(true);
    } catch (err) {
      setMicTestError(err instanceof Error ? err.message : 'Could not access microphone.');
    }
  };

  const meterPercent = Math.max(0, Math.min(100, ((micDb + 75) / 65) * 100));
  const thresholdPercent = Math.max(
    0,
    Math.min(100, ((voice.noiseGateThresholdDb + 75) / 65) * 100),
  );

  return (
    <main className="container settings-page">
      <header className="settings-page-head">
        <span className="hero-eyebrow">Settings</span>
        <h1 className="settings-page-title">⚙ Settings</h1>
        <p className="settings-page-sub">
          Manage your profile, account security and sound.
        </p>
      </header>

      {signedOut ? (
        <section className="settings-card settings-card-signin" aria-label="Sign in required">
          <h2>Sign in to manage your account</h2>
          <p>
            Display name, username and password settings need an account. Audio volume below works
            even without signing in, since every game is playable instantly.
          </p>
          <p className="settings-hint">
            Use the Login button in the header, then come back here.
          </p>
        </section>
      ) : (
        <>
          <section className="settings-card" aria-labelledby="settings-profile-title">
            <h2 id="settings-profile-title">Profile</h2>
            <p className="settings-card-sub">
              Shown in the header and on game invites. Your username stays your login name.
            </p>
            <form className="settings-form" onSubmit={(e) => void handleDisplaySubmit(e)}>
              <label className="settings-field">
                <span>Display name</span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={profile.username ?? 'e.g. Giang'}
                  maxLength={32}
                  autoComplete="nickname"
                />
              </label>
              <p className="settings-hint">
                Login username: <strong>{profile.username}</strong>
                {profile.displayName && <> · Displayed as: <strong>{profile.displayName}</strong></>}
              </p>
              {displayMsg && <Message kind={displayMsg.kind} text={displayMsg.text} />}
              <div className="settings-actions">
                <button type="submit" className="btn btn-primary" disabled={displayBusy}>
                  {displayBusy ? 'Saving…' : 'Save display name'}
                </button>
              </div>
            </form>
          </section>

          <section className="settings-card" aria-labelledby="settings-account-title">
            <h2 id="settings-account-title">Username &amp; password</h2>

            <form className="settings-form" onSubmit={(e) => void handleUsernameSubmit(e)}>
              <label className="settings-field">
                <span>Username (login name)</span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                />
              </label>
              <p className="settings-hint">
                3–20 characters: letters, digits, <code>_ . -</code>. Friends invite you by this name.
              </p>
              {usernameMsg && <Message kind={usernameMsg.kind} text={usernameMsg.text} />}
              <div className="settings-actions">
                <button type="submit" className="btn btn-primary" disabled={usernameBusy}>
                  {usernameBusy ? 'Saving…' : 'Change username'}
                </button>
              </div>
            </form>

            <div className="settings-divider" aria-hidden="true" />

            <form className="settings-form" onSubmit={(e) => void handlePasswordSubmit(e)}>
              <label className="settings-field">
                <span>Current password</span>
                <input
                  type="password"
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  autoComplete="current-password"
                />
              </label>
              <label className="settings-field">
                <span>New password</span>
                <input
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  autoComplete="new-password"
                />
              </label>
              <label className="settings-field">
                <span>Confirm new password</span>
                <input
                  type="password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  autoComplete="new-password"
                />
              </label>
              {pwMsg && <Message kind={pwMsg.kind} text={pwMsg.text} />}
              <div className="settings-actions">
                <button type="submit" className="btn btn-primary" disabled={pwBusy}>
                  {pwBusy ? 'Saving…' : 'Change password'}
                </button>
              </div>
            </form>

            {!isOnlineEnabled && (
              <p className="settings-hint">
                Online accounts are not configured yet (no Supabase keys), so username/password are
                kept only in this browser for now.
              </p>
            )}
          </section>
        </>
      )}

      <section className="settings-card" aria-labelledby="settings-audio-title">
        <h2 id="settings-audio-title">Sound</h2>
        <p className="settings-card-sub">
          Music plays softly in the hub and switches to the game loop inside a game. Changes apply
          right away.
        </p>

        <label className="settings-field">
          <span className="settings-label">
            <span>🎵 Music volume</span>
            <span className="settings-value">{Math.round(audio.musicVolume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(audio.musicVolume * 100)}
            onChange={(e) => handleMusicChange(Number(e.target.value))}
            aria-label="Music volume"
          />
        </label>

        <label className="settings-field">
          <span className="settings-label">
            <span>🔊 Sound effects volume</span>
            <span className="settings-value">{Math.round(audio.sfxVolume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(audio.sfxVolume * 100)}
            onChange={(e) => handleSfxChange(Number(e.target.value))}
            onPointerUp={() => playSfx('click')}
            onKeyUp={() => playSfx('click')}
            aria-label="Sound effects volume"
          />
        </label>

        <div className="settings-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              resetAudioSettings();
              setAudio(getAudioSettings());
              playSfx('click');
            }}
          >
            Reset sound
          </button>
          <Link to="/" className="btn btn-primary">Back to games</Link>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-voice-title">
        <h2 id="settings-voice-title">Voice Chat &amp; Noise Filtering</h2>
        <p className="settings-card-sub">
          Configured with Discord-style noise filtering defaults (Echo Cancellation, Noise
          Suppression, Auto Gain &amp; Voice Activity Noise Gate). Applies live to 1-1 chat voice.
        </p>

        <div className="settings-toggle-list">
          <label className="settings-toggle-row">
            <span className="settings-toggle-info">
              <strong>🎙 Global voice microphone</strong>
              <span>Master switch for your microphone across all 1-1 chats and groups (local mic still starts OFF per chat).</span>
            </span>
            <input
              type="checkbox"
              checked={voice.globalMicEnabled}
              onChange={(e) => handleVoicePatch({ globalMicEnabled: e.target.checked })}
            />
          </label>

          <label className="settings-toggle-row">
            <span className="settings-toggle-info">
              <strong>🔊 Global incoming voice speaker</strong>
              <span>Master switch to hear other players in 1-1 &amp; group voice (default: ON; can also mute per user/group locally).</span>
            </span>
            <input
              type="checkbox"
              checked={voice.speakerEnabled}
              onChange={(e) => handleVoicePatch({ speakerEnabled: e.target.checked })}
            />
          </label>

          <label className="settings-toggle-row">
            <span className="settings-toggle-info">
              <strong>Echo cancellation</strong>
              <span>Prevents game audio and speakers from feeding back into your mic.</span>
            </span>
            <input
              type="checkbox"
              checked={voice.echoCancellation}
              onChange={(e) => handleVoicePatch({ echoCancellation: e.target.checked })}
            />
          </label>

          <label className="settings-toggle-row">
            <span className="settings-toggle-info">
              <strong>Noise suppression</strong>
              <span>Filters steady background noise, fans, and low-frequency rumble.</span>
            </span>
            <input
              type="checkbox"
              checked={voice.noiseSuppression}
              onChange={(e) => handleVoicePatch({ noiseSuppression: e.target.checked })}
            />
          </label>

          <label className="settings-toggle-row">
            <span className="settings-toggle-info">
              <strong>Auto gain control</strong>
              <span>Balances quiet and loud speech with a smooth voice compressor.</span>
            </span>
            <input
              type="checkbox"
              checked={voice.autoGainControl}
              onChange={(e) => handleVoicePatch({ autoGainControl: e.target.checked })}
            />
          </label>

          <label className="settings-toggle-row">
            <span className="settings-toggle-info">
              <strong>Voice activity noise gate</strong>
              <span>Cuts out ambient room noise automatically whenever you pause speaking.</span>
            </span>
            <input
              type="checkbox"
              checked={voice.noiseGate}
              onChange={(e) => handleVoicePatch({ noiseGate: e.target.checked })}
            />
          </label>
        </div>

        {voice.noiseGate && (
          <label className="settings-field">
            <span className="settings-label">
              <span>🎙 Input sensitivity threshold</span>
              <span className="settings-value">{voice.noiseGateThresholdDb} dB</span>
            </span>
            <input
              type="range"
              min={-65}
              max={-20}
              step={1}
              value={voice.noiseGateThresholdDb}
              onChange={(e) => handleVoicePatch({ noiseGateThresholdDb: Number(e.target.value) })}
              aria-label="Noise gate threshold"
            />
          </label>
        )}

        <label className="settings-field">
          <span className="settings-label">
            <span>🔊 Voice speaker volume</span>
            <span className="settings-value">{Math.round(voice.outputVolume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(voice.outputVolume * 100)}
            onChange={(e) => handleVoicePatch({ outputVolume: Number(e.target.value) / 100 })}
            aria-label="Voice speaker volume"
          />
        </label>

        <div className="settings-mic-test">
          <div className="settings-mic-meter" aria-label="Microphone input level">
            <div
              className={`settings-mic-fill ${micSpeaking ? 'settings-mic-fill-live' : ''}`}
              style={{ width: `${micTesting ? meterPercent : 0}%` }}
            />
            {voice.noiseGate && (
              <div
                className="settings-mic-threshold"
                style={{ left: `${thresholdPercent}%` }}
                title={`Gate threshold: ${voice.noiseGateThresholdDb} dB`}
              />
            )}
          </div>
          <p className="settings-hint">
            {micTesting
              ? micSpeaking
                ? `Voice active (${Math.round(micDb)} dB — passing noise gate)`
                : `Filtered quiet (${Math.round(micDb)} dB — below gate)`
              : 'Use Test Mic to check how your Discord noise filter responds to your voice.'}
          </p>
          {micTestError && <Message kind="error" text={micTestError} />}
        </div>

        <div className="settings-actions">
          <button
            type="button"
            className={`btn ${micTesting ? 'btn-primary' : ''}`}
            onClick={() => void handleToggleMicTest()}
          >
            {micTesting ? '⏹ Stop Mic Test' : '🎙 Test Mic'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const next = resetVoiceSettings();
              setVoice(next);
              micHandleRef.current?.updateSettings(next);
              playSfx('click');
            }}
          >
            Reset Discord defaults
          </button>
        </div>
      </section>
    </main>
  );
}
