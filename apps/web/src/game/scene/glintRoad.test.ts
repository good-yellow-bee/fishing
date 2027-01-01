import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ANCHOR, MOORING } from "./boat";
import { MOON_ROAD_FAR, MOON_ROAD_NEAR, roadBands } from "./glintRoad";
import { MOON_ROAD_BANDS, MOON_ROAD_GLINTS } from "./moonDisc";
import { followMoonEye, placeMoonGlints } from "./MoonRoad";
import { glitterDirection, glitterOnWater, waterHeight } from "./water";

const MOON: [number, number, number] = [-28, 30, -50];

function moonPath() {
  const meshSize = MOON_ROAD_GLINTS / MOON_ROAD_BANDS;
  const geometry = new THREE.PlaneGeometry();
  const meshes = Array.from({ length: MOON_ROAD_BANDS }, () => new THREE.InstancedMesh(geometry, undefined, meshSize));
  const helper = new THREE.Object3D();
  return (x: number, z: number, hull = MOORING) => {
    placeMoonGlints(meshes, helper, { x, z }, MOON, 1, hull);
    return meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      return { position: new THREE.Vector3().setFromMatrixPosition(matrix), scale: matrix.getMaxScaleOnAxis() };
    }));
  };
}

describe("light roads on the water", () => {
  it("run from wherever the eye stands toward the disc", () => {
    const path = moonPath();
    const dock = path(0.45, 13.7).map((g) => g.position);
    const east = path(18, 0).map((g) => g.position);
    expect(east[0]!.x).toBeGreaterThan(dock[0]!.x + 10);
    expect(east.at(-1)!.x).toBeLessThan(east[0]!.x);
    expect(east.at(-1)!.z).toBeLessThan(east[0]!.z);
    const dists = dock.map(({ x, z }) => Math.hypot(x - 0.45, z - 13.7));
    expect(Math.min(...dists)).toBeGreaterThanOrEqual(MOON_ROAD_NEAR);
    expect(Math.max(...dists)).toBeLessThan(MOON_ROAD_FAR + 1);
  });

  it("follows every small camera step over a 1.6 m traverse", () => {
    const path = moonPath();
    let previous = path(-2, 16);
    for (let i = 1; i <= 40; i++) {
      const current = path(-2 + 0.04 * i, 16);
      expect(current).toHaveLength(MOON_ROAD_GLINTS);
      const shifts = current.map((p, j) => p.position.distanceTo(previous[j]!.position));
      expect(Math.min(...shifts)).toBeGreaterThan(0);
      expect(Math.max(...shifts)).toBeLessThan(0.06);
      previous = current;
    }
  });

  it("shelters the water beside the hull and restores the glints when the boat leaves", () => {
    const path = moonPath();
    const moored = path(7.65, 18.75);
    const away = path(7.65, 18.75, ANCHOR);
    const distance = (p: THREE.Vector3) => Math.hypot(p.x - MOORING.x, p.z - MOORING.z);
    expect(away.some(({ position }) => distance(position) < 1)).toBe(true);
    expect(moored.every(({ position }) => distance(position) >= 1)).toBe(true);
    const near = moored.find(({ position }) => distance(position) < 1.5)!;
    const far = moored.find(({ position }) => distance(position) > 3)!;
    expect(near.scale).toBeLessThan(away.find(({ position }) => position.equals(near.position))!.scale);
    expect(away).toContainEqual(far);
  });

  it("tracks fast orbits and zooms without waiting for the road to catch up", () => {
    const camera = new THREE.PerspectiveCamera();
    const eye = new THREE.Vector3();
    for (let frame = 0; frame <= 75; frame++) {
      const angle = frame * 0.042;
      const radius = frame < 60 ? 15 : 8;
      camera.position.set(radius * Math.sin(angle), 4, radius * Math.cos(angle));
      camera.lookAt(0, 0, 0);
      followMoonEye(eye, camera, 1 / 60, 0, 0);
      expect(eye).toEqual(camera.position);
    }
  });

  it("starts at the current eye when the moon appears during a collision", () => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 16.4;
    const eye = new THREE.Vector3();
    expect(followMoonEye(eye, camera, 1 / 60, 1.6, null)).toBe(1.6);
    expect(eye).toEqual(camera.position);
  });

  it("smooths only the camera pull-in at the same speed at 30 and 60 fps", () => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 16.4;
    const eye = new THREE.Vector3(0, 0, 18);
    let pull = 0;
    for (let frame = 0; frame < 36; frame++) {
      const before = eye.z;
      pull = followMoonEye(eye, camera, 1 / 60, 1.6, pull);
      expect(Math.abs(eye.z - before)).toBeLessThan(0.1);
      if (frame === 1) expect(pull).toBeCloseTo(followMoonEye(new THREE.Vector3(), camera, 1 / 30, 1.6, 0));
    }
    expect(eye.z).toBeCloseTo(camera.position.z);
  });

  it("rides the waves and shrinks glints out of sight before reaching land", () => {
    const path = moonPath();
    const edge = path(-10, 14);
    expect(edge.length).toBeGreaterThan(0);
    expect(edge.length).toBeLessThan(MOON_ROAD_GLINTS);
    expect(edge.some(({ scale }) => scale > 0 && scale < 0.1)).toBe(true);
    for (const { position: { x, y, z } } of edge) {
      expect(glitterOnWater(x, z)).toBe(true);
      expect(y).toBeCloseTo(waterHeight(x, z, 1) + 0.07);
    }
    expect(path(-30, 14)).toHaveLength(0);
  });

  it("aim the sun's glitter from the eye, not the middle of the lake", () => {
    const west = glitterDirection([38, 34, -62], { x: -20, z: -2 });
    const middle = glitterDirection([38, 34, -62]);
    expect(west.x).toBeGreaterThan(middle.x);
  });

  it("split glints into bands without losing any", () => {
    const glints = [0, 1, 2, 0, 1].map((band) => ({ band }));
    const bands = roadBands(glints, 3);
    expect(bands.map((b) => b.length)).toEqual([2, 2, 1]);
  });
});
