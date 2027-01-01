import { describe, expect, it } from "vitest";
import { FISH, NEST_GUARDERS, type FishSpecies } from "@stillwater/shared";
import { DIVERS, FRAYED_SNAP, LINE_SPINNERS, NET_SHY_MS, SLIPPERS, THRASH_HEAD_MS, NET_BOLT_LINE, NET_WAIT_MS, NET_HEAD_EVERY_MS, NET_HEAD_MS, netsFish, liftsStickerInOne, STRONG_LIFT_STRENGTH, TEETH_SEC, TOOTHY, CHARGERS, CHARGE_SLACK_SEC, BREACHERS, BROADSIDE_REEL, BROADSIDERS, QUIT_TIRE, QUITTERS, SCRAPPER_TIRE, SCRAPPERS, isCleanFight, isCloseCall, LAST_RUN_LINE, makeFight, SULK_MS, SULK_PUMP_SEC, SULK_REEL, PRESSURE_REEL, RED_TENSION, RUN_OUT_LINE, SPENT_STAMINA, staminaState, steerSide, TIGHT_TENSION, TIRING_STAMINA, tensionZone, WEED_MS, WEED_REEL, CURRENT_DRIFT, FLOOD_DRIFT, floodedInlet, BOAT_RUN, STRONG_WIND_BOAT_RUN, boatSwingShare, WIND_SLACK, WINTER_TIRE, seasonTireMul, thrivesInCold, COLD_LOVERS, SUMMER_TIRE, COLDWATER, warmTireMul, rainCooled, deepCooled, FALL_RUN_TIRE, FALL_RUNNERS, runTireMul, SPRING_RUN_TIRE, SPRING_RUNNERS, springRunTireMul, CURRENT_FIGHTER_TIRE, CURRENT_FIGHTERS, currentTireMul, FALL_FEED_TIRE, FALL_FEEDERS, fallFeedTireMul, RAIN_HUNTER_TIRE, SCENT_HUNTERS, rainHunterTireMul, SUMMER_STRENGTH_TIRE, WARM_LOVERS, summerStrengthTireMul, NEST_TIRE, nestTireMul, NIGHT_HUNTER_TIRE, NIGHT_HUNTERS, nightTireMul, SPAWN_SPENT_TIRE, EARLY_SPAWNERS, spentTireMul, TWILIGHT_HUNTER_TIRE, TWILIGHT_HUNTERS, twilightTireMul, ROLL_MS, JUMP_GRACE_SEC, FIRST_RUN_LONGER, TEAR_SEC, PAPER_TEAR_SEC, TREBLE_HOLD, fightWind, fightWater, type FightOutcome, type FightRuntime, type FightSim, type Steer, WRAP_MS, WRAP_PULL, DOWNSTREAM_RUN, DOWNSTREAM_SIDE, JUMP_MS, TAIL_WALK, COVER_HOLD, SHAKE_MS, SHAKE_GRACE_SEC, WITH_RUN_DRIFT, WITH_RUN_GRACE_SEC, WITH_RUN_REEL, TURNED_HEAD_MS, TURNED_HEAD_REEL, DRAG_RUN_LINE, DRAG_RUN_PULL, HEAVY_DRAG_CAP, LIGHT_LINE_SLIP_SHORT, type FightCover, WEED_BALL_REEL, FOAM_DRIFT, findsSecondWind, SECOND_WIND_AT, SECOND_WIND_GAIN, SECOND_WIND_GATHER_MS, ARM_FLOOR, ARM_FRESH_SEC, ARM_TIRE_PER_SEC, armMul } from "./fight";
import { LINE_COVER, LINE_SNAP, type LineWeight } from "./lineWeight";
import { nextDrag, type Drag } from "./drag";

