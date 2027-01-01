import { useEffect, useMemo, useRef } from "react";
import { CLEAN_RUN_FROM } from "@stillwater/shared";
import { canTurnRuns, ESCAPE_LINE, FRAYED_SNAP, fightLines, isCleanFight, jumpLines, RED_TENSION, SHORT_LINE, SOFT_MOUTHS, staminaState, TIGHT_TENSION, tensionZone, wrapsLine, type FightPerformance, type FightSim, type StaminaState, type TensionZone, NET_BOLT_LINE, LEAPERS, NET_SHY } from "../game/fight";
import { nextDrag, type Drag } from "../game/drag";
import { LINE_SNAP } from "../game/lineWeight";
import { habitLines } from "../game/habitLines";
import { updateSettings, useSettings } from "../game/settings";
import type { Fight } from "../game/useFishingGame";
import { useLang, useT } from "../i18n";
import { weightText } from "../i18n/content";

type Props = {
  fight: Fight;
  sim: { current: FightSim | null };
  performance: { current: FightPerformance | null };
  /** The heaviest of this species in the field log, in pounds; a heavier fish on the line says so. */
  best?: number | null;
  /** The hookset's message (or a call made mid-fight), shown for a while at the top of the card, since the hint is hidden in a fight. */
  note?: string | null;
  /** Clean fights landed in a row this session before this one: landing this one clean too makes a run that earns more. */
  cleanRun?: number;
};

const ZONE_COLOR: Record<TensionZone, string> = { easy: "#6a8f5a", tight: "#d9a94e", red: "#b85c38" };
/** Said in words next to the bar, so the zone reads without telling green from red. */
const ZONE_WORD: Record<TensionZone, string> = { easy: "Easy", tight: "Tight", red: "Too tight" };
/** How much fight the fish has left, beside the line bar: its runs weaken and it comes in faster as it tires. */
const STAMINA_WORD: Record<StaminaState, string> = { fresh: "Fish fresh", tiring: "Fish tiring", spent: "Fish played out" };
const DRAG_WORD: Record<Drag, string> = { light: "Drag: light", normal: "Drag: normal", heavy: "Drag: heavy" };
const DRAG_LINE: Record<Drag, string> = {
  light: "A run takes more line, even as you reel, but pulls softly",
  normal: "Light lets a run go easy; heavy holds it short",
  heavy: "A run takes less line, but loads it even let go, and tires your arm: if a strong one goes red, ease it at once",
};
/** On light line the drag decides whether a strong run breaks it: a light one slips first, a heavy one snaps it. */
const LIGHT_LINE_DRAG: Record<Drag, string> = {
  light: "On light line it slips before the line breaks, even as you reel: the run takes line instead",
  normal: "On light line set it light: it slips before the line breaks",
  heavy: "On light line a strong run snaps it, even let go: set it light, even mid-run",
};
/** On heavy line at cover a heavy drag stops a tiring fish's unturned run short of the weeds or the wood. */
const HEAVY_LINE_COVER_DRAG: Record<Drag, string> = {
  light: "On heavy line set it heavy: it holds a tiring fish out of cover",
  normal: "On heavy line set it heavy: it holds a tiring fish out of cover",
  heavy: "On heavy line it holds a tiring fish out of cover, but loads the line even let go and tires your arm: a strong run goes red, and easing it then lets the fish in",
};

