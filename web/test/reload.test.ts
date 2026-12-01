// The run's levels in the browser (plan M5.2): back to back in mode 1, written to the run store,
// and closed after a reload as README §7.2 specifies.

import { describe, expect, it } from "vitest";
import { type Core, fromHex, hex, type Outcome } from "../src/core";
import type { Control } from "../src/input";
import { journalEvents } from "../src/journal";
import { continueRun, type RunEnv } from "../src/run/flow";
import { closeLevel, playLevels } from "../src/run/play";
import { openRunStore, type RunRecord } from "../src/run/store";
import { chainEnv, closedRun, freshStore, playEnv, Reload, revealedRun, RUN_NONCE, type Script, shippedLevels } from "./challenge";
import { loadEngine } from "./drive";

const LEVELS = shippedLevels();
/** How the six levels of `revealedRun` end, played by STEPS: [endReason, ticksUsed]. */
const PLAYED_OUT: [string, number][] = [
  ["Time limit", 2_700],
  ["Time limit", 2_700],
  ["Out of lives", 476],
  ["Out of lives", 435],
  ["Out of lives", 873],
  ["Time limit", 2_700],
];
/** The same, with the third level closed at tick 16 by a reload. */
const RELOADED: [string, number][] = [
  ["Time limit", 2_700],
  ["Time limit", 2_700],
  ["Out of lives", 518],
  ["Out of lives", 435],
  ["Out of lives", 873],
  ["Time limit", 2_700],
];
/** How the two unplayed levels of a stopped run end: [endReason, claimBp, ticksUsed]. */
const UNPLAYED: [string, number, number][] = [
  ["Out of lives", 0, 873],
  ["Time limit", 0, 2_700],
];
/** On every level: up for 20 ticks, then no control until the level ends. */
const STEPS: [number, Control[]][] = [
  [0, ["up"]],
  [20, []],
];
const upFor20 = (_levelIndex: number, tick: number) => STEPS.find(([at]) => at === tick)?.[1];

function outcomes(core: Core, record: RunRecord): Outcome[] {
  return record.journals.map((journal, i) => {
    const replayed = core.replay(LEVELS[record.reveal?.drawSlots[i] ?? -1] ?? new Uint8Array(), fromHex(journal), 10_000);
    if ("code" in replayed) throw new Error(`journal ${i} is rejected with code ${replayed.code}`);
    return replayed.outcome;
  });
}

/** Plays the run with `script` until it throws Reload, then reloads: a new engine and a new
 *  connection to the same store resume the run with `upFor20`. */
async function playWithReload(script: Script) {
  const { factory, store } = await freshStore();
  const record = revealedRun(await loadEngine());
  await expect(playLevels(playEnv(await loadEngine(), store, LEVELS, script), record)).rejects.toThrow(Reload);
  const reloadedStore = await openRunStore(factory);
  const stored = await reloadedStore.get(record.key);
  if (stored === undefined) throw new Error("the run is not in the store");
  const interrupted = structuredClone(stored);
  const core = await loadEngine();
  const resumed = await playLevels(playEnv(core, reloadedStore, LEVELS, { controls: upFor20 }), stored);
  return { core, interrupted, resumed, reloadedStore };
}

async function uninterrupted() {
  const core = await loadEngine();
  const { store } = await freshStore();
  return { core, store, record: await playLevels(playEnv(core, store, LEVELS, { controls: upFor20 }), revealedRun(core)) };
}

describe("a run's six levels", () => {
  it("are played back to back as mode-1 journals of the drawn levels at their level index", async () => {
    const { core, record } = await uninterrupted();
    const slots = record.reveal?.drawSlots;
    expect(outcomes(core, record).map(({ mode, levelIndex, drawSlot, runNonce }) => [mode, levelIndex, drawSlot, runNonce])).toEqual(
      [0, 1, 2, 3, 4, 5].map((i) => [1, i, slots?.[i], RUN_NONCE]),
    );
  });

  it("play on with no control held until they end", async () => {
    const { core, record } = await uninterrupted();
    expect(outcomes(core, record).map(({ endReason, ticksUsed }) => [endReason, ticksUsed])).toEqual(PLAYED_OUT);
  });

  it("are stored once the run has its six journals, with no level left in play", async () => {
    const { store, record } = await uninterrupted();
    const stored = await store.get(record.key);
    expect([stored?.journals, stored?.live]).toEqual([record.journals, undefined]);
  });
});

describe("a reload in the middle of the third level", () => {
  const script: Script = {
    controls: upFor20,
    beforeFrame: ({ levelIndex, ticksRun }) => {
      if (levelIndex === 2 && ticksRun === 25) throw new Reload();
    },
  };

  it("leaves the level in play stored, with the ticks of the last write", async () => {
    const { interrupted } = await playWithReload(script);
    expect([interrupted.journals.length, interrupted.live?.levelIndex, interrupted.live?.ticks]).toEqual([2, 2, 16]);
  });

  it("closes the level with mask 0 at tick c, after the stored events", async () => {
    const { interrupted, resumed } = await playWithReload(script);
    const live = interrupted.live;
    if (live === undefined) throw new Error("no level was stored in play");
    expect(journalEvents(fromHex(resumed.journals[2] ?? "0x"))).toEqual([...live.events, { tick: live.ticks, mask: 0 }]);
  });

  it("resumes the run at the next level, and its six journals replay", async () => {
    const { core, resumed } = await playWithReload(script);
    expect(outcomes(core, resumed).map(({ endReason, ticksUsed }) => [endReason, ticksUsed])).toEqual(RELOADED);
  });
});

