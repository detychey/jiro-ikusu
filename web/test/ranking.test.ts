// The Season's Ranking (plan M5.33): each player's projected prize from their settled tickets and
// the replayed tickets of their unsettled runs, counted only when the journals match the onchain
// commitment and the run committed on time; the cap on replays; and the commits read from the chain.

import { getAddress, Interface, type Log } from "ethers";
import { describe, expect, it, vi } from "vitest";
import { CHALLENGE_ABI } from "../src/chain/bindings/Challenge";
import type { Contracts } from "../src/chain/contracts";
import type { PlayerRow } from "../src/chain/players";
import { chainCommits, type CommitOf, MAX_REPLAYS, projectedRanking, type ReplayEnv, standingRanking } from "../src/chain/ranking";
import { fromHex, hex } from "../src/core";
import { prizeOf } from "../src/run/season";
import { scoreRun } from "../src/run/score";
import { runFileOf } from "../src/run/runfile";
import { playedRun, RUN_NONCE, shippedLevels } from "./challenge";
import { loadEngine } from "./drive";

const CHALLENGE = new Interface(CHALLENGE_ABI);
const CHALLENGE_ADDRESS = "0x0000000000000000000000000000000000000006";
const [ALICE, BOB] = ["a1", "b2"].map((byte) => getAddress(`0x${byte.padStart(40, "0")}`)) as [string, string];
const LEVELS = shippedLevels();
const WEIGHTS = Array<number>(16).fill(10_000);
const core = await loadEngine();
const PLAYED = await playedRun(core, LEVELS);
const PLAYED_TICKETS = BigInt(scoreRun(core, runFileOf(PLAYED, LEVELS), WEIGHTS).tickets);
const COMMITMENT = hex(core.runCommitment(PLAYED.journals.map(fromHex)));
const REVEALED_AT = 1_000n;
const BLOCK = 50;

interface OnchainRun {
  player: string;
  committedAt: bigint;
  season?: bigint;
  commitment?: string;
  status?: bigint;
  tickets?: bigint;
}

/** Challenge holding `runs` by run id, read at BLOCK only. */
function challengeOf(runs: Record<string, OnchainRun>) {
  const at = (blockTag: unknown) => {
    if ((blockTag as { blockTag: number }).blockTag !== BLOCK) throw new Error("read at another block");
  };
  const challenge = {
    interface: CHALLENGE,
    getAddress: async () => CHALLENGE_ADDRESS,
    runs: async (runId: bigint, blockTag: unknown) => {
      at(blockTag);
      const run = runs[String(runId)] as OnchainRun;
      return { player: run.player, revealedAt: REVEALED_AT, committedAt: run.committedAt, season: run.season ?? 1n, runNonce: RUN_NONCE, commitment: run.commitment ?? COMMITMENT };
    },
    settlements: async (runId: bigint, blockTag: unknown) => {
      at(blockTag);
      const run = runs[String(runId)] as OnchainRun;
      return { status: run.status ?? 0n, tickets: run.tickets ?? 0n };
    },
  };
  return { challenge } as unknown as Pick<Contracts, "challenge">;
}

const commitOf = (runId: bigint, journals = PLAYED.journals): CommitOf => ({
  runId,
  transaction: `0x${"c0".repeat(32)}`,
  to: CHALLENGE_ADDRESS,
  input: CHALLENGE.encodeFunctionData("commitRun", [runId, journals]),
});

function env(cache = new Map()): ReplayEnv {
  return { core, levels: LEVELS, weightsBp: WEIGHTS, commitSlack: 120n, chainId: 31337, cache };
}

const row = (player: string, games: bigint, tickets: bigint, prize = 0n): PlayerRow => ({ player, runs: Number(games / 6n), games, tickets, prize });

/** Alice settled one run of a full 6-ticket score; Bob bought two runs, run 2 committed and unsettled. */
const ROWS = [row(ALICE, 6n, 60_000n), row(BOB, 12n, 0n)];
const SUMS = { fees: 1_800_000n, rakeBp: 2_000n, games: 18n, tickets: 60_000n };
const ALICE_SETTLED = { player: ALICE, committedAt: 1_050n, status: 1n, tickets: 60_000n };
const BOB_ON_TIME = { player: BOB, committedAt: 1_050n };

