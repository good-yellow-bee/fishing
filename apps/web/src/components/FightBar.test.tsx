// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FISH } from "@stillwater/shared";
import type { FightPerformance, FightSim } from "../game/fight";
import { updateSettings } from "../game/settings";
import { FightBar } from "./FightBar";

const perch = FISH.find((fish) => fish.id === "perch")!;
const trout = FISH.find((fish) => fish.id === "rainbow-trout")!;
const whitefish = FISH.find((fish) => fish.id === "lake-whitefish")!;
let root: Root | null = null;
let container: HTMLDivElement | null = null;
let frames: FrameRequestCallback[] = [];

let sim: { current: FightSim } = { current: { line: 1, tension: 0.3, surge: 0, stamina: 1, runSide: 1 } };

function mount(performance: FightPerformance | null, underpowered = false, species = perch, best: number | null = null, note: string | null = null, cleanRun = 0, strongLift = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  sim = { current: { line: 1, tension: 0.3, surge: 0, stamina: 1, runSide: 1 } };
  const record = { current: performance };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<FightBar fight={{ species, weight: 0.8, underpowered, strongLift }} sim={sim} performance={record} best={best} note={note} cleanRun={cleanRun} />));
  return record;
}

function frame() {
  const next = frames;
  frames = [];
  act(() => next.forEach((callback) => callback(0)));
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  frames = [];
  vi.unstubAllGlobals();
});

describe("FightBar across the top of the lake", () => {
  it("only replaces the header in a fight on a tablet or larger screen", () => {
    const css = readFileSync(`${import.meta.dirname}/../index.css`, "utf8");
    const wide = css.split("@media (min-width: 768px) and (min-height: 501px) {")[1]?.split("\n}")[0];
    expect(wide).toMatch(/\.scene-wrap\[data-phase="fight"\] \.fight-bar \{[^}]*top:/);
    expect(wide).toMatch(/\.hud:has\(\+ \.scene-wrap\[data-phase="fight"\]\) \.hud-stats \{[^}]*position: absolute/);
    expect(wide).toContain(".hud-stats > :not(.hud-link)");
    expect(wide).toMatch(/\.fight-best[^{}]*\{[^}]*clip: rect\(0 0 0 0\)/);
    expect(wide).not.toMatch(/\.fight-best[^{}]*\{[^}]*display: none/);
    expect(wide).toContain(".fight-drag:not([data-snap-risk]) .fight-drag-line");
    expect(wide).toMatch(/html\[data-text-size\] \.fight-bar \.fight-drag-line[^{}]*\{[^}]*clip: rect\(0 0 0 0\)/);
    expect(wide).toMatch(/\.fight-risk \{[^}]*display: inline/);
    expect(wide).toMatch(/\.scene-wrap\[data-phase="fight"\] \.walkthrough-skip \{[^}]*position: static/);
    expect(wide).toMatch(/:is\(\.walkthrough, \.fight-controls, \.fight-note\) \{[^}]*position: fixed/);
  });

  it.each([
    ["Reeds", { water: "weeds" }],
    ["Lily pads", { water: "weeds", pads: true }],
    ["Inlet", { water: "current" }],
    ["Point", { water: "rocks" }],
    ["Light line", { line: "light" }],
    ["Foam lane", { foam: true }],
    ["Rock edge", { water: "rocks", edge: true }],
    ["Duckweed", { weedBall: true }],
    ["Far rock", { water: "boat", farRock: true }],
    ["Sunken log", { water: "log" }],
    ["Soft mouth", { species: whitefish }],
  ] as const)("keeps the %s warning visible on compact bars", (name, conditions) => {
    mount(null);
    const fight = { species: trout, weight: 2, underpowered: false, ...conditions };
    act(() => root!.render(<FightBar fight={fight} sim={sim} performance={{ current: null }} />));
    expect(container!.querySelector(".fight-risk")?.textContent).toContain(`${name}:`);
  });

  it("keeps cover, wind, light hook and fraying warnings apart from habits and the hookset note", () => {
    mount(null);
    sim.current.frayed = true;
    const species = FISH.find((fish) => fish.id === "smallmouth-bass")!;
    act(() => root!.render(<FightBar fight={{ species, weight: 2, underpowered: false, water: "pilings", windy: "strong", lightHook: true }} sim={sim} performance={{ current: null }} note="Hooked light" />));
    const warnings = [...container!.querySelectorAll(".fight-risk")].map((line) => line.textContent);
    expect(warnings).toEqual(expect.arrayContaining([expect.stringMatching(/piling/), expect.stringMatching(/Strong wind/), expect.stringMatching(/Hooked light:/), "line frayed"]));
    expect(container!.querySelector(".fight-habit.fight-risk")).toBeNull();
    expect(container!.querySelector('.fight-risk[role="status"]')?.textContent).toBe("line frayed");
  });
});

