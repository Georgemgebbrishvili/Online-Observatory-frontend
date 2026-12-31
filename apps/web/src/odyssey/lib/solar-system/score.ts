// The game's music: original pieces rendered by scripts/make-score.py, one
// for each kind of place, streamed when first needed and crossfaded. Jupiter
// has a storm of its own, and a chase for as long as the keys attack.

import { onSoundChange, soundLevel } from '@/odyssey/lib/solar-system/sound-prefs';
import { closeAudio, holdAudio, quiet } from '@/odyssey/lib/solar-system/audio-lifecycle';
import type { GameScene } from '@/odyssey/game/save';

export type Track = 'voyage' | 'hollow' | 'ember' | 'abyss' | 'homeward' | 'storm' | 'chase';

/** Music from far off: quiet, its highs lost on the way, most of it echo. */
const GAIN = 0.14;
const HIGHS = 1500;
const ECHO = 3;
/** The chase is nearer than the rest. */
const CHASE = 2.2;
/** Crossfade, s: how long the piece being left takes to go. */
const FADE = 2.5;

const PLACE: Record<GameScene, Track> = {
  orbit: 'voyage', moon: 'hollow', mercury: 'hollow', venus: 'ember', mars: 'ember', proximaB: 'ember',
  earth: 'homeward', jupiter: 'storm', saturn: 'abyss', uranus: 'abyss', neptune: 'abyss',
};
export const trackFor = (scene: GameScene, aboard: boolean, chased = false): Track => (aboard ? 'homeward' : chased ? 'chase' : PLACE[scene]);

let hushed = false;
const onHush = new Set<() => void>();
/** Somewhere with no music at all: the Backrooms. */
export function hushScore(on: boolean) {
  if (hushed === on) return;
  hushed = on;
  for (const fn of onHush) fn();
}

/** The far-off part: an echo that dies away over ECHO seconds. */
function distance(c: AudioContext): AudioNode {
  const far = c.createBiquadFilter();
  far.type = 'lowpass';
  far.frequency.value = HIGHS;
  const tail = c.createBuffer(2, Math.round(c.sampleRate * ECHO), c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = tail.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }
  const echo = c.createConvolver();
  echo.buffer = tail;
  const near = c.createGain();
  near.gain.value = 0.4;
  far.connect(near).connect(c.destination);
  far.connect(echo).connect(c.destination);
  return far;
}

export interface Score {
  /** The piece for where the player is now; asking for the same one again changes nothing. */
  play: (track: Track) => void;
  dispose: () => void;
}

export function makeScore(): Score {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let asked: Track | null = null;
  let now: { el: HTMLAudioElement; gain: GainNode } | null = null;
  const leaving = new Map<HTMLAudioElement, number>();
  const hold = holdAudio(() => ctx);

  const drop = (el: HTMLAudioElement) => { window.clearTimeout(leaving.get(el)); leaving.delete(el); quiet(() => el.pause()); el.removeAttribute('src'); };
  const apply = () => {
    if (!ctx || !master) return;
    const level = hushed ? 0 : soundLevel();
    master.gain.setTargetAtTime(level * GAIN, ctx.currentTime, 0.2);
    hold.apply();
    if (!now) return;
    if (level > 0 && hold.live()) now.el.play().catch(() => { /* before the first gesture: tried again on it */ });
    else now.el.pause();
  };
  const begin = (track: Track) => {
    try {
      if (!ctx) {
        ctx = new AudioContext();
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(distance(ctx));
      }
      const c = ctx;
      if (now) {
        const { el, gain } = now;
        gain.gain.setTargetAtTime(0, c.currentTime, FADE / 4);
        leaving.set(el, window.setTimeout(() => { drop(el); gain.disconnect(); }, FADE * 1000));
      }
      const el = new Audio(`/odyssey/explore/music/${track}.mp3`);
      const gain = c.createGain();
      el.loop = true;
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(track === 'chase' ? CHASE : 1, c.currentTime, track === 'chase' ? 0.15 : FADE / 3);
      c.createMediaElementSource(el).connect(gain).connect(master!);
      now = { el, gain };
      apply();
    } catch { /* no audio here: the game plays without music */ }
  };
  const nudge = () => { if (now?.el.paused || ctx?.state !== 'running') apply(); };

  const unsub = onSoundChange(apply);
  onHush.add(apply);
  document.addEventListener('visibilitychange', apply);
  window.addEventListener('pointerdown', nudge);
  window.addEventListener('keydown', nudge);
  return {
    play(track) {
      if (track === asked) return;
      asked = track;
      begin(track);
    },
    dispose() {
      unsub();
      onHush.delete(apply);
      document.removeEventListener('visibilitychange', apply);
      window.removeEventListener('pointerdown', nudge);
      window.removeEventListener('keydown', nudge);
      hold.dispose();
      for (const el of [...leaving.keys()]) drop(el);
      if (now) drop(now.el);
      now = null;
      closeAudio(ctx);
      ctx = null;
    },
  };
}
