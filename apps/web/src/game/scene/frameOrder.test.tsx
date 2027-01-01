// @vitest-environment jsdom
import { act, Suspense, use } from "react";
import { advance, createRoot, extend, useFrame, type ReconcilerRoot } from "@react-three/fiber";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DockRain } from "./DockRain";
import { dockDrop } from "./dockWet";
import { LakeRain } from "./LakeRain";
import { makeBedSurface, SunGlitter } from "./LakeWorld.tsx";
import { MoonRoad } from "./MoonRoad";
import { Puddles } from "./Puddles";
import { puddleRing } from "./rainPuddles";
import { RAIN_FALL_SEC, RAIN_RIPPLE_SEC } from "./skyWeather";
import { SunfishNests } from "./SunfishNests.tsx";

vi.mock("./glintStreak", () => ({ makeStreakTexture: () => new THREE.Texture() }));

// Builds the scene graph without WebGL; nothing is ever drawn.
const gl = { render() {}, setPixelRatio() {}, setSize() {} };

let root: ReconcilerRoot<HTMLCanvasElement> | null = null;

/** Mirrors Scene: the angler suspends on its model, then writes rodTip each frame for the line to start from. */
async function lineStarts(anglerFirst: boolean) {
  const rodTip = new THREE.Vector3();
  const starts: number[] = [];
  let loadModel = () => {};
  const model = new Promise<void>((resolve) => {
    loadModel = resolve;
  });
  function Angler() {
    use(model);
    useFrame(() => {
      rodTip.x += 1;
    });
    return null;
  }
  function Line() {
    useFrame(() => {
      starts.push(rodTip.x);
    });
    return null;
  }

  root = createRoot(document.createElement("canvas"));
  await root.configure({ gl, frameloop: "never", size: { width: 1, height: 1, top: 0, left: 0 } });
  const scene = anglerFirst ? [<Angler key="angler" />, <Line key="line" />] : [<Line key="line" />, <Angler key="angler" />];
  await act(async () => {
    root?.render(<Suspense fallback={null}>{scene}</Suspense>);
  });
  await act(async () => {
    loadModel();
    await model;
  });
  advance(16);
  advance(32);
  return starts;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Scene frame order", () => {
  it("fades a puddle ring as its slot changes and keeps it level with the water", async () => {
    extend({ Group: THREE.Group, Mesh: THREE.Mesh, InstancedMesh: THREE.InstancedMesh });
    root = createRoot(document.createElement("canvas"));
    await root.configure({ gl, frameloop: "never", size: { width: 1, height: 1, top: 0, left: 0 } });
    const store = root.render(<Puddles light={1} />);
    await act(async () => {});
    const { scene, advance } = store.getState();
    const group = scene.getObjectByName("puddles");
    const rings = group?.children.find((child) => child instanceof THREE.InstancedMesh);
    const pool = group?.children[3];
    if (!rings || !pool) throw new Error("Missing puddle or rings");
    expect(rings.material.transparent).toBe(true);
    const color = rings.geometry.getAttribute("color");
    const matrix = new THREE.Matrix4();
    const opacity = (frame: number, slot: number) => {
      advance(frame / 60);
      const drop = puddleRing(3, 1, frame / 60);
      expect(slot).toBeLessThan(rings.count);
      rings.getMatrixAt(slot, matrix);
      expect(matrix.elements[12]).toBeCloseTo(drop.x);
      expect(matrix.elements[14]).toBeCloseTo(drop.z);
      expect(matrix.elements[13]).toBeCloseTo(pool.position.y);
      expect(matrix.elements[0]).toBeCloseTo(drop.radius);
      return rings.material.opacity * (rings.material.vertexColors ? color.getW(slot) : 1);
    };
    expect(opacity(1027, 3)).toBeCloseTo(0.55);
    const version = color.version;
    expect(opacity(1035, 2)).toBeCloseTo(0.266);
    expect(opacity(1042, 2)).toBeLessThan(0.001);
    expect(color).toBeInstanceOf(THREE.InstancedBufferAttribute);
    expect(color.itemSize).toBe(4);
    expect(color.version).toBeGreaterThan(version);
  });

  it("keeps each dock splash's fade with its position as active drops change slots", async () => {
    extend({ Mesh: THREE.Mesh, InstancedMesh: THREE.InstancedMesh });
    root = createRoot(document.createElement("canvas"));
    await root.configure({ gl, frameloop: "never", size: { width: 1, height: 1, top: 0, left: 0 } });
    const store = root.render(<DockRain light={1} />);
    await act(async () => {});
    const { scene, advance } = store.getState();
    const rings = scene.children.find((child) => child instanceof THREE.InstancedMesh);
    if (!rings) throw new Error("Missing dock splashes");
    const color = rings.geometry.getAttribute("color");
    const matrix = new THREE.Matrix4();
    const splash = (frame: number, index: number, slot: number) => {
      advance(frame / 60);
      const drop = dockDrop(index, frame / 60);
      expect(slot).toBeLessThan(rings.count);
      rings.getMatrixAt(slot, matrix);
      expect(matrix.elements[12]).toBeCloseTo(drop.x);
      expect(matrix.elements[14]).toBeCloseTo(drop.z);
      return rings.material.opacity * (rings.material.vertexColors ? color.getW(slot) : 1);
    };
    expect(splash(215, 6, 2)).toBeCloseTo(0.5);
    expect(splash(220, 6, 3)).toBeCloseTo(0.25);
    const version = color.version;
    expect(splash(223, 6, 1)).toBeLessThan(0.03);
    expect(splash(224, 6, 2)).toBeLessThan(0.001);
    expect(splash(225, 8, 2)).toBeGreaterThan(0.4);
    expect(color.version).toBeGreaterThan(version);
    expect(color).toBeInstanceOf(THREE.InstancedBufferAttribute);
    expect(color.itemSize).toBe(4);
  });

  it("fades the first rain ring before it disappears and restores it on the next splash", async () => {
    extend({ Group: THREE.Group, InstancedMesh: THREE.InstancedMesh });
    root = createRoot(document.createElement("canvas"));
    await root.configure({ gl, frameloop: "never", size: { width: 1, height: 1, top: 0, left: 0 } });
    const store = root.render(<LakeRain light={1} />);
    await act(async () => {});
    const { scene, advance } = store.getState();
    const rings = scene.getObjectByName("lake-rain")?.children.find(
      (child) => child instanceof THREE.InstancedMesh && child.geometry instanceof THREE.RingGeometry,
    );
    if (!(rings instanceof THREE.InstancedMesh)) throw new Error("Missing rain rings");
    const color = rings.geometry.getAttribute("color");
    const opacity = (open: number, cycle = 0) => {
      advance(cycle * (RAIN_FALL_SEC + RAIN_RIPPLE_SEC) + RAIN_FALL_SEC + open * RAIN_RIPPLE_SEC);
      return rings.material.opacity * (rings.material.vertexColors ? color.getW(0) : 1);
    };
    expect(opacity(0.1)).toBeCloseTo(0.32);
    expect(opacity(0.6)).toBeCloseTo(0.32);
    const version = color.version;
    expect(opacity(0.8)).toBeCloseTo(0.16);
    expect(color.version).toBeGreaterThan(version);
    expect(opacity(0.99)).toBeLessThan(0.001);
    expect(opacity(0.1, 1)).toBeCloseTo(0.32);
    expect(color).toBeInstanceOf(THREE.InstancedBufferAttribute);
    expect([color.getX(0), color.getY(0), color.getZ(0)]).toEqual([1, 1, 1]);
  });

  it("draws sunlight and moonlight over the nest sand and guards with depth testing", async () => {
    const { Group, Mesh, InstancedMesh } = THREE;
    extend({ Group, Mesh, InstancedMesh });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    root = createRoot(document.createElement("canvas"));
    await root.configure({ gl, frameloop: "never", size: { width: 1, height: 1, top: 0, left: 0 } });
    const store = root.render(
      <>
        <SunfishNests bed={makeBedSurface()} bass={false} />
        <SunGlitter discPos={[38, 34, -62]} />
        <MoonRoad discPos={[-28, 30, -50]} strength={1} />
      </>,
    );
    await act(async () => {});
    const { scene } = store.getState();
    const sand = scene.getObjectByName("sunfish-nests")!;
    const guards = scene.getObjectByName("nest-guards")!;
    expect(sand.renderOrder).toBeLessThan(guards.renderOrder);
    for (const layer of [sand, guards]) {
      expect(layer).toMatchObject({ material: { transparent: true, depthWrite: false } });
    }
    const glints = scene.children.filter((child) => child instanceof THREE.InstancedMesh);
    expect(glints).toHaveLength(6);
    for (const glint of glints) {
      expect(glint.renderOrder).toBeGreaterThan(guards.renderOrder);
      expect(glint.material).toMatchObject({ transparent: true, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false });
    }
  });

  it("starts the line at this frame's rod tip when the angler mounts first, even after suspending", async () => {
    expect(await lineStarts(true)).toEqual([1, 2]);
  });

  it("leaves the line a frame behind the rod tip when the line mounts first", async () => {
    expect(await lineStarts(false)).toEqual([0, 1]);
  });
});
