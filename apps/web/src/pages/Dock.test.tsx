// @vitest-environment jsdom
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { badgeProgress, catchPoints, CLEAN_RUN_BONUS, DAY_RUN_BONUS, GOLDEN_BONUS, LODGE_RECORD_BONUS, PB_BONUS, isGolden, weeklyBonus, dailyConditions, skyTurnForDay, fishById, lakeHour, lakeSeason, SKY_BLURB, weatherForDay, type FishSpecies, type LakeHour, type LodgeTrack, type Sky, type SpotId, type StanceId, MASTER_BONUS, localDate } from "@stillwater/shared";
import { buyAerator, buyBreadCrumb, buyGroundbait, buyShiner, buyWorm, buyWormBin, getGiants, getLodgeLost, getLodgeTracks, getMe, getSpeciesRecords, recordCatch, releaseCatch, type Me } from "../api";
import { readStoredLogbook } from "../field/storage";
import { fx } from "../game/fx";
import { bagKey, shinerKey } from "../game/groundbaitBag";
import { nightLineKey } from "../game/nightLine";
import { oldFoeKey } from "../game/oldFoe";
import { baitBucketKey } from "../game/baitBucket";
import { WORM_TIN_WET, wormTinKey } from "../game/wormTin";
import { sessionKey, startSession } from "../game/session";
import { authClient } from "../auth-client";
import type { Outcome } from "../game/useFishingGame";

const scene = vi.fn<(props: { hour: LakeHour; sky: Sky; species?: FishSpecies | null; weight?: number; tracks?: readonly LodgeTrack[]; released?: boolean }) => void>();
const landed = vi.hoisted(() => ({ outcome: null as Outcome | null, fishedHard: null as SpotId[] | null, waiting: null as { hint: string; more: string[] } | null, fold: null as { hint: string; lead: string } | null, bite: null as { hint: string; solidMs: number } | null, stance: null as StanceId | null }));

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  getMe: vi.fn(),
  getSpeciesRecords: vi.fn(async () => []),
  getLodgeTracks: vi.fn(async () => []),
  getLodgeReleased: vi.fn(async () => []),
  getBankWeek: vi.fn(async () => ({})),
  getGiants: vi.fn(async () => []),
  getLodgeLost: vi.fn(async () => ({ lost: [], mineFound: [] })),
  reportLost: vi.fn(async () => ({ id: "lost" })),
  recordCatch: vi.fn(),
  releaseCatch: vi.fn(),
  buyGroundbait: vi.fn(),
  buyShiner: vi.fn(),
  buyWorm: vi.fn(),
  buyAerator: vi.fn(),
  buyWormBin: vi.fn(),
  buyBreadCrumb: vi.fn(),
}));
// The real game loop, with a landed fish slipped in so the page saves it without playing a fight.
vi.mock("../game/useFishingGame", async (importOriginal) => {
  const real = await importOriginal<typeof import("../game/useFishingGame")>();
  return {
    ...real,
    useFishingGame: (...args: Parameters<typeof real.useFishingGame>) => {
      const game = real.useFishingGame(...args);
      return { ...game, ...(landed.outcome ? { outcome: landed.outcome } : {}), ...(landed.fishedHard ? { fishedHard: landed.fishedHard } : {}), ...(landed.waiting ? { phase: "waiting" as const, hint: landed.waiting.hint, moreReasons: landed.waiting.more } : {}), ...(landed.fold ? { hint: landed.fold.hint, hintLead: landed.fold.lead } : {}), ...(landed.bite ? { phase: "hookset" as const, hint: landed.bite.hint, strikeWindow: { at: 0, ms: 1300, solidMs: landed.bite.solidMs } } : {}), ...(landed.stance ? { stance: landed.stance } : {}) };
    },
  };
});
// The frenzy keeps the real wall clock; pinned off here, so a test run that lands in a real frenzy window reads the same.
vi.mock("../game/hotspot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../game/hotspot")>()),
  frenzyOn: () => false,
  slotFrenzy: () => ({ from: Number.MAX_SAFE_INTEGER - 1, to: Number.MAX_SAFE_INTEGER }),
}));
vi.mock("../auth-client", () => ({ authClient: { signOut: vi.fn() } }));
vi.mock("../game/fx", () => ({ fx: { enabled: true, land: vi.fn(), haptic: vi.fn(), drag: { set: vi.fn(), stop: vi.fn() }, ambient: { start: vi.fn(), stop: vi.fn(), setConditions: vi.fn() } } }));
vi.mock("../game/scene/FishingWorld", () => ({
  FishingWorld: (props: { hour: LakeHour; sky: Sky; species?: FishSpecies | null; weight?: number; tracks?: readonly LodgeTrack[] }) => {
    scene(props);
    return null;
  },
}));

import { DockPage } from "./Dock";
import { loadReleased } from "../game/releasedFish";

const me: Me = {
  user: { id: "u1", email: "ash@stillwater.test", name: "Ash" },
  profile: { userId: "u1", displayName: "Ash", points: 0, lifetimePoints: 0, strength: 1, accuracy: 1, patience: 1 },
  level: 1,
  spots: { dock: true, reeds: true, point: true, dropoff: false, inlet: false, open: false },
  catches: [],
  speciesStats: [],
  badges: [],
  longestStreak: 0,
  recentDays: [], todayBag: { day: "", weights: [] }, tagReturns: [], recentSlams: [],
};

// Node ships its own empty `localStorage` global, so borrow a real one.
const browser = new JSDOM("", { url: "http://localhost" });
afterAll(() => browser.window.close());

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  vi.stubGlobal("localStorage", browser.window.localStorage);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getMe).mockResolvedValue(me);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  landed.outcome = null;
  landed.fishedHard = null;
  landed.waiting = null;
  landed.fold = null;
  landed.bite = null;
  landed.stance = null;
  vi.mocked(getGiants).mockResolvedValue([]);
  browser.window.localStorage.clear();
  scene.mockClear();
  vi.mocked(fx.ambient.setConditions).mockClear();
  vi.mocked(fx.land).mockClear();
  vi.mocked(getMe).mockReset();
  vi.mocked(releaseCatch).mockReset();
  vi.mocked(getSpeciesRecords).mockResolvedValue([]);
  vi.mocked(getLodgeTracks).mockResolvedValue([]);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openDock(url: string) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <MemoryRouter initialEntries={[url]}>
        <DockPage />
      </MemoryRouter>,
    );
  });
  return container;
}

/** Opens the lake with the angler stood at the shack, where the shop button opens the shop. */
async function openShack(url: string) {
  landed.stance = "shop";
  return openDock(url);
}

function lastScene() {
  return scene.mock.lastCall![0];
}

function pinCalmFallDay() {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 23, 12) });
}

