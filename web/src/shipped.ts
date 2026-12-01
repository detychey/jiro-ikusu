// The levels the site ships: the 16 of levels/*.bin, by name in index order, which Training
// scores (README §5); their paid copies of levels/paid/*.bin, which Challenge plays and a season's
// draw slots name (README §8.2, D17), and which Training also offers with their ticket (§8.1);
// Training's two unscored test levels; and the title the pages show for a level's name.

import openField from "../../vectors/format/level-open-field.json";
import wallsAndMinions from "../../vectors/format/level-walls-and-minions.json";
import { type Core, hex } from "./core";

/** Training's unscored test levels, the levels of two format vectors (README §6.6), by name, in hex. */
export const TEST_LEVELS: [string, string][] = [
  ["Open field", openField.input],
  ["Walls and minions", wallsAndMinions.input],
];

const SHIPPED_LEVELS: Record<string, string> = import.meta.glob("../../levels/*.bin", {
  query: "?url",
  import: "default",
  eager: true,
});

const PAID_LEVELS: Record<string, string> = import.meta.glob("../../levels/paid/*.bin", {
  query: "?url",
  import: "default",
  eager: true,
});

async function fetchLevel(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`could not load the level ${url} (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

function fetchLevels(urls: Record<string, string>): Promise<[string, Uint8Array][]> {
  return Promise.all(
    Object.entries(urls)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(async ([path, url]): Promise<[string, Uint8Array]> => [path.replace(/^.*\//, "").replace(/\.bin$/, ""), await fetchLevel(url)]),
  );
}

/** The 16 levels, by name in index order, which Training plays. */
export function shippedLevels(): Promise<[string, Uint8Array][]> {
  return fetchLevels(SHIPPED_LEVELS);
}

/** The 16 paid copies, by name in index order, which Challenge plays: a season's draw slots name them. */
export function paidLevels(): Promise<[string, Uint8Array][]> {
  return fetchLevels(PAID_LEVELS);
}

/** The scoring of a calibration file (README §8.4): its rules version, and the level ids and
 *  weights of the 16 levels in index order. */
export interface Calibration {
  rulesVersion: number;
  levelIds: string[];
  weightsBp: number[];
}

/** One of the 16 levels: its name, its bytes, its level id and its weight. */
export interface TrainingLevel {
  name: string;
  level: Uint8Array;
  levelId: string;
  weightBp: number;
}

/** The 16 levels with their weights. `bundled` are the page's levels by name, in index order,
 *  and must be the calibration's under the engine's rules version: otherwise the page would show
 *  scores that no season gives, so it throws. */
export function trainingLevels(core: Core, scoring: Calibration, bundled: [string, Uint8Array][]): TrainingLevel[] {
  if (scoring.rulesVersion !== core.rulesVersion) {
    throw new Error(`the calibration is for rules version ${scoring.rulesVersion}, the engine runs ${core.rulesVersion}`);
  }
  const levels = bundled.map(([name, level], i) => ({
    name,
    level,
    levelId: hex(core.levelId(level)),
    weightBp: scoring.weightsBp[i],
  }));
  const ids = scoring.levelIds;
  if (levels.length !== ids.length || levels.some(({ levelId, weightBp }, i) => levelId !== ids[i] || weightBp === undefined)) {
    throw new Error("the bundled levels are not the calibration's 16 levels");
  }
  return levels as TrainingLevel[];
}

/** A level's name as the pages show it: "10-maze" reads "10 · Maze"; other names stay as they are. */
export function levelTitle(name: string): string {
  const [, index, word] = /^(\d{2})-(.+)$/.exec(name) ?? [];
  return index === undefined || word === undefined ? name : `${index} · ${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}
