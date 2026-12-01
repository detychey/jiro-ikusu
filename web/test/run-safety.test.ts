// Paid-run safety (plan M5.31): the run flow retries the reads an RPC fails, sends no prompt to a
// wallet on another network, finds a payment the wallet lost track of, forfeits the runs whose
// reveal lapsed unseen, and resumes a run bought before its season's end. A reveal or commit that
// the wallet's own node fails to send is prompted again; a payment is not (plan M5.37).

import { Interface, makeError } from "ethers";
import { describe, expect, it } from "vitest";
import { CHALLENGE_ABI } from "../src/chain/bindings/Challenge";
import type { AcceptingSeason } from "../src/chain/contracts";
import { ARBITRUM_SEPOLIA } from "../src/chain/networks";
import { REPROMPT_WAITS_MS, WalletSendFailure } from "../src/chain/retry";
import { WrongNetwork } from "../src/chain/wallet";
import { buyRun, continueRun, findLostRuns, LAPSED, lapsedNote, NO_PAYMENT, PURCHASE_CONFIRMATIONS, RETRYING, REVEAL_WINDOW_BLOCKS, runDeadline, type RunEnv, unfinishedRuns } from "../src/run/flow";
import { revealOf } from "../src/run/play";
import { type PendingPurchase, purchaseKey, type RunRecord, runKey } from "../src/run/store";
import { chainEnv, closedRun, freshStore, type OnchainRun, revealedRun, shippedLevels } from "./challenge";
import { loadEngine, sourceConstant } from "./drive";

const LEVELS = shippedLevels();
const core = await loadEngine();
const PLAYER = revealedRun(core).player;
const OTHER = "0x0000000000000000000000000000000000000003";
const CHALLENGE = revealedRun(core).challenge;
const CHALLENGE_INTERFACE = new Interface(CHALLENGE_ABI);
const RUN_FEE = 176_000_000_000_000n;

const timeout = () => makeError("request timeout", "TIMEOUT");
/** The prompt a test stops at: the run reached the wallet. */
const PROMPTED = new Error("the wallet's prompt");

/** A method of a contract stand-in: `send` as the call, with its gas estimate. */
function method(send: (...args: unknown[]) => Promise<unknown>) {
  return Object.assign(send, { estimateGas: async () => 100_000n });
}

/** `env` with the statuses it shows recorded in `statuses`, and its wallet's prompts stopped at
 *  PROMPTED, as if the player left them open. */
function watched(env: RunEnv) {
  const statuses: string[] = [];
  const prompts: string[] = [];
  const watchedEnv: RunEnv = {
    ...env,
    view: { ...env.view, status: (text) => statuses.push(text) },
    requireNetwork: async (action) => {
      prompts.push(action);
      throw PROMPTED;
    },
  };
  return { env: watchedEnv, statuses, prompts };
}

describe("a run's reveal window from its purchase", () => {
  it("is ArbBlockhashEntropy's REVEAL_DELAY and READ_WINDOW blocks (README §7.2)", () => {
    const entropy = "contracts/src/ArbBlockhashEntropy.sol";
    expect(REVEAL_WINDOW_BLOCKS).toBe(sourceConstant(entropy, "REVEAL_DELAY") + sourceConstant(entropy, "READ_WINDOW"));
  });
});