describe("dock weather", () => {
  it("sends the ?sky= and ?season= overrides to the scene, the HUD, and the ambience", async () => {
    pinCalmFallDay();
    const page = await openDock("/?hour=night&sky=fog&season=winter");
    expect(lastScene()).toMatchObject({ hour: "night", sky: "fog", season: "winter" });
    expect(page.querySelector(".hud .eyebrow")?.textContent).toBe("Northern lake · Winter");
    expect(page.querySelector(".scene-wrap")?.getAttribute("data-sky")).toBe("fog");
    const chip = page.querySelector(".sky-chip");
    // Only the label sits in the HUD row; the blurb rides in the tooltip.
    expect(chip?.textContent).toBe("Fog");
    expect(chip?.getAttribute("title")).toMatch(new RegExp(`^${SKY_BLURB.fog} Wind: [A-Z][a-z ]+\\.$`));
    // A tooltip never reaches a screen reader: the blurbs of the sky and the season are read out beside their chips.
    expect(chip?.nextElementSibling?.className).toBe("sr-only");
    expect(chip?.nextElementSibling?.textContent).toBe(` · ${chip?.getAttribute("title")}`);
    expect(page.querySelector(".hud .eyebrow + .sr-only")?.textContent).toBe(" · Ice at the edges. Burbot and whitefish stir.");
    expect(fx.ambient.setConditions).toHaveBeenLastCalledWith("night", "fog", "winter");
  });

  it("names a full or new moon in the HUD eyebrow and sends the phase to the scene", async () => {
    const page = await openDock("/?hour=night&sky=clear&season=fall&moon=0.5");
    expect(page.querySelector(".hud .eyebrow")?.textContent).toBe("Northern lake · Fall · Full moon");
    expect((lastScene() as { moon?: number }).moon).toBe(0.5);
    act(() => root!.unmount());
    root = null;
    container?.remove();
    const crescent = await openDock("/?hour=night&sky=clear&season=fall&moon=0.15");
    expect(crescent.querySelector(".hud .eyebrow")?.textContent).toBe("Northern lake · Fall");
  });

  it("calls winter rain snow on the HUD, while the scene and the fish still read rain", async () => {
    const page = await openDock("/?hour=day&sky=rain&season=winter");
    expect(lastScene()).toMatchObject({ sky: "rain", season: "winter" });
    expect(page.querySelector(".sky-chip")?.textContent).toBe("Snow");
    expect(page.querySelector(".sky-chip")?.getAttribute("title")).toMatch(/^Snow on the water\. Pike and muskie hunt\. Wind: /);
  });

  it("dots the walk signs of the banks the season, hour and weather favor", async () => {
    pinCalmFallDay();
    const spring = await openDock("/?hour=day&sky=partly-cloudy&season=spring");
    const sign = (name: string) => [...spring.querySelectorAll(".walk-signs button")].find((button) => button.textContent?.startsWith(name));
    expect(sign("Reeds")?.getAttribute("aria-label")).toBe("Reeds: bites sooner now");
    expect(sign("Reeds")?.querySelector(".sign-now")).not.toBeNull();
    expect(sign("Point")?.querySelector(".sign-now")).toBeNull();
    act(() => root!.unmount());
    root = null;
    container?.remove();
    const summer = await openDock("/?hour=day&sky=clear&season=summer");
    const summerSigns = [...summer.querySelectorAll(".walk-signs button")].filter((button) => button.querySelector(".sign-now")).map((button) => button.textContent);
    expect(summerSigns).toEqual(["Dock •"]);
  });

  it.each([
    [416, "68%"],
    [260, "80%"],
    [208, "84%"],
  ] as const)("places the solid mark for a %i ms limit at %s", async (solidMs, left) => {
    vi.mocked(getMe).mockResolvedValue({ ...me, level: 2 });
    landed.bite = { hint: "Strike!", solidMs };
    const page = await openDock("/?hour=day&sky=clear");
    expect(page.querySelector<HTMLElement>(".cue-bar b")?.style.left).toBe(left);
  });

  it("says the call to strike at once, not after a long hint still being read", async () => {
    landed.bite = { hint: "It's gulping it down — strike!", solidMs: 520 };
    const page = await openDock("/?hour=day&sky=clear");
    expect(page.querySelector(".cue-bar")).not.toBeNull();
    expect(page.querySelector(".cue-bar b")).toBeNull();
    const hint = page.querySelector(".hint")!;
    expect(hint.getAttribute("aria-live")).toBe("polite");
    const now = hint.querySelector("[aria-live=assertive]")!;
    expect(now.textContent).toBe("It's gulping it down — strike!");
    expect(hint.textContent).toBe("It's gulping it down — strike!");
  });

  it("opens a cast's left-out reasons from its hint, and steps the focus off the button", async () => {
    landed.waiting = { hint: "Fresh water.", more: ["Glassy water, made for a topwater.", "The chop hides the topwater."] };
    const page = await openDock("/?hour=day&sky=clear");
    const more = page.querySelector<HTMLButtonElement>(".hint .hint-more")!;
    expect(more.textContent).toBe("2 more reasons");
    more.focus();
    await act(async () => more.click());
    expect(page.querySelector(".hint")?.textContent).toBe("Fresh water. Glassy water, made for a topwater. The chop hides the topwater.");
    expect(page.querySelector(".hint .hint-more")).toBeNull();
    expect(document.activeElement).not.toBe(more);
  });

  it("folds a long hint after its first sentence until Read more opens it, and steps the focus off the button", async () => {
    landed.fold = { hint: "You toss a handful. Top it up as it fades.", lead: "You toss a handful." };
    const page = await openDock("/?hour=day&sky=clear");
    const tail = page.querySelector(".hint .hint-tail")!;
    expect(tail.textContent).toBe(" Top it up as it fades.");
    expect(tail.hasAttribute("data-open")).toBe(false);
    const more = page.querySelector<HTMLButtonElement>(".hint .hint-tail-more")!;
    expect(more.textContent).toBe("Read more");
    more.focus();
    await act(async () => more.click());
    expect(tail.hasAttribute("data-open")).toBe(true);
    expect(document.activeElement).not.toBe(more);
  });

  it("folds a long wait hint with its left-out reasons, which come after Read more", async () => {
    landed.waiting = { hint: "Over the groundbait. Watch the bobber.", more: ["Fresh water."] };
    landed.fold = { hint: "Over the groundbait. Watch the bobber.", lead: "Over the groundbait." };
    const page = await openDock("/?hour=day&sky=clear");
    const hint = page.querySelector(".hint")!;
    const tail = hint.querySelector(".hint-tail")!;
    expect(tail.textContent).toBe(" Watch the bobber.");
    // index.css folds what follows a folded tail on a phone: the reasons button, and the reasons once opened.
    const reasons = hint.querySelector<HTMLButtonElement>(".hint-tail ~ .hint-more:not(.hint-tail-more)")!;
    expect(reasons.textContent).toBe("1 more reason");
    await act(async () => reasons.click());
    expect(hint.querySelector(".hint-tail ~ .hint-reasons")?.textContent).toBe("Fresh water.");
    await act(async () => hint.querySelector<HTMLButtonElement>(".hint-tail-more")!.click());
    expect(tail.hasAttribute("data-open")).toBe(true);
  });

  it("marks the walk signs of the banks whose giant is still out there, and the stance it is at", async () => {
    pinCalmFallDay();
    landed.stance = "dock";
    vi.mocked(getGiants).mockResolvedValue([
      { spot: "reeds", name: "Iron Jaw", speciesId: "pike", weight: 19, landedBy: null, landedAt: null, letGoBy: null, letGoByYou: false, bonus: 200 },
      { spot: "point", name: "Old Moss", speciesId: "carp", weight: 17, landedBy: "Mara", landedAt: "2026-10-20T10:00:00Z", letGoBy: null, letGoByYou: false, bonus: 0 },
      { spot: "dock", name: "Tarnish", speciesId: "smallmouth-bass", weight: 3.9, landedBy: null, landedAt: null, letGoBy: null, letGoByYou: false, bonus: 200 },
    ]);
    const spring = await openDock("/?hour=day&sky=partly-cloudy&season=spring");
    const sign = (name: string) => [...spring.querySelectorAll(".walk-signs button")].find((button) => button.textContent?.startsWith(name));
    expect(sign("Reeds")?.getAttribute("aria-label")).toBe("Reeds: bites sooner now · Iron Jaw, its giant, is still out there");
    expect(sign("Reeds")?.querySelector(".sign-giant")).not.toBeNull();
    expect(sign("Point")?.querySelector(".sign-giant")).toBeNull();
    expect(sign("Point")?.hasAttribute("aria-label")).toBe(false);
    expect(spring.querySelector(".stance-chip")?.textContent).toContain("· giant: Tarnish");
  });

  it("turns the bank underfoot's own sign into the night line with a shiner on, and marks the bank a line is out at", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, strength: 5, accuracy: 5 } });
    landed.stance = "dock";
    localStorage.setItem(shinerKey("u1"), "live");
    const page = await openDock("/?hour=day&sky=clear");
    const sign = (name: string) => [...page.querySelectorAll<HTMLButtonElement>(".walk-signs button")].find((button) => button.textContent?.startsWith(name));
    expect(sign("Night line")?.disabled).toBe(false);
    expect(sign("Night line")?.getAttribute("aria-label")).toBe("Dock: leave the shiner out on a night line here");
    act(() => root!.unmount());
    root = null;
    container?.remove();
    localStorage.setItem(nightLineKey("u1"), JSON.stringify({ spot: "reeds", setAt: Date.now() }));
    const later = await openDock("/?hour=day&sky=clear");
    const reeds = [...later.querySelectorAll(".walk-signs button")].find((button) => button.textContent?.startsWith("Reeds"));
    expect(reeds?.querySelector(".sign-line")).not.toBeNull();
    expect(reeds?.getAttribute("aria-label")).toMatch(/your night line is out here$/);
    // With a line out, the shiner stays on the hook rather than setting a second one.
    expect([...later.querySelectorAll(".walk-signs button")].some((button) => button.textContent === "Night line")).toBe(false);
  });

  it("names on the stance chip an old foe about the bank and another angler's lost trophy there", async () => {
    landed.stance = "dock";
    localStorage.setItem(oldFoeKey("u1"), JSON.stringify({ species: "smallmouth-bass", weight: 3.8, spot: "dock", at: Date.now() - 26 * 3_600_000 }));
    vi.mocked(getLodgeLost).mockResolvedValue({ lost: [{ id: "l1", speciesId: "smallmouth-bass", weight: 3.7, spot: "dock", at: "2026-10-19T10:00:00.000Z", by: "Mara" }], mineFound: [] });
    const page = await openDock("/?hour=day&sky=clear");
    const chip = page.querySelector(".stance-chip")?.textContent;
    expect(chip).toContain("· foe about");
    expect(chip).toContain("· lost trophy");
    localStorage.removeItem(oldFoeKey("u1"));
    vi.mocked(getLodgeLost).mockResolvedValue({ lost: [], mineFound: [] });
  });

  it("dims the walk signs of the banks fished hard, and says so to a screen reader", async () => {
    pinCalmFallDay();
    landed.fishedHard = ["point", "reeds"];
    const spring = await openDock("/?hour=day&sky=partly-cloudy&season=spring");
    const sign = (name: string) => [...spring.querySelectorAll(".walk-signs button")].find((button) => button.textContent?.startsWith(name));
    expect(sign("Point")?.getAttribute("data-cold")).toBe("1");
    expect(sign("Point")?.getAttribute("aria-label")).toBe("Point: fished hard");
    // A spring day still favors the reeds, so their sign says both.
    expect(sign("Reeds")?.getAttribute("aria-label")).toBe("Reeds: bites sooner now, but fished hard");
    expect(sign("Reeds")?.querySelector(".sign-now")).not.toBeNull();
    expect(sign("Drop-off")?.hasAttribute("data-cold")).toBe(false);
  });

  it("uses the day's weather on the same clock as the hour without an override", async () => {
    const now = new Date(2026, 9, 8, 22, 15);
    vi.useFakeTimers({ toFake: ["Date"], now });
    const page = await openDock("/?sky=storm");
    const sky = weatherForDay(now);
    expect(lastScene()).toMatchObject({ hour: lakeHour(now), sky });
    expect(page.querySelector(".hud")?.getAttribute("data-sky")).toBe(sky);
    expect(lastScene()).toMatchObject({ season: lakeSeason(now) });
    expect(fx.ambient.setConditions).toHaveBeenLastCalledWith(lakeHour(now), sky, lakeSeason(now));
  });

  it("writes the day's conditions into the field log with a landed fish", async () => {
    const now = new Date(2026, 9, 8, 14, 0);
    vi.useFakeTimers({ toFake: ["Date"], now });
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-dock-fog", points: 1, speciesId: perch.id, weight: 0.6 });
    landed.outcome = { kind: "landed", id: "catch-dock-fog", species: perch, weight: 0.6, spot: "dock", clean: false };
    await openDock("/?sky=fog");
    const kept = readStoredLogbook()?.catches.find((entry) => entry.id === "catch-dock-fog");
    expect(kept?.weather).toEqual(dailyConditions(now, "fog"));
    expect(recordCatch).toHaveBeenLastCalledWith(expect.objectContaining({ requestId: "catch-dock-fog", hour: "day", sky: "fog" }));
  });
});

