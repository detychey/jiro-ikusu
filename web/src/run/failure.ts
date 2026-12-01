// What a failed step of a Challenge run tells the player (plans M5.31, M5.32): a plain message,
// short and in the README's terms, with what to do next, and the raw error as its cause, which the
// page shows under "Technical details". A rejection in the wallet, a network that does not answer,
// a transaction the network has not shown, a wallet that cannot pay and the contract's refusal,
// by the name of its revert, each have their message; so does a wallet whose own node fails to
// send, with the RPC to set in it instead (plan M5.37). No message gives an amount in wei or a time
// in Unix seconds: the run clock beside it shows the time left.

import { isError } from "ethers";
import { ContractFailure, TransactionUnseen } from "../chain/contracts";
import { type Network, publicRpcOf } from "../chain/networks";
import { wrapsRpcFailure, wrapsWalletSendFailure } from "../chain/retry";
import { WrongNetwork } from "../chain/wallet";
import { causesOf } from "../errors";

/** EIP-1193's code for a request the user rejected. */
const USER_REJECTED = 4001;

/** A step of the run that failed, said plainly; its cause is the raw error. */
export class RunFailure extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
  }
}

/** Whether the player rejected the wallet's prompt. */
export function isRejection(error: unknown): boolean {
  return causesOf(error).some((cause) => isError(cause, "ACTION_REJECTED") || (cause as { code?: unknown }).code === USER_REJECTED);
}

/** Whether the chain refused it: a revert with its data, or a mined transaction that failed. */
export function isRefusal(error: unknown): boolean {
  return causesOf(error).some((cause) => isError(cause, "CALL_EXCEPTION") && (cause.data != null || cause.receipt != null));
}

/** The name of the revert that `error` wraps, or a require's message, if the chain gave one. */
function revertOf(error: unknown): string | undefined {
  return causesOf(error).find((cause): cause is ContractFailure => cause instanceof ContractFailure)?.revert;
}

const isUnseen = (error: unknown) => causesOf(error).some((cause) => cause instanceof TransactionUnseen);
const isUnpaid = (error: unknown) => causesOf(error).some((cause) => isError(cause, "INSUFFICIENT_FUNDS"));

/** The RPC that the page asks the player to set in the wallet when the wallet's own node keeps
 *  failing to send (plan M5.37): the network's backup public RPC, or else its public RPC. */
export interface WalletRpc {
  chainName: string;
  url: string;
}

export function walletRpcOf(network: Network): WalletRpc {
  return { chainName: network.chainName, url: network.backupRpcUrl ?? publicRpcOf(network) };
}

const setWalletRpc = ({ chainName, url }: WalletRpc) => `In your wallet, set ${chainName}'s RPC to ${url}`;

/** What the page shows while it asks the wallet again to send the `step` its node failed to send. */
export function walletResendText(step: "reveal" | "commit"): string {
  return `Your wallet could not send the ${step} (its network did not answer). Asking your wallet again…`;
}

/** A payment that the wallet's node failed to send, and that the page did not find onchain. */
export function walletUnsentPaymentText(rpc: WalletRpc): string {
  return `Your wallet's network failed to send the payment: nothing was paid. ${setWalletRpc(rpc)}, then buy again.`;
}

/** Why the chain refused a purchase, by its revert: nothing was paid. */
const PURCHASE_REFUSALS: Record<string, string> = {
  NotAcceptingRuns: "The season no longer accepts runs: nothing was paid.",
  WrongFee: "The season's run fee changed: nothing was paid. Check the fee shown, and buy again.",
};

/** A purchase that failed before the wallet's prompt, so that nothing was paid, said plainly; any
 *  other error as it is. */
export function unsentPurchaseFailure(error: unknown): unknown {
  if (error instanceof WrongNetwork || error instanceof RunFailure) return error;
  if (isUnpaid(error)) return new RunFailure("Your wallet cannot pay the run fee and its gas: nothing was paid.", error);
  if (isRefusal(error)) return new RunFailure(PURCHASE_REFUSALS[revertOf(error) ?? ""] ?? "The contract refused the purchase: nothing was paid.", error);
  if (wrapsRpcFailure(error)) return new RunFailure("The network is not answering: nothing was paid. Try again in a moment.", error);
  return error;
}

/** The reveal of run `runId` came after its read window: the run is lost (README §7.2). */
export function revealTooLate(runId: string): string {
  return `Too late: run ${runId}'s reveal came after its window closed, about a minute after its purchase. Run ${runId} is lost, and its fee stays in the season's pot.`;
}

/** The commit of run `runId` came after commitRun's bound, when no run can be on time (README §7.2). */
export function commitTooLate(runId: string): string {
  return `Too late: run ${runId}'s commit came after the last moment any run can commit, 20 minutes after its reveal. Run ${runId} is lost, and its fee stays in the season's pot.`;
}

/** Why the chain refused the reveal or the commit of run `runId`, by its revert. */
function stepRefusal(revert: string | undefined, step: "reveal" | "commit", runId: string): string {
  const refusals: Record<string, string> = {
    "window lapsed": revealTooLate(runId),
    CommitTooLate: commitTooLate(runId),
    AlreadyRevealed: `Run ${runId} is already revealed, from another tab or browser.`,
    AlreadyCommitted: `Run ${runId} is already committed, from another tab or browser.`,
    NotPlayer: `Run ${runId} was bought by another account: switch your wallet to that account.`,
    "not ready": `Run ${runId}'s levels are not drawn yet: try the reveal again in a few seconds.`,
  };
  return refusals[revert ?? ""] ?? `The contract refused the ${step} of run ${runId}.`;
}

/** The reveal or the commit of run `runId` that failed with `error`, said plainly, with what to do
 *  next, the run clock showing the time left for it; any other error as it is. A wallet whose node
 *  kept failing to send is told to use `walletRpc`. */
export function stepFailure(error: unknown, step: "reveal" | "commit", runId: string, walletRpc: WalletRpc): unknown {
  if (error instanceof WrongNetwork || error instanceof RunFailure) return error;
  const what = `the ${step} of run ${runId}`;
  if (isRejection(error)) {
    if (step === "reveal") return new RunFailure(`You cancelled the reveal. Run ${runId} is paid: reveal it within the time shown, or its fee is lost.`, error);
    return new RunFailure(`You cancelled the commit. Commit run ${runId} within the time shown to keep it on time.`, error);
  }
  if (isUnseen(error)) return new RunFailure(`Your wallet sent ${what}, but the network has not shown it yet. Check again.`, error);
  if (wrapsWalletSendFailure(error)) {
    return new RunFailure(`Your wallet's network kept failing to send the ${step}. ${setWalletRpc(walletRpc)}, then try again within the time shown.`, error);
  }
  if (wrapsRpcFailure(error)) {
    const done = step === "reveal" ? "revealed" : "committed";
    return new RunFailure(`The network did not answer, so run ${runId} is not ${done} yet. Try again within the time shown.`, error);
  }
  if (isUnpaid(error)) return new RunFailure(`Your wallet cannot pay the gas of ${what}. Get test ETH, then try again within the time shown.`, error);
  if (isRefusal(error)) return new RunFailure(stepRefusal(revertOf(error), step, runId), error);
  return error;
}
