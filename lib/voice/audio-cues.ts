let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioContext) {
      sharedAudioContext = new AudioCtx();
    }
    if (sharedAudioContext.state === "suspended") {
      void sharedAudioContext.resume().catch(() => {});
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

function playToneSequence(
  notes: Array<{ freq: number; durationMs: number; delayMs: number; gain: number }>
) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const baseTime = ctx.currentTime;
  for (const note of notes) {
    try {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(note.freq, baseTime + note.delayMs / 1000);

      const start = baseTime + note.delayMs / 1000;
      const end = start + note.durationMs / 1000;

      gainNode.gain.setValueAtTime(0.0001, start);
      gainNode.gain.exponentialRampToValueAtTime(note.gain, start + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    } catch {}
  }
}

export function playStartChime(muted: boolean) {
  if (muted) return;
  playToneSequence([
    { freq: 523.25, durationMs: 70, delayMs: 0, gain: 0.05 },
    { freq: 659.25, durationMs: 90, delayMs: 55, gain: 0.05 },
  ]);
}

export function playStopChime(muted: boolean) {
  if (muted) return;
  playToneSequence([
    { freq: 587.33, durationMs: 65, delayMs: 0, gain: 0.04 },
    { freq: 440, durationMs: 85, delayMs: 45, gain: 0.04 },
  ]);
}

export function playErrorChime(muted: boolean) {
  if (muted) return;
  playToneSequence([
    { freq: 311.13, durationMs: 85, delayMs: 0, gain: 0.045 },
    { freq: 246.94, durationMs: 110, delayMs: 75, gain: 0.04 },
  ]);
}
