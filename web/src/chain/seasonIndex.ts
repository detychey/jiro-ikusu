// The season index, read by the season page and settle.mjs (plan M5.28; docs/INDEXER.md): a
// Cloudflare Worker's copy of the Season and Challenge events, so that a page load does not scan
// the season's logs. It is a cache, never the referee. The page takes its players from it only if
// the index is no more than MAX_INDEX_LAG_SECONDS behind the chain and its totals of games and
// tickets equal Season's at the index's head block, and reads every prize from Season; otherwise
// it scans the chain, as before, and says why. A journal from the index is used only if it matches
// the commitment Challenge stored (calldata.ts).

import { getAddress, type Provider } from "ethers";
import type { IndexedRun, IndexedSeason, IndexHead } from "../../indexer/api";
import type { IndexedCommit } from "./calldata";
import type { CommitOf } from "./ranking";
import type { Contracts } from "./contracts";
import { checkedPlayerRows, GAMES_PER_RUN, type PlayerRow, seasonPlayers } from "./players";

/** How far the index's head may trail the chain's latest block, in seconds: five missed cron steps. */
export const MAX_INDEX_LAG_SECONDS = 300;

export interface SeasonIndex {
  /** The API's base URL, such as https://jiro-ikusu.win/api/index. */
  url: string;
  fetch: (url: string) => Promise<Response>;
}

/** An answer of the index other than 200, with its status. */
export class IndexError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** The index's answer at `path`, under its base URL. */
export async function readIndex<T>(index: SeasonIndex, path: string): Promise<T> {
  const url = `${index.url}/${path}`;
  let response: Response;
  try {
    response = await index.fetch(url);
  } catch (error) {
    throw new IndexError(`is unreachable (${error instanceof Error ? error.message : String(error)})`);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: unknown };
    throw new IndexError(`answered HTTP ${response.status}${typeof body.error === "string" ? `: ${body.error}` : ""}`, response.status);
  }
  return (await response.json()) as T;
}

/** Throws unless `head` is of `chainId` and within MAX_INDEX_LAG_SECONDS of block.timestamp `latest`. */
export function checkHead(head: IndexHead, chainId: bigint, latest: number): void {
  if (BigInt(head.chainId) !== chainId) throw new IndexError(`indexes chain ${head.chainId}, not chain ${chainId}`);
  const lag = latest - head.blockTimestamp;
  if (lag > MAX_INDEX_LAG_SECONDS) throw new IndexError(`is ${lag} s behind the chain, more than ${MAX_INDEX_LAG_SECONDS} s`);
}

/** Season `number`'s players from the index, checked against Season at the index's head block. */
export async function indexedSeasonPlayers(
  contracts: Pick<Contracts, "season">,
  provider: Provider,
  index: SeasonIndex,
  number: bigint,
): Promise<{ rows: PlayerRow[]; head: IndexHead }> {
  const { season } = contracts;
  const [indexed, latest, network] = await Promise.all([
    readIndex<IndexedSeason>(index, `seasons/${await season.getAddress()}/${number}`),
    provider.getBlock("latest"),
    provider.getNetwork(),
  ]);
  if (latest === null) throw new Error("the node returned no latest block");
  checkHead(indexed.head, network.chainId, latest.timestamp);
  const blockTag = indexed.head.blockNumber;
  const state = await season.seasons(number, { blockTag });
  const games = BigInt(indexed.totals.runs) * GAMES_PER_RUN;
  if (games !== state.games || BigInt(indexed.totals.tickets) !== state.tickets) {
    throw new IndexError(
      `gives ${games} games and ${indexed.totals.tickets} tickets at block ${blockTag}, and Season holds ${state.games} and ${state.tickets}`,
    );
  }
  const runs = new Map(indexed.players.map(({ player, runs: count }) => [getAddress(player), count]));
  const claims = new Map(indexed.players.flatMap(({ player, claimed }) => (claimed === undefined ? [] : [[getAddress(player), BigInt(claimed)] as const])));
  const rows = await checkedPlayerRows(contracts, number, blockTag, state, runs, claims, { what: "the index's runs", cause: "Season's tallies disagree with it" });
  return { rows, head: indexed.head };
}

export interface PlayersRead {
  rows: PlayerRow[];
  /** Where the rows came from, for the page to say. */
  source: string;
  /** The block at which Season's tallies and prizes were read: the index's head, or the chain's latest. */
  blockTag: number;
  /** Whether the rows came from the index, so that the season's commits may come from it too. */
  fromIndex: boolean;
}

/**
 * Season `number`'s players: from `index` when there is one and it checks out, otherwise from the
 * chain's logs up to block `chain.latest`, from `chain.openBlock` when the deployment records it,
 * with the reason the index was passed over.
 */
export async function seasonPlayersIndexFirst(
  contracts: Pick<Contracts, "season" | "challenge">,
  provider: Provider,
  number: bigint,
  chain: { latest: number; openBlock?: number },
  index: SeasonIndex | undefined,
): Promise<PlayersRead> {
  const fromChain = async (source: string): Promise<PlayersRead> => ({
    rows: await seasonPlayers(contracts, provider, number, chain),
    source,
    blockTag: chain.latest,
    fromIndex: false,
  });
  if (index === undefined) return fromChain("Players read from the chain's logs.");
  try {
    const { rows, head } = await indexedSeasonPlayers(contracts, provider, index, number);
    return {
      rows,
      source: `Players from the season index at block ${head.blockNumber}, checked against Season's games and tickets there.`,
      blockTag: head.blockNumber,
      fromIndex: true,
    };
  } catch (error) {
    return fromChain(`Players read from the chain's logs: ${indexFailure(error)}.`);
  }
}

/** Why the index was passed over, for the page to say. */
export function indexFailure(error: unknown): string {
  return error instanceof IndexError ? `the season index ${error.message}` : `the season index could not be checked (${error instanceof Error ? error.message : String(error)})`;
}

/** Season `number`'s committed runs of the Challenge at `challenge`, each with its commit
 *  transaction, as the index holds them: unchecked until their journals match the commitment. */
export async function indexedCommits(index: SeasonIndex, challenge: string, number: bigint): Promise<CommitOf[]> {
  const { runs } = await readIndex<{ runs: IndexedRun[] }>(index, `commits/${challenge}/${number}`);
  return runs.flatMap(({ runId, committed }) =>
    committed === undefined ? [] : [{ runId: BigInt(runId), transaction: committed.transaction, to: committed.to, input: committed.input }],
  );
}

/** Run `runId`'s commit transaction as the index holds it; undefined if the index holds no commit of it yet. */
export async function indexedCommit(index: SeasonIndex, challenge: string, runId: bigint): Promise<IndexedCommit | undefined> {
  let run: IndexedRun;
  try {
    ({ run } = await readIndex<{ run: IndexedRun }>(index, `runs/${challenge}/${runId}`));
  } catch (error) {
    if (error instanceof IndexError && error.status === 404) return undefined;
    throw error;
  }
  if (run.committed === undefined) return undefined;
  const { transaction, to, input } = run.committed;
  return { transaction, to, input };
}

/** Throws unless `index` answers and is within MAX_INDEX_LAG_SECONDS of the chain `provider` reads. */
export async function checkIndex(index: SeasonIndex, provider: Provider): Promise<IndexHead> {
  const [head, latest, network] = await Promise.all([readIndex<IndexHead>(index, "head"), provider.getBlock("latest"), provider.getNetwork()]);
  if (latest === null) throw new Error("the node returned no latest block");
  checkHead(head, network.chainId, latest.timestamp);
  return head;
}
