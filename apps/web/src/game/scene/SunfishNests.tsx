import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { LAKE_CENTER_Z } from "@stillwater/shared";
import { mergeParts } from "./mergeParts";
import { BASS_BEDS, STRAY_FAR, bassSpot, straySpot } from "./bassBeds";
import { guardSpot, sunfishNests, type Nest } from "./sunfishNestsModel";
import { useReducedMotion } from "./reducedMotion";
import { toonRamp } from "./toon";
import { bedHeight } from "./water";

/** Fanned-clean sand, paler than the bed round it. */
const NEST_SAND = "#e4d6a8";
/** How high the guard hovers over its bed, in metres. */
const GUARD_HOVER = 0.18;
/** A bass's length and girth against a sunfish's. */
const BASS_SIZE = new THREE.Vector3(1.7, 1.7, 2.6);

/** A bed: pale clean sand in the middle, a raised rim of darker sand, fading out into the bed. */
function nestTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const bed = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    bed.addColorStop(0, "rgba(255,255,255,0.95)");
    bed.addColorStop(0.62, "rgba(255,255,255,0.8)");
    bed.addColorStop(0.78, "rgba(120,104,70,0.55)");
    bed.addColorStop(1, "rgba(120,104,70,0)");
    ctx.fillStyle = bed;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(canvas);
}

/** Project onto the bed's triangles before the lake is pitched from XY into XZ. */
export function nestSandGeometry(bed: THREE.BufferGeometry, nests: readonly Nest[]) {
  const surface = new THREE.Mesh(bed, []);
  const depth = -2 * bedHeight(0, LAKE_CENTER_Z);
  return mergeParts(nests.map(({ x, z, radius }) => ({
    geometry: new DecalGeometry(surface, new THREE.Vector3(x, LAKE_CENTER_Z - z, 0), undefined, new THREE.Vector3(2 * radius, 2 * radius, depth)),
  })));
}

/** Cache nearby bed triangles for guards and visiting sunfish. */
export function guardHeight(bed: THREE.BufferGeometry, nest: Nest) {
  const index = bed.getIndex();
  if (!index) throw new Error("Expected an indexed lakebed");
  const positions = bed.getAttribute("position");
  const reach = nest.radius * STRAY_FAR;
  const localY = LAKE_CENTER_Z - nest.z;
  const faces: THREE.Triangle[] = [];
  const face = new THREE.Triangle();
  for (let i = 0; i < index.count; i += 3) {
    face.setFromAttributeAndIndices(positions, index.getX(i), index.getX(i + 1), index.getX(i + 2));
    const { a, b, c } = face;
    if (Math.max(a.x, b.x, c.x) < nest.x - reach || Math.min(a.x, b.x, c.x) > nest.x + reach) continue;
    if (Math.max(a.y, b.y, c.y) < localY - reach || Math.min(a.y, b.y, c.y) > localY + reach) continue;
    faces.push(face.clone());
  }

  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  const hit = new THREE.Vector3();
  return (x: number, z: number) => {
    ray.origin.set(x, LAKE_CENTER_Z - z, 0);
    for (const { a, b, c } of faces) {
      if (ray.intersectTriangle(a, b, c, false, hit)) return hit.z + GUARD_HOVER;
    }
    throw new Error("Fish outside its lakebed patch");
  };
}

/**
 * Sunfish nests in the shallows either side of the dock in late spring and summer: pale round beds
 * fanned in the sand, each with its guard hovering over it (sunfishNestsModel.ts). In spring (`bass`) the
 * bass guard their wider beds among them too, facing off the sunfish that stray near (bassBeds.ts).
 * Two draws in all.
 */
export function SunfishNests({ bed, bass }: { bed: THREE.BufferGeometry; bass: boolean }) {
  const still = useReducedMotion();
  const sunfish = useMemo(sunfishNests, []);
  const nests = useMemo(() => (bass ? [...sunfish, ...BASS_BEDS] : sunfish), [bass, sunfish]);
  const heights = useMemo(() => nests.map((nest) => guardHeight(bed, nest)), [bed, nests]);
  const bassBeds = bass ? BASS_BEDS : [];
  const fishCount = sunfish.length + bassBeds.length * 2;
  const guards = useRef<THREE.InstancedMesh>(null);
  const bedShape = useMemo(() => nestSandGeometry(bed, nests), [bed, nests]);
  const guardShape = useMemo(() => new THREE.SphereGeometry(1, 8, 6).scale(0.05, 0.03, 0.09), []);
  const texture = useMemo(nestTexture, []);
  const bedMaterial = useMemo(() => new THREE.MeshToonMaterial({
    color: NEST_SAND, map: texture, gradientMap: toonRamp(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }), [texture]);
  const guardMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: "#13261f", transparent: true, opacity: 0.75, depthWrite: false }), []);
  const scratch = useMemo(() => new THREE.Object3D(), []);
  useEffect(
    () => () => {
      for (const thing of [guardShape, texture, bedMaterial, guardMaterial]) thing.dispose();
    },
    [guardShape, texture, bedMaterial, guardMaterial],
  );
  useEffect(() => () => bedShape.dispose(), [bedShape]);
  useFrame(({ clock }) => {
    const mesh = guards.current;
    if (!mesh) return;
    const place = (i: number, fish: { x: number; z: number; yaw: number }, size: THREE.Vector3 | number, nestIndex = i) => {
      scratch.position.set(fish.x, heights[nestIndex]!(fish.x, fish.z), fish.z);
      scratch.rotation.set(0, fish.yaw, 0);
      if (typeof size === "number") scratch.scale.setScalar(size);
      else scratch.scale.copy(size);
      scratch.updateMatrix();
      mesh.setMatrixAt(i, scratch.matrix);
    };
    const time = clock.elapsedTime;
    sunfish.forEach((nest, i) => place(i, guardSpot(nest, time, still), 1));
    bassBeds.forEach((bed, b) => {
      const i = sunfish.length + b * 2;
      const nestIndex = sunfish.length + b;
      place(i, bassSpot(bed, time, still), BASS_SIZE, nestIndex);
      const stray = straySpot(bed, time, still);
      place(i + 1, stray ?? { x: bed.x, z: bed.z, yaw: 0 }, stray?.size ?? 0, nestIndex);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      {/* Keep the sand after the water but before the guards, even when the camera turns. */}
      <mesh renderOrder={0.5} name="sunfish-nests" geometry={bedShape} material={bedMaterial} rotation={[-Math.PI / 2, 0, 0]} />
      <instancedMesh ref={guards} renderOrder={1} position={[0, 0, -LAKE_CENTER_Z]} name="nest-guards" args={[guardShape, guardMaterial, fishCount]} frustumCulled={false} />
    </group>
  );
}
