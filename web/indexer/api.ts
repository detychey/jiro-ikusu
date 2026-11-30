// The season index's read-only JSON API (plan M5.28), under /api/index/ on the site's domain:
//   head                         the last block indexed, with its hash and time
//   seasons/<Season>/<number>    a season's open and close, its totals, and its players' runs, tickets and claims
//   players/<Challenge>/<player> a player's runs and their state
//   runs/<Challenge>/<runId>     a run and its state, with its commit transaction's input
//   commits/<Challenge>/<season> a season's committed runs, each with its commit transaction's input
// Every answer carries the head it was read at. It is a cache of the chain: the season page checks
// its totals against Season, and every journal is checked against the run's onchain commitment
// before it is used (docs/INDEXER.md). The data is public, so any origin may read it.

import type { IndexerConfig } from "./config";
import { type Database, readCursor, readStep } from "./store";

/** How long a browser or proxy may keep an answer: well under the cron's minute. */
export const MAX_AGE_SECONDS = 15;

export interface IndexHead {
  network: string;
  chainId: number;
  blockNumber: number;
  blockHash: string;
  blockTimestamp: number;
  indexedAt: number;
}

export type RunState = "started" | "revealed" | "committed" | "settled" | "late";

export interface IndexedRun {
  runId: number;
  season: number;
  player: string;
  state: RunState;
  startedBlock: number;
  revealed?: { runNonce: string; revealedAt: string };
  committed?: { commitment: string; committedAt: string; transaction: string; blockNumber: number; to: string | null; input: string };
  settled?: { score: string; ticks: string; clears: string; tickets?: string };
  late?: { deadline: string };
}

export interface IndexedSeasonPlayer {
  player: string;
  runs: number;
  /** The sum of the player's TicketsAdded, in basis points. */
  tickets: string;
  claimed?: string;
}