function fish(id: string) {
  const found = FISH.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Missing fixture fish: ${id}`);
  return found;
}

/** Reels in calm water below 0.6 tension and eases off otherwise, like a careful angler. */
function land(runtime: FightRuntime, fromMs = 0): FightOutcome {
  let outcome: FightOutcome = "fighting";
  for (let now = fromMs; outcome === "fighting" && now < fromMs + 60_000; now += 50) {
    outcome = runtime.step(now, 0.05, runtime.sim.surge !== 2 && runtime.sim.tension < 0.6);
  }
  return outcome;
}

/** Deterministic random source (mulberry32) so each seed replays the same fish. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Policy = (sim: FightSim, reeling: boolean) => boolean;

/** Follows the card: lets go on a run's warning, but reels a charge up as it calls for. */
const releaseOnTelegraph: Policy = (sim) => (sim.surge === 0 || sim.charge === true) && !sim.shake && sim.tension < 0.7;
/** Ignores surges; 0.6 leaves room for the reaction delay, so calm water alone never turns the bar red. */
const barOnly: Policy = (sim, reeling) => sim.tension < (reeling ? 0.6 : 0.45);
/** Misses the warning and lets go only on LET GO or red, resuming once calm and back in the green. */
const lateOnRuns: Policy = (sim, reeling) => sim.surge !== 2 && sim.tension < (reeling ? RED_TENSION : 0.55);
/** Ignores runs entirely and reels whenever the bar is out of the red. */
const redOnly: Policy = (sim) => sim.tension < RED_TENSION;

const SEEDS = Array.from({ length: 12 }, (_, index) => index + 1);
const FRAME_SEC = 1 / 60;
const REACTION_FRAMES = 12;
const SLOW_REACTION_FRAMES = 15;

/** Plays a fight at 60 Hz (by default) where the angler's hand acts on what they saw 0.2 s (by default) earlier. */
function play(species: FishSpecies, weight: number, seed: number, policy: Policy, reactionFrames = REACTION_FRAMES, frameSec = FRAME_SEC, drag: Drag = "normal", cover: FightCover = {}) {
  const runtime = makeFight(species, weight, species.minStrength, seeded(seed), 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, false, cover);
  const hand: boolean[] = Array(reactionFrames).fill(false);
  let intent = false;
  for (let frame = 0; frame < 120 / frameSec; frame++) {
    intent = policy(runtime.sim, intent);
    hand.push(intent);
    const outcome = runtime.step(frame * frameSec * 1000, frameSec, hand.shift()!, 0, drag);
    if (outcome !== "fighting") {
      return { outcome, seconds: frame * frameSec, clean: outcome === "landed" && isCleanFight(runtime.performance) };
    }
  }
  return { outcome: "fighting" as FightOutcome, seconds: 120, clean: false };
}

function weights(species: FishSpecies) {
  return [species.minWeight, (species.minWeight + species.maxWeight) / 2, species.maxWeight];
}

describe("makeFight", () => {
  it("returns each terminal outcome from the simulation state", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);

    runtime.sim.line = 0;
    expect(runtime.step(0, 0, false)).toBe("landed");

    runtime.sim.line = 1;
    runtime.sim.tension = 1;
    expect(runtime.step(1, 0, false)).toBe("snapped");

    runtime.sim.tension = 0;
    runtime.sim.line = 1.25;
    expect(runtime.step(2, 0, false)).toBe("escaped");
  });

  it("moves through its deterministic calm, warning, and surge pattern", () => {
    const runtime = makeFight(fish("brook-trout"), 1, 2, () => 0);

    expect(runtime.sim.surge).toBe(0);
    expect(runtime.step(0, 0, false)).toBe("fighting");
    expect(runtime.step(1200, 0, false)).toBe("fighting");
    expect(runtime.sim.surge).toBe(1);
    expect(runtime.step(1680, 0, false)).toBe("fighting");
    expect(runtime.sim.surge).toBe(2);
    expect(runtime.step(2380, 0, false)).toBe("fighting");
    expect(runtime.sim.surge).toBe(0);
  });

  it("reeling advances the line while a surge increases tension", () => {
    const runtime = makeFight(fish("pike"), 15, 1, () => 0);
    runtime.step(0, 0, false);
    runtime.step(1200, 0, false);
    runtime.step(1580, 0, false);
    const before = { ...runtime.sim };

    expect(runtime.step(1580, 0.1, true)).toBe("fighting");
    expect(runtime.sim.line).toBeLessThan(before.line);
    expect(runtime.sim.tension).toBeGreaterThan(before.tension);
  });

  it("makes sequence fish telegraph a second run soon after the first", () => {
    const runtime = makeFight(fish("catfish"), 6, 3, () => 0);
    runtime.step(0, 0, false);
    runtime.step(1200, 0, false);
    runtime.step(1460, 0, false);
    runtime.step(2160, 0, false);

    expect(runtime.sim.surge).toBe(0);
    runtime.step(2320, 0, false);
    expect(runtime.sim.surge).toBe(1);
  });

  it("lands a clean fight when tension stays out of the red and line never runs out", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);

    expect(land(runtime)).toBe("landed");
    expect(runtime.performance.peakTension).toBeLessThan(RED_TENSION);
    expect(runtime.performance.maxLine).toBe(1);
    expect(isCleanFight(runtime.performance)).toBe(true);
  });

  it("counts the fight's length in game time, not wall-clock time", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);
    let steps = 0;
    let outcome: FightOutcome = "fighting";
    // Frames 50 ms apart on the clock but only 0.05 s of game time each, as when the loop clamps a slow frame.
    for (let now = 0; outcome === "fighting" && now < 60_000; now += 50) {
      outcome = runtime.step(now, 0.05, runtime.sim.surge !== 2 && runtime.sim.tension < 0.6);
      steps++;
    }
    expect(outcome).toBe("landed");
    expect(runtime.performance.fightSec).toBeCloseTo(steps * 0.05);
  });

  it("counts the leaps the angler bowed to, and not one held tight", () => {
    const bowed = makeFight(fish("rainbow-trout"), 1.5, 2, () => 0);
    expect(land(bowed)).toBe("landed");
    expect(bowed.performance.bowedLeaps).toBeGreaterThan(0);

    const held = makeFight(fish("rainbow-trout"), 1.5, 2, () => 0);
    let outcome: FightOutcome = "fighting";
    let leaps = 0;
    for (let now = 0; outcome === "fighting" && now < 60_000; now += 50) {
      if (held.sim.jump && held.sim.surge === 2) leaps++;
      // Lets go on ordinary runs but holds the line through every leap.
      outcome = held.step(now, 0.05, held.sim.jump === true || (held.sim.surge !== 2 && held.sim.tension < 0.6));
    }
    expect(leaps).toBeGreaterThan(0);
    expect(held.performance.bowedLeaps).toBe(0);
  });

  it("stays clean when a hookset tap leaves the line idle before reeling", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);
    let now = 0;
    for (; now <= 720; now += 16) runtime.step(now, 0.016, false);

    expect(runtime.performance.maxLine).toBeGreaterThan(1);
    expect(land(runtime, now)).toBe("landed");
    expect(runtime.performance.peakTension).toBeLessThan(RED_TENSION);
    expect(isCleanFight(runtime.performance)).toBe(true);
  });

  it("lands an unclean fight after the fish nearly runs out the line", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);
    let now = 0;
    for (; runtime.sim.line < RUN_OUT_LINE; now += 50) expect(runtime.step(now, 0.05, false)).toBe("fighting");

    expect(land(runtime, now)).toBe("landed");
    expect(runtime.performance.peakTension).toBeLessThan(RED_TENSION);
    expect(runtime.performance.maxLine).toBeGreaterThanOrEqual(RUN_OUT_LINE);
    expect(isCleanFight(runtime.performance)).toBe(false);
  });

  it("makes one last run at the net when reeled close with fight left in it", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);
    runtime.step(0, 0, false);
    runtime.sim.line = LAST_RUN_LINE - 0.01;
    runtime.step(100, 0, true);
    expect(runtime.sim.surge).toBe(1);
    expect(runtime.sim.lastRun).toBe(true);
    let now = 100;
    while (runtime.sim.surge !== 0) runtime.step((now += 50), 0.05, false);
    expect(runtime.sim.lastRun).toBe(false);
    // Only once: back near the net, it comes in on the next calm.
    runtime.sim.line = LAST_RUN_LINE - 0.01;
    runtime.step((now += 16), 0.016, true);
    expect(runtime.sim.surge).toBe(0);
  });

  it("makes a second run at the net when it's trophy-sized", () => {
    const runtime = makeFight(fish("perch"), 1.2, 2, () => 0);
    runtime.step(0, 0, false);
    let now = 0;
    for (const encore of [false, true]) {
      runtime.sim.line = LAST_RUN_LINE - 0.01;
      runtime.step((now += 100), 0, true);
      expect(runtime.sim.lastRun).toBe(true);
      expect(runtime.sim.encore).toBe(encore);
      expect(runtime.performance.encore).toBe(encore || undefined);
      while (runtime.sim.surge !== 0) runtime.step((now += 50), 0.05, false);
      expect(runtime.sim.encore).toBe(false);
    }
    // Twice is all: the third time near the net it comes in.
    runtime.sim.line = LAST_RUN_LINE - 0.01;
    runtime.step((now += 16), 0.016, true);
    expect(runtime.sim.surge).toBe(0);
  });

  it("reels line in faster with the tension in the tight zone, and not in the red", () => {
    const reeled = (tension: number) => {
      const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);
      runtime.step(0, 0, false);
      runtime.sim.tension = tension;
      runtime.step(10, 0.01, true);
      return 1 - runtime.sim.line;
    };
    expect(reeled(TIGHT_TENSION + 0.05) / reeled(0.2)).toBeCloseTo(PRESSURE_REEL, 2);
    expect(reeled(RED_TENSION + 0.05) / reeled(0.2)).toBeCloseTo(1, 2);
  });

  it("brings a played-out fish to the net without a last run", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);
    runtime.step(0, 0, false);
    runtime.sim.stamina = SPENT_STAMINA - 0.05;
    runtime.sim.line = LAST_RUN_LINE - 0.01;
    runtime.step(100, 0, true);
    expect(runtime.sim.surge).toBe(0);
    expect(runtime.sim.lastRun).toBeFalsy();
  });

  it("marks a fight unclean once tension reaches the red band", () => {
    const runtime = makeFight(fish("perch"), 0.8, 2, () => 0);
    runtime.sim.tension = RED_TENSION;
    runtime.step(0, 0, false);
    runtime.sim.line = 0;

    expect(runtime.step(1, 0, false)).toBe("landed");
    expect(runtime.performance.peakTension).toBe(RED_TENSION);
    expect(isCleanFight(runtime.performance)).toBe(false);
  });
});

describe("surges", () => {
  it("lands every species, mostly clean, for an angler who lets go on the telegraph", () => {
    for (const species of FISH) {
      for (const weight of weights(species)) {
        const fights = SEEDS.map((seed) => play(species, weight, seed, releaseOnTelegraph));

        const label = `${species.id} ${weight} lb`;
        expect(fights.map((fight) => fight.outcome), label).toEqual(SEEDS.map(() => "landed"));
        expect(fights.filter((fight) => fight.clean).length, label).toBeGreaterThanOrEqual(SEEDS.length * 0.8);
      }
    }
  });

  it("lands a mid-size sturgeon in about 25 seconds when played by the telegraph", () => {
    const sturgeon = fish("sturgeon");
    const fights = SEEDS.map((seed) => play(sturgeon, 50, seed, releaseOnTelegraph));
    const average = fights.reduce((sum, fight) => sum + fight.seconds, 0) / fights.length;

    expect(average).toBeGreaterThan(18);
    expect(average).toBeLessThan(32);
  });

  it("lands every non-starter fish but costs the clean bonus when the angler only watches the tension bar", () => {
    for (const species of FISH.filter((candidate) => candidate.challenge !== "mash")) {
      for (const weight of weights(species)) {
        const fights = SEEDS.map((seed) => play(species, weight, seed, barOnly));

        const label = `${species.id} ${weight} lb`;
        expect(fights.map((fight) => fight.outcome), label).toEqual(SEEDS.map(() => "landed"));
        expect(fights.filter((fight) => !fight.clean).length, label).toBeGreaterThan(SEEDS.length / 2);
      }
    }
  });

  it("lands starter fish, mostly clean, for an angler who only watches the tension bar", () => {
    for (const id of ["golden-shiner", "perch", "bluegill"]) {
      const species = fish(id);
      for (const weight of weights(species)) {
        const fights = SEEDS.map((seed) => play(species, weight, seed, barOnly));

        const label = `${id} ${weight} lb`;
        expect(fights.map((fight) => fight.outcome), label).toEqual(SEEDS.map(() => "landed"));
        expect(fights.filter((fight) => fight.clean).length, label).toBeGreaterThanOrEqual(SEEDS.length * 0.8);
      }
    }
  });

  it("never snaps a fish for a slow angler who lets go only on LET GO or a red bar", () => {
    for (const [name, policy] of Object.entries({ lateOnRuns, redOnly })) {
      for (const species of FISH) {
        for (const weight of weights(species)) {
          const fights = SEEDS.map((seed) => play(species, weight, seed, policy, SLOW_REACTION_FRAMES));

          const label = `${name} ${species.id} ${weight} lb`;
          expect(fights.map((fight) => fight.outcome), label).toEqual(SEEDS.map(() => "landed"));
        }
      }
    }
  });

  it("still saves the line on a prompt LET GO at 30 and 20 frames per second", () => {
    for (const fps of [30, 20]) {
      const frameSec = 1 / fps;
      for (const species of FISH) {
        for (const weight of weights(species)) {
          const fights = SEEDS.map((seed) => play(species, weight, seed, lateOnRuns, Math.round(0.25 / frameSec), frameSec));
          expect(fights.map((fight) => fight.outcome), `${fps} fps ${species.id} ${weight} lb`).toEqual(SEEDS.map(() => "landed"));
        }
      }
    }
  });
});


describe("tension zones", () => {
  it("names the bar's zone at its edges, matching the clean-fight line", () => {
    expect(tensionZone(0)).toBe("easy");
    expect(tensionZone(TIGHT_TENSION - 0.001)).toBe("easy");
    expect(tensionZone(TIGHT_TENSION)).toBe("tight");
    expect(tensionZone(RED_TENSION - 0.001)).toBe("tight");
    expect(tensionZone(RED_TENSION)).toBe("red");
    expect(tensionZone(1.2)).toBe("red");
  });
});

describe("stamina", () => {
  it("names how tired a fish is at its edges", () => {
    expect(staminaState(1)).toBe("fresh");
    expect(staminaState(TIRING_STAMINA)).toBe("fresh");
    expect(staminaState(TIRING_STAMINA - 0.001)).toBe("tiring");
    expect(staminaState(SPENT_STAMINA)).toBe("tiring");
    expect(staminaState(SPENT_STAMINA - 0.001)).toBe("spent");
  });

  it("wears a fish down while it is reeled and runs, and lets it rest on a slack line", () => {
    const runtime = makeFight(fish("catfish"), 20, 3, () => 0.5);
    for (let now = 0; now < 1000; now += 50) runtime.step(now, 0.05, true);
    const reeled = runtime.sim.stamina;
    expect(reeled).toBeLessThan(1);
    for (let now = 1000; now < 1200; now += 50) runtime.step(now, 0.05, false);
    expect(runtime.sim.surge).toBe(0);
    expect(runtime.sim.stamina).toBeGreaterThan(reeled);
  });

  it("plays out every big fish before it reaches the net, and its runs pull softer by then", () => {
    for (const species of FISH.filter((candidate) => candidate.challenge !== "mash")) {
      for (const seed of SEEDS) {
        const runtime = makeFight(species, species.maxWeight, species.minStrength, seeded(seed));
        const hand: boolean[] = Array(REACTION_FRAMES).fill(false);
        let intent = false;
        let lowest = 1;
        for (let frame = 0; frame < 120 / FRAME_SEC; frame++) {
          intent = releaseOnTelegraph(runtime.sim, intent);
          hand.push(intent);
          if (runtime.step(frame * FRAME_SEC * 1000, FRAME_SEC, hand.shift()!) !== "fighting") break;
          lowest = Math.min(lowest, runtime.sim.stamina);
        }
        expect(lowest, `${species.id} seed ${seed}`).toBeLessThan(TIRING_STAMINA);
      }
    }
  });

  it("tires a fish faster for a level 9 angler, but rests it the same", () => {
    const plain = makeFight(fish("pike"), 10, 3, () => 0.5);
    const keeper = makeFight(fish("pike"), 10, 3, () => 0.5, 1.2);
    plain.step(0, 1, true);
    keeper.step(0, 1, true);
    expect(1 - keeper.sim.stamina).toBeCloseTo((1 - plain.sim.stamina) * 1.2);
    const before = [plain.sim.stamina, keeper.sim.stamina];
    plain.step(1000, 0.5, false);
    keeper.step(1000, 0.5, false);
    expect(keeper.sim.stamina - before[1]!).toBeCloseTo(plain.sim.stamina - before[0]!);
  });

  it("lands a tired fish faster than a fresh one would come in", () => {
    const fresh = makeFight(fish("pike"), 10, 3, () => 0.5);
    const tired = makeFight(fish("pike"), 10, 3, () => 0.5);
    tired.sim.stamina = 0;
    fresh.step(0, 0.5, true);
    tired.step(0, 0.5, true);
    expect(1 - tired.sim.line).toBeGreaterThan((1 - fresh.sim.line) * 1.15);
  });
});

describe("turning runs", () => {
  /** Lets go on the telegraph and, if `turn` is set, pulls the rod against each run. */
  function playTurning(species: FishSpecies, weight: number, seed: number, turn: boolean) {
    const runtime = makeFight(species, weight, species.minStrength, seeded(seed));
    const hand: boolean[] = Array(REACTION_FRAMES).fill(false);
    let intent = false;
    let runs = 0;
    let wasRunning = false;
    for (let frame = 0; frame < 120 / FRAME_SEC; frame++) {
      intent = releaseOnTelegraph(runtime.sim, intent);
      hand.push(intent);
      const steer = turn && runtime.sim.surge === 2 ? (-runtime.sim.runSide as -1 | 1) : 0;
      const outcome = runtime.step(frame * FRAME_SEC * 1000, FRAME_SEC, hand.shift()!, steer);
      if (runtime.sim.surge === 2 && !wasRunning) runs += 1;
      wasRunning = runtime.sim.surge === 2;
      if (outcome !== "fighting") return { outcome, seconds: frame * FRAME_SEC, clean: isCleanFight(runtime.performance), runs, turnedRuns: runtime.performance.turnedRuns };
    }
    return { outcome: "fighting" as FightOutcome, seconds: 120, clean: false, runs, turnedRuns: runtime.performance.turnedRuns };
  }

  it("maps ← A to the left and → D to the right, and nothing else", () => {
    expect(steerSide("ArrowLeft")).toBe(-1);
    expect(steerSide("KeyA")).toBe(-1);
    expect(steerSide("ArrowRight")).toBe(1);
    expect(steerSide("KeyD")).toBe(1);
    expect(steerSide("Space")).toBeNull();
  });

  it("swings each run to the other side", () => {
    const runtime = makeFight(fish("pike"), 10, 3, () => 0.5);
    const sides: number[] = [];
    let prev = 0;
    for (let now = 0; now < 30_000; now += 50) {
      runtime.step(now, 0.05, false);
      if (runtime.sim.surge === 1 && prev === 0) sides.push(runtime.sim.runSide);
      prev = runtime.sim.surge;
    }
    expect(sides.length).toBeGreaterThan(3);
    sides.forEach((side, i) => i > 0 && expect(side).toBe(-sides[i - 1]!));
  });

  it("cuts runs short when the rod pulls against them, and only then", () => {
    const pike = fish("pike");
    const lengths: Record<string, number> = {};
    for (const pull of [0, 1, -1] as const) {
      const runtime = makeFight(pike, 10, 3, () => 0.5);
      let now = 0;
      while (runtime.sim.surge !== 2) runtime.step((now += 50), 0.05, false);
      const against = pull === -runtime.sim.runSide;
      let runMs = 0;
      while (runtime.sim.surge === 2) {
        runtime.step((now += 50), 0.05, false, pull);
        runMs += 50;
        if (runtime.sim.surge === 2) expect(runtime.sim.turning).toBe(against);
      }
      lengths[pull === 0 ? "straight" : against ? "against" : "with"] = runMs;
    }
    expect(lengths.with).toBe(lengths.straight);
    expect(lengths.against).toBeLessThan(lengths.straight! * 0.6);
  });

  /** Plays the first run, turning it or not, then reels 0.5 s of the calm after it; returns the line won and whether its head stayed turned. */
  function reelAfterRun(turn: boolean) {
    const runtime = makeFight(fish("pike"), 10, 3, () => 0.5);
    let now = 0;
    while (runtime.sim.surge !== 2) runtime.step((now += 50), 0.05, false);
    while (runtime.sim.surge === 2) runtime.step((now += 50), 0.05, false, turn ? (-runtime.sim.runSide as -1 | 1) : 0);
    const start = runtime.sim.line;
    const turned: boolean[] = [];
    for (let ms = 50; ms <= 500; ms += 50) {
      runtime.sim.tension = 0.3;
      runtime.step((now += 50), 0.05, true);
      turned.push(runtime.sim.headTurned === true);
    }
    return { won: start - runtime.sim.line, turned, later: () => {
      for (let ms = 0; ms < TURNED_HEAD_MS; ms += 50) runtime.step((now += 50), 0.05, false);
      return runtime.sim.headTurned;
    } };
  }

  it("wins line faster for a moment after a turned run, while the fish faces the rod", () => {
    const turned = reelAfterRun(true);
    const straight = reelAfterRun(false);
    expect(turned.turned.every(Boolean)).toBe(true);
    expect(straight.turned.some(Boolean)).toBe(false);
    expect(turned.won).toBeCloseTo(straight.won * TURNED_HEAD_REEL, 2);
    expect(turned.later()).toBe(false);
  });

  it("cuts a run short faster with a level 16 turn", () => {
    const turnedRunMs = (turnCut: number) => {
      const runtime = makeFight(fish("pike"), 10, 3, () => 0.5, 1, "open", undefined, false, false, false, false, false, false, false, 1, turnCut);
      let now = 0;
      while (runtime.sim.surge !== 2) runtime.step((now += 50), 0.05, false);
      let runMs = 0;
      while (runtime.sim.surge === 2) {
        runtime.step((now += 50), 0.05, false, -runtime.sim.runSide as -1 | 1);
        runMs += 50;
      }
      return runMs;
    };
    expect(turnedRunMs(1.25)).toBeLessThan(turnedRunMs(1));
  });

  /** Plays to the first run, then 0.6 s of it, pulling the rod the way it heads or not; returns the line it took and when the pull began to count. */
  function pullWithRun(pullWith: boolean, reeling: boolean) {
    const runtime = makeFight(fish("pike"), 10, 3, () => 0.5);
    let now = 0;
    while (runtime.sim.surge !== 2) runtime.step((now += 50), 0.05, false);
    const start = runtime.sim.line;
    let countedAt: number | null = null;
    for (let ms = 50; ms <= 600; ms += 50) {
      runtime.step((now += 50), 0.05, reeling, pullWith ? runtime.sim.runSide : 0);
      if (runtime.sim.withRun && countedAt === null) countedAt = ms;
      runtime.sim.tension = 0.3;
    }
    return { taken: runtime.sim.line - start, countedAt };
  }

  it("lets a run take more line when the rod pulls the same way, after a moment to switch", () => {
    const straight = pullWithRun(false, false);
    const pulled = pullWithRun(true, false);
    expect(straight.countedAt).toBeNull();
    expect(pulled.countedAt).toBeGreaterThan(WITH_RUN_GRACE_SEC * 1000);
    expect(pulled.countedAt).toBeLessThanOrEqual(WITH_RUN_GRACE_SEC * 1000 + 50);
    // Five ticks of 0.05 s count before the pull does, the other seven give line WITH_RUN_DRIFT times as fast.
    expect(pulled.taken / straight.taken).toBeCloseTo((5 + 7 * WITH_RUN_DRIFT) / 12, 5);
  });

  it("brings line in slower while reeling a run the rod pulls the same way", () => {
    const straight = pullWithRun(false, true);
    const pulled = pullWithRun(true, true);
    expect(straight.taken).toBeLessThan(0);
    // The fish tires a touch differently either way, so this is only near.
    expect(pulled.taken / straight.taken).toBeCloseTo((5 + 7 * WITH_RUN_REEL) / 12, 2);
  });

  it("never counts a pull the same way through a leap", () => {
    const runtime = makeFight(fish("salmon"), 20, 5, () => 0.5);
    let now = 0;
    for (let i = 0; i < 2000 && !(runtime.sim.surge === 2 && runtime.sim.jump); i++) runtime.step((now += 50), 0.05, false);
    for (let i = 0; i < 10 && runtime.sim.surge === 2; i++) {
      runtime.step((now += 50), 0.05, false, runtime.sim.runSide);
      expect(runtime.sim.withRun).toBe(false);
    }
  });

  it("never turns a leap", () => {
    const runtime = makeFight(fish("salmon"), 20, 5, () => 0.5);
    let now = 0;
    for (let i = 0; i < 2000 && !(runtime.sim.surge === 2 && runtime.sim.jump); i++) runtime.step((now += 50), 0.05, false);
    expect(runtime.sim.jump).toBe(true);
    runtime.step((now += 50), 0.05, false, (-runtime.sim.runSide) as -1 | 1);
    expect(runtime.sim.turning).toBe(false);
  });

  it("never turns a starter fish's head shake", () => {
    for (const species of FISH.filter((candidate) => candidate.challenge === "mash")) {
      for (const seed of SEEDS) {
        const fight = playTurning(species, species.maxWeight, seed, true);
        expect(fight.turnedRuns, species.id).toBe(0);
        expect(fight.outcome, species.id).toBe("landed");
      }
    }
  });

  it("lands every fish sooner, still landed and as clean, for an angler who turns each run", () => {
    for (const species of FISH.filter((candidate) => candidate.challenge !== "mash")) {
      const weight = species.maxWeight;
      const plain = SEEDS.map((seed) => playTurning(species, weight, seed, false));
      const turned = SEEDS.map((seed) => playTurning(species, weight, seed, true));
      const label = `${species.id} ${weight} lb`;
      expect(turned.map((fight) => fight.outcome), label).toEqual(SEEDS.map(() => "landed"));
      expect(turned.filter((fight) => fight.clean).length, label).toBeGreaterThanOrEqual(plain.filter((fight) => fight.clean).length);
      const average = (fights: { seconds: number }[]) => fights.reduce((sum, fight) => sum + fight.seconds, 0) / fights.length;
      expect(average(turned), label).toBeLessThan(average(plain) * 0.92);
      // The landed card counts the turned runs; a leap can't be turned, so it never counts.
      expect(plain.every((fight) => fight.turnedRuns === 0), label).toBe(true);
      for (const fight of turned) expect(fight.turnedRuns, label).toBeGreaterThan(0);
      for (const fight of turned) expect(fight.turnedRuns, label).toBeLessThanOrEqual(fight.runs);
    }
  });
});

describe("fight animation timing", () => {
  it.each([
    ["smallmouth-bass", "jump"],
    ["pike", "roll"],
    ["rainbow-trout", "jump"],
    ["walleye", "shake"],
  ] as const)("times the %s motion from its first active frame on the fight clock", (id, move) => {
    const { sim, step } = makeFight(fish(id), 2, 5, () => 0);
    if (move === "roll") sim.line = LAST_RUN_LINE - 0.01;
    const active = () => move === "shake" ? sim.shake : sim.surge === 2 && sim[move];
    let now = 0;
    while (!active() && now < 10_000) step((now += 50), 0.05, false);
    expect(active()).toBe(true);
    expect(sim.motion?.ageMs).toBe(0);
    step((now += 150), 0.05, false);
    expect(sim.motion?.ageMs).toBe(150);
    const frozen = { ...sim.motion };
    step(now, 0, false);
    expect(sim.motion).toEqual(frozen);
    step(now + 50, 0.05, false);
    expect(sim.motion?.ageMs).toBe(200);
    if (id === "rainbow-trout") {
      expect(sim.tailWalk).toBe(true);
      step(now + 750, 0.05, false);
      expect(sim.motion).toEqual({ ageMs: 900, remainingMs: JUMP_MS * TAIL_WALK - 900 });
    }
    step(now + 1300, 0.05, false);
    expect(sim.motion).toBeUndefined();
  });
});

describe("leaps", () => {
  /** Steps a fight with a fixed hand, recording each run's kind as it starts. */
  function runs(id: string, reeling: (sim: FightSim) => boolean, ms = 30_000, topwater = false) {
    const runtime = makeFight(fish(id), fish(id).minWeight, 20, seeded(7), 1, "open", undefined, topwater);
    const kinds: boolean[] = [];
    let before = 0;
    for (let now = 0; now < ms; now += 20) {
      const outcome = runtime.step(now, 0.02, reeling(runtime.sim));
      if (runtime.sim.surge === 2 && before !== 2) kinds.push(runtime.sim.jump === true);
      before = runtime.sim.surge;
      if (outcome !== "fighting") break;
    }
    return { kinds, runtime };
  }

  it("makes a rainbow trout's first leap a long tail-walk, and only that one", () => {
    const runtime = makeFight(fish("rainbow-trout"), fish("rainbow-trout").minWeight, 20, seeded(7));
    const leaps: { walk: boolean; ms: number }[] = [];
    let start = 0;
    let before = 0;
    let leap = false;
    let walk = false;
    for (let now = 0; now < 30_000; now += 20) {
      if (runtime.step(now, 0.02, false) !== "fighting") break;
      if (runtime.sim.surge === 2 && before !== 2) {
        start = now;
        leap = runtime.sim.jump === true;
        walk = runtime.sim.tailWalk === true;
      }
      if (runtime.sim.surge !== 2 && before === 2 && leap) leaps.push({ walk, ms: now - start });
      before = runtime.sim.surge;
    }
    expect(leaps.length).toBeGreaterThan(1);
    expect(leaps.map((l) => l.walk)).toEqual([true, ...leaps.slice(1).map(() => false)]);
    expect(leaps[0]!.ms).toBeCloseTo(JUMP_MS * TAIL_WALK, -2);
    expect(leaps[1]!.ms).toBeCloseTo(JUMP_MS, -2);
  });

  it("makes every second run of a trout, bass or salmon a leap, and never a pike's", () => {
    const trout = runs("rainbow-trout", () => false).kinds;
    expect(trout.length).toBeGreaterThan(3);
    trout.forEach((leap, i) => expect(leap, `run ${i}`).toBe(i % 2 === 1));
    expect(runs("pike", () => false).kinds.some(Boolean)).toBe(false);
  });

  it("has a jumper hooked on a topwater lure leap on its first run and every second one after", () => {
    const bass = runs("largemouth-bass", () => false, 30_000, true).kinds;
    expect(bass.length).toBeGreaterThan(3);
    bass.forEach((leap, i) => expect(leap, `run ${i}`).toBe(i % 2 === 0));
    // A fish that never jumps stays down whatever it took.
    expect(runs("pike", () => false, 30_000, true).kinds.some(Boolean)).toBe(false);
  });

  it("keeps a jumper down in winter's cold water, even on a topwater", () => {
    const leaps = (cold: boolean, topwater: boolean) => {
      const runtime = makeFight(fish("largemouth-bass"), fish("largemouth-bass").minWeight, 20, seeded(7), 1, "open", undefined, topwater, false, cold);
      const kinds: boolean[] = [];
      let before = 0;
      for (let now = 0; now < 30_000; now += 20) {
        const outcome = runtime.step(now, 0.02, false);
        if (runtime.sim.surge === 2 && before !== 2) kinds.push(runtime.sim.jump === true);
        before = runtime.sim.surge;
        if (outcome !== "fighting") break;
      }
      return kinds;
    };
    for (const topwater of [false, true]) {
      expect(leaps(false, topwater).some(Boolean)).toBe(true);
      const cold = leaps(true, topwater);
      expect(cold.length).toBeGreaterThan(1);
      expect(cold.some(Boolean)).toBe(false);
    }
  });

  it("loads the rod into the red when the line is held through a leap, but bowing keeps it clean", () => {
    const held = runs("smallmouth-bass", (sim) => sim.jump === true && sim.surge === 2, 12_000).runtime;
    expect(held.performance.peakTension).toBeGreaterThanOrEqual(RED_TENSION);
    const bowed = runs("smallmouth-bass", () => false, 12_000).runtime;
    expect(bowed.performance.peakTension).toBeLessThan(RED_TENSION);
  });
});

describe("close call", () => {
  it("is a fish landed with tension at the edge of a snap or the line at the edge of an escape", () => {
    expect(isCloseCall({ peakTension: 0.9, maxLine: 1.1 })).toBe(false);
    expect(isCloseCall({ peakTension: 0.96, maxLine: 1 })).toBe(true);
    expect(isCloseCall({ peakTension: 0.3, maxLine: RUN_OUT_LINE })).toBe(true);
  });
});

describe("sulking on the bottom", () => {
  /** Plays slack until the fish digs in, and returns when it did. */
  function untilSulk(runtime: FightRuntime) {
    for (let now = 0; now < 30_000; now += 50) {
      runtime.step(now, 0.05, false);
      if (runtime.sim.sulk) return now;
    }
    throw new Error("never sulked");
  }

  it("digs a bottom feeder in after its second run, where reeling barely moves it and no line goes out", () => {
    const runtime = makeFight(fish("carp"), 10, 3, () => 0);
    const at = untilSulk(runtime);
    expect(runtime.sim.surge).toBe(0);
    const line = runtime.sim.line;
    runtime.step(at + 50, 0.05, false);
    expect(runtime.sim.line).toBe(line);
    runtime.step(at + 100, 0.05, true);
    expect(runtime.sim.sulk).toBe(true);
    expect(line - runtime.sim.line).toBeGreaterThan(0);
    expect(line - runtime.sim.line).toBeLessThan(0.14 * 0.05 * SULK_REEL * 2);
  });

  it("comes up when the angler eases off and pumps, or on its own after a while", () => {
    const pumped = makeFight(fish("carp"), 10, 3, () => 0);
    let now = untilSulk(pumped);
    for (const end = now + SULK_PUMP_SEC * 1000 + 50; now < end; now += 50) pumped.step(now, 0.05, false);
    expect(pumped.sim.sulk).toBe(true);
    pumped.step(now, 0.05, true);
    expect(pumped.sim.sulk).toBe(false);

    const waited = makeFight(fish("catfish"), 10, 3, () => 0);
    now = untilSulk(waited);
    waited.step(now + SULK_MS, 0.05, false);
    expect(waited.sim.sulk).toBe(false);
  });

  it.each(["catfish", "sturgeon"])("takes two pumps to lift a %s off the bottom", (id) => {
    const catfish = makeFight(fish(id), 10, 5, () => 0);
    let now = untilSulk(catfish);
    const pump = () => {
      for (const end = now + SULK_PUMP_SEC * 1000 + 50; now < end; now += 50) catfish.step(now, 0.05, false);
      catfish.step(now, 0.05, true);
      now += 50;
    };
    pump();
    expect(catfish.sim.sulk).toBe(true);
    expect(catfish.sim.lifting).toBe(true);
    pump();
    expect(catfish.sim.sulk).toBe(false);
    expect(catfish.sim.lifting).toBe(false);
  });

  it.each(["catfish", "sturgeon"])("lifts a %s in one pump from Strength 7", (id) => {
    const strong = makeFight(fish(id), 10, STRONG_LIFT_STRENGTH, () => 0);
    let now = untilSulk(strong);
    for (const end = now + SULK_PUMP_SEC * 1000 + 50; now < end; now += 50) strong.step(now, 0.05, false);
    expect(strong.sim.sulk).toBe(true);
    strong.step(now, 0.05, true);
    expect(strong.sim.sulk).toBe(false);
    expect(strong.sim.lifting).toBe(false);
    expect(liftsStickerInOne(id, STRONG_LIFT_STRENGTH)).toBe(true);
    expect(liftsStickerInOne(id, STRONG_LIFT_STRENGTH - 1)).toBe(false);
    expect(liftsStickerInOne("carp", 8)).toBe(false);
  });

  it("keeps a stuck catfish on the bottom, with no run, till it comes up on its own", () => {
    const catfish = makeFight(fish("catfish"), 10, 3, () => 0);
    const at = untilSulk(catfish);
    for (let now = at + 50; now < at + SULK_MS; now += 50) {
      catfish.step(now, 0.05, false);
      expect(catfish.sim.sulk).toBe(true);
      expect(catfish.sim.surge).toBe(0);
    }
    catfish.step(at + SULK_MS + 50, 0.05, false);
    expect(catfish.sim.sulk).toBe(false);
  });

  it("leaves every other fish to fight as before", () => {
    const runtime = makeFight(fish("largemouth-bass"), 3, 3, () => 0);
    for (let now = 0; now < 20_000; now += 50) {
      runtime.step(now, 0.05, false);
      expect(runtime.sim.sulk).toBeFalsy();
    }
  });
});

describe("runs into the weeds at the reeds", () => {
  /** Plays slack until the first run ends, steering against it the whole time or not at all. */
  function firstRun(runtime: FightRuntime, turn: boolean) {
    let ran = false;
    for (let now = 0; now < 30_000; now += 50) {
      const steer = turn && runtime.sim.surge === 2 ? (-runtime.sim.runSide as Steer) : 0;
      runtime.step(now, 0.05, false, steer);
      if (runtime.sim.surge === 2) ran = true;
      else if (ran && runtime.sim.surge === 0) return now;
    }
    throw new Error("never ran");
  }

  it("sends an unturned run into the weeds, where line comes in slowly and none goes out, until it comes free", () => {
    const runtime = makeFight(fish("pike"), 6, 3, () => 0, 1, "weeds");
    const at = firstRun(runtime, false);
    expect(runtime.sim.weeded).toBe(true);
    const line = runtime.sim.line;
    runtime.step(at + 50, 0.05, false);
    expect(runtime.sim.line).toBe(line);
    runtime.step(at + 100, 0.05, true);
    expect(line - runtime.sim.line).toBeGreaterThan(0);
    expect(line - runtime.sim.line).toBeLessThan(0.14 * 0.05 * WEED_REEL * 2);
    runtime.step(at + WEED_MS + 100, 0.05, false);
    expect(runtime.sim.weeded).toBe(false);
  });

  it("keeps a turned run out of the weeds, and open water never weeds a fish", () => {
    const turned = makeFight(fish("pike"), 6, 3, () => 0, 1, "weeds");
    firstRun(turned, true);
    expect(turned.sim.weeded).toBeFalsy();
    const open = makeFight(fish("pike"), 6, 3, () => 0);
    firstRun(open, false);
    expect(open.sim.weeded).toBeFalsy();
  });
});

describe("the inlet's current", () => {
  it("takes slack line out faster at the inlet than on open water", () => {
    const still = makeFight(fish("pike"), 6, 3, () => 0);
    const current = makeFight(fish("pike"), 6, 3, () => 0, 1, "current");
    still.step(0, 0.05, false);
    current.step(0, 0.05, false);
    still.step(50, 0.5, false);
    current.step(50, 0.5, false);
    expect(current.sim.line - 1).toBeCloseTo((still.sim.line - 1) * CURRENT_DRIFT);
  });

  it("takes slack line out faster still when the inlet runs swollen", () => {
    const current = makeFight(fish("pike"), 6, 3, () => 0, 1, "current");
    const flood = makeFight(fish("pike"), 6, 3, () => 0, 1, "current", undefined, false, false, false, false, true);
    current.step(0, 0.05, false);
    flood.step(0, 0.05, false);
    current.step(50, 0.5, false);
    flood.step(50, 0.5, false);
    expect(flood.sim.line - 1).toBeCloseTo((current.sim.line - 1) * FLOOD_DRIFT);
  });

  it("swells the inlet with spring's melt or rain", () => {
    expect(floodedInlet("inlet", "spring", "clear")).toBe(true);
    expect(floodedInlet("inlet", "summer", "rain")).toBe(true);
    expect(floodedInlet("inlet", "summer", "clear")).toBe(false);
    expect(floodedInlet("reeds", "spring", "rain")).toBe(false);
  });

  it("gives the reeds weeds and the inlet a current", () => {
    expect(fightWater("reeds")).toBe("weeds");
    expect(fightWater("inlet")).toBe("current");
    expect(fightWater("dropoff")).toBe("deep");
    expect(fightWater("point")).toBe("rocks");
    expect(fightWater("dock")).toBe("pilings");
    expect(fightWater("shore")).toBe("open");
    expect(fightWater("open")).toBe("boat");
  });

  it("makes a fight tight to the lily pads a weed fight, and one tight to the log a log fight from the bank", () => {
    expect(fightWater("dropoff", true)).toBe("weeds");
    expect(fightWater("shore", false, true)).toBe("log");
    expect(fightWater("point", true, true)).toBe("weeds");
    expect(fightWater("open", false, true)).toBe("boat");
  });
});

describe("a run from the boat", () => {
  const runLine = (water: "open" | "boat", wind?: "breezy" | "strong") => {
    const f = makeFight(fish("pike"), 6, 3, () => 0, 1, water, wind);
    let now = 0;
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false);
    const before = f.sim.line;
    f.step((now += 50), 0.2, false);
    return { run: f.sim.line - before };
  };

  it("takes out less line, since the boat swings to follow it", () => {
    expect(runLine("boat").run).toBeGreaterThan(0);
    expect(runLine("boat").run).toBeCloseTo(runLine("open").run * BOAT_RUN);
  });

  it("takes out more of it in a strong wind, when the hull can't follow as well", () => {
    expect(runLine("boat", "strong").run).toBeCloseTo(runLine("open", "strong").run * STRONG_WIND_BOAT_RUN);
    expect(runLine("boat", "strong").run).toBeGreaterThan(runLine("boat").run);
    expect(runLine("boat", "breezy").run).toBeCloseTo(runLine("open", "breezy").run * BOAT_RUN);
  });

  it("leaves line drifting between runs as it is from the bank", () => {
    const open = makeFight(fish("pike"), 6, 3, () => 0, 1, "open");
    const boat = makeFight(fish("pike"), 6, 3, () => 0, 1, "boat");
    open.step(0, 0.5, false);
    boat.step(0, 0.5, false);
    expect(boat.sim.line).toBeCloseTo(open.sim.line);
  });
});

describe("the reel's drag", () => {
  /** Steps to the first run on the given drag, then a while into it, and returns how much line and tension it moved. */
  const run = (drag: Drag, reeling: boolean, ms = 200, id = "pike", weight = 6) => {
    const f = makeFight(fish(id), weight, 3, () => 0);
    let now = 0;
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false, 0, drag);
    const line = f.sim.line;
    const tension = f.sim.tension;
    for (let at = 0; at < ms && f.sim.surge === 2; at += 50) f.step((now += 50), 0.05, reeling, 0, drag);
    return { line: f.sim.line - line, tension: f.sim.tension - tension, end: f.sim.tension, runtime: f, now };
  };

  it("lets a run take more line off a light drag and less off a heavy one", () => {
    const normal = run("normal", false).line;
    expect(normal).toBeGreaterThan(0);
    expect(run("light", false).line).toBeCloseTo(normal * DRAG_RUN_LINE.light);
    expect(run("heavy", false).line).toBeCloseTo(normal * DRAG_RUN_LINE.heavy);
  });

  it("loads a turning reel harder on a heavy drag and softer on a light one, which slips line even so", () => {
    const normal = run("normal", true, 50);
    expect(run("heavy", true, 50).tension).toBeGreaterThan(normal.tension);
    const light = run("light", true, 50);
    expect(light.tension).toBeLessThan(normal.tension);
    expect(light.line).toBeGreaterThan(normal.line);
    expect(DRAG_RUN_PULL.heavy).toBeGreaterThan(1);
  });

  it("loads the line through a run against a heavy drag even with the reel let go, never past the cap", () => {
    const heavy = run("heavy", false, 3000, "carp", 20);
    expect(heavy.end).toBeGreaterThan(0.3);
    expect(heavy.end).toBeLessThanOrEqual(HEAVY_DRAG_CAP);
    expect(HEAVY_DRAG_CAP).toBeLessThan(FRAYED_SNAP);
    expect(run("normal", false, 3000, "carp", 20).end).toBe(0);
  });

  it("takes the drag as it stood when the run began, so turning it mid-run waits for the next run", () => {
    const f = makeFight(fish("pike"), 6, 3, () => 0);
    let now = 0;
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false, 0, "normal");
    const before = f.sim.line;
    f.step((now += 50), 0.05, false, 0, "heavy");
    const normal = run("normal", false, 50).line;
    expect(f.sim.line - before).toBeCloseTo(normal, 6);
  });

  it("eases at once mid-run, so a run started on a heavy drag takes a normal drag's line from the turn", () => {
    const f = makeFight(fish("pike"), 6, 3, () => 0);
    let now = 0;
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false, 0, "heavy");
    const before = f.sim.line;
    f.step((now += 50), 0.05, false, 0, "normal");
    const normal = run("normal", false, 50).line;
    expect(normal).toBeGreaterThan(run("heavy", false, 50).line);
    expect(f.sim.line - before).toBeCloseTo(normal, 6);
    // Turned back up, it waits for the next run again.
    const eased = f.sim.line;
    f.step((now += 50), 0.05, false, 0, "heavy");
    expect(f.sim.line - eased).toBeCloseTo(normal, 6);
  });

  it("goes round from light to heavy and back", () => {
    expect(nextDrag("light")).toBe("normal");
    expect(nextDrag("normal")).toBe("heavy");
    expect(nextDrag("heavy")).toBe("light");
  });

  it("still lands every fish at either end for an angler who follows the card", () => {
    for (const drag of ["light", "heavy"] as const) {
      for (const species of FISH) {
        for (const weight of weights(species)) {
          const results = SEEDS.slice(0, 4).map((seed) => play(species, weight, seed, releaseOnTelegraph, REACTION_FRAMES, FRAME_SEC, drag).outcome);
          expect(results.filter((outcome) => outcome === "landed").length, `${drag} ${species.id} ${weight}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});

