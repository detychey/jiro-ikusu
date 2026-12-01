// What the pages share (plan M5.7): the gate that keeps a tab from buying, resuming or playing
// two runs at once on its one Core; and the HUD's cues (plan M5.34).

import { describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../src/core";
import { exclusive, hudCells } from "../src/page";

describe("the gate of a tab's runs", () => {
  it("refuses a second action while the first is in flight, as two wallet events resuming one run", async () => {
    const exclusively = exclusive();
    let release = () => {};
    const first = exclusively(() => new Promise<void>((resolve) => (release = resolve)));
    const second = vi.fn(async () => {});
    const refused = await exclusively(second);
    release();
    expect([refused, second.mock.calls.length, await first]).toEqual([false, 0, true]);
  });

  it("opens again once the action settled, even by an error", async () => {
    const exclusively = exclusive();
    await expect(exclusively(() => Promise.reject(new Error("the commit failed")))).rejects.toThrow("the commit failed");
    expect(await exclusively(async () => {})).toBe(true);
  });
});

const state = (changes: Partial<Snapshot>): Snapshot => ({
  player: { x: 30, y: 59, cutting: false },
  lives: 3,
  invulnerable: 0,
  bosses: [{ x: 20, y: 20, size: 5 }],
  minions: [],
  claimBp: 6_574,
  targetBp: 7_500,
  ticksUsed: 100,
  ticksLeft: 2_600,
  ...changes,
});

const TWO_BOSSES = [
  { x: 10, y: 10, size: 4 },
  { x: 40, y: 10, size: 4 },
];

describe("the HUD's cues", () => {
  it("shows the claim against the target", () => {
    expect(hudCells(state({})).claim).toEqual({ label: "Claim", compactLabel: " · 75.00 %", value: "65.74 %", wideValue: " of 75.00 %" });
  });

  it("shows the claim at stake on the last life", () => {
    expect(hudCells(state({ lives: 1 })).claim).toEqual({ label: "Claim", compactLabel: " at stake", value: "65.74 %", wideValue: " at stake" });
  });

  it("marks the last life", () => {
    expect(hudCells(state({ lives: 1 })).lives).toEqual({ label: "Lives", compactLabel: " · last life", value: "1", wideValue: " · LAST LIFE" });
  });

  it("shows the lives in danger while the player is invulnerable", () => {
    expect([hudCells(state({ invulnerable: 30 })).livesInDanger, hudCells(state({})).livesInDanger]).toEqual([true, false]);
  });

  it("warns in the last 10 s", () => {
    expect(hudCells(state({ ticksLeft: 150 })).time).toEqual({ label: "Last 10", labelUnit: " s", compactLabel: "", value: "10 s", wideValue: "" });
  });

  it("does not warn before the last 10 s", () => {
    expect(hudCells(state({ ticksLeft: 151 })).time.label).toBe("Time");
  });

  it("has no note on a level with one boss", () => {
    expect(hudCells(state({})).note).toBe("");
  });

  it("names the separation floor on a level with two bosses", () => {
    expect(hudCells(state({ bosses: TWO_BOSSES, targetBp: 7_000 })).note).toBe("or split the bosses at 35.00 %+");
  });

  it("says what clears once the bosses are apart", () => {
    expect(hudCells(state({ bosses: TWO_BOSSES, targetBp: 7_000 }), true).note).toBe("Bosses apart: reach 35.00 % to clear");
  });
});
