// A Challenge run from purchase to commit (README §7.2): the season check before startRun, the
// wait for the entropy block and the reveal, the six levels, and one commitRun with the six
// journals. Every step is written to the run store first, so a reload continues the run from the
// step it reached, reading the chain for a transaction whose receipt the page did not see; a run
// whose startRun receipt the page did not see is found onchain. Each step retries its reads and
// gas estimates through the RPC's failures until its deadline, checks the wallet's network just
// before its prompt, and fails with a plain message (plan M5.31). The page is told the run clock
// of each step, counts down before level 1, and asks before committing a run already late (plan
// M5.32). A reveal or a commit that the wallet's own node failed to send is prompted again while
// the step's time remains, unless the chain shows it landed after all (plan M5.37).

import type { Provider } from "ethers";
import type { SeasonParams } from "../chain/bindings/Season";
import {
  type AcceptingSeason,
  commitRun,
  type Contracts,
  entropyState,
  newestSeason,
  type Read,
  revealRun,
  startRun,
  TransactionUnseen,
} from "../chain/contracts";
import { eventLogs } from "../chain/logs";
import { readWithRetry, sendWithReprompts, wrapsRpcFailure, wrapsWalletSendFailure } from "../chain/retry";
import { formatEth } from "../chain/wallet";
import { type Core, fromHex, hex, RUN_LEVELS } from "../core";
import { causesOf } from "../errors";
import { deadlineOf, latestCommitOf, MAX_PLAY_SECONDS } from "./deadline";
import {
  commitTooLate,
  isRefusal,
  isRejection,
  revealTooLate,
  RunFailure,
  stepFailure,
  unsentPurchaseFailure,
  walletResendText,
  type WalletRpc,
  walletUnsentPaymentText,
} from "./failure";
import { closedTicksOf, type PlayEnv, playLevels, type PlayView, revealOf, runLevels } from "./play";
import { checkSeason, noSeasonText } from "./season";
import { type PendingPurchase, purchaseKey, type RunRecord, runKey } from "./store";
import { durationText } from "./text";

export const REVEAL_POLL_MS = 1_000;
/** How long a step retries its reads when nothing onchain bounds it: up to a purchase's prompt,
 *  while the page looks for a payment, and while it scans the player's runs (plan M5.31). */
export const READ_RETRY_MS = 60_000;
/** Arbitrum's time between blocks (README §7.2), until the page has measured it. */
const BLOCK_MS = 250;
/** How long the blocks are watched before their measured time replaces BLOCK_MS. */
const BLOCK_TIME_SAMPLE_MS = 2_000;
/** The "Get ready" countdown before level 1, which uses 3 s of the commit slack (plan M5.32). */
export const GET_READY_MS = 3_000;
/** A run's reveal window from its purchase, in blocks: its entropy block comes 40 blocks after the
 *  purchase, and its hash stays readable for 256 more (README §7.2). */
export const REVEAL_WINDOW_BLOCKS = 40 + 256;
/** The blocks after a failed payment within which its RunStarted would appear (plan M5.31). */
export const PURCHASE_CONFIRMATIONS = 64;
/** The runs that the scan for lapsed runs reads at once, in one batch of the RPC. */
const RUNS_PER_READ = 20;
/** What a step shows while it retries a read (plan M5.31). */
export const RETRYING = "The network is not answering, retrying…";
/** Why a run whose reveal lapsed is lost (README §7.2). */
export const LAPSED = "its reveal came too late, after about a minute";
/** Why a run past commitRun's bound is lost (README §7.2). */
const COMMIT_CLOSED = "it was not committed within 20 minutes of its reveal, the last moment any run can commit";
export const NO_PAYMENT = "No payment found: nothing was paid.";
const CANNOT_CHECK = "The network is not answering, so the page cannot check your payment yet. Connect again to check it.";

/** A step's deadline that the page counts down, on the page's clock in milliseconds (plan M5.32):
 *  `draw`, when the run's entropy block should exist; `reveal`, when its read window closes;
 *  `play`, when the run, closed now, would stop being on time (the page's, from its margin); and
 *  `commit`, when the run stops being on time. */
export interface RunClock {
  phase: "draw" | "reveal" | "play" | "commit";
  until: number;
}

