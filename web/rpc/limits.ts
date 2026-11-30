// The limits the web app's chain reads and the RPC proxy of rpc/ share (plan M5.27).

/** The blocks one eth_getLogs call spans at most: the public RPC's cap, which the proxy keeps. */
export const LOG_CHUNK_BLOCKS = 10_000;

/** The calls one JSON-RPC batch holds at most: the proxy refuses a larger one, and the app's
 *  provider never sends one. Ten eth_calls are 260 compute units, inside the 300 a second of
 *  Alchemy's free tier. */
export const RPC_BATCH_MAX = 10;

/** The path of the proxy on the site's own origin, jiro-ikusu.win. */
export const RPC_PROXY_PATH = "/api/rpc";

/** The blocks one eth_getLogs call may span on providers that cap it below LOG_CHUNK_BLOCKS, by
 *  host: Alchemy's free tier allows 10 on Arbitrum (its eth_getLogs reference, read 2026-11-30). */
const LOG_CHUNK_BLOCKS_BY_HOST: Readonly<Record<string, number>> = { "arb-sepolia.g.alchemy.com": 10 };

/** The blocks one eth_getLogs call to the RPC at `url` may span. */
export function logChunkBlocksOf(url: string): number {
  return LOG_CHUNK_BLOCKS_BY_HOST[new URL(url).hostname] ?? LOG_CHUNK_BLOCKS;
}
