import { describe, expect, it } from "vitest";
import { LAND_HOLD_SEC } from "./cameraBeats";
import { LIFT_START_AGE } from "./catchLift";
import { BASE_FOV, FIGHT_LIFT, MAX_FOV, biteSideStep, fightLiftFor, fovFor, PHONE_REST_DROP, restDropFor, sideReturnWeight, sideShiftFor } from "./cameraFov";

const sideways = (fov: number, aspect: number) => (2 * Math.atan(Math.tan((fov / 2) * (Math.PI / 180)) * aspect)) / (Math.PI / 180);

describe("fovFor", () => {
  it("keeps the wide-screen framing on desktops, landscape phones and tablets, and before the canvas is measured", () => {
    for (const aspect of [1.6, 2.16, 1.33, 0.8, Number.NaN, 0]) expect(fovFor(aspect)).toBe(BASE_FOV);
    expect(fovFor(0.799)).toBeCloseTo(BASE_FOV, 0);
  });

  it("opens up on a narrow screen so the side-to-side view holds, up to a cap that portrait phones reach", () => {
    expect(sideways(fovFor(0.6), 0.6)).toBeCloseTo(sideways(BASE_FOV, 0.8));
    expect(fovFor(0.6)).toBeGreaterThan(BASE_FOV);
    // 390x844: capped, still about 36° across instead of 23°.
    expect(fovFor(390 / 844)).toBe(MAX_FOV);
    expect(sideways(fovFor(390 / 844), 390 / 844)).toBeGreaterThan(35);
    expect(sideways(BASE_FOV, 390 / 844)).toBeLessThan(24);
  });

  it("keeps every screen's view as framed while a fish is on, the fight card being above the fight", () => {
    expect(FIGHT_LIFT).toBe(0);
    expect(fightLiftFor(390 / 844)).toBe(0);
    expect(fightLiftFor(360 / 640)).toBe(0);
    // A tablet held upright (768x1024) keeps its view.
    for (const aspect of [768 / 1024, 0.8, 1.6, 2.16, 0, Number.NaN]) expect(fightLiftFor(aspect)).toBe(0);
  });
});

describe("the phone's framing at rest", () => {
  it("frames the lake lower on a phone held upright only", () => {
    expect(restDropFor(390 / 844)).toBe(PHONE_REST_DROP);
    expect(restDropFor(844 / 390)).toBe(0);
    expect(restDropFor(768 / 1024)).toBe(0);
    expect(restDropFor(0)).toBe(0);
    expect(PHONE_REST_DROP).toBeGreaterThan(0);
    expect(PHONE_REST_DROP).toBeLessThan(0.12);
  });
});

describe("side framing when a tree pushes the camera in", () => {
  const phone = 375 / 812;

  it("brings the cap back inside the frame as the camera clears the oak", () => {
    // At the exit the brim still reaches 64 px past the left edge.
    const shift = sideShiftFor(phone, -0.49, 2.77, 5.16);
    expect(-shift * 375).toBeGreaterThan(64);
    expect(sideShiftFor(phone, 0.49, 2.77, 5.16)).toBeCloseTo(-shift);
    expect(Math.abs(sideShiftFor(phone, -0.49, 2.77, 1))).toBeLessThan(-shift);
  });

  it("leaves wide screens and the free orbit alone", () => {
    expect(sideShiftFor(1.6, -0.49, 2.77, 5.16)).toBe(0);
    expect(sideShiftFor(phone, -0.49, 2.77, 0)).toBe(0);
  });
});