export interface RunView extends PlayView {
  status(text: string): void;
  /** The run clock of the step under way, or undefined once no step is timed. */
  clock(clock: RunClock | undefined): void;
  /** Level 1 starts in `secondsLeft` whole seconds. */
  getReady(secondsLeft: number): void;
  /** Whether to commit run `runId`, which is late, anyway, publishing games that earn no ticket. */
  commitLate(runId: string): Promise<boolean>;
}

export interface RunEnv extends PlayEnv {
  contracts: Contracts;
  /** The page's RPC, which every read goes through. */
  provider: Provider;
  /** The blocks one eth_getLogs call to `provider` may span (logChunkBlocksOf). */
  logChunkBlocks: number;
  chainId: number;
  /** The ids of the 16 shipped levels, in draw-slot order. */
  levelIds: readonly string[];
  view: RunView;
  /** Throws WrongNetwork unless the wallet is on the page's network, which `action` needs: just
   *  before each prompt (plan M5.31). */
  requireNetwork(action: string): Promise<void>;
  /** The RPC to set in the wallet when its own node keeps failing to send (plan M5.37). */
  walletRpc: WalletRpc;
}

/** The season accepting runs is not the one the player was shown. */
export class SeasonChanged extends Error {
  constructor(shown: AcceptingSeason, accepting: AcceptingSeason) {
    super(
      `The season changed: season ${accepting.number} accepts runs now, at ${formatEth(accepting.runFee)} a run, and the page showed season ${shown.number} at ${formatEth(shown.runFee)}. Nothing was paid: check the season shown, and buy again.`,
    );
  }
}

/** What the page says of a run that can never be committed. */
export function lostText(runId: string, reason: string): string {
  return `Run ${runId} is lost: ${reason}. Its fee stays in the season's pot.`;
}

/** A read through readWithRetry until `deadline` on the page's clock, showing RETRYING meanwhile. */
function readingUntil(env: RunEnv, deadline: number): Read {
  return (read) => readWithRetry(read, deadline, () => env.view.status(RETRYING), env);
}

function recordOf(env: RunEnv, challenge: string, runId: bigint, season: bigint, params: SeasonParams, player: string): RunRecord {
  return {
    key: runKey(env.chainId, challenge, runId),
    chainId: env.chainId,
    challenge,
    player,
    runId: String(runId),
    season: String(season),
    commitSlack: Number(params.commitSlack),
    weightsBp: params.weightsBp.map(Number),
    journals: [],
  };
}

/**
 * Buys a run in `shown`, the season the player was shown, which must pass the season check and
 * still be the season accepting runs, at the same fee. The purchase is stored just before the
 * wallet's prompt, with its transaction once the page's RPC shows it; if the prompt or what follows
 * fails, but for the player's rejection, the page looks onchain for the run it may have paid for
 * (plan M5.31).
 */
export async function buyRun(env: RunEnv, shown: AcceptingSeason, player: string): Promise<RunRecord> {
  checkSeason(env.core.rulesVersion, env.levelIds, shown.params);
  const { contracts, provider, store, view } = env;
  const read = readingUntil(env, env.now() + READ_RETRY_MS);
  const prompted: { purchase?: PendingPurchase } = {};
  try {
    const newest = await read(() => newestSeason(contracts.season, provider));
    if (newest === undefined || !newest.accepting) throw new RunFailure(noSeasonText(newest));
    if (newest.number !== shown.number || newest.runFee !== shown.runFee) throw new SeasonChanged(shown, newest);
    view.status(`Step 1 of 3 · Buying a run in season ${shown.number}…`);
    const challenge = await contracts.challenge.getAddress();
    const { runId } = await startRun(contracts, shown, {
      read,
      beforePrompt: async () => {
        await env.requireNetwork("buy a run");
        prompted.purchase = await storedPurchase(env, challenge, player, shown, read);
        view.status("Step 1 of 3 · Confirm the payment in your wallet…");
      },
      onSent: async (hash) => {
        if (prompted.purchase === undefined) return;
        prompted.purchase = { ...prompted.purchase, hash };
        await store.putPurchase(prompted.purchase);
      },
    });
    const record = recordOf(env, challenge, runId, shown.number, shown.params, player);
    await store.put(record);
    if (prompted.purchase !== undefined) await store.deletePurchase(prompted.purchase.key);
    view.status(`Run ${runId} bought.`);
    return record;
  } catch (error) {
    if (prompted.purchase === undefined) throw unsentPurchaseFailure(error);
    return recoverPurchase(env, prompted.purchase, error);
  }
}

