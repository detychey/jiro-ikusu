// The season index's read-only API (plan M5.28): the head, a season's totals and players, a
// player's runs, a run with its commit transaction, and a season's committed runs, each with the
// head it was read at, readable from any origin and cached briefly.

import { beforeAll, describe, expect, it } from "vitest";
import { handleApi, type IndexedSeason, MAX_AGE_SECONDS } from "../indexer/api";
import { followChain } from "../indexer/follow";
import { recordStep } from "../indexer/store";
import { memoryDatabase } from "./d1";
import { ALICE, BOB, CHALLENGE, CHALLENGE_ADDRESS, CONFIG, FakeChain, OLD_CHALLENGE_ADDRESS, SEASON, SEASON_ADDRESS } from "./indexer";

const NOW = 1_800_000_000;
const COMMIT_TX = `0x${"77".repeat(32)}`;
const INPUT = "0xc0ffee";
const NONCE = `0x${"99".repeat(32)}`;
const db = memoryDatabase();

beforeAll(async () => {
  const chain = new FakeChain()
    .log(SEASON, SEASON_ADDRESS, 101, "SeasonOpened", [1n, ALICE, `0x${"00".repeat(32)}`, 10n, 20n])
    .log(CHALLENGE, CHALLENGE_ADDRESS, 105, "RunStarted", [1n, ALICE, 1n, `0x${"00".repeat(32)}`])
    .log(CHALLENGE, CHALLENGE_ADDRESS, 112, "RunStarted", [2n, BOB, 1n, `0x${"00".repeat(32)}`])
    .log(CHALLENGE, CHALLENGE_ADDRESS, 113, "RunStarted", [3n, ALICE, 1n, `0x${"00".repeat(32)}`])
    .log(CHALLENGE, CHALLENGE_ADDRESS, 114, "RunStarted", [4n, ALICE, 2n, `0x${"00".repeat(32)}`])
    .log(CHALLENGE, CHALLENGE_ADDRESS, 120, "RunRevealed", [1n, NONCE, 1_000n])
    .commit(150, 1n, INPUT, COMMIT_TX)
    .log(CHALLENGE, CHALLENGE_ADDRESS, 160, "RunSettled", [1n, ALICE, 900n, 1_200n, 4n, 25_000n])
    .log(SEASON, SEASON_ADDRESS, 160, "TicketsAdded", [1n, ALICE, 1n, 25_000n], `0x${"a0".repeat(32)}`)
    .log(SEASON, SEASON_ADDRESS, 180, "SeasonClosed", [1n, 7n, 63n])
    .log(SEASON, SEASON_ADDRESS, 185, "Claimed", [1n, ALICE, 63n]);
  for (let step = 0; step < 10; step++) await followChain(db, chain, CONFIG, NOW);
});

const get = (path: string, method = "GET") => handleApi(new Request(`https://jiro-ikusu.win/api/index/${path}`, { method }), db, CONFIG);
const body = async <T>(path: string) => (await (await get(path)).json()) as T;
const HEAD = { network: "arbitrum-sepolia", chainId: 421614, blockNumber: 195, blockHash: new FakeChain().hashOf(195), blockTimestamp: 1_000_195, indexedAt: NOW };

describe("the head", () => {
  it("is the last block indexed", async () => {
    expect(await body("head")).toEqual(HEAD);
  });

  it("is unavailable before the first step", async () => {
    expect((await handleApi(new Request("https://jiro-ikusu.win/api/index/head"), memoryDatabase(), CONFIG)).status).toBe(503);
  });

  it("names the last step's error while no block is stored", async () => {
    const empty = memoryDatabase();
    await recordStep(empty, { ranAt: NOW, outcome: "error", detail: "eth_getLogs failed: 403" });
    const answer = (await (await handleApi(new Request("https://jiro-ikusu.win/api/index/head"), empty, CONFIG)).json()) as { error: string };
    expect(answer.error).toContain(`its last step, at ${NOW}, ended error: eth_getLogs failed: 403`);
  });
});

describe("a season", () => {
  it("gives its open, close, totals and players, in the order of their first run", async () => {
    expect(await body<IndexedSeason>(`seasons/${SEASON_ADDRESS}/1`)).toEqual({
      head: HEAD,
      season: SEASON_ADDRESS,
      challenge: CHALLENGE_ADDRESS,
      number: 1,
      opened: { blockNumber: 101, start: "10", end: "20", referee: ALICE },
      closed: { blockNumber: 180, rake: "7", playersPot: "63" },
      totals: { runs: 3, tickets: "25000" },
      players: [
        { player: ALICE, runs: 2, tickets: "25000", claimed: "63" },
        { player: BOB, runs: 1, tickets: "0" },
      ],
    });
  });

  it("takes a checksummed Season address", async () => {
    expect((await get(`seasons/${SEASON_ADDRESS.toUpperCase().replace("0X", "0x")}/1`)).status).toBe(200);
  });

  it("is not found on an address that is no indexed Season", async () => {
    expect(await body(`seasons/${CHALLENGE_ADDRESS}/1`)).toEqual({ error: `${CHALLENGE_ADDRESS} is no indexed Season` });
  });
});

describe("runs", () => {
  it("of a player carry their state", async () => {
    const { runs } = await body<{ runs: { runId: number; state: string }[] }>(`players/${CHALLENGE_ADDRESS}/${ALICE}`);
    expect(runs.map(({ runId, state }) => [runId, state])).toEqual([
      [1, "settled"],
      [3, "started"],
      [4, "started"],
    ]);
  });

  it("carry their commit transaction's input", async () => {
    const { run } = await body<{ run: unknown }>(`runs/${CHALLENGE_ADDRESS}/1`);
    expect(run).toEqual({
      runId: 1,
      season: 1,
      player: ALICE,
      state: "settled",
      startedBlock: 105,
      revealed: { runNonce: NONCE, revealedAt: "1000" },
      committed: { commitment: `0x${"cc".repeat(32)}`, committedAt: "5000", transaction: COMMIT_TX, blockNumber: 150, to: CHALLENGE_ADDRESS, input: INPUT },
      settled: { score: "900", ticks: "1200", clears: "4", tickets: "25000" },
    });
  });

  it("of a season that are committed are listed with their commits", async () => {
    const { runs } = await body<{ runs: { runId: number }[] }>(`commits/${CHALLENGE_ADDRESS}/1`);
    expect(runs.map(({ runId }) => runId)).toEqual([1]);
  });

  it("are not found when the index holds none", async () => {
    expect((await get(`runs/${OLD_CHALLENGE_ADDRESS}/1`)).status).toBe(404);
  });
});

describe("answers", () => {
  it("may be read from any origin", async () => {
    expect((await get("head")).headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("may be cached briefly", async () => {
    expect((await get("head")).headers.get("Cache-Control")).toBe(`public, max-age=${MAX_AGE_SECONDS}`);
  });

  it("that are errors are not cached", async () => {
    expect((await get("nothing/here/at/all")).headers.get("Cache-Control")).toBe("no-store");
  });

  it("refuse a write", async () => {
    expect((await get("head", "POST")).status).toBe(405);
  });

  it("answer a preflight", async () => {
    expect((await get("head", "OPTIONS")).status).toBe(204);
  });
});
