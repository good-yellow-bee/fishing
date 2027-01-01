import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { DROPS_PER_PUDDLE, PUDDLE_SEGMENTS, PUDDLES, puddleRing } from "./rainPuddles";
import { useReducedMotion } from "./reducedMotion";

const WATER = "#62788a";
const RING = "#d6e4ea";
const WATER_Y = 0.02;
const RING_COUNT = PUDDLES.length * DROPS_PER_PUDDLE;

/** Rain puddles on the grass by the shack, with raindrop rings spreading on them; `light` dims them at night. */
export function Puddles({ light }: { light: number }) {
  const still = useReducedMotion();
  const rings = useRef<THREE.InstancedMesh>(null);
  const scratch = useMemo(() => new THREE.Object3D(), []);
  const pool = useMemo(() => new THREE.CircleGeometry(1, PUDDLE_SEGMENTS), []);
  const ring = useMemo(() => {
    const geometry = new THREE.RingGeometry(0.75, 1, 16);
    const colors = new THREE.InstancedBufferAttribute(new Float32Array(RING_COUNT * 4).fill(1), 4);
    geometry.setAttribute("color", colors.setUsage(THREE.DynamicDrawUsage));
    return geometry;
  }, []);
  const water = useMemo(() => new THREE.MeshBasicMaterial({ color: WATER, transparent: true, opacity: 0.62, depthWrite: false }), []);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: RING, vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }), []);
  useEffect(() => {
    water.color.set(WATER).multiplyScalar(0.4 + 0.6 * light);
    ringMat.color.set(RING).multiplyScalar(light);
  }, [light, water, ringMat]);
  useEffect(
    () => () => {
      [pool, ring, water, ringMat].forEach((item) => item.dispose());
    },
    [pool, ring, water, ringMat],
  );
  useFrame(({ clock }) => {
    const mesh = rings.current;
    if (!mesh) return;
    if (still) {
      mesh.count = 0;
      return;
    }
    const t = clock.elapsedTime;
    const colors = ring.getAttribute("color");
    let slot = 0;
    for (let p = 0; p < PUDDLES.length; p += 1) {
      for (let i = 0; i < DROPS_PER_PUDDLE; i += 1) {
        const drop = puddleRing(p, i, t);
        if (drop.age < 0) continue;
        scratch.position.set(drop.x, WATER_Y, drop.z);
        scratch.rotation.set(-Math.PI / 2, 0, 0);
        scratch.scale.setScalar(drop.radius);
        scratch.updateMatrix();
        colors.setW(slot, 1 - THREE.MathUtils.smoothstep(drop.age, 0.6, 1));
        mesh.setMatrixAt(slot++, scratch.matrix);
      }
    }
    mesh.count = slot;
    mesh.instanceMatrix.needsUpdate = true;
    colors.needsUpdate = true;
  });
  return (
    <group name="puddles">
      {PUDDLES.map((puddle, i) => (
        <mesh key={i} geometry={pool} material={water} position={[puddle.x, WATER_Y, puddle.z]} rotation={[-Math.PI / 2, 0, puddle.yaw]} scale={[puddle.rx, puddle.rz, 1]} renderOrder={3} />
      ))}
      <instancedMesh ref={rings} args={[ring, ringMat, RING_COUNT]} frustumCulled={false} renderOrder={4} />
    </group>
  );
}