describe("a second wind", () => {
  it("comes to a big fish of its kind, not a small one nor a panfish", () => {
    expect(findsSecondWind(fish("pike"), fish("pike").maxWeight)).toBe(true);
    expect(findsSecondWind(fish("pike"), fish("pike").minWeight)).toBe(false);
    expect(findsSecondWind(fish("perch"), fish("perch").maxWeight)).toBe(false);
  });

  it("lifts a big fish tired between runs once, and sends it off on a run after a moment", () => {
    const pike = fish("pike");
    const f = makeFight(pike, pike.maxWeight, 10, () => 0);
    let now = 0;
    let winds = 0;
    let gathered: number | null = null;
    let outcome: FightOutcome = "fighting";
    for (let i = 0; i < 2400 && outcome === "fighting"; i++) {
      const was = f.sim.secondWind;
      const before = f.sim.stamina;
      outcome = f.step((now += 50), 0.05, f.sim.surge !== 2 && f.sim.tension < 0.6);
      if (f.sim.secondWind && !was) {
        winds += 1;
        expect(before).toBeLessThan(SECOND_WIND_AT);
        expect(f.sim.stamina).toBeCloseTo(before + SECOND_WIND_GAIN, 1);
        expect(f.sim.surge).toBe(0);
        expect(f.performance.secondWind).toBeUndefined();
        gathered = now;
      }
      if (gathered !== null && f.sim.surge === 1) {
        expect(now - gathered).toBeGreaterThanOrEqual(SECOND_WIND_GATHER_MS);
        expect(f.sim.secondWind).toBe(true);
        gathered = null;
      }
    }
    expect(winds).toBe(1);
    expect(outcome).toBe("landed");
    expect(f.performance.secondWind).toBe(true);
  });

  it("never comes to a small fish", () => {
    const pike = fish("pike");
    const f = makeFight(pike, pike.minWeight, 10, () => 0);
    let now = 0;
    for (let i = 0; i < 2400 && f.sim.line > 0.05; i++) f.step((now += 50), 0.05, f.sim.surge !== 2 && f.sim.tension < 0.6);
    expect(f.performance.secondWind).toBeUndefined();
  });
});

