// What a station's displays show: one canvas of 4 × 2 pictures that every
// screen in the kit is cut from. Drawn once; the traces and the sweep move in
// the shader, so a wall of monitors uploads nothing.

import * as THREE from 'three';

const W = 512; const H = 256;
const TEAL = '#5eead4'; const DIM = '#1d5a55'; const AMBER = '#ffb347'; const RED = '#ff6b57'; const INK = '#04100f'; const PALE = '#c9f5ec';

export function makeInteriorScreens(place: string): { texture: THREE.CanvasTexture; dispose: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = W * 4; canvas.height = H * 2;
  const g = canvas.getContext('2d')!;
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const text = (s: string, x: number, y: number, size = 16, fill = TEAL) => { g.fillStyle = fill; g.font = `600 ${size}px ui-monospace, Menlo, monospace`; g.fillText(s, x, y); };
  const line = (pts: [number, number][], stroke = TEAL, width = 2) => { g.strokeStyle = stroke; g.lineWidth = width; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const grid = (x: number, y: number, w: number, h: number, step: number) => {
    for (let i = 0; i <= w; i += step) line([[x + i, y], [x + i, y + h]], '#0d3532', 1);
    for (let i = 0; i <= h; i += step) line([[x, y + i], [x + w, y + i]], '#0d3532', 1);
  };
  const head = (s: string) => { g.fillStyle = '#0a2826'; g.fillRect(0, 0, W, 30); text(s, 12, 21, 17, PALE); text(place, W - 12 - place.length * 9.7, 21, 16, TEAL); };
  const pic = (k: number, draw: () => void) => {
    g.save();
    g.translate((k % 4) * W, Math.floor(k / 4) * H);
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    g.fillStyle = INK; g.fillRect(0, 0, W, H);
    draw();
    g.restore();
  };
  pic(0, () => {
    head('SYSTEMS LOG');
    const rows = ['CO2 SCRUBBER A', 'WATER RECOVERY', 'CABIN PRESSURE', 'THERMAL LOOP 1', 'THERMAL LOOP 2', 'POWER BUS MAIN', 'COMMS UPLINK', 'HATCH SEALS', 'FIRE WATCH'];
    rows.forEach((r, i) => { text(r, 16, 56 + i * 22, 15); text(i === 6 ? 'STANDBY' : 'NOMINAL', W - 100, 56 + i * 22, 15, i === 6 ? AMBER : PALE); });
  });
  pic(1, () => {
    head('ORBIT');
    grid(0, 30, W, H, 32);
    for (let l = 0; l < 6; l++) { const y = 70 + l * 30; line(Array.from({ length: 9 }, (_, i) => [30 + l * 60 + i * 9, y + Math.sin(i * 1.7 + l) * 9] as [number, number]), DIM, 7); }
    for (const [o, c] of [[0, TEAL], [1.1, DIM], [2.2, DIM]] as const) line(Array.from({ length: 65 }, (_, i) => [i * 8, 143 + Math.sin(i / 10 + o) * 74] as [number, number]), c, 2);
    g.fillStyle = AMBER; g.beginPath(); g.arc(256, 143 + Math.sin(3.2) * 74, 7, 0, 7); g.fill();
  });
  pic(2, () => {
    head('CREW HEALTH');
    const beat = (x: number) => { const p = x % 90; return p < 6 ? -p * 1.2 : p < 12 ? -7 + (p - 6) * 7 : p < 18 ? 35 - (p - 12) * 9 : p < 22 ? -19 + (p - 18) * 4.7 : p > 40 && p < 60 ? Math.sin(((p - 40) / 20) * Math.PI) * 7 : 0; };
    [TEAL, AMBER, PALE].forEach((c, r) => {
      line(Array.from({ length: 190 }, (_, i) => [10 + i * 2, 82 + r * 66 - (r === 1 ? Math.sin(i / 7) * 14 : beat(i * 2 + r * 30))] as [number, number]), c, 2.5);
      text(['72', '98%', '16'][r], W - 90, 92 + r * 66, 34, c);
    });
  });
  pic(3, () => {
    head('POWER · 24 H');
    grid(12, 44, W - 24, 192, 24);
    for (let i = 0; i < 44; i++) { const h = 30 + 120 * Math.max(0, Math.sin((i / 44) * Math.PI)) + rnd() * 22; g.fillStyle = i > 36 ? AMBER : TEAL; g.fillRect(16 + i * 11, 236 - h, 7, h); }
  });
  pic(4, () => {
    head('STATION OVERVIEW');
    g.strokeStyle = DIM; g.lineWidth = 1.5;
    for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(170, 142, 92 * Math.abs(Math.cos((i / 7) * Math.PI)) + 0.5, 92, 0, 0, 7); g.stroke(); const y = 142 - 78 + i * 26; const r = Math.sqrt(Math.max(0, 92 * 92 - (y - 142) ** 2)); g.beginPath(); g.ellipse(170, y, r, r * 0.16, 0, 0, 7); g.stroke(); }
    g.strokeStyle = TEAL; g.lineWidth = 3; g.beginPath(); g.arc(170, 142, 92, 0, 7); g.stroke();
    g.strokeStyle = AMBER; g.lineWidth = 2; g.beginPath(); g.ellipse(170, 142, 134, 34, -0.35, 0, 7); g.stroke();
    ['PRESSURE', 'OXYGEN', 'WATER', 'POWER', 'GREENHOUSE'].forEach((s, i) => { text(s, 326, 62 + i * 38, 14); g.fillStyle = '#0d3532'; g.fillRect(326, 69 + i * 38, 170, 9); g.fillStyle = i === 3 ? AMBER : TEAL; g.fillRect(326, 69 + i * 38, 170 * [0.96, 0.92, 0.81, 0.67, 0.88][i], 9); });
  });
  const camera = (label: string, draw: () => void) => {
    draw();
    for (let y = 0; y < H; y += 4) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, y, W, 1.5); }
    text(label, 14, 26, 17, '#e8fff9'); g.fillStyle = RED; g.beginPath(); g.arc(W - 22, 20, 6, 0, 7); g.fill();
  };
  pic(5, () => camera('CAM 04 · AIRLOCK', () => {
    const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#30423f'); s.addColorStop(1, '#101a19'); g.fillStyle = s; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 6; k++) { const u = 1 / (1 + k * 0.7); g.strokeStyle = `rgba(150,215,200,${0.75 * u})`; g.lineWidth = 7 * u; g.strokeRect(256 - 240 * u, 140 - 128 * u, 480 * u, 256 * u); }
    g.fillStyle = 'rgba(205,255,240,0.7)'; g.fillRect(238, 122, 36, 36);
  }));
  pic(6, () => {
    head('LIFE SUPPORT');
    for (let k = 0; k < 4; k++) {
      const x = 76 + k * 120;
      g.lineWidth = 12; g.strokeStyle = '#0d3532'; g.beginPath(); g.arc(x, 128, 42, 0, 7); g.stroke();
      g.strokeStyle = k === 2 ? AMBER : TEAL; g.beginPath(); g.arc(x, 128, 42, -1.57, -1.57 + 6.28 * [0.92, 0.78, 0.55, 0.88][k]); g.stroke();
      text(['O2', 'H2O', 'N2', 'TMP'][k], x - 16, 134, 17, PALE); text(['21.0', '78%', '55%', '22.1'][k], x - 22, 208, 18);
    }
  });
  pic(7, () => camera('CAM 11 · PERIMETER', () => {
    const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#0e1716'); s.addColorStop(0.48, '#4c625d'); s.addColorStop(0.5, '#293633'); s.addColorStop(1, '#121a19'); g.fillStyle = s; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1b2624'; g.beginPath(); g.moveTo(0, 128); for (let x = 0; x <= W; x += 16) g.lineTo(x, 112 - Math.abs(Math.sin(x * 0.013) * 34) - rnd() * 8); g.lineTo(W, 130); g.fill();
    g.fillStyle = '#6d8580'; g.fillRect(300, 108, 90, 36); g.fillRect(396, 82, 4, 62); g.fillStyle = '#d9fff5'; for (let k = 0; k < 4; k++) g.fillRect(310 + k * 20, 119, 9, 6);
  }));
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, dispose: () => texture.dispose() };
}

/** A slow sweep down every display, and the faint beat of its backlight. */
export function animateScreens(mat: THREE.MeshBasicMaterial, time: { value: number }) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 cell = fract( vMapUv * vec2( 4.0, 2.0 ) );
        float bar = fract( cell.y - uTime * 0.16 );
        diffuseColor.rgb *= 1.35 * ( 0.94 + 0.05 * sin( uTime * 9.0 + floor( vMapUv.x * 4.0 ) ) ) * ( 1.0 + 0.5 * smoothstep( 0.93, 1.0, bar ) );`);
  };
}
