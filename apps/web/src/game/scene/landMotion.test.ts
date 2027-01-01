import { DOCK_PLANKS, DOCK_STAND_X, DOCK_STAND_Z, footHeight, inLake } from "@stillwater/shared";
import { afterEach, describe, expect, it } from "vitest";
import { MOORING } from "./boat";
import { LIFT_START_AGE } from "./catchLift";
import { liftDockSample } from "./fightMotion";
import {
  LAND_PRESENT_SEC,
  LAND_SWING_SEC,
  PHOTO_AGE,
  beginLandingFight,
  landBodyLean,
  landDrip,
  landDripFall,
  landFishPitch,
  landFishRoll,
  landFishYaw,
  landFlop,
  landHoldPoint,
  landingPoints,
  landLift,
  landLineOpacity,
  landLineSag,
  landPresent,
  landPresentYaw,
  landRodPitch,
  landSwing,
  landView,
  photoFrameAt,
  placeDockLineEnd,
  placeLandedFish,
  resetLandView,
  uprightHold,
} from "./landMotion.ts";
import { onJoinedDeck } from "./pierDeck";
import { releaseEntry, releasePoint } from "./releaseMotion";

describe("dock landing", () => {
  afterEach(resetLandView);

  it.each([
    { localX: -0.628, localY: -0.842, localZ: 0.943 },
    { localX: 0.026, localY: -0.846, localZ: 1.133 },
  ])("forgets the boat offset $localX before a fully hidden fight", (offset) => {
    landView.seenInFight = true;
    beginLandingFight(offset, true);
    expect(offset).toEqual({ localX: 0, localY: 0, localZ: 0 });
    const { start, release } = landingPoints({ x: 1.218, y: -0.14, z: 7.49 }, DOCK_STAND_Z);
    expect(start.x).toBeLessThan(DOCK_PLANKS.minX - 1);
    expect(start.y).toBeLessThan(-0.9);
    expect(release.z).toBeLessThan(DOCK_PLANKS.minZ);
  });

  it.each([
    { x: 0, z: 7.8, yaw: Math.PI, upright: true },
    { x: -0.5, z: 7.5, yaw: 0, upright: true },
    { x: 0.04, z: 6.42, yaw: 0, upright: true },
    { x: 0.55, z: 8.15, yaw: Math.PI / 2, upright: false },
    { x: 0.5, z: 7.8, yaw: 0, upright: false },
    { x: 0, z: 5.7, yaw: Math.PI, upright: false },
  ])("returns a hidden catch to reachable water from ($x, $z) at yaw $yaw", ({ x, z, yaw, upright }) => {
    beginLandingFight({ localX: 0, localY: 0, localZ: 0 }, true);
    const { start, release } = landingPoints({ x: 1.218, y: -0.14, z: 7.49 }, z);
    const age = LAND_SWING_SEC + LAND_PRESENT_SEC;
    const hold = { ...start };
    const fish = { ...start };
    landHoldPoint(hold, x, footHeight(x, z), z, yaw, age);
    placeLandedFish(fish, start, hold, 1, upright ? yaw : undefined, age);
    const entry = releaseEntry({ x: 0, z: 0 }, fish, release);
    expect(Math.hypot(entry.x - fish.x, entry.z - fish.z)).toBeLessThanOrEqual(1.6 + 1e-9);
    expect(inLake(entry.x, entry.z)).toBe(true);
    expect(Math.hypot(entry.x - MOORING.x, entry.z - MOORING.z)).toBeGreaterThan(1);
    for (const k of [1, 0.95]) {
      const p = releasePoint({ ...fish }, fish, entry, 0, k);
      expect(onJoinedDeck(p.x, p.z), `drop ${k} at (${p.x}, ${p.z})`).toBe(false);
    }
  });

  it("leaves a second fight off the dock and a visible landing unchanged", () => {
    const offset = { localX: 0.3, localY: -0.8, localZ: 0.9 };
    const original = { ...offset };
    const from = { x: -0.39, y: -0.66, z: 3.41 };
    beginLandingFight(offset, false);
    expect(offset).toEqual(original);
    expect(landingPoints(from, 4)).toEqual({ start: from, release: from });
    beginLandingFight(offset, true);
    landView.seenInFight = true;
    expect(landingPoints(from, DOCK_STAND_Z).release).toEqual(from);
    landView.hiddenAtDock = false;
    expect(landingPoints(from, DOCK_STAND_Z)).toEqual({ start: from, release: from });
  });

  it("takes the line from the submerged float over the lip before crossing the planks", () => {
    const bobber = { x: 1.218, y: -0.14, z: 7.49 };
    const fish = { x: -1.92, y: -1, z: 8.01 };
    const end = { ...fish };
    const lip = liftDockSample(0, DOCK_STAND_X, DOCK_STAND_Z);
    placeDockLineEnd(end, bobber, fish, LIFT_START_AGE, lip);
    expect(end).toEqual(bobber);
    placeDockLineEnd(end, bobber, fish, LIFT_START_AGE + 0.15, lip);
    expect(end.x).toBeLessThan(bobber.x);
    expect(end.y).toBeGreaterThanOrEqual(lip);
    fish.y = 0.04;
    placeDockLineEnd(end, bobber, fish, LIFT_START_AGE + 0.25, lip);
    expect(end.x).toBeCloseTo(fish.x);
    expect(end.y).toBeCloseTo(fish.y);
    expect(end.z).toBeCloseTo(fish.z);
  });

  it("raises a hidden catch beside the dock before carrying it over the posts", () => {
    const from = { x: DOCK_PLANKS.minX - 1.5, y: -1, z: 7.3 };
    const hold = { x: 0.54, y: 1.59, z: 5.94 };
    const fish = { ...from };
    placeLandedFish(fish, from, hold, 0, undefined, LIFT_START_AGE);
    expect(fish).toEqual(from);
    placeLandedFish(fish, from, hold, 0, undefined, 0);
    expect(fish.x).toBeLessThan(DOCK_PLANKS.minX);
    expect(fish.y).toBeGreaterThan(DOCK_PLANKS.top);
    placeLandedFish(fish, from, hold, 1, undefined, LAND_SWING_SEC);
    expect(fish.x).toBeCloseTo(hold.x);
    expect(fish.y).toBeCloseTo(hold.y);
    expect(fish.z).toBeCloseTo(hold.z);
  });
});