describe("a reload right after a level ended, before the next level is stored", () => {
  let transitions = 0;
  const script: Script = {
    controls: upFor20,
    onSleep: () => {
      transitions += 1;
      if (transitions === 1) throw new Reload();
    },
  };

  it("leaves the ended level stored in play, with all its ticks", async () => {
    transitions = 0;
    const { interrupted } = await playWithReload(script);
    expect([interrupted.journals.length, interrupted.live?.levelIndex, interrupted.live?.ticks]).toEqual([0, 0, 2_700]);
  });

  it("keeps the level's journal as it was played", async () => {
    transitions = 0;
    const { resumed } = await playWithReload(script);
    const { record } = await uninterrupted();
    expect(resumed.journals).toEqual(record.journals);
  });
});

describe("a run the player stops", () => {
  const stopAt = (levelIndex: number, ticksRun: number) => levelIndex > 3 || (levelIndex === 3 && ticksRun >= 10);

  async function stopped() {
    const core = await loadEngine();
    const { store } = await freshStore();
    const env = playEnv(core, store, LEVELS, { controls: upFor20, stop: ({ levelIndex, ticksRun }) => stopAt(levelIndex, ticksRun) });
    return { core, record: await playLevels(env, revealedRun(core)) };
  }

  it("closes the level in play at its next tick", async () => {
    const { record } = await stopped();
    expect(journalEvents(fromHex(record.journals[3] ?? "0x")).at(-1)).toEqual({ tick: 10, mask: 0 });
  });

  it("gives each unplayed level no event", async () => {
    const { record } = await stopped();
    expect(record.journals.slice(4).map((journal) => journalEvents(fromHex(journal)))).toEqual([[], []]);
  });

  it("plays the unplayed levels out with no control held, from claim 0", async () => {
    const { core, record } = await stopped();
    expect(outcomes(core, record).slice(4).map(({ endReason, claimBp, ticksUsed }) => [endReason, claimBp, ticksUsed])).toEqual(UNPLAYED);
  });
});

describe("closing a level", () => {
  const level = LEVELS[0] as Uint8Array;
  const nonce = fromHex(RUN_NONCE);

  it("closes at the tick after the last event when the event is past the stored tick count", async () => {
    const journal = closeLevel(await loadEngine(), level, nonce, { levelIndex: 0, events: [{ tick: 5, mask: 1 }], ticks: 3 });
    expect(journalEvents(journal)).toEqual([
      { tick: 5, mask: 1 },
      { tick: 6, mask: 0 },
    ]);
  });

  it("appends nothing when no control is held", async () => {
    const journal = closeLevel(await loadEngine(), level, nonce, { levelIndex: 0, events: [{ tick: 5, mask: 1 }, { tick: 8, mask: 0 }], ticks: 9 });
    expect(journalEvents(journal)).toEqual([
      { tick: 5, mask: 1 },
      { tick: 8, mask: 0 },
    ]);
  });

  it("appends nothing to a level that ends by its time limit", async () => {
    const core = await loadEngine();
    const journal = closeLevel(core, level, nonce, { levelIndex: 0, events: [], ticks: 2_700 });
    expect([hex(journal), core.endReason()]).toEqual([hex(journal.subarray(0, 71)), "Time limit"]);
  });
});

describe("a run resumed after commitRun's bound", () => {
  async function resumedLate() {
    const core = await loadEngine();
    const { store } = await freshStore();
    // Revealed at 1,000 s with a slack of 120 s; the chain's latest block is at 2,201 s.
    const record = { ...revealedRun(core), live: { levelIndex: 0, events: [], ticks: 40 } };
    const env = chainEnv(core, store, LEVELS, [], { block: 0n, timestamp: 2_201 });
    return { store, record: await continueRun(env, record) };
  }

  it("is forfeited, and stored so", async () => {
    const { store, record } = await resumedLate();
    expect((await store.get(record.key))?.forfeited).toBe("it was not committed within 20 minutes of its reveal, the last moment any run can commit");
  });

  it("is not played on", async () => {
    const { record } = await resumedLate();
    expect([record.journals.length, record.live?.ticks]).toEqual([0, 40]);
  });
});

describe("a run resumed on a page clock past commitRun's bound, with the chain before it", () => {
  it("goes on to its commit, not forfeited", async () => {
    const core = await loadEngine();
    const { store } = await freshStore();
    const record = closedRun(core, LEVELS);
    const onChain = chainEnv(core, store, LEVELS, [], { block: 0n, timestamp: 1_500 });
    const commitReached = new Error("commitRun's turn");
    const contracts = { ...onChain.contracts, challenge: { runs: async () => Promise.reject(commitReached) } };
    const env = { ...onChain, contracts: contracts as unknown as RunEnv["contracts"], now: () => 2_201_000 };
    await expect(continueRun(env, record)).rejects.toThrow(commitReached);
    expect(record.forfeited).toBeUndefined();
  });
});
