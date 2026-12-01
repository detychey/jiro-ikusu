// A season's players from the chain (plan M5.3, M5.15): Challenge's RunStarted events for the
// players and the runs each bought, Season's tally of each player's games and tickets and the
// prize of their games under the v1 payout (README §8.4), and Season's Claimed events for what
// each claimed. The Season's Ranking orders them by projected prize (ranking.ts), for display
// only: prizes depend on no ranking. The season index (seasonIndex.ts, plan M5.28) gives the same
// runs and claims, checked the same way.

import { getAddress, type Provider } from "ethers";
import type { Contracts } from "./contracts";
import { eventLogs, firstBlockAt, LOG_CHUNK_BLOCKS } from "./logs";

/** The house bots' addresses by chain id, published in docs/TESTNET.md (README §7.4, D22). */
export const HOUSE_BOTS: Readonly<Record<number, string>> = { 421614: "0x534379c3CB4119601811eCFE89DDd50bb4dF11B6" };

/** An address as the ranking shows it: "0xAC9b…875e". */
export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** The games of a run (README §8.2). */
export const GAMES_PER_RUN = 6n;

export interface PlayerRow {
  player: string;
  /** The runs the player bought in the season. */
  runs: number;
  games: bigint;
  /** The sum of the tickets of their on-time settled runs, in basis points. */
  tickets: bigint;
  /** Season.prizeOf: what their claim pays, or would pay if the season closed now. */
  prize: bigint;
  /** What the player claimed, once they have. */
  claimed?: bigint;
}

/** The players of `started`, each RunStarted's player in log order, checksummed, with the runs each bought. */
export function runsByPlayer(started: readonly string[]): Map<string, number> {
  const runs = new Map<string, number>();
  for (const player of started.map((address) => getAddress(address))) runs.set(player, (runs.get(player) ?? 0) + 1);
  return runs;
}

/** `rows` by prize, the highest first; on a tie, in the order of their first run. */
export function byPrize(rows: readonly PlayerRow[]): PlayerRow[] {
  return [...rows].sort((a, b) => (a.prize === b.prize ? 0 : a.prize > b.prize ? -1 : 1));
}

/** Where a season's runs and claims came from, for the error when they do not add up. */
export interface RunsSource {
  what: string;
  cause: string;
}

/**
 * The rows of season `number`'s players, `runs` bought by each and `claims` claimed, with Season's
 * tallies and prizes read at `blockTag`, where Season holds `state`. Their runs must account for
 * the season's games, and their tickets for its tickets, or `source` missed some: it throws then.
 */
export async function checkedPlayerRows(
  { season }: Pick<Contracts, "season">,
  number: bigint,
  blockTag: number,
  state: { games: bigint; tickets: bigint },
  runs: ReadonlyMap<string, number>,
  claims: ReadonlyMap<string, bigint>,
  source: RunsSource,
): Promise<PlayerRow[]> {
  const at = { blockTag };
  const rows = await Promise.all(
    [...runs].map(async ([player, count]): Promise<PlayerRow> => {
      const [tally, prize] = await Promise.all([season.tallyOf(number, player, at), season.prizeOf(number, player, at)]);
      const claimed = claims.get(player);
      return { player, runs: count, games: tally.games, tickets: tally.tickets, prize, ...(claimed === undefined ? {} : { claimed }) };
    }),
  );
  const games = BigInt([...runs.values()].reduce((sum, count) => sum + count, 0)) * GAMES_PER_RUN;
  const tickets = rows.reduce((sum, row) => sum + row.tickets, 0n);
  if (games !== state.games || tickets !== state.tickets) {
    throw new Error(`${source.what} give ${games} games and ${tickets} tickets, and Season holds ${state.games} and ${state.tickets}: ${source.cause}`);
  }
  return byPrize(rows);
}

/**
 * Season `number`'s players, read from the season's first block, `openBlock` when the deployment
 * records it, to block `latest` (by default the newest), with Season's state read at that same
 * block, and checked by checkedPlayerRows.
 */
export async function seasonPlayers(
  { season, challenge }: Pick<Contracts, "season" | "challenge">,
  provider: Provider,
  number: bigint,
  { latest, openBlock, chunk = LOG_CHUNK_BLOCKS }: { latest?: number; openBlock?: number; chunk?: number } = {},
): Promise<PlayerRow[]> {
  latest ??= await provider.getBlockNumber();
  const state = await season.seasons(number, { blockTag: latest });
  if (state.start === 0n) throw new Error(`season ${number} has not opened`);
  const from = openBlock ?? (await firstBlockAt(provider, state.start));
  const [started, claimedLogs] = await Promise.all([
    eventLogs(provider, challenge, "RunStarted", [null, null, number], from, latest, chunk),
    eventLogs(provider, season, "Claimed", [number], from, latest, chunk),
  ]);
  const runs = runsByPlayer(started.map(({ event }) => String(event.args.player)));
  const claims = new Map(claimedLogs.map(({ event }) => [getAddress(String(event.args.player)), BigInt(event.args.amount)]));
  return checkedPlayerRows({ season }, number, latest, state, runs, claims, { what: "the logs' runs", cause: "the RPC left out logs" });
}