describe("the landed card's points", () => {
  it("shows what the server paid once the catch is saved, and drops a tag the server didn't pay", async () => {
    const bass = fishById("smallmouth-bass")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "c-tag", points: 12, speciesId: bass.id, weight: 2 });
    const saved = { ...me, catches: [{ id: "c-tag", userId: "u", speciesId: bass.id, weight: 2, points: 12, spot: "dock" as const, hour: null, sky: null, season: null, golden: false, released: false, requestId: "catch-tagged", tagged: false, bonuses: [], createdAt: new Date().toISOString() }] };
    vi.mocked(getMe).mockResolvedValueOnce(me).mockResolvedValue(saved);
    landed.outcome = { kind: "landed", id: "catch-tagged", species: bass, weight: 2, spot: "dock", clean: false, tag: { id: "t1", by: "Mara" } };
    const page = await openDock("/");
    await act(async () => {
      await Promise.resolve();
    });
    const card = page.querySelector(".landed-card")!;
    expect(card.hasAttribute("data-camera-control")).toBe(true);
    expect([...card.querySelectorAll(".catch-score")].map((p) => p.textContent)).toEqual(["2 lb · Dock", "+12 pts"]);
    expect(card.textContent).not.toContain("Tagged by Mara");
  });

  it("shows a mastery stamp the server paid even when the card didn't reckon it", async () => {
    const bass = fishById("smallmouth-bass")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "c-m", points: 30, speciesId: bass.id, weight: 2 });
    const saved = { ...me, catches: [{ id: "c-m", userId: "u", speciesId: bass.id, weight: 2, points: 30, spot: "dock" as const, hour: null, sky: null, season: null, golden: false, released: false, requestId: "catch-mastered", tagged: false, bonuses: ["mastery" as const], createdAt: new Date().toISOString() }] };
    vi.mocked(getMe).mockResolvedValueOnce(me).mockResolvedValue(saved);
    landed.outcome = { kind: "landed", id: "catch-mastered", species: bass, weight: 2, spot: "dock", clean: false };
    const page = await openDock("/");
    await act(async () => {
      await Promise.resolve();
    });
    expect(page.querySelector(".landed-card")!.textContent).toContain("Mastered kind · 1.1× points");
  });

  it("keeps a lodge tag's stamp when the server paid it", async () => {
    const bass = fishById("smallmouth-bass")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "c-paid", points: 60, speciesId: bass.id, weight: 2 });
    const saved = { ...me, catches: [{ id: "c-paid", userId: "u", speciesId: bass.id, weight: 2, points: 60, spot: "dock" as const, hour: null, sky: null, season: null, golden: false, released: false, requestId: "catch-paid", tagged: true, bonuses: ["tag" as const], createdAt: new Date().toISOString() }] };
    vi.mocked(getMe).mockResolvedValueOnce(me).mockResolvedValue(saved);
    landed.outcome = { kind: "landed", id: "catch-paid", species: bass, weight: 2, spot: "dock", clean: false, tag: { id: "t2", by: "Mara" } };
    const page = await openDock("/");
    await act(async () => {
      await Promise.resolve();
    });
    const card = page.querySelector(".landed-card")!;
    expect(card.textContent).toContain("+60 pts");
    expect(card.textContent).toContain("Tagged by Mara");
  });
});

describe("dock scene fish", () => {
  it("shows the landed fish at its weight, and the fish that turned away on a missed strike", async () => {
    const perch = fishById("perch")!;
    landed.outcome = { kind: "miss", message: "Too slow.", fish: { species: perch, weight: 0.9 } };
    await openDock("/");
    expect(lastScene()).toMatchObject({ species: perch, weight: 0.9 });
    act(() => root?.unmount());
    container?.remove();

    const carp = fishById("carp")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-carp", points: 1, speciesId: carp.id, weight: 11 });
    landed.outcome = { kind: "landed", id: "catch-carp", species: carp, weight: 11, spot: "dock", clean: false };
    await openDock("/");
    expect(lastScene()).toMatchObject({ species: carp, weight: 11 });
  });

  it("shows no fish after a cast that missed the water", async () => {
    landed.outcome = { kind: "miss", message: "Missed the lake." };
    await openDock("/");
    expect(lastScene()).toMatchObject({ species: null, weight: 0 });
  });
});

describe("level-up toast", () => {
  it("waits out the catch card, then fills a status region that was already mounted", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const perch = fishById("perch")!;
    const levelThree: Me = {
      ...me,
      profile: { ...me.profile, points: 150, lifetimePoints: 150 },
      level: 3,
      spots: { ...me.spots, dropoff: true },
    };
    // The page load and the owner check before the save read level 1; the read after the save sees level 3.
    vi.mocked(getMe).mockResolvedValueOnce(me).mockResolvedValueOnce(me).mockResolvedValue(levelThree);
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-level", points: 150, speciesId: perch.id, weight: 0.6 });
    landed.outcome = { kind: "landed", id: "catch-level", species: perch, weight: 0.6, spot: "dock", clean: false };
    const page = await openDock("/");
    await act(async () => undefined);
    const chip = page.querySelector<HTMLElement>(".level-chip")!;
    expect(chip.firstChild?.textContent).toBe("Level 3");
    // 150 of 350 lifetime points: level 4 is 200 points off, and the chip says what it opens.
    expect(chip.title).toBe("200 points to level 4 · See a fish shadow before you strike.");
    expect(chip.querySelector(".sr-only")?.textContent).toBe(` · ${chip.title}`);
    expect(chip.querySelector<HTMLElement>(".level-fill")?.style.width).toBe("0%");
    expect(page.querySelector(".landed-card")).not.toBeNull();
    const status = page.querySelector(".level-status");
    expect(status?.getAttribute("role")).toBe("status");
    // A long look at the card must not use up the toast's time.
    act(() => vi.advanceTimersByTime(5000));
    expect(status?.textContent).toBe("");
    expect(fx.land).not.toHaveBeenCalled();

    landed.outcome = null;
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    expect(page.querySelector(".landed-card")).toBeNull();
    expect(page.querySelector(".level-status")).toBe(status);
    expect(status?.querySelector(".level-toast h2")?.textContent).toBe("Level 3");
    expect(status?.querySelector(".level-toast p")?.textContent).toBe("The Strike card marks how long a solid hook lasts. The drop-off is open — walk east along the shore.");
    expect(fx.land).toHaveBeenCalledTimes(1);

    // A quick recast hides it; coming back resumes the remaining time without a second chime.
    act(() => vi.advanceTimersByTime(2500));
    landed.outcome = { kind: "miss", message: "Too slow. The fish dropped the bait." };
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    expect(page.querySelector(".level-toast")).toBeNull();
    act(() => vi.advanceTimersByTime(10_000));
    landed.outcome = null;
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    expect(page.querySelector(".level-toast")).not.toBeNull();
    expect(fx.land).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1400));
    expect(page.querySelector(".level-toast")).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(page.querySelector(".level-toast")).toBeNull();
    expect(page.querySelector(".level-status")).toBe(status);
  });
});

