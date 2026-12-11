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
  resolveUserId,
  subscribeAuth,
  validateUsername,
} from '@/lib/auth';
import { isOnlineEnabled } from '@/lib/supabase';
import { playSfx } from '@/lib/audioAssets';
import { createGameStorage } from '@/lib/storage';
import {
  broadcastToGroupMembers,
  CHAT_MAX_LENGTH,
  createChatGroupRecord,
  createGroupMessageRecord,
  getHiddenPeers,
  getReadMap,
  getSavedGroups,
  getSavedPeers,
  groupIdFromKey,
  groupKeyOf,
  hideChatPeer,
  isChattableName,
  isGroupKey,
  listMyMessages,
  normalizeChatUsername,
  readGroupMessages,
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
  upsertSavedGroup,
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
  getVoiceSettings,
  isEffectiveSpeakerEnabled,
  isLocalSpeakerEnabled,
  resetVoiceSettings,
  setLocalSpeakerEnabled,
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
  expiresAt: string;
}

export interface ChatConversation {
  key: string;
  kind: ChatKind;
  /** Username for DM, or group name for Group. */
  title: string;
  username: string;
  userId: string | null;
  displayName: string | null;
  groupId: string | null;
  members: GroupMember[];
  lastMessage: string;
  lastSender: string | null;
  lastFromMe: boolean;
  lastAt: string;
  hasMessages: boolean;
  isOpen: boolean;
  voiceActive: boolean;
}

export interface OpenChat {
  key: string;
  kind: ChatKind;
  title: string;
  username: string;
  userId: string | null;
  displayName: string | null;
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
  markRead: (key: string) => void;
  voiceSettings: VoiceSettings;
  updateVoice: (patch: Partial<VoiceSettings>) => void;
  resetVoice: () => void;
  toggleGlobalMic: () => void;
  toggleGlobalSpeaker: () => void;
  toggleLocalMicFor: (key: string) => Promise<string | null>;
  toggleLocalSpeakerFor: (key: string) => void;
  isLocalSpeakerOn: (key: string) => boolean;
  voiceFor: (key: string) => VoiceRoomSnapshot;
  unlockVoiceFor: (key: string) => void;
  activeVoiceCount: number;
  anyMicLive: boolean;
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

interface RemoteRingEntry {
  roomKey: string;
  kind: ChatKind;
  groupId?: string;
  /** Map of senderLower -> { username, lastSeen } */
  senders: Record<string, { username: string; userId: string | null; lastSeen: number }>;
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<string | null>(() => getAuthUsername());
  const [meId, setMeId] = useState<string | null>(() => getCurrentUserId());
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
  const [openChats, setOpenChats] = useState<OpenChat[]>([]);
  const [reads, setReads] = useState<Record<string, string>>(() => getReadMap());
  const [panelOpen, setPanelOpenState] = useState<boolean>(() =>
    chatPrefs.get<boolean>('panelOpen', false),
  );
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => getVoiceSettings());
  const [voiceSnapshots, setVoiceSnapshots] = useState<Record<string, VoiceRoomSnapshot>>({});
  const [remoteRingMap, setRemoteRingMap] = useState<Record<string, RemoteRingEntry>>({});

  const focusCounterRef = useRef(0);
  const sessionsRef = useRef<Map<string, VoiceRoomSession>>(new Map());
  const ringSendersRef = useRef<
    Map<string, { timer: number; stopAll: () => void }>
  >(new Map());
  const meRef = useRef(me);
  meRef.current = me;
  const meIdRef = useRef(meId);
  meIdRef.current = meId;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const voiceSettingsRef = useRef(voiceSettings);
  voiceSettingsRef.current = voiceSettings;

  useEffect(() => subscribeVoiceSettings(setVoiceSettings), []);

  const setPanelOpen = useCallback((open: boolean) => {
    setPanelOpenState(open);
    chatPrefs.set('panelOpen', open);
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
      setVoiceSnapshots((prev) => {
        if (!(roomKey in prev)) return prev;
        const next = { ...prev };
        delete next[roomKey];
        return next;
      });
    },
    [stopRingHeartbeat],
  );

