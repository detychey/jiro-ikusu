// Past events without an indexer (plan M5.3): eth_getLogs over a range of blocks, in chunks, as
// public RPCs cap the blocks one call may span, and the first block at a block.timestamp, by
// search, so that a season's or a commit's logs are read from their first block on. A season whose
// open block the deployment records needs no search (plan M5.27).

import type { BaseContract, Log, LogDescription, Provider } from "ethers";
import { chainErrorMessage } from "./contracts";

/** The blocks one eth_getLogs call spans at most: the public RPC's cap. */
export const LOG_CHUNK_BLOCKS = 10_000;

/** The blocks one eth_getLogs call may span on RPCs that cap it below LOG_CHUNK_BLOCKS, by host:
 *  Alchemy's free tier takes 10 on Arbitrum (plan M5.27; measured on 2026-11-30). */
const LOG_CHUNK_BLOCKS_BY_HOST: Readonly<Record<string, number>> = { "arb-sepolia.g.alchemy.com": 10 };

/** The blocks one eth_getLogs call to the RPC at `url` may span. */
export function logChunkBlocksOf(url: string): number {
  return LOG_CHUNK_BLOCKS_BY_HOST[new URL(url).hostname] ?? LOG_CHUNK_BLOCKS;
}

/**
 * The first block from block `from` on whose timestamp is at or after `timestamp`; the latest
 * block's number plus one if there is none yet. Block timestamps never decrease, so a binary search
 * finds it. With `near`, the answer is expected a few blocks after `from`: blocks `from`,
 * `from` + 2, + 6, + 14… are tried first, each gap twice the last, so that it costs a few calls,
 * not one per halving of the whole chain.
 */
export async function firstBlockAt(provider: Provider, timestamp: bigint, { from = 0, near = false }: { from?: number; near?: boolean } = {}): Promise<number> {
  const isBefore = async (number: number): Promise<boolean> => {
    const block = await provider.getBlock(number);
    if (block === null) throw new Error(`the node returned no block ${number}`);
    return BigInt(block.timestamp) < timestamp;
  };
  let low = from;
  let high = (await provider.getBlockNumber()) + 1;
  for (let step = 1; near && low < high; step *= 2) {
    const probe = Math.min(low + step - 1, high - 1);
    if (!(await isBefore(probe))) {
      high = probe;
      break;
    }
    low = probe + 1;
  }
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (await isBefore(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The `contract`'s `event` logs whose indexed arguments are `args`, from block `from` to `to`
 *  inclusive, oldest first, read in calls of at most `chunk` blocks. */
export async function eventLogs(
  provider: Provider,
  contract: BaseContract,
  event: string,
  args: unknown[],
  from: number,
  to: number,
  chunk = LOG_CHUNK_BLOCKS,
): Promise<{ log: Log; event: LogDescription }[]> {
  const address = await contract.getAddress();
  const topics = contract.interface.encodeFilterTopics(event, args);
  const found: { log: Log; event: LogDescription }[] = [];
  for (let start = from; start <= to; start += chunk) {
    const end = Math.min(start + chunk - 1, to);
    let logs: Log[];
    try {
      logs = await provider.getLogs({ address, topics, fromBlock: start, toBlock: end });
    } catch (error) {
      throw new Error(`eth_getLogs of ${event} in blocks ${start} to ${end}: ${chainErrorMessage(error, [])}`, { cause: error });
    }
    for (const log of logs) {
      const parsed = contract.interface.parseLog(log);
      if (parsed === null) throw new Error(`log ${log.index} of transaction ${log.transactionHash} is not ${event}`);
      found.push({ log, event: parsed });
    }
  }
  return found;
}