/** The purchase about to be prompted, stored with the latest block, which its run's RunStarted
 *  will follow. */
async function storedPurchase(env: RunEnv, challenge: string, player: string, shown: AcceptingSeason, read: Read): Promise<PendingPurchase> {
  const at = env.now();
  const purchase: PendingPurchase = {
    key: purchaseKey(env.chainId, challenge, player, at),
    chainId: env.chainId,
    challenge,
    player,
    season: String(shown.number),
    fee: String(shown.runFee),
    fromBlock: await read(() => env.provider.getBlockNumber()),
    at,
  };
  await env.store.putPurchase(purchase);
  return purchase;
}

/** The run that `purchase` paid for, after its prompt or what followed failed with `failure`; or
 *  the reason nothing was paid (plan M5.31). */
async function recoverPurchase(env: RunEnv, purchase: PendingPurchase, failure: unknown): Promise<RunRecord> {
  if (isRejection(failure)) {
    await env.store.deletePurchase(purchase.key);
    throw new RunFailure("You rejected the payment in your wallet: nothing was paid.", failure);
  }
  const unseen = causesOf(failure).find((cause) => cause instanceof TransactionUnseen);
  const checked = unseen instanceof TransactionUnseen ? { ...purchase, hash: unseen.hash } : purchase;
  if (checked !== purchase) await env.store.putPurchase(checked);
  env.view.status("Checking whether your payment went through…");
  const run = await paidRun(env, checked);
  if (run === undefined) throw new RunFailure(wrapsWalletSendFailure(failure) ? walletUnsentPaymentText(env.walletRpc) : NO_PAYMENT, failure);
  env.view.status(paymentFound(run));
  return run;
}

export function paymentFound(run: Pick<RunRecord, "runId">): string {
  return `Payment found: run ${run.runId} is yours.`;
}

/**
 * The run that `purchase` paid for: the player's run that RunStarted names in the purchase's
 * season from the block it was sent after, in the purchase's own transaction once its hash is
 * known. It is the stored run, or else, when it is not revealed yet, a run stored now for the page
 * to play. Undefined, when nothing was paid, once PURCHASE_CONFIRMATIONS blocks have passed without
 * it. Either way the purchase is then forgotten; it is kept when the network does not answer, for
 * the next Connect to check (plan M5.31).
 */
async function paidRun(env: RunEnv, purchase: PendingPurchase): Promise<RunRecord | undefined> {
  const { contracts, provider, store } = env;
  const deadline = env.now() + READ_RETRY_MS;
  const read = readingUntil(env, deadline);
  const season = BigInt(purchase.season);
  try {
    let lastBlock: number | undefined;
    for (;;) {
      const latest = await read(() => provider.getBlockNumber());
      lastBlock ??= latest + PURCHASE_CONFIRMATIONS;
      const started = await read(() => eventLogs(provider, contracts.challenge, "RunStarted", [null, purchase.player, season], purchase.fromBlock, latest, env.logChunkBlocks));
      for (const { event, log } of started) {
        if (purchase.hash !== undefined && log.transactionHash !== purchase.hash) continue;
        const run = await storedOrAdopted(env, purchase, BigInt(event.args.runId), read);
        if (run === undefined) continue;
        await store.deletePurchase(purchase.key);
        return run;
      }
      if (latest >= lastBlock) {
        await store.deletePurchase(purchase.key);
        return undefined;
      }
      if (env.now() >= deadline) throw new RunFailure(CANNOT_CHECK);
      await env.sleep(REVEAL_POLL_MS);
    }
  } catch (error) {
    throw wrapsRpcFailure(error) ? new RunFailure(CANNOT_CHECK, error) : error;
  }
}

/** Run `runId` of `purchase`'s player as the store holds it, or else stored now, unless it was
 *  revealed elsewhere, as another browser may have. */
