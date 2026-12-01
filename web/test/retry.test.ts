// Reads through a flaky RPC (plan M5.31): which errors are the RPC failing to answer, as ethers
// makes them of a timeout, a 503 or a JSON-RPC error, and the retries until a step's deadline.

import { FetchRequest, JsonRpcProvider, makeError, type TransactionReceipt } from "ethers";
import { describe, expect, it } from "vitest";
import { isNodeFailureAnswer, isRpcFailure, readWithRetry, RETRY_WAITS_MS, wrapsRpcFailure } from "../src/chain/retry";

const REVERT_DATA = "0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000474657374";
const TRANSACTION = { to: null, data: "0x" };
const callException = (fields: { data: string | null; receipt?: TransactionReceipt }) =>
  makeError("call exception", "CALL_EXCEPTION", { action: "call", reason: null, transaction: TRANSACTION, invocation: null, revert: null, ...fields });

describe("an RPC failure", () => {
  it.each([
    ["a call with no revert data, ethers' missing revert data", callException({ data: null }), true],
    ["a server error", makeError("server response 503", "SERVER_ERROR", { request: new FetchRequest("http://rpc.test") }), true],
    ["a timeout", makeError("request timeout", "TIMEOUT"), true],
    ["an error ethers could not place", makeError("could not coalesce error", "UNKNOWN_ERROR", { error: {} }), true],
    ["a network error", makeError("failed to detect network", "NETWORK_ERROR", { event: "initial-network-discovery" }), true],
    ["a fetch with no answer", new TypeError("Failed to fetch"), true],
    ["a revert, with its data", callException({ data: REVERT_DATA }), false],
    ["a mined transaction that failed, with its receipt", callException({ data: null, receipt: {} as TransactionReceipt }), false],
    ["the wallet's network changing", makeError("network changed: 31337 => 42161", "NETWORK_ERROR", { event: "changed" }), false],
    ["a rejection in the wallet", makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" }), false],
    ["a wallet that cannot pay", makeError("insufficient funds", "INSUFFICIENT_FUNDS", { transaction: TRANSACTION }), false],
    ["a type error of the page's own", new TypeError("x is not a function"), false],
  ])("is %s: %s", (_, error, failure) => {
    expect(isRpcFailure(error)).toBe(failure);
  });

  it("is found as the cause of an error that wraps it", () => {
    expect(wrapsRpcFailure(new Error("eth_getLogs of RunStarted in blocks 1 to 2", { cause: makeError("request timeout", "TIMEOUT") }))).toBe(true);
  });
});

describe("a JSON-RPC error answer (plan M5.36)", () => {
  it.each([
    ["a rate limit, limit exceeded", { code: -32005, message: "limit exceeded" }, true],
    ["an internal error that timed out", { code: -32603, message: "Request timeout on the free plan" }, true],
    ["an internal error that names a rate", { code: -32603, message: "rate limited, retry later" }, true],
    ["a revert, with its data", { code: 3, message: "execution reverted", data: REVERT_DATA }, false],
    ["an internal timeout that carries revert data", { code: -32603, message: "timeout", data: REVERT_DATA }, false],
    ["another internal error", { code: -32603, message: "could not generate the trace" }, false],
    ["an invalid request", { code: -32600, message: "invalid request" }, false],
  ])("is the node failing, or not: %s", (_, answer, failure) => {
    expect(isNodeFailureAnswer(answer)).toBe(failure);
  });
});

/** A provider whose RPC answers every request with `answer`. */
function providerAnswering(answer: (body: { id: number; method: string }) => { statusCode: number; body: unknown }): JsonRpcProvider {
  const request = new FetchRequest("http://rpc.test");
  request.getUrlFunc = async (sent) => {
    const body = JSON.parse(new TextDecoder().decode(sent.body ?? new Uint8Array()));
    const { statusCode, body: answered } = answer(body);
    return { statusCode, statusMessage: String(statusCode), headers: {}, body: new TextEncoder().encode(JSON.stringify(answered)) };
  };
  return new JsonRpcProvider(request, 31337, { staticNetwork: true, batchMaxCount: 1 });
}

const jsonRpcError = (error: object) => ({ id }: { id: number }) => ({ statusCode: 200, body: { jsonrpc: "2.0", id, error } });

describe("what ethers makes of a flaky RPC", () => {
  it.each([
    ["a call that times out at the RPC", () => providerAnswering(jsonRpcError({ code: -32603, message: "Request timeout on the free plan" })).call(TRANSACTION), true],
    ["a call that the RPC rate-limits", () => providerAnswering(jsonRpcError({ code: -32005, message: "limit exceeded" })).call(TRANSACTION), true],
    ["a block that times out at the RPC", () => providerAnswering(jsonRpcError({ code: -32603, message: "Request timeout" })).getBlock("latest"), true],
    ["an RPC that answers 503", () => providerAnswering(() => ({ statusCode: 503, body: "Service Unavailable" })).getBlockNumber(), true],
    ["a call that reverts", () => providerAnswering(jsonRpcError({ code: 3, message: "execution reverted", data: REVERT_DATA })).call(TRANSACTION), false],
  ])("gives an RPC failure, or not, for %s", async (_, read, failure) => {
    const error = await read().then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
    expect(isRpcFailure(error)).toBe(failure);
  });
});

/** A fake clock that records its waits. */
function fakeClock() {
  const clock = { time: 0, waits: [] as number[], now: () => clock.time, sleep: async (ms: number) => {
    clock.waits.push(ms);
    clock.time += ms;
  } };
  return clock;
}

/** A read that throws each of `errors` in turn, then answers "answer". */
function failingFirst(...errors: unknown[]) {
  let calls = 0;
  const read = async () => {
    const error = errors[calls];
    calls += 1;
    if (error !== undefined) throw error;
    return "answer";
  };
  return { read, calls: () => calls };
}

const timeout = () => makeError("request timeout", "TIMEOUT");

describe("a read with retries", () => {
  it("answers at once when the RPC does", async () => {
    const clock = fakeClock();
    const { read, calls } = failingFirst();
    await readWithRetry(read, 60_000, () => {}, clock);
    expect([calls(), clock.waits]).toEqual([1, []]);
  });

  it("retries RPC failures after 0.5, 1 and 2 s, then every 4 s, and answers once the RPC does", async () => {
    const clock = fakeClock();
    const { read } = failingFirst(timeout(), timeout(), timeout(), timeout(), timeout());
    expect(await readWithRetry(read, 60_000, () => {}, clock)).toBe("answer");
    expect(clock.waits).toEqual([...RETRY_WAITS_MS, 4_000]);
  });

  it("tells each failure before it waits", async () => {
    const first = timeout();
    const retried: unknown[] = [];
    await readWithRetry(failingFirst(first).read, 60_000, (error) => retried.push(error), fakeClock());
    expect(retried).toEqual([first]);
  });

  it("never retries a revert, which is the chain's answer", async () => {
    const revert = callException({ data: REVERT_DATA });
    const { read, calls } = failingFirst(revert);
    await expect(readWithRetry(read, 60_000, () => {}, fakeClock())).rejects.toBe(revert);
    expect(calls()).toBe(1);
  });

  it("never retries a rejection in the wallet", async () => {
    const rejection = makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" });
    const { read, calls } = failingFirst(rejection);
    await expect(readWithRetry(read, 60_000, () => {}, fakeClock())).rejects.toBe(rejection);
    expect(calls()).toBe(1);
  });

  it("throws the RPC failure once the step's deadline has passed", async () => {
    const clock = fakeClock();
    const failures = Array.from({ length: 10 }, timeout);
    await expect(readWithRetry(failingFirst(...failures).read, 5_000, () => {}, clock)).rejects.toBe(failures[4]);
    expect(clock.time).toBe(7_500);
  });
});
