// The limits the web app's chain reads and the RPC proxy of rpc/ share (plan M5.27).

/** The blocks one eth_getLogs call spans at most: the public RPC's cap, which the proxy keeps. */
export const LOG_CHUNK_BLOCKS = 10_000;

/** The calls one JSON-RPC batch holds at most: the proxy refuses a larger one, and the app's
 *  provider never sends one. */
export const RPC_BATCH_MAX = 20;

/** The path of the proxy on the site's own origin, jiro-ikusu.win. */
export const RPC_PROXY_PATH = "/api/rpc";
