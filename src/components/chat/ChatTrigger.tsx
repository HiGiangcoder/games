import type { ReactNode } from 'react';
import { isChattableName } from '@/lib/chat';
import { useChat } from './ChatProvider';

interface ChatTriggerProps {
  username: string | null | undefined;
  userId?: string | null;
  className?: string;
  children?: ReactNode;
}

/**
 * Renders a player name as a button that opens (or focuses) a small chat
 * window. Falls back to plain text for guests and for the current user.
 */
export function ChatTrigger({ username, userId, className, children }: ChatTriggerProps) {
  const { me, openChat } = useChat();
  const name = username?.trim();

  if (
    !me ||
    !isChattableName(name) ||
    me.toLowerCase() === name.toLowerCase()
  ) {
    return <>{children ?? name ?? ''}</>;
  }

  return (
    <button
      type="button"
      className={`chat-trigger${className ? ` ${className}` : ''}`}
      title={`Chat with ${name}`}
      onClick={(event) => {
        event.stopPropagation();
        void openChat({ username: name, userId });
      }}
    >
      {children ?? name}
      <span className="chat-trigger-icon" aria-hidden="true">
        💬
      </span>
    </button>
  );
}
