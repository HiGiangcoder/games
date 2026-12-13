import { ChatProvider } from './ChatProvider';
import { ChatDock } from './ChatDock';

/**
 * Lazy boundary for the whole chat subsystem. Keeping the provider + dock in
 * their own chunk keeps the main app bundle small so the hub paints and parses
 * faster; chat mounts right after the first paint.
 */
export default function ChatRoot() {
  return (
    <ChatProvider>
      <ChatDock />
    </ChatProvider>
  );
}
