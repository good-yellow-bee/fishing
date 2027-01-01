import { DOCK_PLANKS, inLake } from "@stillwater/shared";
import { MOORING } from "./boat";
import { onDockDeck } from "./fightMotion";
import { APPROACH } from "./pierDeck";

/** Seconds from the hand to the water when a landed fish is let go. */
export const RELEASE_DROP_SEC = 0.8;
/** How long the ring spreads where it went in. */
export const RELEASE_RING_SEC = 0.7;
/** The farthest out from the hand the fish is lowered, in meters. */
export const RELEASE_REACH = 1.6;
/** Lift in meters halfway through the toss. Keep the trailing body high over the pier. */
const RELEASE_ARC = 0.25;
const PIER_ARC = 0.7;
const PIER = [DOCK_PLANKS, ...APPROACH];
/** Leave a meter around the boards for the posts and the body of a large carp. */
const PIER_PAD = 1;
/** Extra clearance in meters for a large carp's body as it tips nose down. */
const BODY_PAD = 0.7;
/** Meters beyond the planks to clear the posts. */
const DOCK_GAP = 0.55;

type Point = { x: number; y: number; z: number };

function nearPier(x: number, z: number) {
  for (const { minX, maxX, minZ, maxZ } of PIER) {
    if (x >= minX - PIER_PAD && x <= maxX + PIER_PAD && z >= minZ - PIER_PAD && z <= maxZ + PIER_PAD) return true;
  }
  return false;
}

function remainingReach(offset: number) {
  return Math.sqrt(RELEASE_REACH ** 2 - offset ** 2);
}

/** Check the shortened toss, since it can end on wood even when the catch was in open water. */
export function releaseEntry(out: { x: number; z: number }, hand: Point, from: { x: number; z: number }) {
  const dx = from.x - hand.x;
  const dz = from.z - hand.z;
  const far = Math.hypot(dx, dz);
  const k = far > RELEASE_REACH ? RELEASE_REACH / far : 1;
  out.x = hand.x + dx * k;
  out.z = hand.z + dz * k;
  const nearBoat = Math.hypot(out.x - MOORING.x, out.z - MOORING.z) < 1 + BODY_PAD;
  const onBank = nearPier(hand.x, hand.z) && !inLake(out.x, out.z);
  if (!nearBoat && !onBank && !nearPier(out.x, out.z)) return out;

  const { minX, maxX, minZ, maxZ } = DOCK_PLANKS;
  const leftEdge = minX - DOCK_GAP;
  const canReachLeft = hand.x - RELEASE_REACH <= leftEdge;
  const frontHalf = hand.z < (minZ + maxZ) / 2;
  // From farther back the trailing body needs a few extra centimeters past the right post.
  const gapX = frontHalf ? 0 : -0.06;
  const canReachGap = onDockDeck(hand.x, hand.z) && Math.hypot(hand.x - gapX, hand.z - minZ + 0.02) <= RELEASE_REACH;
  if ((frontHalf || canReachGap) && (!canReachLeft || hand.z - minZ < hand.x - minX)) {
    out.x = canReachGap ? gapX : hand.x;
    out.z = hand.z - remainingReach(out.x - hand.x);
  } else if (canReachLeft && hand.z < maxZ - BODY_PAD) {
    // Keep a slight angle past the paddle on the left.
    const along = from.x < leftEdge ? Math.max(-0.2, Math.min(0.2, dz)) : 0;
    out.x = hand.x - remainingReach(along);
    out.z = hand.z + along;
  } else {
    // Reserve lateral reach for the narrow walkway and its wider bend near the bank.
    const behindDock = maxZ + BODY_PAD;
    const nearBank = hand.z >= behindDock;
    const toLeft = nearBank ? canReachLeft : hand.x < 0;
    const reachZ = remainingReach(nearBank ? maxX + DOCK_GAP : 0.45);
    const targetZ = Math.max(behindDock, Math.min(hand.z, APPROACH[0].maxZ));
    const along = Math.max(-reachZ, Math.min(reachZ, targetZ - hand.z));
    out.z = hand.z + along;
    out.x = hand.x + remainingReach(along) * (toLeft ? -1 : 1);
  }
  return out;
}

/** Progress of the drop, 0 to 1; -1 before it starts. */
export function releaseDrop(age: number) {
  if (age < 0) return -1;
  return Math.min(1, age / RELEASE_DROP_SEC);
}

/** The ring where it went in, 0 to 1 as it spreads; -1 before the fish reaches the water and once it has faded. */
export function releaseRing(age: number) {
  const since = age - RELEASE_DROP_SEC;
  if (since < 0 || since >= RELEASE_RING_SEC) return -1;
  return since / RELEASE_RING_SEC;
}

/** The fish along a short lob from the hand to the water at `k` of the drop. */
export function releasePoint(out: Point, hand: Point, entry: { x: number; z: number }, waterY: number, k: number) {
  const ease = k * k * (3 - 2 * k);
  const arc = nearPier(hand.x, hand.z) ? PIER_ARC : RELEASE_ARC;
  out.x = hand.x + (entry.x - hand.x) * ease;
  out.z = hand.z + (entry.z - hand.z) * ease;
  out.y = hand.y + (waterY - hand.y) * k * k + Math.sin(Math.PI * k) * arc;
  return out;
}

/** Nose down as it goes in: level in the hand, steep at the water. */
export function releasePitch(k: number) {
  return -1.1 * k * k;
}
