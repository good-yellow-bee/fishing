import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  BANK_BOARDS,
  BANK_STAND_LIFT,
  BANK_STAND_PLANK,
  BANK_THICK,
  BANK_TOP,
  BANK_WALK_PLANK,
  type BankBoard,
} from "./bankWalk.ts";
import { LAKE_CENTER_Z } from "@stillwater/shared";
import { BASS_BEDS, bassSpot, straySpot } from "./bassBeds";
import { guardSpot, sunfishNests } from "./sunfishNestsModel";
import { guardHeight, nestSandGeometry } from "./SunfishNests.tsx";
import { addWaterRim, makeBedSurface, bankPlankMatrix, causticLight, pierPlankColor, pierPlankMatrix, placeBankPlanks, placeHills, placePierPlanks, placeSunGlints } from "./LakeWorld.tsx";
import { glitterOnWater } from "./water";
import { FAR_HILLS, hillColor } from "./farHills.ts";
import { PIER_BOARDS, PIER_THICK, PIER_TOP } from "./pierDeck.ts";

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

describe("sun glitter", () => {
  function glints(x: number, z: number) {
    const meshes = Array.from({ length: 3 }, () => new THREE.InstancedMesh(UNIT_BOX, undefined, 6));
    placeSunGlints(meshes, new THREE.Object3D(), { x, z }, [38, 34, -62], 1);
    return meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      return { centre: new THREE.Vector3().setFromMatrixPosition(matrix), axis: new THREE.Vector3().setFromMatrixColumn(matrix, 0) };
    }));
  }

  it("lays short flashes across a path that follows the eye towards the sun", () => {
    const eye = new THREE.Vector3(0, 0, 14);
    const sun = new THREE.Vector3(38, 0, -62).sub(eye).normalize();
    const before = glints(0, 14);
    const after = glints(0.04, 14);
    expect(before).toHaveLength(16);
    before.forEach(({ centre, axis }, i) => {
      expect(axis.length()).toBeGreaterThan(0);
      expect(Math.abs(axis.normalize().dot(sun))).toBeLessThan(0.2);
      expect(centre.clone().sub(eye).normalize().dot(sun)).toBeGreaterThan(0.98);
      const shift = centre.distanceTo(after[i]!.centre);
      expect(shift).toBeGreaterThan(0);
      expect(shift).toBeLessThan(0.06);
    });
  });

  it("shrinks the flashes out of sight before they reach land", () => {
    const edge = glints(9, 14);
    expect(edge.length).toBeLessThan(16);
    expect(edge.some(({ axis }) => axis.length() < 0.3)).toBe(true);
    for (const { centre } of edge) expect(glitterOnWater(centre.x, centre.z)).toBe(true);
    expect(glints(30, 14)).toHaveLength(0);
  });
});

describe("caustic light", () => {
  it("wraps in both directions as the two maps drift", () => {
    for (let i = 0; i < 128; i++) {
      const t = i / 128;
      expect(causticLight(t - 1, 0.25)).toBeCloseTo(causticLight(t, 0.25), 10);
      expect(causticLight(0.75, t + 1)).toBeCloseTo(causticLight(0.75, t), 10);
    }
  });

  it("bows a bright ridge away from the straight line between its ends", () => {
    const lightAt = (x: number, y: number) => causticLight(x / 128, y / 128);
    expect(lightAt(87, 33)).toBeGreaterThan(0.3);
    expect(lightAt(105, 33)).toBeGreaterThan(0.3);
    expect(lightAt(96, 28)).toBeGreaterThan(0.3);
    expect(lightAt(96, 33)).toBeLessThan(0.1);
  });

  it("keeps distinct glints without a bright net across the sand", () => {
    const tile = Array.from({ length: 128 * 128 }, (_, i) => causticLight((i % 128) / 128, Math.floor(i / 128) / 128));
    const highlights = tile.filter((value) => value > 0.4).length / tile.length;
    expect(highlights).toBeGreaterThan(0.005);
    expect(highlights).toBeLessThan(0.05);
    expect(Math.max(...tile)).toBeLessThan(0.7);
  });
});

function corners(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
  const position = geometry.getAttribute("position");
  return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix));
}