describe("runs at the drop-off", () => {
  /** Reels through the first run and returns the tension and stamina it ended with. */
  function throughFirstRun(runtime: FightRuntime) {
    let ran = false;
    for (let now = 0; now < 30_000; now += 50) {
      runtime.step(now, 0.05, runtime.sim.surge !== 2);
      if (runtime.sim.surge === 2) ran = true;
      else if (ran) return runtime.sim.stamina;
    }
    throw new Error("never ran");
  }

  it("dives harder and tires the fish faster than on open water", () => {
    const open = makeFight(fish("pike"), 6, 3, () => 0);
    const deep = makeFight(fish("pike"), 6, 3, () => 0, 1, "deep");
    expect(throughFirstRun(deep)).toBeLessThan(throughFirstRun(open));
    const pullOpen = makeFight(fish("pike"), 6, 3, () => 0);
    const pullDeep = makeFight(fish("pike"), 6, 3, () => 0, 1, "deep");
    const at: number[] = [];
    for (const runtime of [pullOpen, pullDeep]) {
      let now = 0;
      for (; runtime.sim.surge !== 2 && now < 30_000; now += 50) runtime.step(now, 0.05, false);
      at.push(now);
    }
    const before = [pullOpen.sim.tension, pullDeep.sim.tension];
    pullOpen.step(at[0]!, 0.05, true);
    pullDeep.step(at[1]!, 0.05, true);
    expect(pullDeep.sim.tension - before[1]!).toBeGreaterThan(pullOpen.sim.tension - before[0]!);
    expect(pullDeep.sim.diving).toBe(true);
    expect(pullOpen.sim.diving).toBe(false);
  });

  it("lets a walleye dive on its runs in open water, not over the rocks or in the current", () => {
    const divesOn = (water: "boat" | "rocks" | "current") => {
      const walleye = makeFight(fish("walleye"), 4, 3, () => 0, 1, water);
      let now = 0;
      for (; walleye.sim.surge !== 2 && now < 30_000; now += 50) walleye.step(now, 0.05, false);
      walleye.step(now, 0.05, false);
      return walleye.sim.diving;
    };
    expect(DIVERS.has("walleye")).toBe(true);
    expect(divesOn("boat")).toBe(true);
    expect(divesOn("rocks")).toBe(false);
    expect(divesOn("current")).toBe(false);
  });
});

describe("a frayed line", () => {
  it("snaps short of full tension, where a sound line holds", () => {
    const frayed = makeFight(fish("perch"), 0.8, 2, () => 0, 1, "open", undefined, false, false, false, false, false, true);
    const sound = makeFight(fish("perch"), 0.8, 2, () => 0, 1, "open");
    expect(frayed.sim.frayed).toBe(true);
    expect(sound.sim.frayed).toBeUndefined();
    for (const runtime of [frayed, sound]) runtime.sim.tension = (FRAYED_SNAP + 1) / 2;
    expect(frayed.step(1, 0, false)).toBe("snapped");
    expect(sound.step(1, 0, false)).toBe("fighting");
  });
});

describe("a line held past the red at level 14", () => {
  it("snaps at its own strain, while a frayed line still snaps at FRAYED_SNAP", () => {
    const usual = makeFight(fish("perch"), 0.8, 2, () => 0, 1, "open");
    const held = makeFight(fish("perch"), 0.8, 2, () => 0, 1, "open", undefined, false, false, false, false, false, false, false, 1.05);
    const heldFrayed = makeFight(fish("perch"), 0.8, 2, () => 0, 1, "open", undefined, false, false, false, false, false, true, false, 1.05);
    for (const runtime of [usual, held, heldFrayed]) runtime.sim.tension = 1.02;
    expect(usual.step(1, 0, false)).toBe("snapped");
    expect(held.step(1, 0, false)).toBe("fighting");
    expect(heldFrayed.step(1, 0, false)).toBe("snapped");
  });
});

describe("a pike's teeth", () => {
  /** Plays a careful fight to the given second, or to its end. */
  function playTo(runtime: FightRuntime, sec: number) {
    let outcome: FightOutcome = "fighting";
    for (let now = 0; outcome === "fighting" && now < sec * 1000; now += 50) {
      outcome = runtime.step(now, 0.05, runtime.sim.surge !== 2 && runtime.sim.tension < 0.6);
    }
    return outcome;
  }
  const swallowed = (id: string) => makeFight(fish(id), 4, 3, seeded(5), 1, "open", undefined, false, true, false, false, false, false, true);

  it("fray the line it swallowed once the fight runs past TEETH_SEC", () => {
    const pike = swallowed("pike");
    playTo(pike, TEETH_SEC - 1);
    expect(pike.sim.frayed).toBeUndefined();
    expect(playTo(pike, TEETH_SEC + 0.5)).toBe("fighting");
    expect(pike.sim.frayed).toBe(true);
    expect(pike.sim.bitten).toBe(true);
    expect(pike.performance.bitten).toBe(true);
    // From then on it snaps short of full tension.
    pike.sim.tension = (FRAYED_SNAP + 1) / 2;
    expect(pike.step((TEETH_SEC + 1) * 1000, 0, false)).toBe("snapped");
  });

  it("leave a lip-hooked pike's line, and a swallowing fish without teeth, sound", () => {
    const lipped = makeFight(fish("pike"), 4, 3, seeded(5), 1, "open");
    const perch = makeFight(fish("perch"), 0.8, 3, seeded(5), 1, "open", undefined, false, true, false, false, false, false, true);
    for (const runtime of [lipped, perch]) {
      playTo(runtime, TEETH_SEC + 2);
      expect(runtime.sim.bitten).toBeUndefined();
      expect(runtime.performance.bitten).toBeUndefined();
    }
  });

  it("are the pike's and the muskies'", () => {
    expect([...TOOTHY].sort()).toEqual(["ghost-pike", "pike", "tiger-muskie"]);
  });
});

describe("runs off the point", () => {
  /** How much one reeling step, past the run's opening grace, loads the line. */
  function runPull(water: "open" | "rocks", steer: Steer) {
    const runtime = makeFight(fish("lake-whitefish"), 2, 3, () => 0, 1, water);
    let now = 0;
    for (; runtime.sim.surge !== 2 && now < 30_000; now += 50) runtime.step(now, 0.05, false);
    for (let i = 0; i < 7; i++, now += 50) runtime.step(now, 0.05, false);
    const before = runtime.sim.tension;
    runtime.step(now, 0.05, true, steer === 0 ? 0 : (-runtime.sim.runSide as Steer));
    expect(runtime.sim.surge).toBe(2);
    expect(runtime.sim.rocky).toBe(water === "rocks" && steer === 0);
    return runtime.sim.tension - before;
  }

  it("loads the line harder on a run left unturned, and no harder on a turned one", () => {
    expect(runPull("rocks", 0)).toBeGreaterThan(runPull("open", 0));
    expect(runPull("rocks", 1)).toBeCloseTo(runPull("open", 1));
  });
});

describe("keeping a fish clear of the reeds' weeds and the point's rocks", () => {
  /** Plays two runs, turning them or not, reeling between and through them, and returns what the landed card would note. */
  function twoRuns(water: "weeds" | "rocks" | "pilings" | "log" | "open", turn: boolean, read: "clearOf" | "scuffed" = "clearOf") {
    const runtime = makeFight(fish("lake-whitefish"), 2, 3, () => 0, 1, water);
    let runs = 0;
    let was = runtime.sim.surge;
    for (let now = 0; now < 60_000 && runs < 2; now += 50) {
      const steer = turn && runtime.sim.surge === 2 ? (-runtime.sim.runSide as Steer) : 0;
      if (runtime.step(now, 0.05, runtime.sim.surge !== 1 && runtime.sim.tension < 0.6, steer) !== "fighting") break;
      if (was === 2 && runtime.sim.surge === 0) runs += 1;
      was = runtime.sim.surge;
    }
    expect(runs).toBe(2);
    return runtime.performance[read];
  }

  it("frays the line on runs dragged over the rocks or round a piling, and not on turned ones or in the weeds", () => {
    expect(twoRuns("rocks", false, "scuffed")).toBe(true);
    expect(twoRuns("pilings", false, "scuffed")).toBe(true);
    expect(twoRuns("log", false, "scuffed")).toBe(true);
    expect(twoRuns("rocks", true, "scuffed")).toBeFalsy();
    expect(twoRuns("log", true, "scuffed")).toBeFalsy();
    expect(twoRuns("pilings", true, "scuffed")).toBeFalsy();
    expect(twoRuns("weeds", false, "scuffed")).toBeFalsy();
    expect(twoRuns("open", false, "scuffed")).toBeFalsy();
  });

  it("notes runs turned clear of them, and not runs that went in", () => {
    expect(twoRuns("weeds", true)).toBe("weeds");
    expect(twoRuns("weeds", false)).toBeUndefined();
    expect(twoRuns("rocks", true)).toBe("rocks");
    expect(twoRuns("rocks", false)).toBeUndefined();
    expect(twoRuns("pilings", true)).toBe("pilings");
    expect(twoRuns("pilings", false)).toBeUndefined();
    expect(twoRuns("log", true)).toBe("log");
    expect(twoRuns("log", false)).toBeUndefined();
    expect(twoRuns("open", true)).toBeUndefined();
  });
});

