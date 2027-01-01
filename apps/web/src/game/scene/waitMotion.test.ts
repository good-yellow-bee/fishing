import { inLake } from "@stillwater/shared";
import { describe, expect, it } from "vitest";
import {
  WAIT_EASE_SEC,
  WAIT_REST_SAG,
  WAIT_ROD,
  WAIT_TIGHT_SEC,
  WAIT_TWITCH_AT,
  applyWaitShift,
  windWalk,
  WIND_WALK_SEC,
  NIBBLE_DIP,
  NIBBLE_SHIVER,
  lureIsWaiting,
  nibbleBob,
  nibbleHeft,
  nibbleRingGap,
  nibbleShiver,
  waitBodyLean,
  waitDrift,
  waitLineSag,
  waitNod,
  waitRodPitch,
  waitTwitchActive,
  waitTwitchEnd,
  waitTwitchPull,
} from "./waitMotion.ts";

describe("waiting lure", () => {
  it("drifts and nods with the chop, and sits still off the water", () => {
    const x = 0;
    const z = -6;
    const early = waitDrift(x, z, 0.4);
    const later = waitDrift(x, z, 2.3);
    expect(Math.hypot(early.x, early.z)).toBeLessThan(0.28);
    expect(Math.hypot(later.x - early.x, later.z - early.z)).toBeGreaterThan(0.02);
    const nodEarly = waitNod(x, z, 0.4);
    const nodLater = waitNod(x, z, 2.3);
    expect(Math.abs(nodEarly.x)).toBeLessThanOrEqual(0.26);
    expect(Math.abs(nodEarly.z)).toBeLessThanOrEqual(0.26);
    expect(Math.hypot(nodLater.x - nodEarly.x, nodLater.z - nodEarly.z)).toBeGreaterThan(0.01);
    expect(waitDrift(0, 40, 1.2)).toEqual({ x: 0, z: 0 });
    expect(waitNod(0, 40, 1.2)).toEqual({ x: 0, z: 0 });
  });

  it("gives one twitch that eases the line, then tightens it", () => {
    expect(waitRodPitch(0)).toBeCloseTo(WAIT_ROD);
    expect(waitLineSag(-1)).toBeCloseTo(WAIT_REST_SAG);
    expect(waitTwitchPull(0)).toBe(0);
    expect(waitBodyLean(0.1)).toBe(0);
    expect(waitTwitchActive(WAIT_TWITCH_AT - 0.01)).toBe(false);

    const eased = WAIT_TWITCH_AT + WAIT_EASE_SEC;
    expect(waitLineSag(eased)).toBeGreaterThan(WAIT_REST_SAG + 0.25);
    expect(waitRodPitch(eased)).toBeGreaterThan(WAIT_ROD + 0.1);
    expect(waitBodyLean(eased)).toBeGreaterThan(0.05);
    expect(waitTwitchPull(eased)).toBe(0);

    const tight = WAIT_TWITCH_AT + WAIT_EASE_SEC + WAIT_TIGHT_SEC;
    expect(waitLineSag(tight)).toBeLessThan(0.08);
    expect(waitLineSag(tight)).toBeLessThan(WAIT_REST_SAG - 0.1);
    expect(waitRodPitch(tight)).toBeLessThan(WAIT_ROD - 0.12);
    expect(waitBodyLean(tight)).toBeLessThan(0);
    expect(waitTwitchPull(tight)).toBeGreaterThan(0.1);

    const done = waitTwitchEnd();
    expect(waitTwitchActive(done - 0.01)).toBe(true);
    expect(waitTwitchActive(done)).toBe(false);
    expect(waitRodPitch(done)).toBeCloseTo(WAIT_ROD);
    expect(waitLineSag(done + 4)).toBeCloseTo(WAIT_REST_SAG);
    expect(waitTwitchPull(done + 2)).toBe(0);
    expect(waitBodyLean(done + 2)).toBe(0);

    let tightenings = 0;
    let slack = false;
    for (let i = 0; i <= 1000; i += 1) {
      const sag = waitLineSag(i * 0.01);
      if (!slack && sag > WAIT_REST_SAG + 0.2) slack = true;
      if (slack && sag < 0.08) {
        tightenings += 1;
        slack = false;
      }
    }
    expect(tightenings).toBe(1);
  });

  it("draws the bobber in only while the line tightens", () => {
    const time = 1.4;
    const resting = applyWaitShift(0, -6, 5, 8, time, 0);
    const eased = applyWaitShift(0, -6, 5, 8, time, WAIT_TWITCH_AT + WAIT_EASE_SEC);
    const tight = applyWaitShift(0, -6, 5, 8, time, WAIT_TWITCH_AT + WAIT_EASE_SEC + WAIT_TIGHT_SEC);
    const restReach = Math.hypot(resting.x - 5, resting.z - 8);
    expect(Math.hypot(eased.x - resting.x, eased.z - resting.z)).toBeCloseTo(0);
    expect(Math.hypot(tight.x - 5, tight.z - 8)).toBeLessThan(restReach - 0.08);
  });

  it("keeps the twitch in the lake and off the dock", () => {
    const x = 0;
    const z = 5.18;
    const age = WAIT_TWITCH_AT + WAIT_EASE_SEC + WAIT_TIGHT_SEC;
    let rawOnDeck = false;
    for (let i = 0; i < 48; i += 1) {
      const time = i * 0.37;
      const shifted = applyWaitShift(x, z, 0, 8, time, age);
      const onDeck = shifted.x >= -1.05 && shifted.x <= 1.05 && shifted.z >= 5.2 && shifted.z <= 8.5;
      expect(onDeck).toBe(false);
      expect(inLake(shifted.x, shifted.z)).toBe(true);
      const drift = waitDrift(x, z, time);
      const pull = waitTwitchPull(age);
      let rawX = x + drift.x;
      let rawZ = z + drift.z;
      const dx = 0 - rawX;
      const dz = 8 - rawZ;
      const reach = Math.hypot(dx, dz) || 1;
      rawX += (dx / reach) * pull;
      rawZ += (dz / reach) * pull;
      if (rawX >= -1.05 && rawX <= 1.05 && rawZ >= 5.2 && rawZ <= 8.5) rawOnDeck = true;
      const edge = applyWaitShift(0, -16.35, 0, 0, time, 0);
      expect(inLake(edge.x, edge.z)).toBe(true);
    }
    expect(rawOnDeck).toBe(true);
  });

  it("stays off through the cast flight, the bite, the miss, the fight, and the landing", () => {
    expect(lureIsWaiting("waiting", true)).toBe(false);
    expect(lureIsWaiting("waiting", false)).toBe(true);
    for (const phase of ["idle", "casting", "hookset", "fight", "result"] as const) {
      expect(lureIsWaiting(phase, false)).toBe(false);
      expect(lureIsWaiting(phase, true)).toBe(false);
    }
  });
});

