import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IDLE_VOICE_SNAPSHOT,
  VoiceRoomSession,
  type VoiceRoomSnapshot,
} from '@/lib/voice';

interface VoiceRoomBarProps {
  roomKey: string;
  topic: string;
  username: string;
  label?: string;
}

/**
 * Thin wrapper around the shared WebRTC VoiceRoomSession so Echo Duel and the
 * Co-op Studio can talk to each other with the exact same DSP/noise-gate stack
 * as the rest of ORZ Games. Every session is disposed on unmount.
 */
export function VoiceRoomBar({ roomKey, topic, username, label }: VoiceRoomBarProps) {
  const [snapshot, setSnapshot] = useState<VoiceRoomSnapshot>(IDLE_VOICE_SNAPSHOT);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const sessionRef = useRef<VoiceRoomSession | null>(null);

  useEffect(() => {
    const session = new VoiceRoomSession(roomKey, topic, username, (next) => setSnapshot(next));
    sessionRef.current = session;
    session.joinListenOnly();
    return () => {
      if (sessionRef.current === session) sessionRef.current = null;
      session.dispose();
      setSnapshot(IDLE_VOICE_SNAPSHOT);
    };
  }, [roomKey, topic, username]);

  const toggleMic = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || busy) return;
    setBusy(true);
    setLocalError(null);
    if (snapshot.micOn) {
      await session.disableMic();
    } else {
      const error = await session.enableMic();
      if (error) setLocalError(error);
    }
    setBusy(false);
  }, [busy, snapshot.micOn]);

  const unlockAudio = useCallback(() => {
    void sessionRef.current?.unlockPlayback();
  }, []);

  const connected = snapshot.status === 'connected';
  const peers = snapshot.remoteActivePeers.length;
  const error = localError ?? snapshot.error;

  return (
    <div className="ev-voice-room">
      <div className="ev-voice-room-head">
        <span className={`ev-voice-dot status-${snapshot.status}`} aria-hidden="true" />
        <strong>{label ?? 'Live voice room'}</strong>
        <span className="ev-voice-status">
          {snapshot.status === 'connecting'
            ? 'Connecting…'
            : connected
              ? `${peers + 1} connected${snapshot.transportMode === 'relay' ? ' (Relay)' : ''}`
              : 'Waiting for partner'}
        </span>
      </div>

      <div className="ev-voice-room-actions">
        {!snapshot.micOn ? (
          <button type="button" className="btn btn-primary" onClick={() => void toggleMic()} disabled={busy}>
            🎙 Join voice
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => void toggleMic()} disabled={busy}>
            🔇 Mute
          </button>
        )}
        {snapshot.remoteSpeaking && <span className="ev-voice-speaking">Partner is speaking…</span>}
        {snapshot.localSpeaking && <span className="ev-voice-speaking is-local">You are on air</span>}
        {snapshot.autoplayBlocked && (
          <button type="button" className="btn" onClick={unlockAudio}>
            🔊 Enable partner audio
          </button>
        )}
      </div>

      {snapshot.pausedByOtherRoom && (
        <p className="ev-voice-note">Another voice room has focus, so incoming audio is paused.</p>
      )}
      {error && <p className="ev-error">{error}</p>}
    </div>
  );
}
