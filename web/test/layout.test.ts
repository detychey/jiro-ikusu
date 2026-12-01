// Training's play view on a phone (docs/PHONE.md §4.1-§4.3): the whole CSS px per cell that the
// viewport leaves after the compact HUD, the controls zone and the gaps.

import { describe, expect, it } from "vitest";
import { FIELD_CELLS } from "../src/level";
import { touchCell } from "../src/render";

describe("the field on a phone", () => {
  it.each([
    [320, 568, 240],
    [360, 640, 300],
    [375, 548, 240],
    [375, 667, 300],
    [390, 844, 300],
    [393, 659, 360],
    [412, 839, 360],
    [430, 739, 360],
  ])("is %i × %i: %i px in portrait, as §4.3 gives it", (width, height, field) => {
    expect(touchCell(width, height, false) * FIELD_CELLS).toBe(field);
  });

  it.each([
    [568, 320, 180],
    [640, 360, 240],
    [734, 343, 300],
    [863, 360, 300],
    [814, 380, 360],
  ])("is %i × %i: %i px in landscape, as §4.3 gives it", (width, height, field) => {
    expect(touchCell(width, height, false) * FIELD_CELLS).toBe(field);
  });

  it("leaves a row for the twin-boss note in portrait", () => {
    expect([touchCell(412, 624, false), touchCell(412, 624, true), touchCell(412, 640, true)]).toEqual([6, 5, 6]);
  });

  it("draws at least 1 px per cell", () => {
    expect(touchCell(100, 100, false)).toBe(1);
  });
});
