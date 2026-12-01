// The level editor (plan M2.5): README §5's levels, painted and edited field by field. The
// editor has no format of its own: the core's codec turns its model into level bytes v1 or v2
// and back, and the core validates the bytes and gives their level id after every change. The
// level lives in the page's URL, `editor.html#hex=…`, so that Back from Training finds it again;
// changes undo and redo; and a broken rule is said plainly, with its culprit marked on the field
// (plan M5.35).

import openField from "../../../vectors/format/level-open-field.json";
import { type Core, fromHex, hex } from "../core";
import { describeError } from "../errors";
import {
  type Cell,
  FIELD_CELLS,
  hasSecondBoss,
  isBorder,
  isObstacle,
  type Level,
  numberSpawns,
  PLAYER_START,
  setObstacle,
  toggleMinion,
} from "../level";
import { element, fitField, loadCore, messageOf } from "../page";
import { BOSS_COLORS, CELL_COLORS, cellRect, ENTITY_COLORS, type Rect, Renderer } from "../render";
import { levelTitle, shippedLevels } from "../shipped";

/** The cell values at level start, row-major: the border and the obstacles CLAIMED (1), the
 *  rest EMPTY (0) (README §4.1). */
export function startCells(level: Level): Uint8Array {
  return Uint8Array.from({ length: FIELD_CELLS * FIELD_CELLS }, (_, i) => {
    const cell = { x: i % FIELD_CELLS, y: Math.floor(i / FIELD_CELLS) };
    return isBorder(cell) || isObstacle(level, cell) ? 1 : 0;
  });
}

/** The color of each boss's spawn area: its own color at 33 %. */
const SPAWN_AREA_COLOR = "#ff3cf055";
const SECOND_SPAWN_AREA_COLOR = "#ffe03c55";
const SPAWN_AREA_COLORS = [SPAWN_AREA_COLOR, SECOND_SPAWN_AREA_COLOR] as const;

/** The culprit of a broken rule, in the player's white, the focus of the UI: an open region cut
 *  off, at 33 % like the spawn areas, or a cell or an area, ringed. */
const CULPRIT_COLOR = ENTITY_COLORS.player;
const CULPRIT_AREA_COLOR = `${CULPRIT_COLOR}55`;

/** The move period and respawn delay a first minion gets: those of 05 Comb, 06 Serpent, 07 Rush,
 *  09 Cross and 13 Trio (levels/README.md), minions of middling speed. */
export const MINION_DEFAULTS = { period: 2, respawnDelay: 60 } as const;

/** What the editor says about a broken rule, by its code (README §5): the rule in plain words,
 *  with what fixes it. */
const PLAIN_RULES: Readonly<Record<number, (level: Level) => string>> = {
  22: () => "An obstacle sits on the border: erase it.",
  23: () => "The boss's body size B is 2 to 8 cells: set it under Boss.",
  24: () => "The boss's spawn area is inside out: x0 must not pass x1, nor y0 pass y1.",
  25: () => "The boss's spawn area lets its body reach the border: drag it inward or make it smaller.",
  26: () => "The boss never moves: give it a move period of 1 or more.",
  27: () => "A level has at most 3 minions: remove one.",
  28: () => "A minion spawn is off the field: remove it.",
  29: () => "An unused minion slot is not empty: import the level again.",
  30: (level) =>
    level.minionCount > 0
      ? `The minions never move: give them a move period of 1 or more (05 Comb uses ${MINION_DEFAULTS.period}).`
      : "With no minion, the minion move period is 0.",
  31: (level) =>
    level.minionCount > 0
      ? `The minions never come back: give them a respawn delay R of 1 or more (05 Comb uses ${MINION_DEFAULTS.respawnDelay}).`
      : "With no minion, the respawn delay R is 0.",
  32: () => "The time limit T is 1 to 2,700 ticks, at most 3 minutes.",
  33: () => "The player has no life: give the level 1 or more.",
  34: () => "The target is 1 to 10,000 bp, at most the whole field.",
  35: () => "The field is cut in two: open a gap in the wall.",
  36: () => "The open field is too small, under 1,682 cells: erase some obstacles.",
  37: () => "The boss can spawn on an obstacle: clear its spawn area, or drag it elsewhere.",
  38: () => "A minion spawn is off the rail: put it on a wall cell that touches the open field.",
  39: () => "The player's start (30, 59) is off the rail: clear the field above it.",
  40: () => "The second boss's body size B is 2 to 8 cells: set it under Second boss, or set all its fields to 0.",
  41: () => "The second boss's spawn area is inside out: x0 must not pass x1, nor y0 pass y1.",
  42: () => "The second boss's spawn area lets its body reach the border: drag it inward or make it smaller.",
  43: () => "The second boss never moves: give it a move period of 1 or more.",
  44: () => "The second boss can spawn on an obstacle: clear its spawn area, or drag it elsewhere.",
  45: () => "The two bosses can overlap at their start: drag their spawn areas apart.",
};