describe("the far rock from the boat", () => {
  it("frays the line on an unturned run dragged round the rock, keeping the boat's own fight, and notes runs turned clear", () => {
    const twoRuns = (farRock: boolean, turn: boolean) => {
      const runtime = makeFight(fish("lake-whitefish"), 2, 3, () => 0, 1, "boat", undefined, false, false, false, false, false, false, false, 1, 1, false, { farRock });
      let runs = 0;
      let was = runtime.sim.surge;
      let rocky = false;
      for (let now = 0; now < 60_000 && runs < 2; now += 50) {
        const steer = turn && runtime.sim.surge === 2 ? (-runtime.sim.runSide as Steer) : 0;
        if (runtime.step(now, 0.05, runtime.sim.surge !== 1 && runtime.sim.tension < 0.6, steer) !== "fighting") break;
        rocky ||= runtime.sim.rocky === true;
        if (was === 2 && runtime.sim.surge === 0) runs += 1;
        was = runtime.sim.surge;
      }
      return { scuffed: runtime.performance.scuffed, clearOf: runtime.performance.clearOf, rocky };
    };
    expect(twoRuns(true, false)).toMatchObject({ scuffed: true, rocky: true });
    const turned = twoRuns(true, true);
    expect(turned.clearOf).toBe("rocks");
    expect(turned.scuffed).toBeFalsy();
    expect(twoRuns(false, false)).toMatchObject({ rocky: false });
    expect(twoRuns(false, false).scuffed).toBeFalsy();
  });

  it("still takes a run's line at the boat's share", () => {
    const runLine = (farRock: boolean) => {
      const f = makeFight(fish("pike"), 6, 3, () => 0, 1, "boat", undefined, false, false, false, false, false, false, false, 1, 1, false, { farRock });
      let now = 0;
      while (f.sim.surge !== 2) f.step((now += 50), 0.05, false);
      const before = f.sim.line;
      f.step((now += 50), 0.2, false);
      return f.sim.line - before;
    };
    expect(runLine(true)).toBeCloseTo(runLine(false));
  });
});

describe("duckweed on the line", () => {
  it("reels in slower under a ball of weed until the first run strips it off", () => {
    const fight = (weedBall: boolean) => makeFight(fish("largemouth-bass"), 3, 3, () => 0, 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, false, { weedBall });
    const plain = fight(false);
    const weedy = fight(true);
    expect(weedy.sim.weedBall).toBe(true);
    plain.step(50, 0.2, true);
    weedy.step(50, 0.2, true);
    expect(1 - weedy.sim.line).toBeCloseTo((1 - plain.sim.line) * WEED_BALL_REEL);
    let now = 50;
    let was = weedy.sim.surge;
    while (!(was === 2 && weedy.sim.surge === 0)) {
      was = weedy.sim.surge;
      weedy.step((now += 50), 0.05, false);
    }
    expect(weedy.sim.weedBall).toBe(false);
  });
});

describe("the point's rock edge", () => {
  it("sends a fish hooked along the edge diving off the ledge, as at the drop-off, clear of the rocks", () => {
    const firstRun = (edge: boolean) => {
      const f = makeFight(fish("smallmouth-bass"), 2, 3, () => 0, 1, "rocks", undefined, false, false, false, false, false, false, false, 1, 1, false, { edge });
      let now = 0;
      while (f.sim.surge !== 2) f.step((now += 50), 0.05, false);
      f.step((now += 50), 0.05, false);
      return { diving: f.sim.diving === true, rocky: f.sim.rocky === true };
    };
    // Past the shallow rocks it dives instead of dragging the line over them.
    expect(firstRun(true)).toEqual({ diving: true, rocky: false });
    expect(firstRun(false)).toEqual({ diving: false, rocky: true });
  });
});

describe("an egg raider on the sunfish beds", () => {
  /** How long the first run lasts. */
  const firstRun = (id: string, bed: boolean) => {
    const f = makeFight(fish(id), fish(id).minWeight, 3, () => 0, 1, "pilings", undefined, false, false, false, false, false, false, false, 1, 1, false, { bed });
    let now = 0;
    while (f.sim.surge !== 2) f.step((now += 10), 0.01, false);
    const start = now;
    while (f.sim.surge === 2) f.step((now += 10), 0.01, false);
    return now - start;
  };

  it("makes a raider's first run the long one as it bolts from the guarding sunfish, and leaves other fish as they are", () => {
    expect(firstRun("smallmouth-bass", true)).toBeCloseTo(firstRun("smallmouth-bass", false) * FIRST_RUN_LONGER, -2);
    expect(firstRun("crappie", true)).toBe(firstRun("crappie", false));
  });
});

describe("a foam lane on a windy day", () => {
  it("drifts a slack line out faster still between runs, and not on a calm day", () => {
    const drift = (wind: "breezy" | undefined, foam: boolean) => {
      const f = makeFight(fish("pike"), 6, 3, () => 0, 1, "open", wind, false, false, false, false, false, false, false, 1, 1, false, { foam });
      f.step(0, 0.5, false);
      return f.sim.line - 1;
    };
    expect(drift("breezy", true)).toBeCloseTo(drift("breezy", false) * FOAM_DRIFT);
    expect(drift(undefined, true)).toBeCloseTo(drift(undefined, false));
  });
});

describe("the lantern's light at the net", () => {
  it("makes any netted fish bolt once on first seeing the net, as a net-shy carp does", () => {
    const atNet = (lantern: boolean) => {
      const f = makeFight(fish("pike"), 6, 10, () => 0, 1, "pilings", undefined, false, false, false, false, false, false, false, 1, 1, true, { lantern });
      f.sim.line = 0.01;
      f.sim.stamina = 0.1;
      let now = 0;
      while (!f.sim.netting && now < 30_000) f.step((now += 50), 0.05, true);
      for (let at = 0; at < NET_SHY_MS + 200; at += 50) f.step((now += 50), 0.05, false);
      return f.sim.shyBolt === true;
    };
    expect(atNet(true)).toBe(true);
    expect(atNet(false)).toBe(false);
  });
});

describe("fired up on the fry", () => {
  it("doesn't tire on its first run, and tires as usual after", () => {
    const afterRuns = (fired: boolean, runs: number) => {
      const f = makeFight(fish("pike"), 6, 3, () => 0, 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, false, { fired });
      let now = 0;
      let done = 0;
      let was = f.sim.surge;
      while (done < runs) {
        f.step((now += 50), 0.05, false);
        if (was === 2 && f.sim.surge === 0) done += 1;
        was = f.sim.surge;
      }
      return f.sim.stamina;
    };
    expect(afterRuns(true, 1)).toBeGreaterThan(afterRuns(false, 1));
    expect(afterRuns(true, 1)).toBe(1);
    expect(afterRuns(true, 2)).toBeLessThan(1);
  });
});

describe("the line on the reel", () => {
  const strained = (lineSnap: number, frayed: boolean, tension: number) => {
    const f = makeFight(fish("pike"), 6, 3, () => 0, 1, "open", undefined, false, false, false, false, false, frayed, false, 1, 1, false, { lineSnap });
    f.sim.tension = tension;
    return f.step(0, 0.001, false);
  };

  it("snaps a light line sooner and holds more on a heavy one, frayed or sound", () => {
    expect(strained(0.9, false, 0.92)).toBe("snapped");
    expect(strained(1, false, 0.92)).toBe("fighting");
    expect(strained(1.1, false, 1.05)).toBe("fighting");
    expect(strained(1.1, true, 0.95)).toBe("fighting");
    expect(strained(1, true, 0.95)).toBe("snapped");
  });

  it("keeps a run's opening moments short of the snap on a light line", () => {
    const f = makeFight(fish("pike"), 6, 3, () => 0, 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, false, { lineSnap: 0.9 });
    let now = 0;
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false);
    let outcome = "fighting";
    for (let at = 0; at < 250; at += 50) outcome = f.step((now += 50), 0.05, true);
    expect(outcome).toBe("fighting");
  });
});

