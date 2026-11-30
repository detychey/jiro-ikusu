// The season index Worker (plan M5.28): a cron step every minute that follows the chain into D1
// (follow.ts), and the read-only API on jiro-ikusu.win/api/index/* (api.ts). wrangler.toml binds
// the D1 database INDEX and sets the network's vars; it needs no secret.

import { handleApi } from "./api";
import { indexerConfig, type IndexerVars } from "./config";
import { followChain } from "./follow";
import { jsonRpc } from "./rpc";
import type { Database } from "./store";

interface Env extends IndexerVars {
  INDEX: Database;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleApi(request, env.INDEX, indexerConfig(env));
  },
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const config = indexerConfig(env);
    const step = await followChain(env.INDEX, jsonRpc(config.rpcUrl, fetch), config, Math.floor(Date.now() / 1000));
    console.log("season index:", JSON.stringify(step));
  },
};
