import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import calibration from "../../seasons/calibration-2.json";
import season from "../../seasons/testnet-1.json";
import { type Boss, fromHex, hex } from "../src/core";
import { DEFAULT_BINDINGS } from "../src/input";
import { FIELD_CELLS } from "../src/level";
import {
  attemptOutcome,
  attemptScore,
  beats,
  bestKey,
  bossesApart,
  clearedKey,
  clock,
  endDetail,
  endTitle,
  formatTicket,
  levelFacts,
  loadBests,
  mergeBests,
  neighbours,
  rebindAction,
  saveBests,
  scoreLine,
  ticketKey,
  ticketLine,
} from "../src/pages/training";
import { ticketOf } from "../src/run/score";
import { levelTitle, type TrainingLevel, trainingLevels } from "../src/shipped";
import { bundled, loadEngine, play, repo, schedule } from "./drive";

interface GateVector {
  level: string;
  runNonce: string;
  journal: string;
  weightBp: number;
  outcome: { levelScore: number };
}

/** The bot journal of each level's gate set (plan M2.9): its longest bot run. */
function worst(index: number): GateVector {
  const name = `${String(index).padStart(2, "0")}-worst.json`;
  return JSON.parse(readFileSync(new URL(`vectors/levels/${name}`, repo), "utf8"));
}

/** A storage of its own, in memory. */
function memory() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const FIRST_ID = calibration.levelIds[0] as string;

const throwing = () => {
  throw new Error("denied");
};

describe("training", () => {
  it.each(Array.from({ length: 16 }, (_, i) => i + 1))(
    "plays level %i to the end and scores its bot journal at the level_score of its gate-set vector",
    async (index) => {
      const core = await loadEngine();
      const levels = trainingLevels(core, calibration, bundled);
      const { name, level, weightBp } = levels[index - 1] as TrainingLevel;
      const vector = worst(index);
      expect([name.slice(0, 2), hex(level), weightBp]).toEqual([String(index).padStart(2, "0"), vector.level, vector.weightBp]);
      const events = schedule(fromHex(vector.journal));
      const { journal } = play(core, level, fromHex(vector.runNonce), DEFAULT_BINDINGS, (tick) => events.get(tick));
      expect(hex(journal)).toBe(vector.journal);
      expect(attemptScore(core, level, journal, weightBp)).toBe(vector.outcome.levelScore);
    },
  );

  it("refuses levels that are not the calibration's", async () => {
    const core = await loadEngine();
    const swapped = [bundled[1], bundled[0], ...bundled.slice(2)] as [string, Uint8Array][];
    expect(() => trainingLevels(core, calibration, swapped)).toThrow("the bundled levels are not the calibration's 16 levels");
  });

  it("refuses a calibration for another rules version", async () => {
    const core = await loadEngine();
    expect(() => trainingLevels(core, { ...calibration, rulesVersion: core.rulesVersion + 1 }, bundled)).toThrow(
      `the calibration is for rules version ${core.rulesVersion + 1}`,
    );
  });

  it("shows the score as it is, and whether it is a new best", () => {
    expect([scoreLine(11_999, undefined), scoreLine(12_500, 11_999), scoreLine(9_000, 11_999)]).toEqual([
      "Score 11999, the first on this level.",
      "Score 12500, a new best (was 11999).",
      "Score 9000. Best 11999.",
    ]);
  });

  it("counts a first score, even 0, as a best, and a tie as no new best", () => {
    expect([beats(0, undefined), beats(5, 5), beats(6, 5)]).toEqual([true, false, true]);
  });

  it("keeps a best per rules version, level id and weight", () => {
    const keys = [bestKey(2, FIRST_ID, 15_503), bestKey(3, FIRST_ID, 15_503), bestKey(2, FIRST_ID, 15_504)];
    expect(new Set(keys).size).toBe(3);
  });

  it("merges the bests of another tab, keeping the higher score of each level", () => {
    expect(mergeBests({ a: 10, b: 5 }, { b: 7, c: 0, a: 3 })).toEqual({ a: 10, b: 7, c: 0 });
  });

  it("restores the bests it stored", () => {
    const storage = memory();
    const bests = { [bestKey(2, FIRST_ID, 15_503)]: 11_999 };
    expect([saveBests(storage, bests), loadBests(storage)]).toEqual([true, bests]);
  });

  it("starts with no bests when reading storage throws", () => {
    expect(loadBests({ getItem: throwing, setItem: () => undefined })).toEqual({});
  });

  it("reports that the bests were not stored when writing storage throws", () => {
    expect(saveBests({ getItem: () => null, setItem: throwing }, {})).toBe(false);
  });

  it("starts with no bests, and keeps none, without storage", () => {
    expect([loadBests(undefined), saveBests(undefined, {})]).toEqual([{}, false]);
  });

  it("ignores stored bests that are not scores", () => {
    const storage = memory();
    storage.setItem("jiro-ikusu.training-bests", JSON.stringify({ a: -1 }));
    expect(loadBests(storage)).toEqual({});
  });
});

/** The paid copies by name, in index order, as `levels/paid/` holds them. */
const paid: [string, Uint8Array][] = readdirSync(new URL("levels/paid/", repo))
  .filter((file) => file.endsWith(".bin"))
  .sort()
  .map((file) => [file.replace(/\.bin$/, ""), readFileSync(new URL(`levels/paid/${file}`, repo))]);

/** A field with the border and a vertical wall of claimed cells at column `wall`, and no other
 *  claimed cell: a wall from row 1 to row `to`, so that a gap below it joins the two sides. */
