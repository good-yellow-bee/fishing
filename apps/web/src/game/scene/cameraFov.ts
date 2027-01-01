import type { ScenePhase } from "./types";
import { landingFramed } from "./cameraBeats";
import { CLEAR_MIN } from "./cameraClear";

/** The camera's vertical field of view in degrees, as the scene was framed on a wide screen. */
export const BASE_FOV = 48;
/** Below this width-to-height the view widens, keeping the side-to-side view the base gives here. */
const NARROW_ASPECT = 0.8;
/** It never opens wider than this, past which the lake's edges start to stretch; most portrait phones reach it. */
export const MAX_FOV = 70;

const toRad = Math.PI / 180;

/** The vertical field of view for a screen `aspect` wide: the base on a wide screen (or one not yet measured), opened up on a tall phone so the lake doesn't shrink to a slot. */
export function fovFor(aspect: number) {
  if (!(aspect > 0) || aspect >= NARROW_ASPECT) return BASE_FOV;
  const wide = 2 * Math.atan((Math.tan((BASE_FOV / 2) * toRad) * NARROW_ASPECT) / aspect);
  return Math.min(MAX_FOV, wide / toRad);
}

/** While a fish is on, a phone held upright (narrower than this) can lift its view this share of its height. None now:
 * the phone's fight card sits at the top of the screen, above the fight (PA142), so the view stays as framed. */
const PHONE_ASPECT = 0.65;
export const FIGHT_LIFT = 0;

/** How far a screen `aspect` wide lifts its view while a fish is on: none on a wider screen (a tablet held upright, a desktop), where the card sits clear of the fight. */
export function fightLiftFor(aspect: number) {
  return aspect > 0 && aspect < PHONE_ASPECT ? FIGHT_LIFT : 0;
}

/**
 * An upright phone frames the lake this share of its height lower than a wide screen does, so the far bank and the
 * hills clear the panels at the top and less of the empty walk fills the bottom.
 */
export const PHONE_REST_DROP = 0.08;

/** How far a screen `aspect` wide frames the lake lower: only a phone held upright. */
export function restDropFor(aspect: number) {
  return aspect > 0 && aspect < PHONE_ASPECT ? PHONE_REST_DROP : 0;
}

/** On portrait phones, follow more of the angler's sideways drift as the camera gets pushed in. */
export function sideShiftFor(aspect: number, x: number, depth: number, pull: number) {
  if (!(aspect > 0 && aspect < PHONE_ASPECT) || pull <= 0) return 0;
  const width = 2 * Math.max(depth, CLEAR_MIN) * Math.tan(fovFor(aspect) * toRad / 2) * aspect;
  const shift = (x / width) * (pull / (pull + CLEAR_MIN));
  return Math.max(-0.25, Math.min(0.25, shift));
}

/** Ease the last walking offset through the bite and a quick strike, independent of camera shake. */
export function biteSideStep(previous: number, delta: number) {
  if (Math.abs(previous) < 1e-4) return 0;
  return previous * Math.exp(-10 * Math.min(delta, 0.05));
}

/** Restore lateral framing after a missed bite or a fight. */
export function sideReturnWeight(current: number, phase: ScenePhase, delta: number, landingAge?: number) {
  if (phase === "hookset" || phase === "fight") return 0;
  // The catch card can outlast the portrait, which starts at zero weight.
  if (phase === "result" && landingAge !== undefined && (landingAge <= 0 || landingFramed(landingAge))) return 0;
  if (current === 1) return 1;
  // A new cast can start immediately after a break. Finish before its shortest useful charge.
  const duration = phase === "casting" ? 0.15 : 0.25;
  return Math.min(1, current + Math.min(delta, 0.05) / duration);
}