describe("lodge records", () => {
  it("stamps a catch that beats the lodge record with the weight and angler it beat", async () => {
    vi.mocked(getSpeciesRecords).mockResolvedValue([{ speciesId: "pike", weight: 12.3, userId: "mara", holder: "Mara", at: "2026-10-01T00:00:00Z" }]);
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-big-pike", points: 40, speciesId: "pike", weight: 13.1 });
    const page = await openDock("/?hour=dusk&sky=rain");
    await act(async () => undefined);
    landed.outcome = { kind: "landed", id: "catch-big-pike", species: fishById("pike")!, weight: 13.1, spot: "reeds", clean: false };
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/?hour=dusk&sky=rain"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    const stamps = [...page.querySelectorAll(".landed-card .catch-stamp")].map((p) => p.textContent);
    expect(stamps).toContain("Lodge record · was 12.3 lb (Mara) · 1.5× points");
    const pike = fishById("pike")!;
    const points = catchPoints(pike, 13.1, false, LODGE_RECORD_BONUS * weeklyBonus(pike.id, localDate(new Date())) * (isGolden("catch-big-pike") ? GOLDEN_BONUS : 1));
    expect(page.querySelector(".landed-card")!.textContent).toContain(`+${points} pts`);
    expect(page.querySelector(".landed-card .guide-fish path")?.getAttribute("d")).toBe(pike.silhouette);
    expect(page.querySelector(".landed-card .guide-fish path")?.getAttribute("fill")).toBe(pike.color);
    expect(page.querySelector(".landed-card .catch-lore")?.textContent).toBe(pike.lore);
  });
});

describe("a run of clean fights", () => {
  it("stamps the third clean fight in a row with its bonus, counts it in the points and sends the run", async () => {
    const at = new Date(2026, 6, 15, 14, 0);
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    const perch = fishById("perch")!;
    expect(weeklyBonus(perch.id, at)).toBe(1);
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-clean-run", points: 1, speciesId: perch.id, weight: 0.8 });
    landed.outcome = { kind: "landed", id: "catch-clean-run", species: perch, weight: 0.8, spot: "dock", clean: true, notes: { perfectCast: false, hookedSolid: true, turnedRuns: 0, cleanRun: 3 } };
    const page = await openDock("/");
    const stamps = [...page.querySelectorAll(".landed-card .catch-stamp")].map((p) => p.textContent);
    expect(stamps).toContain("Clean fight · 3 in a row · 1.2× points");
    expect(stamps).toContain("Hooked solid");
    const points = catchPoints(perch, 0.8, true, CLEAN_RUN_BONUS * (isGolden("catch-clean-run") ? GOLDEN_BONUS : 1));
    expect(page.querySelector(".landed-card")!.textContent).toContain(`+${points} pts`);
    expect(vi.mocked(recordCatch).mock.lastCall?.[0]).toMatchObject({ requestId: "catch-clean-run", clean: true, cleanRun: 3 });
  });
});

describe("a personal best", () => {
  it("stamps a fish heavier than the angler's best of its kind with its bonus and counts it in the points", async () => {
    const at = new Date(2026, 6, 15, 14, 0);
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    const perch = fishById("perch")!;
    expect(weeklyBonus(perch.id, at)).toBe(1);
    vi.mocked(getMe).mockResolvedValue({ ...me, speciesStats: [{ speciesId: "perch", caught: 2, heaviest: 0.6, lastAt: "2026-07-10T12:00:00.000Z" }] });
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-pb", points: 1, speciesId: perch.id, weight: 0.8 });
    // The angler's book is loaded before the fish comes in, as it is on the water.
    const page = await openDock("/");
    landed.outcome = { kind: "landed", id: "catch-pb", species: perch, weight: 0.8, spot: "dock", clean: false };
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    const stamps = [...page.querySelectorAll(".landed-card .catch-stamp")].map((p) => p.textContent);
    expect(stamps).toContain("Personal best · was 0.6 lb · 1.25× points");
    const points = catchPoints(perch, 0.8, false, PB_BONUS * (isGolden("catch-pb") ? GOLDEN_BONUS : 1));
    expect(page.querySelector(".landed-card")!.textContent).toContain(`+${points} pts`);
  });
});

describe("species mastery", () => {
  it("stamps the fish that makes a kind Skilled, and pays a mastered kind its bonus", async () => {
    const at = new Date(2026, 6, 15, 14, 0);
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    const perch = fishById("perch")!;
    const land = async (caught: number, id: string) => {
      vi.mocked(getMe).mockResolvedValue({ ...me, speciesStats: [{ speciesId: "perch", caught, heaviest: 1.1, lastAt: "2026-07-10T12:00:00.000Z" }] });
      vi.mocked(recordCatch).mockResolvedValue({ id, points: 1, speciesId: perch.id, weight: 0.5 });
      const page = await openDock("/");
      landed.outcome = { kind: "landed", id, species: perch, weight: 0.5, spot: "dock", clean: false };
      await act(async () => {
        root!.render(
          <MemoryRouter initialEntries={["/"]}>
            <DockPage />
          </MemoryRouter>,
        );
      });
      return page;
    };
    const skilled = await land(14, "catch-skilled");
    expect([...skilled.querySelectorAll(".landed-card .catch-stamp")].map((p) => p.textContent)).toContain("Skilled: Yellow perch · 15 landed");
    act(() => root?.unmount());
    container?.remove();
    const mastered = await land(40, "catch-mastered");
    expect([...mastered.querySelectorAll(".landed-card .catch-stamp")].map((p) => p.textContent)).toContain("Mastered kind · 1.1× points");
    const points = catchPoints(perch, 0.5, false, MASTER_BONUS * (isGolden("catch-mastered") ? GOLDEN_BONUS : 1));
    expect(mastered.querySelector(".landed-card")!.textContent).toContain(`+${points} pts`);
  });
});

describe("days on the water", () => {
  it("shows the run of days on the HUD and files the catch under today's local day", async () => {
    const today = new Date();
    const day = (back: number) => {
      const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
      return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
    };
    vi.mocked(getMe).mockResolvedValue({ ...me, recentDays: [day(3), day(2), day(1)], longestStreak: 3 });
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-today", points: 1, speciesId: perch.id, weight: 0.6 });
    landed.outcome = { kind: "landed", id: "catch-today", species: perch, weight: 0.6, spot: "dock", clean: false };
    const page = await openDock("/?hour=day&sky=clear");
    await act(async () => undefined);
    expect(page.querySelector(".hud-streak")?.textContent).toBe("3 days in a row");
    expect(vi.mocked(recordCatch).mock.lastCall?.[0]).toMatchObject({ requestId: "catch-today", day: day(0) });
  });

  it("stamps the day's first fish on a run of three days or more with its bonus, and counts it in the points", async () => {
    const today = new Date();
    const day = (back: number) => {
      const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
      return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
    };
    vi.mocked(getMe).mockResolvedValue({ ...me, recentDays: [day(2), day(1)], longestStreak: 2 });
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-run", points: 1, speciesId: perch.id, weight: 0.6 });
    // The angler's days are loaded before the fish comes in, as they are on the water.
    const page = await openDock("/");
    landed.outcome = { kind: "landed", id: "catch-run", species: perch, weight: 0.6, spot: "dock", clean: false };
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    const stamps = [...page.querySelectorAll(".landed-card .catch-stamp")].map((p) => p.textContent);
    expect(stamps).toContain("First fish of day 3 in a row · 1.5× points");
    const points = catchPoints(perch, 0.6, false, DAY_RUN_BONUS * weeklyBonus(perch.id, localDate(new Date())) * (isGolden("catch-run") ? GOLDEN_BONUS : 1));
    expect(page.querySelector(".landed-card")!.textContent).toContain(`+${points} pts`);
  });
});

describe("presses carried over from a fight", () => {
  function pointer(target: Element, type: string, pointerId = 2, pointerType = "touch") {
    return target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType, detail: type === "click" ? 1 : 0 }));
  }

  it("blocks the reel finger while another finger taps the card and clicks Release", async () => {
    const species = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "net", points: 1, speciesId: species.id, weight: 0.6 });
    vi.mocked(releaseCatch).mockResolvedValue({ id: "net", released: true, bonus: 0 });
    landed.outcome = { kind: "landed", id: "net", species, weight: 0.6, spot: "dock", clean: false };
    const page = await openDock("/");
    const actions = page.querySelectorAll(".catch-actions :is(button, a)");
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      pointer(action, "pointerup");
      expect(pointer(action, "click")).toBe(false);
    }
    expect(releaseCatch).not.toHaveBeenCalled();
    const release = [...actions].find((action) => action.textContent === "Release")!;
    pointer(page.querySelector(".landed-card")!, "pointerdown", 3);
    expect(pointer(release, "click", 2)).toBe(false);
    pointer(release, "pointerup", 3);
    await act(async () => { pointer(release, "click", 3); });
    expect(releaseCatch).toHaveBeenCalledOnce();
  });

  it("accepts only one click without a pointer ID per press on the card", async () => {
    landed.outcome = { kind: "broke", message: "Line snapped" };
    const page = await openDock("/");
    const card = page.querySelector(".toast")!;
    const again = card.querySelector("button")!;
    const click = () => again.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(click()).toBe(false);
    pointer(card, "pointerdown");
    await act(async () => {
      expect(click()).toBe(true);
      expect(click()).toBe(false);
    });
  });

  it("allows Firefox accessibility actions without a press but blocks carried-over mouse and touch clicks", async () => {
    landed.outcome = { kind: "broke", message: "Line snapped" };
    const page = await openDock("/");
    const again = page.querySelector(".toast button")!;
    expect(pointer(again, "click", 0, "mouse")).toBe(false);
    expect(pointer(again, "click", 0, "touch")).toBe(false);
    await act(async () => { expect(pointer(again, "click", 0, "")).toBe(true); });
  });

  it("guards Cast again after a break without blocking clicks from the keyboard or a screen reader", async () => {
    landed.outcome = { kind: "broke", message: "Line snapped" };
    const page = await openDock("/");
    const again = page.querySelector(".toast button")!;
    expect(pointer(again, "click")).toBe(false);
    pointer(again, "pointerdown");
    pointer(again, "pointercancel");
    expect(pointer(again, "click")).toBe(false);
    await act(async () => {
      expect(again.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))).toBe(true);
    });
  });
});

