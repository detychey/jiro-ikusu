// The RPC proxy's request handler (plan M5.27): a read-only JSON-RPC endpoint for the site's own
// pages, in front of the operator's provider in the RPC_UPSTREAM secret. It takes a POST of one
// call or a batch of at most RPC_BATCH_MAX, from the site's origin, of the methods the pages read
// the chain with, and logs and calls of the deployed contracts only. An eth_getLogs over more
// blocks than the upstream allows in one call (logChunkBlocksOf: 10 on Alchemy's free tier) goes
// to the public RPC in PUBLIC_RPC instead, which allows LOG_CHUNK_BLOCKS. Answers that cannot
// change, logs and blocks at least FINAL_DEPTH blocks below the head, are kept in the edge cache,
// keyed by the call's method and parameters, so that every visitor of the season page shares them.

import { LOG_CHUNK_BLOCKS, logChunkBlocksOf, RPC_BATCH_MAX } from "./limits";

/** The methods the pages call through readOnlyProvider; never one that sends a transaction. */
export const ALLOWED_METHODS: ReadonlySet<string> = new Set([
  "eth_chainId",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getLogs",
  "eth_call",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getBalance",
  "eth_gasPrice",
]);
/** Blocks this far below the head are final for the cache: about 5 minutes on Arbitrum Sepolia. */
export const FINAL_DEPTH = 1_200;
/** The largest body the handler reads: a full batch of eth_getLogs calls fits. */
export const MAX_BODY_BYTES = 65_536;
/** How long the head block number is reused, in milliseconds. */
export const HEAD_TTL_MS = 2_000;

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface RpcEnv {
  /** The operator's provider URL, with its key: a secret the owner sets on the Worker. */
  RPC_UPSTREAM?: string;
  /** The network's public RPC, from wrangler.toml: eth_getLogs wider than the upstream allows. */
  PUBLIC_RPC: string;
  /** The one origin whose pages may call, from wrangler.toml. */
  ALLOWED_ORIGIN: string;
  RATE_LIMIT: RateLimiter;
}

/** The part of the Cache API the handler uses: caches.default, in the Worker. */
export interface EdgeCache {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, response: Response): Promise<void>;
}

export interface RpcDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  cache: EdgeCache;
  now: () => number;
}

interface Call {
  jsonrpc: "2.0";
  id: number | string;
  method: string;
  params: unknown[];
}

type Answer = { jsonrpc: "2.0"; id: number | string } & ({ result: unknown } | { error: unknown });

