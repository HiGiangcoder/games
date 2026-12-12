import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { UserAvatar } from '@/components/UserAvatar';
import {
  getCurrentUserId,
  getProfile,
  revokeOtherSessions,
  submitDataSubjectRequest,
  subscribeProfile,
  updateAvatar,
  updateDisplayName,
  updatePassword,
  updateUsername,
  validateDisplayName,
  validateUsername,
  type AuthProfile,
  type DataSubjectRequestType,
} from '@/lib/auth';
import { AVATAR_PRESETS, presetValue, processAvatarUpload } from '@/lib/avatar';
import { isOnlineEnabled } from '@/lib/backend';
import { exportMyChatData } from '@/lib/chat';
import {
  getAudioSettings,
  getCurrentPlayingTrackId,
  getMusicTrackMeta,
  isMusicAutoMuted,
  MUSIC_CATALOG,
  nextMusicTrack,
  playSfx,
  resetAudioSettings,
  setMusicAutoMuted,
  setMusicShuffle,
  setMusicVolume,
  setSelectedMusicTrack,
  setSfxVolume,
  subscribeAudioSettings,
  subscribeMusicAutoMuted,
  subscribeNowPlaying,
  type AudioSettings,
  type MusicTrackId,
} from '@/lib/audioAssets';
import {
  createProcessedMic,
  listAudioDevices,
  playTestSpeakerTone,
  subscribeAudioDevices,
  supportsAudioOutputSelection,
  unlockAudioDeviceLabels,
  type AudioDeviceList,
  type ProcessedMicHandle,
} from '@/lib/voice';
import {
  getVoiceSettings,
  resetVoiceSettings,
  subscribeVoiceSettings,
  updateVoiceSettings,
  type VoiceSettings,
} from '@/lib/voiceSettings';
import './SettingsPage.css';

type SettingsTab = 'account' | 'voice' | 'sound';

const SETTINGS_TABS: readonly { id: SettingsTab; icon: string; label: string }[] = [
  { id: 'account', icon: '👤', label: 'Account & Avatar' },
  { id: 'voice', icon: '🎙', label: 'Voice & Mic' },
  { id: 'sound', icon: '🔊', label: 'Game Sound' },
];

