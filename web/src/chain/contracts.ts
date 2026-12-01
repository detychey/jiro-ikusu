// The deployed contracts, through the generated bindings: the newest season and whether it accepts
// runs, the run's `startRun`, reveal and `commitRun`, and the season's close and claims (README
// §7.2, §8.4). Errors are decoded with the contracts' custom errors.

import {
  type BaseContract,
  type ContractRunner,
  type ContractTransactionReceipt,
  type ContractTransactionResponse,
  type ErrorDescription,
  isError,
  type JsonRpcProvider,
  type JsonRpcSigner,
  type Provider,
  type TransactionResponse,
} from "ethers";
import { type ArbBlockhashEntropy, connectArbBlockhashEntropy } from "./bindings/ArbBlockhashEntropy";
import { type Challenge, type ChallengeEvents, connectChallenge } from "./bindings/Challenge";
import { connectIArbSys, type IArbSys } from "./bindings/IArbSys";
import { connectSeason, type Season, type SeasonEvents, type SeasonParams } from "./bindings/Season";
import type { Deployment } from "./deployments";
import { type Clock, readWithRetry, SYSTEM_CLOCK, walletSendFailureOf } from "./retry";

export interface Contracts {
  season: Season;
  challenge: Challenge;
  entropy: ArbBlockhashEntropy;
  arbSys: IArbSys;
}

export interface AcceptingSeason {
  number: bigint;
  runFee: bigint;
  /** The season stops accepting runs at this block timestamp. */
  end: bigint;
  params: SeasonParams;
}

/** The newest season, and whether it still accepts runs at the latest block (README §8.4). */
export interface NewestSeason extends AcceptingSeason {
  accepting: boolean;
}

export interface StartedRun {
  runId: bigint;
  entropyId: string;
  transaction: string;
}

export function connectContracts(deployment: Deployment, runner: ContractRunner): Contracts {
  return {
    season: connectSeason(deployment.addresses.Season, runner),
    challenge: connectChallenge(deployment.addresses.Challenge, runner),
    entropy: connectArbBlockhashEntropy(deployment.addresses.ArbBlockhashEntropy, runner),
    arbSys: connectIArbSys(deployment.addresses.ArbSys, runner),
  };
}

/**
 * The gas limit a player's transaction is sent with: its estimate plus half. On Arbitrum part of
 * the gas pays for posting the calldata to Ethereum, and that part follows Ethereum's gas price, so
 * an exact estimate can be too low by the time the player confirms, and the wallet's node then
 * refuses the transaction (testnet-1, run 9's commit came 345 s late after such refusals).
 * Arbitrum charges the gas used, not the limit, so the margin costs nothing.
 */
export function gasLimitOf(estimate: bigint): bigint {
  return (estimate * 3n) / 2n;
}

/**
 * The fee fields a player's transaction is sent with: up to twice the latest block's base fee, and
 * no tip, which Arbitrum does not pay. A wallet left to price the transaction itself may offer
 * exactly Arbitrum's floor of 0.02 gwei, and its node then refuses it whenever the base fee is a
 * little above that floor (testnet-1, MetaMask: "max fee per gas less than block base fee",
 * 20,000,000 against 20,012,000 wei). Arbitrum charges the base fee, not the maximum.
 */
export function feesOf(baseFee: bigint): { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } {
  return { maxFeePerGas: baseFee * 2n, maxPriorityFeePerGas: 0n };
}

/** The latest block's base fee on `reader`. */
async function latestBaseFee(reader: Provider): Promise<bigint> {
  const latest = await reader.getBlock("latest");
  if (latest?.baseFeePerGas == null) throw new Error("the node returned no latest block with a base fee");
  return latest.baseFeePerGas;
}

/** How long a transaction the wallet sent may take to show on the page's RPC (plan M5.31). */
export const TRANSACTION_SEEN_MS = 60_000;
/** How often the page asks its RPC for a transaction the wallet sent. */
const SEEN_POLL_MS = 1_000;

/** The wallet sent transaction `hash`, and the page's RPC did not show it in TRANSACTION_SEEN_MS. */
export class TransactionUnseen extends Error {
  constructor(
    readonly hash: string,
    cause?: unknown,
  ) {
    super(`the wallet sent transaction ${hash}, and the page's RPC has not shown it in ${TRANSACTION_SEEN_MS / 1000} s`, { cause });
  }
}