class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function reply(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

const QUANTITY = /^0x(0|[1-9a-f][0-9a-f]*)$/;

/** The block number of a hex quantity, or undefined for a tag such as "latest". */
function blockNumberOf(value: unknown): number | undefined {
  return typeof value === "string" && QUANTITY.test(value) ? Number.parseInt(value, 16) : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function checkAddresses(where: string, value: unknown, allowed: ReadonlySet<string>): void {
  const addresses = Array.isArray(value) ? value : [value];
  if (addresses.length === 0 || !addresses.every((address) => typeof address === "string" && allowed.has(address.toLowerCase()))) {
    throw new Refusal(403, `${where} reads only the deployed contracts`);
  }
}

/** `input` as a call this proxy serves, or a Refusal that says why not. */
export function checkCall(input: unknown, allowed: ReadonlySet<string>): Call {
  if (!isObject(input) || input.jsonrpc !== "2.0") throw new Refusal(400, "a call is a JSON-RPC 2.0 object");
  const { id, method, params = [] } = input;
  if (typeof id !== "number" && typeof id !== "string") throw new Refusal(400, "a call needs an id");
  if (typeof method !== "string" || !ALLOWED_METHODS.has(method)) throw new Refusal(403, `the method ${String(method).slice(0, 40)} is not served here`);
  if (!Array.isArray(params)) throw new Refusal(400, "a call's params are a list");
  if (method === "eth_call") {
    const [transaction] = params;
    checkAddresses("eth_call", isObject(transaction) ? transaction.to : undefined, allowed);
  }
  if (method === "eth_getLogs") {
    const [filter] = params;
    if (!isObject(filter)) throw new Refusal(400, "eth_getLogs takes a filter");
    checkAddresses("eth_getLogs", filter.address, allowed);
    const [from, to] = [blockNumberOf(filter.fromBlock), blockNumberOf(filter.toBlock)];
    if (from === undefined || to === undefined || to < from || to - from + 1 > LOG_CHUNK_BLOCKS) {
      throw new Refusal(400, `eth_getLogs spans block numbers, at most ${LOG_CHUNK_BLOCKS} of them`);
    }
  }
  return { jsonrpc: "2.0", id, method, params };
}

/** The blocks an eth_getLogs call spans; 0 for any other call. checkCall has checked its range. */
function logBlocksOf(call: Call): number {
  const [filter] = call.params;
  if (call.method !== "eth_getLogs" || !isObject(filter)) return 0;
  return (blockNumberOf(filter.toBlock) ?? 0) - (blockNumberOf(filter.fromBlock) ?? 0) + 1;
}

/** The block a call's answer is fixed by, if the answer can never change once that block is final. */
export function fixedBy(call: Call): number | undefined {
  const [first] = call.params;
  if (call.method === "eth_getLogs" && isObject(first)) return blockNumberOf(first.toBlock);
  if (call.method === "eth_getBlockByNumber") return blockNumberOf(first);
  return undefined;
}

async function cacheKey(origin: string, call: Call): Promise<Request> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([call.method, call.params])));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return new Request(`${origin}/api/rpc/cache/${hex}`);
}