describe("a read the RPC fails during the entropy wait", () => {
  async function waiting(failures: number) {
    const { store } = await freshStore();
    const chain = { block: 420n, timestamp: 2_000 };
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 400n }], chain);
    let failed = 0;
    const arbSys = {
      arbBlockNumber: async () => {
        if (failed < failures) {
          failed += 1;
          throw timeout();
        }
        return chain.block;
      },
    };
    const challenge = { ...base.contracts.challenge, revealRun: method(async () => Promise.reject(new Error("no reveal is sent past the network check"))) };
    const watching = watched({ ...base, contracts: { ...base.contracts, arbSys, challenge } as unknown as RunEnv["contracts"] });
    return { ...watching, record: { ...revealedRun(core), reveal: undefined } };
  }

  it("is retried, and the reveal goes on to its prompt", async () => {
    const { env, record } = await waiting(3);
    await expect(continueRun(env, record)).rejects.toBe(PROMPTED);
  });

  it("shows that the network is not answering while it is retried", async () => {
    const { env, record, statuses } = await waiting(1);
    await continueRun(env, record).catch(() => {});
    expect(statuses).toContain(RETRYING);
  });

  it("fails plainly once the reveal window would have closed", async () => {
    const { env, record } = await waiting(Number.MAX_SAFE_INTEGER);
    await expect(continueRun(env, record)).rejects.toThrow(
      "The network did not answer, so run 1 is not revealed yet. Try again within the time shown.",
    );
  });

  it("is retried for the whole reveal window, at Arbitrum's 0.25 s a block", async () => {
    const { env, record } = await waiting(Number.MAX_SAFE_INTEGER);
    const start = env.now();
    await continueRun(env, record).catch(() => {});
    expect(env.now() - start).toBeGreaterThanOrEqual(REVEAL_WINDOW_BLOCKS * 250);
  });
});

describe("a wallet on another network", () => {
  /** An env whose wallet is on mainnet, and whose contract stand-ins count what they send. */
  async function offNetwork(runs: OnchainRun[], timestamp: number) {
    const { store } = await freshStore();
    const base = chainEnv(core, store, LEVELS, runs, { block: 420n, timestamp });
    const sent: string[] = [];
    const sends = (name: string) => method(async () => sent.push(name));
    const challenge = { ...base.contracts.challenge, startRun: sends("startRun"), revealRun: sends("revealRun"), commitRun: sends("commitRun") };
    const env: RunEnv = {
      ...base,
      contracts: { ...base.contracts, challenge } as unknown as RunEnv["contracts"],
      provider: { getBlock: async () => ({ timestamp }), getBlockNumber: async () => 7 } as unknown as RunEnv["provider"],
      requireNetwork: async (action) => Promise.reject(new WrongNetwork(ARBITRUM_SEPOLIA, 1, action)),
    };
    return { env, sent, store };
  }

  it("gets no reveal prompt, and is asked to switch to reveal the run", async () => {
    const { env, sent } = await offNetwork([{ player: PLAYER, target: 400n }], 2_000);
    await expect(continueRun(env, { ...revealedRun(core), reveal: undefined })).rejects.toThrow("Switch to Arbitrum Sepolia to reveal run 1.");
    expect(sent).toEqual([]);
  });

  it("gets no commit prompt, and is asked to switch to commit the run", async () => {
    const { env, sent } = await offNetwork([{ player: PLAYER, target: 1n, revealedAt: 1_000n }], 1_200);
    await expect(continueRun(env, closedRun(core, LEVELS))).rejects.toThrow("Switch to Arbitrum Sepolia to commit run 1.");
    expect(sent).toEqual([]);
  });

  it("gets no payment prompt, and no purchase is kept", async () => {
    const { env, sent, store } = await offNetwork([], 1_000);
    const season = acceptingSeasonOf(env);
    await expect(buyRun(withSeason(env, season), season, PLAYER)).rejects.toThrow("Switch to Arbitrum Sepolia to buy a run.");
    expect([sent, await store.purchasesOf(env.chainId, CHALLENGE, PLAYER)]).toEqual([[], []]);
  });
});

/** Season 1 accepting runs at RUN_FEE, as `env`'s Season stand-in answers. */
function acceptingSeasonOf(env: RunEnv): AcceptingSeason {
  const params = { rulesVersion: BigInt(core.rulesVersion), levelIds: env.levelIds, weightsBp: Array(16).fill(10_000n), commitSlack: 120n, runFee: RUN_FEE };
  return { number: 1n, runFee: RUN_FEE, end: 1_000_000n, params } as unknown as AcceptingSeason;
}

/** `env` whose Season stand-in has `season` accepting runs until its end. */
function withSeason(env: RunEnv, season: AcceptingSeason): RunEnv {
  const seasonContract = { currentSeason: async () => season.number, paramsOf: async () => season.params, endOf: async () => season.end };
  return { ...env, contracts: { ...env.contracts, season: seasonContract } as unknown as RunEnv["contracts"] };
}

