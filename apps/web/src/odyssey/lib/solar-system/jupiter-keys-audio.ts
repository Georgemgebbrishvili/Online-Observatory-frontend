// What the keys of Jupiter sound like: a chant of "keys, keys, keys"
// (a recording) that comes louder and quicker the nearer they are, a jingle of brass, a rising
// whistle before a lunge, and the wrist zapper. The rest is synthesised here,
// on their own AudioContext, at the game's level.

import { onSoundChange, soundLevel } from '@/odyssey/lib/solar-system/sound-prefs';
import { closeAudio, holdAudio } from '@/odyssey/lib/solar-system/audio-lifecycle';

const GAIN = 0.3;

export type KeySound = 'kiss' | 'wind' | 'zap' | 'hit' | 'break' | 'dry' | 'won';

export interface KeySounds {
  play: (kind: KeySound) => void;
  /** The chase's chant: how near, 0 far to 1 on top of the crew, and from which side, -1 left to 1. Gives its length, s. */
  chant: (near: number, side: number) => number;
  dispose: () => void;
}

export function makeKeySounds(): KeySounds {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let keys: AudioBuffer | null = null;
  const hold = holdAudio(() => ctx);
  const unsub = onSoundChange((_on, level) => {
    if (ctx && master) master.gain.setTargetAtTime(level * GAIN, ctx.currentTime, 0.05);
    hold.apply();
  });
  const ensure = (): AudioContext | null => {
    try {
      if (!ctx) {
        if (typeof AudioContext === 'undefined') return null;
        ctx = new AudioContext();
        master = ctx.createGain();
        master.gain.value = soundLevel() * GAIN;
        master.connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const c = ctx;
        fetch('/odyssey/explore/sfx/keys-chant.wav').then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)).then((b) => { keys = b; }, () => { /* they chase in silence */ });
      }
      hold.apply();
      return ctx;
    } catch { return null; }
  };
  const tone = (c: AudioContext, type: OscillatorType, from: number, to: number, at: number, len: number, level: number) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + len);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g); g.connect(master!);
    o.start(at); o.stop(at + len + 0.02);
  };
  const hiss = (c: AudioContext, freq: number, q: number, at: number, len: number, level: number) => {
    const s = c.createBufferSource(); const f = c.createBiquadFilter(); const g = c.createGain();
    s.buffer = noise;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f); f.connect(g); g.connect(master!);
    s.start(at); s.stop(at + len);
  };
  const sample = (c: AudioContext, buf: AudioBuffer, level: number, rate: number, side: number) => {
    const s = c.createBufferSource(); const g = c.createGain(); const p = c.createStereoPanner();
    s.buffer = buf; s.playbackRate.value = rate; g.gain.value = level; p.pan.value = side;
    s.connect(g).connect(p).connect(master!);
    s.start();
  };
  const jingle = (c: AudioContext, at: number, n: number, level: number) => {
    for (let i = 0; i < n; i++) {
      const f = 2100 + Math.random() * 2600;
      tone(c, 'sine', f, f * 0.995, at + i * 0.045, 0.35, level);
      tone(c, 'sine', f * 2.76, f * 2.75, at + i * 0.045, 0.16, level * 0.4);
    }
  };
  return {
    play(kind) {
      const c = ensure();
      if (!c || !master || soundLevel() <= 0) return;
      const t = c.currentTime + 0.005;
      if (kind === 'kiss') {
        // The thud of the shove.
        tone(c, 'sine', 110, 50, t, 0.25, 0.7);
      } else if (kind === 'wind') tone(c, 'sine', 420, 1250, t, 0.6, 0.16);
      else if (kind === 'zap') { tone(c, 'sawtooth', 1700, 240, t, 0.13, 0.22); hiss(c, 5200, 0.8, t, 0.06, 0.25); }
      else if (kind === 'hit') jingle(c, t, 3, 0.16);
      else if (kind === 'break') { jingle(c, t, 9, 0.2); hiss(c, 3000, 0.7, t, 0.25, 0.6); }
      else if (kind === 'dry') tone(c, 'square', 170, 90, t, 0.22, 0.12);
      else [523, 659, 784, 1047].forEach((f, i) => tone(c, 'triangle', f, f, t + i * 0.12, 0.5, 0.35));
    },
    chant(near, side) {
      const c = ensure();
      if (!c || !master || soundLevel() <= 0 || !keys) return 0.2;
      const rate = 1 + near * 0.12;
      sample(c, keys, 0.5 + 2.5 * near * near, rate, side * 0.6);
      return keys.duration / rate;
    },
    dispose() {
      unsub();
      hold.dispose();
      if (ctx) closeAudio(ctx);
    },
  };
}