describe("FightBar hookset note", () => {
  it("shows the hookset's message at the top of the card", () => {
    mount(null, false, perch, null, "Hooked solid in 0.31 s! It's worn from spawning, so it tires sooner.");
    expect(container!.querySelector(".fight-note")?.textContent).toBe("Hooked solid in 0.31 s! It's worn from spawning, so it tires sooner.");
  });

  it("shows nothing without a note, or when the fish is too heavy for the line", () => {
    mount(null);
    expect(container!.querySelector(".fight-note")).toBeNull();
    act(() => root?.unmount());
    container?.remove();
    mount(null, true, perch, null, "This fish is too heavy for your line.");
    expect(container!.querySelector(".fight-note")).toBeNull();
    expect(container!.querySelector(".warn")?.textContent).toBe("This fish is too heavy for your line.");
  });
});

describe("FightBar controls", () => {
  it("keeps the reel and let-go controls on the card while the fish runs", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    frame();
    const controls = container!.querySelector(".fight-controls")!.textContent;
    expect(controls).toMatch(/hold click \/ space to reel/i);
    expect(controls).toMatch(/hold the screen to reel/i);
    expect(controls).toMatch(/let go when the fish is about to run or tension goes red/i);

    sim.current.surge = 1;
    frame();
    expect(container!.querySelector(".fight-status")!.textContent).toMatch(/^let go now/i);

    sim.current.surge = 2;
    frame();
    expect(container!.querySelector(".fight-status")!.textContent).toMatch(/^let go/i);
    expect(container!.querySelector(".fight-controls")!.textContent).toBe(controls);
  });
});

describe("FightBar personal best", () => {
  it("says when the fish on the line is heavier than the field log's best", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, perch, 0.6);
    expect(container!.querySelector(".fight-best")!.textContent).toBe("Heavier than your best (0.6 lb)");
  });

  it("stays quiet for a lighter fish and before the first of its kind", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, perch, 1.2);
    expect(container!.querySelector(".fight-best")).toBeNull();
    act(() => root?.unmount());
    container?.remove();
    mount({ peakTension: 0.3, maxLine: 1 });
    expect(container!.querySelector(".fight-best")).toBeNull();
  });
});

describe("FightBar clean-fight chip", () => {
  it("shows the bonus while the fight is clean and strikes it once tension goes red", () => {
    const record = mount({ peakTension: 0.3, maxLine: 1 });
    frame();
    const chip = container!.querySelector(".fight-clean")!;
    expect(chip.textContent).toMatch(/clean fight/i);
    expect(chip.classList.contains("lost")).toBe(false);
    record.current = { peakTension: 0.85, maxLine: 1 };
    frame();
    expect(chip.textContent).toMatch(/lost/i);
    expect(chip.classList.contains("lost")).toBe(true);
  });

  it("says a third clean fight in a row earns more, until the bonus is lost", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, perch, null, null, 1);
    frame();
    expect(container!.querySelector(".fight-clean")!.textContent).toBe("Clean fight · 1.5× points");
    act(() => root!.unmount());
    container!.remove();
    const again = mount({ peakTension: 0.3, maxLine: 1 }, false, perch, null, null, 2);
    frame();
    const chip = container!.querySelector(".fight-clean")!;
    expect(chip.textContent).toBe("Clean fight · 1.5× points · 3 in a row: 1.2× more");
    again.current = { peakTension: 0.85, maxLine: 1 };
    frame();
    expect(chip.textContent).toBe("Clean bonus lost");
  });

  it("strikes the bonus when the fish nearly runs out the line", () => {
    mount({ peakTension: 0.4, maxLine: 1.21 });
    frame();
    expect(container!.querySelector(".fight-clean")!.classList.contains("lost")).toBe(true);
  });

  it("marks the fight's highest tension on the bar, red once it reached the red", () => {
    const record = mount({ peakTension: 0.3, maxLine: 1 });
    frame();
    const peak = container!.querySelector<HTMLElement>(".peak")!;
    expect(peak.hidden).toBe(false);
    expect(peak.style.left).toBe("30%");
    expect(peak.dataset.zone).toBe("easy");
    record.current = { peakTension: 0.86, maxLine: 1 };
    frame();
    expect(parseFloat(peak.style.left)).toBeCloseTo(86);
    expect(peak.dataset.zone).toBe("red");
  });

  it("shows no chip for a fish too heavy to fight", () => {
    mount(null, true);
    frame();
    expect(container!.querySelector(".fight-clean")).toBeNull();
  });
});

