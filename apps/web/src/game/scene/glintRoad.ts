import * as THREE from "three";
import { glitterDirection, waterHeightWithShoreWeight, waterShoreWeight } from "./water";

type Glint = { dist: number; side: number; scale: number; tilt: number };
type Point = { x: number; z: number };

/** Surface glints follow nest sand and guards, before the bite rings. */
export const GLINT_ORDER = 1.5;

/** The sun's glitter runs this far out from the eye, in meters, toward the sun. */
export const SUN_ROAD_NEAR = 8;
export const SUN_ROAD_FAR = 24;
/** The moon's road starts just past the angler's feet at the dock (the eye stands back of them) and runs up the lake. */
export const MOON_ROAD_NEAR = 7;
export const MOON_ROAD_FAR = 28;

/** Collision pull-in from each camera's free orbit, in meters, read by the moon road and phone framing. */
export const moonCameraPull = new WeakMap<THREE.Camera, number>();

export function placeGlints(
  bands: readonly (readonly Glint[])[],
  meshes: readonly (THREE.InstancedMesh | null)[],
  helper: THREE.Object3D,
  eye: Point,
  discPos: readonly [number, number, number],
  t: number,
  hull?: Point,
) {
  const dir = glitterDirection(discPos, eye);
  const across = Math.atan2(-dir.z, dir.x) + Math.PI / 2;
  for (let i = 0; i < bands.length; i++) {
    const mesh = meshes[i];
    if (!mesh) continue;
    mesh.count = 0;
    for (const { dist, side, scale, tilt } of bands[i]!) {
      const x = eye.x + dir.x * dist - dir.z * side;
      const z = eye.z + dir.z * dist + dir.x * side;
      const shore = waterShoreWeight(x, z);
      const clearOfHull = hull ? THREE.MathUtils.smoothstep(Math.hypot(x - hull.x, z - hull.z), 1, 2.4) : 1;
      const size = scale * THREE.MathUtils.smoothstep(shore, 0.5, 0.9) * clearOfHull;
      if (size === 0) continue;
      helper.position.set(x, waterHeightWithShoreWeight(x, z, t, shore) + 0.07, z);
      helper.rotation.set(-Math.PI / 2, 0, across + tilt);
      helper.scale.setScalar(size);
      helper.updateMatrix();
      mesh.setMatrixAt(mesh.count++, helper.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Splits glints into their shimmer bands, one instanced mesh each. */
export function roadBands<T extends { band: number }>(glints: readonly T[], bands: number) {
  return Array.from({ length: bands }, (_, band) => glints.filter((glint) => glint.band === band));
}
