import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  getAuthUsername,
  getCurrentUserId,
  getProfile,
  resolveUserId,
  subscribeAuth,
  subscribeProfile,
  validateUsername,
} from '@/lib/auth';
import { isOnlineEnabled } from '@/lib/backend';
import { playSfx, setMusicAutoMuted } from '@/lib/audioAssets';
import { createGameStorage } from '@/lib/storage';
import {
  areFriends,
  cancelFriendRequest as cancelFriendRequestApi,
  EMPTY_FRIENDS,
  fetchFriends,
  respondFriend,
  requestFriend,
  subscribeFriends,
  unfriend,
  type FriendBundle,
  type FriendEntry,
} from '@/lib/friends';
import {
  addFriendGroupId,
  CHAT_MAX_LENGTH,
  createChatGroupRecord,
  createGroupMessageRecord,
  deliverGroupMessage,
  deliverGroupSync,
  encodeAttachmentMessage,
  encodeGameInviteMessage,
  formatChatPreview,
  getFriendGroupIds,
  getHiddenPeers,
  getReadMap,
  getSavedGroups,
  getSavedPeers,
  GROUP_MSG_MAX_LENGTH,
  groupIdFromKey,
  groupKeyOf,
  hideChatPeer,
  isChattableName,
  isGroupKey,
  listMyMessages,
  normalizeChatUsername,
  parseGroupEnvelope,
  readGroupMessages,
  removeFriendGroupId,
  removeSavedGroup,
  removeSavedPeer,
  resolveChatPeer,
  saveChatPeer,
  saveGroupMessageLocal,
  sendChatMessage,
  setReadMark,
  subscribeGroupInbox,
  subscribeToChat,
  unhideChatPeer,
  uploadChatAttachment,
  upsertSavedGroup,
  verifyExistingUser,
  type ChatGameInvite,
  type ChatGroup,
  type ChatMessage,
  type ChatPeer,
  type GroupMember,
  type GroupMessage,
  type SavedChatPeer,
} from '@/lib/chat';
import {
  createVoiceRingSender,
  dmVoiceTopic,
  groupVoiceTopic,
  IDLE_VOICE_SNAPSHOT,
  subscribeVoiceRing,
  VoiceRoomSession,
  type VoiceRoomSnapshot,
} from '@/lib/voice';
import {
  getUserVolume,
  getVoiceSettings,
  isLocalSpeakerEnabled,
  setLocalSpeakerEnabled,
  setUserVolume,
  subscribeVoiceSettings,
  updateVoiceSettings,
  type VoiceSettings,
} from '@/lib/voiceSettings';

export type ChatKind = 'dm' | 'group';

export interface DisplayMessage {
  id: string;
  fromUsername: string;
  body: string;
  createdAt: string;
}

export interface ChatConversation {
  key: string;
  kind: ChatKind;
  title: string;
  username: string;
  userId: string | null;
  displayName: string | null;
  avatar: string | null;
  groupId: string | null;
  members: GroupMember[];
  lastMessage: string;
  lastSender: string | null;
  lastFromMe: boolean;
  lastAt: string;
  hasMessages: boolean;
  isOpen: boolean;
  voiceActive: boolean;
  screenActive: boolean;
}

export interface OpenChat {
  key: string;
  kind: ChatKind;
  title: string;
  username: string;
  userId: string | null;
  displayName: string | null;
  avatar: string | null;
  groupId: string | null;
  members: GroupMember[];
  collapsed: boolean;
  focusSeq: number;
}

interface StartChatResult {
  peer?: ChatPeer;
  error?: string;
}

interface CreateGroupResult {
  group?: ChatGroup;
  error?: string;
}

interface ChatContextValue {
  me: string | null;
  meId: string | null;
  myAvatar: string | null;
  online: boolean;
  canChat: boolean;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  conversations: ChatConversation[];
  openChats: OpenChat[];
  openChat: (peer: ChatPeer) => Promise<void>;
  openGroupChat: (groupId: string) => void;
  startChatByUsername: (rawInput: string) => Promise<StartChatResult>;
  createGroup: (rawName: string, memberInputs: string[]) => Promise<CreateGroupResult>;
  addGroupMember: (groupKey: string, rawUsername: string) => Promise<string | null>;
  closeChat: (key: string) => void;
  removeConversation: (key: string) => void;
  toggleChat: (key: string) => void;
  messagesFor: (key: string) => DisplayMessage[];
  unreadFor: (key: string) => number;
  totalUnread: number;
  sendMessage: (key: string, body: string) => Promise<string | null>;
  sendAttachment: (
    key: string,
    file: File,
    caption?: string,
    onProgress?: (percent: number) => void,
  ) => Promise<string | null>;
  sendGameInvite: (
    targetUsername: string,
    invite: ChatGameInvite,
  ) => Promise<{ peer?: ChatPeer; error?: string }>;
  markRead: (key: string) => void;
  voiceSettings: VoiceSettings;
  toggleLocalMicFor: (key: string) => Promise<string | null>;
  toggleLocalSpeakerFor: (key: string) => void;
  isLocalSpeakerOn: (key: string) => boolean;
  switchVoiceFocusTo: (key: string) => void;
  userVolumeFor: (username: string) => number;
  setUserVolumeFor: (username: string, volume: number) => void;
  setMyMicVolume: (volume: number) => void;
  setLocalScreenVolume: (volume: number) => void;
  setRemoteScreenVolume: (volume: number) => void;
  watchRemoteScreenFor: (key: string) => void;
  toggleScreenShareFor: (key: string) => Promise<string | null>;
  toggleShareAudioFor: (key: string) => void;
  toggleRemoteScreenAudioFor: (key: string) => void;
  voiceFor: (key: string) => VoiceRoomSnapshot;
  unlockVoiceFor: (key: string) => void;
  retryVoiceFor: (key: string) => Promise<void>;
  activeVoiceCount: number;
  avatarForUsername: (username: string) => string | null;
  friends: FriendEntry[];
  pendingIn: FriendEntry[];
  pendingOut: FriendEntry[];
  friendGroupIds: string[];
  addGroupToFriends: (groupId: string) => void;
  removeGroupFromFriends: (groupId: string) => void;
  /** Attachments and mic require friendship; group rooms stay open to members. */
  canShareMediaWith: (key: string) => boolean;
  canVoiceWith: (key: string) => boolean;
  sendFriendRequest: (username: string) => Promise<string | null>;
  respondToFriendRequest: (requestId: string, accept: boolean) => Promise<string | null>;
  cancelFriendRequest: (username: string) => Promise<string | null>;
  removeFriend: (username: string) => Promise<string | null>;
}

const ChatContext = createContext<ChatContextValue | null>(null);
const chatPrefs = createGameStorage('chat');
const MAX_OPEN_CHATS = 3;
const VOICE_RING_INTERVAL_MS = 4500;
const VOICE_RING_STALE_MS = 14_000;

function byCreatedAt(a: { createdAt: string }, b: { createdAt: string }): number {
  return a.createdAt.localeCompare(b.createdAt);
}

function mergeById<T extends { id: string; createdAt: string }>(current: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of current) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()].sort(byCreatedAt);
}

interface RemoteRingSender {
  username: string;
  userId: string | null;
  micActive: boolean;
  screenActive: boolean;
  lastSeen: number;
}