/** Transaction `hash` once `reader` shows it, asked every SEEN_POLL_MS, its RPC failures retried,
 *  until `deadline` on `clock`. */
async function seenTransaction(reader: Provider, hash: string, deadline: number, onRetry: (error: unknown) => void, clock: Clock): Promise<TransactionResponse> {
  for (;;) {
    let seen: TransactionResponse | null;
    try {
      seen = await readWithRetry(() => reader.getTransaction(hash), deadline, onRetry, clock);
    } catch (error) {
      throw new TransactionUnseen(hash, error);
    }
    if (seen !== null) return seen;
    if (clock.now() >= deadline) throw new TransactionUnseen(hash);
    await clock.sleep(SEEN_POLL_MS);
  }
}

/**
 * The runner of a player's pages: every read, gas estimate and receipt goes through `reader`, the
 * page's read-only RPC, and the wallet's `signer` only signs and sends. A wallet's own RPC can fail
 * at random (testnet-1's first runs, on a hand-added RPC), and a run whose reveal cannot read the
 * chain lapses within its read window of under two minutes. So a transaction goes to the wallet
 * with its gas limit, the wallet answers its hash, and the transaction is then followed on
 * `reader`, which its `wait()` reads too, the RPC's failures retried and told to `onRetry` (plan
 * M5.31). The wallet's node failing to send is a WalletSendFailure (plan M5.37). Its fee fields
 * are the page's too (feesOf), from `reader`'s latest block.
 */
export function playerRunner(signer: JsonRpcSigner, reader: JsonRpcProvider, onRetry: (error: unknown) => void = () => {}, clock: Clock = SYSTEM_CLOCK): ContractRunner {
  const from = signer.address;
  return {
    provider: reader,
    call: (transaction) => reader.call({ ...transaction, from }),
    estimateGas: (transaction) => reader.estimateGas({ ...transaction, from }),
    resolveName: (name) => reader.resolveName(name),
    sendTransaction: async (transaction) => {
      const gasLimit = transaction.gasLimit ?? gasLimitOf(await reader.estimateGas({ ...transaction, from }));
      const fees = transaction.maxFeePerGas == null ? feesOf(await latestBaseFee(reader)) : {};
      let hash: string;
      try {
        hash = await signer.sendUncheckedTransaction({ ...transaction, gasLimit, ...fees });
      } catch (error) {
        throw walletSendFailureOf(error);
      }
      return seenTransaction(reader, hash, clock.now() + TRANSACTION_SEEN_MS, onRetry, clock);
    },
  };
}

/** The newest season and whether it accepts runs, or undefined before the first opens (README
 *  §8.4). A season accepts runs until its end, by the latest block's timestamp; `startRun` still
 *  reverts if the season ends before its own block. */
export async function newestSeason(season: Season, provider: Provider): Promise<NewestSeason | undefined> {
  const number = await season.currentSeason();
  if (number === 0n) return undefined;
  const [params, end, latest] = await Promise.all([season.paramsOf(number), season.endOf(number), provider.getBlock("latest")]);
  if (latest === null) throw new Error("the node returned no latest block");
  return { number, runFee: params.runFee, end, params, accepting: BigInt(latest.timestamp) < end };
}

/** The season accepting runs: the newest, until its end (README §8.4). */
export async function acceptingSeason(season: Season, provider: Provider): Promise<AcceptingSeason> {
  const newest = await newestSeason(season, provider);
  if (newest === undefined) throw new Error("no season has opened yet");
  const { number, runFee, end, params, accepting } = newest;
  if (!accepting) throw new Error(`season ${number} ended at ${end}, and no later season has opened: no season accepts runs`);
  return { number, runFee, end, params };
}

/** The revert of a failed call, decoded with `contracts`' custom errors, or undefined unless the
 *  chain reverted with data it decodes. A require's message decodes as the built-in Error(string). */
function revertOf(error: unknown, contracts: BaseContract[]): ErrorDescription | undefined {
  if (!isError(error, "CALL_EXCEPTION") || !error.data) return undefined;
  for (const contract of contracts) {
    const reason = contract.interface.parseError(error.data);
    if (reason !== null) return reason;
  }
  return undefined;
}

