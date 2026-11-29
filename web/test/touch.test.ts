import { describe, expect, it } from "vitest";
import { CONTROL_BITS } from "../src/input";
import { loadTouchSetting, PAGE_RELEASES, POINTER_RELEASES, saveTouchSetting, stickBits, TOUCH_DEFAULTS, type TouchSetting } from "../src/touch";
import { fingers, STICK_CENTER } from "./fingers";

const { up: UP, down: DOWN, left: LEFT, right: RIGHT } = CONTROL_BITS;
const STICK = 1;
const OTHER = 2;
const CENTER = STICK_CENTER;
/** A point `dx`, `dy` px from the stick pad's center. */
const fromCenter = (dx: number, dy: number) => ({ x: CENTER.x + dx, y: CENTER.y + dy });
/** A point 30 px from the stick pad's center, `degrees` counterclockwise from right. */
const toward = (degrees: number) => fromCenter(30 * Math.cos((degrees * Math.PI) / 180), -30 * Math.sin((degrees * Math.PI) / 180));

/** The stick's samples, a finger down at its center moving, before each sample, through one of
 *  `ticks`, its angles in degrees, 30 px out. */
function steer(...ticks: number[][]): number[] {
  const hand = fingers();
  hand.down(STICK, CENTER);
  return ticks.map((angles) => {
    for (const degrees of angles) hand.move(STICK, toward(degrees));
    return hand.controls.sample();
  });
}

/** [angle, directions sent from rest], 30 px from the origin, outside the diagonal bands. */
const AXES = [
  [0, RIGHT], [30, RIGHT], [60, UP], [90, UP], [120, UP], [150, LEFT],
  [180, LEFT], [-150, LEFT], [-120, DOWN], [-90, DOWN], [-60, DOWN], [-30, RIGHT],
];
/** [angle, directions sent from rest], in the diagonal bands. */
const BANDS_FROM_REST = [[40, RIGHT], [50, UP], [130, UP], [140, LEFT], [-140, LEFT], [-130, DOWN], [-50, DOWN], [-40, RIGHT]];
/** [angle, previous sample's direction, directions sent], in the bands, after one adjacent direction. */
const BANDS_HELD = [
  [40, RIGHT, UP | RIGHT], [50, UP, UP | RIGHT], [35, RIGHT, UP | RIGHT], [55, RIGHT, UP | RIGHT],
  [140, UP, UP | LEFT], [-140, DOWN, DOWN | LEFT], [-40, RIGHT, DOWN | RIGHT],
];
/** The same, after a direction from the other side of the band. */
const BANDS_FROM_OTHER_SIDE = [[40, LEFT, RIGHT], [40, DOWN, RIGHT], [50, DOWN, UP], [-130, UP, DOWN]];

describe("the stick's directions", () => {
  it.each(AXES)("sends the nearest direction at %i degrees", (angle, bits) => {
    expect(stickBits(angle, 30, 0)).toBe(bits);
  });

  it("sends nothing inside the dead zone, even after a direction", () => {
    expect(stickBits(90, TOUCH_DEFAULTS.deadZone, UP)).toBe(0);
  });

  it("sends a direction just past the dead zone", () => {
    expect(stickBits(90, TOUCH_DEFAULTS.deadZone + 0.5, 0)).toBe(UP);
  });

  it.each(BANDS_FROM_REST)("in a diagonal band from rest, at %i degrees, sends the nearest direction alone", (angle, bits) => {
    expect(stickBits(angle, 30, 0)).toBe(bits);
  });

  it.each(BANDS_HELD)("in a diagonal band at %i degrees, after mask %i, sends both adjacent directions", (angle, previous, bits) => {
    expect(stickBits(angle, 30, previous)).toBe(bits);
  });

  it.each(BANDS_FROM_OTHER_SIDE)("in a diagonal band at %i degrees, after mask %i on the other side, sends the nearest alone", (angle, previous, bits) => {
    expect(stickBits(angle, 30, previous)).toBe(bits);
  });

  it.each([[34, UP, RIGHT], [60, RIGHT, UP]])("outside the bands, at %i degrees after mask %i, sends the nearest alone", (angle, previous, bits) => {
    expect(stickBits(angle, 30, previous)).toBe(bits);
  });

  it("starts at the point where the finger lands", () => {
    const hand = fingers();
    hand.down(STICK, fromCenter(-60, 60));
    hand.move(STICK, fromCenter(-60, 30));
    expect(hand.controls.sample()).toBe(UP);
  });

  it("follows a finger past the follow radius, so that a reversal costs little travel", () => {
    const hand = fingers();
    hand.down(STICK, CENTER);
    hand.move(STICK, fromCenter(60, 0));
    const right = hand.controls.sample();
    hand.move(STICK, fromCenter(-1, 0));
    expect([right, hand.controls.sample()]).toEqual([RIGHT, LEFT]);
  });

  it("keeps its origin while the finger stays within the follow radius", () => {
    const hand = fingers();
    hand.down(STICK, CENTER);
    hand.move(STICK, fromCenter(TOUCH_DEFAULTS.follow, 0));
    hand.controls.sample();
    hand.move(STICK, fromCenter(-1, 0));
    expect(hand.controls.sample()).toBe(0);
  });

  it("holds both directions while a finger drifts through a band it entered from one side", () => {
    expect(steer([0], [40], [50])).toEqual([RIGHT, UP | RIGHT, UP | RIGHT]);
  });

  it.each([[180, 140, 40, RIGHT], [90, 130, -140, LEFT]])("from %i through the band at %i, sends the nearest direction alone in the band at %i", (from, band, other, bits) => {
    expect(steer([from], [band], [other]).at(-1)).toBe(bits);
  });

  const SWEEPS = [{ from: "rest", ticks: [[120, 150]], sent: [LEFT] }, { from: "right", ticks: [[0], [30, 60, 90, 120, 150, 180]], sent: [RIGHT, LEFT] }];
  it.each(SWEEPS)("sends the direction a finger ends in, not those it swept through within a tick, from $from", ({ ticks, sent }) => {
    expect(steer(...ticks)).toEqual(sent);
  });
});

