import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useChat } from '@/components/chat/ChatProvider';
import { friendStatusOf, type FriendBundle } from '@/lib/friends';
import './Chat.css';

/**
 * Compact friend-state control shown in Friends, Recent, Online, Search, and Chat windows:
 * - Strangers: `+ Add`
 * - Incoming request: `Accept` + `✕` (Decline)
 * - Outgoing request: `Pending` -> click again `Cancel?`
 * - Friends: `Unfriend` -> click again `Confirm?`
 */
export function FriendAction({ username }: { username: string }) {
  const {
    me,
    friends,
    pendingIn,
    pendingOut,
    sendFriendRequest,
    respondToFriendRequest,
    cancelFriendRequest,
    removeFriend,
  } = useChat();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState<'none' | 'unfriend' | 'cancel'>('none');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!me || me.toLowerCase() === username.trim().toLowerCase()) return null;

  const bundle: FriendBundle = { friends, pendingIn, pendingOut };
  const status = friendStatusOf(bundle, username);
  const incoming = pendingIn.find(
    (entry) => entry.username.toLowerCase() === username.trim().toLowerCase(),
  );

  const armConfirm = (kind: 'unfriend' | 'cancel') => {
    setConfirmStep(kind);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setConfirmStep('none');
      timerRef.current = null;
    }, 3200);
  };

  const clearConfirm = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setConfirmStep('none');
  };

  const run = async (action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const message = await action();
    if (message) setError(message);
    setBusy(false);
  };

  const stop = (event: MouseEvent) => {
    event.stopPropagation();
  };

  if (status === 'friends') {
    const confirming = confirmStep === 'unfriend';
    return (
      <button
        type="button"
        className={`chat-friend-btn chat-friend-unfriend ${confirming ? 'chat-friend-confirm' : ''}`}
        disabled={busy}
        title={
          error ??
          (confirming
            ? `Click again to unfriend @${username}`
            : `Unfriend @${username}`)
        }
        aria-label={confirming ? `Confirm unfriending ${username}` : `Unfriend ${username}`}
        onClick={(event) => {
          stop(event);
          if (!confirming) {
            armConfirm('unfriend');
            return;
          }
          clearConfirm();
          void run(() => removeFriend(username));
        }}
      >
        {busy ? '…' : confirming ? 'Confirm?' : 'Unfriend'}
      </button>
    );
  }

  if (status === 'pending-in' && incoming) {
    return (
      <span className="chat-friend-actions" title={error ?? undefined} onClick={stop}>
        <button
          type="button"
          className="chat-friend-btn chat-friend-accept"
          disabled={busy}
          title={`Accept friend request from @${username}`}
          onClick={(event) => {
            stop(event);
            void run(() => respondToFriendRequest(incoming.id, true));
          }}
        >
          {busy ? '…' : 'Accept'}
        </button>
        <button
          type="button"
          className="chat-friend-btn chat-friend-decline"
          disabled={busy}
          title={`Decline friend request from @${username}`}
          aria-label={`Decline friend request from ${username}`}
          onClick={(event) => {
            stop(event);
            void run(() => respondToFriendRequest(incoming.id, false));
          }}
        >
          ✕
        </button>
      </span>
    );
  }

  if (status === 'pending-out') {
    const confirming = confirmStep === 'cancel';
    return (
      <button
        type="button"
        className={`chat-friend-btn chat-friend-pending ${confirming ? 'chat-friend-confirm' : ''}`}
        disabled={busy}
        title={
          error ??
          (confirming
            ? `Click again to cancel request to @${username}`
            : `Friend request sent to @${username} — click to cancel`)
        }
        onClick={(event) => {
          stop(event);
          if (!confirming) {
            armConfirm('cancel');
            return;
          }
          clearConfirm();
          void run(() => cancelFriendRequest(username));
        }}
      >
        {busy ? '…' : confirming ? 'Cancel?' : 'Pending'}
      </button>
    );
  }

  return (
    <button
      type="button"
      className="chat-friend-btn chat-friend-add"
      disabled={busy}
      title={error ?? `Add @${username} as friend`}
      onClick={(event) => {
        stop(event);
        void run(() => sendFriendRequest(username));
      }}
    >
      {busy ? '…' : '+ Add'}
    </button>
  );
}

/**
 * Group action control:
 * - Invited groups default to Recent with `+ Add` (moves the group over to Friends tab).
 * - Groups already in Friends show `Remove` -> `Confirm?` (moves back to Recent).
 */
export function GroupFriendAction({ groupId }: { groupId: string }) {
  const { me, friendGroupIds, addGroupToFriends, removeGroupFromFriends } = useChat();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!me || !groupId) return null;

  const inFriends = friendGroupIds.includes(groupId);

  if (!inFriends) {
    return (
      <button
        type="button"
        className="chat-friend-btn chat-friend-add"
        title="Add this group to your Friends tab"
        onClick={(event) => {
          event.stopPropagation();
          addGroupToFriends(groupId);
        }}
      >
        + Add
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`chat-friend-btn chat-friend-unfriend ${confirmRemove ? 'chat-friend-confirm' : ''}`}
      title={
        confirmRemove
          ? 'Click again to move this group back to Recent'
          : 'Remove group from Friends tab'
      }
      onClick={(event) => {
        event.stopPropagation();
        if (!confirmRemove) {
          setConfirmRemove(true);
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => {
            setConfirmRemove(false);
            timerRef.current = null;
          }, 3200);
          return;
        }
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setConfirmRemove(false);
        removeGroupFromFriends(groupId);
      }}
    >
      {confirmRemove ? 'Confirm?' : 'Remove'}
    </button>
  );
}
