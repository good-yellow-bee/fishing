import { inLake } from "@stillwater/shared";
import { describe, expect, it } from "vitest";
import { CLEAR_MARGIN, CLEAR_MIN, clearDistance, easePull, treeShape, type HillShape, type Vec3Like } from "./cameraClear";
import { CAMERA_HILLS, CAMERA_TREES } from "./LakeWorld";

const HILL: HillShape = { center: [0, 1.4, -20], radii: [10, 6, 5] };
const oak = treeShape([2, 0, 17], 3.2);
const angler = { x: 0, y: 1.4, z: 0 };

function smoothStep(from: Vec3Like, to: Vec3Like, pull: number, previous = from): number {
  const free = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  const clear = clearDistance(from, to, [], [oak], pull, 1 / 60, previous);
  const next = easePull(pull, free - clear, 1 / 60, free);
  expect(Math.abs(next - pull)).toBeLessThanOrEqual(0.15);
  return next;
}

describe("camera clearance", () => {
  it("leaves the camera alone when the line stays well clear of obstacles", () => {
    const camera = { x: 0, y: 6, z: 10 };
    expect(clearDistance(angler, camera, [HILL], [treeShape([8, 0, 0], 4)])).toBeCloseTo(Math.hypot(4.6, 10));
  });

  it("pulls in short of a hill between the angler and the camera", () => {
    // The hill's near face is at z = -15 along this flat line.
    const camera = { x: 0, y: 1.4, z: -22 };
    expect(clearDistance(angler, camera, [HILL], [])).toBeCloseTo(15 - CLEAR_MARGIN, 3);
  });

  it("pulls in short of a tree trunk, and not for one beside the line", () => {
    const tree = treeShape([0, 0, 8], 4);
    const camera = { x: 0, y: 3, z: 12 };
    const clear = clearDistance(angler, camera, [], [tree]);
    expect(clear).toBeLessThan(8 - tree.radius);
    expect(clear).toBeGreaterThan(8 - tree.radius - CLEAR_MARGIN - 0.2);
    expect(clearDistance(angler, { x: 6, y: 3, z: 12 }, [], [tree])).toBeCloseTo(Math.hypot(6, 1.6, 12));
  });

  it("looks over a tree whose crown stays below the line", () => {
    const low = treeShape([0, 0, 6], 1);
    const camera = { x: 0, y: 9, z: 10 };
    expect(clearDistance(angler, camera, [], [low])).toBeCloseTo(Math.hypot(7.6, 10));
  });

  it("never pulls closer than the minimum", () => {
    const tree = treeShape([0, 0, 2.2], 4);
    expect(clearDistance(angler, { x: 0, y: 3, z: 9 }, [], [tree])).toBe(CLEAR_MIN);
  });

  it.each([7.32, 15])("approaches the dock oak gradually at %s m", (free) => {
    const scale = free / Math.hypot(0.45, 2.4, 6.9);
    let pull = 0;
    for (let i = -85; i <= 30; i++) {
      const from = { x: 0.1 + i * 0.022, y: 1.08, z: 11.19 };
      const to = { x: from.x + 0.45 * scale, y: from.y + 2.4 * scale, z: from.z + 6.9 * scale };
      pull = smoothStep(from, to, pull);
    }
    expect(free - pull).toBeLessThan(5.4);
  });

  it.each([
    { x: -3, z: 16, dx: 0.06, dz: 0, tilt: 0.33 },
    { x: 1.5, z: 10, dx: 0, dz: 0.065, tilt: 0.7 },
  ])("prepares for the oak while moving by ($dx, $dz) each frame", ({ x, z, dx, dz, tilt }) => {
    const free = 7.32;
    let pull = 0;
    for (let i = 0; i < 75; i++) {
      const from = { x: x + i * dx, y: 1.08, z: z + i * dz };
      const previous = { x: from.x - dx, y: from.y, z: from.z - dz };
      const to = { x: from.x, y: from.y + free * Math.sin(tilt), z: from.z + free * Math.cos(tilt) };
      pull = smoothStep(from, to, pull, previous);
    }
    expect(pull).toBeGreaterThan(3);
  });

  it("limits anticipation at long zoom but stops short of an actual hit immediately", () => {
    const from = { x: 0.2, y: 1.08, z: 11.19 };
    const to = { x: 1.1, y: 5.88, z: 24.99 };
    const pull = Math.hypot(0.9, 4.8, 13.8) - clearDistance(from, to, [], [oak], 0, 1 / 60);
    expect(pull).toBeGreaterThan(0);
    expect(pull).toBeLessThanOrEqual(0.15);
    const across = { ...to, x: 4.5 };
    expect(clearDistance(from, across, [], [oak], 0, 1 / 60)).toBeLessThan(5.5);
  });

  it("approaches the front of the crown when tilting down at long zoom", () => {
    const from = { x: 1.5, y: 1.08, z: 11.19 };
    let pull = 0;
    for (let i = 800; i >= 550; i--) {
      const tilt = i / 1000;
      const to = { x: from.x + 0.9, y: from.y + 13.8 * Math.sin(tilt), z: from.z + 13.8 * Math.cos(tilt) };
      pull = smoothStep(from, to, pull);
    }
    expect(pull).toBeGreaterThan(7);
  });

  it("does not jump as a tree beside the angler passes behind the sightline", () => {
    const from = { x: 0.8, y: 1.08, z: 17 };
    const clear = (x: number) => clearDistance(from, { x, y: 3.48, z: 23.9 }, [], [oak]);
    expect(Math.abs(clear(0.799) - clear(0.801))).toBeLessThan(0.15);
  });

  it.each([0.48, 0.52])("allows a horizontal margin under the crown at polar angle %s", (angle) => {
    const free = 7.32;
    const reach = free * Math.sin(angle);
    let pull = 0;
    for (let i = 0; i <= 115; i++) {
      const from = { x: 0, y: 1.05, z: 6.8 + i * 0.08 };
      const previous = { ...from, z: from.z - 0.08 };
      const to = { x: reach * Math.sin(0.7), y: from.y + free * Math.cos(angle), z: from.z + reach * Math.cos(0.7) };
      pull = smoothStep(from, to, pull, previous);
    }
    expect(pull).toBeGreaterThan(4);
  });

  it("ignores a tree beyond a steeply tilted camera while walking", () => {
    const from = { x: 2, y: 1.05, z: 11.5 };
    const to = { x: 2, y: from.y + 7.32 * Math.cos(0.48), z: from.z + 7.32 * Math.sin(0.48) };
    const previous = { ...from, z: from.z - 0.075 };
    expect(clearDistance(from, to, [], [oak], 0, 1 / 60, previous)).toBeCloseTo(7.32);
  });

  it("ignores a tree already enclosing the target", () => {
    expect(clearDistance({ x: 2, y: 1, z: 16.5 }, { x: 2, y: 3, z: 23 }, [], [oak])).toBeCloseTo(Math.hypot(2, 6.5));
  });

  it("does not carry a deep pull past the minimum when zooming in", () => {
    expect(easePull(5.7, 0, 1 / 60, 3.4)).toBeCloseTo(3.4 - CLEAR_MIN);
  });

  it("limits the first step back out of a deep obstruction", () => {
    expect(5.7 - easePull(5.7, 0, 1 / 60, 7.3)).toBeLessThanOrEqual(0.15);
  });

  it("pulls in at once and eases back out", () => {
    expect(easePull(0, 3, 1 / 60, 7.3)).toBe(3);
    const out = easePull(3, 0, 1 / 60, 7.3);
    expect(out).toBeLessThan(3);
    expect(out).toBeGreaterThan(2.8);
    let pull = 3;
    for (let i = 0; i < 180; i++) pull = easePull(pull, 0, 1 / 60, 7.3);
    expect(pull).toBeLessThan(0.01);
  });

  it("knows the lake's hills and shore trees, all on land", () => {
    expect(CAMERA_HILLS).toHaveLength(3);
    expect(CAMERA_TREES.length).toBeGreaterThan(30);
    for (const tree of CAMERA_TREES) expect(inLake(tree.x, tree.z)).toBe(false);
  });
});
