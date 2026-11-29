// A2 (docs/PHONE.md §9.2): open-field-capture's controls, played as a finger on the touch stick
// through synthetic pointer events, through the session's loop and the core's Recorder, give the
// vector's journal bytes and final hash, as its keys do in play.test.ts.

import { describe, expect, it } from "vitest";
import { fromHex, hex } from "../src/core";
import type { Point } from "../src/touch";
import { finalHash, loadEngine, playInput, schedule, vector } from "./drive";
import { fingers, STICK_CENTER } from "./fingers";

const VECTOR = "open-field-capture";
const STICK = 1;
const ORIGIN = STICK_CENTER;
/** Where the stick's finger goes for each direction: 32 px from the origin, on its axis. */
const REACH: Record<string, Point> = {
  up: { x: ORIGIN.x, y: ORIGIN.y - 32 },
  down: { x: ORIGIN.x, y: ORIGIN.y + 32 },
  left: { x: ORIGIN.x - 32, y: ORIGIN.y },
  right: { x: ORIGIN.x + 32, y: ORIGIN.y },
};

describe("touch journal equivalence", () => {
  it(`reproduces the journal and final hash of ${VECTOR} by touch`, async () => {
    const recorded = vector(VECTOR);
    const controls = schedule(fromHex(recorded.journal));
    const hand = fingers();
    const played = playInput(await loadEngine(), fromHex(recorded.level), fromHex(recorded.runNonce), hand.controls, (tick) => {
      const held = controls.get(tick);
      if (held === undefined) return;
      const [direction, ...others] = held;
      if (direction === undefined) {
        hand.up(STICK);
        return;
      }
      const reach = REACH[direction];
      if (reach === undefined || others.length > 0) throw new Error(`${VECTOR} holds ${direction} ${others} at tick ${tick}`);
      if (hand.controls.stickAt === undefined) hand.down(STICK, ORIGIN);
      hand.move(STICK, reach);
    });
    expect([hex(played.journal), played.hash]).toEqual([recorded.journal, finalHash(VECTOR)]);
  });
});