/** The name of the revert of `error`, or a require's message (plan M5.32). */
export function revertNameOf(error: unknown, contracts: BaseContract[]): string | undefined {
  const reason = revertOf(error, contracts);
  if (reason?.name === "Error" && typeof reason.args[0] === "string") return reason.args[0];
  return reason?.name;
}

/** A human-readable reason for a failed call or transaction, decoded with `contracts`' custom errors. */
export function chainErrorMessage(error: unknown, contracts: BaseContract[]): string {
  if (isError(error, "ACTION_REJECTED")) return "the transaction was rejected in the wallet";
  if (isError(error, "CALL_EXCEPTION") && error.data) {
    const reason = revertOf(error, contracts);
    if (reason !== undefined) return `reverts with ${reason.name}(${reason.args.join(", ")})`;
    // A Stylus referee reverts with replay's error code as raw bytes, which ethers gives no reason for.
    if (error.reason === null) return `reverts with the error data ${error.data}`;
  }
  const { shortMessage } = (error ?? {}) as { shortMessage?: unknown };
  if (typeof shortMessage === "string") return shortMessage;
  return error instanceof Error ? error.message : String(error);
}

/** A read of the chain, as a step makes it: the run flow's reads retry their RPC failures until
 *  the step's deadline (readWithRetry, plan M5.31). */
export type Read = <T>(read: () => Promise<T>) => Promise<T>;

/** A read made once, as the pages that have no deadline make them. */
export const readOnce: Read = (read) => read();

/** A call or transaction of the run flow that failed: its message names the reason, decoded with
 *  the contracts' custom errors, and `revert` the error's name, or a require's message, when the
 *  chain reverted with data (plan M5.32). */
export class ContractFailure extends Error {
  constructor(
    message: string,
    readonly revert: string | undefined,
    cause: unknown,
  ) {
    super(message, { cause });
  }
}

/** `label` failed with `error`, whose reason is decoded with `contracts`' custom errors. */
function failed(label: string, error: unknown, contracts: BaseContract[]): ContractFailure {
  return new ContractFailure(`${label}: ${chainErrorMessage(error, contracts)}`, revertNameOf(error, contracts), error);
}

/** The receipt of the transaction `sent`, waited for through `read`; throws unless it succeeded. */
export async function confirmed(
  label: string,
  sent: Promise<ContractTransactionResponse>,
  contracts: BaseContract[],
  read: Read = readOnce,
): Promise<ContractTransactionReceipt> {
  let receipt: ContractTransactionReceipt | null;
  try {
    const response = await sent;
    receipt = await read(() => response.wait());
  } catch (error) {
    throw failed(label, error, contracts);
  }
  if (receipt === null || receipt.status !== 1) throw new Error(`${label}: the transaction reverted`);
  return receipt;
}

/** How the run flow sends a transaction (plan M5.31): `read` makes its gas estimate and waits for
 *  its receipt; `beforePrompt` runs once the gas is known, last before the wallet's prompt, to
 *  check that the wallet is on the page's network; and `onSent` learns the transaction's hash
 *  once the page's RPC shows it. */
export interface Sending {
  read?: Read;
  beforePrompt?: () => Promise<void>;
  onSent?: (hash: string) => Promise<void>;
}

/** The receipt of the transaction that `send` sends with the gas limit `estimate` gives. */
async function prompted(
  label: string,
  contracts: BaseContract[],
  estimate: () => Promise<bigint>,
  send: (gasLimit: bigint) => Promise<ContractTransactionResponse>,
  { read = readOnce, beforePrompt, onSent }: Sending,
): Promise<ContractTransactionReceipt> {
  let gasLimit: bigint;
  try {
    gasLimit = gasLimitOf(await read(estimate));
  } catch (error) {
    throw failed(label, error, contracts);
  }
  await beforePrompt?.();
  const sent = send(gasLimit).then(async (response) => {
    await onSent?.(response.hash);
    return response;
  });
  return confirmed(label, sent, contracts, read);
}

