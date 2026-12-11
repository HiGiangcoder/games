import { useEffect, useState, type FormEvent } from 'react';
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
    return unsubscribe;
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
    </main>
  );
}