describe("landing", () => {
  it("only hangs a catch vertically when its tail clears the ground on a phone", () => {
    expect(uprightHold(true, 1.01)).toBe(true);
    expect(uprightHold(true, 1.5)).toBe(false);
    expect(uprightHold(false, 1.01)).toBe(false);
  });

  it.each([0, Math.PI / 2, -Math.PI / 2])("brings the upright catch inward without moving the camera target at yaw %s", (yaw) => {
    const from = { x: 1, y: 0, z: 2 };
    const hold = { ...from };
    const fish = { ...from };
    landHoldPoint(hold, 0, 0, 0, yaw, LAND_SWING_SEC);
    const target = { ...hold };
    placeLandedFish(fish, from, hold, 0, yaw);
    expect(fish).toEqual(from);
    expect(landFishPitch(0, true)).toBe(landFishPitch(0));
    expect(landFishRoll(0, 0, 0, true)).toBe(0);
    placeLandedFish(fish, from, hold, 1, yaw);
    expect(hold).toEqual(target);
    expect(Math.hypot(fish.x, fish.z)).toBeLessThan(0.55);
    expect(fish.x * Math.sin(yaw) + fish.z * Math.cos(yaw)).toBeGreaterThan(0.38);
    expect(fish.y).toBeGreaterThan(1.5);
    expect(Math.abs(Math.cos(landFishPitch(1, true)))).toBeLessThan(0.15);
    expect(landFishRoll(1, 2, 0, true)).toBeLessThan(-0.9);
  });

  it("swings the fish out of the water and into the hand", () => {
    expect(landSwing(0)).toBe(0);
    expect(landSwing(LAND_SWING_SEC)).toBeCloseTo(1);
    expect(landSwing(LAND_SWING_SEC / 2)).toBeGreaterThan(0.2);
    expect(landSwing(LAND_SWING_SEC / 2)).toBeLessThan(0.9);
    let prev = 0;
    for (let i = 1; i <= 10; i += 1) {
      const swing = landSwing((LAND_SWING_SEC * i) / 10);
      expect(swing).toBeGreaterThan(prev);
      prev = swing;
    }
    expect(landLift(0)).toBeCloseTo(0);
    expect(landLift(1)).toBeCloseTo(0);
    expect(landLift(0.45)).toBeGreaterThan(0.7);
    const from = { x: 0.15, y: -0.2, z: 4.2 };
    const hold = { x: 0.3, y: 1.2, z: 6.6 };
    const mid = { x: 0, y: 0, z: 0 };
    const end = { x: 0, y: 0, z: 0 };
    placeLandedFish(mid, from, hold, 0.45);
    placeLandedFish(end, from, hold, 1);
    expect(mid.y).toBeGreaterThan(hold.y);
    expect(end.x).toBeCloseTo(hold.x);
    expect(end.y).toBeCloseTo(hold.y);
    expect(end.z).toBeCloseTo(hold.z);
    for (let i = 1; i < 10; i += 1) {
      placeLandedFish(mid, from, hold, i / 10);
      const overDeck = mid.z >= 5.2 && mid.z <= 8.5 && Math.abs(mid.x) <= 1.05;
      if (overDeck) expect(mid.y).toBeGreaterThan(0.72);
    }
    expect(landPresent(0.2)).toBe(0);
    expect(landPresent(LAND_SWING_SEC + LAND_PRESENT_SEC)).toBeGreaterThan(0.08);
  });

  it("turns into the hand without spinning", () => {
    expect(landFishPitch(0)).toBeLessThan(0);
    expect(landFishPitch(0.5)).toBeLessThan(landFishPitch(0) - 0.4);
    expect(landFishPitch(1)).toBeLessThan(0);
    expect(landFishPitch(1)).toBeGreaterThan(landFishPitch(0.5));
    for (let i = 0; i <= 20; i += 1) {
      const pitch = landFishPitch(i / 20);
      expect(Math.abs(pitch)).toBeLessThan(Math.PI * 0.6);
    }
    const haul = 0;
    const present = landPresentYaw(Math.PI);
    expect(present).toBeCloseTo(-Math.PI / 2);
    expect(landFishYaw(0, haul, present)).toBeCloseTo(haul);
    expect(landFishYaw(1, haul, present)).toBeCloseTo(present);
    expect(Math.abs(landFishYaw(1, haul, present) - landFishYaw(0, haul, present))).toBeLessThan(Math.PI);
  });

  it("hoists the rod, then lowers it as the hand takes the fish", () => {
    const from = 1.25;
    expect(landRodPitch(0, from)).toBeCloseTo(from);
    expect(landRodPitch(0.36, from)).toBeLessThan(0);
    const held = landRodPitch(2, from);
    expect(held).toBeGreaterThan(landRodPitch(0.36, from));
    expect(held).toBeLessThan(0.7);
    expect(landBodyLean(0)).toBeCloseTo(0);
    expect(landBodyLean(LAND_SWING_SEC * 0.45)).toBeLessThan(-0.15);
    const settled = landBodyLean(LAND_SWING_SEC + 0.5);
    expect(settled).toBeLessThan(0);
    expect(settled).toBeGreaterThan(-0.2);
    const atWater = { x: 0, y: 0, z: 0 };
    const shown = { x: 0, y: 0, z: 0 };
    landHoldPoint(atWater, 0, 0, 0, Math.PI, 0);
    landHoldPoint(shown, 0, 0, 0, Math.PI, LAND_SWING_SEC + LAND_PRESENT_SEC);
    expect(atWater.y).toBeGreaterThan(1);
    expect(atWater.x).toBeLessThan(-0.5);
    expect(atWater.z).toBeLessThan(-0.75);
    expect(shown.z).toBeLessThan(-0.75);
    expect(shown.y).toBeGreaterThan(atWater.y);
  });

  it("holds the fish clear of the dock and the chest from the stand", () => {
    const feet = footHeight(DOCK_STAND_X, DOCK_STAND_Z);
    const hold = { x: 0, y: 0, z: 0 };
    landHoldPoint(hold, DOCK_STAND_X, feet, DOCK_STAND_Z, Math.PI, LAND_SWING_SEC + LAND_PRESENT_SEC);
    const dx = hold.x - DOCK_STAND_X;
    const dz = hold.z - DOCK_STAND_Z;
    expect(hold.y).toBeGreaterThan(DOCK_PLANKS.top + 0.9);
    expect(dz).toBeLessThan(-0.7);
    expect(dx).toBeLessThan(-0.5);
    expect(Math.hypot(dx, dz)).toBeGreaterThan(0.7);
  });

  it("keeps a short line on the fish until the hand closes", () => {
    expect(landLineOpacity(0)).toBeGreaterThan(0.5);
    expect(landLineOpacity(0.7)).toBeGreaterThan(0.5);
    expect(landLineOpacity(1)).toBeCloseTo(0);
    expect(landLineSag(0)).toBeLessThan(0.3);
    expect(landLineSag(1)).toBeLessThan(0.05);
    expect(landLineSag(0.5)).toBeLessThan(0.54);
    expect(landFlop(0.2)).toBeGreaterThan(1);
    expect(landFlop(LAND_SWING_SEC + 1.2)).toBeLessThan(landFlop(0.2));
    expect(landDrip(0, 0)).toBe(-1);
    expect(landDrip(0.3, 0)).toBeGreaterThan(0);
    expect(landDripFall(1)).toBeGreaterThan(landDripFall(0.5));
  });
});

describe("catch photo moment", () => {
  it("comes once the hand has the fish, not during the swing", () => {
    expect(PHOTO_AGE).toBeGreaterThan(LAND_SWING_SEC);
    expect(photoFrameAt(-0.2)).toBe(false);
    expect(photoFrameAt(LAND_SWING_SEC)).toBe(false);
    expect(photoFrameAt(PHOTO_AGE)).toBe(true);
    expect(photoFrameAt(PHOTO_AGE + 0.3)).toBe(true);
  });

  it("is skipped after a long stall rather than taken late", () => {
    expect(photoFrameAt(PHOTO_AGE + 2)).toBe(false);
  });
});
