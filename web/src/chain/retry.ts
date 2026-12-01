// Reads through a flaky RPC (plan M5.31). A public RPC can time out, answer 503 or hang, and ethers
// turns any JSON-RPC failure of eth_call or eth_estimateGas into CALL_EXCEPTION "missing revert
// data". The run flow retries such failures with backoff until its step's deadline, and never a
// revert, which is the chain's answer, nor a prompt the player rejected in the wallet. A wallet
// whose own node fails to send a transaction is told apart from the page's RPC, and prompted again
// (plan M5.37): the page cannot retry the wallet's node, only ask the player's wallet again.

import { isError } from "ethers";
import { causesOf } from "../errors";

/** The waits before each retry: 0.5, 1 and 2 s, then 4 s. */
export const RETRY_WAITS_MS: readonly number[] = [500, 1_000, 2_000, 4_000];

/** A clock in milliseconds, and a way to wait on it. */
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const SYSTEM_CLOCK: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** What fetch throws when it gets no answer: in Chromium, Firefox, WebKit and Node. */
const FETCH_FAILED = /^(?:Failed to fetch|NetworkError when attempting to fetch resource\.|Load failed|fetch failed)$/;

/**
 * Whether `error` is the RPC failing to answer rather than the chain answering: a call or gas
 * estimate with no revert data and no receipt; a server error, a timeout or an error ethers could
 * not place; a network error, unless the wallet's network changed; or a fetch with no answer.
 */
export function isRpcFailure(error: unknown): boolean {
  if (isError(error, "CALL_EXCEPTION")) return error.data == null && error.receipt == null;
  if (isError(error, "SERVER_ERROR") || isError(error, "TIMEOUT") || isError(error, "UNKNOWN_ERROR")) return true;
  if (isError(error, "NETWORK_ERROR")) return error.event !== "changed";
  return error instanceof TypeError && FETCH_FAILED.test(error.message);
}

/**
 * The wallet failed to send a transaction because its own node did not answer: ethers makes a
 * wallet's -32603 "Internal JSON-RPC error", or a timeout of its node, an UNKNOWN_ERROR or a
 * CALL_EXCEPTION with no data, as it does the page's RPC failing (plan M5.37). Nothing reached the
 * chain through the page, and a rejection in the wallet is never one.
 */
export class WalletSendFailure extends Error {
  constructor(cause: unknown) {
    super(`the wallet could not send the transaction: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
}

/** `error`, which the wallet threw while sending, as a WalletSendFailure when it is the wallet's
 *  node failing to answer (isRpcFailure); any other error, a rejection among them, as it is. */
export function walletSendFailureOf(error: unknown): unknown {
  return isRpcFailure(error) ? new WalletSendFailure(error) : error;
}

/** Whether `error` is a WalletSendFailure, or wraps one as its cause. */
export function wrapsWalletSendFailure(error: unknown): boolean {
  return causesOf(error).some((cause) => cause instanceof WalletSendFailure);
}

/** Whether `error` is the page's RPC failing, or wraps such a failure as its cause; never a
 *  wallet's node failing to send, which the page cannot retry. */
export function wrapsRpcFailure(error: unknown): boolean {
  return !wrapsWalletSendFailure(error) && causesOf(error).some(isRpcFailure);
}

/**
 * The answer of `read`, which retries its RPC failures, waiting RETRY_WAITS_MS between tries and
 * telling `onRetry` before each wait, until `deadline` on `clock`. It throws any other error at
 * once, and an RPC failure once the deadline has passed.
 */
export async function readWithRetry<T>(read: () => Promise<T>, deadline: number, onRetry: (error: unknown) => void, clock: Clock = SYSTEM_CLOCK): Promise<T> {
  for (let retry = 0; ; retry += 1) {
    try {
      return await read();
    } catch (error) {
      if (!wrapsRpcFailure(error) || clock.now() >= deadline) throw error;
      onRetry(error);
      await clock.sleep(RETRY_WAITS_MS[Math.min(retry, RETRY_WAITS_MS.length - 1)] as number);
    }
  }
}

/** The waits before each new prompt after the wallet failed to send: 1, 2, then 3 s (plan M5.37). */
export const REPROMPT_WAITS_MS: readonly number[] = [1_000, 2_000, 3_000];

/**
 * The answer of `send`, which prompts the wallet, prompted again after each WalletSendFailure:
 * it waits REPROMPT_WAITS_MS before each new prompt, telling `onReprompt` first, while the wait ends
 * before `deadline` on `clock`. After each wait, `landed` reads the chain: if an earlier send reached
 * it after all, no new prompt opens, and the answer is undefined. Any other error, a rejection in
 * the wallet among them, is thrown at once, and the WalletSendFailure once the waits or the time
 * run out.
 */
export async function sendWithReprompts<T>(
  send: () => Promise<T>,
  landed: () => Promise<boolean>,
  deadline: number,
  onReprompt: (error: unknown) => void,
  clock: Clock = SYSTEM_CLOCK,
): Promise<T | undefined> {
  for (let reprompt = 0; ; reprompt += 1) {
    try {
      return await send();
    } catch (error) {
      const wait = REPROMPT_WAITS_MS[reprompt];
      if (!wrapsWalletSendFailure(error) || wait === undefined || clock.now() + wait >= deadline) throw error;
      onReprompt(error);
      await clock.sleep(wait);
      if (await landed()) return undefined;
    }
  }
}
