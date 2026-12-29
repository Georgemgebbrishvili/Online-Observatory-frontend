'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronsDown, ChevronsUp, Hand, LogOut } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { makeIssInterior, type IssHandle } from '@/odyssey/lib/solar-system/iss-interior';
import { attachSurfaceControls, type SurfaceControls } from '@/odyssey/game/surface-controls';
import { unlockPointer } from '@/odyssey/game/console';
import { footBinding } from '@/odyssey/game/bindings';
import { QA_HOOKS } from '@/odyssey/game/qa';
import { BuildAborted } from '@/odyssey/game/slice';
import { GameStick, tapKey } from './GameStick';

declare global { interface Window { __odysseyIss?: IssHandle } }

/** Aboard the ISS, over the held flight: its own scene, and the few words the glass needs. */
export function IssInterior({ onLeave, paused, onPauseRequest }: { onLeave: () => void; paused: boolean; onPauseRequest: () => void }) {
  const t = useTranslations('solarSystem.station');
  const mountRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<IssHandle | null>(null);
  const controlsRef = useRef<SurfaceControls | null>(null);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const [ready, setReady] = useState(false);
  const [hud, setHud] = useState({ module: 'harmony', act: '', readout: '' });
  const [hint, setHint] = useState(true);
  const live = useRef({ onLeave, paused, onPauseRequest });
  live.current = { onLeave, paused, onPauseRequest };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const ac = new AbortController();
    let stop: (() => void) | null = null;
    makeIssInterior(mount, {
      signal: ac.signal, onReady: () => setReady(true), onLeave: () => live.current.onLeave(), onContextLost: () => live.current.onLeave(),
    }).then((handle) => {
      if (ac.signal.aborted) { handle.dispose(); return; }
      handleRef.current = handle;
      if (QA_HOOKS) window.__odysseyIss = handle;
      handle.setPaused(live.current.paused);
      const controls = attachSurfaceControls({
        mount, input: handle.input, touch, paused: () => live.current.paused, wake: handle.startAudio,
        // The crouch key held is down, as the jump key is up: there is nothing to crouch on.
        onCrouch: () => {}, flying: () => true, onPauseRequest: () => live.current.onPauseRequest(), selectable: '.moon-hud__menu',
      });
      controlsRef.current = controls;
      const rolling = new Set<string>();
      const roll = (e: KeyboardEvent) => {
        if (e.code !== 'KeyQ' && e.code !== 'KeyR') return;
        if (e.type === 'keydown') rolling.add(e.code); else rolling.delete(e.code);
        handle.input.roll = (rolling.has('KeyQ') ? 1 : 0) - (rolling.has('KeyR') ? 1 : 0);
      };
      window.addEventListener('keydown', roll);
      window.addEventListener('keyup', roll);
      let last = performance.now();
      const id = window.setInterval(() => {
        const { module, act, readout } = handle.telemetry;
        setHud((h) => (h.module === module && h.act === act && h.readout === readout ? h : { module, act, readout }));
      }, 100);
      let raf = requestAnimationFrame(function poll(now) {
        raf = requestAnimationFrame(poll);
        controls.poll(Math.min(0.1, (now - last) / 1000));
        last = now;
      });
      stop = () => {
        window.clearInterval(id);
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', roll);
        window.removeEventListener('keyup', roll);
        controls.detach();
        controlsRef.current = null;
        handleRef.current = null;
        if (window.__odysseyIss === handle) delete window.__odysseyIss;
        handle.dispose();
      };
    }, (e: unknown) => {
      if (ac.signal.aborted || e instanceof BuildAborted) return;
      console.error('[iss] could not go aboard', e);
      live.current.onLeave();
    });
    return () => { ac.abort(); stop?.(); };
  }, [touch]);

  useEffect(() => {
    handleRef.current?.setPaused(paused);
    if (paused) unlockPointer();
  }, [paused, ready]);
  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => setHint(false), 12_000);
    return () => window.clearTimeout(id);
  }, [ready]);

  const hold = (key: 'jump' | 'descend') => {
    const set = (on: boolean) => { const c = controlsRef.current; if (c) { c.touchDeck[key] = on; c.sync(); } };
    return {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* no live pointer */ } set(true); },
      onPointerUp: () => set(false), onPointerCancel: () => set(false), onLostPointerCapture: () => set(false),
    };
  };
  const act = () => { if (handleRef.current) handleRef.current.input.interact = true; };

  return (
    <div className="moon-surface iss-interior" data-phase="surface" data-touch={touch} data-ready={ready}>
      <div ref={mountRef} className="moon-surface__canvas" />
      <div className="moon-hud">
        <div className="moon-hud__topleft">
          <div className="moon-hud__head"><span className="moon-hud__place">{t(`modules.${hud.module}`)}</span></div>
        </div>
        <button type="button" className="moon-hud__round iss-interior__leave" {...tapKey(onLeave)} aria-label={t('act.issLeave')} title={t('act.issLeave')}><LogOut size={18} aria-hidden /></button>
        <div className="moon-hud__readout" role="status" hidden={!hud.readout}>{hud.readout && t(`readout.${hud.readout}`)}</div>
        <div className="moon-hud__foot">
          {!touch && hud.act && <div className="moon-hud__prompt"><kbd>{footBinding('interact').keyLabel}</kbd><span>{t(`act.${hud.act}`)}</span></div>}
          {hint && ready && <p className="moon-hud__hint">{t(touch ? 'floatTouch' : 'float')}</p>}
        </div>
        {touch && <>
          <div className="moon-hud__move">
            <div className="moon-hud__stick">
              <GameStick label={t('drift')} onMove={(x, y) => {
                const c = controlsRef.current;
                if (!c) return;
                if (x !== 0 || y !== 0) handleRef.current?.startAudio();
                c.touchDeck.x = x; c.touchDeck.y = y;
                c.sync();
              }} />
            </div>
          </div>
          <div className="iss-interior__thumb">
            {hud.act && <button type="button" className="moon-hud__key iss-interior__act" {...tapKey(act)}><Hand size={18} aria-hidden /><span>{t(`act.${hud.act}`)}</span></button>}
            <button type="button" className="moon-hud__key" {...hold('jump')} aria-label={t('up')}><ChevronsUp size={20} aria-hidden /></button>
            <button type="button" className="moon-hud__key" {...hold('descend')} aria-label={t('down')}><ChevronsDown size={20} aria-hidden /></button>
          </div>
        </>}
      </div>
    </div>
  );
}