async function storedOrAdopted(env: RunEnv, purchase: PendingPurchase, runId: bigint, read: Read): Promise<RunRecord | undefined> {
  const stored = await env.store.get(runKey(env.chainId, purchase.challenge, runId));
  if (stored !== undefined) return stored;
  if ((await read(() => env.contracts.challenge.runs(runId))).revealedAt !== 0n) return undefined;
  const season = BigInt(purchase.season);
  const record = recordOf(env, purchase.challenge, runId, season, await read(() => env.contracts.season.paramsOf(season)), purchase.player);
  await env.store.put(record);
  return record;
}

/** Takes a stored run from the step it reached to its commit, unless it is forfeited. */
export async function continueRun(env: RunEnv, record: RunRecord): Promise<RunRecord> {
  if (record.commit !== undefined || record.forfeited !== undefined) return record;
  if (record.reveal === undefined) {
    await plainly(env, reveal(env, record), "reveal", record);
    if (record.forfeited !== undefined) return record;
    await plainly(env, storeReveal(env, record), "commit", record);
  }
  if (await plainly(env, forfeitIfCommitClosed(env, record), "commit", record)) return record;
  if (record.journals.length < RUN_LEVELS) {
    if (record.journals.length === 0 && record.live === undefined) await getReady(env);
    await playLevels(env, record);
  }
  if (await plainly(env, forfeitIfCommitClosed(env, record), "commit", record)) return record;
  return plainly(env, commit(env, record), "commit", record);
}

/** The "Get ready" countdown before level 1, a second at a time (plan M5.32, decision 11). */
async function getReady(env: RunEnv): Promise<void> {
  for (let left = GET_READY_MS; left > 0; left -= 1_000) {
    env.view.getReady(left / 1_000);
    await env.sleep(1_000);
  }
}

/** Stores `record` as lost for `reason`, and says so. */
async function forfeit(env: RunEnv, record: RunRecord, reason: string): Promise<void> {
  record.forfeited = reason;
  await env.store.put(record);
  env.view.clock(undefined);
  env.view.status(lostText(record.runId, reason));
}

/** `work`'s result, or its failure said plainly as one of `step` of `record`'s run. */
async function plainly<T>(env: RunEnv, work: Promise<T>, step: "reveal" | "commit", record: RunRecord): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw stepFailure(error, step, record.runId, env.walletRpc);
  }
}

/** block.timestamp of the latest block, in seconds. */
async function chainTime(provider: Provider): Promise<number> {
  const latest = await provider.getBlock("latest");
  if (latest === null) throw new Error("the node returned no latest block");
  return latest.timestamp;
}

/** The page's clock when commitRun's bound passes, by the chain's clock as the reveal measured it. */
function commitBoundMs(record: RunRecord): number {
  const { revealedAt, chainOffsetMs } = revealOf(record);
  return Number(latestCommitOf(BigInt(revealedAt), BigInt(record.commitSlack))) * 1000 - chainOffsetMs;
}

/** Marks the run forfeited once commitRun would refuse it (README §7.2), as after a long reload.
 *  The chain's latest block decides: the page's clock may have moved since the reveal. */
async function forfeitIfCommitClosed(env: RunEnv, record: RunRecord): Promise<boolean> {
  const bound = latestCommitOf(BigInt(revealOf(record).revealedAt), BigInt(record.commitSlack));
  const read = readingUntil(env, commitBoundMs(record));
  if (BigInt(await read(() => chainTime(env.provider))) <= bound) return false;
  await forfeit(env, record, COMMIT_CLOSED);
  return true;
}

/** The latest block, as MockArbSys or ArbSys numbers it, at the page's time. */
interface BlockAt {
  block: bigint;
  at: number;
}

async function blockAt(env: RunEnv, read: Read): Promise<BlockAt> {
  const block = await read(() => env.contracts.arbSys.arbBlockNumber());
  return { block, at: env.now() };
}

/** The page's time, in milliseconds, at which block `block` should come, from the latest block
 *  `now` and the time between blocks measured since `since`, or else Arbitrum's. */
export function blockTimeOf(block: bigint, now: BlockAt, since: BlockAt): number {
  const measured = now.block > since.block && now.at - since.at >= BLOCK_TIME_SAMPLE_MS;
  const blockMs = measured ? (now.at - since.at) / Number(now.block - since.block) : BLOCK_MS;
  return now.at + Number(block - now.block) * blockMs;
}