function walled(wall: number, to: number): Uint8Array {
  return Uint8Array.from({ length: FIELD_CELLS * FIELD_CELLS }, (_, i) => {
    const [x, y] = [i % FIELD_CELLS, Math.floor(i / FIELD_CELLS)];
    const border = x === 0 || y === 0 || x === FIELD_CELLS - 1 || y === FIELD_CELLS - 1;
    return border || (x === wall && y <= to) ? 1 : 0;
  });
}

const BOSSES: Boss[] = [
  { x: 5, y: 5, size: 4 },
  { x: 40, y: 5, size: 4 },
];

describe("Training's Challenge levels", () => {
  it("are the season's 16 paid copies, under the engine's rules version", async () => {
    const core = await loadEngine();
    expect(trainingLevels(core, season, paid).map(({ levelId }) => levelId)).toEqual(season.levelIds);
  });

  it("score a game by the ticket that settlement pays (README §8.4)", async () => {
    const core = await loadEngine();
    const vector = worst(9);
    const level = trainingLevels(core, season, paid)[8] as TrainingLevel;
    const events = schedule(fromHex(vector.journal));
    const { journal } = play(core, level.level, fromHex(vector.runNonce), DEFAULT_BINDINGS, (tick) => events.get(tick));
    const outcome = attemptOutcome(core, level.level, journal, level.weightBp);
    expect(ticketOf(outcome, level.level)).toBe(Math.floor((Math.min(outcome.claimBp, 5_000) * 10_000) / 5_000));
  });

  it("keep their best ticket apart from any level score", () => {
    const key = bestKey(6, FIRST_ID, 10_000);
    expect(new Set([key, ticketKey(key), clearedKey(key)]).size).toBe(3);
  });
});

describe("the end screen", () => {
  it.each([
    ["Cleared", false, "Cleared"],
    ["Cleared", true, "Cleared: bosses apart"],
    ["Time limit", false, "Time's up"],
    ["Out of lives", true, "Out of lives"],
    ["Work budget", false, "Work budget"],
  ] as const)("titles %s, the bosses apart: %s, as %s", (end, apart, title) => {
    expect(endTitle(end, apart)).toBe(title);
  });

  it("says what the last life lost", () => {
    expect(endDetail("Out of lives", 6_574, 943)).toBe("Your last life was lost, so this level scores 0: its 65.74 % claim is gone.");
  });

  it("gives the time in m:ss, not in ticks", () => {
    expect(endDetail("Time limit", 2_749, 2_700)).toBe("Claim 27.49 % after 3:00.");
  });

  it.each([
    [0, "0:00"],
    [14, "0:00"],
    [15, "0:01"],
    [1_082, "1:12"],
    [2_700, "3:00"],
  ])("shows %i ticks as %s", (ticks, time) => {
    expect(clock(ticks)).toBe(time);
  });

  it.each([
    [10_000, "1.00"],
    [9_999, "0.99"],
    [5_480, "0.54"],
    [0, "0.00"],
  ])("shows a ticket of %i bp as %s, rounded down", (ticketBp, text) => {
    expect(formatTicket(ticketBp)).toBe(text);
  });

  it("headlines a full ticket", () => {
    expect(ticketLine(10_000, false, undefined)).toBe("Ticket 1.00: a full ticket, the most a Challenge game earns. The first on this level.");
  });

  it("headlines the ticket of a game that ran out of lives", () => {
    expect(ticketLine(0, true, 10_000)).toBe("Ticket 0.00: a Challenge game that runs out of lives earns none. Best 1.00.");
  });

  it("headlines a partial ticket, a new best", () => {
    expect(ticketLine(5_480, false, 2_000)).toBe("Ticket 0.54: the share of the target this game reached. A new best (was 0.20).");
  });

  it("offers the levels before and after in the same group", () => {
    expect([neighbours(["a", "b", "c"], "a"), neighbours(["a", "b", "c"], "b"), neighbours(["a"], "x")]).toEqual([
      { previous: undefined, next: "b" },
      { previous: "a", next: "c" },
      {},
    ]);
  });

  it.each([
    ["10-maze", "10 · Maze"],
    ["01-open", "01 · Open"],
    ["Open field", "Open field"],
  ])("titles the level %s as %s", (name, title) => {
    expect(levelTitle(name)).toBe(title);
  });
});

describe("the level card", () => {
  it("shows a level's target, lives, time, bosses and minions, and the best", async () => {
    const core = await loadEngine();
    const level = core.decodeLevel(bundled[12]?.[1] as Uint8Array);
    if ("code" in level) throw new Error(`13-trio does not decode: ${level.code}`);
    expect(levelFacts(level, "None yet").map(({ label, text }) => `${label}: ${text}`)).toEqual([
      "Target: 70.00 %",
      "Lives: 3",
      "Time: 3:00",
      "Bosses: Two: split them at 35.00 %+ to clear",
      "Minions: 3",
      "Best: None yet",
    ]);
  });
});

describe("the bosses apart", () => {
  it("are apart when a wall from border to border divides them", () => {
    expect(bossesApart(walled(20, 58), BOSSES)).toBe(true);
  });

  it("are not apart while a gap joins their sides", () => {
    expect(bossesApart(walled(20, 50), BOSSES)).toBe(false);
  });

  it("are never apart on a level with one boss", () => {
    expect(bossesApart(walled(20, 58), BOSSES.slice(0, 1))).toBe(false);
  });
});

describe("rebinding", () => {
  it.each([
    ["Escape", "cancel"],
    ["Tab", "refuse"],
    ["KeyW", "bind"],
  ] as const)("treats %s as %s", (code, action) => {
    expect(rebindAction(code)).toBe(action);
  });
});
