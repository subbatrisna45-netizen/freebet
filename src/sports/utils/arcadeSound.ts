let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  enabled: boolean,
  freq: number,
  durationMs: number,
  type: OscillatorType = 'sine',
  gainVal = 0.06,
  delaySec = 0,
): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(gainVal, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000 + 0.02);
  } catch {
    // ignore audio block
  }
}

export const arcadeSfx = {
  tick(enabled: boolean) {
    playTone(enabled, 680, 45, 'triangle', 0.03);
  },
  hop(enabled: boolean) {
    playTone(enabled, 380, 75, 'sine', 0.05);
    playTone(enabled, 520, 70, 'sine', 0.04, 0.045);
  },
  gem(enabled: boolean, step = 0) {
    playTone(enabled, 520 + Math.min(step, 10) * 55, 110, 'triangle', 0.055);
  },
  win(enabled: boolean) {
    playTone(enabled, 523, 120, 'triangle', 0.065, 0);
    playTone(enabled, 659, 130, 'triangle', 0.065, 0.08);
    playTone(enabled, 784, 220, 'triangle', 0.07, 0.16);
  },
  splash(enabled: boolean) {
    playTone(enabled, 280, 120, 'sine', 0.05, 0);
    playTone(enabled, 190, 160, 'sine', 0.04, 0.05);
  },
  boom(enabled: boolean) {
    playTone(enabled, 150, 220, 'sawtooth', 0.07, 0);
    playTone(enabled, 90, 300, 'square', 0.05, 0.04);
  },
  lose(enabled: boolean) {
    playTone(enabled, 310, 140, 'triangle', 0.05, 0);
    playTone(enabled, 220, 220, 'triangle', 0.05, 0.09);
  },
};

export function playArcadeSound(
  kind: keyof typeof arcadeSfx,
  enabled: boolean,
): void {
  arcadeSfx[kind](enabled);
}