/** Polls the entropy source until the run's entropy block exists, then reveals the run at once,
 *  unless it is revealed already or its reveal lapsed. Its reads are retried until its reveal
 *  window would have closed had it been bought now, and the wallet is asked again while the window
 *  is open (plan M5.37). The run clock counts down to the entropy block, then to the window's close
 *  (plan M5.32). */
async function reveal(env: RunEnv, record: RunRecord): Promise<void> {
  const { contracts, view } = env;
  const runId = BigInt(record.runId);
  const read = readingUntil(env, env.now() + REVEAL_WINDOW_BLOCKS * BLOCK_MS);
  if ((await read(() => contracts.challenge.runs(runId))).revealedAt !== 0n) return;
  const [owner, entropyId] = await Promise.all([contracts.challenge.getAddress(), read(() => contracts.challenge.entropyIdOf(runId))]);
  const [target, readWindow, first] = await Promise.all([
    read(() => contracts.entropy.targetBlock(owner, entropyId)),
    read(() => contracts.entropy.READ_WINDOW()),
    blockAt(env, read),
  ]);
  view.clock({ phase: "draw", until: blockTimeOf(target + 1n, first, first) });
  for (let state = await read(() => entropyState(contracts, runId)); state !== "revealable"; state = await read(() => entropyState(contracts, runId))) {
    if (state === "lapsed") return forfeit(env, record, LAPSED);
    view.status("Waiting for the draw (10–20 s)…");
    await env.sleep(REVEAL_POLL_MS);
  }
  const windowCloses = blockTimeOf(target + readWindow, await blockAt(env, read), first);
  view.clock({ phase: "reveal", until: windowCloses });
  view.status("Step 2 of 3 · Preparing the reveal…");
  try {
    await sendWithReprompts(
      () =>
        revealRun(contracts, runId, {
          read,
          beforePrompt: async () => {
            await env.requireNetwork(`reveal run ${runId}`);
            view.status("Step 2 of 3 · Confirm the reveal (gas only). It draws your six levels and starts the run's clock.");
          },
        }),
      async () => (await read(() => contracts.challenge.runs(runId))).revealedAt !== 0n,
      windowCloses,
      () => view.status(walletResendText("reveal")),
      env,
    );
  } catch (error) {
    // A reveal that reached the chain after the window closed reverts with no reason on its receipt.
    if (isRefusal(error) && (await read(() => entropyState(contracts, runId))) === "lapsed") {
      await forfeit(env, record, LAPSED);
      throw new RunFailure(revealTooLate(record.runId), error);
    }
    throw error;
  }
}

/** Stores what the reveal gave the run, and the chain's clock against the page's. The run being
 *  revealed, its reads may take until commitRun's bound. */
async function storeReveal(env: RunEnv, record: RunRecord): Promise<void> {
  const runId = BigInt(record.runId);
  const read = readingUntil(env, env.now() + (Number(MAX_PLAY_SECONDS) + record.commitSlack) * 1000);
  const [onchain, latest] = await Promise.all([read(() => env.contracts.challenge.runs(runId)), read(() => chainTime(env.provider))]);
  record.reveal = {
    runNonce: onchain.runNonce,
    revealedAt: Number(onchain.revealedAt),
    chainOffsetMs: latest * 1000 - env.now(),
    drawSlots: env.core.draw(fromHex(onchain.runNonce)),
  };
  await env.store.put(record);
}

/** The deadline of a run with six journals (README §7.2). */
export function runDeadline(core: Core, record: RunRecord, levels: readonly Uint8Array[]): bigint {
  const ticksUsed = closedTicksOf(core, record, runLevels(record, levels));
  return deadlineOf(BigInt(revealOf(record).revealedAt), ticksUsed, BigInt(record.commitSlack));
}

/** One commitRun with the six journals; the commitment onchain must be the core's of them. A
 *  commit of other journals, by another tab or browser, leaves the run forfeited here. The wallet
 *  is asked again until the run's on-time deadline, or commitRun's bound for a run already late
 *  (plan M5.37). */
