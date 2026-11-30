// The RPC proxy (plan M5.27): the handler of rpc/, with its upstream and edge cache stubbed, and
// the pages' provider, which reads through the proxy and falls back to the public RPC.

import { FetchRequest } from "ethers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FINAL_DEPTH, recordAddresses, type RpcDeps, type RpcEnv, rpcHandler } from "../rpc/handler";
import { LOG_CHUNK_BLOCKS, logChunkBlocksOf, RPC_BATCH_MAX } from "../rpc/limits";
import { ARBITRUM_SEPOLIA, LOCAL, PROXY_PAUSE_MS, ProxiedRpcProvider, readOnlyProvider } from "../src/chain/networks";

const ORIGIN = "https://jiro-ikusu.win";
const UPSTREAM = "https://arb-sepolia.g.alchemy.com/v2/secret-key";
const PUBLIC = "https://sepolia-rollup.arbitrum.io/rpc";
const SEASON = "0xD30587EE0c7b2f20dcE601911D3d23F7Eb3d2Ba8";
const STRANGER = "0x00000000000000000000000000000000000000aa";
const HEAD = 100_000;
const hex = (n: number) => `0x${n.toString(16)}`;

const env = (overrides: Partial<RpcEnv> = {}): RpcEnv => ({
  RPC_UPSTREAM: UPSTREAM,
  PUBLIC_RPC: PUBLIC,
  ALLOWED_ORIGIN: ORIGIN,
  RATE_LIMIT: { limit: async () => ({ success: true }) },
  ...overrides,
});

/** The upstream and the public RPC, which answer eth_blockNumber with HEAD and any other call with
 *  its method's name, and record the methods of each request, the public RPC's prefixed with
 *  "public "; and a Map that stands in for the edge cache. */