  const disposeAllVoice = useCallback(() => {
    for (const key of [...ringSendersRef.current.keys()]) {
      stopRingHeartbeat(key);
    }
    for (const session of sessionsRef.current.values()) {
      session.dispose();
    }
    sessionsRef.current.clear();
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

  const startRingHeartbeat = useCallback(
    (
      roomKey: string,
      targetUsernames: string[],
      meta: { roomKind: 'dm' | 'group'; groupId?: string; groupName?: string },
    ) => {
      stopRingHeartbeat(roomKey);
      const currentMe = meRef.current;
      if (!currentMe) return;
      const meLower = currentMe.toLowerCase();
      const recipients = targetUsernames.filter((name) => name.trim().toLowerCase() !== meLower);
      if (recipients.length === 0) return;

      const senders = recipients.map((name) => createVoiceRingSender(name));
      const sendActive = () => {
        const payload = {
          roomKind: meta.roomKind,
          groupId: meta.groupId,
          groupName: meta.groupName,
          from: meRef.current ?? currentMe,
          fromUserId: meIdRef.current,
          active: true,
          ts: Date.now(),
        };
        for (const sender of senders) sender.notify(payload);
      };
      sendActive();
      const timer = window.setInterval(sendActive, VOICE_RING_INTERVAL_MS);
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
            ts: Date.now(),
          };
          for (const sender of senders) {
            sender.notify(payload);
            sender.close();
          }
        },
      });
    },
    [stopRingHeartbeat],
  );

  useEffect(() => subscribeAuth(setMe), []);

  // Reset per-account chat + group + voice state cleanly on login / account switch / logout.
  useEffect(() => {
    disposeAllVoice();
    if (!me) {
      setMessages([]);
      setGroups([]);
      setGroupMessages([]);
      setOpenChats([]);
      setSavedPeers([]);
      setHiddenPeers({});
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
  }, [disposeAllVoice, me]);

  // Clean up all voice tracks & notify peers when closing the tab or unmounting provider.
  useEffect(() => {
    const onUnload = () => disposeAllVoice();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      disposeAllVoice();
    };
  }, [disposeAllVoice]);

  const refresh = useCallback(async () => {
    if (!me) {
      setMessages([]);
      setMeId(null);
      return;
    }
    const id = await resolveUserId();
    setMeId(id);
    const list = await listMyMessages(me, id);
    setMessages((prev) => mergeById(prev, list));
  }, [me]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Subscribe to incoming 1-1 DM messages.
  useEffect(() => {
    if (!me) return;
    return subscribeToChat(me, (message) => {
      setMessages((prev) =>
        prev.some((item) => item.id === message.id) ? prev : [...prev, message].sort(byCreatedAt),
      );
      if (message.fromUsername.toLowerCase() === me.toLowerCase()) return;

      const key = message.fromUsername.toLowerCase();
      setHiddenPeers(unhideChatPeer(me, key));
      setSavedPeers(
        saveChatPeer(me, {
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
            groupId: null,
            members: [],
            collapsed: false,
            focusSeq: 0,
          },
        ];
        return next.slice(-MAX_OPEN_CHATS);
      });
      playSfx('bong');
    });
  }, [me]);

  // Subscribe to incoming Group invitations, member updates, and live group messages.
  useEffect(() => {
    if (!me) return;
    const meLower = me.toLowerCase();
    return subscribeGroupInbox(me, (event) => {
      const updatedGroups = upsertSavedGroup(me, event.group);
      setGroups(updatedGroups);
      const key = groupKeyOf(event.group.id);
      setHiddenPeers(unhideChatPeer(me, key));

      setOpenChats((prev) =>
        prev.map((chat) =>
          chat.key === key
            ? { ...chat, title: event.group.name, members: event.group.members }
            : chat,
        ),
      );

      if (event.type === 'group-message') {
        saveGroupMessageLocal(event.message);
        setGroupMessages((prev) => mergeById(prev, [event.message]));
        if (event.message.fromUsername.toLowerCase() !== meLower) {
          playSfx('bong');
        }
      } else {
        playSfx('open');
      }
    });
  }, [me]);

  // Subscribe to incoming voice presence pings (both DM and Group).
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

      if (!event.active) {
        setRemoteRingMap((prev) => {
          const entry = prev[roomKey];
          if (!entry || !(senderLower in entry.senders)) return prev;
          const nextSenders = { ...entry.senders };
          delete nextSenders[senderLower];
          const next = { ...prev };
          if (Object.keys(nextSenders).length === 0) {
            delete next[roomKey];
            const session = sessionsRef.current.get(roomKey);
            if (session && !session.getSnapshot().micOn) {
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

      // If BOTH Global Speaker & Local Speaker are ON (defaults ON), auto-join listen-only.
      if (isEffectiveSpeakerEnabled(voiceSettingsRef.current, roomKey)) {
        const topic = topicForRoom(roomKey);
        if (topic) {
          const session = getOrCreateSession(roomKey, topic);
          if (session && session.getSnapshot().status === 'idle') {
            session.joinListenOnly(senderName);
          }
        }
      }
    });
  }, [disposeVoiceSession, getOrCreateSession, me, topicForRoom]);

  // Expire stale remote voice rings if a peer disconnected abruptly.
  useEffect(() => {
    if (!me) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setRemoteRingMap((prev) => {
        let changed = false;
        const next: Record<string, RemoteRingEntry> = {};
        for (const [roomKey, entry] of Object.entries(prev)) {
          const freshSenders: RemoteRingEntry['senders'] = {};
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
            if (session && !session.getSnapshot().micOn) {
              disposeVoiceSession(roomKey);
            }
          }
        }
        return changed ? next : prev;
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [disposeVoiceSession, me]);

  // Realtime can miss events while the tab sleeps; refresh when it wakes up.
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

  // Drop expired DM & Group messages live after 24h.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setMessages((prev) => {
        const fresh = prev.filter((message) => new Date(message.expiresAt).getTime() > now);
        return fresh.length === prev.length ? prev : fresh;
      });
      setGroupMessages((prev) => {
        const fresh = prev.filter((message) => new Date(message.expiresAt).getTime() > now);
        return fresh.length === prev.length ? prev : fresh;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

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

      const resolved = await resolveChatPeer({ username });
      if (!resolved || (isOnlineEnabled && !resolved.userId)) {
        return {
          error: isOnlineEnabled
            ? `No account found for "@${username}".`
            : 'Enter a valid username.',
        };
      }

      await openChat(resolved);
      return { peer: resolved };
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
        if (!clean) continue;
        if (clean.toLowerCase() === meLower) continue;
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
        const peer = await resolveChatPeer({ username: name });
        if (!peer || (isOnlineEnabled && !peer.userId)) {
          return { error: `No account found for "@${name}".` };
        }
        resolvedMembers.push({ username: peer.username, userId: peer.userId ?? null });
      }

      const group = createChatGroupRecord(
        cleanName,
        { username: me, userId: meId },
        resolvedMembers,
      );
      const updated = upsertSavedGroup(me, group);
      setGroups(updated);
      groupsRef.current = updated;
      broadcastToGroupMembers(group, { type: 'group-sync', group }, me);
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

      const peer = await resolveChatPeer({ username: name });
      if (!peer || (isOnlineEnabled && !peer.userId)) {
        return isOnlineEnabled
          ? `No account found for "@${name}".`
          : 'Enter a valid username.';
      }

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
      broadcastToGroupMembers(updatedGroup, { type: 'group-sync', group: updatedGroup }, me);
      playSfx('confirmation');
      return null;
    },
    [me],
  );

  const closeChat = useCallback(
    (key: string) => {
      const session = sessionsRef.current.get(key);
      if (session?.getSnapshot().micOn) {
        disposeVoiceSession(key);
      }
      setOpenChats((prev) => prev.filter((chat) => chat.key !== key));
    },
    [disposeVoiceSession],
  );

  /** Remove ANY user OR group from the recent chats list & close their window/voice. */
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
            expiresAt: msg.expiresAt,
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
          expiresAt: message.expiresAt,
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
      { username: string; userId: string | null; displayName: string | null; addedAt: string }
    >();

    for (const saved of savedPeers) {
      if (saved.key === meLower || !isChattableName(saved.username)) continue;
      peerMeta.set(saved.key, {
        username: saved.username,
        userId: saved.userId,
        displayName: saved.displayName,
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
        addedAt: existing?.addedAt ?? new Date().toISOString(),
      });
    }

    const isVoiceActive = (key: string): boolean => {
      const snap = voiceSnapshots[key];
      const ring = remoteRingMap[key];
      return Boolean(
        snap?.micOn ||
          snap?.remoteMicOn ||
          (ring && Object.keys(ring.senders).length > 0),
      );
    };

    const map = new Map<string, ChatConversation>();

    // 1. 1-1 DM threads from messages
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
          groupId: null,
          members: [],
          lastMessage: message.body,
          lastSender: message.fromUsername,
          lastFromMe: outgoing,
          lastAt: message.createdAt,
          hasMessages: true,
          isOpen: openKeys.has(key),
          voiceActive: isVoiceActive(key),
        });
      }
    }

    for (const [key, conv] of [...map.entries()]) {
      const hiddenAt = hiddenPeers[key];
      if (hiddenAt && conv.lastAt <= hiddenAt && !openKeys.has(key) && !isVoiceActive(key)) {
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
        groupId: null,
        members: [],
        lastMessage: '',
        lastSender: null,
        lastFromMe: false,
        lastAt: meta.addedAt,
        hasMessages: false,
        isOpen: openKeys.has(key),
        voiceActive: isVoiceActive(key),
      });
    }

    // 2. Group chats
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
      const lastAt = latest ? latest.createdAt : group.updatedAt || group.createdAt;
      const hiddenAt = hiddenPeers[key];
      if (hiddenAt && lastAt <= hiddenAt && !openKeys.has(key) && !isVoiceActive(key)) {
        continue;
      }
      map.set(key, {
        key,
        kind: 'group',
        title: group.name,
        username: group.name,
        userId: null,
        displayName: null,
        groupId: group.id,
        members: group.members,
        lastMessage: latest ? latest.body : '',
        lastSender: latest ? latest.fromUsername : null,
        lastFromMe: latest ? latest.fromUsername.toLowerCase() === meLower : false,
        lastAt,
        hasMessages: Boolean(latest),
        isOpen: openKeys.has(key),
        voiceActive: isVoiceActive(key),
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
        broadcastToGroupMembers(
          updatedGroup,
          { type: 'group-message', group: updatedGroup, message },
          me,
        );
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

  /** Connect listen-only or tear down purely listen-only sessions whenever speaker state changes. */
  const syncListeningForRoom = useCallback(
    (roomKey: string, nextSettings: VoiceSettings) => {
      const canHear = isEffectiveSpeakerEnabled(nextSettings, roomKey);
      const ring = remoteRingMap[roomKey];
      const existing = sessionsRef.current.get(roomKey);

      if (canHear) {
        if (ring && Object.keys(ring.senders).length > 0) {
          const topic = topicForRoom(roomKey);
          if (topic) {
            const session = getOrCreateSession(roomKey, topic);
            if (session) {
              if (session.getSnapshot().status === 'idle') {
                const firstSender = Object.values(ring.senders)[0]?.username;
                session.joinListenOnly(firstSender);
              }
              void session.unlockPlayback();
            }
          }
        } else if (existing) {
          void existing.unlockPlayback();
        }
      } else if (existing && !existing.getSnapshot().micOn) {
        disposeVoiceSession(roomKey);
      }
    },
    [disposeVoiceSession, getOrCreateSession, remoteRingMap, topicForRoom],
  );

  const toggleGlobalMic = useCallback(() => {
    updateVoiceSettings({ globalMicEnabled: !voiceSettingsRef.current.globalMicEnabled });
    playSfx('switch');
  }, []);

  const toggleGlobalSpeaker = useCallback(() => {
    const next = updateVoiceSettings({ speakerEnabled: !voiceSettingsRef.current.speakerEnabled });
    playSfx('switch');
    const keys = new Set<string>([
      ...Object.keys(remoteRingMap),
      ...sessionsRef.current.keys(),
    ]);
    for (const key of keys) {
      syncListeningForRoom(key, next);
    }
  }, [remoteRingMap, syncListeningForRoom]);

  const toggleLocalSpeakerFor = useCallback(
    (key: string) => {
      const currentLocal = isLocalSpeakerEnabled(voiceSettingsRef.current, key);
      const next = setLocalSpeakerEnabled(key, !currentLocal);
      playSfx('switch');
      syncListeningForRoom(key, next);
    },
    [syncListeningForRoom],
  );

  const isLocalSpeakerOn = useCallback(
    (key: string) => isLocalSpeakerEnabled(voiceSettings, key),
    [voiceSettings],
  );

  const toggleLocalMicFor = useCallback(
    async (key: string): Promise<string | null> => {
      if (!me) return 'Sign in to use voice chat.';
      const existing = sessionsRef.current.get(key);
      if (existing?.getSnapshot().micOn) {
        await existing.disableMic();
        stopRingHeartbeat(key);
        playSfx('switch');
        return null;
      }

      // If Global Mic was muted, automatically unmute Global Mic when explicitly activating a local mic.
      if (!voiceSettingsRef.current.globalMicEnabled) {
        updateVoiceSettings({ globalMicEnabled: true });
      }

      // Only transmit mic to one room (user or group) at a time.
      for (const [otherKey, otherSession] of sessionsRef.current.entries()) {
        if (otherKey !== key && otherSession.getSnapshot().micOn) {
          await otherSession.disableMic();
          stopRingHeartbeat(otherKey);
        }
      }

      const topic = topicForRoom(key);
      if (!topic) return 'Cannot start voice in this chat.';

      const session = getOrCreateSession(key, topic);
      if (!session) return 'Sign in to use voice chat.';

      const err = await session.enableMic();
      if (err) {
        playSfx('error');
        return err;
      }

      if (isGroupKey(key)) {
        const gid = groupIdFromKey(key);
        const group = groupsRef.current.find((g) => g.id === gid);
        if (group) {
          startRingHeartbeat(
            key,
            group.members.map((m) => m.username),
            { roomKind: 'group', groupId: group.id, groupName: group.name },
          );
        }
      } else {
        const target =
          openChats.find((chat) => chat.key === key) ??
          conversations.find((conversation) => conversation.key === key);
        if (target) {
          startRingHeartbeat(key, [target.username], { roomKind: 'dm' });
        }
      }

      playSfx('confirmation');
      return null;
    },
    [
      conversations,
      getOrCreateSession,
      me,
      openChats,
      startRingHeartbeat,
      stopRingHeartbeat,
      topicForRoom,
    ],
  );

  const updateVoice = useCallback((patch: Partial<VoiceSettings>) => {
    updateVoiceSettings(patch);
  }, []);

  const resetVoice = useCallback(() => {
    resetVoiceSettings();
    playSfx('click');
  }, []);

  const voiceFor = useCallback(
    (key: string): VoiceRoomSnapshot => {
      const snap = voiceSnapshots[key];
      const ring = remoteRingMap[key];
      const ringPeers = ring ? Object.values(ring.senders).map((s) => s.username) : [];
      if (!snap) {
        if (ringPeers.length === 0) return IDLE_VOICE_SNAPSHOT;
        return {
          ...IDLE_VOICE_SNAPSHOT,
          remoteMicOn: true,
          remoteActivePeers: ringPeers,
        };
      }
      if (ringPeers.length === 0) return snap;
      const mergedPeers = [...new Set([...snap.remoteActivePeers, ...ringPeers])];
      return {
        ...snap,
        remoteMicOn: true,
        remoteActivePeers: mergedPeers,
      };
    },
    [remoteRingMap, voiceSnapshots],
  );

  const unlockVoiceFor = useCallback((key: string) => {
    const session = sessionsRef.current.get(key);
    if (session) void session.unlockPlayback();
  }, []);

  const activeVoiceCount = useMemo(() => {
    const keys = new Set<string>();
    for (const [key, snap] of Object.entries(voiceSnapshots)) {
      if (snap.micOn || snap.remoteMicOn) keys.add(key);
    }
    for (const [key, ring] of Object.entries(remoteRingMap)) {
      if (Object.keys(ring.senders).length > 0) keys.add(key);
    }
    return keys.size;
  }, [remoteRingMap, voiceSnapshots]);

  const anyMicLive = useMemo(
    () => Object.values(voiceSnapshots).some((snap) => snap.micOn),
    [voiceSnapshots],
  );

  const canChat = Boolean(me) && (!isOnlineEnabled || Boolean(meId));

  const value = useMemo<ChatContextValue>(
    () => ({
      me,
      meId,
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
      markRead,
      voiceSettings,
      updateVoice,
      resetVoice,
      toggleGlobalMic,
      toggleGlobalSpeaker,
      toggleLocalMicFor,
      toggleLocalSpeakerFor,
      isLocalSpeakerOn,
      voiceFor,
      unlockVoiceFor,
      activeVoiceCount,
      anyMicLive,
    }),
    [
      me,
      meId,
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
      markRead,
      voiceSettings,
      updateVoice,
      resetVoice,
      toggleGlobalMic,
      toggleGlobalSpeaker,
      toggleLocalMicFor,
      toggleLocalSpeakerFor,
      isLocalSpeakerOn,
      voiceFor,
      unlockVoiceFor,
      activeVoiceCount,
      anyMicLive,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const context = useContext(ChatContext);
  if (!context) throw new Error('useChat must be used inside ChatProvider');
  return context;
}
