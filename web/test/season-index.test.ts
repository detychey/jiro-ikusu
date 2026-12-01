// The season page's players with the season index (plan M5.28): from the index when it is fresh
// and its totals equal Season's at its head block, with every tally and prize read from Season;
// from the chain's logs otherwise, saying why. Journals from the index count only if they match
// the run's onchain commitment.

import { getAddress, Interface, type Log } from "ethers";
import { describe, expect, it } from "vitest";
import type { IndexedSeason, IndexHead } from "../indexer/api";
import { CHALLENGE_ABI } from "../src/chain/bindings/Challenge";
import { SEASON_ABI } from "../src/chain/bindings/Season";
import type { Contracts } from "../src/chain/contracts";
import { indexedCommit, indexedCommits, MAX_INDEX_LAG_SECONDS, type SeasonIndex, seasonPlayersIndexFirst } from "../src/chain/seasonIndex";

const SEASON = new Interface(SEASON_ABI);
const CHALLENGE = new Interface(CHALLENGE_ABI);
const SEASON_ADDRESS = "0x00000000000000000000000000000000000000A5";
const CHALLENGE_ADDRESS = "0x00000000000000000000000000000000000000C6";
const [ALICE, BOB] = ["a1", "b2"].map((byte) => getAddress(`0x${byte.padStart(40, "0")}`)) as [string, string];
const CHAIN_ID = 421614;
/** Block n has timestamp 1,000 + n; the chain's latest block is 2,000. */
const LATEST = 2_000;
const INDEX_URL = "https://jiro-ikusu.win/api/index";

const head = (blockNumber: number): IndexHead => ({ network: "arbitrum-sepolia", chainId: CHAIN_ID, blockNumber, blockHash: "0x01", blockTimestamp: 1_000 + blockNumber, indexedAt: 0 });

/** Season 1: Alice bought two runs and Bob one, by block 1,990; Alice has 25,000 tickets and claimed. */
function indexedSeason(blockNumber = 1_990): IndexedSeason {
  return {
    head: head(blockNumber),
    season: SEASON_ADDRESS.toLowerCase(),
    challenge: CHALLENGE_ADDRESS.toLowerCase(),
    number: 1,
    totals: { runs: 3, tickets: "25000" },
    players: [
      { player: ALICE.toLowerCase(), runs: 2, tickets: "25000", claimed: "63" },
      { player: BOB.toLowerCase(), runs: 1, tickets: "0" },
    ],
  };
}

/** Season's state: 18 games and 25,000 tickets at every block, or `games` instead. */
function fakeChain({ games = 18n }: { games?: bigint } = {}) {
  const stateReads: unknown[] = [];
  const tallies: Record<string, { games: bigint; tickets: bigint; prize: bigint }> = {
    [ALICE]: { games: 12n, tickets: 25_000n, prize: 63n },
    [BOB]: { games: 6n, tickets: 0n, prize: 0n },
  };
  const season = {
    interface: SEASON,
    getAddress: async () => SEASON_ADDRESS,
    seasons: async (_number: bigint, overrides: unknown) => {
      stateReads.push(overrides);
      return { start: 1_100n, games, tickets: 25_000n };
    },
    tallyOf: async (_number: bigint, player: string) => tallies[player],
    prizeOf: async (_number: bigint, player: string) => tallies[player]?.prize,
  };
  const challenge = { interface: CHALLENGE, getAddress: async () => CHALLENGE_ADDRESS };
  const started = [ALICE, BOB, ALICE].map((player, i) => ({
    address: CHALLENGE_ADDRESS,
    blockNumber: 1_200 + i,
    topics: CHALLENGE.encodeEventLog("RunStarted", [BigInt(i + 1), player, 1n, `0x${"00".repeat(32)}`]).topics,
    data: CHALLENGE.encodeEventLog("RunStarted", [BigInt(i + 1), player, 1n, `0x${"00".repeat(32)}`]).data,
  }));
  const provider = {
    getNetwork: async () => ({ chainId: BigInt(CHAIN_ID) }),
    getBlockNumber: async () => LATEST,
    getBlock: async (n: number | "latest") => ({ timestamp: 1_000 + (n === "latest" ? LATEST : n) }),
    getLogs: async ({ address, fromBlock, toBlock }: { address: string; fromBlock: number; toBlock: number }) =>
      address === CHALLENGE_ADDRESS
        ? started.filter(({ blockNumber }) => blockNumber >= fromBlock && blockNumber <= toBlock).map((log, index) => ({ ...log, index, transactionHash: `0x${"00".repeat(32)}` }) as unknown as Log)
        : [],
  };
  return { contracts: { season, challenge } as unknown as Pick<Contracts, "season" | "challenge">, provider: provider as never, stateReads };
}

function serving(answer: () => Response | Promise<Response>): SeasonIndex & { urls: string[] } {
  const urls: string[] = [];
  return {
    url: INDEX_URL,
    urls,
    fetch: async (url: string) => {
      urls.push(url);
      return answer();
    },
  };
}

const read = (chain: ReturnType<typeof fakeChain>, index: SeasonIndex | undefined) => seasonPlayersIndexFirst(chain.contracts, chain.provider, 1n, { latest: LATEST }, index);

