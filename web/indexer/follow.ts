// The season index's cron step (plan M5.28). It follows the chain from the stored cursor, the last
// block whose logs are all stored, to `confirmations` blocks behind the head, in eth_getLogs calls
// of `chunkBlocks` blocks, at most `maxChunksPerStep` of them, over every Season and Challenge of
// the deployment record at once. For each RunCommitted it also stores the transaction's input,
// which carries the run's journals. Before it moves on, it checks that the cursor's block is still
// on the chain: if its hash changed, a reorg reached it, and the step rewinds `confirmations`
// blocks, deleting what it stored there, and stops; the next step checks again from there.

import { indexedAddresses, type IndexerConfig, kindOf } from "./config";
import { decodeLog, quantity, type RpcLog, TOPICS } from "./events";
import type { Rpc } from "./rpc";
import { type CommitTransaction, type Cursor, type Database, readCursor, resetIndex, rewindTo, storeStep } from "./store";

interface RpcBlock {
  number: string;
  hash: string;
  timestamp: string;
}

interface RpcTransaction {
  hash: string;
  blockNumber: string | null;
  to: string | null;
  input: string;
}

export type StepResult =
  | { kind: "indexed"; from: number; to: number; events: number }
  | { kind: "up to date"; head: number; cursor: number }
  | { kind: "rewound"; from: number; to: number };

const hex = (number: number): string => `0x${number.toString(16)}`;

async function blockAt(rpc: Rpc, number: number): Promise<RpcBlock> {
  const block = await rpc.call<RpcBlock | null>("eth_getBlockByNumber", [hex(number), false]);
  if (block === null) throw new Error(`the RPC has no block ${number}`);
  return block;
}

function cursorAt(block: RpcBlock, now: number): Cursor {
  return {
    blockNumber: quantity(block.number, "a block's number"),
    blockHash: block.hash.toLowerCase(),
    blockTimestamp: quantity(block.timestamp, "a block's timestamp"),
    indexedAt: now,
  };
}

/** The calls one JSON-RPC batch carries at most, under public RPCs' batch limits. */
export const BATCH_CALLS = 20;

async function commitTransactions(rpc: Rpc, hashes: string[]): Promise<CommitTransaction[]> {
  const transactions: (RpcTransaction | null)[] = [];
  for (let at = 0; at < hashes.length; at += BATCH_CALLS) {
    const calls = hashes.slice(at, at + BATCH_CALLS).map((hash) => ({ method: "eth_getTransactionByHash", params: [hash] }));
    transactions.push(...(await rpc.batch<RpcTransaction | null>(calls)));
  }
  return transactions.map((transaction, i) => {
    if (transaction === null || transaction.blockNumber === null) throw new Error(`the RPC has no mined transaction ${hashes[i]}`);
    return {
      txHash: transaction.hash.toLowerCase(),
      blockNumber: quantity(transaction.blockNumber, `transaction ${transaction.hash}'s block`),
      to: transaction.to === null ? null : transaction.to.toLowerCase(),
      input: transaction.input.toLowerCase(),
    };
  });
}

/** One cron step at Unix time `now`, in seconds. */
export async function followChain(db: Database, rpc: Rpc, config: IndexerConfig, now: number): Promise<StepResult> {
  const cursor = await readCursor(db);
  if (cursor !== undefined) {
    const block = await blockAt(rpc, cursor.blockNumber);
    if (block.hash.toLowerCase() !== cursor.blockHash) {
      const back = cursor.blockNumber - config.confirmations;
      if (back < config.startBlock) await resetIndex(db);
      else await rewindTo(db, cursorAt(await blockAt(rpc, back), now));
      return { kind: "rewound", from: cursor.blockNumber, to: Math.max(back, config.startBlock - 1) };
    }
  }
  const head = quantity(await rpc.call<string>("eth_blockNumber", []), "the head block");
  const target = head - config.confirmations;
  const from = cursor === undefined ? config.startBlock : cursor.blockNumber + 1;
  if (from > target) return { kind: "up to date", head, cursor: from - 1 };
  const to = Math.min(target, from + config.chunkBlocks * config.maxChunksPerStep - 1);

  const address = indexedAddresses(config);
  const logs: RpcLog[] = [];
  for (let start = from; start <= to; start += config.chunkBlocks) {
    const end = Math.min(start + config.chunkBlocks - 1, to);
    logs.push(...(await rpc.call<RpcLog[]>("eth_getLogs", [{ address, topics: [TOPICS], fromBlock: hex(start), toBlock: hex(end) }])));
  }
  const events = logs.map((log) => decodeLog(log, (at) => kindOf(config, at)));
  const committed = [...new Set(events.filter(({ name }) => name === "RunCommitted").map(({ txHash }) => txHash))];
  const commits = await commitTransactions(rpc, committed);
  await storeStep(db, events, commits, cursorAt(await blockAt(rpc, to), now));
  return { kind: "indexed", from, to, events: events.length };
}
