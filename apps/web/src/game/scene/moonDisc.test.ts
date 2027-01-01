import { describe, expect, it } from "vitest";
import { MOON_ROAD_FAR, MOON_ROAD_NEAR } from "./glintRoad";
import { MOON_GLINTS, MOON_ROAD_GLINTS, MOON_ROAD_MIN, moonAlpha, moonRoad } from "./moonDisc";

const size = 32;
const at = (alpha: Float32Array, col: number, row: number) => alpha[row * size + col]!;
const mid = size / 2;

describe("the night moon's face", () => {
  it("is fully lit at full moon and only faint at new moon, clear outside the disc", () => {
    const full = moonAlpha(0.5, size);
    const fresh = moonAlpha(0, size);
    expect(at(full, mid, mid)).toBe(1);
    expect(at(fresh, mid, mid)).toBeLessThan(0.2);
    expect(at(full, 0, 0)).toBe(0);
  });

  it("lights the right half at first quarter and the left half at last quarter", () => {
    const first = moonAlpha(0.25, size);
    const last = moonAlpha(0.75, size);
    expect(at(first, size - 4, mid)).toBe(1);
    expect(at(first, 3, mid)).toBeLessThan(0.2);
    expect(at(last, 3, mid)).toBe(1);
    expect(at(last, size - 4, mid)).toBeLessThan(0.2);
  });
});

describe("moon road", () => {
  it("lies on the water only on clear nights with enough moon", () => {
    expect(moonRoad(true, true, 1)).toBe(1);
    expect(moonRoad(true, true, 0.6)).toBe(0.6);
    expect(moonRoad(true, true, MOON_ROAD_MIN - 0.01)).toBe(0);
    expect(moonRoad(true, false, 1)).toBe(0);
    expect(moonRoad(false, true, 1)).toBe(0);
  });
});

describe("moon road glints", () => {
  it("varies spacing and length while keeping one glint per interval", () => {
    expect(MOON_GLINTS).toHaveLength(MOON_ROAD_GLINTS);
    const interval = (MOON_ROAD_FAR - MOON_ROAD_NEAR) / MOON_ROAD_GLINTS;
    MOON_GLINTS.forEach(({ dist }, i) => {
      expect(Math.floor((dist - MOON_ROAD_NEAR) / interval)).toBe(i);
    });
    const gaps = MOON_GLINTS.slice(1).map(({ dist }, i) => dist - MOON_GLINTS[i]!.dist);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
    expect(Math.max(...gaps)).toBeGreaterThan(2 * Math.min(...gaps));
    const lengths = MOON_GLINTS.map(({ scale }) => scale);
    expect(Math.max(...lengths)).toBeGreaterThan(3 * Math.min(...lengths));
  });
});
