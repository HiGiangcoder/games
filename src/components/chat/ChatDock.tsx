import { useEffect, useRef, useState, type FormEvent } from 'react';
import { validateUsername } from '@/lib/auth';
import { resolveChatPeer } from '@/lib/chat';
import { useChat, type OpenChat } from './ChatProvider';
import './Chat.css';

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function Avatar({ username }: { username: string }) {
  return (
    <span className="chat-avatar" aria-hidden="true">
      {username.slice(0, 1).toUpperCase()}
    </span>
  );
}

function ChatWindow({ chat }: { chat: OpenChat }) {
  const {
    me,
    online,
    canChat,
    messagesFor,
    sendMessage,
    closeChat,
    toggleChat,
    markRead,
    unreadFor,
  } = useChat();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const list = messagesFor(chat.key);
  const unread = unreadFor(chat.key);
  const peerNeedsAccount = online && !chat.userId;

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
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !chat.collapsed) markRead(chat.key);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [chat.collapsed, chat.key, markRead]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !draft.trim()) return;
    setBusy(true);
    setStatus(null);
    const error = await sendMessage(chat.key, draft);
    setBusy(false);
    if (error) setStatus(error);
    else setDraft('');
  };

  return (
    <section
      className={`chat-window ${chat.collapsed ? 'chat-window-collapsed' : ''}`}
      aria-label={`Chat with ${chat.username}`}
    >
      <header
        className="chat-window-head"
        onClick={() => {
          if (chat.collapsed) toggleChat(chat.key);
        }}
      >
        <Avatar username={chat.username} />
        <span className="chat-window-title">
          <span className="chat-window-name">{chat.username}</span>
          {chat.collapsed && unread > 0 && (
            <span className="chat-unread-dot">{unread > 9 ? '9+' : unread}</span>
          )}
        </span>
        <span className="chat-window-actions">
          <button
            type="button"
            className="chat-window-btn"
            aria-label={chat.collapsed ? `Expand chat with ${chat.username}` : `Minimize chat with ${chat.username}`}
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
            aria-label={`Close chat with ${chat.username}`}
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
          <div className="chat-window-messages" ref={listRef}>
            {list.length === 0 ? (
              <p className="chat-window-empty">
                {peerNeedsAccount
                  ? `${chat.username} needs to sign in before you can chat online.`
                  : `Say hi to ${chat.username} 👋`}
              </p>
            ) : (
              list.map((message) => {
                const mine = me != null && message.fromUsername.toLowerCase() === me.toLowerCase();
                return (
                  <div
                    key={message.id}
                    className={`chat-bubble ${mine ? 'chat-bubble-mine' : ''}`}
                  >
                    <p className="chat-bubble-text">{message.body}</p>
                    <span className="chat-bubble-time">{formatClock(message.createdAt)}</span>
                  </div>
                );
              })
            )}
          </div>

          <form className="chat-window-composer" onSubmit={(event) => void handleSubmit(event)}>
            <input
              type="text"
              className="chat-composer-input"
              value={draft}
              maxLength={1000}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={
                !canChat ? 'Sign in to chat…' : peerNeedsAccount ? 'Player not signed in' : 'Message…'
              }
              aria-label={`Message ${chat.username}`}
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
    unreadFor,
    totalUnread,
  } = useChat();

  const [target, setTarget] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);

  const handleStartChat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = target.trim();
    const err = validateUsername(name);
    if (err) {
      setTargetError(err);
      return;
    }
    const peer = await resolveChatPeer({ username: name });
    if (!peer || (online && !peer.userId)) {
      setTargetError(
        online ? 'No signed-in account with that username.' : 'Enter a valid username.',
      );
      return;
    }
    setTarget('');
    setTargetError(null);
    void openChat(peer);
  };

  if (!me) return null;

  return (
    <>
      <button
        type="button"
        className="chat-rail-btn"
        onClick={() => setPanelOpen(!panelOpen)}
        aria-label={panelOpen ? 'Close chat list' : 'Open chat list'}
        aria-expanded={panelOpen}
      >
        <span aria-hidden="true">💬</span>
        {totalUnread > 0 && (
          <span className="chat-rail-badge">{totalUnread > 9 ? '9+' : totalUnread}</span>
        )}
      </button>

      <aside
        className={`chat-panel ${panelOpen ? 'chat-panel-open' : ''}`}
        aria-label="Chat list"
        aria-hidden={!panelOpen}
        inert={!panelOpen}
      >
        <header className="chat-panel-head">
          <div>
            <h2 className="chat-panel-title">Chats</h2>
            <p className="chat-panel-sub">Every message disappears after 24h.</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost chat-icon-btn"
            onClick={() => setPanelOpen(false)}
            aria-label="Close chat list"
          >
            ✕
          </button>
        </header>

        {(!online || canChat) && (
          <form className="chat-new-form" onSubmit={(event) => void handleStartChat(event)}>
            <input
              type="text"
              className="chat-new-input"
              value={target}
              maxLength={20}
              onChange={(event) => {
                setTarget(event.target.value);
                setTargetError(null);
              }}
              placeholder="Message @username"
              aria-label="Start a chat with a username"
            />
            <button type="submit" className="btn chat-new-btn" disabled={!target.trim()}>
              Chat
            </button>
          </form>
        )}
        {targetError && (
          <p className="chat-new-error" role="status">
            {targetError}
          </p>
        )}

        {online && !canChat ? (
          <p className="chat-panel-hint">Sign in to chat with other players.</p>
        ) : conversations.length === 0 ? (
          <p className="chat-panel-empty">
            No chats yet. Click a player's name in a game to start one.
          </p>
        ) : (
          <ul className="chat-conversation-list">
            {conversations.map((conversation) => {
              const unread = unreadFor(conversation.key);
              return (
                <li key={conversation.key}>
                  <button
                    type="button"
                    className={`chat-conversation ${unread > 0 ? 'chat-conversation-unread' : ''}`}
                    onClick={() => void openChat({ username: conversation.username, userId: conversation.userId })}
                  >
                    <Avatar username={conversation.username} />
                    <span className="chat-conversation-main">
                      <span className="chat-conversation-name">{conversation.username}</span>
                      <span className="chat-conversation-preview">{conversation.lastMessage}</span>
                    </span>
                    <span className="chat-conversation-meta">
                      <span>{formatClock(conversation.lastAt)}</span>
                      {unread > 0 && (
                        <span className="chat-unread-dot">{unread > 9 ? '9+' : unread}</span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <p className="chat-panel-foot">
          For safety, chats are temporary: messages are removed automatically 24 hours after they
          are sent.
        </p>
      </aside>

      <div className="chat-windows" aria-live="polite">
        {openChats.map((chat) => (
          <ChatWindow key={chat.key} chat={chat} />
        ))}
      </div>
    </>
  );
}
