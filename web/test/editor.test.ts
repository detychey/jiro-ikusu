import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { Core, CoreError, fromHex, hex } from "../src/core";
import { describeError, ERRORS } from "../src/errors";
import {
  FIELD_CELLS,
  hasSecondBoss,
  isBorder,
  isObstacle,
  type Level,
  minionAt,
  MINION_SLOTS,
  noSecondBoss,
  numberSpawns,
  setObstacle,
  toggleMinion,
} from "../src/level";
import { hexOfFragment, isRailCell, lineCells, MINION_DEFAULTS, movedSpawn, openRegions, Snapshots, startCells, verdictOf } from "../src/pages/editor";

const repo = new URL("../../", import.meta.url);
const core = await Core.load(readFileSync(new URL("target/wasm32-unknown-unknown/release/jiro_wasm.wasm", repo)));

const levelFiles = readdirSync(new URL("levels/", repo))
  .filter((name) => name.endsWith(".bin"))
  .sort();
const levelBytes = (name: string) => new Uint8Array(readFileSync(new URL(`levels/${name}`, repo)));
const levelSource = (name: string) => readFileSync(new URL(`levels/src/${name.replace(/\.bin$/, ".txt")}`, repo), "utf8");

function decoded(bytes: Uint8Array): Level {
  const level = core.decodeLevel(bytes);
  if ("code" in level) throw new Error(describeError(level.code));
  return level;
}

/** A level with no obstacle, no minion and every field 0. */
function blankLevel(): Level {
  return {
    cells: new Uint8Array(FIELD_CELLS * FIELD_CELLS),
    bossSize: 0,
    spawn: { x0: 0, y0: 0, x1: 0, y1: 0 },
    bossPeriod: 0,
    minionCount: 0,
    minionSpawns: Array.from({ length: MINION_SLOTS }, () => ({ x: 0, y: 0 })),
    minionPeriod: 0,
    respawnDelay: 0,
    timeLimit: 0,
    lives: 0,
    targetBp: 0,
    secondBoss: noSecondBoss(),
  };
}

/** The `key=value` header of a level source (levels/README.md), as numbers. */
function sourceHeader(source: string): Record<string, number[]> {
  const lines = (source.split("\n\n")[0] ?? "").split("\n");
  return Object.fromEntries(lines.map((line) => {
    const [key = "", value = ""] = line.split("=");
    return [key, value.split(",").map(Number)];
  }));
}

const formatLevels = readdirSync(new URL("vectors/format/", repo))
  .filter((name) => name.startsWith("level-"))
  .sort()
  .map((name) => ({ name, vector: JSON.parse(readFileSync(new URL(`vectors/format/${name}`, repo), "utf8")) }));
const openField = fromHex(formatLevels.find(({ name }) => name === "level-open-field.json")?.vector.input ?? "");

/** The field rows of a level source, as `jiro-tools level render` writes them (levels/README.md):
 *  `m` a minion spawn, `#` the border or an obstacle, `.` an open cell. */
function renderRows(level: Level): string[] {
  return Array.from({ length: FIELD_CELLS }, (_, y) =>
    Array.from({ length: FIELD_CELLS }, (_, x) => {
      const cell = { x, y };
      if (minionAt(level, cell) >= 0) return "m";
      return isBorder(cell) || isObstacle(level, cell) ? "#" : ".";
    }).join(""),
  );
}

/** A xorshift32 generator of whole numbers from `low` to `high`. */
function generator(seed: number): (low: number, high: number) => number {
  let state = seed | 1;
  return (low, high) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return low + ((state >>> 0) % (high - low + 1));
  };
}

/** A random level: up to 6 obstacle blocks, a boss spawn area, on one level in three a second
 *  boss spawn area, and up to 3 minions on the border, with every field in its range. */