/** What the editor says of the core's verdict on a level: valid, or the first rule it breaks, said
 *  plainly, with the core's own words for a title, and the cells to mark on the field. */
export interface Verdict {
  valid: boolean;
  text: string;
  /** The core's error, `error <code> (<Name>): <meaning>`, for an invalid level. */
  title: string;
  marks: Rect[];
}

/** The verdict of `code`, which the core's validation gives for `level`'s bytes (README §5). */
export function verdictOf(code: number, level: Level): Verdict {
  if (code === 0) return { valid: true, text: "Valid level.", title: "", marks: [] };
  const plain = PLAIN_RULES[code];
  return {
    valid: false,
    text: plain === undefined ? `Invalid: ${describeError(code)}.` : plain(level),
    title: describeError(code),
    marks: culprits(code, level),
  };
}

/** The open regions of `cells` (0 is open), each a list of cell indices, 4-connected, largest first. */
export function openRegions(cells: Uint8Array): number[][] {
  const seen = new Uint8Array(cells.length);
  const regions: number[][] = [];
  for (let start = 0; start < cells.length; start += 1) {
    if (cells[start] !== 0 || seen[start] === 1) continue;
    const region = [start];
    seen[start] = 1;
    for (let next = 0; next < region.length; next += 1) {
      const index = region[next] as number;
      const x = index % FIELD_CELLS;
      const neighbors = [x > 0 ? index - 1 : -1, x < FIELD_CELLS - 1 ? index + 1 : -1, index - FIELD_CELLS, index + FIELD_CELLS];
      for (const neighbor of neighbors) {
        if (neighbor < 0 || neighbor >= cells.length || cells[neighbor] !== 0 || seen[neighbor] === 1) continue;
        seen[neighbor] = 1;
        region.push(neighbor);
      }
    }
    regions.push(region);
  }
  return regions.sort((a, b) => b.length - a.length);
}

/** Whether `cell` is a rail cell at level start: claimed, with an open cell among its 8 neighbors
 *  (README §4.2). */
export function isRailCell(cells: Uint8Array, { x, y }: Cell): boolean {
  if (cells[y * FIELD_CELLS + x] !== 1) return false;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const [nx, ny] = [x + dx, y + dy];
      if (nx >= 0 && ny >= 0 && nx < FIELD_CELLS && ny < FIELD_CELLS && cells[ny * FIELD_CELLS + nx] === 0) return true;
    }
  }
  return false;
}

/** A ring one pixel wide around `width` × `height` cells from (x, y). */
function ring(x: number, y: number, width: number, height: number): Rect[] {
  const { x: left, y: top, width: w, height: h } = cellRect(x, y, width, height, CULPRIT_COLOR);
  const line = (rx: number, ry: number, rw: number, rh: number): Rect => ({ color: CULPRIT_COLOR, x: rx, y: ry, width: rw, height: rh });
  return [line(left, top, w, 1), line(left, top + h - 1, w, 1), line(left, top, 1, h), line(left + w - 1, top, 1, h)];
}

/** The marks of the culprit of rule `code`: the regions a wall cuts off, a boss's spawn area, the
 *  minion spawns or the player's start. */