interface RemoteRingEntry {
  roomKey: string;
  kind: ChatKind;
  groupId?: string;
  senders: Record<string, RemoteRingSender>;
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<string | null>(() => getAuthUsername());
  const [meId, setMeId] = useState<string | null>(() => getCurrentUserId());
  const [myAvatar, setMyAvatar] = useState<string | null>(() => getProfile().avatar);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [groups, setGroups] = useState<ChatGroup[]>(() => {
    const current = getAuthUsername();
    return current ? getSavedGroups(current) : [];
  });
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>(() => {
    const current = getAuthUsername();
    if (!current) return [];
    const ids = new Set(getSavedGroups(current).map((g) => g.id));
    return readGroupMessages(ids);
  });
  const [savedPeers, setSavedPeers] = useState<SavedChatPeer[]>(() => {
    const current = getAuthUsername();
    return current ? getSavedPeers(current) : [];
  });
  const [hiddenPeers, setHiddenPeers] = useState<Record<string, string>>(() => {
    const current = getAuthUsername();
    return current ? getHiddenPeers(current) : {};
  });
  const [friendGroupIds, setFriendGroupIds] = useState<string[]>(() => {
    const current = getAuthUsername();
    return current ? getFriendGroupIds(current) : [];
  });
  const [openChats, setOpenChats] = useState<OpenChat[]>([]);
  const [reads, setReads] = useState<Record<string, string>>(() => getReadMap());
  const [panelOpen, setPanelOpenState] = useState<boolean>(() =>
    chatPrefs.get<boolean>('panelOpen', false),
  );
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => getVoiceSettings());
  const [voiceSnapshots, setVoiceSnapshots] = useState<Record<string, VoiceRoomSnapshot>>({});
  const [remoteRingMap, setRemoteRingMap] = useState<Record<string, RemoteRingEntry>>({});

  /**
   * Anti-conflict voice focus: only ONE room outputs voice at a time when multiple rooms have
   * simultaneous live voice, preventing audio overlap & cross-room echo feedback.
   */
  const activeVoiceRoomRef = useRef<string | null>(null);
  const focusCounterRef = useRef(0);
  const sessionsRef = useRef<Map<string, VoiceRoomSession>>(new Map());
  const ringSendersRef = useRef<Map<string, { timer: number; stopAll: () => void }>>(new Map());
  const meRef = useRef(me);
  meRef.current = me;
  const meIdRef = useRef(meId);
  meIdRef.current = meId;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const voiceSettingsRef = useRef(voiceSettings);
  voiceSettingsRef.current = voiceSettings;

  useEffect(() => subscribeVoiceSettings(setVoiceSettings), []);
  useEffect(() => subscribeProfile((profile) => setMyAvatar(profile.avatar)), []);

  const setPanelOpen = useCallback((open: boolean) => {
    setPanelOpenState(open);
    chatPrefs.set('panelOpen', open);
  }, []);

  /** Enforce single-room voice audio focus across all open VoiceRoomSessions. */
  const applyVoiceFocus = useCallback((focusedKey: string | null) => {
    activeVoiceRoomRef.current = focusedKey;
    for (const [key, session] of sessionsRef.current.entries()) {
      session.setOutputSuppressed(focusedKey !== null && key !== focusedKey);
    }
  }, []);

  const stopRingHeartbeat = useCallback((roomKey: string) => {
    const entry = ringSendersRef.current.get(roomKey);
    if (!entry) return;
    window.clearInterval(entry.timer);
    entry.stopAll();
    ringSendersRef.current.delete(roomKey);
  }, []);

  const disposeVoiceSession = useCallback(
    (roomKey: string) => {
      stopRingHeartbeat(roomKey);
      const session = sessionsRef.current.get(roomKey);
      if (session) {
        session.dispose();
        sessionsRef.current.delete(roomKey);
      }
      if (activeVoiceRoomRef.current === roomKey) {
        // Hand focus to another active room if one is waiting with speaker ON.
        let fallbackKey: string | null = null;
        for (const [k, s] of sessionsRef.current.entries()) {
          const snap = s.getSnapshot();
          if (
            (snap.micOn || snap.remoteMicOn) &&
            isLocalSpeakerEnabled(voiceSettingsRef.current, k)
          ) {
            fallbackKey = k;
            break;
          }
        }
        applyVoiceFocus(fallbackKey);
      }
      setVoiceSnapshots((prev) => {
        if (!(roomKey in prev)) return prev;
        const next = { ...prev };
        delete next[roomKey];
        return next;
      });
    },
    [applyVoiceFocus, stopRingHeartbeat],
  );

  const disposeAllVoice = useCallback(() => {
    for (const key of [...ringSendersRef.current.keys()]) {
      stopRingHeartbeat(key);
    }
    for (const session of sessionsRef.current.values()) {
      session.dispose();
    }
    sessionsRef.current.clear();
    activeVoiceRoomRef.current = null;
    setVoiceSnapshots({});
    setRemoteRingMap({});
  }, [stopRingHeartbeat]);

  const getOrCreateSession = useCallback(
    (roomKey: string, topic: string): VoiceRoomSession | null => {
      const currentMe = meRef.current;
      if (!currentMe) return null;
      const existing = sessionsRef.current.get(roomKey);
      if (existing) return existing;

      const session = new VoiceRoomSession(roomKey, topic, currentMe, (snap) => {
        setVoiceSnapshots((prev) => ({ ...prev, [roomKey]: snap }));
      });
      if (activeVoiceRoomRef.current !== null && activeVoiceRoomRef.current !== roomKey) {
        session.setOutputSuppressed(true);
      }
      sessionsRef.current.set(roomKey, session);
      return session;
    },
    [],
  );

  const topicForRoom = useCallback((roomKey: string): string | null => {
    const currentMe = meRef.current;
    if (!currentMe) return null;
    if (isGroupKey(roomKey)) {
      return groupVoiceTopic(groupIdFromKey(roomKey));
    }
    return dmVoiceTopic(currentMe, roomKey);
  }, []);

  const targetUsernamesForRoom = useCallback(
    (roomKey: string): { targets: string[]; meta: { roomKind: 'dm' | 'group'; groupId?: string; groupName?: string } } => {
      if (isGroupKey(roomKey)) {
        const gid = groupIdFromKey(roomKey);
        const group = groupsRef.current.find((g) => g.id === gid);
        return {
          targets: group ? group.members.map((m) => m.username) : [],
          meta: { roomKind: 'group', groupId: gid, groupName: group?.name },
        };
      }
      return { targets: [roomKey], meta: { roomKind: 'dm' } };
    },
    [],
  );

  const syncRingHeartbeat = useCallback(
    (roomKey: string) => {
      const session = sessionsRef.current.get(roomKey);
      const snap = session?.getSnapshot();
      const shouldRing = Boolean(snap?.micOn || snap?.screenSharing);

      if (!shouldRing) {
        stopRingHeartbeat(roomKey);
        return;
      }

      stopRingHeartbeat(roomKey);
      const currentMe = meRef.current;
      if (!currentMe) return;
      const meLower = currentMe.toLowerCase();
      const { targets, meta } = targetUsernamesForRoom(roomKey);
      const recipients = targets.filter((name) => name.trim().toLowerCase() !== meLower);
      if (recipients.length === 0) return;

      const senders = recipients.map((name) => createVoiceRingSender(name));
      const sendPulse = () => {
        const latest = sessionsRef.current.get(roomKey)?.getSnapshot();
        const payload = {
          roomKind: meta.roomKind,
          groupId: meta.groupId,
          groupName: meta.groupName,
          from: meRef.current ?? currentMe,
          fromUserId: meIdRef.current,
          active: Boolean(latest?.micOn),
          screenActive: Boolean(latest?.screenSharing),
          ts: Date.now(),
        };
        for (const sender of senders) sender.notify(payload);
      };
      sendPulse();
      const timer = window.setInterval(sendPulse, VOICE_RING_INTERVAL_MS);
      ringSendersRef.current.set(roomKey, {
        timer,
        stopAll: () => {
          const payload = {
            roomKind: meta.roomKind,
            groupId: meta.groupId,
            groupName: meta.groupName,
            from: meRef.current ?? currentMe,
            fromUserId: meIdRef.current,
            active: false,
            screenActive: false,
            ts: Date.now(),
          };
          for (const sender of senders) {
            sender.notify(payload);
            sender.close();
          }
        },
      });
    },
    [stopRingHeartbeat, targetUsernamesForRoom],
  );

  useEffect(() => subscribeAuth(setMe), []);

  useEffect(() => {
    disposeAllVoice();
    if (!me) {
      setMessages([]);
      setGroups([]);
      setGroupMessages([]);
      setOpenChats([]);
      setSavedPeers([]);
      setHiddenPeers({});
      setFriendGroupIds([]);
      setMeId(null);
      return;
    }
    const userGroups = getSavedGroups(me);
    setOpenChats([]);
    setMessages([]);
    setGroups(userGroups);
    setGroupMessages(readGroupMessages(new Set(userGroups.map((g) => g.id))));
    setSavedPeers(getSavedPeers(me));
    setHiddenPeers(getHiddenPeers(me));
    setFriendGroupIds(getFriendGroupIds(me));
  }, [disposeAllVoice, me]);

  useEffect(() => {
    const onUnload = () => disposeAllVoice();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      disposeAllVoice();
    };
  }, [disposeAllVoice]);

  /** Apply incoming `chat_messages` rows: separates real 1-1 DMs from `[[ORZ_GRP]]` group envelopes. */
  const ingestRawMessages = useCallback(
    (rawList: ChatMessage[], meUsername: string, realtime: boolean) => {
      const meLower = meUsername.toLowerCase();
      const dmIncoming: ChatMessage[] = [];
      const syncedGroups: ChatGroup[] = [];
      const incomingGroupMsgs: GroupMessage[] = [];

      for (const raw of rawList) {
        const parsed = parseGroupEnvelope(raw);
        if (!parsed) {
          dmIncoming.push(raw);
          continue;
        }
        if (parsed.kind === 'sync') {
          syncedGroups.push(parsed.group);
        } else {
          if (parsed.group) syncedGroups.push(parsed.group);
          incomingGroupMsgs.push(parsed.message);
        }
      }

      const newlyAddedGroups: ChatGroup[] = [];
      if (syncedGroups.length > 0) {
        const previousIds = new Set(groupsRef.current.map((g) => g.id));
        let nextGroups = groupsRef.current;
        for (const group of syncedGroups) {
          if (!previousIds.has(group.id)) {
            previousIds.add(group.id);
            newlyAddedGroups.push(group);
          }
          nextGroups = upsertSavedGroup(meUsername, group);
          const gKey = groupKeyOf(group.id);
          if (realtime) {
            setHiddenPeers(unhideChatPeer(meUsername, gKey));
          }
          const latestGroup = nextGroups.find((g) => g.id === group.id) ?? group;
          setOpenChats((prev) =>
            prev.map((chat) =>
              chat.key === gKey
                ? { ...chat, title: latestGroup.name, members: latestGroup.members }
                : chat,
            ),
          );
        }
        groupsRef.current = nextGroups;
        setGroups(nextGroups);

        // When added to a new group live, pop open the group chat window so the user sees it right away.
        if (realtime && newlyAddedGroups.length > 0) {
          setOpenChats((prev) => {
            let next: OpenChat[] = [...prev];
            for (const g of newlyAddedGroups) {
              const gKey = groupKeyOf(g.id);
              const latest = nextGroups.find((item) => item.id === g.id) ?? g;
              if (next.some((chat) => chat.key === gKey)) continue;
              const added: OpenChat = {
                key: gKey,
                kind: 'group',
                title: latest.name,
                username: latest.name,
                userId: null,
                displayName: null,
                avatar: null,
                groupId: latest.id,
                members: latest.members,
                collapsed: false,
                focusSeq: 0,
              };
              next = [...next, added];
            }
            return next.slice(-MAX_OPEN_CHATS);
          });
        }
      }

      if (incomingGroupMsgs.length > 0) {
        for (const msg of incomingGroupMsgs) {
          saveGroupMessageLocal(msg);
          if (realtime) {
            setHiddenPeers(unhideChatPeer(meUsername, groupKeyOf(msg.groupId)));
          }
        }
        setGroupMessages((prev) => mergeById(prev, incomingGroupMsgs));
        if (realtime && incomingGroupMsgs.some((m) => m.fromUsername.toLowerCase() !== meLower)) {
          playSfx('bong');
        }
      } else if (realtime && newlyAddedGroups.length > 0) {
        playSfx('open');
      }

      if (dmIncoming.length > 0) {
        setMessages((prev) => mergeById(prev, dmIncoming));
        if (realtime) {
          for (const message of dmIncoming) {
            if (message.fromUsername.toLowerCase() === meLower) continue;
            const key = message.fromUsername.toLowerCase();
            setHiddenPeers(unhideChatPeer(meUsername, key));
            setSavedPeers(
              saveChatPeer(meUsername, {
                username: message.fromUsername,
                userId: message.fromUserId,
              }),
            );
            setOpenChats((prev) => {
              const existing = prev.find((chat) => chat.key === key);
              if (existing) {
                return prev.map((chat) =>
                  chat.key === key
                    ? { ...chat, collapsed: false, userId: message.fromUserId ?? chat.userId }
                    : chat,
                );
              }
              const next: OpenChat[] = [
                ...prev,
                {
                  key,
                  kind: 'dm',
                  title: message.fromUsername,
                  username: message.fromUsername,
                  userId: message.fromUserId,
                  displayName: null,
                  avatar: null,
                  groupId: null,
                  members: [],
                  collapsed: false,
                  focusSeq: 0,
                },
              ];
              return next.slice(-MAX_OPEN_CHATS);
            });
            playSfx('bong');
          }
        }
      }
    },
    [],
  );

  const refresh = useCallback(async () => {
    if (!me) {
      setMessages([]);
      setMeId(null);
      return;
    }
    const id = await resolveUserId();
    setMeId(id);
    const list = await listMyMessages(me, id);
    ingestRawMessages(list, me, false);
  }, [ingestRawMessages, me]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!me) return;
    return subscribeToChat(me, (message) => {
      ingestRawMessages([message], me, true);
    });
  }, [ingestRawMessages, me]);

  useEffect(() => {
    if (!me) return;
    const meLower = me.toLowerCase();
    return subscribeGroupInbox(me, (event) => {
      const wasKnown = groupsRef.current.some((g) => g.id === event.group.id);
      const updatedGroups = upsertSavedGroup(me, event.group);
      groupsRef.current = updatedGroups;
      setGroups(updatedGroups);
      const key = groupKeyOf(event.group.id);
      const latest = updatedGroups.find((g) => g.id === event.group.id) ?? event.group;
      setHiddenPeers(unhideChatPeer(me, key));

      setOpenChats((prev) => {
        const exists = prev.some((chat) => chat.key === key);
        if (exists) {
          return prev.map((chat) =>
            chat.key === key
              ? { ...chat, title: latest.name, members: latest.members }
              : chat,
          );
        }
        if (!wasKnown) {
          const added: OpenChat = {
            key,
            kind: 'group',
            title: latest.name,
            username: latest.name,
            userId: null,
            displayName: null,
            avatar: null,
            groupId: latest.id,
            members: latest.members,
            collapsed: false,
            focusSeq: 0,
          };
          return [...prev, added].slice(-MAX_OPEN_CHATS);
        }
        return prev;
      });

      if (event.type === 'group-message') {
        saveGroupMessageLocal(event.message);
        setGroupMessages((prev) => mergeById(prev, [event.message]));
        if (event.message.fromUsername.toLowerCase() !== meLower) {
          playSfx('bong');
        }
      } else if (!wasKnown) {
        playSfx('open');
      }
    });
  }, [me]);

  // Incoming voice & screen-share rings (respects anti-conflict activeVoiceRoomRef).
  useEffect(() => {
    if (!me) return;
    const meLower = me.toLowerCase();
    return subscribeVoiceRing(me, (event) => {
      const senderName = normalizeChatUsername(event.from ?? '');
      if (!isChattableName(senderName)) return;
      const senderLower = senderName.toLowerCase();
      if (senderLower === meLower) return;

      const isGroup = event.roomKind === 'group' && Boolean(event.groupId);
      const roomKey = isGroup && event.groupId ? groupKeyOf(event.groupId) : senderLower;
      const micActive = Boolean(event.active);
      const screenActive = Boolean(event.screenActive);

      if (!micActive && !screenActive) {
        setRemoteRingMap((prev) => {
          const entry = prev[roomKey];
          if (!entry || !(senderLower in entry.senders)) return prev;
          const nextSenders = { ...entry.senders };
          delete nextSenders[senderLower];
          const next = { ...prev };
          if (Object.keys(nextSenders).length === 0) {
            delete next[roomKey];
            const session = sessionsRef.current.get(roomKey);
            if (session && !session.getSnapshot().micOn && !session.getSnapshot().screenSharing) {
              disposeVoiceSession(roomKey);
            }
          } else {
            next[roomKey] = { ...entry, senders: nextSenders };
          }
          return next;
        });
        return;
      }

      setRemoteRingMap((prev) => {
        const existing = prev[roomKey];
        const isBrandNew = !existing || !(senderLower in existing.senders);
        if (isBrandNew) playSfx('open');
        return {
          ...prev,
          [roomKey]: {
            roomKey,
            kind: isGroup ? 'group' : 'dm',
            groupId: event.groupId,
            senders: {
              ...(existing?.senders ?? {}),
              [senderLower]: {
                username: senderName,
                userId: event.fromUserId,
                micActive,
                screenActive,
                lastSeen: Date.now(),
              },
            },
          },
        };
      });

      if (!isGroup) {
        setHiddenPeers(unhideChatPeer(me, roomKey));
        setSavedPeers(saveChatPeer(me, { username: senderName, userId: event.fromUserId }));
      }

      const localSpkOn = isLocalSpeakerEnabled(voiceSettingsRef.current, roomKey);
      const shouldJoin = screenActive || (micActive && localSpkOn);
      if (shouldJoin) {
        // Assign exclusive voice focus if no other room is currently holding active voice focus!
        if (micActive && localSpkOn && activeVoiceRoomRef.current === null) {
          applyVoiceFocus(roomKey);
        }
        const topic = topicForRoom(roomKey);
        if (topic) {
          const session = getOrCreateSession(roomKey, topic);
          session?.ensurePeerListening(senderName, micActive, screenActive);
        }
      }
    });
  }, [applyVoiceFocus, disposeVoiceSession, getOrCreateSession, me, topicForRoom]);

  useEffect(() => {
    if (!me) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setRemoteRingMap((prev) => {
        let changed = false;
        const next: Record<string, RemoteRingEntry> = {};
        for (const [roomKey, entry] of Object.entries(prev)) {
          const freshSenders: Record<string, RemoteRingSender> = {};
          for (const [senderKey, info] of Object.entries(entry.senders)) {
            if (now - info.lastSeen <= VOICE_RING_STALE_MS) {
              freshSenders[senderKey] = info;
            } else {
              changed = true;
            }
          }
          if (Object.keys(freshSenders).length > 0) {
            next[roomKey] = { ...entry, senders: freshSenders };
          } else {
            changed = true;
            const session = sessionsRef.current.get(roomKey);
            if (session && !session.getSnapshot().micOn && !session.getSnapshot().screenSharing) {
              disposeVoiceSession(roomKey);
            }
          }
        }
        return changed ? next : prev;
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [disposeVoiceSession, me]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  useEffect(() => {
    if (panelOpen) void refresh();
  }, [panelOpen, refresh]);

  // Safety net for realtime gaps (channel warm-up, tab sleep, transient
  // drops): periodically reconcile from the DB while visible. Dedupe by
  // message id in ingest keeps this from duplicating visible messages.
  useEffect(() => {
    if (!me || !isOnlineEnabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [me, refresh]);


  const openChat = useCallback(
    async (peer: ChatPeer) => {
      const username = normalizeChatUsername(peer.username ?? '');
      if (!isChattableName(username) || !me) return;
      const key = username.toLowerCase();
      if (me.toLowerCase() === key) return;

      void refresh();
      setHiddenPeers(unhideChatPeer(me, key));
      setSavedPeers(saveChatPeer(me, { ...peer, username }));

      focusCounterRef.current += 1;
      const nextFocusSeq = focusCounterRef.current;

      setOpenChats((prev) => {
        const existing = prev.find((chat) => chat.key === key);
        const target: OpenChat = existing
          ? {
              ...existing,
              title: username,
              username,
              userId: peer.userId ?? existing.userId,
              displayName: peer.displayName ?? existing.displayName,
              avatar: peer.avatar ?? existing.avatar,
              collapsed: false,
              focusSeq: nextFocusSeq,
            }
          : {
              key,
              kind: 'dm',
              title: username,
              username,
              userId: peer.userId ?? null,
              displayName: peer.displayName ?? null,
              avatar: peer.avatar ?? null,
              groupId: null,
              members: [],
              collapsed: false,
              focusSeq: nextFocusSeq,
            };
        const others = prev.filter((chat) => chat.key !== key);
        return [...others, target].slice(-MAX_OPEN_CHATS);
      });

      const resolved = await resolveChatPeer({
        username,
        userId: peer.userId,
        displayName: peer.displayName,
        avatar: peer.avatar,
      });
      if (resolved) {
        setSavedPeers(saveChatPeer(me, resolved));
        setOpenChats((prev) =>
          prev.map((chat) =>
            chat.key === key
              ? {
                  ...chat,
                  title: resolved.username,
                  username: resolved.username,
                  userId: resolved.userId ?? chat.userId,
                  displayName: resolved.displayName ?? chat.displayName,
                  avatar: resolved.avatar ?? chat.avatar,
                }
              : chat,
          ),
        );
      }
    },
    [me, refresh],
  );

  const openGroupChat = useCallback((groupId: string) => {
    const group = groupsRef.current.find((g) => g.id === groupId);
    if (!group) return;
    const key = groupKeyOf(group.id);
    if (meRef.current) setHiddenPeers(unhideChatPeer(meRef.current, key));

    focusCounterRef.current += 1;
    const nextFocusSeq = focusCounterRef.current;

    setOpenChats((prev) => {
      const existing = prev.find((chat) => chat.key === key);
      const target: OpenChat = existing
        ? {
            ...existing,
            title: group.name,
            members: group.members,
            collapsed: false,
            focusSeq: nextFocusSeq,
          }
        : {
            key,
            kind: 'group',
            title: group.name,
            username: group.name,
            userId: null,
            displayName: null,
            avatar: null,
            groupId: group.id,
            members: group.members,
            collapsed: false,
            focusSeq: nextFocusSeq,
          };
      const others = prev.filter((chat) => chat.key !== key);
      return [...others, target].slice(-MAX_OPEN_CHATS);
    });
  }, []);

  const startChatByUsername = useCallback(
    async (rawInput: string): Promise<StartChatResult> => {
      if (!me) return { error: 'Sign in to start a 1-1 chat.' };
      const username = normalizeChatUsername(rawInput);
      const validationError = validateUsername(username);
      if (validationError) return { error: validationError };
      if (username.toLowerCase() === me.toLowerCase()) {
        return { error: 'You cannot chat with yourself.' };
      }
      if (!isChattableName(username)) {
        return { error: 'You cannot chat with this username.' };
      }

      const existing = await verifyExistingUser(username);
      if (!existing) {
        return { error: `User "@${username}" does not exist.` };
      }

      await openChat(existing);
      return { peer: existing };
    },
    [me, openChat],
  );

  const createGroup = useCallback(
    async (rawName: string, memberInputs: string[]): Promise<CreateGroupResult> => {
      if (!me) return { error: 'Sign in to create a group.' };
      const cleanName = rawName.trim();
      if (cleanName.length < 2 || cleanName.length > 32) {
        return { error: 'Group name must be 2-32 characters.' };
      }

      const meLower = me.toLowerCase();
      const uniqueNames: string[] = [];
      for (const raw of memberInputs) {
        const clean = normalizeChatUsername(raw);
        if (!clean || clean.toLowerCase() === meLower) continue;
        if (!uniqueNames.some((n) => n.toLowerCase() === clean.toLowerCase())) {
          uniqueNames.push(clean);
        }
      }
      if (uniqueNames.length === 0) {
        return { error: 'Add at least 1 other username to create a group.' };
      }

      const resolvedMembers: GroupMember[] = [];
      for (const name of uniqueNames) {
        const err = validateUsername(name);
        if (err) return { error: `"${name}": ${err}` };
        const peer = await verifyExistingUser(name);
        if (!peer) {
          return { error: `User "@${name}" does not exist.` };
        }
        resolvedMembers.push({ username: peer.username, userId: peer.userId ?? null });
      }

      const senderId = meId ?? (isOnlineEnabled ? await resolveUserId() : null);
      if (senderId && !meId) setMeId(senderId);

      const group = createChatGroupRecord(
        cleanName,
        { username: me, userId: senderId },
        resolvedMembers,
      );
      const updated = upsertSavedGroup(me, group);
      setGroups(updated);
      groupsRef.current = updated;
      // Groups you create yourself start in Friends; invited groups default to Recent until added.
      setFriendGroupIds(addFriendGroupId(me, group.id));
      await deliverGroupSync(group, me, senderId);
      playSfx('confirmation');
      openGroupChat(group.id);
      return { group };
    },
    [me, meId, openGroupChat],
  );

  const addGroupMember = useCallback(
    async (groupKey: string, rawUsername: string): Promise<string | null> => {
      if (!me) return 'Sign in first.';
      const groupId = groupIdFromKey(groupKey);
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!group) return 'Group not found.';

      const name = normalizeChatUsername(rawUsername);
      const err = validateUsername(name);
      if (err) return err;
      if (group.members.some((m) => m.username.toLowerCase() === name.toLowerCase())) {
        return `@${name} is already in this group.`;
      }

      const peer = await verifyExistingUser(name);
      if (!peer) {
        return `User "@${name}" does not exist.`;
      }

      const senderId = meId ?? (isOnlineEnabled ? await resolveUserId() : null);
      if (senderId && !meId) setMeId(senderId);

      const updatedGroup: ChatGroup = {
        ...group,
        members: [...group.members, { username: peer.username, userId: peer.userId ?? null }],
        updatedAt: new Date().toISOString(),
      };
      const updatedList = upsertSavedGroup(me, updatedGroup);
      setGroups(updatedList);
      groupsRef.current = updatedList;
      setOpenChats((prev) =>
        prev.map((chat) =>
          chat.key === groupKey ? { ...chat, members: updatedGroup.members } : chat,
        ),
      );
      await deliverGroupSync(updatedGroup, me, senderId);
      syncRingHeartbeat(groupKey);
      playSfx('confirmation');
      return null;
    },
    [me, meId, syncRingHeartbeat],
  );

  const closeChat = useCallback(
    (key: string) => {
      const session = sessionsRef.current.get(key);
      if (session && (session.getSnapshot().micOn || session.getSnapshot().screenSharing)) {
        disposeVoiceSession(key);
      }
      setOpenChats((prev) => prev.filter((chat) => chat.key !== key));
    },
    [disposeVoiceSession],
  );

  const removeConversation = useCallback(
    (key: string) => {
      disposeVoiceSession(key);
      setRemoteRingMap((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (me) {
        if (isGroupKey(key)) {
          const gid = groupIdFromKey(key);
          const nextGroups = removeSavedGroup(me, gid);
          setGroups(nextGroups);
          groupsRef.current = nextGroups;
        } else {
          setSavedPeers(removeSavedPeer(me, key));
        }
        setHiddenPeers(hideChatPeer(me, key));
      }
      setOpenChats((prev) => prev.filter((chat) => chat.key !== key));
      playSfx('close');
    },
    [disposeVoiceSession, me],
  );

  const toggleChat = useCallback((key: string) => {
    setOpenChats((prev) =>
      prev.map((chat) => {
        if (chat.key !== key) return chat;
        const willExpand = chat.collapsed;
        if (willExpand) focusCounterRef.current += 1;
        return {
          ...chat,
          collapsed: !chat.collapsed,
          focusSeq: willExpand ? focusCounterRef.current : chat.focusSeq,
        };
      }),
    );
  }, []);

  const markRead = useCallback((key: string) => {
    const at = new Date().toISOString();
    setReadMark(key, at);
    setReads((prev) => ({ ...prev, [key]: at }));
  }, []);

  const messagesFor = useCallback(
    (key: string): DisplayMessage[] => {
      if (!me) return [];
      if (isGroupKey(key)) {
        const gid = groupIdFromKey(key);
        return groupMessages
          .filter((msg) => msg.groupId === gid)
          .map((msg) => ({
            id: msg.id,
            fromUsername: msg.fromUsername,
            body: msg.body,
            createdAt: msg.createdAt,
          }));
      }
      const meLower = me.toLowerCase();
      return messages
        .filter((message) => {
          const outgoing = message.fromUsername.toLowerCase() === meLower;
          const peer = outgoing ? message.toUsername : message.fromUsername;
          return peer.toLowerCase() === key;
        })
        .map((message) => ({
          id: message.id,
          fromUsername: message.fromUsername,
          body: message.body,
          createdAt: message.createdAt,
        }));
    },
    [groupMessages, me, messages],
  );

  const unreadFor = useCallback(
    (key: string) => {
      if (!me) return 0;
      const meLower = me.toLowerCase();
      const hiddenAt = hiddenPeers[key] ?? '';
      const readAt = reads[key] ?? '';
      const since = hiddenAt > readAt ? hiddenAt : readAt;

      if (isGroupKey(key)) {
        const gid = groupIdFromKey(key);
        return groupMessages.reduce((count, message) => {
          const isIncoming =
            message.groupId === gid && message.fromUsername.toLowerCase() !== meLower;
          return isIncoming && message.createdAt > since ? count + 1 : count;
        }, 0);
      }

      return messages.reduce((count, message) => {
        const isIncoming =
          message.toUsername.toLowerCase() === meLower &&
          message.fromUsername.toLowerCase() === key;
        return isIncoming && message.createdAt > since ? count + 1 : count;
      }, 0);
    },
    [groupMessages, hiddenPeers, me, messages, reads],
  );

  const conversations = useMemo<ChatConversation[]>(() => {
    if (!me) return [];
    const meLower = me.toLowerCase();
    const openKeys = new Set(openChats.map((chat) => chat.key));
    const peerMeta = new Map<
      string,
      { username: string; userId: string | null; displayName: string | null; avatar: string | null; addedAt: string }
    >();

    for (const saved of savedPeers) {
      if (saved.key === meLower || !isChattableName(saved.username)) continue;
      peerMeta.set(saved.key, {
        username: saved.username,
        userId: saved.userId,
        displayName: saved.displayName,
        avatar: saved.avatar ?? null,
        addedAt: saved.addedAt,
      });
    }

    for (const open of openChats) {
      if (open.kind !== 'dm' || open.key === meLower || !isChattableName(open.username)) continue;
      const existing = peerMeta.get(open.key);
      peerMeta.set(open.key, {
        username: open.username,
        userId: open.userId ?? existing?.userId ?? null,
        displayName: open.displayName ?? existing?.displayName ?? null,
        avatar: open.avatar ?? existing?.avatar ?? null,
        addedAt: existing?.addedAt ?? new Date().toISOString(),
      });
    }

    const isVoiceActive = (key: string): boolean => {
      const snap = voiceSnapshots[key];
      const ring = remoteRingMap[key];
      return Boolean(
        snap?.micOn ||
          snap?.remoteMicOn ||
          (ring && Object.values(ring.senders).some((s) => s.micActive)),
      );
    };

    const isScreenActive = (key: string): boolean => {
      const snap = voiceSnapshots[key];
      const ring = remoteRingMap[key];
      return Boolean(
        snap?.screenSharing ||
          snap?.remoteScreen ||
          (ring && Object.values(ring.senders).some((s) => s.screenActive)),
      );
    };

    const map = new Map<string, ChatConversation>();

    for (const message of messages) {
      const outgoing = message.fromUsername.toLowerCase() === meLower;
      const username = outgoing ? message.toUsername : message.fromUsername;
      const userId = outgoing ? message.toUserId : message.fromUserId;
      const key = username.toLowerCase();
      if (!isChattableName(username) || key === meLower) continue;

      const meta = peerMeta.get(key);
      const existing = map.get(key);
      if (!existing || message.createdAt >= existing.lastAt) {
        map.set(key, {
          key,
          kind: 'dm',
          title: meta?.username ?? username,
          username: meta?.username ?? username,
          userId: userId ?? meta?.userId ?? existing?.userId ?? null,
          displayName: meta?.displayName ?? existing?.displayName ?? null,
          avatar: meta?.avatar ?? existing?.avatar ?? null,
          groupId: null,
          members: [],
          lastMessage: formatChatPreview(message.body),
          lastSender: message.fromUsername,
          lastFromMe: outgoing,
          lastAt: message.createdAt,
          hasMessages: true,
          isOpen: openKeys.has(key),
          voiceActive: isVoiceActive(key),
          screenActive: isScreenActive(key),
        });
      }
    }

    for (const [key, conv] of [...map.entries()]) {
      const hiddenAt = hiddenPeers[key];
      if (
        hiddenAt &&
        conv.lastAt <= hiddenAt &&
        !openKeys.has(key) &&
        !isVoiceActive(key) &&
        !isScreenActive(key)
      ) {
        map.delete(key);
      }
    }

    for (const [key, meta] of peerMeta) {
      if (map.has(key)) continue;
      map.set(key, {
        key,
        kind: 'dm',
        title: meta.username,
        username: meta.username,
        userId: meta.userId,
        displayName: meta.displayName,
        avatar: meta.avatar,
        groupId: null,
        members: [],
        lastMessage: '',
        lastSender: null,
        lastFromMe: false,
        lastAt: meta.addedAt,
        hasMessages: false,
        isOpen: openKeys.has(key),
        voiceActive: isVoiceActive(key),
        screenActive: isScreenActive(key),
      });
    }

    const latestGroupMsg = new Map<string, GroupMessage>();
    for (const msg of groupMessages) {
      const prev = latestGroupMsg.get(msg.groupId);
      if (!prev || msg.createdAt >= prev.createdAt) {
        latestGroupMsg.set(msg.groupId, msg);
      }
    }

    for (const group of groups) {
      const key = groupKeyOf(group.id);
      const latest = latestGroupMsg.get(group.id);
      const groupUpdated = group.updatedAt || group.createdAt;
      const lastAt = latest && latest.createdAt > groupUpdated ? latest.createdAt : groupUpdated;
      const hiddenAt = hiddenPeers[key];
      if (
        hiddenAt &&
        lastAt <= hiddenAt &&
        !openKeys.has(key) &&
        !isVoiceActive(key) &&
        !isScreenActive(key)
      ) {
        continue;
      }
      map.set(key, {
        key,
        kind: 'group',
        title: group.name,
        username: group.name,
        userId: null,
        displayName: null,
        avatar: null,
        groupId: group.id,
        members: group.members,
        lastMessage: latest ? formatChatPreview(latest.body) : '',
        lastSender: latest ? latest.fromUsername : null,
        lastFromMe: latest ? latest.fromUsername.toLowerCase() === meLower : false,
        lastAt,
        hasMessages: Boolean(latest),
        isOpen: openKeys.has(key),
        voiceActive: isVoiceActive(key),
        screenActive: isScreenActive(key),
      });
    }

    return [...map.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [
    groupMessages,
    groups,
    hiddenPeers,
    me,
    messages,
    openChats,
    remoteRingMap,
    savedPeers,
    voiceSnapshots,
  ]);

  const totalUnread = useMemo(
    () => conversations.reduce((sum, conversation) => sum + unreadFor(conversation.key), 0),
    [conversations, unreadFor],
  );

  const sendMessage = useCallback(
    async (key: string, body: string) => {
      if (!me) return 'Sign in to chat.';
      const text = body.trim();
      if (!text) return 'Type a message first.';
      if (text.length > CHAT_MAX_LENGTH) {
        return `Messages are limited to ${CHAT_MAX_LENGTH} characters.`;
      }

      if (isGroupKey(key)) {
        if (text.length > GROUP_MSG_MAX_LENGTH) {
          return `Group messages are limited to ${GROUP_MSG_MAX_LENGTH} characters.`;
        }
        const gid = groupIdFromKey(key);
        const group = groupsRef.current.find((g) => g.id === gid);
        if (!group) return 'Group not found.';
        const senderId = meId ?? (isOnlineEnabled ? await resolveUserId() : null);
        if (senderId && !meId) setMeId(senderId);

        const message = createGroupMessageRecord(group.id, text, me, senderId);
        const updatedGroup: ChatGroup = { ...group, updatedAt: message.createdAt };
        saveGroupMessageLocal(message);
        setGroupMessages((prev) => mergeById(prev, [message]));
        const nextGroups = upsertSavedGroup(me, updatedGroup);
        setGroups(nextGroups);
        groupsRef.current = nextGroups;
        setHiddenPeers(unhideChatPeer(me, key));
        void deliverGroupMessage(updatedGroup, message, me, senderId);
        return null;
      }

      const target =
        openChats.find((chat) => chat.key === key) ??
        conversations.find((conversation) => conversation.key === key);
      if (!target) return 'You cannot chat with this player.';

      const senderId = meId ?? (isOnlineEnabled ? await resolveUserId() : null);
      if (senderId && !meId) setMeId(senderId);

      const result = await sendChatMessage(
        { username: target.username, userId: target.userId },
        text,
        me,
        senderId,
      );
      if (result.error) return result.error;
      const sent = result.message;
      if (sent) {
        setHiddenPeers(unhideChatPeer(me, key));
        setSavedPeers(
          saveChatPeer(me, {
            username: target.username,
            userId: sent.toUserId ?? target.userId,
            displayName: target.displayName,
            avatar: target.avatar,
          }),
        );
        setMessages((prev) =>
          prev.some((item) => item.id === sent.id) ? prev : [...prev, sent].sort(byCreatedAt),
        );
      }
      return null;
    },
    [conversations, me, meId, openChats],
  );

  const sendAttachment = useCallback(
    async (
      key: string,
      file: File,
      caption = '',
      onProgress?: (percent: number) => void,
    ): Promise<string | null> => {
      if (!me) return 'Sign in to send files.';
      const isGroup = isGroupKey(key);
      if (isGroup) {
        const gid = groupIdFromKey(key);
        if (!groupsRef.current.some((g) => g.id === gid)) return 'Group not found.';
      } else {
        const target =
          openChats.find((chat) => chat.key === key) ??
          conversations.find((conversation) => conversation.key === key);
        if (!target) return 'You cannot chat with this player.';
      }

      const uploaded = await uploadChatAttachment(file, onProgress);
      if (uploaded.error || !uploaded.attachment) {
        return uploaded.error ?? 'Could not upload file.';
      }

      const encoded = encodeAttachmentMessage(
        uploaded.attachment,
        caption,
        isGroup ? GROUP_MSG_MAX_LENGTH : CHAT_MAX_LENGTH,
      );
      return sendMessage(key, encoded);
    },
    [conversations, me, openChats, sendMessage],
  );

  const sendGameInvite = useCallback(
    async (
      targetUsername: string,
      invite: ChatGameInvite,
    ): Promise<{ peer?: ChatPeer; error?: string }> => {
      if (!me) return { error: 'Sign in to send a game invite through chat.' };
      const cleaned = normalizeChatUsername(targetUsername);
      if (!isChattableName(cleaned)) return { error: 'Enter a valid friend username.' };
      if (cleaned.toLowerCase() === me.toLowerCase()) {
        return { error: 'You cannot invite yourself.' };
      }

      const verified = await verifyExistingUser(cleaned);
      if (!verified) {
        return { error: `User "@${cleaned}" does not exist.` };
      }

      const senderId = meId ?? (isOnlineEnabled ? await resolveUserId() : null);
      if (senderId && !meId) setMeId(senderId);

      const encoded = encodeGameInviteMessage(invite);
      const result = await sendChatMessage(verified, encoded, me, senderId);
      if (result.error) return { error: result.error };

      const sent = result.message;
      if (sent) {
        const key = verified.username.toLowerCase();
        setHiddenPeers(unhideChatPeer(me, key));
        setSavedPeers(
          saveChatPeer(me, {
            username: verified.username,
            userId: sent.toUserId ?? verified.userId,
            displayName: verified.displayName,
            avatar: verified.avatar,
          }),
        );
        setMessages((prev) =>
          prev.some((item) => item.id === sent.id) ? prev : [...prev, sent].sort(byCreatedAt),
        );
      }
      return { peer: verified };
    },
    [me, meId],
  );

  const switchVoiceFocusTo = useCallback(
    (key: string) => {
      if (!isLocalSpeakerEnabled(voiceSettingsRef.current, key)) {
        setLocalSpeakerEnabled(key, true);
      }
      applyVoiceFocus(key);
      const ring = remoteRingMap[key];
      const topic = topicForRoom(key);
      if (topic && ring && Object.keys(ring.senders).length > 0) {
        const session = getOrCreateSession(key, topic);
        if (session) {
          for (const sender of Object.values(ring.senders)) {
            session.ensurePeerListening(sender.username, sender.micActive, sender.screenActive);
          }
          void session.unlockPlayback();
        }
      } else {
        const existing = sessionsRef.current.get(key);
        if (existing) void existing.unlockPlayback();
      }
      playSfx('switch');
    },
    [applyVoiceFocus, getOrCreateSession, remoteRingMap, topicForRoom],
  );

  const toggleLocalSpeakerFor = useCallback(
    (key: string) => {
      const existing = sessionsRef.current.get(key);
      // If paused due to another room holding focus, clicking Speaker switches focus straight here!
      if (existing?.getSnapshot().pausedByOtherRoom) {
        switchVoiceFocusTo(key);
        return;
      }

      const currentLocal = isLocalSpeakerEnabled(voiceSettingsRef.current, key);
      const next = setLocalSpeakerEnabled(key, !currentLocal);
      const nowEnabled = isLocalSpeakerEnabled(next, key);
      playSfx('switch');

      if (nowEnabled) {
        const ring = remoteRingMap[key];
        const hasRemoteVoice = Boolean(
          ring && Object.values(ring.senders).some((s) => s.micActive),
        );
        if (hasRemoteVoice || existing?.getSnapshot().remoteMicOn) {
          applyVoiceFocus(key);
        }
        const topic = topicForRoom(key);
        if (topic && ring && Object.keys(ring.senders).length > 0) {
          const session = getOrCreateSession(key, topic);
          if (session) {
            for (const sender of Object.values(ring.senders)) {
              session.ensurePeerListening(sender.username, sender.micActive, sender.screenActive);
            }
            void session.unlockPlayback();
          }
        } else if (existing) {
          void existing.unlockPlayback();
        }
      } else if (existing) {
        const snap = existing.getSnapshot();
        if (!snap.micOn && !snap.screenSharing && !snap.remoteScreen) {
          disposeVoiceSession(key);
        }
      }
    },
    [
      applyVoiceFocus,
      disposeVoiceSession,
      getOrCreateSession,
      remoteRingMap,
      switchVoiceFocusTo,
      topicForRoom,
    ],
  );

  const isLocalSpeakerOn = useCallback(
    (key: string) => isLocalSpeakerEnabled(voiceSettings, key),
    [voiceSettings],
  );

  // ── Friendships & Saved Groups ────────────────────────────────────────────
  const [friendBundle, setFriendBundle] = useState<FriendBundle>(EMPTY_FRIENDS);

  useEffect(() => {
    if (!me) {
      setFriendBundle(EMPTY_FRIENDS);
      return;
    }
    let disposed = false;
    void fetchFriends().then((bundle) => {
      if (!disposed) setFriendBundle(bundle);
    });
    const unsubscribe = subscribeFriends((bundle) => {
      if (!disposed) setFriendBundle(bundle);
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [me, meId]);

  const addGroupToFriends = useCallback(
    (groupId: string) => {
      if (!me || !groupId) return;
      setFriendGroupIds(addFriendGroupId(me, groupId));
      playSfx('confirmation');
    },
    [me],
  );

  const removeGroupFromFriends = useCallback(
    (groupId: string) => {
      if (!me || !groupId) return;
      setFriendGroupIds(removeFriendGroupId(me, groupId));
      playSfx('switch');
    },
    [me],
  );

  const sendFriendRequest = useCallback(async (username: string): Promise<string | null> => {
    try {
      setFriendBundle(await requestFriend(username));
      playSfx('confirmation');
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not send that friend request.';
    }
  }, []);

  const respondToFriendRequest = useCallback(
    async (requestId: string, accept: boolean): Promise<string | null> => {
      try {
        setFriendBundle(await respondFriend(requestId, accept));
        playSfx(accept ? 'confirmation' : 'switch');
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : 'Could not update that request.';
      }
    },
    [],
  );

  const cancelFriendRequest = useCallback(async (username: string): Promise<string | null> => {
    try {
      setFriendBundle(await cancelFriendRequestApi(username));
      playSfx('switch');
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not cancel that friend request.';
    }
  }, []);

  const removeFriend = useCallback(
    async (username: string): Promise<string | null> => {
      try {
        setFriendBundle(await unfriend(username));
        const roomKey = username.trim().toLowerCase();
        const session = sessionsRef.current.get(roomKey);
        if (session?.getSnapshot().micOn) {
          await session.disableMic();
          syncRingHeartbeat(roomKey);
        }
        playSfx('switch');
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : 'Could not remove that friend.';
      }
    },
    [syncRingHeartbeat],
  );

  /** Attachments and mic are reserved for friends; a group stays open to its members. */
  const canShareMediaWith = useCallback(
    (key: string) => isGroupKey(key) || areFriends(friendBundle, key),
    [friendBundle],
  );
  const canVoiceWith = canShareMediaWith;

  /** Exclusive Mic toggle: prevents mic/speaker conflicts across multiple chats & groups. */
  const toggleLocalMicFor = useCallback(
    async (key: string): Promise<string | null> => {
      if (!me) return 'Sign in to use voice chat.';
      if (!canVoiceWith(key)) {
        return 'Add this player as a friend before turning on your mic with them.';
      }
      const existing = sessionsRef.current.get(key);
      if (existing?.getSnapshot().micOn) {
        await existing.disableMic();
        syncRingHeartbeat(key);
        if (!existing.getSnapshot().remoteMicOn && activeVoiceRoomRef.current === key) {
          applyVoiceFocus(null);
        }
        playSfx('switch');
        return null;
      }

      // Turn OFF mic in any other room first so hardware mic never conflicts or double-broadcasts.
      for (const [otherKey, otherSession] of sessionsRef.current.entries()) {
        if (otherKey !== key && otherSession.getSnapshot().micOn) {
          await otherSession.disableMic();
          syncRingHeartbeat(otherKey);
        }
      }

      // Take exclusive voice focus for this room so another call cannot bleed into this mic!
      applyVoiceFocus(key);

      const topic = topicForRoom(key);
      if (!topic) return 'Cannot start voice in this chat.';

      const session = getOrCreateSession(key, topic);
      if (!session) return 'Sign in to use voice chat.';

      const err = await session.enableMic();
      if (err) {
        playSfx('error');
        return err;
      }

      // Immediately connect to any remote speakers/sharers already active in this room.
      const existingRing = remoteRingMap[key];
      if (existingRing) {
        for (const sender of Object.values(existingRing.senders)) {
          session.ensurePeerListening(sender.username, sender.micActive, sender.screenActive);
        }
      }

      syncRingHeartbeat(key);
      playSfx('confirmation');
      return null;
    },
    [applyVoiceFocus, canVoiceWith, getOrCreateSession, me, remoteRingMap, syncRingHeartbeat, topicForRoom],
  );

  /** Exclusive Screen Share toggle with independent system audio (never mixed with mic). */
  const toggleScreenShareFor = useCallback(
    async (key: string): Promise<string | null> => {
      if (!me) return 'Sign in to share your screen.';
      const existing = sessionsRef.current.get(key);
      if (existing?.getSnapshot().screenSharing) {
        await existing.stopScreenShare();
        syncRingHeartbeat(key);
        playSfx('switch');
        return null;
      }

      // Stop any existing screen share in another room first to avoid conflicts.
      for (const [otherKey, otherSession] of sessionsRef.current.entries()) {
        if (otherKey !== key && otherSession.getSnapshot().screenSharing) {
          await otherSession.stopScreenShare();
          syncRingHeartbeat(otherKey);
        }
      }

      const topic = topicForRoom(key);
      if (!topic) return 'Cannot share screen in this chat.';

      const session = getOrCreateSession(key, topic);
      if (!session) return 'Sign in to share your screen.';

      const err = await session.startScreenShare();
      if (err) {
        playSfx('error');
        return err;
      }

      if (session.getSnapshot().screenSharing) {
        const existingRing = remoteRingMap[key];
        if (existingRing) {
          for (const sender of Object.values(existingRing.senders)) {
            session.ensurePeerListening(sender.username, sender.micActive, sender.screenActive);
          }
        }
        syncRingHeartbeat(key);
        playSfx('confirmation');
      }
      return null;
    },
    [getOrCreateSession, me, remoteRingMap, syncRingHeartbeat, topicForRoom],
  );

  const toggleShareAudioFor = useCallback((key: string) => {
    const session = sessionsRef.current.get(key);
    if (!session) return;
    session.toggleLocalScreenAudio();
    playSfx('switch');
  }, []);

  const toggleRemoteScreenAudioFor = useCallback((key: string) => {
    const session = sessionsRef.current.get(key);
    if (!session) return;
    session.toggleRemoteScreenAudio();
    playSfx('switch');
  }, []);

  const userVolumeFor = useCallback(
    (username: string) => getUserVolume(voiceSettings, username),
    [voiceSettings],
  );

  const setUserVolumeFor = useCallback((username: string, volume: number) => {
    setUserVolume(username, volume);
  }, []);

  const setMyMicVolume = useCallback((volume: number) => {
    updateVoiceSettings({ micVolume: volume });
  }, []);

  const setLocalScreenVolume = useCallback((volume: number) => {
    updateVoiceSettings({ localScreenAudioVolume: volume });
  }, []);

  const setRemoteScreenVolume = useCallback((volume: number) => {
    updateVoiceSettings({ screenAudioVolume: volume });
  }, []);

  const watchRemoteScreenFor = useCallback(
    (key: string) => {
      const topic = topicForRoom(key);
      if (!topic) return;
      const session = getOrCreateSession(key, topic);
      if (!session) return;
      const ring = remoteRingMap[key];
      if (ring) {
        for (const sender of Object.values(ring.senders)) {
          session.ensurePeerListening(sender.username, sender.micActive, sender.screenActive);
        }
      } else {
        session.ensurePeerListening(undefined, false, true);
      }
      void session.unlockPlayback();
    },
    [getOrCreateSession, remoteRingMap, topicForRoom],
  );

  const voiceFor = useCallback(
    (key: string): VoiceRoomSnapshot => {
      const snap = voiceSnapshots[key];
      const ring = remoteRingMap[key];
      const ringSenders = ring ? Object.values(ring.senders) : [];
      const ringMicPeers = ringSenders
        .filter((s) => s.micActive)
        .map((s) => s.username);
      const ringScreenSharer = ringSenders.find((s) => s.screenActive)?.username ?? null;

      if (!snap) {
        if (ringMicPeers.length === 0 && !ringScreenSharer) return IDLE_VOICE_SNAPSHOT;
        return {
          ...IDLE_VOICE_SNAPSHOT,
          remoteMicOn: ringMicPeers.length > 0,
          remoteActivePeers: ringMicPeers,
          remoteScreenSharer: ringScreenSharer,
          pausedByOtherRoom:
            ringMicPeers.length > 0 &&
            activeVoiceRoomRef.current !== null &&
            activeVoiceRoomRef.current !== key,
        };
      }
      if (ringMicPeers.length === 0 && !ringScreenSharer) return snap;
      const mergedPeers = [...new Set([...snap.remoteActivePeers, ...ringMicPeers])];
      return {
        ...snap,
        remoteMicOn: snap.remoteMicOn || mergedPeers.length > 0,
        remoteActivePeers: mergedPeers,
        remoteScreenSharer: snap.remoteScreenSharer ?? ringScreenSharer,
      };
    },
    [remoteRingMap, voiceSnapshots],
  );

  const unlockVoiceFor = useCallback((key: string) => {
    const session = sessionsRef.current.get(key);
    if (session) void session.unlockPlayback();
  }, []);

  const retryVoiceFor = useCallback(
    async (key: string) => {
      const topic = topicForRoom(key);
      const session =
        sessionsRef.current.get(key) ?? (topic ? getOrCreateSession(key, topic) : null);
      if (!session) return;
      await session.retryConnection();
      const ring = remoteRingMap[key];
      if (ring) {
        for (const sender of Object.values(ring.senders)) {
          session.ensurePeerListening(sender.username, sender.micActive, sender.screenActive);
        }
      }
      syncRingHeartbeat(key);
      playSfx('switch');
    },
    [getOrCreateSession, remoteRingMap, syncRingHeartbeat, topicForRoom],
  );

  const avatarForUsername = useCallback(
    (username: string): string | null => {
      const key = username.trim().toLowerCase();
      if (me && key === me.toLowerCase()) return myAvatar;
      const saved = savedPeers.find((p) => p.key === key);
      if (saved?.avatar) return saved.avatar;
      const open = openChats.find((c) => c.kind === 'dm' && c.key === key);
      return open?.avatar ?? null;
    },
    [me, myAvatar, openChats, savedPeers],
  );

  const isVoiceInUse = useMemo(() => {
    for (const [key, snap] of Object.entries(voiceSnapshots)) {
      if (snap.micOn) return true;
      if (
        snap.remoteMicOn &&
        !snap.pausedByOtherRoom &&
        isLocalSpeakerEnabled(voiceSettings, key)
      ) {
        return true;
      }
    }
    return false;
  }, [voiceSettings, voiceSnapshots]);
  // Automatically mute background game/hub music whenever voice chat is active.
  useEffect(() => {
    setMusicAutoMuted('voice-chat', isVoiceInUse);
    return () => setMusicAutoMuted('voice-chat', false);
  }, [isVoiceInUse]);

  const activeVoiceCount = useMemo(() => {
    const keys = new Set<string>();
    for (const [key, snap] of Object.entries(voiceSnapshots)) {
      if (snap.micOn || snap.remoteMicOn || snap.screenSharing || snap.remoteScreen) {
        keys.add(key);
      }
    }
    for (const [key, ring] of Object.entries(remoteRingMap)) {
      if (Object.keys(ring.senders).length > 0) keys.add(key);
    }
    return keys.size;
  }, [remoteRingMap, voiceSnapshots]);

  const canChat = Boolean(me) && (!isOnlineEnabled || Boolean(meId));

  const value = useMemo<ChatContextValue>(
    () => ({
      me,
      meId,
      myAvatar,
      online: isOnlineEnabled,
      canChat,
      panelOpen,
      setPanelOpen,
      conversations,
      openChats,
      openChat,
      openGroupChat,
      startChatByUsername,
      createGroup,
      addGroupMember,
      closeChat,
      removeConversation,
      toggleChat,
      messagesFor,
      unreadFor,
      totalUnread,
      sendMessage,
      sendAttachment,
      sendGameInvite,
      markRead,
      voiceSettings,
      toggleLocalMicFor,
      toggleLocalSpeakerFor,
      isLocalSpeakerOn,
      switchVoiceFocusTo,
      userVolumeFor,
      setUserVolumeFor,
      setMyMicVolume,
      setLocalScreenVolume,
      setRemoteScreenVolume,
      watchRemoteScreenFor,
      toggleScreenShareFor,
      toggleShareAudioFor,
      toggleRemoteScreenAudioFor,
      voiceFor,
      unlockVoiceFor,
      retryVoiceFor,
      activeVoiceCount,
      avatarForUsername,
      friends: friendBundle.friends,
      pendingIn: friendBundle.pendingIn,
      pendingOut: friendBundle.pendingOut,
      friendGroupIds,
      addGroupToFriends,
      removeGroupFromFriends,
      canShareMediaWith,
      canVoiceWith,
      sendFriendRequest,
      respondToFriendRequest,
      cancelFriendRequest,
      removeFriend,
    }),
    [
      me,
      meId,
      myAvatar,
      canChat,
      panelOpen,
      setPanelOpen,
      conversations,
      openChats,
      openChat,
      openGroupChat,
      startChatByUsername,
      createGroup,
      addGroupMember,
      closeChat,
      removeConversation,
      toggleChat,
      messagesFor,
      unreadFor,
      totalUnread,
      sendMessage,
      sendAttachment,
      sendGameInvite,
      markRead,
      voiceSettings,
      toggleLocalMicFor,
      toggleLocalSpeakerFor,
      isLocalSpeakerOn,
      switchVoiceFocusTo,
      userVolumeFor,
      setUserVolumeFor,
      setMyMicVolume,
      setLocalScreenVolume,
      setRemoteScreenVolume,
      watchRemoteScreenFor,
      toggleScreenShareFor,
      toggleShareAudioFor,
      toggleRemoteScreenAudioFor,
      voiceFor,
      unlockVoiceFor,
      retryVoiceFor,
      activeVoiceCount,
      avatarForUsername,
      friendBundle,
      friendGroupIds,
      addGroupToFriends,
      removeGroupFromFriends,
      canShareMediaWith,
      sendFriendRequest,
      respondToFriendRequest,
      cancelFriendRequest,
      removeFriend,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const context = useContext(ChatContext);
  if (!context) throw new Error('useChat must be used inside ChatProvider');
  return context;
}