async function commit(env: RunEnv, record: RunRecord): Promise<RunRecord> {
  const { contracts, core, view } = env;
  const runId = BigInt(record.runId);
  const deadline = runDeadline(core, record, env.levels);
  const { chainOffsetMs } = revealOf(record);
  const bound = commitBoundMs(record);
  const read = readingUntil(env, bound);
  const late = () => BigInt(Math.floor((env.now() + chainOffsetMs) / 1000)) > deadline;
  // On time while block.timestamp ≤ deadline: until the second after it begins.
  const onTimeUntil = Number(deadline + 1n) * 1000 - chainOffsetMs;
  view.clock({ phase: "commit", until: onTimeUntil });
  view.status("Step 3 of 3 · Preparing the commit…");
  let transaction: string | undefined;
  if ((await read(() => contracts.challenge.runs(runId))).committedAt === 0n) {
    if (late() && !(await view.commitLate(record.runId))) {
      view.clock(undefined);
      view.status(`Run ${runId} is not committed: it is late, so its games earn a ticket of 0 either way.`);
      return record;
    }
    try {
      const committed = await sendWithReprompts(
        () =>
          commitRun(contracts, runId, record.journals, {
            read,
            beforePrompt: async () => {
              await env.requireNetwork(`commit run ${runId}`);
              view.status("Step 3 of 3 · Confirm the commit. It publishes your six games.");
            },
          }),
        async () => (await read(() => contracts.challenge.runs(runId))).committedAt !== 0n,
        late() ? bound : Math.min(onTimeUntil, bound),
        () => view.status(walletResendText("commit")),
        env,
      );
      transaction = committed?.transaction;
    } catch (error) {
      // A commit that reached the chain past commitRun's bound reverts with no reason on its receipt.
      if (isRefusal(error) && BigInt(await read(() => chainTime(env.provider))) > latestCommitOf(BigInt(revealOf(record).revealedAt), BigInt(record.commitSlack))) {
        await forfeit(env, record, COMMIT_CLOSED);
        throw new RunFailure(commitTooLate(record.runId), error);
      }
      throw error;
    }
  }
  const onchain = await read(() => contracts.challenge.runs(runId));
  const commitment = hex(core.runCommitment(record.journals.map(fromHex)));
  if (onchain.commitment !== commitment) {
    const mismatch = `the commitment onchain is ${onchain.commitment}, and the core's of the stored journals is ${commitment}`;
    if (transaction !== undefined) throw new Error(`run ${runId}: ${mismatch}`);
    await forfeit(env, record, "other games were committed for it, from another tab or browser");
    return record;
  }
  record.commit = { committedAt: Number(onchain.committedAt), ...(transaction === undefined ? {} : { transaction }) };
  await env.store.put(record);
  view.clock(undefined);
  view.status(committedText(record.runId, deadline - onchain.committedAt));
  return record;
}

/** What the page says of run `runId` once committed `secondsLeft` seconds before its deadline,
 *  negative once past it (plan M5.32). */
export function committedText(runId: string, secondsLeft: bigint): string {
  if (secondsLeft >= 0n) return `Run ${runId} committed ${durationText(secondsLeft)} before its deadline: on time.`;
  return `Run ${runId} committed ${durationText(-secondsLeft)} after its deadline: late, its six games earn a ticket of 0.`;
}

/**
 * Stores the player's runs that the chain holds and the store lacks, as after a reload while
 * startRun was confirming: runs not yet revealed whose entropy block is still readable (README
 * §7.2). It walks down from the newest run to the first whose read window has lapsed: an older
 * run's entropy block comes no later, so its window has lapsed too.
 */
async function recoverRuns(env: RunEnv, challenge: string, player: string): Promise<void> {
  const { contracts } = env;
  const read = readingUntil(env, env.now() + READ_RETRY_MS);
  for (let runId = await read(() => contracts.challenge.runCount()); runId > 0n; runId -= 1n) {
    if ((await read(() => entropyState(contracts, runId))) === "lapsed") return;
    const run = await read(() => contracts.challenge.runs(runId));
    const key = runKey(env.chainId, challenge, runId);
    if (run.player.toLowerCase() !== player.toLowerCase() || run.revealedAt !== 0n || (await env.store.get(key)) !== undefined) continue;
    const params = await read(() => contracts.season.paramsOf(run.season));
    checkSeason(env.core.rulesVersion, env.levelIds, params);
    await env.store.put(recordOf(env, challenge, runId, run.season, params, player));
    env.view.status(paymentFound({ runId: String(runId) }));
  }
}