describe("letting a fish go", () => {
  it("remembers a let-go pike at its bank, so it may bite there again another day", async () => {
    const pike = fishById("pike")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-pike", points: 5, speciesId: pike.id, weight: 6 });
    vi.mocked(releaseCatch).mockResolvedValue({ id: "catch-pike", released: true, bonus: 0 });
    landed.outcome = { kind: "landed", id: "catch-pike", species: pike, weight: 6, spot: "reeds", clean: false };
    const page = await openDock("/?hour=day&sky=clear");
    await act(async () => undefined);
    const release = [...page.querySelectorAll(".landed-card button")].find((b) => b.textContent === "Release") as HTMLButtonElement;
    await act(async () => release.click());
    expect(loadReleased()).toEqual([expect.objectContaining({ species: "pike", weight: 6, spot: "reeds" })]);
  });

  it("releases the landed fish from the card and drops it back in the scene", async () => {
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-release", points: 1, speciesId: perch.id, weight: 0.6 });
    vi.mocked(releaseCatch).mockResolvedValue({ id: "catch-release", released: true, bonus: 0 });
    landed.outcome = { kind: "landed", id: "catch-release", species: perch, weight: 0.6, spot: "dock", clean: false };
    const page = await openDock("/?hour=day&sky=clear");
    await act(async () => undefined);
    const release = [...page.querySelectorAll(".landed-card button")].find((b) => b.textContent === "Release") as HTMLButtonElement;
    expect(release).toBeDefined();
    expect(release.closest(".landed-card")?.hasAttribute("data-release-bonus")).toBe(false);
    await act(async () => release.click());
    expect(releaseCatch).toHaveBeenCalledWith("catch-release");
    expect(page.querySelector(".landed-card .catch-stamp.released")?.textContent).toBe("Released back into the lake");
    expect([...page.querySelectorAll(".landed-card .catch-actions :is(button, a)")].map((action) => action.textContent)).toEqual(["Keep fishing", "Field log", "Save picture"]);
    expect(page.querySelector(".landed-card .released + .panel-btn")?.textContent).toBe("Keep fishing");
    expect(scene.mock.lastCall?.[0].released).toBe(true);
  });

  it("offers and pays the trophy release bonus for a trophy-weight fish", async () => {
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-trophy", points: 30, speciesId: perch.id, weight: 1.2 });
    vi.mocked(releaseCatch).mockResolvedValue({ id: "catch-trophy", released: true, bonus: 20 });
    landed.outcome = { kind: "landed", id: "catch-trophy", species: perch, weight: 1.2, spot: "dock", clean: false };
    const page = await openDock("/?hour=day&sky=clear");
    await act(async () => undefined);
    const release = [...page.querySelectorAll(".landed-card button")].find((b) => b.textContent === "Release · +20 pts") as HTMLButtonElement;
    expect(release.closest(".landed-card")?.getAttribute("data-release-bonus")).toBe("20");
    await act(async () => release.click());
    expect(page.querySelector(".landed-card .catch-stamp.released")?.textContent).toBe("Released back into the lake · +20 pts for letting a trophy go");
  });

  it.each([
    ["failure", "kept"],
    ["failure", "pending"],
    ["success", "pending"],
    ["success", "released"],
  ] as const)("isolates a late release %s while the next catch is %s", async (result, next) => {
    const perch = fishById("perch")!;
    const url = "/?hour=day&sky=clear";
    const renderDock = () => act(async () => {
      root!.render(<MemoryRouter initialEntries={[url]}><DockPage /></MemoryRouter>);
    });
    let finishFirst!: () => void;
    let finishSecond!: () => void;
    const release = vi.mocked(releaseCatch)
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(new Promise((resolve, reject) => {
        finishFirst = () => result === "success" ? resolve({ id: "first", released: true, bonus: 0 }) : reject(new Error("offline"));
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishSecond = () => resolve({ id: "second", released: true, bonus: 20 });
      }));
    vi.mocked(recordCatch).mockResolvedValue({ id: "first", points: 1, speciesId: perch.id, weight: 0.6 });
    landed.outcome = { kind: "landed", id: "first", species: perch, weight: 0.6, spot: "dock", clean: false };
    const page = await openDock(url);
    const button = () => page.querySelector<HTMLButtonElement>(".landed-card button")!;
    await act(async () => button().click());
    await act(async () => button().click());
    await act(async () => button().click());
    expect(release).toHaveBeenCalledTimes(2);

    landed.outcome = null;
    await renderDock();
    vi.mocked(recordCatch).mockResolvedValue({ id: "second", points: 30, speciesId: perch.id, weight: 1.2 });
    landed.outcome = { kind: "landed", id: "second", species: perch, weight: 1.2, spot: "dock", clean: false };
    await renderDock();
    expect.soft(button().textContent).toBe("Release · +20 pts");
    if (next !== "kept") await act(async () => button().click());
    if (next === "released") await act(async () => finishSecond());
    await act(async () => finishFirst());
    expect(page.querySelector(".landed-card[data-release-retry], .landed-card .warn")).toBeNull();
    if (next === "pending") {
      expect(button().getAttribute("aria-disabled")).toBe("true");
      await act(async () => button().click());
      expect(release).toHaveBeenCalledTimes(3);
      await act(async () => finishSecond());
    }
    if (next === "kept") {
      expect(button().textContent).toBe("Release · +20 pts");
    } else {
      expect(page.querySelector(".landed-card .released")?.textContent).toContain("+20 pts");
    }
    const first = readStoredLogbook()?.catches.find((entry) => entry.id === "first");
    expect(first).toBeDefined();
    expect(first?.released ?? false).toBe(result === "success");
  });

  it("keeps the fish and says so when the release fails", async () => {
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-stuck", points: 1, speciesId: perch.id, weight: 0.6 });
    vi.mocked(releaseCatch).mockRejectedValue(new Error("offline"));
    landed.outcome = { kind: "landed", id: "catch-stuck", species: perch, weight: 0.6, spot: "dock", clean: false };
    const page = await openDock("/?hour=day&sky=clear");
    await act(async () => undefined);
    const release = [...page.querySelectorAll(".landed-card button")].find((b) => b.textContent === "Release") as HTMLButtonElement;
    await act(async () => release.click());
    expect(page.querySelector(".landed-card .warn")?.textContent).toContain("could not be released");
    expect(scene.mock.lastCall?.[0].released).toBe(false);

    let finish!: () => void;
    vi.mocked(releaseCatch).mockReturnValueOnce(new Promise((resolve) => {
      finish = () => resolve({ id: "catch-stuck", released: true, bonus: 0 });
    }));
    await act(async () => release.click());
    expect(release.closest(".landed-card")?.hasAttribute("data-release-retry")).toBe(true);
    expect(page.querySelector(".landed-card .warn")).toBeNull();
    expect(release.getAttribute("aria-disabled")).toBe("true");

    await act(async () => finish());
    expect(page.querySelector(".landed-card .warn")).toBeNull();
    expect(page.querySelector(".landed-card[data-release-retry] .released")).toBe(document.activeElement);
  });
});

