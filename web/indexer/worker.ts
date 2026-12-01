// The season index Worker (plan M5.28): a cron step every minute that follows the chain into D1
// (follow.ts), and the read-only API on jiro-ikusu.win/api/index/* (api.ts), which answers only the
// site's pages and the operator's token (access.ts, plan M5.30). wrangler.toml binds the D1
// database INDEX and RATE_LIMIT, and sets the network's vars; the owner sets the INDEX_TOKEN secret.

import { type AccessEnv, type EdgeCache, serveIndex } from "./access";
import { handleApi } from "./api";
import { indexerConfig, type IndexerVars } from "./config";
import { followChain } from "./follow";
import { jsonRpc } from "./rpc";
import { type Database, recordStep } from "./store";

interface Env extends IndexerVars, AccessEnv {
  INDEX: Database;
}

/** The Workers runtime's caches.default, which the DOM's CacheStorage type does not name. */
const edgeCache = (): EdgeCache => (caches as unknown as { default: EdgeCache }).default;

export default {
  fetch(request: Request, env: Env, context: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    return serveIndex(request, env, edgeCache(), () => handleApi(request, env.INDEX, indexerConfig(env)), (promise) => context.waitUntil(promise));
  },
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const config = indexerConfig(env);
    const ranAt = Math.floor(Date.now() / 1000);
    try {
      const step = await followChain(env.INDEX, jsonRpc(config.rpcUrl, fetch, config.backupRpcUrl), config, ranAt);
      console.log("season index:", JSON.stringify(step));
      await recordStep(env.INDEX, { ranAt, outcome: "ok", detail: JSON.stringify(step) });
    } catch (error) {
      await recordStep(env.INDEX, { ranAt, outcome: "error", detail: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  },
};