/** Corners of the per-board mesh that BankWalks drew before instancing. */
function previousCorners(board: BankBoard, index: number) {
  const stand = board.kind === "stand";
  const y = BANK_TOP - BANK_THICK / 2 + (stand ? BANK_STAND_LIFT : 0) + (index % 2) * 0.001;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(board.halfX * 2, BANK_THICK, board.halfZ * 2));
  mesh.position.set(board.x, y, board.z);
  mesh.rotation.set(0, board.yaw, 0);
  mesh.updateMatrixWorld();
  return corners(mesh.geometry, mesh.matrixWorld);
}

describe("bank plank instancing", () => {
  it("puts every board exactly where its own mesh used to be", () => {
    BANK_BOARDS.forEach((board, index) => {
      const before = previousCorners(board, index);
      const after = corners(UNIT_BOX, bankPlankMatrix(board, index));
      expect(after).toHaveLength(before.length);
      after.forEach((corner, i) => expect(corner.distanceTo(before[i]!)).toBeLessThan(1e-6));
    });
  });

  it("draws every board in one mesh, the stands' and the walks' each in their two colours, alternating board by board", () => {
    const mesh = new THREE.InstancedMesh(UNIT_BOX, undefined, BANK_BOARDS.length);
    placeBankPlanks(mesh);
    const colour = new THREE.Color();
    const hexes = BANK_BOARDS.map((_, index) => mesh.getColorAt(index, colour).getHex());
    const palette = (kind: string) => (kind === "stand" ? BANK_STAND_PLANK : BANK_WALK_PLANK).map((c) => new THREE.Color(c).getHex());
    BANK_BOARDS.forEach((board, index) => expect(palette(board.kind)).toContain(hexes[index]));
    for (let index = 1; index < BANK_BOARDS.length; index += 1) {
      if (BANK_BOARDS[index]!.kind === BANK_BOARDS[index - 1]!.kind) expect(hexes[index]).not.toBe(hexes[index - 1]);
    }
  });

  it("refits culling bounds around the placed planks", () => {
    const mesh = new THREE.InstancedMesh(UNIT_BOX, undefined, BANK_BOARDS.length);
    // A frame rendered before placement caches bounds around the identity matrices at the origin.
    mesh.computeBoundingSphere();
    placeBankPlanks(mesh);
    BANK_BOARDS.forEach((board, index) => {
      for (const corner of corners(UNIT_BOX, bankPlankMatrix(board, index))) {
        expect(mesh.boundingSphere!.distanceToPoint(corner)).toBeLessThan(1e-6);
        expect(mesh.boundingBox!.distanceToPoint(corner)).toBeLessThan(1e-6);
      }
    });
  });
});

describe("pier deck", () => {
  it("puts every pier board where its own mesh used to be", () => {
    PIER_BOARDS.forEach((board, index) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(board.halfX * 2, PIER_THICK, board.halfZ * 2));
      mesh.position.set(board.x, PIER_TOP - PIER_THICK / 2 + (index % 2) * 0.001, board.z);
      mesh.rotation.set(0, board.yaw, 0);
      mesh.updateMatrixWorld();
      const before = corners(mesh.geometry, mesh.matrixWorld);
      const after = corners(UNIT_BOX, pierPlankMatrix(index));
      after.forEach((corner, i) => expect(corner.distanceTo(before[i]!)).toBeLessThan(1e-6));
    });
  });

  it("colours the boards in their two alternating colours, soaked darker in rain and paled by frost", () => {
    const dry = [0, 1].map((i) => pierPlankColor(i, 1, 0));
    expect(dry[0]!.equals(dry[1]!)).toBe(false);
    expect(pierPlankColor(2, 1, 0).equals(dry[0]!)).toBe(true);
    expect(pierPlankColor(0, 0.7, 0).r).toBeLessThan(dry[0]!.r);
    expect(pierPlankColor(1, 1, 1).getHex()).toBe(pierPlankColor(0, 1, 1).getHex());
  });

  it("places every pier board in one mesh, coloured for the weather, with its bounds refitted", () => {
    const mesh = new THREE.InstancedMesh(UNIT_BOX, undefined, PIER_BOARDS.length);
    mesh.computeBoundingSphere();
    placePierPlanks(mesh, 0.7, 0.3);
    const colour = new THREE.Color();
    PIER_BOARDS.forEach((_, index) => {
      expect(mesh.getColorAt(index, colour).getHex()).toBe(pierPlankColor(index, 0.7, 0.3).getHex());
      for (const corner of corners(UNIT_BOX, pierPlankMatrix(index))) expect(mesh.boundingSphere!.distanceToPoint(corner)).toBeLessThan(1e-6);
    });
  });
});

