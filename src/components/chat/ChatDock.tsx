import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AuthModal } from '@/components/AuthModal';
import { UserAvatar } from '@/components/UserAvatar';
import { normalizeChatUsername, searchChatPeers, type ChatPeer } from '@/lib/chat';
import { createGameStorage } from '@/lib/storage';
import { useChat, type OpenChat } from './ChatProvider';
import './Chat.css';

const chatUiStorage = createGameStorage('chat');
const RAIL_TOP_KEY = 'railTop';
const DEFAULT_RAIL_TOP = 76;
const MIN_RAIL_TOP = 72;
const RAIL_BTN_HEIGHT = 56;
const RAIL_BOTTOM_MARGIN = 12;
const DRAG_THRESHOLD_PX = 6;

function clampRailTop(value: number): number {
  if (typeof window === 'undefined') return DEFAULT_RAIL_TOP;
  const maxTop = Math.max(MIN_RAIL_TOP, window.innerHeight - RAIL_BTN_HEIGHT - RAIL_BOTTOM_MARGIN);
  if (!Number.isFinite(value)) return DEFAULT_RAIL_TOP;
  return Math.round(Math.min(maxTop, Math.max(MIN_RAIL_TOP, value)));
}

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function isCompactViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 759px)').matches;
}

function stopGameHotkeys(event: KeyboardEvent<HTMLElement>): void {
  // Prevent typing in chat inputs from bubbling up to window game listeners (Snake, Block Stack, etc.).
  event.nativeEvent.stopPropagation();
}

/** Monitor with upward arrow: universally recognizable Share Screen icon. */
function ShareScreenIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8" />
      <path d="M12 17v4" />
      <path d="M12 13V7" />
      <path d="m9 10 3-3 3 3" />
    </svg>
  );
}

/** Single circle knob sliding on a horizontal bar: intuitive volume adjustment icon. */
function VolumeSliderIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="3" y1="12" x2="21" y2="12" />
      <circle cx="14" cy="12" r="4" fill="currentColor" />
    </svg>
  );
}

function ScreenVideo({ stream, className }: { stream: MediaStream; className: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => undefined);
    return () => {
      el.srcObject = null;
    };
  }, [stream]);

  // Always muted on the <video> tag: screen system audio is played by VoiceRoomSession's dedicated audio chain!
  return <video ref={videoRef} className={className} autoPlay playsInline muted />;
}

