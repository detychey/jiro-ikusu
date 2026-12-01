// The season index's configuration (plan M5.28): the network, from wrangler.toml's vars, and the
// Season and Challenge of every generation of that network's deployment record, which the Worker
// bundles. A mainnet is another wrangler environment with its own vars and D1 database.

import arbitrumSepolia from "../../deployments/arbitrum-sepolia.json";
import type { ContractKind } from "./events";

const RECORDS: Record<string, unknown> = { "arbitrum-sepolia": arbitrumSepolia };

export interface Generation {
  season: string;
  challenge: string;
}

export interface IndexerConfig {
  network: string;
  chainId: number;
  /** The RPC the logs, blocks and commit transactions are read from. */
  rpcUrl: string;
  /** The RPC read once `rpcUrl` fails, for the rest of the cron step (plan M5.36). */
  backupRpcUrl: string;
  /** The first block indexed, the earliest season's open (startBlockOf): no indexed event of a season is older. */
  startBlock: number;
  /** How far behind the head the index stays, in blocks, so that a reorg rarely reaches it. */
  confirmations: number;
  /** The blocks one eth_getLogs call spans at most. */
  chunkBlocks: number;
  /** The eth_getLogs calls one cron step makes at most: a backfill catches up over several steps. */
  maxChunksPerStep: number;
  /** Every generation, newest first, as the record lists them; addresses lowercase. */
  generations: Generation[];
}

/** The vars of wrangler.toml; every one is required. */
export interface IndexerVars {
  NETWORK: string;
  RPC_URL: string;
  BACKUP_RPC_URL: string;
  START_BLOCK: string;
  CONFIRMATIONS: string;
  CHUNK_BLOCKS: string;
  MAX_CHUNKS_PER_STEP: string;
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

function positiveInteger(vars: IndexerVars, name: keyof IndexerVars): number {
  const text = vars[name];
  if (typeof text !== "string" || !/^[0-9]+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < 1) {
    throw new Error(`the Worker's var ${name} is ${JSON.stringify(text)}, not a positive integer`);
  }
  return Number(text);
}

function httpUrl(vars: IndexerVars, name: "RPC_URL" | "BACKUP_RPC_URL"): string {
  const text = vars[name];
  if (typeof text !== "string" || !/^https?:\/\//.test(text)) throw new Error(`the Worker's var ${name} is not an http(s) URL`);
  return text;
}

/** A generation of a deployment record, as far as the index reads it. */
interface RecordGeneration {
  Season?: unknown;
  Challenge?: unknown;
  seasons?: Record<string, unknown>;
  openBlocks?: Record<string, unknown>;
}

function recordGenerations(record: unknown, network: string): { chainId: number; generations: RecordGeneration[] } {
  const where = `deployments/${network}.json`;
  const { network: named, chainId, generations } = (record ?? {}) as { network?: unknown; chainId?: unknown; generations?: unknown };
  if (named !== network || !Number.isSafeInteger(chainId)) throw new Error(`${where} is not ${network}'s deployment record`);
  if (!Array.isArray(generations) || generations.length === 0) throw new Error(`${where} has no generation`);
  return { chainId: chainId as number, generations };
}

/** The generations of `record`, a parsed deployments/<network>.json, which must be `network`'s. */
export function generationsOf(record: unknown, network: string): { chainId: number; generations: Generation[] } {
  const { chainId, generations } = recordGenerations(record, network);
  return {
    chainId,
    generations: generations.map(({ Season: season, Challenge: challenge }, i) => {
      if (typeof season !== "string" || !ADDRESS.test(season) || typeof challenge !== "string" || !ADDRESS.test(challenge)) {
        throw new Error(`deployments/${network}.json: generation ${i} has no Season or Challenge address`);
      }
      return { season: season.toLowerCase(), challenge: challenge.toLowerCase() };
    }),
  };
}

/**
 * The first block to index for `record`: the earliest block of a season's open, as `openBlocks`
 * records it (plan M5.27), or `fallback`, START_BLOCK, while a season has no open block, having
 * opened before them, or no season has opened. Every indexed event of a season comes at or after
 * its open.
 */
export function startBlockOf(record: unknown, network: string, fallback: number): number {
  const labelled = recordGenerations(record, network).generations.flatMap(({ seasons = {}, openBlocks = {} }) =>
    Object.keys(seasons).map((label) => ({ label, block: openBlocks[label] })),
  );
  const opens = labelled.flatMap(({ label, block }) => {
    if (block === undefined) return [];
    if (typeof block !== "number" || !Number.isSafeInteger(block) || block < 1) throw new Error(`deployments/${network}.json: openBlocks.${label} is not a block number`);
    return [block];
  });
  const everySeasonHasItsOpen = labelled.length > 0 && opens.length === labelled.length;
  return everySeasonHasItsOpen ? Math.min(...opens) : Math.min(fallback, ...opens);
}

export function indexerConfig(vars: IndexerVars, records: Record<string, unknown> = RECORDS): IndexerConfig {
  const record = records[vars.NETWORK];
  if (record === undefined) throw new Error(`the Worker bundles no deployment record of the network ${JSON.stringify(vars.NETWORK)}`);
  return {
    network: vars.NETWORK,
    ...generationsOf(record, vars.NETWORK),
    rpcUrl: httpUrl(vars, "RPC_URL"),
    backupRpcUrl: httpUrl(vars, "BACKUP_RPC_URL"),
    startBlock: startBlockOf(record, vars.NETWORK, positiveInteger(vars, "START_BLOCK")),
    confirmations: positiveInteger(vars, "CONFIRMATIONS"),
    chunkBlocks: positiveInteger(vars, "CHUNK_BLOCKS"),
    maxChunksPerStep: positiveInteger(vars, "MAX_CHUNKS_PER_STEP"),
  };
}

/** Every indexed address, Seasons and Challenges, lowercase. */
export function indexedAddresses(config: Pick<IndexerConfig, "generations">): string[] {
  return config.generations.flatMap(({ season, challenge }) => [season, challenge]);
}

/** Which contract `address` (lowercase) is, if it is indexed. */
export function kindOf(config: Pick<IndexerConfig, "generations">, address: string): ContractKind | undefined {
  if (config.generations.some(({ season }) => season === address)) return "Season";
  if (config.generations.some(({ challenge }) => challenge === address)) return "Challenge";
  return undefined;
}
