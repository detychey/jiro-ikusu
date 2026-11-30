// The season index's store (plan M5.28): the part of D1's binding it uses, and its writes. Every
// write is idempotent: a log is keyed by (txHash, logIndex) and a commit transaction by its hash,
// both inserted OR IGNORE, so that a step replayed after a failure, or blocks indexed twice after
// a rewind, store nothing twice. A step's rows and its cursor go in one batch, which D1 runs as one
// transaction: the cursor never passes a block whose logs are not stored.

import type { IndexedEvent } from "./events";

export type SqlValue = string | number | null;

export interface Statement {
  bind(...values: SqlValue[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

/** The subset of D1's binding the index uses. */
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
}

export interface Cursor {
  blockNumber: number;
  blockHash: string;
  blockTimestamp: number;
  indexedAt: number;
}

export interface CommitTransaction {
  txHash: string;
  blockNumber: number;
  to: string | null;
  input: string;
}

export interface StepStatus {
  ranAt: number;
  outcome: "ok" | "error";
  detail: string;
}

export async function recordStep(db: Database, status: StepStatus): Promise<void> {
  await db
    .prepare("INSERT OR REPLACE INTO step_status (id, ran_at, outcome, detail) VALUES (1, ?, ?, ?)")
    .bind(status.ranAt, status.outcome, status.detail)
    .run();
}

export async function readStep(db: Database): Promise<StepStatus | undefined> {
  const row = await db.prepare("SELECT ran_at, outcome, detail FROM step_status WHERE id = 1").first<{ ran_at: number; outcome: "ok" | "error"; detail: string }>();
  if (row === null) return undefined;
  return { ranAt: row.ran_at, outcome: row.outcome, detail: row.detail };
}

export async function readCursor(db: Database): Promise<Cursor | undefined> {
  const row = await db
    .prepare("SELECT block_number, block_hash, block_timestamp, indexed_at FROM cursor WHERE id = 1")
    .first<{ block_number: number; block_hash: string; block_timestamp: number; indexed_at: number }>();
  if (row === null) return undefined;
  return { blockNumber: row.block_number, blockHash: row.block_hash, blockTimestamp: row.block_timestamp, indexedAt: row.indexed_at };
}

function cursorWrite(db: Database, cursor: Cursor): Statement {
  return db
    .prepare(
      "INSERT INTO cursor (id, block_number, block_hash, block_timestamp, indexed_at) VALUES (1, ?, ?, ?, ?) " +
        "ON CONFLICT (id) DO UPDATE SET block_number = excluded.block_number, block_hash = excluded.block_hash, " +
        "block_timestamp = excluded.block_timestamp, indexed_at = excluded.indexed_at",
    )
    .bind(cursor.blockNumber, cursor.blockHash, cursor.blockTimestamp, cursor.indexedAt);
}

/** Stores `events` and `commits`, and moves the cursor to `cursor`, in one transaction. */
export async function storeStep(db: Database, events: IndexedEvent[], commits: CommitTransaction[], cursor: Cursor): Promise<void> {
  const insertEvent = db.prepare(
    "INSERT OR IGNORE INTO events (tx_hash, log_index, block_number, block_hash, address, name, run_id, season, player, args) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const insertCommit = db.prepare("INSERT OR IGNORE INTO commit_transactions (tx_hash, block_number, to_address, input) VALUES (?, ?, ?, ?)");
  await db.batch([
    ...events.map((event) =>
      insertEvent.bind(event.txHash, event.logIndex, event.blockNumber, event.blockHash, event.address, event.name, event.runId, event.season, event.player, JSON.stringify(event.args)),
    ),
    ...commits.map((commit) => insertCommit.bind(commit.txHash, commit.blockNumber, commit.to, commit.input)),
    cursorWrite(db, cursor),
  ]);
}

/** Forgets every block after `cursor.blockNumber`, and sets the cursor there: a reorg's rewind. */
export async function rewindTo(db: Database, cursor: Cursor): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM events WHERE block_number > ?").bind(cursor.blockNumber),
    db.prepare("DELETE FROM commit_transactions WHERE block_number > ?").bind(cursor.blockNumber),
    cursorWrite(db, cursor),
  ]);
}

/** Forgets everything: the next step indexes again from the start block. */
export async function resetIndex(db: Database): Promise<void> {
  await db.batch([db.prepare("DELETE FROM events"), db.prepare("DELETE FROM commit_transactions"), db.prepare("DELETE FROM cursor")]);
}
