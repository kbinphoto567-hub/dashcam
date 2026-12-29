type ChimeType = 'start' | 'stop' | 'shutter' | 'lock' | 'loop';

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextCtor = window.AudioContext || (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!AudioContextCtor) return null;
    audioCtx = new AudioContextCtor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playChime(kind: ChimeType, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  switch (kind) {
    case 'start':
      playTone(ctx, 587.33, 0, 0.09, 0.09, 'triangle');
      playTone(ctx, 880, 0.1, 0.14, 0.1, 'triangle');
      break;
    case 'stop':
      playTone(ctx, 659.25, 0, 0.09, 0.08, 'triangle');
      playTone(ctx, 440, 0.1, 0.15, 0.08, 'triangle');
      break;
    case 'shutter':
      playTone(ctx, 1320, 0, 0.035, 0.08, 'square');
      playTone(ctx, 980, 0.04, 0.045, 0.05, 'triangle');
      break;
    case 'lock':
      playTone(ctx, 987.77, 0, 0.08, 0.12, 'sawtooth');
      playTone(ctx, 1174.66, 0.11, 0.12, 0.12, 'sawtooth');
      playTone(ctx, 987.77, 0.25, 0.14, 0.1, 'sawtooth');
      break;
    case 'loop':
      playTone(ctx, 523.25, 0, 0.05, 0.035, 'sine');
      break;
  }
}
