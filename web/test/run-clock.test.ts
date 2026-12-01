// The run flow's view of time (plan M5.32): the run clock it gives the page at each step, the
// "Get ready" countdown before level 1, the question before committing a run already late, and a
// reveal mined after its window closed.

import { makeError } from "ethers";
import { describe, expect, it } from "vitest";
import { causesOf } from "../src/errors";
import { blockTimeOf, committedText, continueRun, GET_READY_MS, LAPSED, type RunClock, type RunEnv, runDeadline } from "../src/run/flow";
import { revealOf } from "../src/run/play";
import type { RunRecord } from "../src/run/store";
import { chainEnv, closedRun, freshStore, revealedRun, shippedLevels } from "./challenge";
import { loadEngine } from "./drive";

const LEVELS = shippedLevels();
const core = await loadEngine();
const PLAYER = revealedRun(core).player;
/** The commit a test stops at: the run reached commitRun. */
const COMMIT_REACHED = new Error("commitRun's turn");
const reachedCommit = (error: unknown) => causesOf(error).includes(COMMIT_REACHED);

/** `env` with the view's calls recorded in `events`, and its commitRun stopped at COMMIT_REACHED. */
function watched(env: RunEnv, commitLate = async () => true) {
  const events: string[] = [];
  const clocks: RunClock[] = [];
  const commitRun = Object.assign(async () => Promise.reject(COMMIT_REACHED), { estimateGas: async () => 100_000n });
  const watchedEnv: RunEnv = {
    ...env,
    contracts: { ...env.contracts, challenge: { ...env.contracts.challenge, commitRun } } as unknown as RunEnv["contracts"],
    view: {
      ...env.view,
      status: (text) => events.push(`status ${text}`),
      clock: (clock) => clock !== undefined && clocks.push(clock),
      getReady: (left) => events.push(`getReady ${left} at ${env.now()}`),
      levelStarted: (levelIndex) => events.push(`levelStarted ${levelIndex} at ${env.now()}`),
      commitLate: async (runId) => {
        events.push(`commitLate ${runId}`);
        return commitLate();
      },
    },
  };
  return { env: watchedEnv, events, clocks };
}

describe("a revealed run before its first level", () => {
  async function started() {
    const { store } = await freshStore();
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 1n, revealedAt: 1_000n }], { block: 10n, timestamp: 1_010 });
    const { env, events } = watched(base);
    await continueRun(env, revealedRun(core)).catch((error: unknown) => {
      if (!reachedCommit(error)) throw error;
    });
    return events;
  }

  it("counts down 3, 2, 1 before level 1 starts", async () => {
    const events = await started();
    expect(events.filter((event) => /^(getReady|levelStarted 0)/.test(event)).map((event) => event.split(" at ")[0])).toEqual([
      "getReady 3",
      "getReady 2",
      "getReady 1",
      "levelStarted 0",
    ]);
  });

  it("starts level 1 GET_READY_MS after the countdown's start", async () => {
    const events = await started();
    const at = (prefix: string) => Number(events.find((event) => event.startsWith(prefix))?.split(" at ")[1]);
    expect(at("levelStarted 0") - at("getReady 3")).toBe(GET_READY_MS);
  });
});

describe("a run resumed in the middle of its levels", () => {
  it("has no countdown", async () => {
    const { store } = await freshStore();
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 1n, revealedAt: 1_000n }], { block: 10n, timestamp: 1_010 });
    const { env, events } = watched(base);
    const played = closedRun(core, LEVELS);
    const record: RunRecord = { ...played, journals: played.journals.slice(0, 2) };
    await continueRun(env, record).catch(() => {});
    expect(events.some((event) => event.startsWith("getReady"))).toBe(false);
  });
});