/** The handler of a Worker that serves the contracts at `addresses`; it keeps the head block number between requests. */
export function rpcHandler(addresses: readonly string[]): (request: Request, env: RpcEnv, deps: RpcDeps) => Promise<Response> {
  const allowed = new Set(addresses.map((address) => address.toLowerCase()));
  let head: { number: number; readAt: number } | undefined;

  async function send(upstream: string, deps: RpcDeps, calls: Call[]): Promise<Map<number | string, Answer>> {
    let response: Response;
    try {
      response = await deps.fetch(upstream, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calls) });
    } catch (error) {
      // Only the error's name: a message may quote the upstream URL, which embeds the key.
      console.error(`rpc: the upstream request failed (${(error as Error).name})`);
      throw new Refusal(502, "the upstream RPC did not answer");
    }
    if (!response.ok) throw new Refusal(response.status === 429 ? 429 : 502, `the upstream RPC answered HTTP ${response.status}`);
    const answers: unknown = await response.json().catch(() => undefined);
    const list = Array.isArray(answers) ? answers : [answers];
    const byId = new Map<number | string, Answer>();
    for (const answer of list) if (isObject(answer) && (typeof answer.id === "number" || typeof answer.id === "string")) byId.set(answer.id, answer as Answer);
    if (calls.some((call) => !byId.has(call.id))) throw new Refusal(502, "the upstream RPC left calls unanswered");
    return byId;
  }

  async function headNumber(upstream: string, deps: RpcDeps): Promise<number> {
    if (head !== undefined && deps.now() - head.readAt < HEAD_TTL_MS) return head.number;
    const answer = (await send(upstream, deps, [{ jsonrpc: "2.0", id: 0, method: "eth_blockNumber", params: [] }])).get(0);
    const number = answer !== undefined && "result" in answer ? blockNumberOf(answer.result) : undefined;
    if (number === undefined) throw new Refusal(502, "the upstream RPC gave no head block");
    head = { number, readAt: deps.now() };
    return number;
  }

  async function serve(request: Request, env: RpcEnv, deps: RpcDeps): Promise<Response> {
    if (request.method !== "POST") return reply(405, { error: "send JSON-RPC calls with POST" }, { Allow: "POST" });
    if (request.headers.get("Origin") !== env.ALLOWED_ORIGIN) return reply(403, { error: "this RPC serves the site's own pages only" });
    if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) return reply(415, { error: "the calls must be JSON" });
    const upstream = env.RPC_UPSTREAM?.trim() ?? "";
    if (!URL.canParse(upstream)) return reply(503, { error: "the upstream RPC is not configured on the server" });
    const address = request.headers.get("CF-Connecting-IP");
    if (address === null) return reply(400, { error: "the request has no client address" });
    if (!(await env.RATE_LIMIT.limit({ key: address })).success) return reply(429, { error: "too many calls from your address" });

    const body = await request.text();
    if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) return reply(413, { error: "the calls are too large" });
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      return reply(400, { error: "the calls are not valid JSON" });
    }
    const batch = Array.isArray(input);
    const inputs: unknown[] = Array.isArray(input) ? input : [input];
    if (inputs.length === 0 || inputs.length > RPC_BATCH_MAX) return reply(400, { error: `a batch holds 1 to ${RPC_BATCH_MAX} calls` });
    const calls = inputs.map((call) => checkCall(call, allowed));
    if (new Set(calls.map(({ id }) => id)).size !== calls.length) return reply(400, { error: "the calls' ids repeat" });

    const origin = new URL(request.url).origin;
    const finalBlock = calls.some((call) => fixedBy(call) !== undefined) ? (await headNumber(upstream, deps)) - FINAL_DEPTH : -1;
    const keys = await Promise.all(calls.map((call) => ((fixedBy(call) ?? Infinity) <= finalBlock ? cacheKey(origin, call) : undefined)));
    const answers = new Map<number | string, Answer>();
    await Promise.all(
      calls.map(async (call, i) => {
        const key = keys[i];
        const cached = key === undefined ? undefined : await deps.cache.match(key);
        if (cached !== undefined) answers.set(call.id, { jsonrpc: "2.0", id: call.id, result: await cached.json() });
      }),
    );
    const missing = calls.filter((call) => !answers.has(call.id));
    if (missing.length > 0) {
      const upstreamLogBlocks = logChunkBlocksOf(upstream);
      const wide = missing.filter((call) => logBlocksOf(call) > upstreamLogBlocks);
      const narrow = missing.filter((call) => logBlocksOf(call) <= upstreamLogBlocks);
      const routes: [string, Call[]][] = [
        [upstream, narrow],
        [env.PUBLIC_RPC, wide],
      ];
      const fetched = new Map<number | string, Answer>();
      for (const answered of await Promise.all(routes.filter(([, routed]) => routed.length > 0).map(([url, routed]) => send(url, deps, routed)))) {
        for (const [id, answer] of answered) fetched.set(id, answer);
      }
      for (const [i, call] of calls.entries()) {
        const answer = fetched.get(call.id);
        if (answer === undefined) continue;
        answers.set(call.id, answer);
        const key = keys[i];
        if (key !== undefined && "result" in answer && answer.result !== null) {
          await deps.cache.put(key, Response.json(answer.result, { headers: { "Cache-Control": "public, max-age=31536000, immutable" } }));
        }
      }
    }
    const ordered = calls.map((call) => answers.get(call.id));
    return reply(200, batch ? ordered : ordered[0]);
  }

  return async (request, env, deps) => {
    try {
      return await serve(request, env, deps);
    } catch (error) {
      if (error instanceof Refusal) return reply(error.status, { error: error.message });
      throw error;
    }
  };
}

/** Every address a deployment record's generations hold (deployments/README.md): their contracts,
 *  and their operator and treasury, which hold no code to call and emit no log. */
export function recordAddresses(record: { generations: Record<string, unknown>[] }): string[] {
  return record.generations.flatMap((generation) =>
    Object.values(generation).filter((value): value is string => typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value)),
  );
}