function randomLevel(draw: (low: number, high: number) => number): Level {
  const level = blankLevel();
  for (let block = draw(0, 6); block > 0; block -= 1) {
    const [width, height] = [draw(1, 10), draw(1, 10)];
    const [x0, y0] = [draw(1, FIELD_CELLS - 1 - width), draw(1, FIELD_CELLS - 1 - height)];
    for (let y = y0; y < y0 + height; y += 1) {
      for (let x = x0; x < x0 + width; x += 1) setObstacle(level, { x, y }, true);
    }
  }
  level.bossSize = draw(2, 8);
  const last = FIELD_CELLS - 1 - level.bossSize;
  const [x0, y0] = [draw(1, last), draw(1, last)];
  level.spawn = { x0, y0, x1: draw(x0, Math.min(last, x0 + 8)), y1: draw(y0, Math.min(last, y0 + 8)) };
  level.bossPeriod = draw(1, 8);
  if (draw(1, 3) === 1) {
    const size = draw(2, 8);
    const end = FIELD_CELLS - 1 - size;
    const [sx0, sy0] = [draw(1, end), draw(1, end)];
    level.secondBoss = {
      size,
      spawn: { x0: sx0, y0: sy0, x1: draw(sx0, Math.min(end, sx0 + 8)), y1: draw(sy0, Math.min(end, sy0 + 8)) },
      period: draw(1, 8),
    };
  }
  for (let minion = draw(0, MINION_SLOTS); minion > 0; minion -= 1) {
    toggleMinion(level, { x: draw(0, FIELD_CELLS - 1), y: [0, FIELD_CELLS - 1][draw(0, 1)] ?? 0 });
  }
  level.minionPeriod = level.minionCount > 0 ? draw(1, 8) : 0;
  level.respawnDelay = level.minionCount > 0 ? draw(1, 600) : 0;
  level.timeLimit = draw(1, 2_700);
  level.lives = draw(1, 9);
  level.targetBp = draw(1, 10_000);
  return level;
}

/** The first random level of `seed` that the core accepts. */
function validRandomLevel(seed: number): Level {
  const draw = generator(seed);
  for (let attempt = 0; attempt < 1_000; attempt += 1) {
    const level = randomLevel(draw);
    if (core.validateLevel(core.encodeLevel(level)) === 0) return level;
  }
  throw new Error(`seed ${seed}: no valid level in 1,000 draws`);
}

let toolIds: Map<string, string>;

beforeAll(() => {
  const output = execFileSync(
    "cargo",
    ["run", "-q", "-p", "jiro-tools", "--locked", "--", "level", "id", ...levelFiles.map((name) => `levels/${name}`)],
    { cwd: fileURLToPath(repo), encoding: "utf8" },
  );
  toolIds = new Map(output.trim().split("\n").map((line) => {
    const [id = "", file = ""] = line.split(" ");
    return [file.replace("levels/", ""), id];
  }));
}, 600_000);