function culprits(code: number, level: Level): Rect[] {
  const area = ({ size, spawn }: { size: number; spawn: Level["spawn"] }) =>
    ring(spawn.x0, spawn.y0, Math.max(1, spawn.x1 - spawn.x0 + size), Math.max(1, spawn.y1 - spawn.y0 + size));
  const boss = area({ size: level.bossSize, spawn: level.spawn });
  const secondBoss = area(level.secondBoss);
  const spawns = level.minionSpawns.slice(0, level.minionCount);
  const cells = startCells(level);
  switch (code) {
    case 35:
      return openRegions(cells)
        .slice(1)
        .flat()
        .map((index) => cellRect(index % FIELD_CELLS, Math.floor(index / FIELD_CELLS), 1, 1, CULPRIT_AREA_COLOR));
    case 23:
    case 24:
    case 25:
    case 26:
    case 37:
      return boss;
    case 40:
    case 41:
    case 42:
    case 43:
    case 44:
      return secondBoss;
    case 45:
      return [...boss, ...secondBoss];
    case 30:
    case 31:
      return spawns.flatMap(({ x, y }) => ring(x - 1, y - 1, 3, 3));
    case 38:
      return spawns.filter((spawn) => !isRailCell(cells, spawn)).flatMap(({ x, y }) => ring(x - 1, y - 1, 3, 3));
    case 39:
      return ring(PLAYER_START.x - 1, PLAYER_START.y - 1, 3, 2);
    default:
      return [];
  }
}

/** Undo and redo: the levels before each change, and those undone, at most `limit` of them. */
export class Snapshots<T> {
  private undos: T[] = [];
  private redos: T[] = [];

  constructor(private readonly limit = 100) {}

  /** Keeps `before`, the state a change leaves, and forgets what was undone. */
  record(before: T): void {
    this.undos.push(before);
    if (this.undos.length > this.limit) this.undos.shift();
    this.redos = [];
  }

  /** The state before the last change, if any, keeping `current` to redo. */
  undo(current: T): T | undefined {
    const before = this.undos.pop();
    if (before !== undefined) this.redos.push(current);
    return before;
  }

  /** The state the last undo left, if any, keeping `current` to undo. */
  redo(current: T): T | undefined {
    const after = this.redos.pop();
    if (after !== undefined) this.undos.push(current);
    return after;
  }

  get canUndo(): boolean {
    return this.undos.length > 0;
  }

  get canRedo(): boolean {
    return this.redos.length > 0;
  }
}

/** The spawn area of `spawn` for a body of `size`, moved by (dx, dy), as far as it may go while its
 *  body stays off the border; an area already against it moves freely. */
export function movedSpawn(spawn: Level["spawn"], size: number, dx: number, dy: number): Level["spawn"] {
  const clamp = (delta: number, low: number, high: number) => {
    const [min, max] = [1 - low, FIELD_CELLS - 2 - (high + Math.max(size, 1) - 1)];
    return min <= max ? Math.min(Math.max(delta, min), max) : delta;
  };
  const [mx, my] = [clamp(dx, spawn.x0, spawn.x1), clamp(dy, spawn.y0, spawn.y1)];
  return { x0: spawn.x0 + mx, y0: spawn.y0 + my, x1: spawn.x1 + mx, y1: spawn.y1 + my };
}

