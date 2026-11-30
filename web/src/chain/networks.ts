// The networks the web app plays on, each with the parameters a wallet needs to add it
// (EIP-3085), by the name of its record in deployments/ (deployments/README.md), and a provider
// for the pages that only read the chain: through the site's RPC proxy (rpc/, plan M5.27) where the
// network has one, and the network's public RPC when the proxy fails or the page has none.

import { type FetchRequest, type JsonRpcPayload, JsonRpcProvider, type JsonRpcResult } from "ethers";
import { RPC_BATCH_MAX, RPC_PROXY_PATH } from "../../rpc/limits";
import { ARBITRUM_SEPOLIA_FAUCETS, type Faucet } from "./faucets";

export interface Network {
  name: string;
  chainId: number;
  chainName: string;
  rpcUrls: string[];
  blockExplorerUrls: string[];
  /** Where testers get the network's ETH; none on a local chain, whose accounts start funded. */
  faucetUrl?: string;
  /** The faucets the Challenge page lists when the wallet cannot pay a run; none on a mainnet. */
  faucets?: readonly Faucet[];
  /** The path of the site's read-only RPC proxy for the network, on the page's own origin. */
  rpcProxyPath?: string;
}

export const ARBITRUM_SEPOLIA: Network = {
  name: "arbitrum-sepolia",
  chainId: 421614,
  chainName: "Arbitrum Sepolia",
  rpcUrls: ["https://sepolia-rollup.arbitrum.io/rpc"],
  blockExplorerUrls: ["https://sepolia.arbiscan.io"],
  // Arbitrum's own list of faucets, which stays current as single faucets come and go.
  faucetUrl: "https://docs.arbitrum.io/for-devs/dev-tools-and-resources/chain-info#faucet-list",
  faucets: ARBITRUM_SEPOLIA_FAUCETS,
  rpcProxyPath: RPC_PROXY_PATH,
};

/** The anvil chain of scripts/contracts/localnet.mjs, on its default port. */
export const LOCAL: Network = {
  name: "local",
  chainId: 31337,
  chainName: "Jiro-ikusu local chain",
  rpcUrls: ["http://127.0.0.1:8545"],
  blockExplorerUrls: [],
};

const NETWORKS = [ARBITRUM_SEPOLIA, LOCAL];

export function networkNamed(name: string): Network {
  const network = NETWORKS.find((known) => known.name === name);
  if (network === undefined) {
    throw new Error(`unknown network ${JSON.stringify(name)}: expected one of ${NETWORKS.map((known) => known.name).join(", ")}`);
  }
  return network;
}

/** The page's network: `?network=<name>`, Arbitrum Sepolia by default. */
export function networkOfPage(search: string): Network {
  return networkNamed(new URLSearchParams(search).get("network") ?? ARBITRUM_SEPOLIA.name);
}

/** How long a provider sends its calls to the public RPC alone once the proxy has failed. */
export const PROXY_PAUSE_MS = 60_000;

/**
 * A provider that sends its calls to `proxy` first, and to the public RPC it was built with when
 * the proxy cannot answer them: a network error, an HTTP error status (a preview site has no
 * proxy, an overloaded upstream answers 429 or 5xx) or a body that is not JSON-RPC. It then
 * leaves the proxy alone for PROXY_PAUSE_MS. JSON-RPC errors, such as a revert, are answers.
 */
export class ProxiedRpcProvider extends JsonRpcProvider {
  readonly #proxy: string;
  readonly #now: () => number;
  #pausedUntil = 0;

  constructor(proxy: string, publicRpc: string | FetchRequest, chainId: number, now: () => number = Date.now) {
    super(publicRpc, chainId, { staticNetwork: true, cacheTimeout: -1, batchMaxCount: RPC_BATCH_MAX });
    this.#proxy = proxy;
    this.#now = now;
  }

  override async _send(payload: JsonRpcPayload | JsonRpcPayload[]): Promise<JsonRpcResult[]> {
    if (this.#now() >= this.#pausedUntil) {
      const answers = await this.#sendToProxy(payload);
      if (answers !== undefined) return answers;
      this.#pausedUntil = this.#now() + PROXY_PAUSE_MS;
    }
    return super._send(payload);
  }

  /** The proxy's answers, or undefined when it gives none. */
  async #sendToProxy(payload: JsonRpcPayload | JsonRpcPayload[]): Promise<JsonRpcResult[] | undefined> {
    try {
      const response = await fetch(this.#proxy, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok) return undefined;
      const body: unknown = await response.json();
      const answers = Array.isArray(body) ? body : [body];
      return answers.every((answer) => answer !== null && typeof answer === "object" && "id" in answer) ? (answers as JsonRpcResult[]) : undefined;
    } catch {
      // A network error or a body that is not JSON: the public RPC answers instead.
      return undefined;
    }
  }
}

/** A provider that reads `network` with no wallet: through the RPC proxy on the page's origin
 *  `origin` when the network has one, and through its public RPC otherwise or as the fallback. */
export function readOnlyProvider(network: Network, origin: string | undefined = globalThis.location?.origin): JsonRpcProvider {
  const [rpc] = network.rpcUrls;
  if (rpc === undefined) throw new Error(`${network.chainName} has no public RPC`);
  if (network.rpcProxyPath !== undefined && origin !== undefined && origin.startsWith("http")) {
    return new ProxiedRpcProvider(new URL(network.rpcProxyPath, origin).href, rpc, network.chainId);
  }
  return new JsonRpcProvider(rpc, network.chainId, { staticNetwork: true, cacheTimeout: -1 });
}
