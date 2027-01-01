import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { boat, boatPathPoint } from "./boat";
import { makeStreakTexture } from "./glintStreak";
import { MOON_ROAD_BANDS, MOON_ROAD_GLINTS, MOON_GLINTS } from "./moonDisc";
import { GLINT_ORDER, moonCameraPull, roadBands } from "./glintRoad";
import { useReducedMotion } from "./reducedMotion";
import { glitterDirection, waterHeightWithShoreWeight, waterShoreWeight } from "./water";

type Vec3 = [number, number, number];
type Eye = { x: number; z: number };

// Approximate mean water transmission for glints drawn above the surface.
const MOON_TRANSMISSION = 0.2;
const GLINT_COLOR = "#e6eefb";

const MOON_BANDS = roadBands(MOON_GLINTS, MOON_ROAD_BANDS);

export function followMoonEye(eye: THREE.Vector3, camera: THREE.Camera, delta: number, pull: number, previous: number | null) {
  previous ??= pull;
  const step = 3 * delta;
  const eased = previous + THREE.MathUtils.clamp(pull - previous, -step, step);
  eye.set(0, 0, pull - eased).applyQuaternion(camera.quaternion).add(camera.position);
  return eased;
}

export function placeMoonGlints(meshes: (THREE.InstancedMesh | null)[], helper: THREE.Object3D, eye: Eye, discPos: Vec3, t: number, hull: Eye) {
  const dir = glitterDirection(discPos, eye);
  const across = Math.atan2(-dir.z, dir.x) + Math.PI / 2;
  for (let i = 0; i < MOON_BANDS.length; i++) {
    const mesh = meshes[i];
    if (!mesh) continue;
    mesh.count = 0;
    for (const { dist, side, scale, tilt } of MOON_BANDS[i]!) {
      const x = eye.x + dir.x * dist - dir.z * side;
      const z = eye.z + dir.z * dist + dir.x * side;
      const shore = waterShoreWeight(x, z);
      const clearOfHull = THREE.MathUtils.smoothstep(Math.hypot(x - hull.x, z - hull.z), 1, 2.4);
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

/** A broken silver road of glints from the dock toward the moon, brighter the fuller it is (`strength` 0..1). */
export function MoonRoad({ discPos, strength }: { discPos: Vec3; strength: number }) {
  const still = useReducedMotion();
  const geometry = useMemo(() => new THREE.PlaneGeometry(1.8, 0.32), []);
  // Each glint a feathered streak rather than a hard-edged bar.
  const fade = useMemo(makeStreakTexture, []);
  const materials = useMemo(
    () =>
      Array.from(
        { length: MOON_ROAD_BANDS },
        () =>
          new THREE.MeshBasicMaterial({
            color: GLINT_COLOR,
            map: fade,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          }),
      ),
    [fade],
  );
  const eye = useMemo(() => new THREE.Vector3(), []);
  const easedPull = useRef<number | null>(null);
  const helper = useMemo(() => new THREE.Object3D(), []);
  const meshes = useRef<Array<THREE.InstancedMesh | null>>([]);
  useEffect(
    () => () => {
      geometry.dispose();
      fade.dispose();
      materials.forEach((material) => material.dispose());
    },
    [geometry, fade, materials],
  );
  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const pull = moonCameraPull.get(state.camera) ?? 0;
    easedPull.current = followMoonEye(eye, state.camera, delta, pull, easedPull.current);
    placeMoonGlints(meshes.current, helper, eye, discPos, t, boatPathPoint(boat.u));
    materials.forEach((material, i) => {
      // The bands twinkle out of step, so the road sparkles; held steady for reduced motion.
      const twinkle = still ? 0.6 : Math.sin(t * (1.1 + i * 0.4) + i * 2.3) * 0.5 + 0.5;
      material.opacity = (0.3 + twinkle * 0.55) * strength * MOON_TRANSMISSION;
    });
  });
  return materials.map((material, i) => (
    <instancedMesh
      key={i}
      renderOrder={GLINT_ORDER}
      args={[geometry, material, Math.ceil(MOON_ROAD_GLINTS / MOON_ROAD_BANDS)]}
      frustumCulled={false}
      ref={(mesh) => {
        meshes.current[i] = mesh;
      }}
    />
  ));
}