export function eventOf<Events, Name extends keyof Events & string>(
  contract: BaseContract,
  receipt: ContractTransactionReceipt,
  name: Name,
): Events[Name] {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== String(contract.target).toLowerCase()) continue;
    const parsed = contract.interface.parseLog(log);
    if (parsed?.name === name) return parsed.args.toObject() as Events[Name];
  }
  throw new Error(`transaction ${receipt.hash} emitted no ${name}`);
}

/** Buys a run in `season`, sending its fee, and returns the run that `RunStarted` names. */
export async function startRun({ challenge, season }: Contracts, accepting: AcceptingSeason, sending: Sending = {}): Promise<StartedRun> {
  const { number, runFee: value } = accepting;
  const receipt = await prompted(
    `startRun(${number})`,
    [challenge, season],
    () => challenge.startRun.estimateGas(number, { value }),
    (gasLimit) => challenge.startRun(number, { value, gasLimit }),
    sending,
  );
  const { runId, entropyId } = eventOf<ChallengeEvents, "RunStarted">(challenge, receipt, "RunStarted");
  return { runId, entropyId, transaction: receipt.hash };
}

/** Where a run's entropy block stands (README §7.2): not yet readable, readable, or past its
 *  read window, which forfeits the run. */
export type EntropyState = "waiting" | "revealable" | "lapsed";

export async function entropyState({ challenge, entropy, arbSys }: Contracts, runId: bigint): Promise<EntropyState> {
  const owner = await challenge.getAddress();
  const id = await challenge.entropyIdOf(runId);
  const [revealable, target, current, window] = await Promise.all([
    entropy.isRevealable(owner, id),
    entropy.targetBlock(owner, id),
    arbSys.arbBlockNumber(),
    entropy.READ_WINDOW(),
  ]);
  if (revealable) return "revealable";
  if (target === 0n) throw new Error(`run ${runId} committed to no entropy block`);
  return current > target + window ? "lapsed" : "waiting";
}

export interface RevealedRun {
  runNonce: string;
  revealedAt: bigint;
  transaction: string;
}

/** Reveals the run, which derives its run nonce onchain and starts its deadline clock. */
export async function revealRun({ challenge, season }: Contracts, runId: bigint, sending: Sending = {}): Promise<RevealedRun> {
  const receipt = await prompted(
    `revealRun(${runId})`,
    [challenge, season],
    () => challenge.revealRun.estimateGas(runId),
    (gasLimit) => challenge.revealRun(runId, { gasLimit }),
    sending,
  );
  const { runNonce, revealedAt } = eventOf<ChallengeEvents, "RunRevealed">(challenge, receipt, "RunRevealed");
  return { runNonce, revealedAt, transaction: receipt.hash };
}

export interface CommittedRun {
  commitment: string;
  committedAt: bigint;
  transaction: string;
}

/** Commits the run's six journals, in levelIndex order (README §7.2, P5). */
export async function commitRun({ challenge, season }: Contracts, runId: bigint, journals: readonly string[], sending: Sending = {}): Promise<CommittedRun> {
  const receipt = await prompted(
    `commitRun(${runId})`,
    [challenge, season],
    () => challenge.commitRun.estimateGas(runId, [...journals]),
    (gasLimit) => challenge.commitRun(runId, [...journals], { gasLimit }),
    sending,
  );
  const { commitment, committedAt } = eventOf<ChallengeEvents, "RunCommitted">(challenge, receipt, "RunCommitted");
  return { commitment, committedAt, transaction: receipt.hash };
}

/** Closes the oldest season not yet closed, which anyone may do once its settlement has ended
 *  (README §8.4); returns what `SeasonClosed` names. */
export async function closeSeason({ season }: Contracts): Promise<SeasonEvents["SeasonClosed"]> {
  const receipt = await confirmed("closeSeason()", season.closeSeason(), [season]);
  return eventOf<SeasonEvents, "SeasonClosed">(season, receipt, "SeasonClosed");
}

/** Claims the caller's share of a closed season's players' pot; returns the amount paid. */
export async function claim({ season }: Contracts, number: bigint): Promise<bigint> {
  const receipt = await confirmed(`claim(${number})`, season.claim(number), [season]);
  return eventOf<SeasonEvents, "Claimed">(season, receipt, "Claimed").amount;
}