describe("FightBar for screen readers", () => {
  it("reports tension and line as meters and speaks each new call once", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    sim.current.tension = 0.62;
    sim.current.line = 0.25;
    frame();
    const meters = [...container!.querySelectorAll('[role="meter"]')];
    expect(meters.map((meter) => document.getElementById(meter.getAttribute("aria-labelledby")!)?.firstChild?.textContent)).toEqual(["Tension", "Line in"]);
    expect(meters.map((meter) => meter.getAttribute("aria-valuenow"))).toEqual(["62", "75"]);
    for (const selector of [".fight-zone", ".fight-stamina", ".fight-short"]) {
      expect(container!.querySelector(selector)?.getAttribute("aria-hidden")).toBe("true");
    }
    const calls = container!.querySelectorAll('.fight-status[role="status"][aria-live="assertive"]');
    expect(calls).toHaveLength(1);
    const status = calls[0]!;
    const said = status.textContent;
    const observer = new MutationObserver(() => {});
    observer.observe(status, { childList: true, characterData: true, subtree: true });
    frame();
    expect(observer.takeRecords()).toHaveLength(0);
    sim.current.surge = 2;
    frame();
    frame();
    expect(observer.takeRecords()).toHaveLength(1);
    expect(status.textContent).not.toBe(said);
    observer.disconnect();
  });

  it("says how much fight the fish has left beside the line bar and in the line meter", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const word = () => container!.querySelector(".fight-stamina")!;
    expect(word().textContent).toBe("Fish fresh");
    sim.current.stamina = 0.4;
    frame();
    expect(word().textContent).toBe("Fish tiring");
    expect(word().getAttribute("data-stamina")).toBe("tiring");
    const line = container!.querySelectorAll('[role="meter"]')[1]!;
    expect(line.getAttribute("aria-valuetext")).toMatch(/Fish tiring$/);
    sim.current.stamina = 0.1;
    frame();
    expect(word().textContent).toBe("Fish played out");
  });

  it("warns once the fish takes a third of the way to escaping, and stripes the line bar from the right", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const word = () => container!.querySelector<HTMLElement>(".fight-short")!;
    const overrun = () => container!.querySelector<HTMLElement>(".overrun")!.style.width;
    const line = () => container!.querySelectorAll('[role="meter"]')[1]!.getAttribute("aria-valuetext");
    sim.current.line = 1.05;
    frame();
    expect(word().hidden).toBe(true);
    expect(parseFloat(overrun())).toBeCloseTo(20);
    expect(line()).not.toMatch(/running out/i);
    sim.current.line = 1.15;
    frame();
    expect(word().hidden).toBe(false);
    expect(word().textContent).toBe("Running out of line!");
    expect(word().getAttribute("aria-hidden")).toBe("true");
    expect(container!.querySelector<HTMLElement>(".fight-stamina")!.hidden).toBe(true);
    expect(line()).toMatch(/Running out of line!$/);
    sim.current.line = 0.6;
    frame();
    expect(word().hidden).toBe(true);
    expect(container!.querySelector<HTMLElement>(".fight-stamina")!.hidden).toBe(false);
    expect(overrun()).toBe("0%");
  });

  it("tells the angler to reel a played-out fish in while it is calm", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.stamina = 0.1;
    frame();
    expect(status()).toBe("It's played out — reel it in!");
    sim.current.surge = 1;
    frame();
    expect(status()).not.toBe("It's played out — reel it in!");
  });

  it("calls a second wind as the fish gathers itself and runs, but a leap's own warning first", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.secondWind = true;
    frame();
    expect(status()).toBe("Second wind — it's gathering itself!");
    sim.current.surge = 1;
    frame();
    expect(status()).toBe("Let go now — it found a second wind!");
    sim.current.surge = 2;
    frame();
    expect(status()).toBe("Let it run — a second wind, it'll tire again!");
    sim.current.surge = 1;
    sim.current.jump = true;
    frame();
    expect(status()).not.toMatch(/second wind/i);
  });

  it("tells the angler to pump a sulking fish off the bottom", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.sulk = true;
    frame();
    expect(status()).toBe("It's sulking on the bottom — ease off, then pump!");
    sim.current.sulk = false;
    frame();
    expect(status()).not.toMatch(/sulking/);
  });

  it("says what the reeds and the inlet do to a fight, and nothing on open water", () => {
    const water = (w?: "weeds" | "current" | "deep" | "rocks" | "boat" | "pilings" | "log") => {
      act(() => root!.render(<FightBar fight={{ species: perch, weight: 0.8, underpowered: false, water: w }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
      // The perch's own habit line is not about the water.
      return [...container!.querySelectorAll(".fight-water")].map((line) => line.textContent ?? "").find((line) => !line.startsWith("Quitter:")) ?? null;
    };
    mount({ peakTension: 0.3, maxLine: 1 });
    expect(water()).toBeNull();
    expect(water("weeds")).toMatch(/weeds/);
    expect(water("current")).toMatch(/current takes line/);
    expect(water("deep")).toMatch(/dive/);
    expect(water("rocks")).toMatch(/rocks/);
    // A perch can't be turned, so the log goes unmentioned for it, as the pilings do.
    expect(water("log")).toBeNull();
    act(() => root!.render(<FightBar fight={{ species: perch, weight: 0.8, underpowered: false, line: "light" }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent)).toContain("Light line: it snaps sooner, so keep out of the red");
    // Heavy line says it pulls a fish out of cover only where a turnable fish can go in.
    const heavyLine = (species: typeof perch, w?: "weeds" | "pilings" | "log" | "deep") => {
      act(() => root!.render(<FightBar fight={{ species, weight: 2, underpowered: false, line: "heavy", water: w }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
      return [...container!.querySelectorAll(".fight-water")].map((line) => line.textContent ?? "").find((line) => line.startsWith("Heavy line"));
    };
    expect(heavyLine(trout, "weeds")).toBe("Heavy line: it holds more strain before it snaps, and pulls the fish out of the weeds in half the time");
    expect(heavyLine(trout, "pilings")).toBe("Heavy line: it holds more strain before it snaps, and a wrapped line comes free in half the time");
    expect(heavyLine(trout, "log")).toBe("Heavy line: it holds more strain before it snaps, and a wrapped line comes free in half the time");
    expect(heavyLine(trout, "deep")).toBe("Heavy line: it holds more strain before it snaps");
    expect(heavyLine(perch, "weeds")).toBe("Heavy line: it holds more strain before it snaps");
    // Its drag line says a heavy drag holds a tiring fish out of cover, only where a turnable fish can go in.
    const dragLine = (species: typeof perch, w?: "weeds" | "pilings" | "log" | "deep") => {
      heavyLine(species, w);
      return container!.querySelector(".fight-drag-line")?.textContent;
    };
    expect(dragLine(trout, "weeds")).toBe("On heavy line set it heavy: it holds a tiring fish out of cover");
    expect(dragLine(trout, "log")).toBe("On heavy line set it heavy: it holds a tiring fish out of cover");
    expect(dragLine(trout, "deep")).toBe("Light lets a run go easy; heavy holds it short");
    expect(dragLine(perch, "pilings")).toBe("Light lets a run go easy; heavy holds it short");
    // Light line warns of the weed stems only for a turnable fish fought where they fray it.
    const lightLine = (species: typeof perch, weedFrays: boolean) => {
      act(() => root!.render(<FightBar fight={{ species, weight: 2, underpowered: false, line: "light", water: "weeds", weedFrays }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
      return [...container!.querySelectorAll(".fight-water")].map((line) => line.textContent ?? "").find((line) => line.startsWith("Light line"));
    };
    expect(lightLine(trout, true)).toBe("Light line: it snaps sooner, and the weed stems fray it if the fish goes in, so turn every run");
    expect(lightLine(trout, false)).toBe("Light line: it snaps sooner, so keep out of the red");
    expect(lightLine(perch, true)).toBe("Light line: it snaps sooner, so keep out of the red");
    // A wire leader is named only when a swallowing fish has its teeth on it.
    act(() => root!.render(<FightBar fight={{ species: FISH.find((fish) => fish.id === "pike")!, weight: 4, underpowered: false, line: "wire", wired: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent)).toContain("Wire leader: its teeth can't fray the line");
    act(() => root!.render(<FightBar fight={{ species: FISH.find((fish) => fish.id === "pike")!, weight: 4, underpowered: false, line: "wire" }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent).some((line) => line?.startsWith("Wire"))).toBe(false);
    act(() => root!.render(<FightBar fight={{ species: trout, weight: 2, underpowered: false, rising: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent)).toContain("Risen to the hatch: it is at the top already, so its first run is a leap — bow");
    act(() => root!.render(<FightBar fight={{ species: perch, weight: 0.8, underpowered: false, rising: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent).some((line) => line?.startsWith("Risen"))).toBe(false);
    act(() => root!.render(<FightBar fight={{ species: perch, weight: 0.8, underpowered: false, weedBall: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent)).toContain("Duckweed: a ball of weed on the line slows the reel till its first run strips it off");
    act(() => root!.render(<FightBar fight={{ species: trout, weight: 2, underpowered: false, water: "boat", farRock: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent)).toContain("Far rock: turn every run; reeling while it drags round the rock frays the line");
    act(() => root!.render(<FightBar fight={{ species: trout, weight: 2, underpowered: false, water: "log" }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent)).toContain("Sunken log: turn every run, or it wraps the line round the log and frays it");
    expect(water("boat")).toMatch(/swings to follow a run/);
    act(() => root!.render(<FightBar fight={{ species: perch, weight: 0.8, underpowered: false, water: "boat", windy: "strong" }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect([...container!.querySelectorAll(".fight-water")].map((line) => line.textContent)).toContain("Boat: the strong wind holds the hull back on its anchor line, so it follows a run less and runs take more line");
    // A dock perch can't be turned, so the pilings go unmentioned for it.
    expect(water("pilings")).toBeNull();
  });

  it("names the lily pads, not the reeds, for a fish hooked tight to the pads", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    act(() => root!.render(<FightBar fight={{ species: FISH.find((f) => f.id === "largemouth-bass")!, weight: 2, underpowered: false, water: "weeds", pads: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    const lines = [...container!.querySelectorAll(".fight-water")].map((line) => line.textContent);
    expect(lines).toContain("Lily pads: turn every run, or it dives into the pad stems");
    expect(lines).not.toContain("Reeds: turn every run, or it goes into the weeds");
  });

  it("warns of the dock's pilings for a fish whose runs can be turned", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    act(() => root!.render(<FightBar fight={{ species: FISH.find((f) => f.id === "lake-whitefish")!, weight: 2, underpowered: false, water: "pilings" }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect(container!.querySelector(".fight-water")?.textContent).toBe("Dock: turn every run, or it wraps the line round a piling and frays it");
  });

  it("calls a rainbow trout's tail-walk while it dances", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 2;
    sim.current.jump = true;
    sim.current.tailWalk = true;
    frame();
    expect(status()).toBe("BOW — it's tail-walking across the top!");
    sim.current.tailWalk = false;
    frame();
    expect(status()).toBe("BOW — it's jumping!");
  });

  it("tells the angler a run is heading downstream", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 2;
    sim.current.downstream = true;
    frame();
    expect(status()).toBe("It's running with the current — turn it upstream!");
    sim.current.downstream = false;
    frame();
    expect(status()).not.toMatch(/current/);
  });

  it("tells the angler the line is wrapped round a piling", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.wrapped = true;
    frame();
    expect(status()).toBe("It wrapped the line round a piling — ease off till it swings free!");
    sim.current.wrapped = false;
    frame();
    expect(status()).not.toMatch(/piling/);
  });

  it("says when the wind bellies a slack line, and nothing on a calm day", () => {
    const wind = (w?: "breezy" | "strong") => {
      act(() => root!.render(<FightBar fight={{ species: perch, weight: 0.8, underpowered: false, windy: w }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
      return container!.querySelector(".fight-wind")?.textContent ?? null;
    };
    mount({ peakTension: 0.3, maxLine: 1 });
    expect(wind()).toBeNull();
    expect(wind("breezy")).toMatch(/^Breezy/);
    expect(wind("strong")).toMatch(/much faster/);
  });

  it("tells the angler a fish is in the weeds", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.weeded = true;
    frame();
    expect(status()).toBe("It ran into the weeds — reel slow and steady!");
    sim.current.weeded = false;
    frame();
    expect(status()).not.toMatch(/weeds/);
  });

  it("tells the angler a run is dragging the line over the rocks", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 2;
    sim.current.rocky = true;
    frame();
    expect(status()).toBe("It's dragging the line over the rocks — turn it!");
    sim.current.rocky = false;
    frame();
    expect(status()).not.toMatch(/rocks/);
  });

  it("warns of the last run at the net", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 1;
    sim.current.lastRun = true;
    frame();
    expect(status()).toBe("Let go now — it sees the net!");
    sim.current.encore = true;
    frame();
    expect(status()).toBe("Not done yet — let go, one more run!");
    sim.current.encore = false;
    sim.current.lastRun = false;
    frame();
    expect(status()).not.toBe("Let go now — it sees the net!");
  });

  it("warns that the hook is tearing out of a soft mouth", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.tearing = true;
    frame();
    expect(status()).toBe("EASE OFF — the hook is tearing out!");
    sim.current.tearing = false;
    frame();
    expect(status()).not.toBe("EASE OFF — the hook is tearing out!");
  });

  it("says a whitefish has a soft mouth, and no other fish", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, whitefish);
    expect(container!.textContent).toContain("Soft mouth: reel in the red and the hook tears out");
    mount({ peakTension: 0.3, maxLine: 1 }, false, trout);
    expect(container!.textContent).not.toContain("Soft mouth");
  });

  it("distinguishes a light hook from a soft mouth on the wide bar without repeating the warning on phones", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, trout);
    expect(container!.textContent).not.toContain("Hooked light");
    act(() => root!.render(<FightBar fight={{ species: trout, weight: 0.8, underpowered: false, lightHook: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect(container!.textContent).toContain("Hooked light: reel in the red and the hook pulls out");
    act(() => root!.render(<FightBar fight={{ species: whitefish, weight: 0.8, underpowered: false, lightHook: true }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
    expect(container!.querySelector(".fight-risk.fight-wide")?.textContent).toContain("Hooked light:");
    expect(container!.querySelector(".fight-habit:not(.fight-risk)")?.textContent).toContain("Soft mouth");
  });

  it("says a strong angler lifts a bottom-sticker in one pump", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, FISH.find((fish) => fish.id === "catfish")!, null, null, 0, true);
    const lines = [...container!.querySelectorAll(".fight-water")].map((line) => line.textContent);
    expect(lines).toContain("Bottom-sticker: it sticks to the bottom, but your Strength lifts it in one pump");
  });

  it("names each fish's habit on the card, and only its own", () => {
    const habit = (id: string) => {
      mount({ peakTension: 0.3, maxLine: 1 }, false, FISH.find((fish) => fish.id === id)!);
      return [...container!.querySelectorAll(".fight-water")].map((line) => line.textContent).filter((line) => /^(Jumper|Tail-walker|Breacher|Roller|Scrapper|Circler|Quitter|Bottom-sticker|Head-shaker|Diver|Line-spinner|Net-shy|Thrasher|Slippery|Darter|Cover-diver|Long runner|Soft mouth|Sharp teeth):/.test(line ?? ""));
    };
    expect(habit("rainbow-trout")).toEqual(["Jumper: every second run is a leap, so let go when it comes up", "Tail-walker: its first leap dances across the top, so keep bowing till it's down"]);
    expect(habit("sturgeon")).toEqual(["Breacher: its first run is a leap, so let go when it comes up", "Bottom-sticker: when it sulks it takes two pumps to lift, not one"]);
    expect(habit("pike")).toEqual(["Roller: at the net it rolls on the line instead of running", "Sharp teeth: when it swallows the bait, they fray the line if the fight runs long"]);
    expect(habit("carp")).toEqual(["Net-shy: the first time it sees the net it bolts, so be ready to bring it back", "Long runner: the first run is the long one, so let it go"]);
    expect(habit("crappie")).toEqual(["Soft mouth: reel in the red and the hook tears out"]);
    expect(habit("bluegill")).toEqual(["Circler: it turns its flat side and circles, so it comes in slowly till it tires", "Line-spinner: its tight circles twist the line, so retie after a few"]);
    expect(habit("salmon")).toEqual([
      "Jumper: every second run is a leap, so let go when it comes up",
      "Long runner: the first run is the long one, so let it go",
    ]);
    expect(habit("smallmouth-bass")).toEqual([
      "Jumper: every second run is a leap, so let go when it comes up",
      "Scrapper: pound for pound it fights hardest, so it tires slowly",
    ]);
    expect(habit("largemouth-bass")).toEqual([
      "Jumper: every second run is a leap, so let go when it comes up",
      "Cover-diver: at the reeds, the dock or the sunken log it buries itself in cover and stays put, so turn every run there",
    ]);
    expect(habit("brook-trout")).toEqual([
      "Jumper: every second run is a leap, so let go when it comes up",
      "Darter: halfway through a run it cuts back the other way, so switch sides to keep turning it",
    ]);
    expect(habit("walleye")).toEqual(["Head-shaker: between runs it shakes its head, so ease off a moment when it does", "Diver: in open water its runs bore down deep, pulling harder but tiring it faster"]);
    expect(habit("catfish")).toEqual(["Bottom-sticker: when it sulks it takes two pumps to lift, not one", "Thrasher: at the net it lifts its head only a moment, so strike quick"]);
    expect(habit("burbot")).toContain("Slippery: on a slack line it slithers off the hook, so keep it tight");
    expect(habit("perch")).toEqual(["Quitter: it fights hard for a moment, then gives up fast"]);
    expect(habit("golden-shiner")).toEqual([]);
  });

  it("calls a catfish lifting after its first pump", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, FISH.find((fish) => fish.id === "catfish")!);
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 0;
    sim.current.sulk = true;
    frame();
    expect(status()).toBe("It's sulking on the bottom — ease off, then pump!");
    sim.current.lifting = true;
    frame();
    expect(status()).toBe("It's lifting — ease off and pump once more!");
  });

  it("calls the net: wait for the head, then strike", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, FISH.find((fish) => fish.id === "pike")!);
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 0;
    sim.current.netting = true;
    frame();
    expect(status()).toBe("At the net — let go, then strike as its head comes up!");
    sim.current.netHead = true;
    frame();
    expect(status()).toBe("NOW — net it!");
  });

  it("calls a walleye's head shake between runs", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, FISH.find((fish) => fish.id === "walleye")!);
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 0;
    sim.current.shake = true;
    frame();
    expect(status()).toBe("It's shaking its head — ease off a moment!");
    sim.current.shake = false;
    frame();
    expect(status()).not.toBe("It's shaking its head — ease off a moment!");
  });

  it("calls a brook trout's dart until the angler switches sides", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, FISH.find((fish) => fish.id === "brook-trout")!);
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.surge = 2;
    sim.current.darted = true;
    frame();
    expect(status()).toBe("It darted the other way — switch sides!");
    sim.current.turning = true;
    frame();
    expect(status()).not.toBe("It darted the other way — switch sides!");
  });

  it("calls a smallmouth's charge to reel, and says it can't be turned", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, FISH.find((fish) => fish.id === "smallmouth-bass")!);
    const status = () => container!.querySelector(".fight-status")!.textContent;
    const shown = () => [...container!.querySelectorAll<HTMLElement>(".fight-steer [data-for]")].filter((part) => !part.hidden).map((part) => part.dataset.for);
    sim.current.charge = true;
    sim.current.surge = 1;
    frame();
    expect(status()).toBe("It's turning toward you — get ready to reel!");
    sim.current.surge = 2;
    frame();
    expect(status()).toBe("REEL — it's charging straight at you!");
    expect(shown()).toEqual(["charge"]);
    expect(container!.querySelector(".fight-steer")!.textContent).toContain("A charge can't be turned — just reel");
    sim.current.charge = false;
    frame();
    expect(status()).not.toBe("REEL — it's charging straight at you!");
  });

  it("calls a carp's long first run", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.firstRun = true;
    sim.current.surge = 1;
    frame();
    expect(status()).toBe("Let go now — its first run is the long one!");
    sim.current.surge = 2;
    frame();
    expect(status()).toBe("Let it run — the first run is the longest!");
    sim.current.firstRun = false;
    frame();
    expect(status()).not.toBe("Let it run — the first run is the longest!");
  });

  it("says which way to pull the rod against a run, cheers a turn, warns of a pull the wrong way, and says a leap or a roll can't be turned", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, trout);
    const shown = () => [...container!.querySelectorAll<HTMLElement>(".fight-steer [data-for]")].filter((part) => !part.hidden).map((part) => part.dataset.for);
    frame();
    expect(shown()).toEqual(["calm"]);
    sim.current.surge = 1;
    sim.current.runSide = 1;
    frame();
    expect(shown()).toEqual(["left"]);
    expect(container!.querySelector(".fight-steer")!.textContent).toContain("It runs right — pull left");
    sim.current.surge = 2;
    sim.current.runSide = -1;
    frame();
    expect(shown()).toEqual(["right"]);
    sim.current.turning = true;
    frame();
    expect(shown()).toEqual(["turning"]);
    sim.current.turning = false;
    sim.current.withRun = true;
    frame();
    expect(shown()).toEqual(["with"]);
    expect(container!.querySelector(".fight-steer")!.textContent).toContain("Wrong way: pulling with the run gives it line — pull the other side");
    sim.current.withRun = false;
    sim.current.jump = true;
    frame();
    expect(shown()).toEqual(["leap"]);
    expect(container!.querySelector(".fight-steer")!.textContent).toContain("A leap can't be turned — just let go");
    sim.current.jump = false;
    sim.current.roll = true;
    sim.current.surge = 1;
    frame();
    expect(shown()).toEqual(["roll"]);
    sim.current.surge = 0;
    sim.current.roll = false;
    frame();
    expect(shown()).toEqual(["calm"]);
    sim.current.headTurned = true;
    frame();
    expect(shown()).toEqual(["head"]);
    expect(container!.querySelector(".fight-steer")!.textContent).toContain("Its head is turned — reel now to win line");
  });

  it("has controller words beside the key and screen ones", () => {
    mount({ peakTension: 0.3, maxLine: 1 }, false, trout);
    const pad = [...container!.querySelectorAll(".on-pad")].map((part) => part.textContent);
    expect(pad).toContain("Turn a run: push the left stick the other way");
    expect(pad).toContain("(left stick)");
    expect(pad).toContain("HOLD A or RT to reel");
  });

  it("leaves the steering out for a starter fish's head shakes", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    sim.current.surge = 2;
    frame();
    expect(container!.querySelector(".fight-steer")).toBeNull();
  });

  it("calls a leap by name, warning first and then telling the angler to bow", () => {
    mount({ peakTension: 0.3, maxLine: 1 });
    const status = () => container!.querySelector(".fight-status")!.textContent;
    sim.current.jump = true;
    sim.current.surge = 1;
    frame();
    expect(status()).toBe("Let go now — it's coming up!");
    sim.current.surge = 2;
    frame();
    expect(status()).toBe("BOW — it's jumping!");
    expect(container!.querySelector(".fight-bar")!.getAttribute("data-jump")).toBe("1");
  });
});

describe("FightBar drag line", () => {
  it("tells an angler on light line to set the drag light, and what each setting does to it", () => {
    const dragLine = (line: "light" | "standard") => {
      act(() => root!.render(<FightBar fight={{ species: perch, weight: 0.8, underpowered: false, line }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
      return container!.querySelector(".fight-drag-line")?.textContent;
    };
    mount(null);
    try {
      expect(dragLine("light")).toBe("On light line set it light: it slips before the line breaks");
      expect(container!.querySelector("[data-snap-risk]")).toBeNull();
      expect(dragLine("standard")).toBe("Light lets a run go easy; heavy holds it short");
      act(() => updateSettings({ drag: "heavy" }));
      expect(dragLine("light")).toBe("On light line a strong run snaps it, even let go: set it light, even mid-run");
      expect(container!.querySelector("[data-snap-risk] .fight-drag-line")).not.toBeNull();
      expect(dragLine("standard")).toBe("A run takes less line, but loads it even let go, and tires your arm: if a strong one goes red, ease it at once");
      expect(container!.querySelector("[data-snap-risk]")).toBeNull();
      expect(container!.querySelector(".fight-drag-btn")?.getAttribute("title")).toBe("Turn the reel's drag: light, normal or heavy. Eased, it gives at once; tightened, it takes hold from the next run.");
      act(() => updateSettings({ drag: "light" }));
      expect(dragLine("light")).toBe("On light line it slips before the line breaks, even as you reel: the run takes line instead");
      expect(dragLine("standard")).toBe("A run takes more line, even as you reel, but pulls softly");
    } finally {
      act(() => updateSettings({ drag: "normal" }));
    }
  });

  it("tells an angler on heavy line at cover to set the drag heavy, and what a heavy one costs", () => {
    const dragLine = () => {
      act(() => root!.render(<FightBar fight={{ species: trout, weight: 2, underpowered: false, line: "heavy", water: "weeds" }} sim={sim} performance={{ current: { peakTension: 0.3, maxLine: 1 } }} />));
      return container!.querySelector(".fight-drag-line")?.textContent;
    };
    mount(null);
    try {
      expect(dragLine()).toBe("On heavy line set it heavy: it holds a tiring fish out of cover");
      act(() => updateSettings({ drag: "light" }));
      expect(dragLine()).toBe("On heavy line set it heavy: it holds a tiring fish out of cover");
      act(() => updateSettings({ drag: "heavy" }));
      expect(dragLine()).toBe("On heavy line it holds a tiring fish out of cover, but loads the line even let go and tires your arm: a strong run goes red, and easing it then lets the fish in");
    } finally {
      act(() => updateSettings({ drag: "normal" }));
    }
  });
});
