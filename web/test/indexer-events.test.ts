// The season index's events (plan M5.28): their topics are the keccak256 of their signatures, the
// current ones are the contracts' own, and logs decode word by word as ethers decodes them.

import { id, Interface } from "ethers";
import { describe, expect, it } from "vitest";
import { generationsOf, indexerConfig, kindOf, startBlockOf } from "../indexer/config";
import { decodeLog, EVENTS, type RpcLog } from "../indexer/events";
import { jsonRpc } from "../indexer/rpc";
import arbitrumSepolia from "../../deployments/arbitrum-sepolia.json";
import { ALICE, CHALLENGE, CHALLENGE_ADDRESS, CONFIG, SEASON, SEASON_ADDRESS } from "./indexer";

const rpcLog = (address: string, encoded: { topics: string[]; data: string }): RpcLog => ({
  address,
  ...encoded,
  blockNumber: "0x10",
  blockHash: `0x${"ab".repeat(32)}`,
  transactionHash: `0x${"cd".repeat(32)}`,
  logIndex: "0x2",
});
const kind = (address: string) => kindOf(CONFIG, address);

describe("the indexed events", () => {
  it.each(EVENTS.map((spec) => [spec.signature, spec.topic]))("%s has the topic of its signature", (signature, topic) => {
    expect(id(signature)).toBe(topic);
  });

  it("include every current event the season index keeps, as the contracts declare them", () => {
    const current = ["RunStarted", "RunRevealed", "RunCommitted", "RunSettled", "RunLate"].map((name) => CHALLENGE.getEvent(name)?.topicHash);
    const seasons = ["SeasonOpened", "TicketsAdded", "SeasonClosed", "Claimed"].map((name) => SEASON.getEvent(name)?.topicHash);
    expect(EVENTS.map(({ topic }) => topic)).toEqual(expect.arrayContaining([...current, ...seasons]));
  });
});

describe("a log", () => {
  it("decodes its indexed and data arguments", () => {
    const log = rpcLog(CHALLENGE_ADDRESS, CHALLENGE.encodeEventLog("RunStarted", [7n, ALICE, 2n, `0x${"ee".repeat(32)}`]));
    expect(decodeLog(log, kind)).toEqual({
      txHash: `0x${"cd".repeat(32)}`,
      logIndex: 2,
      blockNumber: 16,
      blockHash: `0x${"ab".repeat(32)}`,
      address: CHALLENGE_ADDRESS,
      name: "RunStarted",
      runId: 7,
      season: 2,
      player: ALICE,
      args: { runId: "7", player: ALICE, season: "2", entropyId: `0x${"ee".repeat(32)}` },
    });
  });

  it("decodes generation 1's RunSettled, which has no tickets", () => {
    const legacy = new Interface(["event RunSettled(uint256 indexed runId, address indexed player, uint32 score, uint32 ticks, uint8 clears)"]);
    const log = rpcLog(CHALLENGE_ADDRESS, legacy.encodeEventLog("RunSettled", [3n, ALICE, 900n, 1200n, 4n]));
    expect(decodeLog(log, kind).args).toEqual({ runId: "3", player: ALICE, score: "900", ticks: "1200", clears: "4" });
  });

  it("keeps a uint beyond a safe integer as a decimal string", () => {
    const amount = 10n ** 30n;
    expect(decodeLog(rpcLog(SEASON_ADDRESS, SEASON.encodeEventLog("Claimed", [1n, ALICE, amount])), kind).args.amount).toBe(String(amount));
  });

  it("is refused from a contract that does not declare its event", () => {
    const log = rpcLog(SEASON_ADDRESS, CHALLENGE.encodeEventLog("RunRevealed", [1n, `0x${"11".repeat(32)}`, 5n]));
    expect(() => decodeLog(log, kind)).toThrow(`RunRevealed from ${SEASON_ADDRESS}, which is no indexed Challenge`);
  });

  it("is refused with an unknown first topic", () => {
    const log = rpcLog(SEASON_ADDRESS, SEASON.encodeEventLog("ChallengeBound", [CHALLENGE_ADDRESS]));
    expect(() => decodeLog(log, kind)).toThrow("has an unknown first topic");
  });
});