describe("the projected ranking", () => {
  it("adds an unsettled run's replayed tickets to its player's settled ones", async () => {
    const contracts = challengeOf({ 1: ALICE_SETTLED, 2: BOB_ON_TIME });
    const ranking = await projectedRanking(contracts, env(), 1n, BLOCK, SUMS, ROWS, [commitOf(1n), commitOf(2n)]);
    expect(new Map(ranking.rows.map(({ player, projectedTickets }) => [player, projectedTickets]))).toEqual(
      new Map([
        [ALICE, 60_000n],
        [BOB, PLAYED_TICKETS],
      ]),
    );
  });

  it("prices each player by README §8.4 with the projected tickets", async () => {
    const contracts = challengeOf({ 1: ALICE_SETTLED, 2: BOB_ON_TIME });
    const ranking = await projectedRanking(contracts, env(), 1n, BLOCK, SUMS, ROWS, [commitOf(1n), commitOf(2n)]);
    const sums = { ...SUMS, tickets: 60_000n + PLAYED_TICKETS };
    expect(new Map(ranking.rows.map(({ player, projectedPrize }) => [player, projectedPrize]))).toEqual(
      new Map([
        [ALICE, prizeOf(sums, { games: 6n, tickets: 60_000n })],
        [BOB, prizeOf(sums, { games: 12n, tickets: PLAYED_TICKETS })],
      ]),
    );
  });

  it("counts the settled runs among the scoring ones", async () => {
    const contracts = challengeOf({ 1: ALICE_SETTLED, 2: BOB_ON_TIME });
    const ranking = await projectedRanking(contracts, env(), 1n, BLOCK, SUMS, ROWS, [commitOf(1n), commitOf(2n)]);
    expect([ranking.settled, ranking.scoring]).toEqual([1, 2]);
  });

  it("counts a run committed after its deadline with tickets 0", async () => {
    const contracts = challengeOf({ 2: { player: BOB, committedAt: REVEALED_AT + 10_000n } });
    const ranking = await projectedRanking(contracts, env(), 1n, BLOCK, SUMS, ROWS, [commitOf(2n)]);
    expect(ranking.rows.find(({ player }) => player === BOB)?.projectedTickets).toBe(0n);
  });

  it("counts a run whose journals do not match its commitment with tickets 0, and says so", async () => {
    const contracts = challengeOf({ 2: { ...BOB_ON_TIME, commitment: `0x${"ab".repeat(32)}` } });
    const ranking = await projectedRanking(contracts, env(), 1n, BLOCK, SUMS, ROWS, [commitOf(2n)]);
    expect([ranking.rows.find(({ player }) => player === BOB)?.projectedTickets, ranking.notes]).toEqual([
      0n,
      ["1 unsettled runs count 0 here: their commit transaction's input carries no journals that match their commitment."],
    ]);
  });

  it("leaves out a run of another season", async () => {
    const contracts = challengeOf({ 2: { ...BOB_ON_TIME, season: 2n } });
    const ranking = await projectedRanking(contracts, env(), 1n, BLOCK, SUMS, ROWS, [commitOf(2n)]);
    expect(ranking.scoring).toBe(0);
  });

  it("orders the players by projected prize", async () => {
    const contracts = challengeOf({ 2: BOB_ON_TIME });
    const ranking = await projectedRanking(contracts, env(), 1n, BLOCK, { ...SUMS, tickets: 0n }, [row(ALICE, 6n, 0n), row(BOB, 12n, 0n)], [commitOf(2n)]);
    expect(ranking.rows.map(({ player }) => player)).toEqual([BOB, ALICE]);
  });

  it("replays a run once, then takes it from the cache", async () => {
    const cache = new Map();
    const contracts = challengeOf({ 2: BOB_ON_TIME });
    await projectedRanking(contracts, env(cache), 1n, BLOCK, SUMS, ROWS, [commitOf(2n)]);
    const replay = vi.spyOn(core, "replay");
    await projectedRanking(contracts, env(cache), 1n, BLOCK, SUMS, ROWS, [commitOf(2n)]);
    expect(replay).not.toHaveBeenCalled();
    replay.mockRestore();
  });

  it(`replays at most ${MAX_REPLAYS} unsettled runs, and says how many it left out`, async () => {
    const runs = Object.fromEntries(Array.from({ length: MAX_REPLAYS + 2 }, (_, i) => [String(i + 1), { ...BOB_ON_TIME, commitment: `0x${"ab".repeat(32)}` }]));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ranking = await projectedRanking(challengeOf(runs), env(), 1n, BLOCK, SUMS, ROWS, Object.keys(runs).map((id) => commitOf(BigInt(id))));
    warn.mockRestore();
    expect(ranking.notes[0]).toBe(`2 unsettled runs above the first ${MAX_REPLAYS} were not replayed and count 0 here.`);
  });
});

describe("the standing ranking", () => {
  it("takes Season's tickets and prizes as they stand", () => {
    expect(standingRanking([row(ALICE, 6n, 5n, 3n), row(BOB, 6n, 9n, 7n)]).rows.map(({ player, projectedPrize }) => [player, projectedPrize])).toEqual([
      [BOB, 7n],
      [ALICE, 3n],
    ]);
  });
});

describe("the commits read from the chain", () => {
  it("are each RunCommitted with its transaction's recipient and input", async () => {
    const input = commitOf(7n).input;
    const log = { address: CHALLENGE_ADDRESS, blockNumber: 5, index: 0, transactionHash: `0x${"c1".repeat(32)}`, ...CHALLENGE.encodeEventLog("RunCommitted", [7n, COMMITMENT, 1_050n]) };
    const provider = {
      getLogs: async () => [log as unknown as Log],
      getTransaction: async () => ({ to: CHALLENGE_ADDRESS, data: input }),
    };
    const { challenge } = challengeOf({});
    expect(await chainCommits({ challenge }, provider as never, 0, 9)).toEqual([{ runId: 7n, transaction: log.transactionHash, to: CHALLENGE_ADDRESS, input }]);
  });
});