function ChatWindow({ chat }: { chat: OpenChat }) {
  const {
    me,
    online,
    canChat,
    messagesFor,
    sendMessage,
    addGroupMember,
    closeChat,
    toggleChat,
    markRead,
    unreadFor,
    setPanelOpen,
    toggleLocalMicFor,
    toggleLocalSpeakerFor,
    isLocalSpeakerOn,
    switchVoiceFocusTo,
    userVolumeFor,
    setUserVolumeFor,
    toggleScreenShareFor,
    toggleShareAudioFor,
    toggleRemoteScreenAudioFor,
    voiceFor,
    unlockVoiceFor,
    avatarForUsername,
  } = useChat();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [micBusy, setMicBusy] = useState(false);
  const [screenBusy, setScreenBusy] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [dmVolumeOpen, setDmVolumeOpen] = useState(false);
  const [screenExpanded, setScreenExpanded] = useState(false);
  const [newMember, setNewMember] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isGroup = chat.kind === 'group';
  const list = messagesFor(chat.key);
  const unread = unreadFor(chat.key);
  const voice = voiceFor(chat.key);
  const speakerOn = isLocalSpeakerOn(chat.key);
  const peerNeedsAccount = !isGroup && online && !chat.userId;
  const dmAvatar = !isGroup ? (chat.avatar ?? avatarForUsername(chat.username)) : null;

  useEffect(() => {
    if (chat.collapsed || document.visibilityState !== 'visible') return;
    markRead(chat.key);
  }, [chat.collapsed, chat.key, list.length, markRead]);

  useEffect(() => {
    if (chat.collapsed) return;
    const element = listRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [chat.collapsed, list.length]);

  useEffect(() => {
    if (chat.collapsed || chat.focusSeq <= 0) return;
    inputRef.current?.focus();
  }, [chat.collapsed, chat.focusSeq]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !chat.collapsed) markRead(chat.key);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [chat.collapsed, chat.key, markRead]);

  useEffect(() => {
    if (!voice.remoteScreen) setScreenExpanded(false);
  }, [voice.remoteScreen]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !draft.trim()) return;
    setBusy(true);
    setStatus(null);
    const error = await sendMessage(chat.key, draft);
    setBusy(false);
    if (error) {
      setStatus(error);
    } else {
      setDraft('');
      inputRef.current?.focus();
    }
  };

  const handleToggleMic = async () => {
    if (micBusy || !canChat) return;
    setMicBusy(true);
    await toggleLocalMicFor(chat.key);
    setMicBusy(false);
  };

  const handleToggleScreen = async () => {
    if (screenBusy || !canChat) return;
    setScreenBusy(true);
    await toggleScreenShareFor(chat.key);
    setScreenBusy(false);
  };

  const handleAddMember = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (addingMember || !newMember.trim()) return;
    setAddingMember(true);
    setMemberError(null);
    const err = await addGroupMember(chat.key, newMember);
    setAddingMember(false);
    if (err) setMemberError(err);
    else setNewMember('');
  };

  let voiceLabel = 'Voice ready';
  let voiceTone: 'idle' | 'live' | 'muted' | 'connecting' = 'idle';

  if (voice.micOn && voice.remoteMicOn) {
    const count = voice.remoteActivePeers.length + 1;
    voiceLabel =
      voice.status === 'connected'
        ? isGroup
          ? `Group voice (${count} live)`
          : 'Voice live (2-way)'
        : 'Connecting voice…';
    voiceTone = voice.status === 'connected' ? 'live' : 'connecting';
  } else if (voice.micOn) {
    voiceLabel = voice.localSpeaking ? 'Mic ON · Speaking' : 'Mic ON · Voice only';
    voiceTone = 'live';
  } else if (voice.remoteMicOn) {
    const speakers =
      voice.remoteSpeakingPeers.length > 0
        ? voice.remoteSpeakingPeers
        : voice.remoteActivePeers;
    const who =
      speakers.length > 1
        ? `${speakers[0]} +${speakers.length - 1}`
        : speakers[0] ?? chat.title;
    if (!speakerOn) {
      voiceLabel = `${who} on voice (Speaker OFF)`;
      voiceTone = 'muted';
    } else if (voice.pausedByOtherRoom) {
      voiceLabel = `${who} on voice (paused)`;
      voiceTone = 'connecting';
    } else {
      voiceLabel = voice.remoteSpeaking ? `${who} speaking…` : `${who} on voice`;
      voiceTone = 'live';
    }
  } else if (!speakerOn) {
    voiceLabel = 'Speaker OFF';
    voiceTone = 'muted';
  }

  const speakingSet = new Set(voice.remoteSpeakingPeers.map((u) => u.toLowerCase()));
  const activeMicSet = new Set(voice.remoteActivePeers.map((u) => u.toLowerCase()));
  const dmPeerVolPct = Math.round(userVolumeFor(chat.username) * 100);

  return (
    <>
      <section
        className={`chat-window ${isGroup ? 'chat-window-group' : ''} ${chat.collapsed ? 'chat-window-collapsed' : ''}`}
        aria-label={isGroup ? `Group chat ${chat.title}` : `Chat with ${chat.title}`}
        onKeyDown={stopGameHotkeys}
      >
        <header
          className={`chat-window-head ${isGroup ? 'chat-window-head-group' : ''}`}
          onClick={() => {
            if (chat.collapsed) toggleChat(chat.key);
          }}
        >
          <button
            type="button"
            className="chat-window-btn chat-window-back"
            aria-label="Back to chat list"
            onClick={(event) => {
              event.stopPropagation();
              setPanelOpen(true);
            }}
          >
            ‹
          </button>
          <UserAvatar
            label={chat.title}
            avatar={dmAvatar}
            isGroup={isGroup}
            active={!chat.collapsed}
            speaking={voice.remoteSpeaking}
          />
          <span className="chat-window-title">
            <span className="chat-window-name" title={chat.displayName ?? chat.title}>
              {chat.title}
            </span>
            {isGroup && (
              <button
                type="button"
                className={`chat-member-chip ${membersOpen ? 'chat-member-chip-open' : ''}`}
                title="View group members & adjust per-user volume (0%-200%)"
                onClick={(event) => {
                  event.stopPropagation();
                  if (chat.collapsed) toggleChat(chat.key);
                  setMembersOpen((prev) => !prev);
                }}
              >
                👥 {chat.members.length}
              </button>
            )}
            {chat.collapsed && (voice.micOn || voice.remoteMicOn) && (
              <span className="chat-voice-pill" title="Voice active">
                🎙
              </span>
            )}
            {chat.collapsed && (voice.screenSharing || voice.remoteScreen) && (
              <span className="chat-voice-pill chat-screen-pill" title="Screen sharing">
                <ShareScreenIcon size={11} />
              </span>
            )}
            {chat.collapsed && unread > 0 && (
              <span className="chat-unread-dot">{unread > 9 ? '9+' : unread}</span>
            )}
          </span>
          <span className="chat-window-actions">
            <button
              type="button"
              className="chat-window-btn"
              aria-label={chat.collapsed ? `Expand ${chat.title}` : `Minimize ${chat.title}`}
              onClick={(event) => {
                event.stopPropagation();
                toggleChat(chat.key);
              }}
            >
              {chat.collapsed ? '▴' : '▾'}
            </button>
            <button
              type="button"
              className="chat-window-btn"
              aria-label={`Close ${chat.title}`}
              onClick={(event) => {
                event.stopPropagation();
                closeChat(chat.key);
              }}
            >
              ✕
            </button>
          </span>
        </header>

        {!chat.collapsed && (
          <>
            <div className="chat-voice-bar">
              {voice.autoplayBlocked ? (
                <button
                  type="button"
                  className="chat-voice-unlock"
                  onClick={() => unlockVoiceFor(chat.key)}
                >
                  🔊 Tap to hear audio
                </button>
              ) : voice.pausedByOtherRoom && voice.remoteMicOn ? (
                <button
                  type="button"
                  className="chat-voice-unlock"
                  onClick={() => switchVoiceFocusTo(chat.key)}
                  title="Another chat currently holds voice focus — click to switch audio here"
                >
                  🔊 Switch voice here
                </button>
              ) : (
                <span className={`chat-voice-status chat-voice-status-${voiceTone}`}>
                  <span
                    className={`chat-voice-dot ${voice.localSpeaking || voice.remoteSpeaking ? 'chat-voice-dot-speaking' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="chat-voice-label">{voiceLabel}</span>
                </span>
              )}

              <span className="chat-voice-controls">
                <button
                  type="button"
                  className={`chat-voice-btn ${voice.micOn ? 'chat-voice-btn-mic-on' : ''} ${voice.localSpeaking ? 'chat-voice-btn-speaking' : ''}`}
                  aria-label={
                    voice.micOn
                      ? `Turn off voice mic for ${chat.title}`
                      : `Turn on voice mic for ${chat.title}`
                  }
                  aria-pressed={voice.micOn}
                  title={
                    voice.micOn
                      ? `Mic ON in ${chat.title} (click to turn off)`
                      : `Turn ON Mic in ${chat.title}`
                  }
                  disabled={!canChat || micBusy}
                  onClick={() => void handleToggleMic()}
                >
                  {micBusy ? '…' : '🎙'}
                </button>
                <button
                  type="button"
                  className={`chat-voice-btn ${
                    speakerOn && !voice.pausedByOtherRoom
                      ? 'chat-voice-btn-spk-on'
                      : voice.pausedByOtherRoom
                        ? 'chat-voice-btn-dimmed'
                        : 'chat-voice-btn-spk-off'
                  }`}
                  aria-label={
                    speakerOn
                      ? `Mute speaker for ${chat.title}`
                      : `Unmute speaker for ${chat.title}`
                  }
                  aria-pressed={speakerOn}
                  title={
                    voice.pausedByOtherRoom
                      ? 'Audio paused by another active voice chat — click to switch speaker here'
                      : speakerOn
                        ? `Speaker ON for ${chat.title}`
                        : `Speaker OFF for ${chat.title}`
                  }
                  onClick={() => toggleLocalSpeakerFor(chat.key)}
                >
                  {speakerOn ? '🔊' : '🔇'}
                </button>
                <button
                  type="button"
                  className={`chat-voice-btn ${voice.screenSharing ? 'chat-voice-btn-screen-on' : ''}`}
                  aria-label={
                    voice.screenSharing
                      ? 'Stop sharing screen'
                      : `Share screen in ${chat.title}`
                  }
                  aria-pressed={voice.screenSharing}
                  title={voice.screenSharing ? 'Stop screen share' : 'Share screen (with system audio option)'}
                  disabled={!canChat || screenBusy}
                  onClick={() => void handleToggleScreen()}
                >
                  {screenBusy ? '…' : <ShareScreenIcon />}
                </button>
                {isGroup ? (
                  <button
                    type="button"
                    className={`chat-voice-btn ${membersOpen ? 'chat-voice-btn-active' : ''}`}
                    aria-label="Group members and per-user volume"
                    aria-expanded={membersOpen}
                    title="Members & per-user volume (0%-200%)"
                    onClick={() => setMembersOpen((prev) => !prev)}
                  >
                    <VolumeSliderIcon />
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`chat-voice-btn ${dmVolumeOpen ? 'chat-voice-btn-active' : ''}`}
                    aria-label={`Adjust volume for ${chat.username}`}
                    aria-expanded={dmVolumeOpen}
                    title={`Adjust ${chat.username}'s volume (0%-200%)`}
                    onClick={() => setDmVolumeOpen((prev) => !prev)}
                  >
                    <VolumeSliderIcon />
                  </button>
                )}
              </span>
            </div>

            {voice.error && (
              <p className="chat-voice-error" role="alert">
                {voice.error}
              </p>
            )}

            {/* Always-visible compact members bar in Group chats */}
            {isGroup && (
              <button
                type="button"
                className="chat-group-strip"
                onClick={() => setMembersOpen((prev) => !prev)}
                aria-expanded={membersOpen}
                title="Click to view members, add friends, and adjust each member's volume (0%-200%)"
              >
                <span className="chat-group-strip-names">
                  Members ({chat.members.length}):{' '}
                  {chat.members
                    .map((m) =>
                      me && m.username.toLowerCase() === me.toLowerCase()
                        ? `${m.username} (you)`
                        : m.username,
                    )
                    .join(', ')}
                </span>
                <span className="chat-group-strip-caret" aria-hidden="true">
                  {membersOpen ? '▴' : '▾'}
                </span>
              </button>
            )}

            {/* Group Members + Individual Volume Controls (0%-200%) + Add Member */}
            {isGroup && membersOpen && (
              <div className="chat-group-members">
                <ul className="chat-group-member-rows">
                  {chat.members.map((member) => {
                    const lower = member.username.toLowerCase();
                    const isMe = me != null && lower === me.toLowerCase();
                    const volPct = Math.round(userVolumeFor(member.username) * 100);
                    const isSpeaking = isMe ? voice.localSpeaking : speakingSet.has(lower);
                    const isMicLive = isMe ? voice.micOn : activeMicSet.has(lower);
                    return (
                      <li key={lower} className="chat-group-member-row">
                        <div className="chat-group-member-info">
                          <UserAvatar
                            label={member.username}
                            avatar={avatarForUsername(member.username)}
                            size="xs"
                            speaking={isSpeaking}
                          />
                          <span className="chat-group-member-name">
                            @{member.username}
                            {isMe && <span className="chat-group-you-tag"> (you)</span>}
                          </span>
                          {isMicLive && (
                            <span className="chat-voice-pill" title="Mic ON">
                              🎙
                            </span>
                          )}
                        </div>
                        {!isMe && (
                          <label className="chat-member-vol">
                            <input
                              type="range"
                              min={0}
                              max={200}
                              step={5}
                              value={volPct}
                              onChange={(e) =>
                                setUserVolumeFor(member.username, Number(e.target.value) / 100)
                              }
                              aria-label={`Volume for ${member.username}`}
                            />
                            <span className="chat-member-vol-val">{volPct}%</span>
                          </label>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <form
                  className="chat-group-add-form"
                  onSubmit={(event) => void handleAddMember(event)}
                >
                  <input
                    type="text"
                    className="chat-group-add-input"
                    value={newMember}
                    maxLength={21}
                    onChange={(e) => {
                      setNewMember(e.target.value);
                      setMemberError(null);
                    }}
                    placeholder="Add @username to group…"
                    aria-label="Add username to group"
                    disabled={addingMember}
                  />
                  <button
                    type="submit"
                    className="btn chat-group-add-btn"
                    disabled={addingMember || !newMember.trim()}
                  >
                    + Add
                  </button>
                </form>
                {memberError && (
                  <p className="chat-new-error" role="status">
                    {memberError}
                  </p>
                )}
              </div>
            )}

            {/* Personal 1-1 Peer Volume Slider (0%-200%) */}
            {!isGroup && dmVolumeOpen && (
              <div className="chat-dm-volume">
                <label className="chat-voice-slider">
                  <span className="chat-voice-slider-row">
                    <span>@{chat.username} speaker volume</span>
                    <span className="chat-member-vol-val">{dmPeerVolPct}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={5}
                    value={dmPeerVolPct}
                    onChange={(e) =>
                      setUserVolumeFor(chat.username, Number(e.target.value) / 100)
                    }
                    aria-label={`Volume for ${chat.username}`}
                  />
                </label>
              </div>
            )}

            {/* Local Screen Share Controls (separate System Audio toggle, never from mic) */}
            {voice.screenSharing && (
              <div className="chat-screen-banner">
                <span className="chat-screen-banner-text">
                  <ShareScreenIcon size={13} />
                  <span>
                    Sharing screen
                    {!voice.screenHasAudio && ' · no system audio'}
                  </span>
                </span>
                <span className="chat-screen-banner-actions">
                  {voice.screenHasAudio && (
                    <button
                      type="button"
                      className={`chat-screen-audio-btn ${voice.screenAudioEnabled ? 'chat-screen-audio-on' : 'chat-screen-audio-off'}`}
                      onClick={() => toggleShareAudioFor(chat.key)}
                      title="Toggle sharing system audio (separate from your mic)"
                    >
                      {voice.screenAudioEnabled ? '🔊 Share Audio' : '🔇 Audio Off'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="chat-screen-stop-btn"
                    onClick={() => void handleToggleScreen()}
                  >
                    Stop
                  </button>
                </span>
              </div>
            )}

            {/* Incoming Remote Screen Share Preview (with independent Screen Audio toggle + Expand) */}
            {voice.remoteScreen && (
              <div className="chat-screen-stage">
                <ScreenVideo
                  stream={voice.remoteScreen.stream}
                  className="chat-screen-video"
                />
                <div className="chat-screen-stage-bar">
                  <span className="chat-screen-stage-label">
                    <ShareScreenIcon size={13} />
                    <span>@{voice.remoteScreen.from}&apos;s screen</span>
                  </span>
                  <span className="chat-screen-banner-actions">
                    {voice.remoteScreen.hasAudio && (
                      <button
                        type="button"
                        className={`chat-screen-audio-btn ${
                          voice.remoteScreenAudioEnabled && voice.remoteScreen.sharerAudioEnabled
                            ? 'chat-screen-audio-on'
                            : 'chat-screen-audio-off'
                        }`}
                        disabled={!voice.remoteScreen.sharerAudioEnabled}
                        onClick={() => toggleRemoteScreenAudioFor(chat.key)}
                        title={
                          voice.remoteScreen.sharerAudioEnabled
                            ? 'Toggle screen share system audio (independent of voice speaker)'
                            : 'Sharer muted screen audio'
                        }
                      >
                        {!voice.remoteScreen.sharerAudioEnabled
                          ? '🔇 Sharer muted'
                          : voice.remoteScreenAudioEnabled
                            ? '🔊 Screen Audio'
                            : '🔇 Screen Muted'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="chat-screen-expand-btn"
                      onClick={() => setScreenExpanded(true)}
                      title="Expand shared screen"
                    >
                      ⛶
                    </button>
                  </span>
                </div>
              </div>
            )}

            <div className="chat-window-messages" ref={listRef}>
              {list.length === 0 ? (
                <p className="chat-window-empty">
                  {peerNeedsAccount
                    ? `${chat.title} needs to sign in before you can chat online.`
                    : isGroup
                      ? `Group "${chat.title}" is ready 👋`
                      : `Say hi to ${chat.title} 👋`}
                </p>
              ) : (
                list.map((message) => {
                  const mine =
                    me != null && message.fromUsername.toLowerCase() === me.toLowerCase();
                  return (
                    <div
                      key={message.id}
                      className={`chat-bubble ${mine ? 'chat-bubble-mine' : ''}`}
                    >
                      {isGroup && !mine && (
                        <span className="chat-bubble-sender">@{message.fromUsername}</span>
                      )}
                      <p className="chat-bubble-text">{message.body}</p>
                      <span className="chat-bubble-time">{formatClock(message.createdAt)}</span>
                    </div>
                  );
                })
              )}
            </div>

            <form className="chat-window-composer" onSubmit={(event) => void handleSubmit(event)}>
              <input
                ref={inputRef}
                type="text"
                className="chat-composer-input"
                value={draft}
                maxLength={1000}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={
                  !canChat
                    ? 'Sign in to chat…'
                    : peerNeedsAccount
                      ? 'Player not signed in'
                      : isGroup
                        ? `Message ${chat.title}…`
                        : 'Message…'
                }
                aria-label={`Message ${chat.title}`}
                disabled={!canChat || busy}
              />
              <button
                type="submit"
                className="btn btn-primary chat-send-btn"
                disabled={!canChat || busy || !draft.trim()}
              >
                Send
              </button>
            </form>
            {status && (
              <p className="chat-window-status" role="status">
                {status}
              </p>
            )}
            <p className="chat-window-note">Messages are permanently deleted 24 hours after sending.</p>
          </>
        )}
      </section>

      {screenExpanded &&
        voice.remoteScreen &&
        createPortal(
          <div
            className="chat-screen-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${voice.remoteScreen.from}'s shared screen`}
            onClick={() => setScreenExpanded(false)}
          >
            <div className="chat-screen-modal-box" onClick={(e) => e.stopPropagation()}>
              <div className="chat-screen-modal-head">
                <span className="chat-screen-modal-title">
                  <ShareScreenIcon size={16} />
                  <span>@{voice.remoteScreen.from}&apos;s screen</span>
                </span>
                <div className="chat-screen-banner-actions">
                  {voice.remoteScreen.hasAudio && voice.remoteScreen.sharerAudioEnabled && (
                    <button
                      type="button"
                      className={`chat-screen-audio-btn ${
                        voice.remoteScreenAudioEnabled
                          ? 'chat-screen-audio-on'
                          : 'chat-screen-audio-off'
                      }`}
                      onClick={() => toggleRemoteScreenAudioFor(chat.key)}
                    >
                      {voice.remoteScreenAudioEnabled ? '🔊 Screen Audio ON' : '🔇 Screen Audio OFF'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost chat-icon-btn"
                    onClick={() => setScreenExpanded(false)}
                    aria-label="Close expanded screen"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <ScreenVideo
                stream={voice.remoteScreen.stream}
                className="chat-screen-modal-video"
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export function ChatDock() {
  const {
    me,
    canChat,
    online,
    panelOpen,
    setPanelOpen,
    conversations,
    openChats,
    openChat,
    openGroupChat,
    startChatByUsername,
    createGroup,
    removeConversation,
    unreadFor,
    totalUnread,
    activeVoiceCount,
  } = useChat();

  const [target, setTarget] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [suggestions, setSuggestions] = useState<ChatPeer[]>([]);
  const [authOpen, setAuthOpen] = useState(false);

  // Create Group form state
  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupMemberInput, setGroupMemberInput] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [groupSuggestions, setGroupSuggestions] = useState<ChatPeer[]>([]);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);

  // Draggable rail button state (default top-right below Header)
  const [railTop, setRailTop] = useState<number>(() => {
    const saved = chatUiStorage.get<number | null>(RAIL_TOP_KEY, null);
    return clampRailTop(typeof saved === 'number' ? saved : DEFAULT_RAIL_TOP);
  });
  const [railDragging, setRailDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startTop: number;
    currentTop: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const onResize = () => {
      setRailTop((prev) => clampRailTop(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleRailPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTop: railTop,
      currentTop: railTop,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleRailPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
      setRailDragging(true);
    }
    if (!drag.moved) return;
    const nextTop = clampRailTop(drag.startTop + dy);
    drag.currentTop = nextTop;
    setRailTop(nextTop);
  };

  const finishRailDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.moved) {
      suppressClickRef.current = true;
      chatUiStorage.set(RAIL_TOP_KEY, drag.currentTop);
    }
    setRailDragging(false);
  };

  const handleRailClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setPanelOpen(!panelOpen);
  };

  // Instant username search (online lookup from 1+ char, or local existing contacts fallback).
  useEffect(() => {
    const query = normalizeChatUsername(target);
    if (!panelOpen || !me || !canChat || query.length < 1) {
      setSuggestions([]);
      return;
    }

    if (!online) {
      const qLower = query.toLowerCase();
      const localMatches: ChatPeer[] = conversations
        .filter((c) => c.kind === 'dm' && c.username.toLowerCase().includes(qLower))
        .slice(0, 5)
        .map((c) => ({
          username: c.username,
          userId: c.userId,
          displayName: c.displayName,
          avatar: c.avatar,
        }));
      setSuggestions(localMatches);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchChatPeers(query, me, 5).then((results) => {
        if (!cancelled) setSuggestions(results);
      });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canChat, conversations, me, online, panelOpen, target]);

  // Live username search inside Create Group member picker.
  useEffect(() => {
    const query = normalizeChatUsername(groupMemberInput);
    if (!panelOpen || !groupFormOpen || !me || !online || !canChat || query.length < 1) {
      setGroupSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchChatPeers(query, me, 5).then((results) => {
        if (!cancelled) {
          const picked = new Set(groupMembers.map((m) => m.toLowerCase()));
          setGroupSuggestions(results.filter((p) => !picked.has(p.username.toLowerCase())));
        }
      });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canChat, groupFormOpen, groupMemberInput, groupMembers, me, online, panelOpen]);

  const handleOpenPeer = (peer: ChatPeer) => {
    setTarget('');
    setTargetError(null);
    setSuggestions([]);
    void openChat(peer);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const handleOpenGroup = (groupId: string) => {
    openGroupChat(groupId);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const handleStartChat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (starting || !target.trim()) return;
    setStarting(true);
    setTargetError(null);
    const result = await startChatByUsername(target);
    setStarting(false);
    if (result.error) {
      setTargetError(result.error);
      return;
    }
    setTarget('');
    setSuggestions([]);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const addDraftMember = (raw: string) => {
    const clean = normalizeChatUsername(raw);
    if (!clean) return;
    if (me && clean.toLowerCase() === me.toLowerCase()) {
      setGroupError('You are automatically included in the group.');
      return;
    }
    if (groupMembers.some((m) => m.toLowerCase() === clean.toLowerCase())) {
      setGroupMemberInput('');
      setGroupSuggestions([]);
      return;
    }
    setGroupMembers((prev) => [...prev, clean]);
    setGroupMemberInput('');
    setGroupSuggestions([]);
    setGroupError(null);
  };

  const handleCreateGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (groupBusy) return;
    const allMembers = [...groupMembers];
    const pending = normalizeChatUsername(groupMemberInput);
    if (pending && !allMembers.some((m) => m.toLowerCase() === pending.toLowerCase())) {
      allMembers.push(pending);
    }
    setGroupBusy(true);
    setGroupError(null);
    const result = await createGroup(groupName, allMembers);
    setGroupBusy(false);
    if (result.error) {
      setGroupError(result.error);
      return;
    }
    setGroupName('');
    setGroupMemberInput('');
    setGroupMembers([]);
    setGroupSuggestions([]);
    setGroupFormOpen(false);
    if (isCompactViewport()) setPanelOpen(false);
  };

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    stopGameHotkeys(event);
    if (event.key === 'Escape' && panelOpen) {
      setPanelOpen(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={`chat-rail-btn ${panelOpen ? 'chat-rail-btn-active' : ''} ${railDragging ? 'chat-rail-btn-dragging' : ''}`}
        style={{ top: `${railTop}px` }}
        onPointerDown={handleRailPointerDown}
        onPointerMove={handleRailPointerMove}
        onPointerUp={finishRailDrag}
        onPointerCancel={finishRailDrag}
        onClick={handleRailClick}
        aria-label={panelOpen ? 'Close chats' : 'Open chats'}
        aria-expanded={panelOpen}
        title="Chat, Voice & Screen Share (drag up/down to move)"
      >
        <span aria-hidden="true">💬</span>
        <span className="chat-rail-grip" aria-hidden="true" />
        {me && activeVoiceCount > 0 && (
          <span className="chat-rail-voice-dot" aria-label="Voice or screen active" />
        )}
        {me && totalUnread > 0 && (
          <span className="chat-rail-badge">{totalUnread > 9 ? '9+' : totalUnread}</span>
        )}
      </button>

      <aside
        className={`chat-panel ${panelOpen ? 'chat-panel-open' : ''}`}
        aria-label="Chats"
        aria-hidden={!panelOpen}
        inert={!panelOpen}
        onKeyDown={handlePanelKeyDown}
      >
        <header className="chat-panel-head">
          <div>
            <h2 className="chat-panel-title">Chats</h2>
            <p className="chat-panel-sub">1-1 &amp; Group · messages clear after 24h.</p>
          </div>
          <div className="chat-panel-head-actions">
            {me && (!online || canChat) && (
              <button
                type="button"
                className={`btn chat-group-toggle-btn ${groupFormOpen ? 'btn-primary' : ''}`}
                onClick={() => {
                  setGroupFormOpen((prev) => !prev);
                  setGroupError(null);
                }}
                aria-expanded={groupFormOpen}
              >
                + Group
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost chat-icon-btn"
              onClick={() => setPanelOpen(false)}
              aria-label="Close chat list"
            >
              ✕
            </button>
          </div>
        </header>

        {!me ? (
          <div className="chat-signin-card">
            <p className="chat-panel-hint">
              Sign in with a username to search users, create groups, talk over voice, and share your screen.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setAuthOpen(true)}
            >
              Login / Register
            </button>
          </div>
        ) : (
          <>
            {/* Top Search Bar: find user by username to chat */}
            {(!online || canChat) && (
              <div className="chat-new-wrap">
                <form className="chat-new-form" onSubmit={(event) => void handleStartChat(event)}>
                  <input
                    type="search"
                    className="chat-new-input"
                    value={target}
                    maxLength={21}
                    onChange={(event) => {
                      setTarget(event.target.value);
                      setTargetError(null);
                    }}
                    placeholder="🔍 Search username to chat…"
                    aria-label="Search username to start a chat"
                    autoComplete="off"
                    disabled={starting}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary chat-new-btn"
                    disabled={starting || !target.trim()}
                  >
                    {starting ? '…' : 'Chat'}
                  </button>
                </form>

                {suggestions.length > 0 && (
                  <ul className="chat-suggestions" role="listbox" aria-label="Matching users">
                    {suggestions.map((peer) => (
                      <li key={peer.username.toLowerCase()}>
                        <button
                          type="button"
                          className="chat-suggestion-item"
                          onClick={() => handleOpenPeer(peer)}
                        >
                          <UserAvatar label={peer.username} avatar={peer.avatar} />
                          <span className="chat-suggestion-text">
                            <span className="chat-suggestion-user">@{peer.username}</span>
                            {peer.displayName && peer.displayName !== peer.username && (
                              <span className="chat-suggestion-display">{peer.displayName}</span>
                            )}
                          </span>
                          <span className="chat-suggestion-cta">Chat</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {targetError && (
              <p className="chat-new-error" role="status">
                {targetError}
              </p>
            )}

            {/* Collapsible Create Group Panel */}
            {groupFormOpen && (
              <form
                className="chat-create-group"
                onSubmit={(event) => void handleCreateGroup(event)}
              >
                <div className="chat-create-group-head">
                  <span>Create Group</span>
                </div>
                <input
                  type="text"
                  className="chat-group-field"
                  value={groupName}
                  maxLength={32}
                  onChange={(e) => {
                    setGroupName(e.target.value);
                    setGroupError(null);
                  }}
                  placeholder="Group name (e.g. Squad)"
                  aria-label="Group name"
                  disabled={groupBusy}
                />
                <div className="chat-group-member-picker">
                  <input
                    type="text"
                    className="chat-group-field"
                    value={groupMemberInput}
                    maxLength={21}
                    onChange={(e) => {
                      setGroupMemberInput(e.target.value);
                      setGroupError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && groupMemberInput.trim()) {
                        e.preventDefault();
                        addDraftMember(groupMemberInput);
                      }
                    }}
                    placeholder="Add member @username"
                    aria-label="Add group member username"
                    disabled={groupBusy}
                  />
                  <button
                    type="button"
                    className="btn chat-group-add-btn"
                    disabled={groupBusy || !groupMemberInput.trim()}
                    onClick={() => addDraftMember(groupMemberInput)}
                  >
                    +
                  </button>
                </div>

                {groupSuggestions.length > 0 && (
                  <ul className="chat-suggestions" role="listbox" aria-label="Suggested members">
                    {groupSuggestions.map((peer) => (
                      <li key={peer.username.toLowerCase()}>
                        <button
                          type="button"
                          className="chat-suggestion-item"
                          onClick={() => addDraftMember(peer.username)}
                        >
                          <UserAvatar label={peer.username} avatar={peer.avatar} />
                          <span className="chat-suggestion-text">
                            <span className="chat-suggestion-user">@{peer.username}</span>
                          </span>
                          <span className="chat-suggestion-cta">+ Add</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {groupMembers.length > 0 && (
                  <div className="chat-group-chips">
                    {groupMembers.map((member) => (
                      <span key={member.toLowerCase()} className="chat-group-chip">
                        @{member}
                        <button
                          type="button"
                          aria-label={`Remove ${member}`}
                          onClick={() =>
                            setGroupMembers((prev) =>
                              prev.filter((m) => m.toLowerCase() !== member.toLowerCase()),
                            )
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {groupError && (
                  <p className="chat-new-error" role="status">
                    {groupError}
                  </p>
                )}

                <div className="chat-create-group-actions">
                  <button
                    type="button"
                    className="btn btn-ghost chat-group-cancel-btn"
                    onClick={() => setGroupFormOpen(false)}
                    disabled={groupBusy}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary chat-group-submit-btn"
                    disabled={
                      groupBusy ||
                      !groupName.trim() ||
                      (groupMembers.length === 0 && !groupMemberInput.trim())
                    }
                  >
                    {groupBusy ? 'Creating…' : 'Create'}
                  </button>
                </div>
              </form>
            )}

            {online && !canChat ? (
              <p className="chat-panel-hint">Restoring your chat session…</p>
            ) : conversations.length === 0 ? (
              <p className="chat-panel-empty">
                No recent chats yet. Search a username above or click <strong>+ Group</strong> to start chatting.
              </p>
            ) : (
              <>
                <div className="chat-section-label">
                  <span>Recent chats</span>
                  <span className="chat-section-count">{conversations.length}</span>
                </div>
                <ul className="chat-conversation-list">
                  {conversations.map((conversation) => {
                    const unread = unreadFor(conversation.key);
                    const isGroup = conversation.kind === 'group';
                    const preview = conversation.hasMessages
                      ? conversation.lastFromMe
                        ? `You: ${conversation.lastMessage}`
                        : isGroup && conversation.lastSender
                          ? `${conversation.lastSender}: ${conversation.lastMessage}`
                          : conversation.lastMessage
                      : isGroup
                        ? `${conversation.members.length} members · Say hi`
                        : 'New chat · Say hi';
                    return (
                      <li key={conversation.key} className="chat-conversation-row">
                        <button
                          type="button"
                          className={`chat-conversation ${unread > 0 ? 'chat-conversation-unread' : ''} ${conversation.isOpen ? 'chat-conversation-active' : ''}`}
                          onClick={() => {
                            if (isGroup && conversation.groupId) {
                              handleOpenGroup(conversation.groupId);
                            } else {
                              handleOpenPeer({
                                username: conversation.username,
                                userId: conversation.userId,
                                displayName: conversation.displayName,
                                avatar: conversation.avatar,
                              });
                            }
                          }}
                        >
                          <UserAvatar
                            label={conversation.title}
                            avatar={conversation.avatar}
                            isGroup={isGroup}
                            active={conversation.isOpen}
                            speaking={conversation.voiceActive}
                          />
                          <span className="chat-conversation-main">
                            <span className="chat-conversation-name-row">
                              <span className="chat-conversation-name">{conversation.title}</span>
                              {isGroup && (
                                <span className="chat-group-count-badge">
                                  {conversation.members.length}
                                </span>
                              )}
                              {conversation.voiceActive && (
                                <span className="chat-voice-pill" title="Voice active">
                                  🎙
                                </span>
                              )}
                              {conversation.screenActive && (
                                <span className="chat-voice-pill chat-screen-pill" title="Screen share active">
                                  <ShareScreenIcon size={11} />
                                </span>
                              )}
                            </span>
                            <span
                              className={`chat-conversation-preview ${!conversation.hasMessages ? 'chat-conversation-preview-empty' : ''}`}
                            >
                              {preview}
                            </span>
                          </span>
                          <span className="chat-conversation-meta">
                            <span>
                              {conversation.hasMessages ? formatClock(conversation.lastAt) : 'New'}
                            </span>
                            {unread > 0 && (
                              <span className="chat-unread-dot">{unread > 9 ? '9+' : unread}</span>
                            )}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="chat-remove-btn"
                          aria-label={`Remove ${conversation.title} from recent chats`}
                          title={isGroup ? 'Leave / remove group' : 'Remove from recent chats'}
                          onClick={() => removeConversation(conversation.key)}
                        >
                          ✕
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        )}

        <p className="chat-panel-foot">
          For safety, chats are temporary: messages are removed automatically 24 hours after they
          are sent.
        </p>
      </aside>

      {me && openChats.length > 0 && (
        <div
          className={`chat-windows ${panelOpen ? 'chat-windows-shifted' : ''}`}
          aria-live="polite"
        >
          {openChats.map((chat) => (
            <ChatWindow key={chat.key} chat={chat} />
          ))}
        </div>
      )}

      <div onKeyDown={stopGameHotkeys}>
        <AuthModal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          onSuccess={() => setAuthOpen(false)}
        />
      </div>
    </>
  );
}
