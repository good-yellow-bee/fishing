// @vitest-environment jsdom
import { act, Suspense, use, useLayoutEffect } from "react";
import { advance, createRoot, extend, useFrame, useThree, type ReconcilerRoot } from "@react-three/fiber";
import { fishById } from "@stillwater/shared";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FightSim } from "../fight";
import { boat, boatPathPoint, MOORING, rowOut, ROW_SECONDS, stepBoat } from "./boat";
import { DockRain } from "./DockRain";
import { dockDrop } from "./dockWet";
import { fightView } from "./fightMotion";
import { fishBuild } from "./fishBuild";
import { CameraRig, CaughtFish, FightMotion, FitFov, LineAndBobber, resetFishingScene, type SimRef, WaterAim } from "./FishingWorld";
import { landedScale } from "./fishSize";
import { moonCameraPull } from "./glintRoad";
import { LakeRain } from "./LakeRain";
import { addWaterRim, makeBedSurface, PlayerBoat, SunGlitter } from "./LakeWorld.tsx";
import { landView } from "./landMotion";
import { MoonRoad } from "./MoonRoad";
import { anglerPose } from "./pose";
import { Puddles } from "./Puddles";
import { puddleRing } from "./rainPuddles";
import { RAIN_FALL_SEC, RAIN_RIPPLE_SEC } from "./skyWeather";
import { SunfishNests } from "./SunfishNests.tsx";
import type { ScenePhase } from "./types";

vi.mock("./glintStreak", () => ({ makeStreakTexture: () => new THREE.Texture() }));
vi.mock("./loadGltf", () => ({ useGLTF: Object.assign(() => ({ scene: new THREE.Group() }), { preload() {} }) }));

