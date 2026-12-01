// The Season's Ranking (plan M5.33): each player's projected prize, from the tickets of their
// committed runs, as if every run with a ticket above 0 were settled. A settled run counts with the
// tickets Season holds; an unsettled committed run with the tickets of its journals, replayed by the
// core, once they match the commitment Challenge stored and only if it committed on time; a late
// run, a run never committed, and one whose journals do not check out, with tickets of 0. The
// prizes then follow README §8.4's formula. Prizes depend on no ranking: the order is for display.

import type { Provider } from "ethers";
import { type Core, CoreError } from "../core";
import { isOnTime } from "../run/deadline";
import { type PrizeSums, prizeOf } from "../run/season";
import { scoreRun } from "../run/score";
import { commitRunCalls, committedRunFile, type IndexedCommit, matchesCommitment } from "./calldata";
import type { Contracts } from "./contracts";
import { eventLogs } from "./logs";
import type { PlayerRow } from "./players";

/** The committed runs replayed per reading at most: about 3,000 levels. Above it, the rest count 0, and the page says so. */
export const MAX_REPLAYS = 500;

/** A committed run's commit transaction, from the season index or the chain. */
export interface CommitOf extends IndexedCommit {
  runId: bigint;
}

/** What a committed run's replay gave: its tickets if it committed on time, 0 otherwise. Its
 *  commitment keys it, as a run's journals never change once committed. */
export interface Replayed {
  commitment: string;
  tickets: bigint;
}

/** Replays by `${challenge}/${runId}`, kept across readings of the page. */
export type ReplayCache = Map<string, Replayed>;

/** What the replays need: the core, the season's 16 levels in slot order, its weights and commit slack. */
export interface ReplayEnv {
  core: Core;
  levels: readonly Uint8Array[];
  weightsBp: readonly number[];
  commitSlack: bigint;
  chainId: number;
  cache: ReplayCache;
}

export interface RankedRow extends PlayerRow {
  /** The tickets of their settled runs plus those of their unsettled scoring runs, in basis points. */
  projectedTickets: bigint;
  /** Their prize with every run of a ticket above 0 settled; Season's prize once nothing settles any more. */
  projectedPrize: bigint;
}

export interface Ranking {
  rows: RankedRow[];
  /** The runs with a ticket above 0 that are settled, and all of them, settled or projected. */
  settled: number;
  scoring: number;
  /** What the projection left out, for the page to say, if anything. */
  notes: string[];
}

/** Run `runId`'s tickets from `journals`, if it committed on time: 0 for a late run or a journal the core rejects. */
function replayedTickets(env: ReplayEnv, run: { runNonce: string; revealedAt: bigint; committedAt: bigint }, challenge: string, runId: bigint, journals: string[]): bigint {
  const file = committedRunFile(env.core, env.levels, { chainId: env.chainId, challenge, runId, runNonce: run.runNonce, journals });
  let score: ReturnType<typeof scoreRun>;
  try {
    score = scoreRun(env.core, file, env.weightsBp);
  } catch (error) {
    // A journal the core rejects never settles: its run earns as one of tickets 0.
    if (error instanceof CoreError) return 0n;
    throw error;
  }
  const ticksUsed = score.outcomes.map(({ ticksUsed }) => ticksUsed);
  return isOnTime(run.committedAt, run.revealedAt, ticksUsed, env.commitSlack) ? BigInt(score.tickets) : 0n;
}

/** The unsettled tickets of season `number`'s `commits`, by player, read from Challenge at `blockTag`,
 *  with the count of runs settled with a ticket above 0 and of unsettled ones projected above 0. */
