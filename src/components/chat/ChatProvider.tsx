import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { getAuthUsername, getCurrentUserId, resolveUserId, subscribeAuth } from '@/lib/auth';
import { isOnlineEnabled } from '@/lib/supabase';
import { playSfx } from '@/lib/audioAssets';
import { createGameStorage } from '@/lib/storage';
import {
  getReadMap,
  isChattableName,
  listMyMessages,
  resolveChatPeer,
  sendChatMessage,
  setReadMark,
  subscribeToChat,
  type ChatMessage,
  type ChatPeer,
} from '@/lib/chat';

export interface ChatConversation {
  key: string;
  username: string;
  userId: string | null;
  lastMessage: string;
  lastAt: string;
}

export interface OpenChat {
  key: string;
  username: string;
  userId: string | null;
  collapsed: boolean;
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
  closeChat: (key: string) => void;
  toggleChat: (key: string) => void;
  messagesFor: (key: string) => ChatMessage[];
  unreadFor: (key: string) => number;
  totalUnread: number;
  sendMessage: (key: string, body: string) => Promise<string | null>;
  markRead: (key: string) => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);
const chatPrefs = createGameStorage('chat');
const MAX_OPEN_CHATS = 3;

function byCreatedAt(a: ChatMessage, b: ChatMessage): number {
  return a.createdAt.localeCompare(b.createdAt);
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const map = new Map<string, ChatMessage>();
  for (const message of current) map.set(message.id, message);
  for (const message of incoming) map.set(message.id, message);
  return [...map.values()].sort(byCreatedAt);
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<string | null>(() => getAuthUsername());
  const [meId, setMeId] = useState<string | null>(() => getCurrentUserId());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [openChats, setOpenChats] = useState<OpenChat[]>([]);
  const [reads, setReads] = useState<Record<string, string>>(() => getReadMap());
  const [panelOpen, setPanelOpenState] = useState<boolean>(() =>
    chatPrefs.get<boolean>('panelOpen', false),
  );

  const setPanelOpen = useCallback((open: boolean) => {
    setPanelOpenState(open);
    chatPrefs.set('panelOpen', open);
  }, []);

  useEffect(() => subscribeAuth(setMe), []);

  const refresh = useCallback(async () => {
    if (!me) {
      setMessages([]);
      setMeId(null);
      return;
    }
    const id = await resolveUserId();
    setMeId(id);
    const list = await listMyMessages(me, id);
    setMessages((prev) => mergeMessages(prev, list));
  }, [me]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!me) return;
    return subscribeToChat(me, (message) => {
      setMessages((prev) =>
        prev.some((item) => item.id === message.id) ? prev : [...prev, message].sort(byCreatedAt),
      );
      if (message.fromUsername.toLowerCase() === me.toLowerCase()) return;
      setOpenChats((prev) => {
        const key = message.fromUsername.toLowerCase();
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
            username: message.fromUsername,
            userId: message.fromUserId,
            collapsed: false,
          },
        ];
        return next.slice(-MAX_OPEN_CHATS);
      });
      playSfx('bong');
    });
  }, [me]);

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

  // Drop expired bubbles live so the 24h retention rule is visible in the UI.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setMessages((prev) => {
        const fresh = prev.filter((message) => new Date(message.expiresAt).getTime() > Date.now());
        return fresh.length === prev.length ? prev : fresh;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const openChat = useCallback(
    async (peer: ChatPeer) => {
      const username = peer.username?.trim();
      if (!isChattableName(username)) return;
      const key = username.toLowerCase();
      if (me?.toLowerCase() === key) return;
      void refresh();
      setOpenChats((prev) => {
        const existing = prev.find((chat) => chat.key === key);
        if (existing) {
          return prev.map((chat) =>
            chat.key === key ? { ...chat, collapsed: false } : chat,
          );
        }
        return [
          ...prev,
          { key, username, userId: peer.userId ?? null, collapsed: false },
        ].slice(-MAX_OPEN_CHATS);
      });
      const resolved = await resolveChatPeer({ username, userId: peer.userId });
      if (resolved) {
        setOpenChats((prev) =>
          prev.map((chat) =>
            chat.key === key
              ? { ...chat, username: resolved.username, userId: resolved.userId ?? chat.userId }
              : chat,
          ),
        );
      }
    },
    [me, refresh],
  );

  const closeChat = useCallback((key: string) => {
    setOpenChats((prev) => prev.filter((chat) => chat.key !== key));
  }, []);

  const toggleChat = useCallback((key: string) => {
    setOpenChats((prev) =>
      prev.map((chat) => (chat.key === key ? { ...chat, collapsed: !chat.collapsed } : chat)),
    );
  }, []);

  const markRead = useCallback((key: string) => {
    const at = new Date().toISOString();
    setReadMark(key, at);
    setReads((prev) => ({ ...prev, [key]: at }));
  }, []);

  const messagesFor = useCallback(
    (key: string) => {
      if (!me) return [];
      const meLower = me.toLowerCase();
      return messages.filter((message) => {
        const outgoing = message.fromUsername.toLowerCase() === meLower;
        const peer = outgoing ? message.toUsername : message.fromUsername;
        return peer.toLowerCase() === key;
      });
    },
    [messages, me],
  );

  const unreadFor = useCallback(
    (key: string) => {
      if (!me) return 0;
      const meLower = me.toLowerCase();
      const since = reads[key] ?? '';
      return messages.reduce((count, message) => {
        const isIncoming =
          message.toUsername.toLowerCase() === meLower &&
          message.fromUsername.toLowerCase() === key;
        return isIncoming && message.createdAt > since ? count + 1 : count;
      }, 0);
    },
    [messages, me, reads],
  );

  const conversations = useMemo<ChatConversation[]>(() => {
    if (!me) return [];
    const meLower = me.toLowerCase();
    const map = new Map<string, ChatConversation>();
    for (const message of messages) {
      const outgoing = message.fromUsername.toLowerCase() === meLower;
      const username = outgoing ? message.toUsername : message.fromUsername;
      const userId = outgoing ? message.toUserId : message.fromUserId;
      const key = username.toLowerCase();
      if (!isChattableName(username) || key === meLower) continue;
      const existing = map.get(key);
      if (!existing || message.createdAt > existing.lastAt) {
        map.set(key, {
          key,
          username,
          userId,
          lastMessage: message.body,
          lastAt: message.createdAt,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [messages, me]);

  const totalUnread = useMemo(
    () => conversations.reduce((sum, conversation) => sum + unreadFor(conversation.key), 0),
    [conversations, unreadFor],
  );

  const sendMessage = useCallback(
    async (key: string, body: string) => {
      if (!me) return 'Sign in to chat.';
      const target = openChats.find((chat) => chat.key === key) ??
        conversations.find((conversation) => conversation.key === key);
      if (!target) return 'You cannot chat with this player.';
      const result = await sendChatMessage(
        { username: target.username, userId: target.userId },
        body,
        me,
        meId,
      );
      if (result.error) return result.error;
      const sent = result.message;
      if (sent) {
        setMessages((prev) =>
          prev.some((item) => item.id === sent.id) ? prev : [...prev, sent].sort(byCreatedAt),
        );
      }
      return null;
    },
    [conversations, me, meId, openChats],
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
      closeChat,
      toggleChat,
      messagesFor,
      unreadFor,
      totalUnread,
      sendMessage,
      markRead,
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
      closeChat,
      toggleChat,
      messagesFor,
      unreadFor,
      totalUnread,
      sendMessage,
      markRead,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const context = useContext(ChatContext);
  if (!context) throw new Error('useChat must be used inside ChatProvider');
  return context;
}