export interface IndexedSeason {
  head: IndexHead;
  season: string;
  challenge: string;
  number: number;
  opened?: { blockNumber: number; start: string; end: string; referee: string };
  closed?: { blockNumber: number; rake: string; playersPot: string };
  /** The runs started in the season and the sum of its TicketsAdded, in basis points. */
  totals: { runs: number; tickets: string };
  /** In the order of each player's first run. */
  players: IndexedSeasonPlayer[];
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS", "Access-Control-Max-Age": "86400" };

function answer(status: number, body: unknown): Response {
  const cache = status === 200 ? `public, max-age=${MAX_AGE_SECONDS}` : "no-store";
  return Response.json(body, { status, headers: { ...CORS, "Cache-Control": cache } });
}

class NotFound extends Error {}

const ADDRESS = /^0x[0-9a-f]{40}$/;
const NUMBER = /^[0-9]{1,15}$/;

function addressIn(text: string, known: readonly string[], what: string): string {
  const address = text.toLowerCase();
  if (!ADDRESS.test(address)) throw new NotFound(`${text} is not an address`);
  if (!known.includes(address)) throw new NotFound(`${address} is no indexed ${what}`);
  return address;
}

function numberIn(text: string, what: string): number {
  if (!NUMBER.test(text)) throw new NotFound(`${text} is not a ${what}`);
  return Number(text);
}

async function headOf(db: Database, config: IndexerConfig): Promise<IndexHead> {
  const cursor = await readCursor(db);
  if (cursor === undefined) {
    const step = await readStep(db);
    const lastStep = step === undefined ? "no step has run yet" : `its last step, at ${step.ranAt}, ended ${step.outcome}: ${step.detail}`;
    throw new Error(`the index has stored no block yet; ${lastStep}`);
  }
  return { network: config.network, chainId: config.chainId, ...cursor };
}

interface EventRow {
  name: string;
  tx_hash: string;
  block_number: number;
  run_id: number;
  season: number | null;
  player: string | null;
  args: string;
  to_address: string | null;
  input: string | null;
}

/** The runs whose events `rows` are, oldest event first, folded into their state. */
export function foldRuns(rows: readonly EventRow[]): IndexedRun[] {
  const runs = new Map<number, IndexedRun>();
  for (const row of rows) {
    const args = JSON.parse(row.args) as Record<string, string>;
    if (row.name === "RunStarted") {
      runs.set(row.run_id, { runId: row.run_id, season: row.season as number, player: row.player as string, state: "started", startedBlock: row.block_number });
      continue;
    }
    const run = runs.get(row.run_id);
    if (run === undefined) throw new Error(`the index holds ${row.name} of run ${row.run_id} and no RunStarted`);
    if (row.name === "RunRevealed") {
      run.revealed = { runNonce: args.runNonce as string, revealedAt: args.revealedAt as string };
      run.state = "revealed";
    } else if (row.name === "RunCommitted") {
      if (row.input === null) throw new Error(`the index holds RunCommitted of run ${row.run_id} without its transaction ${row.tx_hash}`);
      run.committed = {
        commitment: args.commitment as string,
        committedAt: args.committedAt as string,
        transaction: row.tx_hash,
        blockNumber: row.block_number,
        to: row.to_address,
        input: row.input,
      };
      run.state = "committed";
    } else if (row.name === "RunSettled") {
      run.settled = { score: args.score as string, ticks: args.ticks as string, clears: args.clears as string, ...(args.tickets === undefined ? {} : { tickets: args.tickets }) };
      run.state = "settled";
    } else if (row.name === "RunLate") {
      run.late = { deadline: args.deadline as string };
      run.state = "late";
    }
  }
  return [...runs.values()];
}

/** The runs of `challenge` that `which` selects, a subquery of run ids with its values. */
async function runsWhere(db: Database, challenge: string, which: string, ...values: (string | number)[]): Promise<IndexedRun[]> {
  const { results } = await db
    .prepare(
      "SELECT e.name, e.tx_hash, e.block_number, e.run_id, e.season, e.player, e.args, c.to_address, c.input FROM events e " +
        "LEFT JOIN commit_transactions c ON c.tx_hash = e.tx_hash AND e.name = 'RunCommitted' " +
        `WHERE e.address = ? AND e.run_id IN (${which}) ORDER BY e.block_number, e.log_index`,
    )
    .bind(challenge, ...values)
    .all<EventRow>();
  return foldRuns(results);
}

const STARTED_BY = "SELECT run_id FROM events WHERE address = ? AND name = 'RunStarted'";

async function seasonOf(db: Database, config: IndexerConfig, season: string, number: number): Promise<IndexedSeason> {
  const challenge = config.generations.find((generation) => generation.season === season)?.challenge as string;
  const head = await headOf(db, config);
  const one = (name: string) =>
    db
      .prepare("SELECT block_number, args FROM events WHERE address = ? AND name = ? AND season = ? ORDER BY block_number LIMIT 1")
      .bind(season, name, number)
      .first<{ block_number: number; args: string }>();
  const [opened, closed, started, tickets, claims] = await Promise.all([
    one("SeasonOpened"),
    one("SeasonClosed"),
    db
      .prepare(`SELECT player, COUNT(*) AS runs, MIN(run_id) AS first_run FROM events WHERE address = ? AND name = 'RunStarted' AND season = ? GROUP BY player ORDER BY first_run`)
      .bind(challenge, number)
      .all<{ player: string; runs: number }>(),
    db
      .prepare("SELECT player, SUM(CAST(json_extract(args, '$.tickets') AS INTEGER)) AS tickets FROM events WHERE address = ? AND name = 'TicketsAdded' AND season = ? GROUP BY player")
      .bind(season, number)
      .all<{ player: string; tickets: number }>(),
    db
      .prepare("SELECT player, json_extract(args, '$.amount') AS amount FROM events WHERE address = ? AND name = 'Claimed' AND season = ?")
      .bind(season, number)
      .all<{ player: string; amount: string }>(),
  ]);
  const ticketsOf = new Map(tickets.results.map((row) => [row.player, BigInt(row.tickets)]));
  const claimOf = new Map(claims.results.map((row) => [row.player, row.amount]));
  const players = started.results.map(({ player, runs }): IndexedSeasonPlayer => {
    const claimed = claimOf.get(player);
    return { player, runs, tickets: String(ticketsOf.get(player) ?? 0n), ...(claimed === undefined ? {} : { claimed }) };
  });
  const openedArgs = opened === null ? undefined : (JSON.parse(opened.args) as Record<string, string>);
  const closedArgs = closed === null ? undefined : (JSON.parse(closed.args) as Record<string, string>);
  return {
    head,
    season,
    challenge,
    number,
    ...(opened === null || openedArgs === undefined
      ? {}
      : { opened: { blockNumber: opened.block_number, start: openedArgs.start as string, end: openedArgs.end as string, referee: openedArgs.referee as string } }),
    ...(closed === null || closedArgs === undefined
      ? {}
      : { closed: { blockNumber: closed.block_number, rake: closedArgs.rake as string, playersPot: closedArgs.playersPot as string } }),
    totals: { runs: players.reduce((sum, { runs }) => sum + runs, 0), tickets: String([...ticketsOf.values()].reduce((sum, value) => sum + value, 0n)) },
    players,
  };
}

async function route(db: Database, config: IndexerConfig, parts: string[]): Promise<unknown> {
  const seasons = config.generations.map(({ season }) => season);
  const challenges = config.generations.map(({ challenge }) => challenge);
  const [what, first, second] = parts;
  if (what === "head" && parts.length === 1) return headOf(db, config);
  if (parts.length !== 3 || first === undefined || second === undefined) throw new NotFound(`no such resource: ${parts.join("/")}`);
  switch (what) {
    case "seasons":
      return seasonOf(db, config, addressIn(first, seasons, "Season"), numberIn(second, "season number"));
    case "players": {
      const challenge = addressIn(first, challenges, "Challenge");
      const player = second.toLowerCase();
      if (!ADDRESS.test(player)) throw new NotFound(`${second} is not an address`);
      return { head: await headOf(db, config), challenge, player, runs: await runsWhere(db, challenge, `${STARTED_BY} AND player = ?`, challenge, player) };
    }
    case "runs": {
      const challenge = addressIn(first, challenges, "Challenge");
      const runId = numberIn(second, "run id");
      const [run] = await runsWhere(db, challenge, `${STARTED_BY} AND run_id = ?`, challenge, runId);
      if (run === undefined) throw new NotFound(`the index holds no run ${runId} of ${challenge}`);
      return { head: await headOf(db, config), challenge, run };
    }
    case "commits": {
      const challenge = addressIn(first, challenges, "Challenge");
      const season = numberIn(second, "season number");
      const runs = await runsWhere(db, challenge, `${STARTED_BY} AND season = ?`, challenge, season);
      return { head: await headOf(db, config), challenge, season, runs: runs.filter((run) => run.committed !== undefined) };
    }
    default:
      throw new NotFound(`no such resource: ${parts.join("/")}`);
  }
}

export const API_PREFIX = "/api/index/";

/** The answer to `request`, a GET under API_PREFIX. */
export async function handleApi(request: Request, db: Database, config: IndexerConfig): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" && request.method !== "HEAD") return answer(405, { error: "the index is read-only: use GET" });
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(API_PREFIX)) return answer(404, { error: `the index answers under ${API_PREFIX}` });
  try {
    return answer(200, await route(db, config, pathname.slice(API_PREFIX.length).split("/").filter((part) => part !== "")));
  } catch (error) {
    if (error instanceof NotFound) return answer(404, { error: error.message });
    // The Worker's logs keep the cause; the reader learns the index cannot answer, and reads the chain.
    console.error("season index:", error);
    return answer(503, { error: `the index cannot answer: ${error instanceof Error ? error.message : String(error)}` });
  }
}