/** A chain on which `send` answers startRun: its RunStarted logs are `started`, and each read of
 *  the latest block finds the chain `blocksPerRead` blocks on. */
async function purchaseEnv({ send, started = [], blocksPerRead = 8 }: { send: () => Promise<unknown>; started?: bigint[]; blocksPerRead?: number }) {
  const { store } = await freshStore();
  const base = chainEnv(core, store, LEVELS, started.map(() => ({ player: PLAYER, target: 1_000n })), { block: 420n, timestamp: 1_000 });
  let block = 100;
  const logs = started.map((runId) => ({
    ...CHALLENGE_INTERFACE.encodeEventLog("RunStarted", [runId, PLAYER, 1n, `0x${"00".repeat(32)}`]),
    transactionHash: `0x${runId.toString(16).padStart(64, "0")}`,
    index: 0,
  }));
  const getLogsCalls: unknown[] = [];
  const provider = {
    getBlock: async () => ({ timestamp: 1_000 }),
    getBlockNumber: async () => (block += blocksPerRead),
    getLogs: async (filter: unknown) => {
      getLogsCalls.push(filter);
      return logs;
    },
  };
  const challenge = { ...base.contracts.challenge, interface: CHALLENGE_INTERFACE, startRun: method(send) };
  const env: RunEnv = { ...base, contracts: { ...base.contracts, challenge } as unknown as RunEnv["contracts"], provider: provider as unknown as RunEnv["provider"] };
  const season = acceptingSeasonOf(env);
  const statuses: string[] = [];
  return { env: withSeason({ ...env, view: { ...env.view, status: (text) => statuses.push(text) } }, season), season, store, statuses, getLogsCalls };
}

const walletTimeout = () => makeError("could not coalesce error", "UNKNOWN_ERROR", { error: { code: -32603, message: "Request timeout on the free plan" } });

describe("a payment whose prompt fails after the wallet sent it", () => {
  it("is found onchain, and its run is the player's to play", async () => {
    const { env, season } = await purchaseEnv({ send: () => Promise.reject(walletTimeout()), started: [1n] });
    expect((await buyRun(env, season, PLAYER)).runId).toBe("1");
  });

  it("says that the payment was found", async () => {
    const { env, season, statuses } = await purchaseEnv({ send: () => Promise.reject(walletTimeout()), started: [1n] });
    await buyRun(env, season, PLAYER);
    expect(statuses.slice(-2)).toEqual(["Checking whether your payment went through…", "Payment found: run 1 is yours."]);
  });

  it("stores the run found, and forgets the purchase", async () => {
    const { env, season, store } = await purchaseEnv({ send: () => Promise.reject(walletTimeout()), started: [1n] });
    await buyRun(env, season, PLAYER);
    const kept = [await store.get(runKey(env.chainId, CHALLENGE, 1n)), await store.purchasesOf(env.chainId, CHALLENGE, PLAYER)];
    expect(kept.map((value) => (Array.isArray(value) ? value.length : value?.runId))).toEqual(["1", 0]);
  });
});

describe("a payment that never reached the chain", () => {
  it("is said to have paid nothing once PURCHASE_CONFIRMATIONS blocks have passed", async () => {
    const { env, season } = await purchaseEnv({ send: () => Promise.reject(walletTimeout()) });
    await expect(buyRun(env, season, PLAYER)).rejects.toThrow(NO_PAYMENT);
  });

  it("is looked for in the blocks since the prompt until then", async () => {
    const { env, season, getLogsCalls } = await purchaseEnv({ send: () => Promise.reject(walletTimeout()), blocksPerRead: 8 });
    await buyRun(env, season, PLAYER).catch(() => {});
    expect(getLogsCalls.length).toBe(PURCHASE_CONFIRMATIONS / 8 + 1);
  });

  it("leaves no purchase to check again", async () => {
    const { env, season, store } = await purchaseEnv({ send: () => Promise.reject(walletTimeout()) });
    await buyRun(env, season, PLAYER).catch(() => {});
    expect(await store.purchasesOf(env.chainId, CHALLENGE, PLAYER)).toEqual([]);
  });
});

