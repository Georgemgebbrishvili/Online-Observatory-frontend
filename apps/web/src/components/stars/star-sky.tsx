"use client";

import { useEffect, useRef } from "react";

import type { Pool, PoolStar } from "@/features/stars/pool";
import { nightSkyArt, palette, withAlpha } from "@/styles/tokens";

export type ConstellationFigure = { id: string; lines: number[][] };

type Vec = [number, number, number];

type StarSkyProps = {
  pool: Pool;
  figures: ConstellationFigure[];
  con: string;
  selected: PoolStar | null;
  taken: ReadonlySet<string>;
  onPick: (star: PoolStar) => void;
  label: string;
};

function unit(ra: number, dec: number): Vec {
  const a = (ra * Math.PI) / 180;
  const d = (dec * Math.PI) / 180;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** B−V to a star's tint: blue-white to warm. */
function tint(bv: number | null) {
  if (bv === null) return palette.ink;
  if (bv < 0) return nightSkyArt.dso;
  if (bv < 0.4) return palette.ink;
  if (bv < 0.9) return palette.sun1;
  if (bv < 1.4) return palette.sun2;
  return palette.sun3;
}

/**
 * ADR-114: one constellation as it stands in the sky from the ground (east to the left),
 * its registry stars by brightness and colour, the named ones ringed in gold. Drag to
 * move, wheel or pinch to zoom, tap a star to choose it. The picker beside it offers the
 * same stars as a list, for keyboards and screen readers.
 */
export function StarSky({
  con,
  figures,
  label,
  onPick,
  pool,
  selected,
  taken,
}: StarSkyProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ zoom: 1, panX: 0, panY: 0 });
  const draw = useRef<() => void>(() => {});
  const pickRef = useRef(onPick);
  useEffect(() => {
    pickRef.current = onPick;
  }, [onPick]);

  useEffect(() => {
    view.current = { zoom: 1, panX: 0, panY: 0 };
  }, [con]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const ctx = context;

    const members = pool.byCon.get(con) ?? [];
    let centre: Vec = [0, 0, 0];
    for (const star of members) {
      const v = unit(star.ra, star.dec);
      centre = [centre[0] + v[0], centre[1] + v[1], centre[2] + v[2]];
    }
    centre = norm(centre);
    const pole: Vec = Math.abs(centre[2]) > 0.98 ? [1, 0, 0] : [0, 0, 1];
    const east = norm(cross(pole, centre));
    const north = norm(cross(centre, east));
    const project = (v: Vec) => {
      const d = dot(v, centre);
      if (d < 0.25) return null;
      return [dot(v, east) / d, dot(v, north) / d] as const;
    };
    let reach = 0.05;
    for (const star of members) {
      const p = project(unit(star.ra, star.dec));
      if (p) reach = Math.max(reach, Math.abs(p[0]), Math.abs(p[1]));
    }

    const visible: { star: PoolStar; x: number; y: number; r: number }[] = [];

    draw.current = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { panX, panY, zoom } = view.current;
      const scale = ((Math.min(width, height) * 0.44) / reach) * zoom;
      const cx = width / 2 + panX;
      const cy = height / 2 + panY;
      const toScreen = (p: readonly [number, number]) => [
        cx - p[0] * scale,
        cy - p[1] * scale,
      ];

      const sky = ctx.createRadialGradient(
        cx,
        cy,
        0,
        cx,
        cy,
        Math.max(width, height) * 0.8,
      );
      sky.addColorStop(0, palette.skyNight);
      sky.addColorStop(1, palette.nightDeep);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      for (const figure of figures) {
        const own = figure.id === con;
        ctx.strokeStyle = withAlpha(palette.cream, own ? 0.42 : 0.1);
        ctx.lineWidth = own ? 1.2 : 0.8;
        for (const line of figure.lines) {
          ctx.beginPath();
          let open = false;
          for (let i = 0; i < line.length; i += 3) {
            const p = project([line[i], line[i + 1], line[i + 2]]);
            if (!p) {
              open = false;
              continue;
            }
            const [x, y] = toScreen(p);
            if (open) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
            open = true;
          }
          ctx.stroke();
        }
      }

      visible.length = 0;
      for (const star of pool.stars) {
        const p = project(unit(star.ra, star.dec));
        if (!p) continue;
        const [x, y] = toScreen(p);
        if (x < -8 || y < -8 || x > width + 8 || y > height + 8) continue;
        const own = star.con === con;
        const r = Math.max(0.6, (8.2 - star.mag) * 0.62) * Math.min(1.8, Math.sqrt(zoom));
        ctx.globalAlpha = own ? 1 : 0.35;
        ctx.fillStyle = tint(star.bv);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        if (taken.has(star.code)) {
          ctx.strokeStyle = palette.gold;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x, y, r + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        visible.push({ star, x, y, r });
      }
      ctx.globalAlpha = 1;

      if (selected) {
        const p = project(unit(selected.ra, selected.dec));
        if (p) {
          const [x, y] = toScreen(p);
          ctx.strokeStyle = palette.redHi;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x, y, 11, 0, Math.PI * 2);
          ctx.stroke();
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            ctx.beginPath();
            ctx.moveTo(x + dx * 15, y + dy * 15);
            ctx.lineTo(x + dx * 22, y + dy * 22);
            ctx.stroke();
          }
        }
      }
    };

    const redraw = () => draw.current();
    redraw();
    const resize = new ResizeObserver(redraw);
    resize.observe(canvas);

    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinch = 0;
    const onDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      moved = 0;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const onMove = (event: PointerEvent) => {
      const last = pointers.get(event.pointerId);
      if (!last) return;
      const dx = event.clientX - last.x;
      const dy = event.clientY - last.y;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) zoomBy(distance / pinch);
        pinch = distance;
        moved += 10;
        return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      view.current.panX += dx;
      view.current.panY += dy;
      redraw();
    };
    const onUp = (event: PointerEvent) => {
      const wasTap = pointers.size === 1 && moved < 6;
      pointers.delete(event.pointerId);
      pinch = 0;
      if (!wasTap) return;
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      let best: PoolStar | null = null;
      let bestDistance = 18;
      for (const item of visible) {
        const distance = Math.hypot(item.x - x, item.y - y) - item.r;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = item.star;
        }
      }
      if (best) pickRef.current(best);
    };
    const zoomBy = (factor: number) => {
      const next = Math.min(12, Math.max(0.6, view.current.zoom * factor));
      const applied = next / view.current.zoom;
      view.current.zoom = next;
      view.current.panX *= applied;
      view.current.panY *= applied;
      redraw();
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(Math.exp(-event.deltaY * 0.0015));
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      resize.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [con, figures, pool, selected, taken]);

  return <canvas ref={canvasRef} className="stars-sky" role="img" aria-label={label} />;
}
