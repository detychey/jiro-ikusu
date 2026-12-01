// Reads through a flaky RPC (plan M5.31). A public RPC can time out, answer 503 or hang, and ethers
// turns any JSON-RPC failure of eth_call or eth_estimateGas into CALL_EXCEPTION "missing revert
// data". The run flow retries such failures with backoff until its step's deadline, and never a
// revert, which is the chain's answer, nor a prompt the player rejected in the wallet.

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

/** EIP-1474's limit exceeded: the node refuses the call for now, as a rate limit does. */
const LIMIT_EXCEEDED = -32005;
const INTERNAL_ERROR = -32603;
/** What an internal error says when the node timed out or rate-limited the call. */
const NODE_BUSY = /time ?out|timed out|\brate\b|ratelimit/i;
const HEX_DATA = /^0x[0-9a-fA-F]*$/;

/** The error of a JSON-RPC answer, as a node sends it. */
export interface JsonRpcErrorAnswer {
  code?: unknown;
  message?: unknown;
  data?: unknown;
}

/**
 * Whether a JSON-RPC error answer is the node failing rather than the chain answering (plan
 * M5.36): limit exceeded, or an internal error that names a timeout or a rate; never an error with
 * revert data.
 */
export function isNodeFailureAnswer({ code, message, data }: JsonRpcErrorAnswer): boolean {
  if (typeof data === "string" && HEX_DATA.test(data)) return false;
  if (code === LIMIT_EXCEEDED) return true;
  return code === INTERNAL_ERROR && typeof message === "string" && NODE_BUSY.test(message);
}

/** Whether `error` is an RPC failure, or wraps one as its cause. */
export function wrapsRpcFailure(error: unknown): boolean {
  return causesOf(error).some(isRpcFailure);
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