describe("a payment the player rejects in the wallet", () => {
  const rejection = () => makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" });

  it("paid nothing, as the page says at once", async () => {
    const { env, season, getLogsCalls } = await purchaseEnv({ send: () => Promise.reject(rejection()) });
    await expect(buyRun(env, season, PLAYER)).rejects.toThrow("You rejected the payment in your wallet: nothing was paid.");
    expect(getLogsCalls).toEqual([]);
  });

  it("leaves no purchase to check again", async () => {
    const { env, season, store } = await purchaseEnv({ send: () => Promise.reject(rejection()) });
    await buyRun(env, season, PLAYER).catch(() => {});
    expect(await store.purchasesOf(env.chainId, CHALLENGE, PLAYER)).toEqual([]);
  });
});

describe("a purchase the contract refuses before any prompt", () => {
  it("paid nothing, and stores no purchase", async () => {
    const { env, season, store } = await purchaseEnv({ send: async () => {} });
    const revert = makeError("execution reverted", "CALL_EXCEPTION", {
      action: "estimateGas",
      data: CHALLENGE_INTERFACE.encodeErrorResult("NotPlayer", [1n, PLAYER]),
      reason: null,
      transaction: { to: null, data: "0x" },
      invocation: null,
      revert: null,
    });
    const startRun = Object.assign(async () => {}, { estimateGas: async () => Promise.reject(revert) });
    const refusing = { ...env, contracts: { ...env.contracts, challenge: { ...env.contracts.challenge, startRun } } as unknown as RunEnv["contracts"] };
    await expect(buyRun(refusing, season, PLAYER)).rejects.toThrow("The contract refused the purchase: nothing was paid.");
    expect(await store.purchasesOf(env.chainId, CHALLENGE, PLAYER)).toEqual([]);
  });
});

describe("a pending purchase found on Connect", () => {
  function pending(fromBlock: number): PendingPurchase {
    return { key: purchaseKey(31337, CHALLENGE, PLAYER, 5), chainId: 31337, challenge: CHALLENGE, player: PLAYER, season: "1", fee: String(RUN_FEE), fromBlock, at: 5 };
  }

  it("whose run the chain holds is said to be found", async () => {
    const { env, store } = await purchaseEnv({ send: async () => {}, started: [1n] });
    await store.putPurchase(pending(100));
    expect(await findLostRuns(env, PLAYER)).toEqual(["Payment found: run 1 is yours."]);
  });

  it("whose run the chain does not hold is said to have paid nothing", async () => {
    const { env, store } = await purchaseEnv({ send: async () => {} });
    await store.putPurchase(pending(100));
    expect(await findLostRuns(env, PLAYER)).toEqual([NO_PAYMENT]);
  });
});

describe("the player's runs whose reveal lapsed unseen, on Connect", () => {
  /** The chain of `runs`, run 1 first, at MockArbSys block 2,000, long past their read windows. */
  async function lapsedEnv(runs: OnchainRun[]) {
    const { store } = await freshStore();
    return { env: chainEnv(core, store, LEVELS, runs, { block: 2_000n, timestamp: 9_000 }), store };
  }

  it("are stored, forfeited", async () => {
    const { env, store } = await lapsedEnv([{ player: PLAYER, target: 10n }]);
    await findLostRuns(env, PLAYER);
    expect((await store.get(runKey(31337, CHALLENGE, 1n)))?.forfeited).toBe(LAPSED);
  });

  it("are told plainly", async () => {
    const { env } = await lapsedEnv([{ player: PLAYER, target: 10n }, { player: OTHER, target: 20n }, { player: PLAYER, target: 30n }]);
    expect(await findLostRuns(env, PLAYER)).toEqual(["Runs 1 and 3 were bought but not revealed within about a minute: they are lost, and their fees stay in the season's pot."]);
  });

  it("are the season's only: the scan stops at a run of an earlier season", async () => {
    const { env, store } = await lapsedEnv([{ player: PLAYER, target: 10n, season: 1n }, { player: PLAYER, target: 20n, season: 2n }]);
    await findLostRuns(env, PLAYER);
    expect([await store.get(runKey(31337, CHALLENGE, 1n)), (await store.get(runKey(31337, CHALLENGE, 2n)))?.runId]).toEqual([undefined, "2"]);
  });

  it("leave a revealed run alone", async () => {
    const { env } = await lapsedEnv([{ player: PLAYER, target: 10n, revealedAt: 1_000n }]);
    expect(await findLostRuns(env, PLAYER)).toEqual([]);
  });
});