describe("a season's players", () => {
  it("come from the index when it checks out", async () => {
    const { rows, source } = await read(fakeChain(), serving(() => Response.json(indexedSeason())));
    expect([rows.map(({ player, runs, prize, claimed }) => [player, runs, prize, claimed]), source]).toEqual([
      [
        [ALICE, 2, 63n, 63n],
        [BOB, 1, 0n, undefined],
      ],
      "Players from the season index at block 1990, checked against Season's games and tickets there.",
    ]);
  });

  it("are read from the index by the Season's address and the season number", async () => {
    const index = serving(() => Response.json(indexedSeason()));
    await read(fakeChain(), index);
    expect(index.urls).toEqual([`${INDEX_URL}/seasons/${SEASON_ADDRESS}/1`]);
  });

  it("are checked against Season at the index's head block", async () => {
    const chain = fakeChain();
    await read(chain, serving(() => Response.json(indexedSeason())));
    expect(chain.stateReads).toEqual([{ blockTag: 1_990 }]);
  });

  it("come from the chain's logs when the index's totals are not Season's", async () => {
    const { rows, source } = await read(fakeChain({ games: 18n }), serving(() => Response.json({ ...indexedSeason(), totals: { runs: 2, tickets: "25000" } })));
    expect([rows.length, source]).toEqual([2, "Players read from the chain's logs: the season index gives 12 games and 25000 tickets at block 1990, and Season holds 18 and 25000."]);
  });

  it("come from the chain's logs when the index is stale", async () => {
    const stale = 2_000 - MAX_INDEX_LAG_SECONDS - 1;
    const { source } = await read(fakeChain(), serving(() => Response.json(indexedSeason(stale))));
    expect(source).toBe(`Players read from the chain's logs: the season index is ${MAX_INDEX_LAG_SECONDS + 1} s behind the chain, more than ${MAX_INDEX_LAG_SECONDS} s.`);
  });

  it("come from the chain's logs when the index is unreachable", async () => {
    const { rows, source } = await read(
      fakeChain(),
      serving(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    expect([rows.length, source]).toEqual([2, "Players read from the chain's logs: the season index is unreachable (Failed to fetch)."]);
  });

  it("come from the chain's logs when the index answers an error", async () => {
    const { source } = await read(fakeChain(), serving(() => Response.json({ error: "the index cannot answer: D1 is down" }, { status: 503 })));
    expect(source).toBe("Players read from the chain's logs: the season index answered HTTP 503: the index cannot answer: D1 is down.");
  });

  it.each([
    [403, "the index answers the pages of https://jiro-ikusu.win and the operator's token only"],
    [429, "too many requests from your address: wait a minute"],
  ])("come from the chain's logs when the index refuses with %s", async (status, error) => {
    const { rows, source } = await read(fakeChain(), serving(() => Response.json({ error }, { status })));
    expect([rows.length, source]).toEqual([2, `Players read from the chain's logs: the season index answered HTTP ${status}: ${error}.`]);
  });

  it("carry the index's head block, which Season's tallies were read at", async () => {
    const { blockTag, fromIndex } = await read(fakeChain(), serving(() => Response.json(indexedSeason())));
    expect([blockTag, fromIndex]).toEqual([1_990, true]);
  });

  it("carry the chain's latest block when they come from the logs", async () => {
    const { blockTag, fromIndex } = await read(fakeChain(), undefined);
    expect([blockTag, fromIndex]).toEqual([LATEST, false]);
  });

  it("come from the chain's logs on a network without an index", async () => {
    expect((await read(fakeChain(), undefined)).source).toBe("Players read from the chain's logs.");
  });
});

describe("a commit from the index", () => {
  const run = (committed?: object) => Response.json({ run: { runId: 7, ...(committed === undefined ? {} : { committed }) } });

  it("is the transaction, its recipient and its input", async () => {
    const committed = { commitment: "0x", committedAt: "1", transaction: "0x77", blockNumber: 9, to: CHALLENGE_ADDRESS, input: "0xc0" };
    expect(await indexedCommit(serving(() => run(committed)), CHALLENGE_ADDRESS, 7n)).toEqual({ transaction: "0x77", to: CHALLENGE_ADDRESS, input: "0xc0" });
  });

  it("is none when the index holds no commit of the run yet", async () => {
    expect(await indexedCommit(serving(() => run()), CHALLENGE_ADDRESS, 7n)).toBeUndefined();
  });

  it("is none when the index holds no such run", async () => {
    expect(await indexedCommit(serving(() => Response.json({ error: "no run" }, { status: 404 })), CHALLENGE_ADDRESS, 7n)).toBeUndefined();
  });
});

describe("a season's commits from the index", () => {
  const committed = { commitment: "0x", committedAt: "1", transaction: "0x77", blockNumber: 9, to: CHALLENGE_ADDRESS, input: "0xc0" };

  it("are each committed run with its transaction, recipient and input", async () => {
    const index = serving(() => Response.json({ runs: [{ runId: 7, committed }] }));
    expect(await indexedCommits(index, CHALLENGE_ADDRESS, 1n)).toEqual([{ runId: 7n, transaction: "0x77", to: CHALLENGE_ADDRESS, input: "0xc0" }]);
  });

  it("are read by the Challenge's address and the season number", async () => {
    const index = serving(() => Response.json({ runs: [] }));
    await indexedCommits(index, CHALLENGE_ADDRESS, 1n);
    expect(index.urls).toEqual([`${INDEX_URL}/commits/${CHALLENGE_ADDRESS}/1`]);
  });

  it("throw on an error answer, for the page to read the chain", async () => {
    await expect(indexedCommits(serving(() => Response.json({ error: "slow down" }, { status: 429 })), CHALLENGE_ADDRESS, 1n)).rejects.toThrow("answered HTTP 429: slow down");
  });
});