function tabFromHash(hash: string): SettingsTab {
  const clean = hash.replace(/^#/, '').toLowerCase();
  if (clean === 'voice') return 'voice';
  if (clean === 'sound') return 'sound';
  return 'account';
}

function Message({ kind, text }: { kind: 'success' | 'error'; text: string }) {
  return (
    <p className={`settings-msg settings-msg-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {text}
    </p>
  );
}

export function SettingsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => tabFromHash(location.hash));
  const [profile, setProfile] = useState<AuthProfile>(getProfile);
  const [audio, setAudio] = useState<AudioSettings>(getAudioSettings);
  const [nowPlayingId, setNowPlayingId] = useState<MusicTrackId>(getCurrentPlayingTrackId);
  const [voice, setVoice] = useState<VoiceSettings>(getVoiceSettings);
  const [musicMutedByVoice, setMusicMutedByVoice] = useState<boolean>(isMusicAutoMuted);

  const [avatarMsg, setAvatarMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [micTesting, setMicTesting] = useState(false);
  const [hearSelf, setHearSelf] = useState(true);
  const [micTestError, setMicTestError] = useState<string | null>(null);
  const [micDb, setMicDb] = useState(-100);
  const [micNoiseFloorDb, setMicNoiseFloorDb] = useState(-64);
  const [micActiveThresholdDb, setMicActiveThresholdDb] = useState(-52);
  const [micSpeaking, setMicSpeaking] = useState(false);
  const [micClickBlocked, setMicClickBlocked] = useState(false);
  const [audioDevices, setAudioDevices] = useState<AudioDeviceList>(() => ({
    inputs: [],
    outputs: [],
    labelsUnlocked: false,
    supportsOutputSelection: supportsAudioOutputSelection(),
  }));
  const [devicesBusy, setDevicesBusy] = useState(false);
  const [speakerTesting, setSpeakerTesting] = useState(false);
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

  const [dataBusy, setDataBusy] = useState(false);
  const [dataMsg, setDataMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [sessionsBusy, setSessionsBusy] = useState(false);
  const [sessionsMsg, setSessionsMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [requestType, setRequestType] = useState<DataSubjectRequestType>('erasure');
  const [eraseReason, setEraseReason] = useState('');
  const [anonymizeNow, setAnonymizeNow] = useState(false);
  const [erasePassword, setErasePassword] = useState('');
  const [eraseBusy, setEraseBusy] = useState(false);
  const [eraseMsg, setEraseMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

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
    const unsubscribeAudio = subscribeAudioSettings(setAudio);
    const unsubscribeNowPlaying = subscribeNowPlaying(setNowPlayingId);
    const unsubscribeMusicMute = subscribeMusicAutoMuted(setMusicMutedByVoice);
    return () => {
      unsubscribe();
      unsubscribeVoice();
      unsubscribeAudio();
      unsubscribeNowPlaying();
      unsubscribeMusicMute();
      setMusicAutoMuted('mic-check', false);
      micHandleRef.current?.stop();
      micHandleRef.current = null;
    };
  }, []);

  const stopMicCheck = useCallback(() => {
    setMusicAutoMuted('mic-check', false);
    if (!micHandleRef.current) return;
    micHandleRef.current.stop();
    micHandleRef.current = null;
    setMicTesting(false);
    setMicDb(-100);
    setMicSpeaking(false);
    setMicClickBlocked(false);
  }, []);

  // Sync active tab with URL hash (e.g. /settings#voice from chat ⚙ button).
  useEffect(() => {
    if (!location.hash) return;
    const next = tabFromHash(location.hash);
    setActiveTab(next);
  }, [location.hash]);

  // Load & live-update audio input/output devices whenever the Voice tab is active.
  const refreshAudioDevices = useCallback(async (unlockLabels = false) => {
    setDevicesBusy(true);
    try {
      const list = unlockLabels ? await unlockAudioDeviceLabels() : await listAudioDevices();
      setAudioDevices(list);
    } finally {
      setDevicesBusy(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'voice') {
      stopMicCheck();
      return;
    }
    void refreshAudioDevices(false);
    return subscribeAudioDevices(() => {
      void refreshAudioDevices(false);
    });
  }, [activeTab, refreshAudioDevices, stopMicCheck]);

  const handleSelectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    navigate(`/settings#${tab}`, { replace: true });
  };

  const signedOut = !profile.username;

  const handleSelectPresetAvatar = async (presetId: string) => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    const err = await updateAvatar(presetValue(presetId));
    setAvatarBusy(false);
    setAvatarMsg(
      err ? { kind: 'error', text: err } : { kind: 'success', text: 'Avatar updated.' },
    );
    if (!err) playSfx('confirmation');
  };

  const handleUploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    const processed = await processAvatarUpload(file);
    if (processed.error || !processed.dataUrl) {
      setAvatarBusy(false);
      setAvatarMsg({ kind: 'error', text: processed.error ?? 'Could not process image.' });
      return;
    }
    const err = await updateAvatar(processed.dataUrl);
    setAvatarBusy(false);
    setAvatarMsg(
      err ? { kind: 'error', text: err } : { kind: 'success', text: 'Custom avatar uploaded.' },
    );
    if (!err) playSfx('confirmation');
  };

  const handleResetAvatar = async () => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    const err = await updateAvatar(null);
    setAvatarBusy(false);
    setAvatarMsg(
      err ? { kind: 'error', text: err } : { kind: 'success', text: 'Avatar reset to default initial.' },
    );
    if (!err) playSfx('click');
  };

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
    setPwMsg({
      kind: 'success',
      text: 'Password changed. All other active device sessions have been signed out.',
    });
    playSfx('confirmation');
  };

  const handleRevokeOtherSessions = async () => {
    if (sessionsBusy || !profile.username) return;
    setSessionsBusy(true);
    setSessionsMsg(null);
    const result = await revokeOtherSessions();
    setSessionsBusy(false);
    if (result.error) {
      setSessionsMsg({ kind: 'error', text: result.error });
      return;
    }
    const count = result.revokedCount ?? 0;
    setSessionsMsg({
      kind: 'success',
      text:
        count > 0
          ? `Signed out ${count} other active session${count === 1 ? '' : 's'}.`
          : 'No other active device sessions were found.',
    });
    playSfx('confirmation');
  };

  const handleExportMyData = async () => {
    if (dataBusy || !profile.username) return;
    setDataBusy(true);
    setDataMsg(null);
    try {
      const userId = getCurrentUserId();
      const data = await exportMyChatData(profile.username, userId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `orz-games-my-data-${profile.username}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setDataMsg({
        kind: 'success',
        text: `Export downloaded (${data.directMessages.length} messages, ${data.attachments?.length ?? 0} attachments).`,
      });
      playSfx('confirmation');
    } catch {
      setDataMsg({ kind: 'error', text: 'Could not export your data. Please try again.' });
    } finally {
      setDataBusy(false);
    }
  };

  const handleRequestErasure = async (event: FormEvent) => {
    event.preventDefault();
    if (eraseBusy || !profile.username) return;
    if (!erasePassword) {
      setEraseMsg({ kind: 'error', text: 'Enter your current password to confirm this request.' });
      return;
    }
    setEraseBusy(true);
    setEraseMsg(null);
    try {
      const res = await submitDataSubjectRequest({
        password: erasePassword,
        requestType,
        reason: eraseReason,
        anonymizeProfile: anonymizeNow,
      });
      if (res.error) {
        setEraseMsg({ kind: 'error', text: res.error });
        return;
      }
      setErasePassword('');
      setEraseReason('');
      setAnonymizeNow(false);
      setEraseMsg({
        kind: 'success',
        text:
          requestType === 'withdraw_consent'
            ? 'Consent withdrawal request recorded. Mandatory statutory logs may still be kept for the legally required period.'
            : 'Data erasure request recorded. Mandatory statutory logs may still be kept for the legally required period; eligible data will be deleted through our compliance queue.',
      });
      playSfx('confirmation');
    } finally {
      setEraseBusy(false);
    }
  };

  const handleMusicChange = (value: number) => {
    setMusicVolume(value / 100);
    setAudio(getAudioSettings());
  };

  const handleSfxChange = (value: number) => {
    setSfxVolume(value / 100);
    setAudio(getAudioSettings());
  };

  const handleSelectMusicTrack = (trackId: MusicTrackId) => {
    setSelectedMusicTrack(trackId);
    setAudio(getAudioSettings());
    setNowPlayingId(getCurrentPlayingTrackId());
    playSfx('switch');
  };

  const handleToggleShuffle = (enabled: boolean) => {
    setMusicShuffle(enabled);
    setAudio(getAudioSettings());
    setNowPlayingId(getCurrentPlayingTrackId());
    playSfx('switch');
  };

  const handleNextTrack = () => {
    nextMusicTrack();
    setAudio(getAudioSettings());
    setNowPlayingId(getCurrentPlayingTrackId());
    playSfx('switch');
  };

  const startMicCheckWith = useCallback(
    async (settingsToUse: VoiceSettings) => {
      setMicTestError(null);
      try {
        const handle = await createProcessedMic(
          settingsToUse,
          (db, speaking, meter) => {
            setMicDb(db);
            setMicSpeaking(speaking);
            if (meter) {
              setMicNoiseFloorDb(meter.noiseFloorDb);
              setMicActiveThresholdDb(meter.thresholdDb);
              setMicClickBlocked(meter.clickBlocked);
            }
          },
          { monitorLoopback: hearSelf },
        );
        micHandleRef.current?.stop();
        micHandleRef.current = handle;
        setMicTesting(true);
        setMusicAutoMuted('mic-check', true);
        // Permission is now granted — refresh device list so hardware names appear immediately.
        void refreshAudioDevices(false);
      } catch (err) {
        setMicTestError(err instanceof Error ? err.message : 'Could not access microphone.');
      }
    },
    [hearSelf, refreshAudioDevices],
  );

  const handleVoicePatch = (patch: Partial<VoiceSettings>) => {
    const prevInputId = voice.inputDeviceId;
    const next = updateVoiceSettings(patch);
    setVoice(next);
    if (patch.inputDeviceId !== undefined && next.inputDeviceId !== prevInputId && micHandleRef.current) {
      void startMicCheckWith(next);
    } else {
      micHandleRef.current?.updateSettings(next);
    }
  };

  const handleToggleHearSelf = (checked: boolean) => {
    setHearSelf(checked);
    micHandleRef.current?.setMonitorLoopback(checked);
  };

  const handleToggleMicTest = async () => {
    if (micHandleRef.current) {
      stopMicCheck();
      return;
    }
    await startMicCheckWith(getVoiceSettings());
  };

  const handleTestSpeaker = async () => {
    if (speakerTesting) return;
    setSpeakerTesting(true);
    try {
      await playTestSpeakerTone(voice.outputDeviceId, voice.outputVolume);
    } finally {
      setSpeakerTesting(false);
    }
  };

  const activeGateThreshold =
    micTesting && voice.autoSensitivity ? micActiveThresholdDb : voice.noiseGateThresholdDb;
  const meterPercent = Math.max(0, Math.min(100, ((micDb + 75) / 65) * 100));
  const noiseFloorPercent = Math.max(0, Math.min(100, ((micNoiseFloorDb + 75) / 65) * 100));
  const thresholdPercent = Math.max(
    0,
    Math.min(100, ((activeGateThreshold + 75) / 65) * 100),
  );

  return (
    <main className="container settings-page">
      <header className="settings-page-head">
        <div className="settings-head-row">
          <div>
            <span className="hero-eyebrow">Settings</span>
            <h1 className="settings-page-title">⚙ Settings</h1>
          </div>
          <Link to="/" className="btn btn-primary">
            <span aria-hidden="true">🏠</span> Home
          </Link>
        </div>
        <p className="settings-page-sub">
          Manage your account, avatar, voice &amp; Discord noise filter, and game audio.
        </p>
      </header>

      <nav className="settings-taskbar" role="tablist" aria-label="Settings sections">
        {SETTINGS_TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`settings-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`settings-panel-${tab.id}`}
              className={`settings-tab-btn ${selected ? 'settings-tab-btn-active' : ''}`}
              onClick={() => handleSelectTab(tab.id)}
            >
              <span aria-hidden="true">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {activeTab === 'account' && (
        <div
          id="settings-panel-account"
          role="tabpanel"
          aria-labelledby="settings-tab-account"
          className="settings-panel-stack"
        >
          {signedOut ? (
            <section className="settings-card settings-card-signin" aria-label="Sign in required">
              <h2>Sign in to manage your account &amp; avatar</h2>
              <p>
                Avatar, display name, username and password settings need an account. You can still
                configure <strong>Voice &amp; Mic</strong> and <strong>Game Sound</strong> in the tabs above.
              </p>
              <p className="settings-hint">
                Use the Login button in the header, then come back here.
              </p>
            </section>
          ) : (
            <>
              <section className="settings-card" aria-labelledby="settings-profile-title">
                <h2 id="settings-profile-title">Profile &amp; Avatar</h2>
                <p className="settings-card-sub">
                  Choose a built-in arcade avatar or upload your own photo. Shown in the header and chats.
                </p>

                <div className="settings-avatar-block">
                  <div className="settings-avatar-current">
                    <UserAvatar
                      label={profile.displayName ?? profile.username ?? '?'}
                      avatar={profile.avatar}
                      size="lg"
                    />
                    <div className="settings-avatar-actions">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => void handleUploadAvatar(e)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={avatarBusy}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        📷 Upload Image
                      </button>
                      {profile.avatar && (
                        <button
                          type="button"
                          className="btn"
                          disabled={avatarBusy}
                          onClick={() => void handleResetAvatar()}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="settings-avatar-grid" role="radiogroup" aria-label="Avatar presets">
                    {AVATAR_PRESETS.map((preset) => {
                      const val = presetValue(preset.id);
                      const selected = profile.avatar === val;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`settings-avatar-preset ${selected ? 'settings-avatar-preset-selected' : ''}`}
                          style={{ background: preset.bg, borderColor: selected ? '#f8fafc' : preset.border }}
                          title={preset.label}
                          disabled={avatarBusy}
                          onClick={() => void handleSelectPresetAvatar(preset.id)}
                        >
                          <span aria-hidden="true">{preset.emoji}</span>
                        </button>
                      );
                    })}
                  </div>
                  {avatarMsg && <Message kind={avatarMsg.kind} text={avatarMsg.text} />}
                </div>

                <div className="settings-divider" aria-hidden="true" />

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
                <h2 id="settings-account-title">Username &amp; Password</h2>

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
                    3–20 characters: letters, digits, <code>_ . -</code>. Friends find and chat with you by this name.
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
                    <button
                      type="button"
                      className="btn"
                      disabled={sessionsBusy}
                      onClick={() => void handleRevokeOtherSessions()}
                    >
                      {sessionsBusy ? 'Signing out…' : 'Sign out other devices'}
                    </button>
                  </div>
                  {sessionsMsg && <Message kind={sessionsMsg.kind} text={sessionsMsg.text} />}
                </form>

                {!isOnlineEnabled && (
                  <p className="settings-hint">
                    Online accounts are not configured yet, so username/password are
                    kept only in this browser for now.
                  </p>
                )}
              </section>

              {profile.role === 'admin' && (
                <section className="settings-card" aria-labelledby="settings-admin-title">
                  <h2 id="settings-admin-title">Admin</h2>
                  <p className="settings-card-sub">
                    Manage accounts, lock or remove junk profiles, and moderate messages from the admin console.
                  </p>
                  <div className="settings-actions">
                    <Link to="/admin" className="btn btn-primary">Open Admin Console</Link>
                  </div>
                </section>
              )}

              <section className="settings-card" aria-labelledby="settings-data-title">
                <h2 id="settings-data-title">🔒 Your Data, Encryption &amp; Privacy Rights</h2>
                <p className="settings-card-sub">
                  Chat messages and uploaded attachments are encrypted at rest using{' '}
                  <strong>AES-256-GCM</strong> and restricted to conversation participants. You can
                  download a full copy of your retained data, withdraw consent, or request data erasure
                  under Vietnam PDPL (Law 91/2025/QH15). Records subject to mandatory statutory
                  retention (VN Cybersecurity Law &amp; Decree 53/2022) may be preserved for the
                  required period. Read our{' '}
                  <Link to="/privacy">Privacy &amp; Cybersecurity Compliance Policy</Link>.
                </p>

                <div className="settings-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={dataBusy}
                    onClick={() => void handleExportMyData()}
                  >
                    {dataBusy ? 'Preparing export…' : '⬇ Download all my data (JSON)'}
                  </button>
                </div>
                {dataMsg && <Message kind={dataMsg.kind} text={dataMsg.text} />}

                <div className="settings-divider" aria-hidden="true" />

                <form className="settings-form" onSubmit={(e) => void handleRequestErasure(e)}>
                  <label className="settings-field">
                    <span>Request type</span>
                    <select
                      className="settings-select"
                      value={requestType}
                      onChange={(e) => setRequestType(e.target.value as DataSubjectRequestType)}
                    >
                      <option value="erasure">Request account / data erasure</option>
                      <option value="withdraw_consent">Withdraw personal data processing consent</option>
                    </select>
                  </label>
                  <label className="settings-field">
                    <span>Optional note / reason</span>
                    <input
                      type="text"
                      value={eraseReason}
                      onChange={(e) => setEraseReason(e.target.value)}
                      maxLength={400}
                      placeholder="Optional details for our privacy administrator"
                    />
                  </label>
                  <label className="settings-inline-check">
                    <input
                      type="checkbox"
                      checked={anonymizeNow}
                      onChange={(e) => setAnonymizeNow(e.target.checked)}
                    />
                    <span>
                      Immediately clear my display name &amp; avatar and sign out all other devices
                    </span>
                  </label>
                  <label className="settings-field">
                    <span>Confirm current password</span>
                    <input
                      type="password"
                      value={erasePassword}
                      onChange={(e) => {
                        setErasePassword(e.target.value);
                        setEraseMsg(null);
                      }}
                      autoComplete="current-password"
                    />
                  </label>
                  <p className="settings-hint">
                    Your verified request is saved to our compliance queue and audit log. Statutory
                    cybersecurity access logs are retained for at least 12 months as required by law.
                  </p>
                  {eraseMsg && <Message kind={eraseMsg.kind} text={eraseMsg.text} />}
                  <div className="settings-actions">
                    <button type="submit" className="btn" disabled={eraseBusy}>
                      {eraseBusy
                        ? 'Submitting request…'
                        : requestType === 'withdraw_consent'
                          ? 'Submit consent withdrawal'
                          : 'Submit data erasure request'}
                    </button>
                  </div>
                </form>
              </section>
            </>
          )}
        </div>
      )}

      {activeTab === 'voice' && (
        <div
          id="settings-panel-voice"
          role="tabpanel"
          aria-labelledby="settings-tab-voice"
          className="settings-panel-stack"
        >
          <section id="voice" className="settings-card" aria-labelledby="settings-voice-title">
            <h2 id="settings-voice-title">🎙 Voice, Mic Check &amp; Discord Noise Filter</h2>
            <p className="settings-card-sub">
              Centralized voice settings for all 1-1 chats, groups, and screen share audio. All volume
              controls support 0%–200% amplification (default 100%).
            </p>

            {/* Input & Output Audio Devices */}
            <div className="settings-device-box">
              <div className="settings-device-grid">
                <label className="settings-field">
                  <span>🎙 Input Device (Microphone)</span>
                  <select
                    className="settings-select"
                    value={voice.inputDeviceId}
                    onChange={(e) => handleVoicePatch({ inputDeviceId: e.target.value })}
                    aria-label="Input device (microphone)"
                  >
                    <option value="">System Default</option>
                    {voice.inputDeviceId &&
                      !audioDevices.inputs.some((d) => d.deviceId === voice.inputDeviceId) && (
                        <option value={voice.inputDeviceId}>Saved Microphone (disconnected)</option>
                      )}
                    {audioDevices.inputs.map((device) => (
                      <option key={device.deviceId} value={device.deviceId}>
                        {device.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="settings-field">
                  <span>🔊 Output Device (Speaker / Headphones)</span>
                  <select
                    className="settings-select"
                    value={audioDevices.supportsOutputSelection ? voice.outputDeviceId : ''}
                    disabled={!audioDevices.supportsOutputSelection}
                    onChange={(e) => handleVoicePatch({ outputDeviceId: e.target.value })}
                    aria-label="Output device (speaker)"
                  >
                    <option value="">System Default</option>
                    {audioDevices.supportsOutputSelection &&
                      voice.outputDeviceId &&
                      !audioDevices.outputs.some((d) => d.deviceId === voice.outputDeviceId) && (
                        <option value={voice.outputDeviceId}>Saved Speaker (disconnected)</option>
                      )}
                    {audioDevices.supportsOutputSelection &&
                      audioDevices.outputs.map((device) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label}
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              <div className="settings-device-foot">
                <p className="settings-hint">
                  {!audioDevices.supportsOutputSelection
                    ? 'Output device routing is managed by your OS on this browser; microphone input can still be chosen.'
                    : !audioDevices.labelsUnlocked
                      ? 'Click "Detect Devices" (or Check Mic) once to display full hardware names.'
                      : 'Device changes apply immediately to active chats, screen audio, and Mic Check.'}
                </p>
                <div className="settings-device-actions">
                  <button
                    type="button"
                    className="btn settings-device-btn"
                    disabled={speakerTesting}
                    onClick={() => void handleTestSpeaker()}
                    title="Play a short test chime on the selected output speaker"
                  >
                    {speakerTesting ? '🔊 Playing…' : '🔊 Test Speaker'}
                  </button>
                  <button
                    type="button"
                    className="btn settings-device-btn"
                    disabled={devicesBusy}
                    onClick={() => void refreshAudioDevices(!audioDevices.labelsUnlocked)}
                    title={
                      audioDevices.labelsUnlocked
                        ? 'Re-scan connected audio devices'
                        : 'Request permission to show full hardware device names'
                    }
                  >
                    {devicesBusy
                      ? 'Scanning…'
                      : audioDevices.labelsUnlocked
                        ? '🔄 Refresh'
                        : '🔓 Detect Devices'}
                  </button>
                </div>
              </div>
            </div>

            {/* Mic Check (Self-monitoring loopback) */}
            <div className="settings-mic-check-box">
              <div className="settings-mic-check-head">
                <div>
                  <strong>Check Your Microphone</strong>
                  <p className="settings-hint">
                    Hear your own processed voice live to test mic clarity, volume, and noise filtering.
                    Use headphones to avoid speaker feedback.
                  </p>
                </div>
                <button
                  type="button"
                  className={`btn ${micTesting ? 'btn-primary' : ''}`}
                  onClick={() => void handleToggleMicTest()}
                >
                  {micTesting ? '⏹ Stop Check' : '🎙 Check Mic'}
                </button>
              </div>

              <label className="settings-inline-check">
                <input
                  type="checkbox"
                  checked={hearSelf}
                  onChange={(e) => handleToggleHearSelf(e.target.checked)}
                />
                <span>🔊 Hear my own voice while checking mic (loopback monitor)</span>
              </label>

              <div className="settings-mic-meter" aria-label="Microphone input level">
                {micTesting && voice.noiseGate && (
                  <div
                    className="settings-mic-floor"
                    style={{ width: `${noiseFloorPercent}%` }}
                    title={`Detected room noise floor: ${Math.round(micNoiseFloorDb)} dB`}
                  />
                )}
                <div
                  className={`settings-mic-fill ${micSpeaking ? 'settings-mic-fill-live' : ''}`}
                  style={{ width: `${micTesting ? meterPercent : 0}%` }}
                />
                {voice.noiseGate && (
                  <div
                    className="settings-mic-threshold"
                    style={{ left: `${thresholdPercent}%` }}
                    title={
                      voice.autoSensitivity
                        ? `Adaptive gate threshold: ${Math.round(activeGateThreshold)} dB`
                        : `Manual gate threshold: ${voice.noiseGateThresholdDb} dB`
                    }
                  />
                )}
              </div>
              <p className="settings-hint">
                {micTesting
                  ? micSpeaking
                    ? `Voice active (${Math.round(micDb)} dB · Room floor ${Math.round(micNoiseFloorDb)} dB · 12ms lookahead active)`
                    : micClickBlocked
                      ? `Keyboard/click impulse blocked (${Math.round(micDb)} dB · Room floor ${Math.round(micNoiseFloorDb)} dB)`
                      : `Filtered quiet (${Math.round(micDb)} dB · Room floor ${Math.round(micNoiseFloorDb)} dB · Gate ${Math.round(activeGateThreshold)} dB)`
                  : 'Press "Check Mic" and speak normally — adaptive noise floor & 12ms lookahead prevent clipped words.'}
              </p>
              {micTestError && <Message kind="error" text={micTestError} />}
            </div>

            {/* 0%-200% Volume Sliders */}
            <label className="settings-field">
              <span className="settings-label">
                <span>🎙 Microphone input volume</span>
                <span className="settings-value">{Math.round(voice.micVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={Math.round(voice.micVolume * 100)}
                onChange={(e) => handleVoicePatch({ micVolume: Number(e.target.value) / 100 })}
                aria-label="Microphone input volume"
              />
            </label>

            <label className="settings-field">
              <span className="settings-label">
                <span>🔊 Default speaker volume</span>
                <span className="settings-value">{Math.round(voice.outputVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={Math.round(voice.outputVolume * 100)}
                onChange={(e) => handleVoicePatch({ outputVolume: Number(e.target.value) / 100 })}
                aria-label="Default speaker volume"
              />
            </label>

            <label className="settings-field">
              <span className="settings-label">
                <span>🖥 Screen share audio volume</span>
                <span className="settings-value">{Math.round(voice.screenAudioVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={Math.round(voice.screenAudioVolume * 100)}
                onChange={(e) => handleVoicePatch({ screenAudioVolume: Number(e.target.value) / 100 })}
                aria-label="Screen share audio volume"
              />
            </label>

            <div className="settings-divider" aria-hidden="true" />

            {/* Discord-default Noise Filtering */}
            <div className="settings-toggle-list">
              <label className="settings-toggle-row">
                <span className="settings-toggle-info">
                  <strong>Speech-only voice isolation</strong>
                  <span>Focuses strictly on human vocal frequencies and blocks system/YouTube bleed.</span>
                </span>
                <input
                  type="checkbox"
                  checked={voice.voiceIsolation}
                  onChange={(e) => handleVoicePatch({ voiceIsolation: e.target.checked })}
                />
              </label>

              <label className="settings-toggle-row">
                <span className="settings-toggle-info">
                  <strong>Echo cancellation</strong>
                  <span>Prevents game audio, videos, and speakers from feeding back into your mic.</span>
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
                  <span>Filters steady background noise, fans, and low-frequency desk rumble.</span>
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
                  <span>Balances quiet and loud speech with a smooth Discord-style dynamics compressor.</span>
                </span>
                <input
                  type="checkbox"
                  checked={voice.autoGainControl}
                  onChange={(e) => handleVoicePatch({ autoGainControl: e.target.checked })}
                />
              </label>

              <label className="settings-toggle-row">
                <span className="settings-toggle-info">
                  <strong>Keyboard &amp; mouse click suppression</strong>
                  <span>Rejects sharp short keystrokes and clicks while 12ms lookahead keeps first syllables intact.</span>
                </span>
                <input
                  type="checkbox"
                  checked={voice.clickSuppression}
                  onChange={(e) => handleVoicePatch({ clickSuppression: e.target.checked })}
                />
              </label>

              <label className="settings-toggle-row">
                <span className="settings-toggle-info">
                  <strong>Voice activity noise gate</strong>
                  <span>Silences ambient room noise automatically whenever you pause speaking.</span>
                </span>
                <input
                  type="checkbox"
                  checked={voice.noiseGate}
                  onChange={(e) => handleVoicePatch({ noiseGate: e.target.checked })}
                />
              </label>

              {voice.noiseGate && (
                <label className="settings-toggle-row">
                  <span className="settings-toggle-info">
                    <strong>Auto sensitivity (adaptive noise floor)</strong>
                    <span>Automatically tracks fans, AC, and room hum — turn off to set a fixed dB threshold.</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={voice.autoSensitivity}
                    onChange={(e) => handleVoicePatch({ autoSensitivity: e.target.checked })}
                  />
                </label>
              )}
            </div>

            {/* Noise Filter Strength (0%-100%, default 75% Optimal) */}
            <label className="settings-field">
              <span className="settings-label">
                <span>🛡 Noise filter strength</span>
                <span className="settings-value">
                  {Math.round(voice.noiseFilterStrength)}% ·{' '}
                  {voice.noiseFilterStrength >= 85
                    ? 'Maximum'
                    : voice.noiseFilterStrength >= 65
                      ? 'Optimal (Default)'
                      : voice.noiseFilterStrength >= 35
                        ? 'Balanced'
                        : 'Light'}
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(voice.noiseFilterStrength)}
                onChange={(e) => handleVoicePatch({ noiseFilterStrength: Number(e.target.value) })}
                aria-label="Noise filter strength"
              />
            </label>

            {voice.noiseGate && (
              <label className="settings-field">
                <span className="settings-label">
                  <span>🎚 Input sensitivity threshold</span>
                  <span className="settings-value">
                    {voice.autoSensitivity
                      ? `Auto (${Math.round(activeGateThreshold)} dB)`
                      : `${voice.noiseGateThresholdDb} dB`}
                  </span>
                </span>
                <input
                  type="range"
                  min={-65}
                  max={-20}
                  step={1}
                  value={
                    voice.autoSensitivity
                      ? Math.round(activeGateThreshold)
                      : voice.noiseGateThresholdDb
                  }
                  onChange={(e) =>
                    handleVoicePatch({
                      autoSensitivity: false,
                      noiseGateThresholdDb: Number(e.target.value),
                    })
                  }
                  aria-label="Noise gate threshold"
                />
              </label>
            )}

            <div className="settings-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const prevInputId = voice.inputDeviceId;
                  const next = resetVoiceSettings();
                  setVoice(next);
                  if (prevInputId !== next.inputDeviceId && micHandleRef.current) {
                    void startMicCheckWith(next);
                  } else {
                    micHandleRef.current?.updateSettings(next);
                  }
                  playSfx('click');
                }}
              >
                Reset Discord defaults
              </button>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'sound' && (
        <div
          id="settings-panel-sound"
          role="tabpanel"
          aria-labelledby="settings-tab-sound"
          className="settings-panel-stack"
        >
          <section className="settings-card" aria-labelledby="settings-audio-title">
            <h2 id="settings-audio-title">🌙 Celestial Music &amp; Game Sound</h2>
            <p className="settings-card-sub">
              Default soundtrack follows the starry astrology theme. Pick any track below or turn on
              Shuffle to drift through the night-sky playlist.
            </p>

            {/* Now Playing + Shuffle / Next controls */}
            {(() => {
              const currentMeta = getMusicTrackMeta(nowPlayingId);
              return (
                <div className="settings-music-player">
                  <div className="settings-music-now">
                    <span className="settings-music-badge" aria-hidden="true">
                      ✦
                    </span>
                    <div className="settings-music-now-info">
                      <span className="settings-music-now-kicker">
                        {audio.musicShuffle ? 'Now Playing · Shuffle ON' : 'Now Playing'}
                      </span>
                      <strong className="settings-music-now-title">{currentMeta.title}</strong>
                      <span className="settings-music-now-meta">
                        {currentMeta.artist} · {currentMeta.duration}
                      </span>
                    </div>
                  </div>
                  <div className="settings-music-controls">
                    <button
                      type="button"
                      className={`btn settings-music-btn ${audio.musicShuffle ? 'btn-primary' : ''}`}
                      aria-pressed={audio.musicShuffle}
                      onClick={() => handleToggleShuffle(!audio.musicShuffle)}
                    >
                      🔀 {audio.musicShuffle ? 'Shuffle: On' : 'Shuffle'}
                    </button>
                    <button
                      type="button"
                      className="btn settings-music-btn"
                      onClick={handleNextTrack}
                    >
                      ⏭ Next
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="settings-music-list" role="radiogroup" aria-label="Background music tracks">
              {MUSIC_CATALOG.map((track) => {
                const isPlaying = nowPlayingId === track.id;
                const isPicked = !audio.musicShuffle && audio.musicTrackId === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    role="radio"
                    aria-checked={isPlaying || isPicked}
                    className={`settings-music-track ${isPlaying ? 'settings-music-track-active' : ''}`}
                    onClick={() => handleSelectMusicTrack(track.id)}
                  >
                    <span className="settings-music-track-icon" aria-hidden="true">
                      {isPlaying ? '♪' : track.theme === 'astrology' ? '✦' : '🎮'}
                    </span>
                    <span className="settings-music-track-body">
                      <span className="settings-music-track-top">
                        <strong>{track.title}</strong>
                        <span className="settings-music-track-time">{track.duration}</span>
                      </span>
                      <span className="settings-music-track-sub">
                        {track.mood} · {track.artist}
                      </span>
                    </span>
                    {isPlaying && <span className="settings-music-pill">Playing</span>}
                  </button>
                );
              })}
            </div>

            <div className="settings-divider" aria-hidden="true" />

            <label className="settings-field">
              <span className="settings-label">
                <span>🎵 Music volume</span>
                <span className="settings-value">
                  {musicMutedByVoice
                    ? `0% (Auto-muted during voice · saved ${Math.round(audio.musicVolume * 100)}%)`
                    : `${Math.round(audio.musicVolume * 100)}%`}
                </span>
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
                  setNowPlayingId(getCurrentPlayingTrackId());
                  playSfx('click');
                }}
              >
                Reset sound
              </button>
              <Link to="/" className="btn btn-primary">
                <span aria-hidden="true">🏠</span> Home
              </Link>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