describe("the note on lapsed runs", () => {
  const runs = (...ids: string[]) => ids.map((runId) => ({ runId }) as RunRecord);

  it("names one run", () => {
    expect(lapsedNote(runs("7"))).toBe("Run 7 was bought but not revealed within about a minute: it is lost, and its fee stays in the season's pot.");
  });

  it("names several, oldest first", () => {
    expect(lapsedNote(runs("9", "8", "3"))).toBe("Runs 3, 8 and 9 were bought but not revealed within about a minute: they are lost, and their fees stay in the season's pot.");
  });
});

describe("a run bought before its season's end, reloaded after it", () => {
  /** The chain after season 1's end, at 1,500 s, with the run revealed at 1,000 s and reloaded in
   *  its second level: commitRun still accepts it until 1,000 + 1,080 + 120 s (README §7.2). */
  async function afterTheEnd() {
    const { store } = await freshStore();
    const closed = closedRun(core, LEVELS);
    await store.put({ ...closed, journals: closed.journals.slice(0, 1), live: { levelIndex: 1, events: [], ticks: 40 } });
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 1n, revealedAt: 1_000n }], { block: 2_000n, timestamp: 1_900 });
    const ended = { currentSeason: async () => 1n, endOf: async () => 1_500n, paramsOf: base.contracts.season.paramsOf };
    const challenge = { ...base.contracts.challenge, commitRun: method(async () => Promise.reject(new Error("no commit is sent past the network check"))) };
    return watched({ ...base, contracts: { ...base.contracts, season: ended, challenge } as unknown as RunEnv["contracts"] });
  }

  it("is resumed", async () => {
    const { env } = await afterTheEnd();
    expect((await unfinishedRuns(env, PLAYER)).map(({ runId }) => runId)).toEqual(["1"]);
  });

  it("plays its levels left, then goes on to its commit", async () => {
    const { env, prompts } = await afterTheEnd();
    const [record] = await unfinishedRuns(env, PLAYER);
    if (record === undefined) throw new Error("no run resumed");
    await expect(continueRun(env, record)).rejects.toBe(PROMPTED);
    expect(prompts).toEqual(["commit run 1"]);
  });
});

/** What the wallet throws when its own node fails to send (plan M5.37). */
const walletNodeFailure = () => new WalletSendFailure(makeError("could not coalesce error", "UNKNOWN_ERROR", { error: { code: -32603, message: "Internal JSON-RPC error." } }));
/** The first frame of level 1: the run was revealed and plays. */
const PLAYING = new Error("level 1 plays");

describe("a reveal that the wallet's node fails to send", () => {
  /** A run waiting for its reveal whose wallet runs `send` at each reveal prompt; `run` is the
   *  run onchain, which `send` may reveal. */
  async function revealing(send: (run: OnchainRun) => void) {
    const { store } = await freshStore();
    const run: OnchainRun = { player: PLAYER, target: 400n };
    const base = chainEnv(core, store, LEVELS, [run], { block: 420n, timestamp: 2_000 });
    let prompts = 0;
    const revealRun = method(async () => {
      prompts += 1;
      send(run);
    });
    const challenge = { ...base.contracts.challenge, revealRun };
    const statuses: string[] = [];
    const env: RunEnv = {
      ...base,
      contracts: { ...base.contracts, challenge } as unknown as RunEnv["contracts"],
      view: { ...base.view, status: (text) => statuses.push(text) },
      frame: async () => Promise.reject(PLAYING),
    };
    return { env, record: { ...revealedRun(core), reveal: undefined }, statuses, prompts: () => prompts };
  }

  it("is prompted again by itself, until the re-prompts run out", async () => {
    const { env, record, prompts } = await revealing(() => {
      throw walletNodeFailure();
    });
    await continueRun(env, record).catch(() => {});
    expect(prompts()).toBe(1 + REPROMPT_WAITS_MS.length);
  });

  it("says that it asks the wallet again", async () => {
    const { env, record, statuses } = await revealing(() => {
      throw walletNodeFailure();
    });
    await continueRun(env, record).catch(() => {});
    expect(statuses).toContain("Your wallet could not send the reveal (its network did not answer). Asking your wallet again…");
  });

  it("then fails with the RPC to set in the wallet", async () => {
    const { env, record } = await revealing(() => {
      throw walletNodeFailure();
    });
    await expect(continueRun(env, record)).rejects.toThrow(
      "Your wallet's network kept failing to send the reveal. In your wallet, set Jiro-ikusu local chain's RPC to http://127.0.0.1:8545, then try again within the time shown.",
    );
  });

  it("that landed after all plays the run without another prompt", async () => {
    const { env, record, prompts } = await revealing((run) => {
      run.revealedAt = 1_000n;
      throw walletNodeFailure();
    });
    await expect(continueRun(env, record)).rejects.toBe(PLAYING);
    expect(prompts()).toBe(1);
  });
});