describe("lateral framing at a bite", () => {
  it.each([-15, 15])("eases a %i px shift to zero at 60 fps without a jump", (pixels) => {
    let side = pixels / 375;
    for (let frame = 0; frame < 60; frame++) {
      const next = biteSideStep(side, 1 / 60);
      expect(Math.abs(next - side) * 375).toBeLessThan(3);
      expect(next * side).toBeGreaterThanOrEqual(0);
      expect(Math.abs(next)).toBeLessThanOrEqual(Math.abs(side));
      side = next;
    }
    expect(side).toBe(0);
  });

  it("keeps the same decay across frame rates and caps a stall", () => {
    const start = 0.04;
    const afterFrame = biteSideStep(start, 1 / 60);
    expect(biteSideStep(afterFrame, 1 / 60)).toBeCloseTo(biteSideStep(start, 1 / 30), 8);
    expect(biteSideStep(start, 1)).toBe(biteSideStep(start, 0.05));
    expect(biteSideStep(start, 1)).toBeGreaterThan(start / 2);
  });
});

describe("side framing after losing a fish", () => {
  const dt = 1 / 60;

  it("restores full weight over 250 ms and limits the step after a stall", () => {
    let weight = sideReturnWeight(1, "fight", dt);
    expect(weight).toBe(0);
    for (let frame = 1; frame <= 15; frame++) {
      weight = sideReturnWeight(weight, "result", dt);
      expect(weight).toBeCloseTo(frame / 15);
    }
    expect(sideReturnWeight(weight, "result", dt)).toBe(1);
    expect(sideReturnWeight(0, "result", 1)).toBeCloseTo(0.2);
  });

  it.each(["waiting", "result"] as const)("restores framing over 250 ms after a missed bite leads to %s", (phase) => {
    for (const fps of [30, 60]) {
      let weight = sideReturnWeight(1, "hookset", 1 / fps);
      for (let frame = 1; frame <= Math.ceil(fps / 4); frame++) {
        weight = sideReturnWeight(weight, phase, 1 / fps);
        expect(weight).toBeCloseTo(Math.min(1, frame / (fps * 0.25)));
      }
    }
  });

  it("leaves walking and ordinary casts at full weight", () => {
    const walking = sideReturnWeight(1, "idle", dt);
    const casting = sideReturnWeight(walking, "casting", dt);
    expect(walking).toBe(1);
    expect(casting).toBe(1);
    expect(sideReturnWeight(casting, "waiting", dt)).toBe(1);
  });

  it("continues the return in idle after cancelling an immediate recast", () => {
    const charging = sideReturnWeight(0.2, "casting", dt);
    expect(sideReturnWeight(charging, "idle", dt)).toBeCloseTo(charging + dt / 0.25);
    expect(sideReturnWeight(charging, "idle", 1)).toBeCloseTo(charging + 0.2);
    let weight = charging;
    for (let frame = 0; frame < 15; frame++) weight = sideReturnWeight(weight, "idle", dt);
    expect(weight).toBe(1);
  });

  it("finishes an interrupted return smoothly while charging an immediate recast", () => {
    let weight = sideReturnWeight(0, "result", 0.05);
    for (let frame = 1; frame <= 8; frame++) {
      const next = sideReturnWeight(weight, "casting", dt);
      expect(next - weight).toBeLessThan(0.12);
      weight = next;
    }
    expect(weight).toBe(1);
  });
});

describe("side framing after landing a fish", () => {
  const dt = 1 / 60;

  it("holds the portrait, then restores framing even while the catch card stays open", () => {
    let weight = 1;
    for (const age of [LIFT_START_AGE, -0.1, 0, 1, LAND_HOLD_SEC + 0.5]) {
      weight = sideReturnWeight(weight, "result", dt, age);
      expect(weight).toBe(0);
    }
    for (let frame = 1; frame <= 15; frame++) {
      weight = sideReturnWeight(weight, "result", dt, LAND_HOLD_SEC + 0.6 + frame * dt);
      expect(weight).toBeCloseTo(frame / 15);
    }
    expect(sideReturnWeight(weight, "idle", dt)).toBe(1);
  });

  it("starts from zero when dismissing the portrait or casting early", () => {
    const held = sideReturnWeight(1, "result", dt, 0.1);
    expect(sideReturnWeight(held, "idle", dt)).toBeCloseTo(dt / 0.25);
    expect(sideReturnWeight(held, "casting", dt)).toBeCloseTo(dt / 0.15);
  });
});
