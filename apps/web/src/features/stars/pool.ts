/**
 * The name-a-star pool (ADR-114): the registry's stars, decoded from star-pool.json.
 * A star's code is rebuilt from its constellation run and its place in it, as the
 * registry numbers them: AST-ORI-0001 is Orion's first.
 */
export type PoolStar = {
  code: string;
  con: string;
  hip: number;
  /** Degrees. */
  ra: number;
  dec: number;
  mag: number;
  /** B−V, or null when unknown. */
  bv: number | null;
};

export type PoolFile = {
  constellations: Record<string, { en: string; la: string; gen: string; count: number }>;
  runs: [string, number][];
  hip: number[];
  ra: number[];
  dec: number[];
  mag: number[];
  bv: number[];
};

export type Pool = {
  stars: PoolStar[];
  byCode: Map<string, PoolStar>;
  byCon: Map<string, PoolStar[]>;
  names: Record<string, string>;
};

export const codePattern = /^AST-[A-Z]{3}-\d{4}$/;

export function decodePool(file: PoolFile): Pool {
  const stars: PoolStar[] = [];
  const byCode = new Map<string, PoolStar>();
  const byCon = new Map<string, PoolStar[]>();
  let n = 0;
  let hip = 0;
  let ra = 0;
  let dec = 0;
  for (const [con, count] of file.runs) {
    const list: PoolStar[] = [];
    for (let seq = 1; seq <= count; seq += 1, n += 1) {
      hip += file.hip[n];
      ra += file.ra[n];
      dec += file.dec[n];
      const star: PoolStar = {
        code: `AST-${con.toUpperCase()}-${String(seq).padStart(4, "0")}`,
        con,
        hip,
        ra: ra / 1e4,
        dec: dec / 1e4,
        mag: file.mag[n] / 100,
        bv: file.bv[n] === -99 ? null : file.bv[n] / 100,
      };
      stars.push(star);
      list.push(star);
      byCode.set(star.code, star);
    }
    byCon.set(con, list);
  }
  const names: Record<string, string> = {};
  for (const [id, meta] of Object.entries(file.constellations))
    names[id] = meta.la.replace(/\s/g, " ");
  return { stars, byCode, byCon, names };
}

/** Brighter than this costs more, as on astroman.ge (registry-cart.php). */
export const BRIGHT_MAG = 6.5;

/** The platform prices the order; this is what the page shows before it. */
export function starPriceMinor(mag: number) {
  return mag < BRIGHT_MAG ? 5900 : 4900;
}

/** Right ascension and declination as the certificate prints them. */
export function formatCoords(ra: number, dec: number) {
  const hours = (((ra % 360) + 360) % 360) / 15;
  const h = Math.floor(hours);
  const m = Math.floor((hours - h) * 60);
  const s = ((hours - h) * 60 - m) * 60;
  const sign = dec < 0 ? "−" : "+";
  const d = Math.floor(Math.abs(dec));
  const am = (Math.abs(dec) - d) * 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(h)}h ${pad(m)}m ${s.toFixed(1).padStart(4, "0")}s / ${sign}${pad(d)}° ${am.toFixed(1).padStart(4, "0")}′`;
}