describe("a commit that the wallet's node fails to send", () => {
  /** A closed run whose on-time deadline is `secondsLeft` s away on the page's clock, and whose
   *  wallet's node fails every commit. */
  async function committing(secondsLeft: number) {
    const { store } = await freshStore();
    const base = chainEnv(core, store, LEVELS, [{ player: PLAYER, target: 1n, revealedAt: 1_000n }], { block: 420n, timestamp: 1_100 });
    let prompts = 0;
    const commitRun = method(async () => {
      prompts += 1;
      throw walletNodeFailure();
    });
    const env: RunEnv = { ...base, contracts: { ...base.contracts, challenge: { ...base.contracts.challenge, commitRun } } as unknown as RunEnv["contracts"] };
    // The page's clock is set against the chain's so that the run is on time until `secondsLeft` s from now.
    const closed = closedRun(core, LEVELS);
    const onTimeUntil = Number(runDeadline(core, closed, LEVELS) + 1n) * 1_000;
    const record = { ...closed, reveal: { ...revealOf(closed), chainOffsetMs: onTimeUntil - env.now() - secondsLeft * 1_000 } };
    return { env, record, prompts: () => prompts };
  }

  it("is prompted again by itself while the run is on time", async () => {
    const { env, record, prompts } = await committing(100);
    await continueRun(env, record).catch(() => {});
    expect(prompts()).toBe(1 + REPROMPT_WAITS_MS.length);
  });

  it("is not prompted again past the run's on-time deadline", async () => {
    const { env, record, prompts } = await committing(3);
    await continueRun(env, record).catch(() => {});
    expect(prompts()).toBe(2);
  });

  it("then fails with the RPC to set in the wallet", async () => {
    const { env, record } = await committing(100);
    await expect(continueRun(env, record)).rejects.toThrow(/^Your wallet's network kept failing to send the commit\. In your wallet, set /);
  });
});

describe("a payment that the wallet's node failed to send", () => {
  it("is not prompted again", async () => {
    let prompts = 0;
    const { env, season } = await purchaseEnv({
      send: async () => {
        prompts += 1;
        throw walletNodeFailure();
      },
    });
    await buyRun(env, season, PLAYER).catch(() => {});
    expect(prompts).toBe(1);
  });

  it("is looked for onchain, then said to have paid nothing, with the RPC to set in the wallet", async () => {
    const { env, season } = await purchaseEnv({ send: () => Promise.reject(walletNodeFailure()) });
    await expect(buyRun(env, season, PLAYER)).rejects.toThrow(
      "Your wallet's network failed to send the payment: nothing was paid. In your wallet, set Jiro-ikusu local chain's RPC to http://127.0.0.1:8545, then buy again.",
    );
  });

  it("whose run the chain holds is the player's to play", async () => {
    const { env, season } = await purchaseEnv({ send: () => Promise.reject(walletNodeFailure()), started: [1n] });
    expect((await buyRun(env, season, PLAYER)).runId).toBe("1");
  });
});