describe("level editor", () => {
  it.each(levelFiles)("imports and exports %s unchanged", (name) => {
    expect(hex(core.encodeLevel(decoded(levelBytes(name))))).toBe(hex(levelBytes(name)));
  });

  it.each(levelFiles)("draws the obstacles and minions of %s as its level source", (name) => {
    const field = levelSource(name).split("\n\n")[1] ?? "";
    expect(renderRows(decoded(levelBytes(name)))).toEqual(field.split("\n").slice(0, FIELD_CELLS));
  });

  it.each(levelFiles)("reads the fields of %s as its level source gives them", (name) => {
    const level = decoded(levelBytes(name));
    const { spawn, secondBoss } = level;
    const second = secondBoss.spawn;
    const secondFields = hasSecondBoss(level)
      ? {
          second_boss_size: [secondBoss.size],
          second_boss_spawn: [second.x0, second.y0, second.x1, second.y1],
          second_boss_period: [secondBoss.period],
        }
      : {};
    expect({
      boss_size: [level.bossSize],
      boss_spawn: [spawn.x0, spawn.y0, spawn.x1, spawn.y1],
      boss_period: [level.bossPeriod],
      ...secondFields,
      minion_period: [level.minionPeriod],
      respawn_delay: [level.respawnDelay],
      time_limit: [level.timeLimit],
      lives: [level.lives],
      target_bp: [level.targetBp],
    }).toEqual(sourceHeader(levelSource(name)));
  });

  it.each(levelFiles)("shows the level id that jiro-tools gives for %s", (name) => {
    expect(hex(core.levelId(levelBytes(name)))).toBe(toolIds.get(name));
  });

  it.each(Array.from({ length: 20 }, (_, seed) => seed + 1))("round-trips random valid level %i from model to bytes and back", (seed) => {
    const level = validRandomLevel(seed);
    expect(decoded(core.encodeLevel(level))).toEqual(level);
  });

  it.each(formatLevels.filter(({ vector }) => vector.error !== undefined))("shows the message of the rule $name breaks", ({ vector }) => {
    expect(verdictOf(core.validateLevel(fromHex(vector.input)), blankLevel()).title).toBe(describeError(vector.error));
  });

  it.each(formatLevels.filter(({ vector }) => vector.error === undefined))("accepts the valid level $name", ({ vector }) => {
    expect(verdictOf(core.validateLevel(fromHex(vector.input)), blankLevel()).valid).toBe(true);
  });

  it("gives each level rule a message of its own", () => {
    const meanings = Array.from({ length: 26 }, (_, i) => ERRORS[20 + i]?.[1]);
    expect(new Set(meanings).size).toBe(26);
  });

  it.each([
    ["time limit", { timeLimit: 70_000 }],
    ["lives", { lives: 256 }],
    ["minion x", { minionSpawns: [{ x: 300, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }] }],
    ["boss size", { bossSize: -1 }],
    ["target", { targetBp: 1.5 }],
  ])("refuses to encode a %s its bytes cannot hold", (_, field) => {
    expect(() => core.encodeLevel({ ...decoded(levelBytes(levelFiles[0] ?? "")), ...field })).toThrow(CoreError);
  });

  it("refuses to encode a cell other than 0 or 1", () => {
    const level = blankLevel();
    level.cells[100] = 2;
    expect(() => core.encodeLevel(level)).toThrow(CoreError);
  });

  it("refuses to import bytes that are not a level's length", () => {
    expect(core.decodeLevel(new Uint8Array(471))).toEqual({ code: 20 });
  });

  it("numbers the minion spawns in row-major order, as a level source does", () => {
    const level = blankLevel();
    for (const cell of [{ x: 40, y: 0 }, { x: 0, y: 30 }, { x: 10, y: 0 }]) toggleMinion(level, cell);
    expect(level.minionSpawns).toEqual([
      { x: 10, y: 0 },
      { x: 40, y: 0 },
      { x: 0, y: 30 },
    ]);
  });

  it("keeps the minion slots past the count at (0, 0) when a minion is removed", () => {
    const level = blankLevel();
    for (const x of [5, 6, 7]) toggleMinion(level, { x, y: 0 });
    toggleMinion(level, { x: 5, y: 0 });
    expect([level.minionCount, level.minionSpawns]).toEqual([
      2,
      [
        { x: 6, y: 0 },
        { x: 7, y: 0 },
        { x: 0, y: 0 },
      ],
    ]);
  });

  it("numbers the spawns of an imported level in row-major order", () => {
    const vector = formatLevels.find(({ name }) => name === "level-walls-and-minions.json")?.vector;
    const level = decoded(fromHex(vector?.input ?? ""));
    expect([numberSpawns(level), level.minionSpawns]).toEqual([
      undefined,
      [
        { x: 0, y: 0 },
        { x: 12, y: 0 },
        { x: 59, y: 30 },
      ],
    ]);
  });

  it("finds two minions sharing a spawn, which no source writes", () => {
    const level = blankLevel();
    level.minionCount = 2;
    level.minionSpawns = [
      { x: 30, y: 0 },
      { x: 30, y: 0 },
      { x: 0, y: 0 },
    ];
    expect(numberSpawns(level)).toEqual({ x: 30, y: 0 });
  });

  it.each([
    [{ x: 1, y: 1 }, { x: 40, y: 7 }],
    [{ x: 30, y: 50 }, { x: 28, y: 3 }],
    [{ x: 58, y: 58 }, { x: 1, y: 1 }],
    [{ x: 9, y: 9 }, { x: 9, y: 9 }],
  ])("paints every cell of the line from %o to %o, without a gap", (from, to) => {
    const cells = lineCells(from, to);
    const steps = cells.slice(1).map((cell, i) => {
      const previous = cells[i] ?? cell;
      return Math.max(Math.abs(cell.x - previous.x), Math.abs(cell.y - previous.y));
    });
    expect([cells[0], cells.at(-1), cells.length, steps.every((step) => step === 1)]).toEqual([
      from,
      to,
      Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) + 1,
      true,
    ]);
  });

  it("refuses a fourth minion", () => {
    const level = blankLevel();
    for (const x of [5, 6, 7]) toggleMinion(level, { x, y: 0 });
    expect(toggleMinion(level, { x: 8, y: 0 })).toBe(false);
  });

  it.each(Array.from({ length: 24 }, (_, i) => 22 + i))("says what breaks rule %i in plain words, with the core's in its title", (code) => {
    const verdict = verdictOf(code, blankLevel());
    expect([verdict.valid, verdict.text.startsWith("Invalid"), verdict.text.includes("error"), verdict.title]).toEqual([false, false, false, describeError(code)]);
  });

  it("says a wall across the field cuts it in two, and shades the part cut off", () => {
    const level = decoded(openField);
    for (let x = 1; x < FIELD_CELLS - 1; x += 1) setObstacle(level, { x, y: 10 }, true);
    const verdict = verdictOf(core.validateLevel(core.encodeLevel(level)), level);
    expect([verdict.text, verdict.marks.length]).toEqual(["The field is cut in two: open a gap in the wall.", 58 * 9]);
  });

  it("rings the minion spawn that is off the rail", () => {
    const level = decoded(openField);
    toggleMinion(level, { x: 30, y: 30 });
    Object.assign(level, { minionPeriod: MINION_DEFAULTS.period, respawnDelay: MINION_DEFAULTS.respawnDelay });
    const verdict = verdictOf(core.validateLevel(core.encodeLevel(level)), level);
    expect([verdict.title, verdict.marks.map(({ x, y }) => [x, y])]).toEqual([
      describeError(38),
      [
        [116, 116],
        [116, 127],
        [116, 116],
        [127, 116],
      ],
    ]);
  });

  it("gives a first minion the move period and respawn delay of 05 Comb", () => {
    const header = sourceHeader(levelSource("05-comb.bin"));
    expect([header.minion_period, header.respawn_delay]).toEqual([[MINION_DEFAULTS.period], [MINION_DEFAULTS.respawnDelay]]);
  });

  it("finds the open regions of a field, largest first", () => {
    const level = decoded(openField);
    for (let x = 1; x < FIELD_CELLS - 1; x += 1) setObstacle(level, { x, y: 10 }, true);
    expect(openRegions(startCells(level)).map((region) => region.length)).toEqual([58 * 48, 58 * 9]);
  });

  it.each([
    [{ x: 0, y: 0 }, true],
    [{ x: 0, y: 30 }, true],
    [{ x: 30, y: 30 }, false],
  ])("tells whether %o is a rail cell of the open field: %s", (cell, rail) => {
    expect(isRailCell(startCells(decoded(openField)), cell)).toBe(rail);
  });

  it.each([
    [3, 0, { x0: 23, y0: 20, x1: 37, y1: 34 }],
    [-40, 0, { x0: 1, y0: 20, x1: 15, y1: 34 }],
    [0, 40, { x0: 20, y0: 35, x1: 34, y1: 49 }],
  ])("drags the spawn area by (%i, %i), keeping the body off the border", (dx, dy, moved) => {
    expect(movedSpawn({ x0: 20, y0: 20, x1: 34, y1: 34 }, 10, dx, dy)).toEqual(moved);
  });

  it("undoes and redoes in order", () => {
    const snapshots = new Snapshots<number>();
    snapshots.record(1);
    snapshots.record(2);
    expect([snapshots.undo(3), snapshots.undo(2), snapshots.undo(1), snapshots.redo(1), snapshots.redo(2), snapshots.redo(3)]).toEqual([2, 1, undefined, 2, 3, undefined]);
  });

  it("forgets what was undone once a new change is recorded", () => {
    const snapshots = new Snapshots<number>();
    snapshots.record(1);
    snapshots.undo(2);
    snapshots.record(1);
    expect(snapshots.canRedo).toBe(false);
  });

  it("keeps at most its limit of changes to undo", () => {
    const snapshots = new Snapshots<number>(2);
    for (const state of [1, 2, 3]) snapshots.record(state);
    expect([snapshots.undo(4), snapshots.undo(3), snapshots.undo(2)]).toEqual([3, 2, undefined]);
  });

  it("reads the level's hex from the URL fragment", () => {
    expect([hexOfFragment("#hex=01ab"), hexOfFragment(""), hexOfFragment("#other=1")]).toEqual(["01ab", undefined, undefined]);
  });
});