describe("other pointers", () => {
  it("a finger that went down elsewhere on the page holds nothing it moves over", () => {
    const hand = fingers();
    hand.down(OTHER, { x: 400, y: 400 });
    hand.move(OTHER, CENTER);
    expect(hand.controls.sample()).toBe(0);
  });

  it("a second finger on the stick's pad does not steer while the first does", () => {
    const hand = fingers();
    hand.down(STICK, CENTER);
    hand.move(STICK, fromCenter(30, 0));
    hand.down(OTHER, CENTER);
    hand.move(OTHER, fromCenter(0, -30));
    expect(hand.controls.sample()).toBe(RIGHT);
  });

  it("a stick flick shorter than a tick counts in the next sample only", () => {
    const hand = fingers();
    hand.down(STICK, CENTER);
    hand.move(STICK, fromCenter(0, -30));
    hand.up(STICK);
    expect([hand.controls.sample(), hand.controls.sample()]).toEqual([UP, 0]);
  });

  it("a flick cancelled within a tick counts nothing", () => {
    const hand = fingers();
    hand.down(STICK, CENTER);
    hand.move(STICK, fromCenter(0, -30));
    hand.send("pointercancel", STICK);
    expect(hand.controls.sample()).toBe(0);
  });
});

describe("releases", () => {
  it.each(POINTER_RELEASES)("%s stands the stick still by the next sample", (type) => {
    const hand = fingers();
    hand.down(STICK, CENTER);
    hand.move(STICK, fromCenter(-30, 0));
    const held = hand.controls.sample();
    hand.send(type, STICK);
    expect([held, hand.controls.sample()]).toEqual([LEFT, 0]);
  });

  /** A finger on the stick, held right through a sample. */
  function steering() {
    const hand = fingers();
    hand.down(STICK, CENTER);
    hand.move(STICK, fromCenter(30, 0));
    hand.controls.sample();
    return hand;
  }

  it.each(PAGE_RELEASES)("%s on the page releases every control by the next sample", (type) => {
    const hand = steering();
    hand.page.dispatchEvent(new Event(type));
    expect(hand.controls.sample()).toBe(0);
  });

  it("the page turning hidden releases every control by the next sample", () => {
    const hand = steering();
    hand.doc.visibilityState = "hidden";
    hand.doc.dispatchEvent(new Event("visibilitychange"));
    expect(hand.controls.sample()).toBe(0);
  });

  it("the page turning visible releases nothing", () => {
    const hand = steering();
    hand.doc.dispatchEvent(new Event("visibilitychange"));
    expect(hand.controls.sample()).toBe(RIGHT);
  });
});

describe("the touch setting", () => {
  it("restores the setting it stored", () => {
    const items = new Map<string, string>();
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
    saveTouchSetting(storage, "mirrored");
    expect(loadTouchSetting(storage)).toBe<TouchSetting>("mirrored");
  });

  it("is on when the stored setting is not one of on, off and mirrored", () => {
    const storage = { getItem: () => JSON.stringify("left"), setItem: () => undefined };
    expect(loadTouchSetting(storage)).toBe<TouchSetting>("on");
  });
});
