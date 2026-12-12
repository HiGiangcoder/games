import { setMusicAutoMuted } from '@/lib/audioAssets';

let holders = 0;

/**
 * Keep the hub's background music muted while the game is listening or
 * speaking. Reference-counted so overlapping TTS + capture don't unmute early.
 */
export function holdVoiceAudio(): () => void {
  holders += 1;
  if (holders === 1) setMusicAutoMuted('echo-voyager', true);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders === 0) setMusicAutoMuted('echo-voyager', false);
  };
}

export function releaseAllVoiceAudio(): void {
  holders = 0;
  setMusicAutoMuted('echo-voyager', false);
}
