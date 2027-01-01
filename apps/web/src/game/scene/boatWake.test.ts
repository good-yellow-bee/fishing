import { assert, describe, expect, it } from "vitest";
import { WAKE_SPREAD, speedOf, wakeLook } from "./boatWakeModel";
import { wakeGeometry } from "./BoatWake.tsx";
import { canoeAt } from "./canoeTrip";
import { LEG_SEC, sailAt } from "./sailingTrip";

describe("boat wakes", () => {
  it("leaves no wake standing still, and a longer, brighter one the faster it goes", () => {
    expect(wakeLook(0).opacity).toBe(0);
    expect(wakeLook(0.3).length).toBeGreaterThan(wakeLook(0.1).length);
    expect(wakeLook(0.3).opacity).toBeGreaterThan(wakeLook(0.1).opacity);
    expect(wakeLook(5)).toEqual(wakeLook(0.6));
  });

  it("measures a boat's speed from its path", () => {
    expect(speedOf((t) => ({ x: t * 0.5, z: 0 }), 3)).toBeCloseTo(0.5);
    expect(speedOf(() => ({ x: 1, z: 2 }), 3)).toBe(0);
  });

  it("shows behind the canoe and the dinghy as they go, and not while the dinghy goes about", () => {
    expect(wakeLook(speedOf(canoeAt, 45)).opacity).toBeGreaterThan(0.2);
    const wind = { x: 0.08, z: 0 };
    expect(wakeLook(speedOf((t) => sailAt(t, wind), LEG_SEC / 2)).opacity).toBeGreaterThan(0.2);
    expect(wakeLook(speedOf((t) => sailAt(t, wind), LEG_SEC + 2.5)).opacity).toBe(0);
  });

  it("softens both edges of each arm while fading along its length", () => {
    const geometry = wakeGeometry();
    const position = geometry.getAttribute("position");
    const alpha = geometry.getAttribute("color");
    expect(alpha.itemSize).toBe(4);
    const armSize = alpha.count / 2;
    const rows = armSize / 4;
    const index = geometry.getIndex();
    assert(index);
    const indicesPerArm = (rows - 1) * 3 * 6;
    expect(index.count).toBe(2 * indicesPerArm);
    for (let arm = 0; arm < 2; arm += 1) {
      for (let row = 0; row < rows; row += 1) {
        const first = (arm * rows + row) * 4;
        const s = row / (rows - 1);
        const strength = (1 - s) ** 2;
        const center = (position.getX(first) + position.getX(first + 3)) / 2;
        expect(center).toBeCloseTo((arm === 0 ? -1 : 1) * Math.sin(WAKE_SPREAD) * s);
        for (let j = first; j < first + 3; j += 1) {
          expect(position.getX(j)).toBeLessThan(position.getX(j + 1));
        }
        expect(alpha.getW(first)).toBe(0);
        expect(alpha.getW(first + 1)).toBeCloseTo(strength);
        expect(alpha.getW(first + 2)).toBeCloseTo(strength);
        expect(alpha.getW(first + 3)).toBe(0);
      }
      for (let i = 0; i < indicesPerArm; i += 1) {
        expect(Math.floor(index.getX(arm * indicesPerArm + i) / armSize)).toBe(arm);
      }
    }
    geometry.dispose();
  });
});