// Builds the scene graph without WebGL; nothing is ever drawn.
const gl = { domElement: document.createElement("canvas"), render() {}, setPixelRatio() {}, setSize() {} };
const { Group, Mesh, RingGeometry, CircleGeometry, MeshBasicMaterial, MeshToonMaterial } = THREE;
extend({ Group, Mesh, RingGeometry, CircleGeometry, MeshBasicMaterial, MeshToonMaterial });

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
  gl.domElement.remove();
  resetFishingScene();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Scene frame order", () => {
  async function renderScene(element: React.ReactNode, width = 1, height = 1) {
    root = createRoot(document.createElement("canvas"));
    await root.configure({ gl, frameloop: "never", size: { width, height, top: 0, left: 0 } });
    const store = root.render(element);
    await act(async () => {});
    return store.getState();
  }

  it("publishes the first aim for Space and skips further raycasts while still", async () => {
    const wrap = document.createElement("div");
    wrap.className = "scene-wrap";
    wrap.append(gl.domElement);
    const aim = { live: new THREE.Vector3(), overWater: false };
    const ray = vi.spyOn(THREE.Raycaster.prototype, "setFromCamera");
    function FirstFrame() {
      const { camera, advance } = useThree();
      useLayoutEffect(() => {
        camera.position.set(0, 4, 12);
        camera.lookAt(0, 0, 3);
        camera.updateMatrixWorld();
        advance(0);
      }, [camera, advance]);
      return null;
    }
    const { advance } = await renderScene(
      <>
        <WaterAim phase="idle" aim={aim} level={1} powerRef={{ current: 0 }} accuracy={0} />
        <FirstFrame />
      </>,
      1024, 640,
    );
    expect(aim.overWater).toBe(true);
    expect(wrap.dataset).toMatchObject({ aim: `${aim.live.x.toFixed(3)},${aim.live.z.toFixed(3)}`, spot: "dock", cast: "ok" });
    advance(1 / 60);
    advance(2 / 60);
    expect(ray).toHaveBeenCalledTimes(1);
  });

  it("shifts phone framing right as the angler steps right with the camera pushed in by the oak", async () => {
    const { camera, advance } = await renderScene(
      <>
        <CameraRig phase="idle" sim={{ current: null }} />
        <FitFov phase="idle" />
      </>,
      375, 812,
    );
    camera.position.set(2.5, 3.8, 19.8);
    anglerPose.x = 0.5;
    advance(1 / 60);
    expect(moonCameraPull.get(camera)).toBeGreaterThan(0);
    expect(camera.view?.offsetX).toBeGreaterThan(0);
  });

  it("clears the last fight at hookset and lifts the line with a catch hidden beside the dock", async () => {
    Object.assign(anglerPose, { x: -0.5, z: 8.15, yaw: THREE.MathUtils.degToRad(100) });
    const fight: FightSim = { line: 1, tension: 0.2, surge: 0, stamina: 1, runSide: 1 };
    const sim: SimRef = { current: fight };
    const fishing = (phase: ScenePhase) => (
      <>
        <FightMotion phase={phase} sim={sim} ambush={false} light={false} lift={false} run={false} boatSwing={0} upright />
        <CameraRig phase={phase} sim={sim} />
        <LineAndBobber phase={phase} sim={sim} level={1} hour="day" sky="clear" species={null} weight={1}
          powerRef={{ current: 0.35 }} nibble={false} rodTip={new THREE.Vector3(0, 2, 7)}
          aim={{ overWater: false, live: new THREE.Vector3() }} lookAt={new THREE.Vector3()} />
      </>
    );
    const { scene, advance } = await renderScene(fishing("hookset"));
    advance(0);
    fightView.localX = 0.9;
    await act(async () => { root?.render(fishing("fight")); });
    advance(0.02);
    expect(fightView.localX).toBe(0);
    advance(0.14);
    expect(landView.hiddenAtDock).toBe(false);
    fight.line = 0;
    advance(0.19);
    expect(landView.hiddenAtDock).toBe(true);
    sim.current = null;
    await act(async () => { root?.render(fishing("result")); });
    for (let i = 1; i <= 10; i++) advance(0.19 + i * 0.05);
    expect(landView.active).toBe(true);
    const line = scene.children.find((child) => child instanceof THREE.Line);
    if (!line) throw new Error("Missing fishing line");
    expect(line.visible).toBe(true);
    const positions = line.geometry.getAttribute("position");
    expect(positions.getY(line.geometry.drawRange.count - 1)).toBeGreaterThan(0);
  });

  it("turns the released carp nose down during the descent", async () => {
    const carp = fishById("carp")!;
    const scale = landedScale(8.6);
    Object.assign(landView, { active: true, swing: 1, age: 3 });
    const { scene, advance } = await renderScene(
      <CaughtFish phase="result" released color={carp.color} accent={carp.accent} build={fishBuild(carp.id)} scale={scale} />,
      390, 844,
    );
    const fish = scene.children.find((child) => child.scale.x === scale);
    if (!fish) throw new Error("Missing landed carp");
    for (let frame = 0; frame <= 36; frame++) advance(frame / 60);
    expect(fish.visible).toBe(true);
    expect(fish.getWorldDirection(new THREE.Vector3()).y).toBeLessThan(0);
  });

  it("restores moon glints at the mooring when the boat leaves", async () => {
    extend({ InstancedMesh: THREE.InstancedMesh });
    const { camera, scene, advance } = await renderScene(<MoonRoad discPos={[-28, 30, -50]} strength={1} />);
    camera.position.set(7.65, 4, 18.75);
    const matrix = new THREE.Matrix4();
    const atMooring = () => scene.children.some((mesh) => {
      if (!(mesh instanceof THREE.InstancedMesh)) return false;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        if (Math.hypot(matrix.elements[12] - MOORING.x, matrix.elements[14] - MOORING.z) < 1) return true;
      }
      return false;
    });
    advance(0);
    expect(atMooring()).toBe(false);
    rowOut();
    stepBoat(ROW_SECONDS);
    advance(1 / 60);
    expect(atMooring()).toBe(true);
  });

  it("updates the water shader's world-to-hull transform as the boat moves and turns", async () => {
    extend({ Group: THREE.Group, InstancedMesh: THREE.InstancedMesh });
    const shader: THREE.ShaderLibShader = { ...THREE.ShaderLib.toon!, uniforms: {} };
    const worldToHull = new THREE.Matrix4();
    addWaterRim(shader, { value: new THREE.Color() }, worldToHull);
    const { scene, advance } = await renderScene(<PlayerBoat worldToHull={worldToHull} fill={null} />);
    const hull = scene.children.find((child) => child instanceof THREE.Group);
    if (!hull) throw new Error("Missing boat");
    const bow = new THREE.Vector3(0, 0, 1);
    rowOut();
    for (const dt of [0, ROW_SECONDS / 2]) {
      stepBoat(dt);
      const pose = boatPathPoint(boat.u);
      boat.yaw = pose.yaw;
      advance(1 + dt);
      expect(hull.position.x).toBeCloseTo(pose.x);
      const worldBow = hull.localToWorld(bow.clone());
      expect(worldBow.applyMatrix4(shader.uniforms.worldToHull.value).distanceTo(bow)).toBeLessThan(1e-6);
    }
  });

  it("fades a puddle ring as its slot changes and keeps it level with the water", async () => {
    extend({ Group: THREE.Group, Mesh: THREE.Mesh, InstancedMesh: THREE.InstancedMesh });
    const { scene, advance } = await renderScene(<Puddles light={1} />);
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
    const { scene, advance } = await renderScene(<DockRain light={1} />);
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
    const { scene, advance } = await renderScene(<LakeRain light={1} />);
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
    const { scene } = await renderScene(
      <>
        <SunfishNests bed={makeBedSurface()} bass={false} />
        <SunGlitter discPos={[38, 34, -62]} />
        <MoonRoad discPos={[-28, 30, -50]} strength={1} />
      </>,
    );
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
