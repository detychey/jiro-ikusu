// The RPC proxy Worker (plan M5.27), on the route jiro-ikusu.win/api/rpc: it reads Arbitrum Sepolia
// through the provider in the RPC_UPSTREAM secret, which the owner sets, for the contracts of
// deployments/arbitrum-sepolia.json, as built into it; wrangler.toml binds RATE_LIMIT.

import record from "../../deployments/arbitrum-sepolia.json";
import { recordAddresses, rpcHandler, type RpcEnv } from "./handler";

const handle = rpcHandler(recordAddresses(record));

export default {
  fetch(request: Request, env: RpcEnv): Promise<Response> {
    return handle(request, env, { fetch: (url, init) => fetch(url, init), cache: caches.default, now: Date.now });
  },
};
