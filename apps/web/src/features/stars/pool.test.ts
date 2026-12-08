import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { decodePool, formatCoords, starPriceMinor, type PoolFile } from "./pool";

const file = JSON.parse(
  readFileSync(path.join(__dirname, "../../../public/sky/data/star-pool.json"), "utf8"),
) as PoolFile;

describe("the name-a-star pool", () => {
  const pool = decodePool(file);

  it("numbers each constellation's stars from 0001, as the registry does", () => {
    expect(pool.byCode.has("AST-AND-0001")).toBe(true);
    expect(pool.byCon.get("Ori")?.[0].code).toBe("AST-ORI-0001");
    expect(pool.stars.length).toBe(file.runs.reduce((sum, [, count]) => sum + count, 0));
  });

  it("decodes positions into the sky's range", () => {
    for (const star of pool.stars.slice(0, 500)) {
      expect(star.dec).toBeGreaterThanOrEqual(-90);
      expect(star.dec).toBeLessThanOrEqual(90);
      expect(star.mag).toBeGreaterThan(-2);
    }
  });

  it("prices a bright star ten lari more", () => {
    expect(starPriceMinor(7.1)).toBe(4900);
    expect(starPriceMinor(5.2)).toBe(5900);
  });

  it("prints coordinates as the certificate does", () => {
    expect(formatCoords(83.8221, -5.3911)).toBe("05h 35m 17.3s / −05° 23.5′");
  });
});
