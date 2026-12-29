'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { onSoundChange, soundLevel } from '@/odyssey/lib/solar-system/sound-prefs';

const VIDEO = 'd6M-sE2IKYc';
const PLAYER = 'https://www.youtube-nocookie.com';

/** Jupiter's music: the video it comes from, in YouTube's own player, on this world alone. It follows the game's sound and stops with its pause. */
export function JupiterVideo({ paused, label, closeLabel }: { paused: boolean; label: string; closeLabel: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [open, setOpen] = useState(true);
  const [src, setSrc] = useState('');
  const send = (func: string, args: unknown[] = []) =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), PLAYER);
  const listen = () => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), PLAYER);
  const sync = () => {
    send('setVolume', [Math.round(soundLevel() * 70)]);
    send(soundLevel() > 0 ? 'unMute' : 'mute');
    send(pausedRef.current ? 'pauseVideo' : 'playVideo');
  };

  useEffect(() => {
    setSrc(`${PLAYER}/embed/${VIDEO}?${new URLSearchParams({ autoplay: '1', playsinline: '1', rel: '0', enablejsapi: '1', origin: window.location.origin })}`);
    const unsub = onSoundChange(sync);
    // Commands sent before the player listens are lost: ask again until it has
    // started once, and start it over when it ends. In between a pause of the player's own is left alone.
    let tries = 0;
    const retry = setInterval(() => {
      if (++tries > 20) clearInterval(retry);
      else if (!pausedRef.current) { listen(); sync(); }
    }, 800);
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== PLAYER || e.source !== frame.current?.contentWindow) return;
      const state = /"playerState":(-?\d)/.exec(String(e.data))?.[1];
      if (state === '1') clearInterval(retry);
      else if (state === '0' && !pausedRef.current) { send('seekTo', [0, true]); send('playVideo'); }
    };
    // A click on the player would keep the keyboard: hand it back to the game.
    const onBlur = () => setTimeout(() => {
      if (document.activeElement === frame.current) { frame.current?.blur(); window.focus(); }
    }, 0);
    window.addEventListener('message', onMessage);
    window.addEventListener('blur', onBlur);
    return () => { clearInterval(retry); unsub(); window.removeEventListener('message', onMessage); window.removeEventListener('blur', onBlur); };
  }, []);
  useEffect(sync, [paused]);

  if (!open || !src) return null;
  return (
    <div className="jupiter-video">
      <iframe ref={frame} src={src} title={label} allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin"
        onLoad={listen} />
      <button type="button" className="moon-hud__round" onClick={() => setOpen(false)} aria-label={closeLabel} title={closeLabel}><X size={16} aria-hidden /></button>
    </div>
  );
}
