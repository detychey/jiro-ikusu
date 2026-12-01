// The season index's backup RPC (plan M5.36): a call or batch that the first RPC fails goes to the
// backup, which takes the rest of the cron step's calls; a revert is an answer, never a failure.

import { describe, expect, it } from "vitest";
import { followChain } from "../indexer/follow";
import { isNodeFailureAnswer, jsonRpc } from "../indexer/rpc";
import { memoryDatabase } from "./d1";
import { ALICE, CONFIG, FakeChain, SEASON, SEASON_ADDRESS } from "./indexer";

const PRIMARY = "https://primary.invalid";
const BACKUP = "https://backup.invalid";
const REVERT_DATA = "0x08c379a0";

interface Call {
  id: number;
  method: string;
}

type Answerer = (call: Call) => object;

/** A fetcher whose RPCs answer each call with their answerer, or the whole request with `status`; it records the URLs asked. */
function rpcs(answerers: Record<string, Answerer | { status: number } | Error>) {
  const asked: string[] = [];
  const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
    asked.push(url);
    const served = answerers[url];
    if (served === undefined) throw new Error(`no RPC at ${url}`);
    if (served instanceof Error) throw served;
    if ("status" in served) return new Response("unavailable", { status: served.status });
    const body = JSON.parse(String(init.body)) as Call | Call[];
    return Response.json(Array.isArray(body) ? body.map(served) : served(body));
  };
  return { asked, fetcher };
}

const result = (value: unknown): Answerer => ({ id }) => ({ jsonrpc: "2.0", id, result: value });
const error = (failure: object): Answerer => ({ id }) => ({ jsonrpc: "2.0", id, error: failure });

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

describe("the backup RPC", () => {
  it.each([
    ["answers HTTP 503", { status: 503 }],
    ["answers HTTP 429", { status: 429 }],
    ["does not answer", new TypeError("fetch failed")],
    ["answers a rate limit", error({ code: -32005, message: "limit exceeded" })],
    ["answers an internal timeout", error({ code: -32603, message: "request timed out" })],
  ])("answers a call when the primary %s", async (_, primary) => {
    const { fetcher } = rpcs({ [PRIMARY]: primary, [BACKUP]: result("0x1") });
    expect(await jsonRpc(PRIMARY, fetcher, BACKUP).call("eth_blockNumber", [])).toBe("0x1");
  });

  it("answers the whole batch when the primary fails one of its calls", async () => {
    const primary: Answerer = (call) => (call.id === 2 ? error({ code: -32005, message: "limit exceeded" })(call) : result("primary")(call));
    const { fetcher } = rpcs({ [PRIMARY]: primary, [BACKUP]: result("backup") });
    expect(await jsonRpc(PRIMARY, fetcher, BACKUP).batch([{ method: "a", params: [] }, { method: "b", params: [] }])).toEqual(["backup", "backup"]);
  });

  it("is not asked when the primary answers a revert", async () => {
    const { asked, fetcher } = rpcs({ [PRIMARY]: error({ code: 3, message: "execution reverted", data: REVERT_DATA }), [BACKUP]: result("0x1") });
    await expect(jsonRpc(PRIMARY, fetcher, BACKUP).call("eth_call", [])).rejects.toThrow("eth_call: the RPC answered error 3: execution reverted");
    expect(asked).toEqual([PRIMARY]);
  });

  it("takes every later call of the step once the primary failed", async () => {
    const { asked, fetcher } = rpcs({ [PRIMARY]: { status: 503 }, [BACKUP]: result("0x1") });
    const rpc = jsonRpc(PRIMARY, fetcher, BACKUP);
    await rpc.call("eth_blockNumber", []);
    await rpc.call("eth_blockNumber", []);
    expect(asked).toEqual([PRIMARY, BACKUP, BACKUP]);
  });

  it("names the backup when it fails too", async () => {
    const { fetcher } = rpcs({ [PRIMARY]: { status: 503 }, [BACKUP]: { status: 502 } });
    await expect(jsonRpc(PRIMARY, fetcher, BACKUP).call("eth_blockNumber", [])).rejects.toThrow(`eth_blockNumber: ${BACKUP} answered HTTP 502`);
  });
});

describe("a cron step on a failing primary", () => {
  it("indexes the chain through the backup, asking the primary once", async () => {
    const chain = new FakeChain().log(SEASON, SEASON_ADDRESS, 101, "SeasonOpened", [1n, ALICE, `0x${"00".repeat(32)}`, 10n, 20n]);
    const asked: string[] = [];
    const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
      asked.push(url);
      if (url === PRIMARY) return new Response("unavailable", { status: 503 });
      const body = JSON.parse(String(init.body)) as (Call & { params: unknown[] }) | (Call & { params: unknown[] })[];
      const answer = async ({ id, method, params }: Call & { params: unknown[] }) => ({ jsonrpc: "2.0", id, result: await chain.call(method, params) });
      return Response.json(Array.isArray(body) ? await Promise.all(body.map(answer)) : await answer(body));
    };
    const step = await followChain(memoryDatabase(), jsonRpc(PRIMARY, fetcher, BACKUP), CONFIG, 1_800_000_000);
    expect([step, asked.filter((url) => url === PRIMARY).length]).toEqual([{ kind: "indexed", from: 100, to: 129, events: 1 }, 1]);
  });
});