describe("packing up", () => {
  it("recaps the outing from the HUD and files it in the field log as a trip", async () => {
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-trip", points: 3, speciesId: perch.id, weight: 0.7 });
    landed.outcome = { kind: "landed", id: "catch-trip", species: perch, weight: 0.7, spot: "dock", clean: true };
    const page = await openDock("/?hour=dusk&sky=fog");
    await act(async () => undefined);
    landed.outcome = null;
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/?hour=dusk&sky=fog"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    const packUp = [...page.querySelectorAll<HTMLButtonElement>(".hud button")].find((b) => b.textContent === "Pack up");
    expect(packUp).toBeDefined();
    act(() => packUp!.click());
    const recap = document.querySelector(".trip-recap");
    expect(recap?.querySelector("h2")?.textContent).toBe("Dusk at the dock · fog");
    expect(recap?.querySelector(".trip-recap-stats")?.textContent).toContain("0.7 lb");
    act(() => [...recap!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Write it in the book")!.click());
    const book = readStoredLogbook()!;
    const trip = book.trips.find((entry) => entry.title === "Dusk at the dock · fog");
    expect(trip).toBeDefined();
    expect(book.catches.find((entry) => entry.id === "catch-trip")?.tripId).toBe(trip!.id);
    expect(document.querySelector(".trip-recap-filed")?.textContent).toContain("Written in the book");
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".trip-recap button")].find((b) => b.textContent === "Back to the lake")!.click());
    expect(document.querySelector(".trip-recap")).toBeNull();
    expect([...page.querySelectorAll(".hud button")].some((b) => b.textContent === "Pack up")).toBe(false);
  });

  it("offers yesterday's unfiled outing when the dock opens, and lets it go", async () => {
    const yesterday = new Date(Date.now() - 86_400_000);
    const draft = {
      ...startSession(yesterday, "rain"),
      fish: [{ id: "old", speciesId: "pike", speciesName: "Northern pike", weight: 5, spot: "reeds" as const, hour: "night" as const, first: true, clean: false }],
    };
    localStorage.setItem(sessionKey("u1"), JSON.stringify(draft));
    await openDock("/?hour=day&sky=clear");
    await act(async () => undefined);
    const recap = document.querySelector(".trip-recap");
    expect(recap?.querySelector(".eyebrow")?.textContent).toBe("Your last trip");
    expect(recap?.querySelector(".trip-recap-firsts")?.textContent).toBe("New in the guide: Northern pike");
    act(() => [...recap!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Let it go")!.click());
    expect(document.querySelector(".trip-recap")).toBeNull();
    expect(localStorage.getItem(sessionKey("u1"))).toBeNull();
  });
});

describe("shore tracks", () => {
  it("puts other anglers' recent catches on the water and names the latest on the bank", async () => {
    const track: LodgeTrack = { id: "t1", displayName: "Mara", speciesId: "pike", spot: "reeds", createdAt: new Date(Date.now() - 12 * 60_000 - 5_000).toISOString() };
    vi.mocked(getLodgeTracks).mockResolvedValue([track]);
    const page = await openDock("/?hour=day&sky=clear");
    await act(async () => undefined);
    expect(lastScene().tracks).toEqual([track]);
    expect(page.querySelector(".lodge-tracks p")?.textContent).toBe("Mara · northern pike · Reeds · 12 min ago");
  });
});

describe("dock badges", () => {
  it("names a badge the saved catch earned once the catch card is gone, then clears it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const pike = fishById("pike")!;
    const none = badgeProgress([]);
    const rainPike = badgeProgress([{ speciesId: "pike", spot: "reeds", hour: "dusk", sky: "rain", season: "fall", clean: false, golden: false, released: false, count: 1, heaviest: 4 }]);
    vi.mocked(getMe).mockResolvedValueOnce({ ...me, badges: none }).mockResolvedValueOnce({ ...me, badges: none }).mockResolvedValue({ ...me, badges: rainPike });
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-pike", points: 9, speciesId: pike.id, weight: 4 });
    landed.outcome = { kind: "landed", id: "catch-pike", species: pike, weight: 4, spot: "reeds", clean: false };
    const page = await openDock("/?hour=dusk&sky=rain");
    await act(async () => undefined);
    expect(page.querySelector(".badge-toast")).toBeNull();

    landed.outcome = null;
    await act(async () => {
      root!.render(
        <MemoryRouter initialEntries={["/?hour=dusk&sky=rain"]}>
          <DockPage />
        </MemoryRouter>,
      );
    });
    expect(page.querySelector(".level-status .badge-toast h2")?.textContent).toBe("Rain pike");
    expect(page.querySelector(".badge-toast p")?.textContent).toBe("Land a pike in the rain.");
    act(() => vi.advanceTimersByTime(4300));
    expect(page.querySelector(".badge-toast")).toBeNull();
  });
});

describe("touch play", () => {
  it("keeps the email off the play HUD", async () => {
    const page = await openDock("/?hour=day&sky=clear");
    expect(page.textContent).toContain("Ash");
    expect(page.textContent).not.toContain("ash@stillwater.test");
  });

  it("walks the angler to a bank from its signpost", async () => {
    pinCalmFallDay();
    const { anglerPose } = await import("../game/scene/pose");
    const page = await openShack("/?hour=day&sky=clear");
    const signs = [...page.querySelectorAll<HTMLButtonElement>(".walk-signs button")];
    // At the shack the shop button leads the row.
    expect(signs.map((b) => b.textContent)).toEqual(["Open shop", "Dock", "Point", "Reeds", "Drop-off", "Shack"]);
    const reeds = signs.find((b) => b.textContent === "Reeds")!;
    act(() => reeds.click());
    const goal = anglerPose.route.at(-1);
    expect(goal).toBeDefined();
    expect(goal!.x).toBeLessThan(-13);
    anglerPose.route = [];
  });

  it("scrolls a sign reached by Tab whole into the row, but leaves a tapped one where it is", async () => {
    pinCalmFallDay();
    const page = await openDock("/?hour=day&sky=clear");
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });
    const sign = (name: string) => [...page.querySelectorAll<HTMLButtonElement>(".walk-signs button")].find((button) => button.textContent === name)!;
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      sign("Drop-off").focus();
    });
    expect(scroll).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    scroll.mockClear();
    act(() => {
      sign("Reeds").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      sign("Reeds").focus();
    });
    expect(scroll).not.toHaveBeenCalled();
  });

  it("opens the shop from the HUD button at the shack", async () => {
    const page = await openShack("/?hour=day&sky=clear");
    const open = page.querySelector<HTMLButtonElement>(".walk-shop")!;
    act(() => open.click());
    const shop = page.querySelector(".shop-overlay")!;
    expect(shop).not.toBeNull();
    expect(shop.getAttribute("role")).toBe("dialog");
    expect(document.activeElement).toBe(shop);
    expect(page.querySelector(".walk-signs")).toBeNull();
    expect(page.querySelector(".hint")?.getAttribute("aria-live")).toBe("polite");
  });

  it("names the shop by an h2 between the page's h1 and its sections' h3s", async () => {
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const shop = page.querySelector(".shop-overlay")!;
    const title = document.getElementById(shop.getAttribute("aria-labelledby")!)!;
    expect(title.tagName).toBe("H2");
    expect(title.textContent).toBe("The shack");
    const headings = [...shop.querySelectorAll("h2, h3")].map((h) => h.tagName);
    expect(headings[0]).toBe("H2");
    expect(headings.slice(1).every((tag) => tag === "H3")).toBe(true);
  });
});

