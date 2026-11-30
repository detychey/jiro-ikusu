// What a failed step of a Challenge run tells the player (plan M5.31): a plain message, short and
// in the README's terms, and the raw error as its cause, which the page shows under "Technical
// details". A rejection in the wallet, a network that does not answer, a transaction the network
// has not shown, a wallet that cannot pay and the contract's refusal each have their message.

import { isError } from "ethers";
import { TransactionUnseen } from "../chain/contracts";
import { wrapsRpcFailure } from "../chain/retry";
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
function isRefusal(error: unknown): boolean {
  return causesOf(error).some((cause) => isError(cause, "CALL_EXCEPTION") && (cause.data != null || cause.receipt != null));
}

const isUnseen = (error: unknown) => causesOf(error).some((cause) => cause instanceof TransactionUnseen);
const isUnpaid = (error: unknown) => causesOf(error).some((cause) => isError(cause, "INSUFFICIENT_FUNDS"));

/** A purchase that failed before the wallet's prompt, so that nothing was paid, said plainly; any
 *  other error as it is. */
export function unsentPurchaseFailure(error: unknown): unknown {
  if (error instanceof WrongNetwork || error instanceof RunFailure) return error;
  if (isUnpaid(error)) return new RunFailure("Your wallet cannot pay the run fee and its gas: nothing was paid.", error);
  if (isRefusal(error)) return new RunFailure("The contract refused the purchase: nothing was paid.", error);
  if (wrapsRpcFailure(error)) return new RunFailure("The network is not answering: nothing was paid. Try again in a moment.", error);
  return error;
}

/** The reveal or the commit of run `runId` that failed with `error`, said plainly, with what to do
 *  next; any other error as it is. */
export function stepFailure(error: unknown, step: "reveal" | "commit", runId: string): unknown {
  if (error instanceof WrongNetwork || error instanceof RunFailure) return error;
  const what = `the ${step} of run ${runId}`;
  const within = step === "reveal" ? "within about a minute of its purchase, or it is forfeited" : "before its deadline";
  if (isRejection(error)) return new RunFailure(`You rejected ${what} in your wallet. Continue to ${step} it ${within}.`, error);
  if (isUnseen(error)) return new RunFailure(`Your wallet sent ${what}, but the network has not shown it yet. Continue to check it.`, error);
  if (wrapsRpcFailure(error)) {
    const done = step === "reveal" ? "revealed" : "committed";
    return new RunFailure(`The network did not answer, so run ${runId} is not ${done} yet. Continue to try again ${within}.`, error);
  }
  if (isUnpaid(error)) return new RunFailure(`Your wallet cannot pay the gas of ${what}. Get test ETH, then continue ${within}.`, error);
  if (isRefusal(error)) return new RunFailure(`The contract refused ${what}.`, error);
  return error;
}