/** The level bytes in the page's URL fragment, `#hex=…`, if any. */
export function hexOfFragment(fragment: string): string | undefined {
  return new URLSearchParams(fragment.replace(/^#/, "")).get("hex") ?? undefined;
}

/** The cells of the line from `from` to `to`, both included (Bresenham's algorithm): one cell
 *  per step, diagonals included, so that a stroke leaves no gap however far apart its pointer
 *  events land. */
export function lineCells(from: Cell, to: Cell): Cell[] {
  const [dx, dy] = [Math.abs(to.x - from.x), -Math.abs(to.y - from.y)];
  const [sx, sy] = [Math.sign(to.x - from.x), Math.sign(to.y - from.y)];
  const cells: Cell[] = [];
  let { x, y } = from;
  let error = dx + dy;
  for (;;) {
    cells.push({ x, y });
    if (x === to.x && y === to.y) return cells;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += sx;
    }
    if (doubled <= dx) {
      error += dx;
      y += sy;
    }
  }
}

/** For each boss, the cells its body may cover from its spawn rectangle and the body at its first
 *  spawn cell; then the minion spawns and the player start. */
export function overlay(level: Level): Rect[] {
  const first = { size: level.bossSize, spawn: level.spawn };
  const bosses = hasSecondBoss(level) ? [first, level.secondBoss] : [first];
  return [
    ...bosses.flatMap(({ size, spawn }, i) => [
      cellRect(spawn.x0, spawn.y0, spawn.x1 - spawn.x0 + size, spawn.y1 - spawn.y0 + size, SPAWN_AREA_COLORS[i] ?? ""),
      cellRect(spawn.x0, spawn.y0, size, size, BOSS_COLORS[i] ?? ENTITY_COLORS.boss),
    ]),
    ...level.minionSpawns.slice(0, level.minionCount).map(({ x, y }) => cellRect(x, y, 1, 1, ENTITY_COLORS.minion)),
    cellRect(PLAYER_START.x, PLAYER_START.y, 1, 1, ENTITY_COLORS.player),
  ];
}

/** A numeric field of the form: its input's id and name, the largest value its bytes hold
 *  (README §5), and how it reads and writes the model. */
interface NumberField {
  id: string;
  name: string;
  max: number;
  get(level: Level): number;
  set(level: Level, value: number): void;
}

const U8 = 0xff;
const U16 = 0xffff;

const NUMBER_FIELDS: NumberField[] = [
  { id: "boss-size", name: "Body size B", max: U8, get: (l) => l.bossSize, set: (l, v) => void (l.bossSize = v) },
  { id: "spawn-x0", name: "Spawn x0", max: U8, get: (l) => l.spawn.x0, set: (l, v) => void (l.spawn.x0 = v) },
  { id: "spawn-y0", name: "Spawn y0", max: U8, get: (l) => l.spawn.y0, set: (l, v) => void (l.spawn.y0 = v) },
  { id: "spawn-x1", name: "Spawn x1", max: U8, get: (l) => l.spawn.x1, set: (l, v) => void (l.spawn.x1 = v) },
  { id: "spawn-y1", name: "Spawn y1", max: U8, get: (l) => l.spawn.y1, set: (l, v) => void (l.spawn.y1 = v) },
  { id: "boss-period", name: "Boss move period", max: U8, get: (l) => l.bossPeriod, set: (l, v) => void (l.bossPeriod = v) },
  { id: "second-boss-size", name: "Second boss body size B", max: U8, get: (l) => l.secondBoss.size, set: (l, v) => void (l.secondBoss.size = v) },
  { id: "second-spawn-x0", name: "Second boss spawn x0", max: U8, get: (l) => l.secondBoss.spawn.x0, set: (l, v) => void (l.secondBoss.spawn.x0 = v) },
  { id: "second-spawn-y0", name: "Second boss spawn y0", max: U8, get: (l) => l.secondBoss.spawn.y0, set: (l, v) => void (l.secondBoss.spawn.y0 = v) },
  { id: "second-spawn-x1", name: "Second boss spawn x1", max: U8, get: (l) => l.secondBoss.spawn.x1, set: (l, v) => void (l.secondBoss.spawn.x1 = v) },
  { id: "second-spawn-y1", name: "Second boss spawn y1", max: U8, get: (l) => l.secondBoss.spawn.y1, set: (l, v) => void (l.secondBoss.spawn.y1 = v) },
  { id: "second-boss-period", name: "Second boss move period", max: U8, get: (l) => l.secondBoss.period, set: (l, v) => void (l.secondBoss.period = v) },
  { id: "minion-period", name: "Minion move period", max: U8, get: (l) => l.minionPeriod, set: (l, v) => void (l.minionPeriod = v) },
  { id: "respawn-delay", name: "Respawn delay R", max: U16, get: (l) => l.respawnDelay, set: (l, v) => void (l.respawnDelay = v) },
  { id: "time-limit", name: "Time limit T", max: U16, get: (l) => l.timeLimit, set: (l, v) => void (l.timeLimit = v) },
  { id: "lives", name: "Lives", max: U8, get: (l) => l.lives, set: (l, v) => void (l.lives = v) },
  { id: "target", name: "Target", max: U16, get: (l) => l.targetBp, set: (l, v) => void (l.targetBp = v) },
];

type Tool = "obstacle" | "erase" | "minion" | "spawn";

/** The legend's swatches, by the key of their `data-swatch`. */
const SWATCHES: Readonly<Record<string, string>> = {
  boss: BOSS_COLORS[0],
  "spawn-area": SPAWN_AREA_COLOR,
  "second-boss": BOSS_COLORS[1],
  "second-spawn-area": SECOND_SPAWN_AREA_COLOR,
  player: ENTITY_COLORS.player,
  minion: ENTITY_COLORS.minion,
  obstacle: CELL_COLORS[1],
};

/** Runs the page: editor.html. */
export function mount(): void {
  const canvas = element<HTMLCanvasElement>("field");
  const status = element<HTMLParagraphElement>("status");
  const message = element<HTMLParagraphElement>("message");
  const hexOut = element<HTMLTextAreaElement>("hex-out");
  const play = element<HTMLAnchorElement>("play");
  const undoButton = element<HTMLButtonElement>("undo");
  const redoButton = element<HTMLButtonElement>("redo");
  const startFrom = element<HTMLSelectElement>("start-from");
  const renderer = new Renderer(canvas);
  const snapshots = new Snapshots<Level>();
  /** The shipped levels, by name, that "Start from" offers. */
  const shipped = new Map<string, Uint8Array>();
  let core: Core;
  let level: Level;
  let bytes: Uint8Array<ArrayBuffer>;
  /** The bytes of the level last imported, started from or made new: the level is edited when its
   *  bytes differ. */
  let base = "";
  /** The drag in progress, if one is: its pointer, the level before it, and either the stroke's last
   *  cell, clamped to the field, with whether the pointer was on the field there, or the boss whose
   *  spawn area moves, with the cell it was taken at and the area then. */
  let drag:
    | { pointerId: number; before: Level; last: Cell; onField: boolean }
    | { pointerId: number; before: Level; boss: 0 | 1; from: Cell; spawn: Level["spawn"] }
    | undefined;

  const tool = () => (element<HTMLFormElement>("tools").elements.namedItem("tool") as RadioNodeList).value as Tool;

  /** Encodes, validates and shows the level after a change, and mirrors it into the URL. */
  function update(): void {
    bytes = core.encodeLevel(level);
    const cells = startCells(level);
    renderer.drawCells(cells, cells.keys());
    const verdict = verdictOf(core.validateLevel(bytes), level);
    renderer.show([...overlay(level), ...verdict.marks]);
    status.textContent = verdict.text;
    status.title = verdict.title;
    status.classList.toggle("error", !verdict.valid);
    element("level-id").textContent = hex(core.levelId(bytes));
    element("minions").textContent =
      level.minionSpawns
        .slice(0, level.minionCount)
        .map(({ x, y }) => `(${x}, ${y})`)
        .join(", ") || "none";
    hexOut.value = hex(bytes);
    play.hidden = !verdict.valid;
    play.href = `training.html?hex=${hex(bytes)}&autoplay`;
    undoButton.disabled = !snapshots.canUndo;
    redoButton.disabled = !snapshots.canRedo;
    history.replaceState(null, "", `${location.pathname}${location.search}#hex=${hex(bytes).slice(2)}`);
    showFields();
  }

  function showFields(): void {
    for (const field of NUMBER_FIELDS) element<HTMLInputElement>(field.id).value = String(field.get(level));
  }

  /** Applies a change to a copy of the model, kept for undo unless it is part of a drag. A change
   *  its bytes cannot hold leaves the model, and the form, as they were, and says why. */
  function change(edit: (draft: Level) => void, { undoable = true } = {}): void {
    const draft = structuredClone(level);
    try {
      edit(draft);
      core.encodeLevel(draft);
    } catch (error) {
      message.textContent = messageOf(error);
      showFields();
      return;
    }
    message.textContent = "";
    if (undoable) snapshots.record(level);
    level = draft;
    update();
  }

  function undoOrRedo(which: "undo" | "redo"): void {
    const restored = snapshots[which](level);
    if (restored === undefined) return;
    message.textContent = "";
    level = restored;
    update();
  }

  /** The cell under the pointer, clamped to the field, and whether the pointer is on the field. */
  function cellAt(event: PointerEvent): { cell: Cell; onField: boolean } {
    const box = canvas.getBoundingClientRect();
    const along = (offset: number, size: number) => Math.floor((offset / size) * FIELD_CELLS);
    const [x, y] = [along(event.clientX - box.left, box.width), along(event.clientY - box.top, box.height)];
    const clamp = (value: number) => Math.min(Math.max(value, 0), FIELD_CELLS - 1);
    return { cell: { x: clamp(x), y: clamp(y) }, onField: x === clamp(x) && y === clamp(y) };
  }

  /** The boss whose spawn area covers `cell`, the second boss first, as it is drawn on top. */
  function bossAt({ x, y }: Cell): 0 | 1 | undefined {
    const covers = ({ size, spawn }: { size: number; spawn: Level["spawn"] }) =>
      x >= spawn.x0 && y >= spawn.y0 && x < spawn.x1 + Math.max(size, 1) && y < spawn.y1 + Math.max(size, 1);
    if (hasSecondBoss(level) && covers(level.secondBoss)) return 1;
    return covers({ size: level.bossSize, spawn: level.spawn }) ? 0 : undefined;
  }

  /** Paints or erases, in one change, the cells from the stroke's last cell to the pointer's, or
   *  moves the spawn area being dragged. Off the field the pointer is clamped to the border, which is
   *  always claimed and so left alone (an obstacle bit there breaks rule 22 unseen); a move that
   *  starts and ends off the field paints nothing, so that it never cuts across the field. */
  function dragTo(event: PointerEvent): void {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    const { cell, onField } = cellAt(event);
    if ("boss" in drag) {
      const { boss, from, spawn } = drag;
      const size = boss === 0 ? level.bossSize : level.secondBoss.size;
      const moved = movedSpawn(spawn, size, cell.x - from.x, cell.y - from.y);
      change(
        (draft) => {
          if (boss === 0) draft.spawn = moved;
          else draft.secondBoss.spawn = moved;
        },
        { undoable: false },
      );
      return;
    }
    const from = drag;
    drag = { ...from, last: cell, onField };
    if (!onField && !from.onField) return;
    const obstacle = tool() === "obstacle";
    const cells = lineCells(from.last, cell).filter((c) => !isBorder(c) && isObstacle(level, c) !== obstacle);
    if (cells.length > 0) change((draft) => cells.forEach((c) => setObstacle(draft, c, obstacle)), { undoable: false });
  }

  /** Ends the drag, keeping the level before it for undo if it changed anything. */
  function endDrag(event: PointerEvent): void {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    if (hex(core.encodeLevel(drag.before)) !== hex(bytes)) {
      snapshots.record(drag.before);
      update();
    }
    drag = undefined;
  }

  /** Adds or removes a minion spawn. The first minion gets the shipped levels' move period and
   *  respawn delay if both are 0, and the last one removed sets them back to 0, as rules 30 and 31
   *  ask. */
  function toggleMinionAt(cell: Cell): void {
    change((draft) => {
      if (!toggleMinion(draft, cell)) throw new Error("A level has at most 3 minions: remove one first.");
      if (draft.minionCount > 0 && draft.minionPeriod === 0 && draft.respawnDelay === 0) {
        draft.minionPeriod = MINION_DEFAULTS.period;
        draft.respawnDelay = MINION_DEFAULTS.respawnDelay;
      }
      if (draft.minionCount === 0) {
        draft.minionPeriod = 0;
        draft.respawnDelay = 0;
      }
    });
  }

  /** Whether the level may be replaced: unedited, or the player confirms. */
  function mayReplace(): boolean {
    return base === hex(bytes) || window.confirm("Replace the level you edited? Undo brings it back.");
  }

  /** Replaces the level with `imported`, undoably unless `undoable` is false, and makes it the
   *  level that edits are counted from unless `edited` is true. */
  function importBytes(imported: Uint8Array, { undoable = true, edited = false } = {}): void {
    const decoded = core.decodeLevel(imported);
    if ("code" in decoded) {
      message.textContent = `Not imported: ${describeError(decoded.code)}.`;
      return;
    }
    const shared = numberSpawns(decoded);
    if (shared !== undefined) {
      message.textContent = `Not imported: two minions share the spawn (${shared.x}, ${shared.y}), so no source writes it.`;
      return;
    }
    if (undoable) snapshots.record(level);
    level = decoded;
    update();
    if (!edited) base = hex(bytes);
    message.textContent = bytes.every((byte, i) => byte === imported[i])
      ? ""
      : "Imported with its minion spawns numbered in row-major order, as a level source gives them, which changes its bytes and level id.";
  }

  function download(): void {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    link.download = "level.bin";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function onKey(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    if ((event.target as HTMLElement).matches("input, textarea, select")) return;
    const key = event.key.toLowerCase();
    const which = key === "y" || (key === "z" && event.shiftKey) ? "redo" : key === "z" ? "undo" : undefined;
    if (which === undefined) return;
    event.preventDefault();
    undoOrRedo(which);
  }

  async function listShipped(): Promise<void> {
    for (const [name, shippedLevel] of await shippedLevels()) {
      shipped.set(name, shippedLevel);
      startFrom.append(new Option(levelTitle(name), name));
    }
  }

  async function start(): Promise<void> {
    core = await loadCore();
    fitField(renderer);
    window.addEventListener("resize", () => fitField(renderer));
    for (const swatch of document.querySelectorAll<HTMLElement>("[data-swatch]")) {
      swatch.style.background = SWATCHES[swatch.dataset.swatch ?? ""] ?? "";
    }
    canvas.addEventListener("pointerdown", (event) => {
      const { cell, onField } = cellAt(event);
      if (!onField || !event.isPrimary) return;
      const chosen = tool();
      if (chosen === "minion") {
        toggleMinionAt(cell);
        return;
      }
      if (chosen === "spawn") {
        const boss = bossAt(cell);
        if (boss === undefined) {
          message.textContent = "Press on a boss's spawn area, then drag it.";
          return;
        }
        const spawn = boss === 0 ? level.spawn : level.secondBoss.spawn;
        drag = { pointerId: event.pointerId, before: level, boss, from: cell, spawn: { ...spawn } };
      } else {
        drag = { pointerId: event.pointerId, before: level, last: cell, onField };
      }
      canvas.setPointerCapture(event.pointerId);
      dragTo(event);
    });
    canvas.addEventListener("pointermove", dragTo);
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(end, endDrag);
    for (const field of NUMBER_FIELDS) {
      const input = element<HTMLInputElement>(field.id);
      input.addEventListener("change", () =>
        change((draft) => {
          const value = input.valueAsNumber;
          if (!Number.isInteger(value) || value < 0 || value > field.max) {
            throw new Error(`${field.name}: a whole number from 0 to ${field.max}`);
          }
          field.set(draft, value);
        }),
      );
    }
    const importFile = element<HTMLInputElement>("import-file");
    importFile.addEventListener("change", async () => {
      const file = importFile.files?.[0];
      if (file === undefined) return;
      if (mayReplace()) importBytes(new Uint8Array(await file.arrayBuffer()));
      // Cleared, so that choosing the same file again imports it again.
      importFile.value = "";
    });
    element("import-hex").addEventListener("click", () => {
      try {
        if (mayReplace()) importBytes(fromHex(element<HTMLTextAreaElement>("hex-in").value.trim()));
      } catch (error) {
        message.textContent = messageOf(error);
      }
    });
    element("download").addEventListener("click", download);
    element("new").addEventListener("click", () => {
      if (mayReplace()) importBytes(fromHex(openField.input));
    });
    startFrom.addEventListener("change", () => {
      const chosen = shipped.get(startFrom.value);
      startFrom.value = "";
      if (chosen !== undefined && mayReplace()) importBytes(chosen);
    });
    undoButton.addEventListener("click", () => undoOrRedo("undo"));
    redoButton.addEventListener("click", () => undoOrRedo("redo"));
    window.addEventListener("keydown", onKey);
    const kept = hexOfFragment(location.hash);
    importBytes(fromHex(openField.input), { undoable: false });
    if (kept !== undefined) {
      try {
        importBytes(fromHex(kept), { undoable: false, edited: true });
      } catch (error) {
        message.textContent = `The level in the address is not one: ${messageOf(error)}.`;
      }
    }
    await listShipped();
  }

  start().catch((error: unknown) => {
    message.textContent = messageOf(error);
  });
}