describe("the shack's bait tin", () => {
  it("sells a handful of groundbait into the bag, up to what it carries, and keeps it for a reload", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 500 } });
    vi.mocked(buyGroundbait).mockClear();
    vi.mocked(buyGroundbait).mockResolvedValue({ profile: { ...me.profile, points: 440 } });
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const tin = page.querySelector(".bait-shop")!;
    const buy = tin.querySelector("button")!;
    expect(buy.textContent).toBe("A handful (60 pts)");
    expect(tin.querySelector("p")!.textContent).toBe("Keeps the fish feeding at a bank for 5 casts. In your bag: 1 of 3. Bait one bank 3 days running and its feeders expect it: the day's first handful there draws them in as after a top-up.");
    await act(async () => buy.click());
    expect(buyGroundbait).toHaveBeenCalledTimes(1);
    expect(tin.querySelector("p")!.textContent).toBe("Keeps the fish feeding at a bank for 5 casts. In your bag: 2 of 3. Bait one bank 3 days running and its feeders expect it: the day's first handful there draws them in as after a top-up.");
    await act(async () => buy.click());
    expect(tin.querySelector("p")!.textContent).toBe("Your bag is full: 3 handfuls. Bait one bank 3 days running and its feeders expect it: the day's first handful there draws them in as after a top-up.");
    expect(buy.getAttribute("aria-disabled")).toBe("true");
    await act(async () => buy.click());
    expect(buyGroundbait).toHaveBeenCalledTimes(2);
    expect(JSON.parse(localStorage.getItem(bagKey("u1"))!).handfuls).toBe(3);
  });

  it("will not sell to an angler short of points", async () => {
    vi.mocked(buyGroundbait).mockClear();
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const buy = page.querySelector<HTMLButtonElement>(".bait-shop button")!;
    expect(buy.getAttribute("aria-disabled")).toBe("true");
    await act(async () => buy.click());
    expect(buyGroundbait).not.toHaveBeenCalled();
  });

  it("prices its bait a fifth cheaper from level 17", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, level: 17, profile: { ...me.profile, points: 500, lifetimePoints: 57_000 } });
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    expect([...page.querySelectorAll(".bait-shop button")].map((button) => button.textContent)).toEqual(["A handful (48 pts)", "A live shiner (40 pts)", "A bucket aerator (120 pts)", "A worm (12 pts)", "A place in the worm bin (80 pts)", "A sack of bread crumb (96 pts)", "Bait the shiner trap (1 handful)"]);
  });

  it("sells a live shiner onto the hook, then into the bait bucket, and keeps it for a reload", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 500 } });
    vi.mocked(buyShiner).mockClear();
    vi.mocked(buyShiner).mockResolvedValue({ profile: { ...me.profile, points: 450 } });
    const page = await openShack("/?hour=day&sky=clear&season=fall");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const buy = [...page.querySelectorAll<HTMLButtonElement>(".bait-shop button")][1]!;
    const note = page.querySelector("#shiner-shop-note")!;
    expect(buy.textContent).toBe("A live shiner (50 pts)");
    expect(note.textContent).toBe("Goes on your hook for the next cast and draws the hunters at the bank.");
    await act(async () => buy.click());
    expect(buyShiner).toHaveBeenCalledTimes(1);
    expect(note.textContent).toBe("A shiner is on your hook, so another goes in your bait bucket, which holds 0 of 3. It keeps three days there.");
    await act(async () => buy.click());
    expect(buyShiner).toHaveBeenCalledTimes(2);
    expect(note.textContent).toBe("A shiner is on your hook, so another goes in your bait bucket, which holds 1 of 3. It keeps three days there.");
    expect(localStorage.getItem(shinerKey("u1"))).toBe("live");
    expect(JSON.parse(localStorage.getItem(baitBucketKey("u1"))!)).toHaveLength(1);
    localStorage.removeItem(shinerKey("u1"));
  });

  it("sells a worm into the tin until it is full, and keeps it for a reload", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 500 } });
    vi.mocked(buyWorm).mockClear();
    vi.mocked(buyWorm).mockResolvedValue({ profile: { ...me.profile, points: 485 } });
    localStorage.setItem(wormTinKey("u1"), JSON.stringify({ worms: WORM_TIN_WET - 1, day: localDate(new Date()) }));
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const buy = [...page.querySelectorAll<HTMLButtonElement>(".bait-shop button")].find((button) => button.textContent?.startsWith("A worm"))!;
    await act(async () => buy.click());
    expect(buyWorm).toHaveBeenCalledTimes(1);
    expect(page.querySelector("#worm-shop-note")?.textContent).toBe(`Your worm tin is full: ${WORM_TIN_WET} worms. 2 chopped into a handful of groundbait bring the perch in with the feeders.`);
    expect(JSON.parse(localStorage.getItem(wormTinKey("u1"))!).worms).toBe(WORM_TIN_WET);
    await act(async () => buy.click());
    expect(buyWorm).toHaveBeenCalledTimes(1);
    localStorage.removeItem(wormTinKey("u1"));
  });

  it("buys the aerator once, and the bucket shows it fitted from the profile the server sends back", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 500 } });
    vi.mocked(buyAerator).mockClear();
    vi.mocked(buyAerator).mockImplementation(async () => {
      vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 350, aerator: true } });
      return { profile: { ...me.profile, points: 350, aerator: true } };
    });
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const aeratorButton = () => page.querySelector<HTMLButtonElement>("[aria-describedby=aerator-note]")!;
    await act(async () => aeratorButton().click());
    expect(buyAerator).toHaveBeenCalledTimes(1);
    expect(aeratorButton().textContent).toBe("Bucket aerator fitted");
    expect(page.querySelector("#aerator-note")?.textContent).toBe("The aerator on your bait bucket keeps each spare shiner a day longer.");
    await act(async () => aeratorButton().click());
    expect(buyAerator).toHaveBeenCalledTimes(1);
  });

  it("buys the tin's place in the worm bin once, shown from the profile the server sends back", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 500 } });
    vi.mocked(buyWormBin).mockClear();
    vi.mocked(buyWormBin).mockImplementation(async () => {
      vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 400, wormBin: true } });
      return { profile: { ...me.profile, points: 400, wormBin: true } };
    });
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const binButton = () => page.querySelector<HTMLButtonElement>("[aria-describedby=worm-bin-note]")!;
    await act(async () => binButton().click());
    expect(buyWormBin).toHaveBeenCalledTimes(1);
    expect(binButton().textContent).toBe("Your place in the worm bin");
    await act(async () => binButton().click());
    expect(buyWormBin).toHaveBeenCalledTimes(1);
  });

  it("buys a sack of bread crumb once, shown from the profile the server sends back", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 500 } });
    vi.mocked(buyBreadCrumb).mockClear();
    vi.mocked(buyBreadCrumb).mockImplementation(async () => {
      vi.mocked(getMe).mockResolvedValue({ ...me, profile: { ...me.profile, points: 380, breadCrumb: true } });
      return { profile: { ...me.profile, points: 380, breadCrumb: true } };
    });
    const page = await openShack("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walk-shop")!.click());
    const crumbButton = () => page.querySelector<HTMLButtonElement>("[aria-describedby=bread-crumb-note]")!;
    await act(async () => crumbButton().click());
    expect(buyBreadCrumb).toHaveBeenCalledTimes(1);
    expect(crumbButton().textContent).toBe("Your sack of bread crumb");
    await act(async () => crumbButton().click());
    expect(buyBreadCrumb).toHaveBeenCalledTimes(1);
  });
});

describe("first-cast walkthrough", () => {
  it("greets a new angler on the dock with the aim chip lit, before the scene has said where they stand", async () => {
    const page = await openDock("/?hour=day&sky=clear");
    const chips = [...page.querySelectorAll(".walkthrough li")];
    expect(chips.map((chip) => chip.textContent)).toEqual(["Aim", "Charge", "Wait", "Strike", "Ease"]);
    expect(chips[0]!.getAttribute("data-state")).toBe("now");
    expect(page.querySelector(".walkthrough p")?.textContent).toBe("Point the mouse at the water close in front of you, or aim with the arrow keys.");
    expect(page.querySelector(".stance-chip")?.textContent).toMatch(/^Dock/);
    expect(page.querySelector(".walk-shop")).toBeNull();
    expect(page.querySelector(".hint")?.textContent).toMatch(/^Point at the water in front of you/);
    expect(page.querySelector(".scene-wrap")?.getAttribute("data-walkthrough")).toBe("1");
  });

  it("stays away once a fish is in the book or the angler skipped it", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, speciesStats: [{ speciesId: "perch", caught: 1, heaviest: 0.5, lastAt: "2026-10-10T12:00:00.000Z" }] });
    let page = await openDock("/?hour=day&sky=clear");
    expect(page.querySelector(".walkthrough")).toBeNull();
    act(() => root?.unmount());
    container?.remove();

    vi.mocked(getMe).mockResolvedValue(me);
    page = await openDock("/?hour=day&sky=clear");
    act(() => page.querySelector<HTMLButtonElement>(".walkthrough-skip")!.click());
    expect(page.querySelector(".walkthrough")).toBeNull();
    expect(page.querySelector(".scene-wrap")?.hasAttribute("data-walkthrough")).toBe(false);
    act(() => root?.unmount());
    container?.remove();

    page = await openDock("/?hour=day&sky=clear");
    expect(page.querySelector(".walkthrough")).toBeNull();
  });

  it("sends off the first landed fish and never shows again", async () => {
    const perch = fishById("perch")!;
    vi.mocked(recordCatch).mockResolvedValue({ id: "catch-first", points: 1, speciesId: perch.id, weight: 0.6 });
    landed.outcome = { kind: "landed", id: "catch-first", species: perch, weight: 0.6, spot: "dock", clean: false };
    const page = await openDock("/?hour=day&sky=clear");
    expect(page.querySelector(".walkthrough")?.getAttribute("data-step")).toBe("landed");
    expect(page.querySelector(".walkthrough p")?.textContent).toMatch(/first fish/);
    expect([...page.querySelectorAll(".walkthrough li")].every((chip) => chip.getAttribute("data-state") === "done")).toBe(true);
    expect(localStorage.getItem("stillwater.walkthrough.u1.v1")).toBe("done");
  });

  it("comes back from Settings at Aim, even with fish in the book, and stays through a reload until Skip", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...me, speciesStats: [{ speciesId: "perch", caught: 3, heaviest: 0.5, lastAt: "2026-10-10T12:00:00.000Z" }] });
    localStorage.setItem("stillwater.walkthrough.u1.v1", "done");
    let page = await openDock("/?hour=day&sky=clear");
    expect(page.querySelector(".walkthrough")).toBeNull();
    const gear = [...page.querySelectorAll<HTMLButtonElement>(".hud button")].find((b) => b.textContent === "Settings")!;
    act(() => gear.click());
    const again = page.querySelector<HTMLButtonElement>("[data-tips-again]")!;
    expect(again.textContent).toBe("Show the first-cast tips again");
    act(() => again.click());
    expect(page.querySelector(".settings-panel")).toBeNull();
    expect(page.querySelector(".walkthrough")?.getAttribute("data-step")).toBe("aim");
    expect(page.querySelector(".scene-wrap")?.getAttribute("data-walkthrough")).toBe("1");
    act(() => root?.unmount());
    container?.remove();

    page = await openDock("/?hour=day&sky=clear");
    expect(page.querySelector(".walkthrough")).not.toBeNull();
    act(() => page.querySelector<HTMLButtonElement>(".walkthrough-skip")!.click());
    expect(localStorage.getItem("stillwater.walkthrough.u1.v1")).toBe("done");
  });
});