describe("the configuration", () => {
  const vars = { NETWORK: "arbitrum-sepolia", RPC_URL: "https://sepolia-rollup.arbitrum.io/rpc", BACKUP_RPC_URL: "https://arbitrum-sepolia-rpc.publicnode.com", START_BLOCK: "1", CONFIRMATIONS: "64", CHUNK_BLOCKS: "10000", MAX_CHUNKS_PER_STEP: "10" };

  it("indexes every generation of the network's deployment record", () => {
    expect(indexerConfig(vars).generations).toEqual(arbitrumSepolia.generations.map(({ Season, Challenge }) => ({ season: Season.toLowerCase(), challenge: Challenge.toLowerCase() })));
  });

  it("refuses a var that is not a positive integer", () => {
    expect(() => indexerConfig({ ...vars, CONFIRMATIONS: "0" })).toThrow('the Worker\'s var CONFIRMATIONS is "0", not a positive integer');
  });

  it("reads the backup RPC from its var", () => {
    expect(indexerConfig(vars).backupRpcUrl).toBe("https://arbitrum-sepolia-rpc.publicnode.com");
  });

  it("refuses a backup RPC that is not an http(s) URL", () => {
    expect(() => indexerConfig({ ...vars, BACKUP_RPC_URL: "" })).toThrow("the Worker's var BACKUP_RPC_URL is not an http(s) URL");
  });

  it("refuses a record of another network", () => {
    expect(() => generationsOf(arbitrumSepolia, "arbitrum-one")).toThrow("deployments/arbitrum-one.json is not arbitrum-one's deployment record");
  });
});

describe("JSON-RPC", () => {
  it("returns a batch's results in the order of its calls, whatever the order of the answers", async () => {
    const fetcher = async (_url: string, init: RequestInit) => {
      const calls = JSON.parse(String(init.body)) as { id: number }[];
      return Response.json(calls.map(({ id: callId }) => ({ jsonrpc: "2.0", id: callId, result: callId })).reverse());
    };
    expect(await jsonRpc("https://rpc.invalid", fetcher).batch([{ method: "a", params: [] }, { method: "b", params: [] }])).toEqual([1, 2]);
  });

  it("throws the RPC's error, naming the method", async () => {
    const fetcher = async () => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32005, message: "too many" } });
    await expect(jsonRpc("https://rpc.invalid", fetcher).call("eth_getLogs", [])).rejects.toThrow("eth_getLogs: the RPC answered error -32005: too many");
  });
});

describe("the start block", () => {
  const record = (...generations: object[]) => ({ network: "arbitrum-sepolia", chainId: 421614, generations });

  it("is the earliest season's open block when every season has one", () => {
    expect(startBlockOf(record({ seasons: { a: 1, b: 2 }, openBlocks: { a: 900, b: 700 } }), "arbitrum-sepolia", 5)).toBe(700);
  });

  it("is START_BLOCK while a season has no open block", () => {
    expect(startBlockOf(record({ seasons: { b: 2 }, openBlocks: { b: 700 } }, { seasons: { a: 1 } }), "arbitrum-sepolia", 500)).toBe(500);
  });

  it("is an open block below START_BLOCK", () => {
    expect(startBlockOf(record({ seasons: { b: 2 }, openBlocks: { b: 300 } }, { seasons: { a: 1 } }), "arbitrum-sepolia", 500)).toBe(300);
  });

  it("is START_BLOCK before any season opens", () => {
    expect(startBlockOf(record({ seasons: {} }), "arbitrum-sepolia", 500)).toBe(500);
  });

  it("refuses an open block that is not a block number", () => {
    expect(() => startBlockOf(record({ seasons: { a: 1 }, openBlocks: { a: "9" } }), "arbitrum-sepolia", 5)).toThrow("openBlocks.a is not a block number");
  });
});