export function FightBar({ fight, sim, performance, best = null, note = null, cleanRun = 0 }: Props) {
  const { reelMode, drag } = useSettings();
  const canTurn = canTurnRuns(fight.species.challenge);
  const softMouth = SOFT_MOUTHS.has(fight.species.id);
  const frayed = sim.current?.frayed;
  /** Where the line breaks on the tension bar: short of its end for a frayed or a light line. */
  const snapMark = (frayed ? FRAYED_SNAP : 1) * LINE_SNAP[fight.line ?? "standard"];
  const dragLines =
    fight.line === "light"
      ? LIGHT_LINE_DRAG
      : fight.line === "heavy" && canTurn && (fight.water === "weeds" || wrapsLine(fight.water))
        ? HEAVY_LINE_COVER_DRAG
        : DRAG_LINE;
  const t = useT();
  const lang = useLang();
  const card = useRef<HTMLDivElement>(null);
  const tensionFill = useRef<HTMLDivElement>(null);
  const lineFill = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const clean = useRef<HTMLParagraphElement>(null);
  // A language change reads the lines again.
  const lines = useMemo(() => fightLines(fight.species.challenge), [fight.species.challenge, lang]);
  const leapLines = useMemo(() => jumpLines(), [lang]);
  // Landed clean, this one would make a run long enough to earn more: say so while it is still clean.
  const cleanLine = cleanRun + 1 >= CLEAN_RUN_FROM ? t("Clean fight · 1.5× points · {n} in a row: 1.2× more", { n: cleanRun + 1 }) : t("Clean fight · 1.5× points");
  const habits = useMemo(() => habitLines(fight.species.id, fight.strongLift), [fight.species.id, fight.strongLift, lang]);
  const tensionMeter = useRef<HTMLDivElement>(null);
  const zoneWord = useRef<HTMLSpanElement>(null);
  const lineMeter = useRef<HTMLDivElement>(null);
  const staminaWord = useRef<HTMLSpanElement>(null);
  const steerLine = useRef<HTMLParagraphElement>(null);
  const overrunFill = useRef<HTMLElement>(null);
  const peakMark = useRef<HTMLElement>(null);
  const shortWord = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let spokenAt = -Infinity;
    let spokenShort = false;
    const loop = (now: number) => {
      const state = sim.current;
      if (state) {
        const zone = tensionZone(state.tension);
        if (tensionFill.current) {
          tensionFill.current.style.width = `${Math.min(100, state.tension * 100)}%`;
          tensionFill.current.style.backgroundColor = ZONE_COLOR[zone];
        }
        if (tensionMeter.current && tensionMeter.current.dataset.zone !== zone) {
          tensionMeter.current.dataset.zone = zone;
          if (zoneWord.current) zoneWord.current.textContent = t(ZONE_WORD[zone]);
        }
        const tired = staminaState(state.stamina);
        if (staminaWord.current && staminaWord.current.dataset.stamina !== tired) {
          staminaWord.current.dataset.stamina = tired;
          staminaWord.current.textContent = t(STAMINA_WORD[tired]);
        }
        if (lineFill.current) {
          lineFill.current.style.width = `${Math.min(100, Math.max(0, (1 - state.line) * 100))}%`;
        }
        // Line the fish takes past where it was hooked eats the bar from the right, toward the escape.
        const overrun = Math.min(1, Math.max(0, (state.line - 1) / (ESCAPE_LINE - 1)));
        if (overrunFill.current) overrunFill.current.style.width = `${overrun * 100}%`;
        const short = state.line >= SHORT_LINE;
        // The warning takes the stamina word's place, so a long translation still fits on one line.
        if (shortWord.current && shortWord.current.hidden === short) {
          shortWord.current.hidden = !short;
          if (staminaWord.current) staminaWord.current.hidden = short;
        }
        // Written only on a change, so the live region speaks each new call once.
        const call =
          state.slipping
            ? t("KEEP IT TIGHT — it's slithering off the hook!")
            : state.shyBolt && !state.netting && state.surge === 0 && state.line > NET_BOLT_LINE / 2
            ? t("It saw the net and bolted — bring it back!")
            : state.netting
            ? state.netHead
              ? t("NOW — net it!")
              : t("At the net — let go, then strike as its head comes up!")
            : state.tearing
            ? t("EASE OFF — the hook is tearing out!")
            : state.roll && state.surge === 1
            ? t("Let go now — it's going to roll!")
            : state.roll && state.surge === 2
            ? t("EASE OFF — it's rolling on the line!")
            : state.tailWalk && state.surge === 2
            ? t("BOW — it's tail-walking across the top!")
            : state.charge && state.surge === 1
            ? t("It's turning toward you — get ready to reel!")
            : state.charge && state.surge === 2
            ? t("REEL — it's charging straight at you!")
            : state.secondWind && state.surge === 1 && !state.jump
            ? t("Let go now — it found a second wind!")
            : state.secondWind && state.surge === 2 && !state.jump
            ? t("Let it run — a second wind, it'll tire again!")
            : state.firstRun && state.surge === 1
            ? t("Let go now — its first run is the long one!")
            : state.firstRun && state.surge === 2
            ? t("Let it run — the first run is the longest!")
            : state.lastRun && state.encore && state.surge === 1 && !state.jump
            ? t("Not done yet — let go, one more run!")
            : state.lastRun && state.surge === 1 && !state.jump
            ? t("Let go now — it sees the net!")
            : state.surge === 0 && state.shake
              ? t("It's shaking its head — ease off a moment!")
            : state.surge === 0 && state.secondWind
              ? t("Second wind — it's gathering itself!")
            : state.surge === 0 && state.sulk && state.lifting
              ? t("It's lifting — ease off and pump once more!")
            : state.surge === 0 && state.sulk
              ? t("It's sulking on the bottom — ease off, then pump!")
              : state.surge === 0 && state.weeded
              ? t("It ran into the weeds — reel slow and steady!")
              : state.surge === 0 && state.wrapped
              ? fight.water === "log"
                ? t("It wrapped the line round the log — ease off till it swings free!")
                : t("It wrapped the line round a piling — ease off till it swings free!")
              : state.surge === 2 && state.downstream
              ? t("It's running with the current — turn it upstream!")
              : state.surge === 2 && state.darted && !state.turning
              ? t("It darted the other way — switch sides!")
              : state.surge === 2 && state.rocky
              ? t("It's dragging the line over the rocks — turn it!")
              : state.surge === 0 && tired === "spent"
              ? t("It's played out — reel it in!")
              : state.surge === 0 && state.armTired
              ? t("Your arm is tiring — rest it a moment between pumps.")
              : (state.jump ? leapLines : lines)[state.surge]!;
        if (status.current && status.current.textContent !== call) status.current.textContent = call;
        // Screen readers get the bars as meters, refreshed four times a second rather than every frame,
        // ...or at once when the line starts running out.
        if (now - spokenAt >= 250 || short !== spokenShort) {
          spokenAt = now;
          spokenShort = short;
          const percent = Math.round(Math.min(1, state.tension) * 100);
          tensionMeter.current?.setAttribute("aria-valuenow", String(percent));
          tensionMeter.current?.setAttribute("aria-valuetext", `${percent}% · ${t(ZONE_WORD[tensionZone(state.tension)])}`);
          const lineIn = Math.round(Math.min(1, Math.max(0, 1 - state.line)) * 100);
          lineMeter.current?.setAttribute("aria-valuenow", String(lineIn));
          lineMeter.current?.setAttribute(
            "aria-valuetext",
            `${lineIn}% · ${t(STAMINA_WORD[tired])}${short ? ` · ${t("Running out of line!")}` : ""}`,
          );
        }
        // Which way to pull the rod: said once a run is coming, and cheered while it is being turned. A leap or a roll can't be turned.
        const steerCall = state.surge === 0 ? (state.headTurned ? "head" : "calm") : state.roll ? "roll" : state.jump ? "leap" : state.charge ? "charge" : state.turning ? "turning" : state.withRun ? "with" : state.runSide > 0 ? "left" : "right";
        if (steerLine.current && steerLine.current.dataset.call !== steerCall) {
          steerLine.current.dataset.call = steerCall;
          for (const part of steerLine.current.querySelectorAll<HTMLElement>("[data-for]")) part.hidden = part.dataset.for !== steerCall;
        }
        const record = performance.current;
        // The fight's highest tension stays marked, so the angler sees how near the red they came.
        if (peakMark.current && record) {
          peakMark.current.hidden = false;
          peakMark.current.style.left = `${Math.min(100, record.peakTension * 100)}%`;
          peakMark.current.dataset.zone = tensionZone(record.peakTension);
        }
        if (clean.current && record) {
          const stillClean = isCleanFight(record);
          clean.current.textContent = stillClean ? cleanLine : t("Clean bonus lost");
          clean.current.classList.toggle("lost", !stillClean);
        }
        if (card.current) {
          card.current.dataset.surge = String(state.surge);
          card.current.dataset.challenge = fight.species.challenge;
          card.current.classList.toggle("surging", state.surge === 2);
          card.current.dataset.jump = state.jump ? "1" : "0";
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [fight.species.challenge, fight.water, leapLines, lines, performance, sim, t, cleanLine]);

  return (
    <div ref={card} className="fight-bar">
      <header>
        <h2>{t(fight.species.name)}</h2>
        <span>{weightText(fight.weight)}</span>
      </header>
      {best !== null && fight.weight > best && (
        <p className="fight-best">{t("Heavier than your best ({weight})", { weight: weightText(best) })}</p>
      )}
      {note && !fight.underpowered && (
        <p className="fight-note" role="status">
          {note}
        </p>
      )}
      {fight.underpowered ? (
        <p className="warn">{t("This fish is too heavy for your line.")}</p>
      ) : (
        <>
          <span className="fight-label" id="fight-tension-label">
            {t("Tension")}
            <span ref={zoneWord} className="fight-zone" aria-hidden="true">
              {t(ZONE_WORD.easy)}
            </span>
          </span>
          <div
            ref={tensionMeter}
            className="bar"
            role="meter"
            aria-labelledby="fight-tension-label"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={0}
            data-zone="easy"
          >
            {/* The red zone is hatched, so it stands out without colour. */}
            <i className="danger-zone" style={{ left: `${RED_TENSION * 100}%` }} />
            <div ref={tensionFill} className="fill" />
            <i className="tick" style={{ left: `${TIGHT_TENSION * 100}%` }} />
            <i className="tick tick-red" style={{ left: `${RED_TENSION * 100}%` }} />
            {/* Light or frayed line breaks before the end of the bar. */}
            {snapMark < 1 && <i className="tick tick-frayed" style={{ left: `${snapMark * 100}%` }} title={frayed ? t("Frayed line: it snaps here") : t("Light line: it snaps here")} />}
            <i ref={peakMark} className="peak" hidden />
          </div>
          <span className="fight-label" id="fight-line-label">
            {t("Line in")}
            <span ref={staminaWord} className="fight-stamina" aria-hidden="true" data-stamina="fresh">
              {t(STAMINA_WORD.fresh)}
            </span>
            <span ref={shortWord} className="fight-short" aria-hidden="true" hidden>
              {t("Running out of line!")}
            </span>
          </span>
          <div ref={lineMeter} className="bar" role="meter" aria-labelledby="fight-line-label" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
            <div ref={lineFill} className="fill" />
            <i ref={overrunFill} className="overrun" />
          </div>
          <p ref={status} className="fight-status" role="status" aria-live="assertive">
            {lines[0]}
          </p>
          {canTurn && (
          <p ref={steerLine} className="fight-steer" data-call="calm">
            <span data-for="calm">
              <span className="on-pointer">{t("Turn a run: hold ← A or → D the other way")}</span>
              <span className="on-touch">{t("Turn a run: hold the side button the other way")}</span>
              <span className="on-pad">{t("Turn a run: push the left stick the other way")}</span>
            </span>
            <span data-for="left" hidden>
              {t("It runs right — pull left")} <span className="on-pointer">{t("(← or A)")}</span>
              <span className="on-pad">{t("(left stick)")}</span>
            </span>
            <span data-for="right" hidden>
              {t("It runs left — pull right")} <span className="on-pointer">{t("(→ or D)")}</span>
              <span className="on-pad">{t("(left stick)")}</span>
            </span>
            <span data-for="turning" hidden>
              {t("Turning it!")}
            </span>
            <span data-for="head" hidden>
              {t("Its head is turned — reel now to win line")}
            </span>
            <span data-for="with" hidden>
              {t("Wrong way: pulling with the run gives it line — pull the other side")}
            </span>
            <span data-for="leap" hidden>
              {t("A leap can't be turned — just let go")}
            </span>
            <span data-for="roll" hidden>
              {t("A roll can't be turned — just let go")}
            </span>
            <span data-for="charge" hidden>
              {t("A charge can't be turned — just reel")}
            </span>
          </p>
          )}
          <div className="fight-conditions">
            {fight.water === "weeds" && !fight.pads && <p className="fight-water fight-risk">{t("Reeds: turn every run, or it goes into the weeds")}</p>}
            {fight.water === "weeds" && fight.pads && <p className="fight-water fight-risk">{t("Lily pads: turn every run, or it dives into the pad stems")}</p>}
            {fight.water === "current" && <p className="fight-water fight-risk">{t("Inlet: the current takes line while you rest, and helps a run downstream")}</p>}
            {fight.water === "deep" && <p className="fight-water">{t("Drop-off: runs dive and pull harder, but tire the fish faster")}</p>}
            {fight.water === "rocks" && !fight.edge && <p className="fight-water fight-risk">{t("Point: turn every run; reeling while it drags over the rocks frays the line")}</p>}
            {fight.line === "light" && (
              <p className="fight-water fight-risk">
                {canTurn && fight.weedFrays
                  ? t("Light line: it snaps sooner, and the weed stems fray it if the fish goes in, so turn every run")
                  : t("Light line: it snaps sooner, so keep out of the red")}
              </p>
            )}
            {fight.line === "heavy" && (
              <p className="fight-water">
                {canTurn && fight.water === "weeds"
                  ? t("Heavy line: it holds more strain before it snaps, and pulls the fish out of the weeds in half the time")
                  : canTurn && wrapsLine(fight.water)
                    ? t("Heavy line: it holds more strain before it snaps, and a wrapped line comes free in half the time")
                    : t("Heavy line: it holds more strain before it snaps")}
              </p>
            )}
            {fight.wired && <p className="fight-water">{t("Wire leader: its teeth can't fray the line")}</p>}
            {fight.rising && LEAPERS.has(fight.species.id) && <p className="fight-water">{t("Risen to the hatch: it is at the top already, so its first run is a leap — bow")}</p>}
            {fight.lantern && !NET_SHY.has(fight.species.id) && <p className="fight-water">{t("Lantern light: it will see the net in the light and bolt from it once, so be ready to bring it back")}</p>}
            {fight.fired && <p className="fight-water">{t("Fired up on the fry: its first run doesn't tire it at all")}</p>}
            {fight.hookWise && !fight.fired && <p className="fight-water">{t("It has felt the hook before: its first run doesn't tire it at all")}</p>}
            {fight.foam && <p className="fight-water fight-risk">{t("Foam lane: the wind's drift is strongest here, so a slack line drifts out faster still")}</p>}
            {fight.bed && <p className="fight-water">{t("Egg raider: chased off the beds by the sunfish, its first run is the long one")}</p>}
            {fight.edge && <p className="fight-water fight-risk">{t("Rock edge: runs dive off the ledge, pulling harder but tiring the fish faster")}</p>}
            {fight.weedBall && <p className="fight-water fight-risk">{t("Duckweed: a ball of weed on the line slows the reel till its first run strips it off")}</p>}
            {fight.farRock && canTurn && <p className="fight-water fight-risk">{t("Far rock: turn every run; reeling while it drags round the rock frays the line")}</p>}
            {fight.water === "pilings" && canTurn && <p className="fight-water fight-risk">{t("Dock: turn every run, or it wraps the line round a piling and frays it")}</p>}
            {fight.water === "log" && canTurn && <p className="fight-water fight-risk">{t("Sunken log: turn every run, or it wraps the line round the log and frays it")}</p>}
            {fight.water === "boat" && (
              <p className="fight-water">
                {fight.windy === "strong"
                  ? t("Boat: the strong wind holds the hull back on its anchor line, so it follows a run less and runs take more line")
                  : t("Boat: it swings to follow a run, so runs take less line")}
              </p>
            )}
            {frayed && <p className="fight-water fight-risk fight-wide" role="status">{t("line frayed")}</p>}
            {fight.lightHook && (
              <p className={softMouth ? "fight-water fight-risk fight-wide" : "fight-water fight-risk"}>
                {t("Hooked light: reel in the red and the hook pulls out")}
              </p>
            )}
            {habits.map((line) => (
              <p key={line} className={softMouth && !fight.lightHook ? "fight-water fight-habit fight-risk" : "fight-water fight-habit"}>
                {line}
              </p>
            ))}
            {fight.windy && (
              <p className="fight-water fight-wind fight-risk">
                {fight.windy === "strong" ? t("Strong wind: a slack line drifts out much faster") : t("Breezy: a slack line drifts out faster")}
              </p>
            )}
          </div>
          <p className="fight-drag" data-snap-risk={(fight.line === "light" && drag === "heavy") || undefined}>
            <button
              type="button"
              className="fight-drag-btn"
              title={t("Turn the reel's drag: light, normal or heavy. Eased, it gives at once; tightened, it takes hold from the next run.")}
              onClick={(event) => {
                // Leave Space free for reeling.
                event.currentTarget.blur();
                updateSettings({ drag: nextDrag(drag) });
              }}
            >
              {t(DRAG_WORD[drag])}
              <span className="on-pointer"> (F)</span>
            </button>{" "}
            <span className="fight-drag-line">{t(dragLines[drag])}</span>
          </p>
          <p ref={clean} className="fight-clean">{cleanLine}</p>
          {reelMode === "toggle" ? (
            <p className="fight-controls">
              <span className="on-pointer">{t("TAP click / Space to start reeling")}</span>
              <span className="on-touch">{t("TAP the screen to start reeling")}</span>
              <span className="on-pad">{t("TAP A or RT to start reeling")}</span>
              {" · "}
              {t("TAP again when the fish is about to run or tension goes red")}
            </p>
          ) : (
            <p className="fight-controls">
              <span className="on-pointer">{t("HOLD click / Space to reel")}</span>
              <span className="on-touch">{t("HOLD the screen to reel")}</span>
              <span className="on-pad">{t("HOLD A or RT to reel")}</span>
              {" · "}
              {t("LET GO when the fish is about to run or tension goes red")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
