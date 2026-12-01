// A fake Arbitrum for the season index's tests (plan M5.28): blocks with hashes, Season and
// Challenge logs encoded with the contracts' ABIs, the commit transactions, and the JSON-RPC
// methods the cron step calls, answering only what a node would.

import { Interface } from "ethers";
import { CHALLENGE_ABI } from "../src/chain/bindings/Challenge";
import { SEASON_ABI } from "../src/chain/bindings/Season";
import type { IndexerConfig } from "../indexer/config";
import type { RpcLog } from "../indexer/events";
import type { Rpc } from "../indexer/rpc";

export const SEASON = new Interface(SEASON_ABI);
export const CHALLENGE = new Interface(CHALLENGE_ABI);
export const SEASON_ADDRESS = "0x00000000000000000000000000000000000000a5";
export const CHALLENGE_ADDRESS = "0x00000000000000000000000000000000000000c6";
export const OLD_SEASON_ADDRESS = "0x00000000000000000000000000000000000000b5";
export const OLD_CHALLENGE_ADDRESS = "0x00000000000000000000000000000000000000d6";
export const ALICE = "0x00000000000000000000000000000000000000a1";
export const BOB = "0x00000000000000000000000000000000000000b2";

export const CONFIG: IndexerConfig = {
  network: "arbitrum-sepolia",
  chainId: 421614,
  rpcUrl: "https://rpc.invalid",
  backupRpcUrl: "https://backup-rpc.invalid",
  startBlock: 100,
  confirmations: 5,
  chunkBlocks: 10,
  maxChunksPerStep: 3,
  generations: [
    { season: SEASON_ADDRESS, challenge: CHALLENGE_ADDRESS },
    { season: OLD_SEASON_ADDRESS, challenge: OLD_CHALLENGE_ADDRESS },
  ],
};

const hex = (n: number) => `0x${n.toString(16)}`;
const word = (byte: string) => `0x${byte.repeat(32)}`;

interface ChainLog {
  address: string;
  blockNumber: number;
  txHash: string;
  topics: string[];
  data: string;
}

/** A chain whose block n has hash `fork`-n and timestamp 1,000,000 + n, up to `head`. */
export class FakeChain implements Rpc {
  head = 200;
  fork = "a";
  logs: ChainLog[] = [];
  transactions = new Map<string, { to: string; input: string; blockNumber: number }>();
  /** Each call's method and, for eth_getLogs, its block range. */
  calls: string[] = [];

  hashOf(n: number): string {
    return `0x${this.fork.repeat(2)}${n.toString(16).padStart(62, "0")}`;
  }

  log(contract: Interface, address: string, blockNumber: number, name: string, args: unknown[], txHash = word(blockNumber.toString(16).padStart(2, "0").slice(-2))): this {
    this.logs.push({ address, blockNumber, txHash, ...contract.encodeEventLog(name, args) });
    return this;
  }

  commit(blockNumber: number, runId: bigint, input: string, txHash: string): this {
    this.log(CHALLENGE, CHALLENGE_ADDRESS, blockNumber, "RunCommitted", [runId, word("cc"), 5_000n], txHash);
    this.transactions.set(txHash, { to: CHALLENGE_ADDRESS, input, blockNumber });
    return this;
  }

  async call<T>(method: string, params: unknown[]): Promise<T> {
    if (method === "eth_blockNumber") {
      this.calls.push(method);
      return hex(this.head) as T;
    }
    if (method === "eth_getBlockByNumber") {
      const n = Number(params[0]);
      this.calls.push(`${method} ${n}`);
      return (n > this.head ? null : { number: hex(n), hash: this.hashOf(n), timestamp: hex(1_000_000 + n) }) as T;
    }
    if (method === "eth_getLogs") {
      const [{ address, topics, fromBlock, toBlock }] = params as [{ address: string[]; topics: string[][]; fromBlock: string; toBlock: string }];
      const [from, to] = [Number(fromBlock), Number(toBlock)];
      this.calls.push(`${method} ${from}-${to}`);
      if (to > this.head) throw new Error(`eth_getLogs beyond the head ${this.head}`);
      const index = new Map<number, number>();
      return this.logs
        .filter((log) => log.blockNumber >= from && log.blockNumber <= to && address.includes(log.address) && topics[0]?.includes(log.topics[0] as string))
        .map((log): RpcLog => {
          const logIndex = index.get(log.blockNumber) ?? 0;
          index.set(log.blockNumber, logIndex + 1);
          return { address: log.address, topics: log.topics, data: log.data, blockNumber: hex(log.blockNumber), blockHash: this.hashOf(log.blockNumber), transactionHash: log.txHash, logIndex: hex(logIndex) };
        }) as T;
    }
    if (method === "eth_getTransactionByHash") {
      this.calls.push(method);
      const sent = this.transactions.get(params[0] as string);
      return (sent === undefined ? null : { hash: params[0], blockNumber: hex(sent.blockNumber), to: sent.to, input: sent.input }) as T;
    }
    throw new Error(`the fake chain does not serve ${method}`);
  }

  async batch<T>(calls: { method: string; params: unknown[] }[]): Promise<T[]> {
    return Promise.all(calls.map(({ method, params }) => this.call<T>(method, params)));
  }
}
