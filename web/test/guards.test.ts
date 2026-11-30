// The Challenge page's guards (plan M5.31): Buy waits for a keyboard on a touch-only device, and
// "End the run early" acts only on a second click within its window.

import { describe, expect, it } from "vitest";
import { KeyboardGate, SecondClick, touchOnly } from "../src/pages/guards";

describe("a touch-only device", () => {
  it.each([
    ["a phone: a coarse pointer and no fine one", ["(pointer: coarse)"], true],
    ["a laptop with a touchscreen: a fine pointer beside the coarse one", ["(pointer: coarse)", "(any-pointer: fine)"], false],
    ["a desktop: a fine pointer", ["(any-pointer: fine)"], false],
  ])("is %s", (_, matching, expected) => {
    expect(touchOnly((query) => matching.includes(query))).toBe(expected);
  });
});

describe("Buy on a touch-only device", () => {
  it("waits for a keyboard", () => {
    expect(new KeyboardGate(true).needed).toBe(true);
  });

  it("does not wait elsewhere", () => {
    expect(new KeyboardGate(false).needed).toBe(false);
  });

  it("keeps waiting for a bound key pressed before the player says a keyboard is connected", () => {
    const gate = new KeyboardGate(true);
    gate.keyDown(true);
    expect(gate.needed).toBe(true);
  });

  it("keeps waiting, once told of a keyboard, for a key that no control is bound to", () => {
    const gate = new KeyboardGate(true);
    gate.listen();
    gate.keyDown(false);
    expect(gate.needed).toBe(true);
  });

  it("comes back with a bound key, once told of a keyboard", () => {
    const gate = new KeyboardGate(true);
    gate.listen();
    expect([gate.keyDown(true), gate.needed]).toEqual([true, false]);
  });
});

describe("a button that acts on a second click", () => {
  it("only asks for the second on the first click", () => {
    expect(new SecondClick(4_000).click(0)).toBe(false);
  });

  it("acts on a second click within its window", () => {
    const clicks = new SecondClick(4_000);
    clicks.click(0);
    expect(clicks.click(3_999)).toBe(true);
  });

  it("asks again for a click after its window", () => {
    const clicks = new SecondClick(4_000);
    clicks.click(0);
    expect(clicks.click(4_000)).toBe(false);
  });

  it("waits no longer once its window has passed", () => {
    const clicks = new SecondClick(4_000);
    clicks.click(0);
    expect([clicks.armed(3_999), clicks.armed(4_000)]).toEqual([true, false]);
  });

  it("waits for nothing once reset, as at the start of a run", () => {
    const clicks = new SecondClick(4_000);
    clicks.click(0);
    clicks.reset();
    expect(clicks.click(1)).toBe(false);
  });
});
