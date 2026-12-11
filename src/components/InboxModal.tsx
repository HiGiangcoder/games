import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { getAuthUsername } from '@/lib/auth';
import {
  countUnread,
  joinMatch,
  listInvitesFor,
  subscribeToInvites,
  updateInvite,
  type Invite,
} from '@/lib/multiplayer';
import { getGameById } from '@/games/registry';
import { ChatTrigger } from '@/components/chat/ChatTrigger';
import { playSfx } from '@/lib/audioAssets';
import './InboxModal.css';

interface InboxModalProps {
  open: boolean;
  onClose: () => void;
  onOpenChange?: (open: boolean) => void;
}

export function InboxModal({ open, onClose }: InboxModalProps) {
  const [invites, setInvites] = useState<Invite[]>([]);
  const navigate = useNavigate();
  const username = getAuthUsername();

  const refresh = useCallback(async () => {
    const list = await listInvitesFor(username, null);
    setInvites(list);
  }, [username]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  if (!open) return null;

  const handleAccept = async (invite: Invite) => {
    playSfx('confirmation');
    if (invite.matchId) {
      const match = await joinMatch(invite.matchId, username ?? 'unknown');
      if (match) {
        await updateInvite(invite.id, { status: 'accepted', readAt: new Date().toISOString() });
        onClose();
        navigate(`/play/${invite.gameId}?match=${encodeURIComponent(invite.matchId)}&mode=online`);
        return;
      }
    }
    await updateInvite(invite.id, { status: 'accepted', readAt: new Date().toISOString() });
    onClose();
    navigate(`/play/${invite.gameId}?mode=online`);
  };

  const handleDecline = async (invite: Invite) => {
    await updateInvite(invite.id, { status: 'declined', readAt: new Date().toISOString() });
    void refresh();
  };

  const handleOpenInvite = async (invite: Invite) => {
    await updateInvite(invite.id, { readAt: new Date().toISOString() });
    if (invite.matchId) {
      onClose();
      navigate(`/play/${invite.gameId}?match=${encodeURIComponent(invite.matchId)}&mode=online`);
    }
  };

  return createPortal(
    <div className="inbox-overlay" role="dialog" aria-modal="true" aria-label="Inbox" onClick={onClose}>
      <div className="inbox-modal" onClick={(e) => e.stopPropagation()}>
        <div className="inbox-head">
          <h2 className="inbox-title">Inbox</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Close inbox">
            ✕
          </button>
        </div>
        <p className="inbox-sub">Game invites sent to you. Accept to join the match.</p>

        {invites.length === 0 ? (
          <p className="inbox-empty">No invites yet. Challenge a friend from a game's 1v1 menu.</p>
        ) : (
          <ul className="inbox-list">
            {invites.map((invite) => {
              const game = getGameById(invite.gameId);
              const unread = invite.status === 'pending' && !invite.readAt;
              return (
                <li key={invite.id} className={`inbox-item ${unread ? 'inbox-item-unread' : ''}`}>
                  <div className="inbox-item-main">
                    <strong>
                      <ChatTrigger username={invite.fromUsername} userId={invite.fromUserId} /> invited
                      you to {game ? game.title : invite.gameId}
                    </strong>
                    <span className="inbox-item-meta">
                      {invite.kind === 'link' ? 'Invite link' : 'Direct username invite'} ·{' '}
                      {new Date(invite.createdAt).toLocaleString()}
                    </span>
                    <span className={`inbox-status inbox-status-${invite.status}`}>{invite.status}</span>
                  </div>
                  {invite.status === 'pending' && (
                    <div className="inbox-item-actions">
                      <button type="button" className="btn btn-primary" onClick={() => void handleAccept(invite)}>
                        Accept &amp; play
                      </button>
                      <button type="button" className="btn" onClick={() => void handleDecline(invite)}>
                        Decline
                      </button>
                      {invite.matchId && (
                        <button type="button" className="btn btn-ghost" onClick={() => void handleOpenInvite(invite)}>
                          Open
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function NotificationBell() {
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const username = getAuthUsername();

  useEffect(() => {
    const unsubscribe = subscribeToInvites((invites) => {
      setUnread(countUnread(invites, username));
    });
    return unsubscribe;
  }, [username]);

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost header-inbox-btn"
        onClick={() => setOpen(true)}
        aria-label={`Inbox, ${unread} unread invites`}
      >
        🔔
        {unread > 0 && <span className="inbox-badge">{unread}</span>}
      </button>
      <InboxModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