describe("far hills", () => {
  it("places every hill in one mesh where its own mesh stood, in its colour for the hour, season and sky", () => {
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), undefined, FAR_HILLS.length);
    placeHills(mesh, "dusk", "winter", "clear");
    const at = new THREE.Matrix4();
    const colour = new THREE.Color();
    FAR_HILLS.forEach((hill, i) => {
      mesh.getMatrixAt(i, at);
      expect(new THREE.Vector3().setFromMatrixPosition(at).toArray().map((v) => +v.toFixed(5))).toEqual(hill.position);
      expect(new THREE.Vector3().setFromMatrixScale(at).toArray().map((v) => +v.toFixed(5))).toEqual(hill.scale);
      expect(mesh.getColorAt(i, colour).getHex()).toBe(new THREE.Color(hillColor(hill, "dusk", "winter", "clear")).getHex());
    });
  });
});

it("fits the sand and its soft rim to the lakebed under every sunfish and bass", () => {
  const bed = new THREE.Mesh(makeBedSurface());
  const nests = [...sunfishNests(), ...BASS_BEDS];
  const sand = new THREE.Mesh(nestSandGeometry(bed.geometry, nests));
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  for (const { x, z, radius } of nests) {
    for (const [dx, dy] of [[0, 0], [-0.9, 0], [0.9, 0], [0, -0.9], [0, 0.9]]) {
      ray.ray.origin.set(x + radius * dx, LAKE_CENTER_Z - z + radius * dy, 1);
      const hit = ray.intersectObject(sand)[0]!;
      expect(hit.point.z).toBeCloseTo(ray.intersectObject(bed)[0]!.point.z, 5);
      expect(hit.uv!.x).toBeCloseTo(0.5 + dx / 2, 5);
      expect(hit.uv!.y).toBeCloseTo(0.5 + dy / 2, 5);
    }
  }
});

it("keeps guards and visiting fish above the rendered bed across the dock shelf", () => {
  const bed = new THREE.Mesh(makeBedSurface());
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  for (const nest of [...sunfishNests(), ...BASS_BEDS]) {
    const height = guardHeight(bed.geometry, nest);
    const bass = BASS_BEDS.includes(nest);
    for (let t = 0; t < 12; t += 0.25) {
      const fish = bass ? [bassSpot(nest, t), straySpot(nest, t)] : [guardSpot(nest, t)];
      for (const spot of fish) {
        if (!spot) continue;
        ray.ray.origin.set(spot.x, LAKE_CENTER_Z - spot.z, 1);
        const floor = ray.intersectObject(bed)[0]!.point.z;
        expect(height(spot.x, spot.z) - floor).toBeCloseTo(0.18, 5);
      }
    }
  }
});

it("shades the moving hull on the lake surface without replacing its sky reflection", () => {
  const shader: THREE.ShaderLibShader = { ...THREE.ShaderLib.toon!, uniforms: {} };
  const worldToHull = new THREE.Matrix4();
  const rim = { value: new THREE.Color() };
  addWaterRim(shader, rim, worldToHull);
  expect(shader.uniforms.worldToHull?.value).toBe(worldToHull);
  expect(shader.uniforms.rimColor).toBe(rim);
  expect(shader.fragmentShader).toContain("mix(outgoingLight, rimColor");
  expect(shader.vertexShader).toContain("worldToHull * modelMatrix * vec4(transformed");
  expect(shader.fragmentShader).toContain("abs(hullXZ) - vec2(halfBeam");
  expect(shader.fragmentShader).toContain("length(max(edge, 0.0))");
  expect(shader.fragmentShader).toMatch(/outgoingLight \*= .*smoothstep\(0.0, [\d.]+, gap\);\s*#include <opaque_fragment>/);
});
