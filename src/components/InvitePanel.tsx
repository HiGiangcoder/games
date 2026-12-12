import { useState } from 'react';
import { getAuthUsername, validateUsername } from '@/lib/auth';
import { getGameById } from '@/games/registry';
import { verifyExistingUser } from '@/lib/chat';
import { buildInviteLink, createInvite, createMatch } from '@/lib/multiplayer';
import { useChat } from '@/components/chat/ChatProvider';
import { playSfx } from '@/lib/audioAssets';
import './InvitePanel.css';

interface InvitePanelProps {
  gameId: string;
  /** Initial DB state for a host-created match (turn-based games pass a board). */
  initialState?: Record<string, unknown>;
  onMatchCreated?: (matchId: string) => void;
}

export function InvitePanel({ gameId, initialState = {}, onMatchCreated }: InvitePanelProps) {
  const { sendGameInvite } = useChat();
  const [targetUsername, setTargetUsername] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const username = getAuthUsername();
  const gameTitle = getGameById(gameId)?.title ?? gameId;

  const ensureMatch = async (): Promise<string> => {
    const match = await createMatch(gameId, initialState);
    onMatchCreated?.(match.id);
    const inviteLink = buildInviteLink(gameId, match.id);
    setLink(inviteLink);
    return match.id;
  };

  const handleCopyLink = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const matchId = await ensureMatch();
      const inviteLink = buildInviteLink(gameId, matchId);
      await navigator.clipboard.writeText(inviteLink).catch(() => undefined);
      playSfx('confirmation');
      setStatus(
        'Invite link copied. Send or paste it in any chat — friends can click it to jump straight into your match.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSendUsernameInvite = async () => {
    if (!username) {
      setStatus('Sign in to send a game invite via chat.');
      return;
    }
    const target = targetUsername.trim().replace(/^@+/, '');
    const err = validateUsername(target);
    if (err) {
      setStatus(err);
      return;
    }
    if (target.toLowerCase() === username.toLowerCase()) {
      setStatus('You cannot invite yourself.');
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const peer = await verifyExistingUser(target);
      if (!peer) {
        playSfx('error');
        setStatus(`User "@${target}" does not exist.`);
        return;
      }
      const matchId = await ensureMatch();
      const created = await createInvite({
        gameId,
        kind: 'username',
        toUsername: peer.username,
        matchId,
      }).catch(() => null);
      const sent = await sendGameInvite(peer.username, {
        gameId,
        matchId,
        inviteId: created?.id,
        gameTitle,
      });
      if (sent.error) {
        playSfx('error');
        setStatus(sent.error);
        return;
      }
      playSfx('confirmation');
      setTargetUsername('');
      setStatus(`Game invite sent to @${sent.peer?.username ?? target} via chat!`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="invite-panel">
      <p className="invite-panel-title">Play 1v1 online</p>

      <div className="invite-row">
        <button type="button" className="btn" onClick={() => void handleCopyLink()} disabled={busy}>
          🔗 Copy invite link
        </button>
      </div>
      {link && (
        <input
          className="invite-link-input"
          readOnly
          value={link}
          aria-label="Invite link"
          onFocus={(e) => e.target.select()}
        />
      )}

      <div className="invite-row invite-row-username">
        <input
          type="text"
          className="invite-username-input"
          placeholder="Friend's username"
          value={targetUsername}
          onChange={(e) => setTargetUsername(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleSendUsernameInvite();
            }
          }}
          aria-label="Friend username"
        />
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleSendUsernameInvite()}
          disabled={busy || !targetUsername.trim()}
        >
          Send via chat
        </button>
      </div>

      {status && (
        <p className="invite-status" role="status">
          {status}
        </p>
      )}
      {!username && (
        <p className="invite-hint">
          Tip: sign in to send invites straight to a friend&apos;s chat, or copy the invite link above.
        </p>
      )}
    </div>
  );
}