describe("settings", () => {
  it("opens from the HUD, takes focus, mutes the sound, and closes on Escape", async () => {
    const page = await openDock("/?hour=day&sky=clear");
    const gear = [...page.querySelectorAll<HTMLButtonElement>(".hud button")].find((b) => b.textContent === "Settings")!;
    act(() => gear.click());
    const dialog = page.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Reeling");
    expect(dialog.contains(document.activeElement)).toBe(true);
    const mute = [...dialog.querySelectorAll<HTMLLabelElement>("label")].find((l) => l.textContent?.includes("Mute all"))!;
    act(() => mute.querySelector("input")!.click());
    expect(fx.enabled).toBe(false);
    expect([...page.querySelectorAll(".hud button")].some((b) => b.textContent === "Sound")).toBe(true);
    // From the checkbox that has focus, as a keyboard player would press it.
    act(() => mute.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", bubbles: true })));
    expect(page.querySelector('[role="dialog"]')).toBeNull();
    act(() => [...page.querySelectorAll<HTMLButtonElement>(".hud button")].find((b) => b.textContent === "Sound")!.click());
    expect(fx.enabled).toBe(true);
  });

  it("hides every panel in photo mode until H, Escape or a tap brings them back", async () => {
    const page = await openDock("/?hour=day&sky=clear");
    const root = page.querySelector(".dock-page")!;
    const key = (code: string) => act(() => window.dispatchEvent(new KeyboardEvent("keydown", { code, cancelable: true })));
    key("KeyH");
    expect(root.getAttribute("data-photo")).toBe("1");
    // The game never sees keys while the panels are away, so Space casts nothing.
    key("Space");
    expect(page.querySelector(".scene-wrap")!.getAttribute("data-phase")).toBe("idle");
    expect(page.querySelector("[data-photo-shutter]")?.textContent).toBe("Save this view");
    key("KeyP");
    expect(root.getAttribute("data-photo")).toBe("1");
    key("Escape");
    expect(root.hasAttribute("data-photo")).toBe(false);
    expect(page.querySelector("[data-photo-shutter]")).toBeNull();
    key("KeyH");
    act(() => page.querySelector<HTMLButtonElement>(".photo-exit")!.click());
    expect(root.hasAttribute("data-photo")).toBe(false);
    const gear = [...page.querySelectorAll<HTMLButtonElement>(".hud button")].find((b) => b.textContent === "Settings")!;
    act(() => gear.click());
    act(() => page.querySelector<HTMLButtonElement>("[data-photo-mode]")!.click());
    expect(page.querySelector('[role="dialog"]')).toBeNull();
    expect(root.getAttribute("data-photo")).toBe("1");
    key("KeyH");
    expect(root.hasAttribute("data-photo")).toBe(false);
  });

  it("opens the keys card on ? or from settings, and closes it on Escape", async () => {
    const page = await openDock("/?hour=day&sky=clear");
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "?", code: "Slash", shiftKey: true })));
    expect(page.querySelector(".keys-card")?.textContent).toContain("Photo mode");
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })));
    expect(page.querySelector(".keys-card")).toBeNull();
    const gear = [...page.querySelectorAll<HTMLButtonElement>(".hud button")].find((b) => b.textContent === "Settings")!;
    act(() => gear.click());
    act(() => page.querySelector<HTMLButtonElement>("[data-keys-card]")!.click());
    expect(page.querySelector(".settings-panel:not(.keys-card)")).toBeNull();
    expect(page.querySelector(".keys-card")).not.toBeNull();
  });

  it("quiets the lake in another tab unless the player keeps it playing there", async () => {
    const { fx } = await import("../game/fx");
    const { reloadSettings, updateSettings } = await import("../game/settings");
    await openDock("/?hour=day&sky=clear");
    const hide = (state: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
    };
    hide("hidden");
    expect(fx.away).toBe(true);
    hide("visible");
    expect(fx.away).toBe(false);
    act(() => updateSettings({ backgroundSound: true }));
    hide("hidden");
    expect(fx.away).toBe(false);
    hide("visible");
    localStorage.clear();
    reloadSettings();
  });

  it("changes the lure with Q and R while it can change", async () => {
    const page = await openDock("/?hour=day&sky=clear");
    const options = [...page.querySelectorAll<HTMLOptionElement>(".lure-choice option")].map((o) => o.value);
    expect(options.length).toBeGreaterThan(1);
    const select = () => page.querySelector<HTMLSelectElement>(".lure-choice select")!.value;
    const first = select();
    const at = options.indexOf(first);
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyR", cancelable: true })));
    expect(select()).toBe(options[(at + 1) % options.length]);
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ", cancelable: true })));
    expect(select()).toBe(first);
    localStorage.clear();
    (await import("../game/settings")).reloadSettings();
  });

  it("ties on last visit's lure when it is still packed", async () => {
    const { reloadSettings, updateSettings } = await import("../game/settings");
    const page = await openDock("/?hour=day&sky=clear");
    const options = [...page.querySelectorAll<HTMLOptionElement>(".lure-choice option")].map((o) => o.value);
    const last = options.at(-1)!;
    act(() => root?.unmount());
    container?.remove();
    updateSettings({ lastLure: last });
    const again = await openDock("/?hour=day&sky=clear");
    expect(again.querySelector<HTMLSelectElement>(".lure-choice select")?.value).toBe(last);
    expect(again.querySelector(".scene-wrap")?.getAttribute("data-lure")).toBe(last);
    localStorage.clear();
    reloadSettings();
  });
});

describe("dock lake hour", () => {
  it("turns the hour while you fish, under a veil that lifts again", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"], now: new Date(2026, 9, 8, 16, 59, 50) });
    const page = await openDock("/?sky=clear");
    expect(lastScene().hour).toBe("day");
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(page.querySelector(".hour-veil")?.textContent).toContain("Dusk settles on the water.");
    expect(lastScene().hour).toBe("day");
    await act(async () => {
      vi.advanceTimersByTime(1_200);
    });
    expect(lastScene().hour).toBe("dusk");
    expect(page.querySelector(".scene-wrap")?.getAttribute("data-hour")).toBe("dusk");
    await act(async () => {
      vi.advanceTimersByTime(2_100);
    });
    expect(page.querySelector(".hour-veil")).toBeNull();
  });

  it("lets the day's sky turn on its schedule, under the same veil, unless ?sky= pins it", async () => {
    const day = Array.from({ length: 90 }, (_, n) => new Date(2026, 9, 1 + n, 12)).find((d) => {
      const turn = skyTurnForDay(d);
      return turn !== null && weatherForDay(d) === "clear";
    })!;
    const turn = skyTurnForDay(day)!;
    vi.useFakeTimers({
      toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"],
      now: new Date(day.getFullYear(), day.getMonth(), day.getDate(), turn.hour - 1, 59, 50),
    });
    const page = await openDock("/?hour=day");
    expect(lastScene().sky).toBe("clear");
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(page.querySelector(".hour-veil")?.textContent).toContain("Clouds roll in over the lake.");
    await act(async () => {
      vi.advanceTimersByTime(1_200);
    });
    expect(lastScene().sky).toBe(turn.to);
    expect(page.querySelector(".scene-wrap")?.getAttribute("data-sky")).toBe(turn.to);
    act(() => root!.unmount());
    root = null;
    container?.remove();
    const pinned = await openDock("/?hour=day&sky=clear");
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(pinned.querySelector(".hour-veil")).toBeNull();
    expect(lastScene().sky).toBe("clear");
  });

  it("keeps a pinned ?hour= however long you stay", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"], now: new Date(2026, 9, 8, 16, 59, 50) });
    const page = await openDock("/?hour=day&sky=clear");
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(page.querySelector(".hour-veil")).toBeNull();
    expect(lastScene().hour).toBe("day");
  });
});

describe("the way into the lake and out", () => {
  it("says the lake is loading, and after a failed load offers Try again and the start page", async () => {
    vi.mocked(getMe).mockRejectedValueOnce(new Error("request failed (503)")).mockResolvedValue(me);
    const page = await openDock("/?hour=day&sky=clear");
    expect(page.textContent).toContain("Request failed (503)");
    expect([...page.querySelectorAll("a")].find((a) => a.textContent === "Back to start")?.getAttribute("href")).toBe("/");
    const again = [...page.querySelectorAll("button")].find((button) => button.textContent === "Try again")!;
    await act(async () => again.click());
    expect(getMe).toHaveBeenCalledTimes(2);
    expect(page.querySelector(".hud")).not.toBeNull();
  });

  it("asks before signing out, and signs out only on yes", async () => {
    const page = await openDock("/?hour=day&sky=clear");
    const logout = [...page.querySelectorAll("button")].find((button) => button.textContent === "Logout")!;
    vi.stubGlobal("confirm", vi.fn(() => false));
    await act(async () => logout.click());
    expect(authClient.signOut).not.toHaveBeenCalled();
    vi.stubGlobal("confirm", vi.fn(() => true));
    await act(async () => logout.click());
    expect(authClient.signOut).toHaveBeenCalledTimes(1);
  });
});