/**
 * Stores, forfeited, the player's runs of the newest run's season that the store lacks and that
 * were never revealed before their read window lapsed, as runs whose purchase the page lost (plan
 * M5.31); returns them. It walks down from the newest run, RUNS_PER_READ runs at a time, to the
 * first run of an earlier season.
 */
async function forfeitLapsedRuns(env: RunEnv, challenge: string, player: string): Promise<RunRecord[]> {
  const { contracts, store } = env;
  const read = readingUntil(env, env.now() + READ_RETRY_MS);
  const forfeited: RunRecord[] = [];
  let season: bigint | undefined;
  for (let top = await read(() => contracts.challenge.runCount()); top > 0n; top -= BigInt(RUNS_PER_READ)) {
    const runIds = Array.from({ length: Math.min(RUNS_PER_READ, Number(top)) }, (_, i) => top - BigInt(i));
    const runs = await Promise.all(runIds.map((runId) => read(() => contracts.challenge.runs(runId))));
    for (const [i, run] of runs.entries()) {
      const runId = runIds[i] as bigint;
      season ??= run.season;
      if (run.season !== season) return forfeited;
      if (run.player.toLowerCase() !== player.toLowerCase() || run.revealedAt !== 0n) continue;
      if ((await store.get(runKey(env.chainId, challenge, runId))) !== undefined) continue;
      if ((await read(() => entropyState(contracts, runId))) !== "lapsed") continue;
      const params = await read(() => contracts.season.paramsOf(run.season));
      const record = { ...recordOf(env, challenge, runId, run.season, params, player), forfeited: LAPSED };
      await store.put(record);
      forfeited.push(record);
    }
  }
  return forfeited;
}

/** The note on runs that `forfeitLapsedRuns` found. */
export function lapsedNote(runs: readonly RunRecord[]): string {
  const ids = runs.map(({ runId }) => runId).reverse();
  if (ids.length === 1) return `Run ${ids[0]} was bought but not revealed within about a minute: it is lost, and its fee stays in the season's pot.`;
  const listed = `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`;
  return `Runs ${listed} were bought but not revealed within about a minute: they are lost, and their fees stay in the season's pot.`;
}

/**
 * What Connect looks for before the player's unfinished runs resume (plan M5.31): what became of
 * each purchase whose run the page did not see, and the player's runs of the season whose reveal
 * lapsed without the page knowing. Returns what to tell the player.
 */
export async function findLostRuns(env: RunEnv, player: string): Promise<string[]> {
  const challenge = await env.contracts.challenge.getAddress();
  const notes: string[] = [];
  for (const purchase of await env.store.purchasesOf(env.chainId, challenge, player)) {
    env.view.status("Checking whether your payment went through…");
    const run = await paidRun(env, purchase);
    notes.push(run === undefined ? NO_PAYMENT : paymentFound(run));
  }
  const lapsed = await forfeitLapsedRuns(env, challenge, player);
  if (lapsed.length > 0) notes.push(lapsedNote(lapsed));
  return notes;
}

/** The player's runs on this Challenge that are neither committed nor forfeited, oldest first,
 *  whose commit bound ends first, with the unrevealed runs that the chain holds and the store
 *  lacked. */
export async function unfinishedRuns(env: RunEnv, player: string): Promise<RunRecord[]> {
  const challenge = await env.contracts.challenge.getAddress();
  await recoverRuns(env, challenge, player);
  const runs = await env.store.runsOf(env.chainId, challenge, player);
  return runs.filter((record) => record.commit === undefined && record.forfeited === undefined);
}

/**
 * Plays the player's unfinished runs through `play`, oldest first, reading them again after
 * each, as a reload can leave several: until none is left, or `play` returns false to stop. A run
 * that `play` returns from unfinished, as one another tab plays, is not tried again.
 */
export async function playUnfinished(env: RunEnv, player: string, play: (record: RunRecord) => Promise<boolean>): Promise<void> {
  const tried = new Set<string>();
  for (;;) {
    const next = (await unfinishedRuns(env, player)).find(({ key }) => !tried.has(key));
    if (next === undefined || !(await play(next))) return;
    tried.add(next.key);
  }
}