describe("wind on a sitting float", () => {
  it("walks the float downwind while it sits, then holds", () => {
    const wind = { x: 0.07, z: 0 };
    expect(windWalk(wind, 0)).toEqual({ x: 0, z: 0 });
    expect(windWalk(wind, 10).x).toBeCloseTo(0.7);
    expect(windWalk(wind, WIND_WALK_SEC + 30).x).toBeCloseTo(0.07 * WIND_WALK_SEC);
  });

  it("carries the float off its cast point on a windy day, and not on a calm one", () => {
    const time = 3.1;
    const calm = applyWaitShift(0, -6, 5, 8, time, 12);
    const windy = applyWaitShift(0, -6, 5, 8, time, 12, { x: 0.05, z: 0 });
    expect(windy.x - calm.x).toBeCloseTo(0.6, 1);
    expect(windy.z).toBeCloseTo(calm.z);
  });
});

describe("nibble on the rod tip", () => {
  it("dips the tip and shivers it quickly, within a small range", () => {
    let low = Infinity;
    let high = -Infinity;
    for (let t = 0; t < 2; t += 0.005) {
      const pitch = nibbleShiver(t);
      low = Math.min(low, pitch);
      high = Math.max(high, pitch);
    }
    expect(low).toBeGreaterThanOrEqual(NIBBLE_DIP - NIBBLE_SHIVER - 1e-9);
    expect(high).toBeLessThanOrEqual(NIBBLE_DIP + NIBBLE_SHIVER + 1e-9);
    expect(high - low).toBeGreaterThan(NIBBLE_SHIVER);
  });
});

describe("nibbles by size", () => {
  it("rank fish from light tappers to heavy dippers", () => {
    expect(nibbleHeft(0.3)).toBe(0);
    expect(nibbleHeft(2)).toBeGreaterThan(nibbleHeft(1));
    expect(nibbleHeft(40)).toBe(1);
    expect(nibbleHeft(0)).toBe(0);
  });

  it("pull a big fish's float deeper and more slowly than a small one's", () => {
    const sample = (weight: number) => {
      let low = Infinity;
      let high = -Infinity;
      let crossings = 0;
      let last = nibbleBob(0, weight);
      for (let t = 0.005; t < 1; t += 0.005) {
        const y = nibbleBob(t, weight);
        low = Math.min(low, y);
        high = Math.max(high, y);
        const mid = -0.06 - nibbleHeft(weight) * 0.08;
        if ((last - mid) * (y - mid) < 0) crossings++;
        last = y;
      }
      return { low, swing: high - low, crossings };
    };
    const small = sample(0.4);
    const big = sample(20);
    expect(small.swing).toBeCloseTo(0.08, 3);
    expect(big.swing).toBeCloseTo(0.06, 3);
    expect(big.low).toBeLessThan(small.low);
    expect(big.crossings).toBeLessThan(small.crossings);
  });
});

describe("nibble rings", () => {
  it("ring out every other tap, less often for a big slow fish", () => {
    expect(nibbleRingGap(0.3)).toBeLessThan(nibbleRingGap(20));
    expect(nibbleRingGap(0.3)).toBeGreaterThan(0.3);
    expect(nibbleRingGap(20)).toBeLessThan(1.2);
  });
});
