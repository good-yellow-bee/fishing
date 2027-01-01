import { DOCK_PLANKS, inLake } from "@stillwater/shared";
import * as THREE from "three";
import { describe, expect, it, onTestFinished } from "vitest";
import { paintedFishShapes } from "./ArticulatedFish";
import { MOORING } from "./boat";
import { pitchTurn } from "./bodyPitch";
import { fishBuild } from "./fishBuild";
import { landedScale } from "./fishSize";
import { onJoinedDeck } from "./pierDeck";
import { RELEASE_DROP_SEC, RELEASE_REACH, RELEASE_RING_SEC, releaseDrop, releaseEntry, releasePitch, releasePoint, releaseRing } from "./releaseMotion";
import { DOCK_POST_CAPS } from "./snowyDock";
import { waterHeight } from "./water";

const hand = { x: 1, y: 1.4, z: 4 };

describe("releasing a landed fish", () => {
  it.each([
    { x: -0.5, z: 5.8, maxDeckFrames: 0 },
    // Both central throws still touch the planks at 1.6 m. Track the remaining contact at 60 fps.
    { x: -0.2, z: 6.45, maxDeckFrames: 9 },
    { x: -0.5, z: 6.6, maxDeckFrames: 9 },
  ])("keeps a 17.7 lb carp off the posts and boat from ($x, $z)", ({ x, z, maxDeckFrames }) => {
    // Recorded hand offset and last fight position with the angler facing shore.
    const held = { x: x + 0.989827, y: 1.755869, z: z + 0.348427 };
    const entry = releaseEntry({ x: 0, z: 0 }, held, { x: -0.865264, z: 7.067786 });
    expect(inLake(entry.x, entry.z)).toBe(true);
    expect(Math.hypot(entry.x - held.x, entry.z - held.z)).toBeLessThanOrEqual(1.6 + 1e-9);
    const posts = DOCK_POST_CAPS.map(({ x, y, z, size }) =>
      new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, y / 2, z), new THREE.Vector3(size, y, size)),
    );
    const { minX, maxX, minZ, maxZ, top } = DOCK_PLANKS;
    const deck = new THREE.Box3(new THREE.Vector3(minX, top, minZ), new THREE.Vector3(maxX, top, maxZ));
    const boat = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(MOORING.x, 0.35, MOORING.z), new THREE.Vector3(2, 0.7, 2),
    );
    const build = fishBuild("carp");
    const shapes = paintedFishShapes(build, "white", "white");
    onTestFinished(() => Object.values(shapes).forEach((shape) => shape.dispose()));
    const body = shapes.front.getAttribute("position");
    const fish = new THREE.Object3D();
    fish.scale.set(build.width, build.depth, build.length).multiplyScalar(landedScale(17.7));
    const yaw = Math.atan2(entry.x - held.x, entry.z - held.z);
    const triangle = new THREE.Triangle();
    let deckFrames = 0;
    for (let frame = 0; frame < RELEASE_DROP_SEC * 60; frame++) {
      const age = frame / 60;
      const k = releaseDrop(age);
      releasePoint(fish.position, held, entry, waterHeight(entry.x, entry.z, 25.893333 + age), k);
      fish.rotation.set(pitchTurn(releasePitch(k)), yaw, 0, "YXZ");
      fish.updateMatrix();
      let touchesDeck = false;
      for (let i = 0; i < body.count; i += 3) {
        triangle.a.fromBufferAttribute(body, i).applyMatrix4(fish.matrix);
        triangle.b.fromBufferAttribute(body, i + 1).applyMatrix4(fish.matrix);
        triangle.c.fromBufferAttribute(body, i + 2).applyMatrix4(fish.matrix);
        if (posts.some((post) => post.intersectsTriangle(triangle))) throw new Error(`Carp hit post at frame ${frame}`);
        if (boat.intersectsTriangle(triangle)) throw new Error(`Carp hit boat envelope at frame ${frame}`);
        touchesDeck ||= deck.intersectsTriangle(triangle);
      }
      if (touchesDeck) deckFrames++;
    }
    expect(deckFrames).toBeLessThanOrEqual(maxDeckFrames);
    expect(entry.z).toBeLessThan(DOCK_PLANKS.minZ);
  });

  it.each([
    { obstacle: "moored boat", held: { x: 0.285, y: 1.756, z: 6.014 }, from: { x: 1.45, z: 6.36 } },
    { obstacle: "pier approach", held: { x: 0.932, y: 1.486, z: 9.524 }, from: { x: 1.1, z: 10.35 } },
    { obstacle: "stern", held: { x: 1.19, y: 1.756, z: 6.882 }, from: { x: 1.45, z: 6.36 } },
    { obstacle: "bend at the bank", held: { x: 0.306, y: 1.486, z: 11.348 }, from: { x: 1.15, z: 11.35 } },
    { obstacle: "outer edge of the bend", held: { x: 0.366, y: 1.485, z: 11.626 }, from: { x: -0.25, z: 11 } },
    { obstacle: "shore beyond the bend", held: { x: 0.944, y: 1.486, z: 11.621 }, from: { x: 5.085, z: 11.026 } },
  ])("returns a visible catch to water clear of the $obstacle", ({ held, from }) => {
    const entry = releaseEntry({ x: 0, z: 0 }, held, from);
    expect(Math.hypot(entry.x - held.x, entry.z - held.z)).toBeLessThanOrEqual(1.6 + 1e-9);
    expect(inLake(entry.x, entry.z)).toBe(true);
    expect(onJoinedDeck(entry.x, entry.z)).toBe(false);
    expect(Math.hypot(entry.x - MOORING.x, entry.z - MOORING.z)).toBeGreaterThan(1);
  });

  it("keeps the catch direction past the left paddle without dropping back onto the posts", () => {
    const held = { x: -0.186, y: 1.753, z: 6.801 };
    const entry = releaseEntry({ x: 0, z: 0 }, held, { x: -3.245, z: 7.874 });
    expect(entry.x).toBeLessThan(DOCK_PLANKS.minX - 1);
    expect(entry.z).toBeGreaterThan(held.z);
    expect(Math.hypot(entry.x - held.x, entry.z - held.z)).toBeLessThanOrEqual(1.6 + 1e-9);
    expect(inLake(entry.x, entry.z)).toBe(true);
  });

  it("lowers it toward where it came out, never farther than an arm's toss", () => {
    const near = releaseEntry({ x: 0, z: 0 }, hand, { x: 1.5, z: 3.5 });
    expect(near).toEqual({ x: 1.5, z: 3.5 });
    const far = releaseEntry({ x: 0, z: 0 }, hand, { x: 1, z: -10 });
    expect(far.x).toBeCloseTo(1);
    expect(far.z).toBeCloseTo(4 - RELEASE_REACH);
  });

  it("keeps the fish above hand height halfway across the pier but uses a low lob on open water", () => {
    const held = { x: 0.5, y: 1.756, z: 6.8 };
    const entry = releaseEntry({ x: 0, z: 0 }, held, { x: -0.865, z: 7.068 });
    expect(releasePoint({ ...held }, held, entry, 0, 0.5).y).toBeGreaterThan(held.y);
    expect(releasePoint({ ...hand }, hand, { x: 1, z: 2.4 }, 0, 0.5).y).toBeLessThan(hand.y);
  });

  it("starts in the hand, lobs up, and ends at the water nose down", () => {
    const entry = { x: 1, z: 2.4 };
    const at = (k: number) => releasePoint({ x: 0, y: 0, z: 0 }, hand, entry, 0.05, k);
    expect(at(0)).toEqual(hand);
    expect(at(0.25).y).toBeGreaterThan(hand.y);
    const end = at(1);
    expect(end.x).toBeCloseTo(1);
    expect(end.z).toBeCloseTo(2.4);
    expect(end.y).toBeCloseTo(0.05);
    expect(releasePitch(0)).toBeCloseTo(0);
    expect(releasePitch(1)).toBeLessThan(-1);
  });

  it("drops, then spreads one ring after it goes in", () => {
    expect(releaseDrop(-1)).toBe(-1);
    expect(releaseDrop(RELEASE_DROP_SEC / 2)).toBeCloseTo(0.5);
    expect(releaseDrop(RELEASE_DROP_SEC * 3)).toBe(1);
    expect(releaseRing(RELEASE_DROP_SEC / 2)).toBe(-1);
    expect(releaseRing(RELEASE_DROP_SEC + RELEASE_RING_SEC / 2)).toBeCloseTo(0.5);
    expect(releaseRing(RELEASE_DROP_SEC + RELEASE_RING_SEC)).toBe(-1);
  });
});
