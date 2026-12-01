// The pages' backup RPC (plan M5.36): a request, or the calls of a batch, that the public RPC fails
// go to the backup with the same payload; a revert is the chain's answer and never fails over; the
// backup goes first for a minute after a failure, then the primary again.

import { FetchRequest, JsonRpcProvider } from "ethers";
import { describe, expect, it } from "vitest";
import { ARBITRUM_SEPOLIA, BACKUP_PREFERRED_MS, FailoverProvider, LOCAL, readOnlyProvider } from "../src/chain/networks";

const PRIMARY = "http://primary.test";
const BACKUP = "http://backup.test";
const REVERT_DATA = "0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000474657374";
const CALL = { to: "0x00000000000000000000000000000000000000c6", data: "0x12345678" };

interface Call {
  id: number;
  method: string;
}

/** How an RPC answers a request: an HTTP status for all of it, no answer, or an answer per call. */
type Rpc = { status: number } | "no answer" | ((call: Call) => object);

const result = (value: string) => ({ id }: Call) => ({ jsonrpc: "2.0", id, result: value });
const error = (failure: object) => ({ id }: Call) => ({ jsonrpc: "2.0", id, error: failure });
const LIMIT_EXCEEDED = error({ code: -32005, message: "limit exceeded" });

/** A fake transport to RPCs that `rpcs` names; `sent` holds, by URL, the methods of each request. */
function transport(rpcs: Record<string, Rpc>) {
  const sent: Record<string, string[][]> = { [PRIMARY]: [], [BACKUP]: [] };
  const request = (url: string) => {
    const fetchRequest = new FetchRequest(url);
    fetchRequest.getUrlFunc = async (req) => {
      const body = JSON.parse(new TextDecoder().decode(req.body ?? new Uint8Array())) as Call | Call[];
      const calls = Array.isArray(body) ? body : [body];
      sent[url]?.push(calls.map(({ method }) => method));
      const rpc = rpcs[url] as Rpc;
      if (rpc === "no answer") throw new TypeError("fetch failed");
      const [statusCode, answered] = typeof rpc === "function" ? [200, Array.isArray(body) ? calls.map(rpc) : rpc(body)] : [rpc.status, "unavailable"];
      return { statusCode, statusMessage: String(statusCode), headers: {}, body: new TextEncoder().encode(JSON.stringify(answered)) };
    };
    return fetchRequest;
  };
  return { sent, request };
}

let time = 0;
const clock = () => time;

function failover(rpcs: Record<string, Rpc>) {
  const { sent, request } = transport(rpcs);
  const provider = new FailoverProvider(request(PRIMARY), request(BACKUP), 421614, { staticNetwork: true, cacheTimeout: -1 }, clock);
  return { sent, provider };
}

describe("a request the primary RPC fails", () => {
  it.each<[string, Rpc]>([
    ["answers HTTP 503", { status: 503 }],
    ["answers HTTP 429, without waiting it out", { status: 429 }],
    ["does not answer", "no answer"],
    ["answers a rate limit", LIMIT_EXCEEDED],
    ["answers an internal timeout", error({ code: -32603, message: "request timeout" })],
  ])("is answered by the backup when the primary %s", async (_, primary) => {
    const { provider } = failover({ [PRIMARY]: primary, [BACKUP]: result("0x7") });
    expect(await provider.send("eth_gasPrice", [])).toBe("0x7");
  });

  it("is sent to the primary once", async () => {
    const { sent, provider } = failover({ [PRIMARY]: { status: 429 }, [BACKUP]: result("0x7") });
    await provider.send("eth_gasPrice", []);
    expect(sent[PRIMARY]).toEqual([["eth_gasPrice"]]);
  });

  it("fails with the backup's error when both fail", async () => {
    const { provider } = failover({ [PRIMARY]: "no answer", [BACKUP]: { status: 502 } });
    await expect(provider.send("eth_gasPrice", [])).rejects.toMatchObject({ code: "SERVER_ERROR", shortMessage: "server response 502 502" });
  });
});

describe("a batch", () => {
  const batched = (provider: JsonRpcProvider) => Promise.all([provider.send("eth_blockNumber", []), provider.send("eth_gasPrice", [])]);
  const primary = (call: Call) => (call.method === "eth_gasPrice" ? LIMIT_EXCEEDED(call) : result("0x1")(call));

  it("sends the backup only the calls that the primary failed", async () => {
    const { sent, provider } = failover({ [PRIMARY]: primary, [BACKUP]: result("0x7") });
    await batched(provider);
    expect(sent).toEqual({ [PRIMARY]: [["eth_blockNumber", "eth_gasPrice"]], [BACKUP]: [["eth_gasPrice"]] });
  });

  it("answers each call, from the primary or the backup", async () => {
    const { provider } = failover({ [PRIMARY]: primary, [BACKUP]: result("0x7") });
    expect(await batched(provider)).toEqual(["0x1", "0x7"]);
  });

  it("goes to the backup whole when the primary does not answer", async () => {
    const { sent, provider } = failover({ [PRIMARY]: "no answer", [BACKUP]: result("0x7") });
    await batched(provider);
    expect(sent[BACKUP]).toEqual([["eth_blockNumber", "eth_gasPrice"]]);
  });
});

describe("a revert", () => {
  it("is the primary's answer, which the backup is never asked for", async () => {
    const { sent, provider } = failover({ [PRIMARY]: error({ code: 3, message: "execution reverted", data: REVERT_DATA }), [BACKUP]: result("0x") });
    await expect(provider.call(CALL)).rejects.toMatchObject({ code: "CALL_EXCEPTION", data: REVERT_DATA });
    expect(sent[BACKUP]).toEqual([]);
  });
});

describe("after the primary failed", () => {
  async function failedOnce(): Promise<{ sent: Record<string, string[][]>; provider: FailoverProvider }> {
    time = 1_000_000;
    const rpcs: Record<string, Rpc> = { [PRIMARY]: { status: 503 }, [BACKUP]: result("0x7") };
    const { sent, provider } = failover(rpcs);
    await provider.send("eth_gasPrice", []);
    rpcs[PRIMARY] = result("0x1");
    sent[PRIMARY] = [];
    sent[BACKUP] = [];
    return { sent, provider };
  }

  it("asks the backup first during the cool-down", async () => {
    const { sent, provider } = await failedOnce();
    time += BACKUP_PREFERRED_MS - 1;
    await provider.send("eth_blockNumber", []);
    expect([sent[PRIMARY], sent[BACKUP]]).toEqual([[], [["eth_blockNumber"]]]);
  });

  it("asks the primary again after the cool-down", async () => {
    const { sent, provider } = await failedOnce();
    time += BACKUP_PREFERRED_MS;
    await provider.send("eth_blockNumber", []);
    expect([sent[PRIMARY], sent[BACKUP]]).toEqual([[["eth_blockNumber"]], []]);
  });
});

describe("the pages' provider", () => {
  it("fails over on a network with a backup RPC", () => {
    expect(readOnlyProvider(ARBITRUM_SEPOLIA)).toBeInstanceOf(FailoverProvider);
  });

  it("reads one RPC on a network without one", () => {
    expect(readOnlyProvider(LOCAL)).not.toBeInstanceOf(FailoverProvider);
  });

  it("keeps the backup out of the RPCs a wallet gets", () => {
    expect(ARBITRUM_SEPOLIA.rpcUrls).not.toContain(ARBITRUM_SEPOLIA.backupRpcUrl);
  });
});