describe("the commit of a run", () => {
  /** A run of six closed levels, with the page's clock `late` s past its deadline, or before it. */
  async function committing(secondsPastDeadline: number, commitLate = async () => true) {
    const { store } = await freshStore();
    const played = closedRun(core, LEVELS);
    const deadline = Number(runDeadline(core, played, LEVELS));
    const chainNow = deadline + secondsPastDeadline;
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 1n, revealedAt: 1_000n }], { block: 10n, timestamp: chainNow });
    const chainOffsetMs = chainNow * 1000 - base.now();
    const record: RunRecord = { ...played, reveal: { ...revealOf(played), chainOffsetMs } };
    return { ...watched(base, commitLate), record, deadline, chainOffsetMs };
  }

  it("asks before committing a run already late", async () => {
    const { env, events, record } = await committing(30);
    expect(reachedCommit(await continueRun(env, record).catch((error: unknown) => error))).toBe(true);
    expect(events).toContain("commitLate 1");
  });

  it("skipped, sends no commit and leaves the run uncommitted", async () => {
    const { env, events, record } = await committing(30, async () => false);
    const done = await continueRun(env, record);
    expect([done.commit, events.at(-1)]).toEqual([undefined, "status Run 1 is not committed: it is late, so its games earn a ticket of 0 either way."]);
  });

  it("asks nothing of a run on time", async () => {
    const { env, events, record } = await committing(-30);
    expect(reachedCommit(await continueRun(env, record).catch((error: unknown) => error))).toBe(true);
    expect(events.some((event) => event.startsWith("commitLate"))).toBe(false);
  });

  it("counts down to the second after the run's deadline, on the page's clock", async () => {
    const { env, clocks, record, deadline, chainOffsetMs } = await committing(-30);
    await continueRun(env, record).catch(() => {});
    expect(clocks.at(-1)).toEqual({ phase: "commit", until: (deadline + 1) * 1000 - chainOffsetMs });
  });
});

describe("what the page says of a committed run", () => {
  it("on time", () => {
    expect(committedText("12", 104n)).toBe("Run 12 committed 1 min 44 s before its deadline: on time.");
  });

  it("late", () => {
    expect(committedText("12", -225n)).toBe("Run 12 committed 3 min 45 s after its deadline: late, its six games earn a ticket of 0.");
  });
});

describe("the reveal's clocks", () => {
  /** A run not yet revealed whose entropy block, 400, is readable at block `block`. */
  async function revealing(block: bigint) {
    const { store } = await freshStore();
    const chain = { block, timestamp: 2_000 };
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 400n }], chain);
    const watching = watched({ ...base, requireNetwork: async () => Promise.reject(COMMIT_REACHED) });
    return { ...watching, chain, record: { ...revealedRun(core), reveal: undefined } };
  }

  it("count down to the entropy block, then to the read window's last block, at 0.25 s a block until measured", async () => {
    const { env, clocks, record } = await revealing(420n);
    const start = env.now();
    await continueRun(env, record).catch(() => {});
    expect(clocks.map(({ phase, until }) => [phase, until - start])).toEqual([
      ["draw", (401 - 420) * 250],
      ["reveal", (400 + 256 - 420) * 250],
    ]);
  });

  it("measure the time between blocks once they have watched them for 2 s", () => {
    expect(blockTimeOf(410n, { block: 400n, at: 3_000 }, { block: 390n, at: 0 })).toBe(3_000 + 10 * 300);
  });

  it("keep Arbitrum's time between blocks before that", () => {
    expect(blockTimeOf(410n, { block: 400n, at: 1_000 }, { block: 390n, at: 0 })).toBe(1_000 + 10 * 250);
  });
});

describe("a reveal mined after its window closed", () => {
  it("loses the run, and says it came too late", async () => {
    const { store } = await freshStore();
    const chain = { block: 420n, timestamp: 2_000 };
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 400n }], chain);
    const revealRun = Object.assign(
      async () => {
        chain.block = 700n;
        throw makeError("transaction execution reverted", "CALL_EXCEPTION", {
          action: "sendTransaction",
          data: null,
          reason: null,
          invocation: null,
          revert: null,
          transaction: { to: null, data: "" },
          receipt: { status: 0 } as never,
        });
      },
      { estimateGas: async () => 100_000n },
    );
    const env = { ...base, contracts: { ...base.contracts, challenge: { ...base.contracts.challenge, revealRun } } } as unknown as RunEnv;
    const record = { ...revealedRun(core), reveal: undefined };
    await expect(continueRun(env, record)).rejects.toThrow("Too late: run 1's reveal came after its window closed");
    expect((await store.get(record.key))?.forfeited).toBe(LAPSED);
  });
});
