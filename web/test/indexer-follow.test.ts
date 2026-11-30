// The season index's cron step (plan M5.28): it follows the chain from its cursor to
// `confirmations` behind the head, in bounded steps, stores each log once, keeps the input of each
// commit transaction, and rewinds when a reorg reaches its cursor.

import { describe, expect, it } from "vitest";
import { followChain } from "../indexer/follow";
import { readCursor, storeStep } from "../indexer/store";
import { memoryDatabase } from "./d1";
import { ALICE, BOB, CHALLENGE, CHALLENGE_ADDRESS, CONFIG, FakeChain, OLD_SEASON_ADDRESS, SEASON, SEASON_ADDRESS } from "./indexer";

const NOW = 1_800_000_000;
const COMMIT_TX = `0x${"77".repeat(32)}`;
const INPUT = "0xc0ffee";

function seasonChain(): FakeChain {
  return new FakeChain()
    .log(SEASON, SEASON_ADDRESS, 101, "SeasonOpened", [1n, ALICE, `0x${"00".repeat(32)}`, 10n, 20n])
    .log(CHALLENGE, CHALLENGE_ADDRESS, 105, "RunStarted", [1n, ALICE, 1n, `0x${"00".repeat(32)}`])
    .log(CHALLENGE, CHALLENGE_ADDRESS, 112, "RunStarted", [2n, BOB, 1n, `0x${"00".repeat(32)}`])
    .commit(150, 1n, INPUT, COMMIT_TX)
    .log(SEASON, OLD_SEASON_ADDRESS, 193, "Claimed", [1n, BOB, 3n]);
}

const count = (db: ReturnType<typeof memoryDatabase>, table: string) => (db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

/** Steps until the index is up to date. */
async function catchUp(db: ReturnType<typeof memoryDatabase>, chain: FakeChain): Promise<void> {
  for (let step = 0; step < 20; step++) if ((await followChain(db, chain, CONFIG, NOW)).kind === "up to date") return;
  throw new Error("the index did not catch up in 20 steps");
}

describe("a cron step", () => {
  it("starts at the start block and spans at most its chunks", async () => {
    expect(await followChain(memoryDatabase(), seasonChain(), CONFIG, NOW)).toEqual({ kind: "indexed", from: 100, to: 129, events: 3 });
  });

  it("reads each chunk with one eth_getLogs over every indexed contract", async () => {
    const chain = seasonChain();
    await followChain(memoryDatabase(), chain, CONFIG, NOW);
    expect(chain.calls.filter((call) => call.startsWith("eth_getLogs"))).toEqual(["eth_getLogs 100-109", "eth_getLogs 110-119", "eth_getLogs 120-129"]);
  });

  it("moves the cursor to the last block it read, with its hash and time", async () => {
    const db = memoryDatabase();
    const chain = seasonChain();
    await followChain(db, chain, CONFIG, NOW);
    expect(await readCursor(db)).toEqual({ blockNumber: 129, blockHash: chain.hashOf(129), blockTimestamp: 1_000_129, indexedAt: NOW });
  });

  it("stays `confirmations` blocks behind the head", async () => {
    const db = memoryDatabase();
    await catchUp(db, seasonChain());
    expect((await readCursor(db))?.blockNumber).toBe(195);
  });

  it("reports up to date when no block is old enough", async () => {
    const db = memoryDatabase();
    const chain = seasonChain();
    await catchUp(db, chain);
    expect(await followChain(db, chain, CONFIG, NOW)).toEqual({ kind: "up to date", head: 200, cursor: 195 });
  });

  it("indexes the logs of every generation", async () => {
    const db = memoryDatabase();
    await catchUp(db, seasonChain());
    expect(db.sqlite.prepare("SELECT name, address FROM events ORDER BY block_number").all().map((row) => ({ ...row }))).toEqual([
      { name: "SeasonOpened", address: SEASON_ADDRESS },
      { name: "RunStarted", address: CHALLENGE_ADDRESS },
      { name: "RunStarted", address: CHALLENGE_ADDRESS },
      { name: "RunCommitted", address: CHALLENGE_ADDRESS },
      { name: "Claimed", address: OLD_SEASON_ADDRESS },
    ]);
  });

  it("stores the input of a RunCommitted's transaction", async () => {
    const db = memoryDatabase();
    await catchUp(db, seasonChain());
    expect({ ...db.sqlite.prepare("SELECT * FROM commit_transactions").get() }).toEqual({ tx_hash: COMMIT_TX, block_number: 150, to_address: CHALLENGE_ADDRESS, input: INPUT });
  });
});

describe("writes", () => {
  it("store a log once, however often its blocks are indexed", async () => {
    const db = memoryDatabase();
    const chain = seasonChain();
    await catchUp(db, chain);
    db.sqlite.exec("DELETE FROM cursor");
    await catchUp(db, chain);
    expect([count(db, "events"), count(db, "commit_transactions")]).toEqual([5, 1]);
  });

  it("leave the cursor where it was when the step fails", async () => {
    const db = memoryDatabase();
    const failing = { ...seasonChain(), call: async () => Promise.reject(new Error("the RPC is down")) } as unknown as FakeChain;
    await expect(followChain(db, failing, CONFIG, NOW)).rejects.toThrow("the RPC is down");
    expect(await readCursor(db)).toBeUndefined();
  });

  it("are all or nothing within a step", async () => {
    const db = memoryDatabase();
    const claimed = { txHash: "0x02", logIndex: 0, blockNumber: 100, blockHash: "0x01", address: SEASON_ADDRESS, name: "Claimed", runId: null, season: 1, player: null, args: {} };
    const brokenCursor = { blockNumber: 100, blockHash: null as unknown as string, blockTimestamp: 1, indexedAt: NOW };
    await expect(storeStep(db, [claimed], [], brokenCursor)).rejects.toThrow();
    expect([count(db, "events"), await readCursor(db)]).toEqual([0, undefined]);
  });
});

describe("a reorg", () => {
  it("that changed the cursor's block rewinds `confirmations` blocks", async () => {
    const db = memoryDatabase();
    const chain = seasonChain();
    await catchUp(db, chain);
    chain.fork = "b";
    expect(await followChain(db, chain, CONFIG, NOW)).toEqual({ kind: "rewound", from: 195, to: 190 });
  });

  it("deletes what was stored above the rewound cursor", async () => {
    const db = memoryDatabase();
    const chain = seasonChain();
    await catchUp(db, chain);
    chain.fork = "b";
    await followChain(db, chain, CONFIG, NOW);
    expect(db.sqlite.prepare("SELECT name FROM events WHERE block_number > 190").all()).toEqual([]);
  });

  it("is followed again on the new fork, with the logs it moved", async () => {
    const db = memoryDatabase();
    const chain = seasonChain();
    await catchUp(db, chain);
    chain.fork = "b";
    const claimed = chain.logs.pop();
    if (claimed === undefined) throw new Error("no log to move");
    chain.logs.push({ ...claimed, blockNumber: 192 });
    await catchUp(db, chain);
    expect([(await readCursor(db))?.blockHash, db.sqlite.prepare("SELECT block_number FROM events WHERE name = 'Claimed'").all().map(({ block_number }) => block_number)]).toEqual([chain.hashOf(195), [192]]);
  });

  it("below the start block starts the index over", async () => {
    const db = memoryDatabase();
    const chain = seasonChain();
    chain.head = 107;
    await catchUp(db, chain);
    chain.fork = "b";
    await followChain(db, chain, CONFIG, NOW);
    expect([await readCursor(db), count(db, "events")]).toEqual([undefined, 0]);
  });
});