describe("light line on the drag", () => {
  const LIGHT: FightCover = { lineSnap: LINE_SNAP.light, lightLine: true };
  /** Plays to the first run on the given drag, then through it reeling or let go, and says how it went. */
  const firstRun = (drag: Drag, reeling: boolean, cover: FightCover, id = "pike", weight = 6, frayed = false) => {
    const f = makeFight(fish(id), weight, 3, () => 0.5, 1, "open", undefined, false, false, false, false, false, frayed, false, 1, 1, false, cover);
    let now = 0;
    let outcome: FightOutcome = "fighting";
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false, 0, drag);
    const line = f.sim.line;
    let peak = 0;
    while (outcome === "fighting" && f.sim.surge === 2) {
      outcome = f.step((now += 50), 0.05, reeling, 0, drag);
      if (f.sim.surge === 2) peak = Math.max(peak, f.sim.tension);
    }
    return { outcome, peak, line: f.sim.line - line };
  };

  it("holds a run reeled against a light drag just short of light line's snap, and lets it take line instead", () => {
    const light = firstRun("light", true, LIGHT, "carp", 20);
    expect(light.outcome).toBe("fighting");
    expect(light.peak).toBeCloseTo(LINE_SNAP.light - LIGHT_LINE_SLIP_SHORT);
    expect(light.line).toBeGreaterThan(0);
    expect(firstRun("normal", true, LIGHT, "carp", 20).outcome).toBe("snapped");
    expect(firstRun("light", true, { lineSnap: 1 }, "carp", 20).outcome).toBe("snapped");
    const frayed = firstRun("light", true, LIGHT, "carp", 20, true);
    expect(frayed.outcome).toBe("fighting");
    expect(frayed.peak).toBeCloseTo(FRAYED_SNAP * LINE_SNAP.light - LIGHT_LINE_SLIP_SHORT);
  });

  it("snaps light line on a strong fresh run let go against a heavy drag, though a sound standard line holds", () => {
    expect(firstRun("heavy", false, LIGHT, "carp", 20).outcome).toBe("snapped");
    const standard = firstRun("heavy", false, {}, "carp", 20);
    expect(standard.outcome).toBe("fighting");
    expect(standard.peak).toBeLessThanOrEqual(HEAVY_DRAG_CAP);
  });

  it("saves light line from a strong run on a heavy drag when the drag is eased mid-run", () => {
    const f = makeFight(fish("carp"), 20, 3, () => 0.5, 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, false, LIGHT);
    let now = 0;
    let outcome: FightOutcome = "fighting";
    let drag: Drag = "heavy";
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false, 0, drag);
    while (outcome === "fighting" && f.sim.surge === 2) {
      if (f.sim.tension >= LINE_SNAP.light / 2) drag = "light";
      outcome = f.step((now += 50), 0.05, false, 0, drag);
    }
    expect(drag).toBe("light");
    expect(outcome).toBe("fighting");
  });

  it("lets a small fish's runs against a heavy drag load light line without snapping it", () => {
    const perch = fish("perch");
    expect(play(perch, perch.minWeight, 1, releaseOnTelegraph, REACTION_FRAMES, FRAME_SEC, "heavy", LIGHT).outcome).toBe("landed");
  });

  it("still lands every fish on light line and a light drag for an angler who follows the card", () => {
    for (const species of FISH) {
      for (const weight of weights(species)) {
        const results = SEEDS.slice(0, 4).map((seed) => play(species, weight, seed, releaseOnTelegraph, REACTION_FRAMES, FRAME_SEC, "light", LIGHT).outcome);
        expect(results.filter((outcome) => outcome === "landed").length, `${species.id} ${weight}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe("the dock's pilings", () => {
  /** Lets one run go unturned, then reels or rests through the calm after it. */
  function afterRun(water: "pilings" | "open", turn: boolean, reel: boolean) {
    const runtime = makeFight(fish("lake-whitefish"), 2, 3, () => 0, 1, water);
    let was = runtime.sim.surge;
    let now = 0;
    for (; now < 60_000; now += 50) {
      const steer = turn && runtime.sim.surge === 2 ? (-runtime.sim.runSide as Steer) : 0;
      runtime.step(now, 0.05, false, steer);
      if (was === 2 && runtime.sim.surge === 0) break;
      was = runtime.sim.surge;
    }
    const start = { line: runtime.sim.line, tension: runtime.sim.tension, wrapped: runtime.sim.wrapped === true };
    for (let t = 0; t < 10; t += 1) runtime.step((now += 50), 0.05, reel);
    return { start, line: runtime.sim.line, tension: runtime.sim.tension, runtime, now };
  }

  it("wraps the line round a piling after a run nobody turned, and not after a turned one", () => {
    expect(afterRun("pilings", false, false).start.wrapped).toBe(true);
    expect(afterRun("pilings", true, false).start.wrapped).toBe(false);
    expect(afterRun("open", false, false).start.wrapped).toBe(false);
  });

  it("wins no line while wrapped, and reeling against it loads the line", () => {
    const wrapped = afterRun("pilings", false, true);
    const open = afterRun("open", false, true);
    expect(wrapped.line).toBeCloseTo(wrapped.start.line);
    expect(open.line).toBeLessThan(open.start.line);
    expect(wrapped.tension - wrapped.start.tension).toBeCloseTo(open.tension - open.start.tension + WRAP_PULL * 0.5);
  });

  it("swings free once the wrap's time is up", () => {
    const { runtime, now } = afterRun("pilings", false, false);
    runtime.step(now + WRAP_MS, 0.05, false);
    expect(runtime.sim.wrapped).toBe(false);
  });
});

describe("a walleye's head shake", () => {
  /** Rests through the first run, then reels or rests through the calm after it; returns the shake's ticks and the calm's peak tension. */
  function calmAfterRun(id: string, reel: boolean) {
    const runtime = makeFight(fish(id), 3, 3, () => 0);
    let ran = false;
    let shakeTicks = 0;
    let peak = 0;
    for (let now = 0; now < 30_000; now += 20) {
      const calm = ran && runtime.sim.surge === 0;
      runtime.step(now, 0.02, calm && reel);
      if (runtime.sim.surge === 2) ran = true;
      else if (ran && runtime.sim.surge === 1) return { shakeTicks, peak, eased: runtime.performance.easedShakes ?? 0 };
      if (calm) {
        if (runtime.sim.shake) shakeTicks += 1;
        peak = Math.max(peak, runtime.sim.tension);
      }
    }
    throw new Error("never ran twice");
  }

  it("shakes its head once in the calm after a run, and other fish don't", () => {
    const { shakeTicks } = calmAfterRun("walleye", false);
    expect(shakeTicks * 20).toBeGreaterThanOrEqual(SHAKE_MS - 40);
    expect(shakeTicks * 20).toBeLessThanOrEqual(SHAKE_MS + 40);
    expect(calmAfterRun("pike", false).shakeTicks).toBe(0);
  });

  it("sends a line reeled through the shake into the red, after a moment's grace", () => {
    expect(calmAfterRun("walleye", true).peak).toBeGreaterThanOrEqual(RED_TENSION);
    expect(calmAfterRun("pike", true).peak).toBeLessThan(RED_TENSION);
    expect(SHAKE_GRACE_SEC).toBeGreaterThan(JUMP_GRACE_SEC);
  });

  it("counts a shake the angler eased off for, and not one reeled through", () => {
    expect(calmAfterRun("walleye", false).eased).toBe(1);
    expect(calmAfterRun("walleye", true).eased).toBe(0);
  });
});

describe("a brook trout's dart", () => {
  /** Plays the first run, steering against the side it started on or against wherever it is heading now; returns each tick's side. */
  function firstRun(id: string, steerBy: "start" | "now") {
    const runtime = makeFight(fish(id), 1.5, 3, () => 0);
    const sides: number[] = [];
    let start: -1 | 1 | null = null;
    let turnedLate = false;
    for (let now = 0; now < 30_000; now += 20) {
      if (runtime.sim.surge === 2 && start === null) start = runtime.sim.runSide;
      const side = steerBy === "start" ? start : runtime.sim.runSide;
      const steer = runtime.sim.surge === 2 && side !== null ? (-side as Steer) : 0;
      runtime.step(now, 0.02, false, steer);
      if (runtime.sim.surge === 2) {
        sides.push(runtime.sim.runSide);
        if (runtime.sim.darted && runtime.sim.turning) turnedLate = true;
      } else if (sides.length > 0) return { sides, turnedLate, followed: runtime.performance.followedDarts ?? 0 };
    }
    throw new Error("never ran");
  }

  it("cuts back the other way halfway through a run, and other fish run straight", () => {
    const { sides } = firstRun("brook-trout", "now");
    const flip = sides.findIndex((side) => side !== sides[0]);
    expect(flip).toBeGreaterThan(sides.length * 0.3);
    expect(flip).toBeLessThan(sides.length * 0.7);
    expect(sides.slice(flip).every((side) => side === sides[flip])).toBe(true);
    expect(new Set(firstRun("smallmouth-bass", "now").sides).size).toBe(1);
  });

  it("is only turned after the dart by an angler who switches sides", () => {
    expect(firstRun("brook-trout", "now").turnedLate).toBe(true);
    expect(firstRun("brook-trout", "start").turnedLate).toBe(false);
    expect(firstRun("brook-trout", "now").followed).toBe(1);
    expect(firstRun("brook-trout", "start").followed).toBe(0);
  });
});

describe("a largemouth bass in cover", () => {
  /** Lets the first run go unturned and returns when it ends. */
  function firstRunEnd(runtime: FightRuntime) {
    let was = runtime.sim.surge;
    for (let now = 0; now < 60_000; now += 50) {
      runtime.step(now, 0.05, false);
      if (was === 2 && runtime.sim.surge === 0) return now;
      was = runtime.sim.surge;
    }
    throw new Error("never ran");
  }

  it.each([
    ["weeds", "weeded", WEED_MS],
    ["pilings", "wrapped", WRAP_MS],
  ] as const)("stays buried in the %s longer than another fish, and doesn't run till it comes out", (water, flag, ms) => {
    const bass = makeFight(fish("largemouth-bass"), 4, 3, () => 0, 1, water);
    const at = firstRunEnd(bass);
    expect(bass.sim[flag]).toBe(true);
    for (let now = at + 50; now < at + ms * COVER_HOLD - 50; now += 50) {
      bass.step(now, 0.05, false);
      expect(bass.sim.surge).toBe(0);
    }
    expect(bass.sim[flag]).toBe(true);
    bass.step(at + ms * COVER_HOLD + 50, 0.05, false);
    expect(bass.sim[flag]).toBe(false);

    const smallmouth = makeFight(fish("smallmouth-bass"), 4, 3, () => 0, 1, water);
    const end = firstRunEnd(smallmouth);
    smallmouth.step(end + ms + 50, 0.05, false);
    expect(smallmouth.sim[flag]).toBe(false);
  });
});

describe("heavy line in cover", () => {
  /** Lets the first run go unturned and returns when it ends. */
  function firstRunEnd(runtime: FightRuntime) {
    let was = runtime.sim.surge;
    for (let now = 0; now < 60_000; now += 50) {
      runtime.step(now, 0.05, false);
      if (was === 2 && runtime.sim.surge === 0) return now;
      was = runtime.sim.surge;
    }
    throw new Error("never ran");
  }
  const onLine = (line: LineWeight, water: "weeds" | "pilings" | "log", id = "smallmouth-bass") =>
    makeFight(fish(id), 4, 3, () => 0, 1, water, undefined, false, false, false, false, false, false, false, 1, 1, false, { lineCover: LINE_COVER[line] });

  it.each([
    ["weeds", "weeded", WEED_MS],
    ["pilings", "wrapped", WRAP_MS],
    ["log", "wrapped", WRAP_MS],
  ] as const)("pulls a fish out of the %s in half the time a standard line takes", (water, flag, ms) => {
    const heavy = onLine("heavy", water);
    const standard = onLine("standard", water);
    const at = firstRunEnd(heavy);
    expect(firstRunEnd(standard)).toBe(at);
    expect(heavy.sim[flag]).toBe(true);
    heavy.step(at + ms * LINE_COVER.heavy - 100, 0.05, false);
    expect(heavy.sim[flag]).toBe(true);
    heavy.step(at + ms * LINE_COVER.heavy + 50, 0.05, false);
    expect(heavy.sim[flag]).toBe(false);
    standard.step(at + ms * LINE_COVER.heavy + 50, 0.05, false);
    expect(standard.sim[flag]).toBe(true);
  });

  it("keeps a largemouth's longer hold in cover, halved too", () => {
    const bass = onLine("heavy", "weeds", "largemouth-bass");
    const at = firstRunEnd(bass);
    bass.step(at + WEED_MS * COVER_HOLD * LINE_COVER.heavy - 100, 0.05, false);
    expect(bass.sim.weeded).toBe(true);
    bass.step(at + WEED_MS * COVER_HOLD * LINE_COVER.heavy + 50, 0.05, false);
    expect(bass.sim.weeded).toBe(false);
  });

  it("saws a light line to frayed as the fish goes into the weeds, and only then", () => {
    const sawn = makeFight(fish("smallmouth-bass"), 4, 3, () => 0, 1, "weeds", undefined, false, false, false, false, false, false, false, 1, 1, false, { lineSnap: LINE_SNAP.light, weedFrays: true });
    const at = firstRunEnd(sawn);
    expect(sawn.sim.weeded).toBe(true);
    expect(sawn.sim.frayed).toBe(true);
    expect(sawn.sim.sawn).toBe(true);
    expect(sawn.performance.sawn).toBe(true);
    const plain = onLine("light", "weeds");
    expect(firstRunEnd(plain)).toBe(at);
    expect(plain.sim.weeded).toBe(true);
    expect(plain.sim.frayed).toBeUndefined();
    expect(plain.performance.sawn).toBeUndefined();
    // Sawn, it snaps short of where the sound light line would.
    for (const runtime of [sawn, plain]) runtime.sim.tension = (FRAYED_SNAP * LINE_SNAP.light + LINE_SNAP.light) / 2;
    expect(sawn.step(at + 50, 0.05, false)).toBe("snapped");
    expect(plain.step(at + 50, 0.05, false)).toBe("fighting");
  });

  it("leaves a line already frayed from before as it was, with no sawing to tell", () => {
    const worn = makeFight(fish("smallmouth-bass"), 4, 3, () => 0, 1, "weeds", undefined, false, false, false, false, false, true, false, 1, 1, false, { weedFrays: true });
    firstRunEnd(worn);
    expect(worn.sim.frayed).toBe(true);
    expect(worn.sim.sawn).toBeUndefined();
    expect(worn.performance.sawn).toBeUndefined();
  });

  describe("on a heavy drag", () => {
    /** Lets the first run go unturned on the given drag, from the given stamina, and says how it ended. */
    const afterRun = (cover: FightCover, water: "weeds" | "pilings" | "log", drag: Drag, stamina = 1, easeTo?: Drag) => {
      const runtime = makeFight(fish("smallmouth-bass"), 4, 3, () => 0, 1, water, undefined, false, false, false, false, false, false, false, 1, 1, false, cover);
      runtime.sim.stamina = stamina;
      let was = runtime.sim.surge;
      let now = 0;
      for (; now < 60_000; now += 50) {
        runtime.step(now, 0.05, false, 0, easeTo && runtime.sim.surge === 2 ? easeTo : drag);
        if (was === 2 && runtime.sim.surge === 0) break;
        was = runtime.sim.surge;
      }
      return { runtime, now, inCover: runtime.sim.weeded === true || runtime.sim.wrapped === true };
    };
    const HEAVY: FightCover = { lineCover: LINE_COVER.heavy, heavyLine: true };

    it.each(["weeds", "pilings", "log"] as const)("holds a tiring fish's unturned run out of the %s on heavy line", (water) => {
      const held = afterRun(HEAVY, water, "heavy", 0.5);
      expect(held.runtime.sim.stamina).toBeLessThan(TIRING_STAMINA);
      expect(held.inCover).toBe(false);
      expect(held.runtime.performance.clearOf).toBe(water);
      expect(afterRun(HEAVY, water, "normal", 0.5).inCover).toBe(true);
      expect(afterRun(HEAVY, water, "light", 0.5).inCover).toBe(true);
      expect(afterRun({ lineCover: LINE_COVER.standard }, water, "heavy", 0.5).inCover).toBe(true);
      // Eased mid-run, it no longer holds the fish out.
      expect(afterRun(HEAVY, water, "heavy", 0.5, "normal").inCover).toBe(true);
    });

    it("lets a fresh fish bore in, and still pulls it out in half the time", () => {
      const fresh = afterRun(HEAVY, "weeds", "heavy");
      expect(fresh.runtime.sim.stamina).toBeGreaterThanOrEqual(TIRING_STAMINA);
      expect(fresh.runtime.sim.weeded).toBe(true);
      fresh.runtime.step(fresh.now + WEED_MS * LINE_COVER.heavy + 50, 0.05, false, 0, "heavy");
      expect(fresh.runtime.sim.weeded).toBe(false);
    });
  });

  it("leaves the other lines to hold in cover as a standard line does", () => {
    expect([LINE_COVER.light, LINE_COVER.standard, LINE_COVER.wire]).toEqual([1, 1, 1]);
    expect(LINE_COVER.heavy).toBeLessThan(1);
  });
});

describe("a run downstream at the inlet", () => {
  /** Lets the first run go, steering it or not, and returns how fast it took line and whether it ran with the current. */
  function firstRun(water: "current" | "open", firstSide: -1 | 1, turn: boolean) {
    // The first run's side comes from the weight: 2 lb heads right, 2.1 lb left.
    const runtime = makeFight(fish("lake-whitefish"), firstSide === 1 ? 2 : 2.1, 3, () => 0, 1, water);
    let start: number | null = null;
    let ticks = 0;
    let downstream = false;
    for (let now = 0; now < 60_000 && ticks < 10; now += 50) {
      // A turning angler leans against the run from its warning on.
      const steer = turn && runtime.sim.surge >= 1 ? (-runtime.sim.runSide as Steer) : 0;
      runtime.step(now, 0.05, false, steer);
      if (runtime.sim.downstream) downstream = true;
      if (runtime.sim.surge === 2) {
        start ??= runtime.sim.line;
        ticks += 1;
      }
    }
    // The line the run took in its first half second, before the spool's end can cut it short.
    return { taken: runtime.sim.line - start!, downstream, side: runtime.sim.runSide };
  }

  /** Plays three runs at the inlet, turning them or not, and returns what the landed card would note. */
  function threeRuns(firstSide: -1 | 1, turn: boolean) {
    const runtime = makeFight(fish("lake-whitefish"), firstSide === 1 ? 2 : 2.1, 3, () => 0, 1, "current");
    let runs = 0;
    let was = runtime.sim.surge;
    for (let now = 0; now < 60_000 && runs < 3; now += 50) {
      const steer = turn && runtime.sim.surge >= 1 ? (-runtime.sim.runSide as Steer) : 0;
      if (runtime.step(now, 0.05, runtime.sim.surge !== 1 && runtime.sim.tension < 0.6, steer) !== "fighting") break;
      if (was === 2 && runtime.sim.surge === 0) runs += 1;
      was = runtime.sim.surge;
    }
    expect(runs).toBe(3);
    return runtime.performance.clearOf;
  }

  it("notes a fish whose every run downstream was turned upstream, and not one let run with the current", () => {
    expect(threeRuns(DOWNSTREAM_SIDE, true)).toBe("current");
    expect(threeRuns(DOWNSTREAM_SIDE, false)).toBeUndefined();
    expect(threeRuns(-DOWNSTREAM_SIDE as -1 | 1, false)).toBeUndefined();
  });

  it("helps a run with the current take more line, and not one upstream, one turned or one on still water", () => {
    const down = firstRun("current", DOWNSTREAM_SIDE, false);
    expect(down.side).toBe(DOWNSTREAM_SIDE);
    expect(down.downstream).toBe(true);
    expect(firstRun("current", -DOWNSTREAM_SIDE as -1 | 1, false).downstream).toBe(false);
    expect(firstRun("current", DOWNSTREAM_SIDE, true).downstream).toBe(false);
    expect(firstRun("open", DOWNSTREAM_SIDE, false).downstream).toBe(false);
    expect(down.taken).toBeCloseTo(firstRun("current", -DOWNSTREAM_SIDE as -1 | 1, false).taken * DOWNSTREAM_RUN, 2);
  });
});

describe("the inlet's current on a resting fish", () => {
  it("carries a fish the angler isn't reeling, and not one being reeled or on open water", () => {
    const current = makeFight(fish("lake-whitefish"), 2, 3, () => 0, 1, "current");
    current.step(0, 0.05, false);
    expect(current.sim.carried).toBe(true);
    current.step(50, 0.05, true);
    expect(current.sim.carried).toBe(false);
    const open = makeFight(fish("lake-whitefish"), 2, 3, () => 0);
    open.step(0, 0.05, false);
    expect(open.sim.carried).toBe(false);
  });
});

describe("a windy day", () => {
  const calmDrift = (wind?: "breezy" | "strong") => {
    const f = makeFight(fish("pike"), 6, 3, () => 0, 1, "open", wind);
    f.step(0, 0.5, false);
    return f.sim.line - 1;
  };
  const runDrift = (wind?: "breezy" | "strong") => {
    const f = makeFight(fish("pike"), 6, 3, () => 0, 1, "open", wind);
    let now = 0;
    while (f.sim.surge !== 2) f.step((now += 50), 0.05, false);
    const before = f.sim.line;
    f.step((now += 50), 0.2, false);
    return f.sim.line - before;
  };

  it("bellies a slack line, so it drifts out faster between runs", () => {
    expect(calmDrift()).toBeGreaterThan(0);
    expect(calmDrift("breezy")).toBeCloseTo(calmDrift() * WIND_SLACK.breezy);
    expect(calmDrift("strong")).toBeCloseTo(calmDrift() * WIND_SLACK.strong);
  });

  it("leaves a run's pull as it is", () => {
    expect(runDrift("strong")).toBeCloseTo(runDrift());
  });

  it("only counts breezy and strong days", () => {
    expect(fightWind("strong")).toBe("strong");
    expect(fightWind("breezy")).toBe("breezy");
    expect(fightWind("light-west")).toBeUndefined();
    expect(fightWind("calm")).toBeUndefined();
    expect(fightWind(undefined)).toBeUndefined();
  });
});

describe("a pike rolling at the net", () => {
  const atTheNet = (id: string, weight: number) => {
    const runtime = makeFight(fish(id), weight, 5, () => 0);
    runtime.step(0, 0, false);
    runtime.sim.line = LAST_RUN_LINE - 0.01;
    runtime.step(100, 0, false);
    let now = 100;
    while (runtime.sim.surge !== 2) runtime.step((now += 50), 0.05, false);
    return { runtime, now };
  };

  it("rolls on the line instead of making a last run, for a short spell", () => {
    const { runtime, now } = atTheNet("pike", 3);
    expect(runtime.sim.roll).toBe(true);
    let t = now;
    while (runtime.sim.surge === 2) runtime.step((t += 50), 0.05, false);
    expect(t - now).toBeLessThanOrEqual(ROLL_MS + 50);
    expect(runtime.sim.roll).toBe(false);
  });

  it("loads a line held tight through the roll into the red, but not one eased off for it", () => {
    const held = atTheNet("pike", 3);
    let t = held.now;
    for (let i = 0; i < 10; i += 1) held.runtime.step((t += 50), 0.05, true);
    expect(held.runtime.performance.peakTension).toBeGreaterThanOrEqual(RED_TENSION);
    const eased = atTheNet("pike", 3);
    t = eased.now;
    for (let i = 0; i < 10; i += 1) eased.runtime.step((t += 50), 0.05, false);
    expect(eased.runtime.performance.peakTension).toBeLessThan(RED_TENSION);
    expect(JUMP_GRACE_SEC).toBeLessThan(0.5);
  });

  it("can't be turned", () => {
    const { runtime, now } = atTheNet("pike", 3);
    runtime.step(now + 50, 0.05, false, (-runtime.sim.runSide) as Steer);
    expect(runtime.sim.turning).toBe(false);
  });

  it("is a burbot's habit too: it coils on the line at the net", () => {
    const { runtime } = atTheNet("burbot", 3);
    expect(runtime.sim.roll).toBe(true);
  });

  it("is a pike's habit only: other fish still make a last run", () => {
    const { runtime } = atTheNet("walleye", 2);
    expect(runtime.sim.roll).toBeFalsy();
    expect(runtime.sim.lastRun).toBe(true);
  });
});

describe("a carp's first run", () => {
  /** Lets the line go through every run and returns how long each of the first three ran. */
  const runLengths = (id: string, trophy = false) => {
    const runtime = makeFight(fish(id), 6, 5, () => 0.5, 1, "open", undefined, false, false, false, trophy);
    const lengths: number[] = [];
    const flags: boolean[] = [];
    let started = -1;
    for (let now = 0; lengths.length < 3 && now < 120_000; now += 10) {
      const was = runtime.sim.surge;
      runtime.step(now, 0.01, false);
      if (was !== 2 && runtime.sim.surge === 2) {
        started = now;
        flags.push(runtime.sim.firstRun === true);
      }
      if (was === 2 && runtime.sim.surge !== 2) lengths.push(now - started);
    }
    return { lengths, flags };
  };

  it("is the long one, and only the first run is", () => {
    const { lengths, flags } = runLengths("carp");
    expect(flags).toEqual([true, false, false]);
    expect(lengths[0]! / lengths[1]!).toBeCloseTo(FIRST_RUN_LONGER, 1);
  });

  it("is a salmon's too, before its leaps", () => {
    expect(runLengths("salmon").flags).toEqual([true, false, false]);
  });

  it("is a carp's and a salmon's habit only", () => {
    const { flags } = runLengths("walleye");
    expect(flags.every((flag) => !flag)).toBe(true);
  });

  it("is any trophy-sized fish's too", () => {
    const { lengths, flags } = runLengths("walleye", true);
    expect(flags).toEqual([true, false, false]);
    expect(lengths[0]! / lengths[1]!).toBeCloseTo(FIRST_RUN_LONGER, 1);
  });
});

describe("a smallmouth bass, pound for pound", () => {
  /** Reels steadily between runs and lets every run go; returns the stamina left after ten seconds. */
  const staminaAfter = (id: string) => {
    const runtime = makeFight(fish(id), 2, 3, () => 0.5);
    for (let now = 0; now <= 10_000; now += 50) runtime.step(now, 0.05, runtime.sim.surge === 0 && runtime.sim.tension < 0.6);
    return runtime.sim.stamina;
  };

  it("tires slower than a largemouth of the same weight", () => {
    expect(SCRAPPERS.has("smallmouth-bass")).toBe(true);
    const small = 1 - staminaAfter("smallmouth-bass");
    const large = 1 - staminaAfter("largemouth-bass");
    expect(small).toBeLessThan(large);
    expect(small / large).toBeGreaterThanOrEqual(SCRAPPER_TIRE - 0.15);
  });
});

describe("a perch giving up", () => {
  /** Reels steadily between runs and lets every run go; returns the stamina spent after ten seconds. */
  const spent = (id: string) => {
    const runtime = makeFight(fish(id), 0.5, 3, () => 0.5);
    for (let now = 0; now <= 10_000; now += 50) runtime.step(now, 0.05, runtime.sim.surge === 0 && runtime.sim.tension < 0.6);
    return 1 - runtime.sim.stamina;
  };

  it("tires faster than a golden shiner of the same weight", () => {
    expect(QUITTERS.has("perch")).toBe(true);
    const perch = spent("perch");
    const shiner = spent("golden-shiner");
    expect(perch).toBeGreaterThan(shiner);
    expect(perch / shiner).toBeLessThanOrEqual(QUIT_TIRE + 0.15);
  });
});

describe("a bluegill turning broadside", () => {
  /** Reels the first calm for a second from the start and returns the line taken in. */
  const lineIn = (id: string) => {
    const runtime = makeFight(fish(id), 0.5, 3, () => 0.5);
    const start = runtime.sim.line;
    for (let now = 0; now <= 1000; now += 50) runtime.step(now, 0.05, true);
    return { gained: start - runtime.sim.line, fresh: runtime.sim.stamina >= 0.6 };
  };

  it("comes in slower than a perch while it's fresh", () => {
    expect(BROADSIDERS.has("bluegill")).toBe(true);
    const bluegill = lineIn("bluegill");
    const perch = lineIn("perch");
    expect(bluegill.fresh).toBe(true);
    expect(bluegill.gained).toBeLessThan(perch.gained);
    expect(bluegill.gained / perch.gained).toBeLessThan(BROADSIDE_REEL + 0.05);
  });
});

describe("a sturgeon's breach", () => {
  /** Lets the line go through the first three runs and notes which were leaps. */
  const leaps = (id: string) => {
    const runtime = makeFight(fish(id), 40, 10, () => 0.5);
    const flags: boolean[] = [];
    for (let now = 0; flags.length < 3 && now < 240_000; now += 10) {
      const was = runtime.sim.surge;
      runtime.step(now, 0.01, false);
      if (was !== 2 && runtime.sim.surge === 2) flags.push(runtime.sim.jump === true);
    }
    return flags;
  };

  it("makes only the first run a leap", () => {
    expect(BREACHERS.has("sturgeon")).toBe(true);
    expect(leaps("sturgeon")).toEqual([true, false, false]);
  });

  it("is a sturgeon's habit only", () => {
    expect(leaps("catfish").every((flag) => !flag)).toBe(true);
  });
});

describe("a whitefish's soft mouth", () => {
  /** Holds the reel down with the tension pinned in the red, between runs. */
  const reelInTheRed = (id: string, seconds: number) => {
    const runtime = makeFight(fish(id), 1.5, 5, () => 0.5);
    let outcome: FightOutcome = "fighting";
    let now = 0;
    for (; outcome === "fighting" && now < seconds * 1000; now += 50) {
      runtime.sim.surge = 0;
      runtime.sim.tension = Math.max(runtime.sim.tension, RED_TENSION + 0.05);
      outcome = runtime.step(now, 0.05, true);
    }
    return { runtime, outcome, now };
  };

  it("tears the hook out when it is reeled in the red", () => {
    const { runtime, outcome, now } = reelInTheRed("lake-whitefish", 3);
    expect(outcome).toBe("escaped");
    expect(runtime.sim.tornOut).toBe(true);
    expect(now).toBeGreaterThanOrEqual(TEAR_SEC * 1000);
    expect(now).toBeLessThanOrEqual(TEAR_SEC * 1000 + 100);
  });

  it("warns while the hook is tearing, and forgives a brief touch of red", () => {
    const runtime = makeFight(fish("lake-whitefish"), 1.5, 5, () => 0.5);
    runtime.sim.tension = RED_TENSION + 0.05;
    runtime.step(0, 0.05, true);
    expect(runtime.sim.tearing).toBe(true);
    runtime.sim.tension = 0.3;
    runtime.step(50, 0.05, false);
    expect(runtime.sim.tearing).toBe(false);
    runtime.sim.tension = RED_TENSION + 0.05;
    expect(runtime.step(100, 0.05, true)).toBe("fighting");
  });

  it("tears out of a crappie's paper mouth too", () => {
    const { runtime, outcome, now } = reelInTheRed("crappie", 3);
    expect(outcome).toBe("escaped");
    expect(runtime.sim.tornOut).toBe(true);
    expect(now).toBeLessThanOrEqual(PAPER_TEAR_SEC * 1000 + 100);
  });

  it("tears out of any fish hooked light", () => {
    const runtime = makeFight(fish("perch"), 0.4, 5, () => 0.5);
    runtime.sim.lightHook = true;
    let outcome: FightOutcome = "fighting";
    let now = 0;
    for (; outcome === "fighting" && now < 3000; now += 50) {
      runtime.sim.surge = 0;
      runtime.sim.tension = Math.max(runtime.sim.tension, RED_TENSION + 0.05);
      outcome = runtime.step(now, 0.05, true);
    }
    expect(outcome).toBe("escaped");
    expect(runtime.sim.tornOut).toBe(true);
    expect(now).toBeLessThanOrEqual(TEAR_SEC * 1000 + 100);
  });

  it("holds longer on a lure's treble hooks", () => {
    const runtime = makeFight(fish("lake-whitefish"), 1.5, 5, () => 0.5, 1, "open", undefined, false, true);
    let outcome: FightOutcome = "fighting";
    let now = 0;
    for (; outcome === "fighting" && now < 3000; now += 50) {
      runtime.sim.surge = 0;
      runtime.sim.tension = RED_TENSION + 0.05;
      outcome = runtime.step(now, 0.05, true);
    }
    expect(TREBLE_HOLD).toBeGreaterThan(1);
    expect(outcome).toBe("escaped");
    expect(now).toBeGreaterThan(TEAR_SEC * 1000 + 100);
    expect(now).toBeLessThanOrEqual(TEAR_SEC * TREBLE_HOLD * 1000 + 100);
  });

  it("is a whitefish's trait only", () => {
    const { runtime, outcome } = reelInTheRed("walleye", 3);
    expect(runtime.sim.tornOut).toBeFalsy();
    expect(outcome).not.toBe("escaped");
  });
});

describe("a fight in winter", () => {
  it("tires the fish faster in winter only", () => {
    expect(WINTER_TIRE).toBeGreaterThan(1);
    expect(seasonTireMul("winter")).toBe(WINTER_TIRE);
    expect(seasonTireMul("summer")).toBe(1);
    expect(seasonTireMul(undefined)).toBe(1);
  });

  it("keeps a cold lover lively in winter", () => {
    for (const id of COLD_LOVERS) {
      expect(thrivesInCold("winter", id)).toBe(true);
      expect(seasonTireMul("winter", id)).toBe(1);
    }
    expect(seasonTireMul("winter", "perch")).toBe(WINTER_TIRE);
    expect(thrivesInCold("summer", "burbot")).toBe(false);
    expect(thrivesInCold("summer", "pike")).toBe(false);
  });

  it("slows a twilight hunter's tiring only at dawn and dusk", () => {
    expect(TWILIGHT_HUNTER_TIRE).toBeLessThan(1);
    expect(TWILIGHT_HUNTERS.has("crappie")).toBe(true);
    for (const id of TWILIGHT_HUNTERS) {
      expect(twilightTireMul("dawn", id)).toBe(TWILIGHT_HUNTER_TIRE);
      expect(twilightTireMul("dusk", id)).toBe(TWILIGHT_HUNTER_TIRE);
      expect(twilightTireMul("day", id)).toBe(1);
    }
    expect(twilightTireMul("dusk", "pike")).toBe(1);
  });

  it("tires an early spawner faster only in spring", () => {
    expect(SPAWN_SPENT_TIRE).toBeGreaterThan(1);
    expect(EARLY_SPAWNERS.has("perch")).toBe(true);
    for (const id of EARLY_SPAWNERS) expect(spentTireMul("spring", id)).toBe(SPAWN_SPENT_TIRE);
    expect(spentTireMul("summer", "pike")).toBe(1);
    expect(spentTireMul("spring", "largemouth-bass")).toBe(1);
  });

  it("tires a cold-water fish faster only in summer's warm water", () => {
    expect(SUMMER_TIRE).toBeGreaterThan(1);
    for (const id of COLDWATER) expect(warmTireMul("summer", id)).toBe(SUMMER_TIRE);
    expect(warmTireMul("summer", "largemouth-bass")).toBe(1);
    expect(warmTireMul("winter", "brook-trout")).toBe(1);
    expect(warmTireMul(undefined, "salmon")).toBe(1);
  });

  it("spares a cold-water fish summer's short air when rain has cooled the water", () => {
    expect(rainCooled("summer", "brook-trout", "rain")).toBe(true);
    expect(warmTireMul("summer", "brook-trout", "rain")).toBe(1);
    expect(warmTireMul("summer", "brook-trout", "clear")).toBe(SUMMER_TIRE);
    expect(rainCooled("summer", "largemouth-bass", "rain")).toBe(false);
    expect(rainCooled("fall", "salmon", "rain")).toBe(false);
  });

  it("spares a cold-water fish summer's short air when it's hooked in the cool water off the dropoff", () => {
    expect(deepCooled("summer", "salmon", "dropoff")).toBe(true);
    expect(warmTireMul("summer", "salmon", "clear", "dropoff")).toBe(1);
    expect(warmTireMul("summer", "salmon", "clear", "dock")).toBe(SUMMER_TIRE);
    expect(deepCooled("summer", "largemouth-bass", "dropoff")).toBe(false);
    expect(deepCooled("winter", "salmon", "dropoff")).toBe(false);
  });

  it("slows a scent hunter's tiring only in rain", () => {
    expect(RAIN_HUNTER_TIRE).toBeLessThan(1);
    expect(SCENT_HUNTERS.has("burbot")).toBe(true);
    for (const id of SCENT_HUNTERS) expect(rainHunterTireMul("rain", id)).toBe(RAIN_HUNTER_TIRE);
    expect(rainHunterTireMul("clear", "catfish")).toBe(1);
    expect(rainHunterTireMul("rain", "pike")).toBe(1);
  });

  it("slows a warm lover's tiring only in summer", () => {
    expect(SUMMER_STRENGTH_TIRE).toBeLessThan(1);
    expect(WARM_LOVERS.has("largemouth-bass")).toBe(true);
    for (const id of WARM_LOVERS) expect(summerStrengthTireMul("summer", id)).toBe(SUMMER_STRENGTH_TIRE);
    expect(summerStrengthTireMul("spring", "carp")).toBe(1);
    expect(summerStrengthTireMul(undefined, "carp")).toBe(1);
    expect(summerStrengthTireMul("summer", "pike")).toBe(1);
  });

  it("slows a fall feeder's tiring only in fall", () => {
    expect(FALL_FEED_TIRE).toBeLessThan(1);
    expect(FALL_FEEDERS.has("pike")).toBe(true);
    for (const id of FALL_FEEDERS) expect(fallFeedTireMul("fall", id)).toBe(FALL_FEED_TIRE);
    expect(fallFeedTireMul("summer", "tiger-muskie")).toBe(1);
    expect(fallFeedTireMul("fall", "walleye")).toBe(1);
  });

  it("slows a current fighter's tiring only at the inlet", () => {
    expect(CURRENT_FIGHTER_TIRE).toBeLessThan(1);
    for (const id of CURRENT_FIGHTERS) expect(currentTireMul(id, "inlet")).toBe(CURRENT_FIGHTER_TIRE);
    expect(currentTireMul("smallmouth-bass", "dock")).toBe(1);
    expect(CURRENT_FIGHTERS.has("brook-trout")).toBe(true);
    expect(currentTireMul("pike", "inlet")).toBe(1);
  });

  it("slows a spring runner's tiring only at the inlet in spring", () => {
    expect(SPRING_RUN_TIRE).toBeLessThan(1);
    for (const id of SPRING_RUNNERS) expect(springRunTireMul("spring", id, "inlet")).toBe(SPRING_RUN_TIRE);
    expect(springRunTireMul("spring", "sturgeon", "dock")).toBe(1);
    expect(springRunTireMul("summer", "sturgeon", "inlet")).toBe(1);
    expect(springRunTireMul("spring", "pike", "inlet")).toBe(1);
  });

  it("slows a fall runner's tiring only in fall", () => {
    expect(FALL_RUN_TIRE).toBeLessThan(1);
    for (const id of FALL_RUNNERS) expect(runTireMul("fall", id)).toBe(FALL_RUN_TIRE);
    expect(runTireMul("summer", "salmon")).toBe(1);
    expect(runTireMul("fall", "brook-trout")).toBe(FALL_RUN_TIRE);
    expect(runTireMul("spring", "brook-trout")).toBe(1);
    expect(runTireMul("fall", "pike")).toBe(1);
    expect(runTireMul(undefined, "salmon")).toBe(1);
  });

  it("slows a nest guarder's tiring only in spring by its nest", () => {
    expect(NEST_TIRE).toBeLessThan(1);
    for (const id of NEST_GUARDERS) {
      expect(nestTireMul("spring", id, "reeds")).toBe(NEST_TIRE);
      expect(nestTireMul("spring", id, "dock")).toBe(NEST_TIRE);
      expect(nestTireMul("spring", id, "dropoff")).toBe(1);
      expect(nestTireMul("summer", id, "reeds")).toBe(1);
    }
    expect(NEST_GUARDERS.has("bluegill")).toBe(true);
    expect(nestTireMul("spring", "pike", "reeds")).toBe(1);
  });

  it("slows a night hunter's tiring only at night", () => {
    expect(NIGHT_HUNTER_TIRE).toBeLessThan(1);
    for (const id of NIGHT_HUNTERS) {
      expect(nightTireMul("night", id)).toBe(NIGHT_HUNTER_TIRE);
      expect(nightTireMul("day", id)).toBe(1);
    }
    expect(nightTireMul("night", "pike")).toBe(1);
    expect(nightTireMul(undefined, "catfish")).toBe(1);
  });
});

describe("charges", () => {
  /** Steps a fight at 50 Hz with `hand` deciding the reel, and records each run as it starts: a leap, a charge or a plain run. */
  function chargeRuns(id: string, hand: (sim: FightSim) => boolean, lightHook = false) {
    const species = fish(id);
    const runtime = makeFight(species, species.maxWeight, species.minStrength, seeded(7));
    if (lightHook) runtime.sim.lightHook = true;
    const kinds: ("leap" | "charge" | "run")[] = [];
    let before = 0;
    let outcome: FightOutcome = "fighting";
    for (let now = 0; now < 40_000 && outcome === "fighting"; now += 20) {
      outcome = runtime.step(now, 0.02, hand(runtime.sim));
      if (runtime.sim.surge === 2 && before !== 2) kinds.push(runtime.sim.jump ? "leap" : runtime.sim.charge ? "charge" : "run");
      before = runtime.sim.surge;
    }
    return { kinds, outcome, runtime };
  }
  /** Reels in the calm and through a charge, and lets go on every other run. */
  const followsCalls = (sim: FightSim) => (sim.surge === 0 || sim.charge === true) && sim.tension < 0.7;
  /** Lets go on every run, charge or not. */
  const letsGoOnRuns = (sim: FightSim) => sim.surge === 0 && sim.tension < 0.7;

  it("has a smallmouth or a rainbow charge once a fight, from its third run on and never on a leap", () => {
    for (const id of CHARGERS) {
      const { kinds } = chargeRuns(id, followsCalls);
      expect(kinds.filter((kind) => kind === "charge"), id).toHaveLength(1);
      expect(kinds.indexOf("charge"), id).toBeGreaterThanOrEqual(2);
    }
    for (const id of ["largemouth-bass", "brook-trout", "pike", "perch"]) {
      expect(chargeRuns(id, followsCalls).kinds, id).not.toContain("charge");
    }
  });

  it("pulls no line out and keeps the clean bonus while the charge is reeled up", () => {
    const { runtime } = chargeRuns("smallmouth-bass", followsCalls);
    expect(runtime.performance.slackCharge).toBeUndefined();
  });

  it("costs the clean bonus, but not the fish, when the charge is left slack", () => {
    const { kinds, outcome, runtime } = chargeRuns("smallmouth-bass", letsGoOnRuns);
    expect(kinds).toContain("charge");
    expect(runtime.performance.slackCharge).toBe(true);
    expect(isCleanFight(runtime.performance)).toBe(false);
    expect(runtime.sim.thrown).toBeUndefined();
    expect(outcome).not.toBe("escaped");
  });

  it("lets a light hook drop out when the charge is left slack", () => {
    const { outcome, runtime } = chargeRuns("rainbow-trout", letsGoOnRuns, true);
    expect(outcome).toBe("escaped");
    expect(runtime.sim.thrown).toBe(true);
    expect(CHARGE_SLACK_SEC).toBeGreaterThan(0);
  });
});

describe("netting the fish", () => {
  const toNet = () => {
    const runtime = makeFight(fish("pike"), 4, 8, () => 0, 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, true);
    runtime.sim.line = 0.01;
    runtime.sim.stamina = 0;
    let now = 0;
    for (; !runtime.sim.netting && now < 10_000; now += 50) runtime.step(now, 0.05, true);
    return { runtime, now };
  };

  it("holds a spent fish at the net instead of landing it as the line comes in", () => {
    const { runtime } = toNet();
    expect(runtime.sim.netting).toBe(true);
    expect(runtime.sim.line).toBe(0);
  });

  it("nets it on a fresh strike as its head comes up, and sends it off on a short bolt on a strike with its head down", () => {
    const { runtime, now } = toNet();
    runtime.step(now + 10, 0.01, false);
    expect(runtime.sim.netHead).toBe(false);
    expect(runtime.step(now + 20, 0.01, true)).toBe("fighting");
    expect(runtime.sim.netting).toBe(false);
    expect(runtime.sim.line).toBe(NET_BOLT_LINE);
    expect(runtime.performance.netMisses).toBe(1);
    expect(isCleanFight(runtime.performance)).toBe(false);

    const again = toNet();
    const up = again.now + NET_HEAD_EVERY_MS - NET_HEAD_MS + 50;
    // Still holding the reel from bringing it in: only a fresh strike counts.
    expect(again.runtime.step(up, 0.01, true)).toBe("fighting");
    again.runtime.step(up + 10, 0.01, false);
    expect(again.runtime.sim.netHead).toBe(true);
    expect(again.runtime.step(up + 20, 0.01, true)).toBe("landed");
  });

  it("lets a fish left at the net too long bolt off again, without counting a miss", () => {
    const { runtime, now } = toNet();
    runtime.step(now + 10, 0.01, false);
    expect(runtime.step(now + NET_WAIT_MS + 10, 0.01, false)).toBe("fighting");
    expect(runtime.sim.netting).toBe(false);
    expect(runtime.sim.line).toBe(NET_BOLT_LINE);
    expect(runtime.performance.netMisses).toBeUndefined();
  });

  it("nets everything but a panfish masher, and never a beginner's easy fish", () => {
    expect(netsFish(fish("pike"), false)).toBe(true);
    expect(fish("perch").challenge).toBe("mash");
    expect(netsFish(fish("perch"), false)).toBe(false);
    expect(netsFish(fish("pike"), true)).toBe(false);
  });
});

describe("boatSwingShare", () => {
  it("swings the hull by the share of a run it takes up: in full from the boat, less in a strong wind, not at all in a pads fight", () => {
    expect(boatSwingShare({ water: "boat" })).toBe(1);
    expect(boatSwingShare({ water: "boat", windy: "breezy" })).toBe(1);
    expect(boatSwingShare({ water: "boat", windy: "strong" })).toBeCloseTo((1 - STRONG_WIND_BOAT_RUN) / (1 - BOAT_RUN));
    expect(boatSwingShare({ water: "boat", windy: "strong" })).toBeLessThan(1);
    expect(boatSwingShare({ water: "weeds", windy: "strong" })).toBe(0);
    expect(boatSwingShare(null)).toBe(0);
  });
});

describe("second fight habits", () => {
  const atNet = (id: string, weight: number) => {
    const runtime = makeFight(fish(id), weight, 8, () => 0, 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, true);
    runtime.sim.line = 0.01;
    runtime.sim.stamina = 0;
    let now = 0;
    for (; !runtime.sim.netting && now < 10_000; now += 50) runtime.step(now, 0.05, true);
    return { runtime, now };
  };

  it("lets a carp see the net and bolt the first time, without a miss", () => {
    const { runtime, now } = atNet("carp", 8);
    runtime.step(now + 10, 0.01, false);
    expect(runtime.step(now + NET_SHY_MS + 20, 0.01, false)).toBe("fighting");
    expect(runtime.sim.netting).toBe(false);
    expect(runtime.sim.shyBolt).toBe(true);
    expect(runtime.sim.line).toBe(NET_BOLT_LINE);
    expect(runtime.performance.netMisses).toBeUndefined();
  });

  it("gives a catfish only a short moment with its head up at the net", () => {
    const { runtime, now } = atNet("catfish", 6);
    runtime.step(now + 10, 0.01, false);
    const lateInHead = now + NET_HEAD_EVERY_MS - NET_HEAD_MS + 50;
    runtime.step(lateInHead, 0.01, false);
    expect(runtime.sim.netHead).toBe(false);
    runtime.step(now + NET_HEAD_EVERY_MS - THRASH_HEAD_MS + 50, 0.01, false);
    expect(runtime.sim.netHead).toBe(true);
  });

  it("lets a burbot slither off a slack line after its first run, but not a tight one, nor before it has run", () => {
    // A long calm (sequence calms run 0.8-1.3 s), as most are in play.
    const slack = makeFight(fish("burbot"), 3, 8, () => 0.9);
    let now = 0;
    // Slack before its first run is no loss.
    for (; slack.sim.surge === 0 && now < 5000; now += 50) expect(slack.step(now, 0.05, false)).toBe("fighting");
    for (; slack.sim.surge !== 0 && now < 30_000; now += 50) slack.step(now, 0.05, false);
    slack.sim.tension = 0;
    slack.sim.sulk = false;
    let result = "fighting";
    for (const until = now + 20_000; result === "fighting" && now < until; now += 50) result = slack.step(now, 0.05, false);
    expect(result).toBe("escaped");
    expect(slack.sim.slipped).toBe(true);
    const tight = makeFight(fish("burbot"), 3, 8, () => 0.9);
    for (let now = 0; now < 2000; now += 50) expect(tight.step(now, 0.05, true)).not.toBe("escaped");
    expect(tight.sim.slipped).toBeUndefined();
    expect(SLIPPERS.has("perch")).toBe(false);
  });

  it("marks the bluegill as the line-spinner", () => {
    expect(LINE_SPINNERS.has("bluegill")).toBe(true);
  });
});

describe("the angler's arm in a long fight", () => {
  it("reels at full pace while fresh, then less each second of reeling past it, down to a floor", () => {
    expect(armMul(ARM_FRESH_SEC)).toBe(1);
    expect(armMul(ARM_FRESH_SEC + 10)).toBeCloseTo(1 - 10 * ARM_TIRE_PER_SEC);
    expect(armMul(10_000)).toBe(ARM_FLOOR);
  });

  it("tires only while reeling, and rests back while the reel is still", () => {
    const f = makeFight(fish("pike"), 14.5, 8, () => 0.5);
    let now = 0;
    // A long sulk or wrap with the reel still never tires the arm.
    for (; now < (ARM_FRESH_SEC + 30) * 1000; now += 50) f.step(now, 0.05, false);
    expect(f.sim.armTired).toBeUndefined();
    const reelFor = (sec: number) => {
      for (const end = now + sec * 1000; now < end; now += 50) f.step(now, 0.05, true);
    };
    expect(f.sim.armPace).toBeUndefined();
    reelFor(ARM_FRESH_SEC + 15);
    expect(f.sim.armTired).toBe(true);
    expect(f.sim.armPace).toBeLessThan(1);
    expect(f.sim.armPace).toBeGreaterThanOrEqual(ARM_FLOOR);
    for (const end = now + 40_000; now < end; now += 50) f.step(now, 0.05, false);
    expect(f.sim.armTired).toBeUndefined();
    expect(f.sim.armPace).toBeUndefined();
  });

  it("rests the arm while the fish waits at the net", () => {
    const f = makeFight(fish("pike"), 4, 8, () => 0, 1, "open", undefined, false, false, false, false, false, false, false, 1, 1, true);
    let now = 0;
    // Line held out, so the reeling tires the arm before the fish comes in.
    for (; now < (ARM_FRESH_SEC + 15) * 1000; now += 50) {
      f.sim.line = 0.5;
      f.step(now, 0.05, true);
    }
    f.sim.line = 0.01;
    f.sim.stamina = 0;
    for (; !f.sim.netting && now < 60_000; now += 50) f.step(now, 0.05, true);
    expect(f.sim.netting).toBe(true);
    const atNet = f.sim.armPace ?? 1;
    expect(atNet).toBeLessThan(1);
    for (const end = now + 2_000; now < end; now += 50) f.step(now, 0.05, false);
    expect(f.sim.netting).toBe(true);
    expect(f.sim.armPace ?? 1).toBeGreaterThan(atNet);
  });

  it("gives the arm no rest while a run is held on a heavy drag", () => {
    const tiredAfter = (drag: Drag) => {
      const f = makeFight(fish("pike"), 14.5, 8, () => 0.5);
      let now = 0;
      for (; now < (ARM_FRESH_SEC + 10) * 1000; now += 50) f.step(now, 0.05, true, 0, drag);
      // Then rest the reel: through the fish's runs a heavy drag still works the arm, a normal one lets it rest.
      for (const end = now + 30_000; now < end; now += 50) f.step(now, 0.05, false, 0, drag);
      return f.sim.armTired === true;
    };
    expect(tiredAfter("heavy")).toBe(true);
    expect(tiredAfter("normal")).toBe(false);
  });

  it("tires a weak angler's arm on a big bottom fish, and the fish still comes in", () => {
    const catfish = fish("catfish");
    let tiredFights = 0;
    for (let seed = 1; seed <= 8; seed += 1) {
      const f = makeFight(catfish, catfish.maxWeight, 1, seeded(seed));
      let outcome: FightOutcome = "fighting";
      let down = false;
      let sawTired = false;
      // A careful angler: reels while the line is easy, lets go as it tightens.
      for (let now = 0; outcome === "fighting" && now < 600_000; now += 50) {
        if (!down && f.sim.tension < 0.45) down = true;
        else if (down && f.sim.tension > 0.74) down = false;
        outcome = f.step(now, 0.05, down);
        sawTired ||= f.sim.armTired === true;
      }
      expect(outcome).toBe("landed");
      if (sawTired) tiredFights += 1;
    }
    expect(tiredFights).toBeGreaterThan(0);
  });
});
