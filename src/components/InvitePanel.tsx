import { useState } from 'react';
import { getAuthUsername, validateUsername } from '@/lib/auth';
import { buildInviteLink, createInvite, createMatch } from '@/lib/multiplayer';
import { playSfx } from '@/lib/audioAssets';
import './InvitePanel.css';

interface InvitePanelProps {
  gameId: string;
  /** Initial DB state for a host-created match (turn-based games pass a board). */
  initialState?: Record<string, unknown>;
  onMatchCreated?: (matchId: string) => void;
}

export function InvitePanel({ gameId, initialState = {}, onMatchCreated }: InvitePanelProps) {
  const [targetUsername, setTargetUsername] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const username = getAuthUsername();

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
      setStatus('Invite link copied. Send it to a friend — they join as their username, or "unknown" if they are not signed in.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendUsernameInvite = async () => {
    const target = targetUsername.trim();
    const err = validateUsername(target);
    if (err) {
      setStatus(err);
      return;
    }
    if (username && target.toLowerCase() === username.toLowerCase()) {
      setStatus('You cannot invite yourself.');
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const matchId = await ensureMatch();
      await createInvite({ gameId, kind: 'username', toUsername: target, matchId });
      playSfx('confirmation');
      setStatus(`Invite sent to ${target}. They will see it in their inbox bell.`);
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
        <input className="invite-link-input" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
      )}

      <div className="invite-row invite-row-username">
        <input
          type="text"
          className="invite-username-input"
          placeholder="Friend's username"
          value={targetUsername}
          onChange={(e) => setTargetUsername(e.target.value)}
          aria-label="Friend username"
        />
        <button type="button" className="btn btn-primary" onClick={() => void handleSendUsernameInvite()} disabled={busy}>
          Send invite
        </button>
      </div>

      {status && <p className="invite-status" role="status">{status}</p>}
      {!username && (
        <p className="invite-hint">Tip: sign in with a username so your friend sees who invited them. Without an account you appear as “unknown”.</p>
      )}
    </div>
  );
}
