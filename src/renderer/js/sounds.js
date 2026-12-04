// Short UI chimes synthesised with WebAudio, so no audio files are shipped.

let ctx = null;
let enabled = true;

export function setSoundsEnabled(on) {
  enabled = !!on;
}

const PATTERNS = {
  join: [[587.33, 0], [880, 0.09]],
  leave: [[659.25, 0], [440, 0.1]],
  start: [[392, 0], [523.25, 0.1], [659.25, 0.2]],
  goal: [[523.25, 0], [659.25, 0.12], [783.99, 0.24], [1046.5, 0.36]],
  break: [[523.25, 0], [392, 0.12]],
};

export function playSound(kind, volume = 0.07) {
  if (!enabled || !PATTERNS[kind]) return;
  try {
    ctx ||= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime + 0.01;
    for (const [freq, offset] of PATTERNS[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + offset);
      gain.gain.linearRampToValueAtTime(volume, t0 + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.4);
    }
  } catch {
    /* audio is optional */
  }
}
