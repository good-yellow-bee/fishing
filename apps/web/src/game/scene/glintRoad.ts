import type { Camera } from "three";

/** Surface glints follow nest sand and guards, before the bite rings. */
export const GLINT_ORDER = 1.5;

/** The sun's glitter runs this far out from the eye, in meters, toward the sun. */
export const SUN_ROAD_NEAR = 8;
export const SUN_ROAD_FAR = 24;
/** The moon's road starts just past the angler's feet at the dock (the eye stands back of them) and runs up the lake. */
export const MOON_ROAD_NEAR = 7;
export const MOON_ROAD_FAR = 28;

/** The moon road follows the free orbit while easing the camera's collision offset. */
export const moonCameraPull = new WeakMap<Camera, number>();

/** Splits glints into their shimmer bands, one instanced mesh each. */
export function roadBands<T extends { band: number }>(glints: readonly T[], bands: number) {
  return Array.from({ length: bands }, (_, band) => glints.filter((glint) => glint.band === band));
}