function stubs() {
  const requests: string[][] = [];
  const stored = new Map<string, string>();
  const deps: RpcDeps = {
    fetch: async (url, init) => {
      if (url !== UPSTREAM && url !== PUBLIC) throw new Error(`fetched ${url}`);
      const calls = JSON.parse(String(init.body)) as { id: number; method: string }[];
      requests.push(calls.map(({ method }) => (url === PUBLIC ? `public ${method}` : method)));
      return Response.json(calls.map(({ id, method }) => ({ jsonrpc: "2.0", id, result: method === "eth_blockNumber" ? hex(HEAD) : method })));
    },
    cache: {
      match: async (key) => (stored.has(key.url) ? new Response(stored.get(key.url)) : undefined),
      put: async (key, response) => void stored.set(key.url, await response.text()),
    },
    now: () => 0,
  };
  return { deps, requests, stored };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/rpc`, {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7", ...headers },
    body: JSON.stringify(body),
  });

const call = (method: string, params: unknown[] = [], id = 1) => ({ jsonrpc: "2.0", id, method, params });
const logsCall = (from: number, to: number, address: unknown = SEASON) => call("eth_getLogs", [{ address, topics: [], fromBlock: hex(from), toBlock: hex(to) }]);

describe("the RPC proxy", () => {
  const handle = rpcHandler([SEASON]);

  it("answers an allowed call through the upstream", async () => {
    const response = await handle(post(call("eth_chainId")), env(), stubs().deps);
    expect(await response.json()).toEqual({ jsonrpc: "2.0", id: 1, result: "eth_chainId" });
  });

  it("answers a batch in its order", async () => {
    const response = await handle(post([call("eth_gasPrice", [], 2), call("eth_chainId", [], 1)]), env(), stubs().deps);
    expect(((await response.json()) as { id: number }[]).map(({ id }) => id)).toEqual([2, 1]);
  });

  it("refuses a method that sends a transaction", async () => {
    expect((await handle(post(call("eth_sendRawTransaction", ["0x00"])), env(), stubs().deps)).status).toBe(403);
  });

  it("refuses a method the pages do not call", async () => {
    expect((await handle(post(call("debug_traceTransaction", ["0x00"])), env(), stubs().deps)).status).toBe(403);
  });

  it("refuses an eth_call to a contract outside the deployment record", async () => {
    expect((await handle(post(call("eth_call", [{ to: STRANGER, data: "0x" }, "latest"])), env(), stubs().deps)).status).toBe(403);
  });

  it("takes an eth_call to a deployed contract, whatever its address's case", async () => {
    expect((await handle(post(call("eth_call", [{ to: SEASON.toLowerCase(), data: "0x" }, "latest"])), env(), stubs().deps)).status).toBe(200);
  });

  it("refuses eth_getLogs of an address outside the deployment record", async () => {
    expect((await handle(post(logsCall(1, 10, [SEASON, STRANGER])), env(), stubs().deps)).status).toBe(403);
  });

  it("refuses eth_getLogs without an address", async () => {
    expect((await handle(post(logsCall(1, 10, [])), env(), stubs().deps)).status).toBe(403);
  });

  it("refuses eth_getLogs over more blocks than a chunk", async () => {
    expect((await handle(post(logsCall(1, LOG_CHUNK_BLOCKS + 1)), env(), stubs().deps)).status).toBe(400);
  });

  it("refuses eth_getLogs up to a block tag", async () => {
    expect((await handle(post(call("eth_getLogs", [{ address: SEASON, fromBlock: "0x1", toBlock: "latest" }])), env(), stubs().deps)).status).toBe(400);
  });

  it("refuses a batch larger than the cap", async () => {
    const batch = Array.from({ length: RPC_BATCH_MAX + 1 }, (_, i) => call("eth_chainId", [], i));
    expect((await handle(post(batch), env(), stubs().deps)).status).toBe(400);
  });

  it("refuses a batch whose ids repeat", async () => {
    expect((await handle(post([call("eth_chainId"), call("eth_gasPrice")]), env(), stubs().deps)).status).toBe(400);
  });

  it("refuses a page of another origin", async () => {
    expect((await handle(post(call("eth_chainId"), { Origin: "https://example.com" }), env(), stubs().deps)).status).toBe(403);
  });

  it("refuses a GET", async () => {
    expect((await handle(new Request(`${ORIGIN}/api/rpc`), env(), stubs().deps)).status).toBe(405);
  });

  it("answers 503 when the upstream secret is not set", async () => {
    expect((await handle(post(call("eth_chainId")), env({ RPC_UPSTREAM: undefined }), stubs().deps)).status).toBe(503);
  });

  it("answers 503 when the upstream secret is empty", async () => {
    expect((await handle(post(call("eth_chainId")), env({ RPC_UPSTREAM: " " }), stubs().deps)).status).toBe(503);
  });

  it("answers 429 past the client's rate", async () => {
    const limited = env({ RATE_LIMIT: { limit: async () => ({ success: false }) } });
    expect((await handle(post(call("eth_chainId")), limited, stubs().deps)).status).toBe(429);
  });

  it("answers 429 when the upstream does", async () => {
    const deps = { ...stubs().deps, fetch: async () => new Response("slow down", { status: 429 }) };
    expect((await handle(post(call("eth_chainId")), env(), deps)).status).toBe(429);
  });

  it("never names the upstream in its answer when the upstream fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const deps = { ...stubs().deps, fetch: async () => Promise.reject(new TypeError(`fetch failed: ${UPSTREAM}`)) };
    expect(await (await handle(post(call("eth_chainId")), env(), deps)).text()).not.toContain("secret-key");
  });

  it("caches eth_getLogs that ends at least FINAL_DEPTH blocks below the head", async () => {
    const { deps, stored } = stubs();
    await rpcHandler([SEASON])(post(logsCall(HEAD - FINAL_DEPTH - 10, HEAD - FINAL_DEPTH)), env(), deps);
    expect(stored.size).toBe(1);
  });

  it("does not cache eth_getLogs that ends nearer the head", async () => {
    const { deps, stored } = stubs();
    await rpcHandler([SEASON])(post(logsCall(HEAD - FINAL_DEPTH - 5, HEAD - FINAL_DEPTH + 1)), env(), deps);
    expect(stored.size).toBe(0);
  });

  it("caches a block by a number at least FINAL_DEPTH blocks below the head", async () => {
    const { deps, stored } = stubs();
    await rpcHandler([SEASON])(post(call("eth_getBlockByNumber", [hex(HEAD - FINAL_DEPTH), false])), env(), deps);
    expect(stored.size).toBe(1);
  });

  it("does not cache the latest block", async () => {
    const { deps, stored } = stubs();
    await rpcHandler([SEASON])(post(call("eth_getBlockByNumber", ["latest", false])), env(), deps);
    expect(stored.size).toBe(0);
  });

  it("sends eth_getLogs within the upstream's block cap to the upstream", async () => {
    const { deps, requests } = stubs();
    await rpcHandler([SEASON])(post(logsCall(1, 10)), env(), deps);
    expect(requests.flat()).toContain("eth_getLogs");
  });

  it("sends eth_getLogs wider than the upstream's block cap to the public RPC", async () => {
    const { deps, requests } = stubs();
    await rpcHandler([SEASON])(post(logsCall(1, LOG_CHUNK_BLOCKS)), env(), deps);
    expect(requests.flat().filter((method) => method.endsWith("eth_getLogs"))).toEqual(["public eth_getLogs"]);
  });

  it("answers 503 when the upstream secret is not a URL", async () => {
    expect((await handle(post(call("eth_chainId")), env({ RPC_UPSTREAM: "not a url" }), stubs().deps)).status).toBe(503);
  });

  it("answers a cached call again without the upstream, under the new call's id", async () => {
    const { deps, requests } = stubs();
    const proxy = rpcHandler([SEASON]);
    await proxy(post(logsCall(1, 10)), env(), deps);
    const again = await proxy(post({ ...logsCall(1, 10), id: 7 }), env(), deps);
    expect({ answer: await again.json(), getLogs: requests.flat().filter((method) => method === "eth_getLogs").length }).toEqual({
      answer: { jsonrpc: "2.0", id: 7, result: "eth_getLogs" },
      getLogs: 1,
    });
  });

  it("reads the head once for calls within its time to live", async () => {
    const { deps, requests } = stubs();
    const proxy = rpcHandler([SEASON]);
    await proxy(post(logsCall(1, 10)), env(), deps);
    await proxy(post(logsCall(11, 20)), env(), deps);
    expect(requests.flat().filter((method) => method === "eth_blockNumber").length).toBe(1);
  });

  it("serves every address the deployment record holds", () => {
    expect(recordAddresses({ generations: [{ Season: SEASON, backend: "zk", seasons: {} }] })).toEqual([SEASON]);
  });
});

describe("the blocks of one eth_getLogs call", () => {
  it("are 10 on Alchemy's Arbitrum Sepolia endpoint, whose free tier caps them", () => {
    expect(logChunkBlocksOf("https://arb-sepolia.g.alchemy.com/v2/")).toBe(10);
  });

  it("are LOG_CHUNK_BLOCKS on the public RPC", () => {
    expect(logChunkBlocksOf(PUBLIC)).toBe(LOG_CHUNK_BLOCKS);
  });
});

describe("the pages' provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** fetch stubbed, with the proxy answering with `proxy`; records each URL fetched. */
  function stubFetch(proxy: () => Promise<Response>) {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      urls.push(request.url);
      if (request.url.endsWith("/api/rpc")) return proxy();
      throw new Error(`fetched ${request.url}`);
    });
    return urls;
  }

  /** The public RPC, stubbed: it answers every call with block 7. */
  function publicRpc(): FetchRequest {
    const request = new FetchRequest(ARBITRUM_SEPOLIA.rpcUrls[0] as string);
    request.getUrlFunc = async (sent) => {
      const calls = [JSON.parse(new TextDecoder().decode(sent.body ?? undefined))].flat() as { id: number }[];
      const body = new TextEncoder().encode(JSON.stringify(calls.map(({ id }) => ({ jsonrpc: "2.0", id, result: "0x7" }))));
      return { statusCode: 200, statusMessage: "OK", headers: { "content-type": "application/json" }, body };
    };
    return request;
  }

  const provider = (now = () => 0) => new ProxiedRpcProvider(`${ORIGIN}/api/rpc`, publicRpc(), ARBITRUM_SEPOLIA.chainId, now);

  it("reads through the proxy", async () => {
    stubFetch(async () => Response.json([{ jsonrpc: "2.0", id: 1, result: "0x9" }]));
    expect(await provider().getBlockNumber()).toBe(9);
  });

  it("falls back to the public RPC on a 5xx", async () => {
    stubFetch(async () => new Response("down", { status: 503 }));
    expect(await provider().getBlockNumber()).toBe(7);
  });

  it("falls back to the public RPC on a 429", async () => {
    stubFetch(async () => new Response("slow down", { status: 429 }));
    expect(await provider().getBlockNumber()).toBe(7);
  });

  it("falls back to the public RPC on a network error", async () => {
    stubFetch(async () => Promise.reject(new TypeError("failed to fetch")));
    expect(await provider().getBlockNumber()).toBe(7);
  });

  it("falls back to the public RPC on a page that is not JSON-RPC, as a preview's", async () => {
    stubFetch(async () => new Response("<!doctype html>", { status: 200 }));
    expect(await provider().getBlockNumber()).toBe(7);
  });

  it("leaves the proxy alone for a while after it failed", async () => {
    const urls = stubFetch(async () => new Response("down", { status: 503 }));
    let now = 0;
    const reader = provider(() => now);
    await reader.getBlockNumber();
    now = PROXY_PAUSE_MS - 1;
    await reader.send("eth_gasPrice", []);
    expect(urls.filter((url) => url.endsWith("/api/rpc")).length).toBe(1);
  });

  it("reads through the proxy on Arbitrum Sepolia from a page of the site", () => {
    expect(readOnlyProvider(ARBITRUM_SEPOLIA, ORIGIN)).toBeInstanceOf(ProxiedRpcProvider);
  });

  it("reads the public RPC alone without a page", () => {
    expect(readOnlyProvider(ARBITRUM_SEPOLIA, undefined)).not.toBeInstanceOf(ProxiedRpcProvider);
  });

  it("reads the local chain without a proxy", () => {
    expect(readOnlyProvider(LOCAL, ORIGIN)).not.toBeInstanceOf(ProxiedRpcProvider);
  });
});