async function unsettledTickets(
  { challenge }: Pick<Contracts, "challenge">,
  env: ReplayEnv,
  number: bigint,
  blockTag: number,
  commits: readonly CommitOf[],
): Promise<{ byPlayer: Map<string, bigint>; settled: number; projected: number; notes: string[] }> {
  const address = await challenge.getAddress();
  const at = { blockTag };
  const read = await Promise.all(
    commits.map(async (commit) => {
      const [run, settlement] = await Promise.all([challenge.runs(commit.runId, at), challenge.settlements(commit.runId, at)]);
      return { commit, run, settlement };
    }),
  );
  const ofSeason = read.filter(({ run }) => run.season === number && run.committedAt !== 0n);
  const settled = ofSeason.filter(({ settlement }) => settlement.status === 1n && settlement.tickets > 0n).length;
  const unsettled = ofSeason.filter(({ settlement }) => settlement.status === 0n).sort((a, b) => (a.commit.runId < b.commit.runId ? -1 : 1));
  const notes: string[] = [];
  if (unsettled.length > MAX_REPLAYS) {
    const left = unsettled.length - MAX_REPLAYS;
    console.warn(`Season's Ranking: ${unsettled.length} unsettled committed runs, above the cap of ${MAX_REPLAYS}; ${left} not replayed`);
    notes.push(`${left} unsettled runs above the first ${MAX_REPLAYS} were not replayed and count 0 here.`);
  }
  const byPlayer = new Map<string, bigint>();
  let projected = 0;
  let unchecked = 0;
  for (const { commit, run } of unsettled.slice(0, MAX_REPLAYS)) {
    const key = `${address}/${commit.runId}`;
    let replayed = env.cache.get(key);
    if (replayed?.commitment !== run.commitment) {
      const journals = commitRunCalls({ challenge }, commit.input, commit.runId).find((calls) => matchesCommitment(env.core, calls, run.commitment));
      if (journals === undefined) {
        unchecked += 1;
        continue;
      }
      replayed = { commitment: run.commitment, tickets: replayedTickets(env, run, address, commit.runId, journals) };
      env.cache.set(key, replayed);
    }
    if (replayed.tickets === 0n) continue;
    projected += 1;
    byPlayer.set(run.player, (byPlayer.get(run.player) ?? 0n) + replayed.tickets);
  }
  if (unchecked > 0) notes.push(`${unchecked} unsettled runs count 0 here: their commit transaction's input carries no journals that match their commitment.`);
  return { byPlayer, settled, projected, notes };
}

/** `rows` by projected prize, the highest first; on a tie, in their order, that of their first run. */
export function byProjectedPrize(rows: readonly RankedRow[]): RankedRow[] {
  return [...rows].sort((a, b) => (a.projectedPrize === b.projectedPrize ? 0 : a.projectedPrize > b.projectedPrize ? -1 : 1));
}

/**
 * The ranking of season `number`'s players `rows`, whose tallies Season held at `blockTag` with the
 * season's `sums` there: each player's settled tickets plus the replayed tickets of their unsettled
 * runs among `commits`, and the prize those give when every such run is settled.
 */
export async function projectedRanking(
  contracts: Pick<Contracts, "challenge">,
  env: ReplayEnv,
  number: bigint,
  blockTag: number,
  sums: PrizeSums,
  rows: readonly PlayerRow[],
  commits: readonly CommitOf[],
): Promise<Ranking> {
  const { byPlayer, settled, projected, notes } = await unsettledTickets(contracts, env, number, blockTag, commits);
  const tickets = rows.map((row) => row.tickets + (byPlayer.get(row.player) ?? 0n));
  const projectedSums = { ...sums, tickets: tickets.reduce((sum, value) => sum + value, 0n) };
  const ranked = rows.map((row, i): RankedRow => {
    const projectedTickets = tickets[i] as bigint;
    return { ...row, projectedTickets, projectedPrize: prizeOf(projectedSums, { games: row.games, tickets: projectedTickets }) };
  });
  return { rows: byProjectedPrize(ranked), settled, scoring: settled + projected, notes };
}

/** The ranking once nothing settles any more, or when nothing can be replayed: Season's tallies and prizes as they stand. */
export function standingRanking(rows: readonly PlayerRow[], notes: string[] = []): Ranking {
  const ranked = rows.map((row): RankedRow => ({ ...row, projectedTickets: row.tickets, projectedPrize: row.prize }));
  return { rows: byProjectedPrize(ranked), settled: 0, scoring: 0, notes };
}

/** The commits of `challenge` from block `from` to `to`, each with its transaction's recipient and
 *  input, read from the chain when the index cannot give them. */
export async function chainCommits({ challenge }: Pick<Contracts, "challenge">, provider: Provider, from: number, to: number): Promise<CommitOf[]> {
  const logs = await eventLogs(provider, challenge, "RunCommitted", [], from, to);
  return Promise.all(
    logs.map(async ({ log, event }) => {
      const sent = await provider.getTransaction(log.transactionHash);
      if (sent === null) throw new Error(`the node returned no transaction ${log.transactionHash}`);
      return { runId: BigInt(event.args.runId), transaction: log.transactionHash, to: sent.to, input: sent.data };
    }),
  );
}
