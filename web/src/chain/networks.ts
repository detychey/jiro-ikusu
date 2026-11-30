// The networks the web app plays on, each with the parameters a wallet needs to add it
// (EIP-3085), by the name of its record in deployments/ (deployments/README.md), and a provider
// for the pages' reads, through the network's public RPC.

import { FetchRequest, JsonRpcProvider } from "ethers";
import { ALCHEMY_FAUCET, ARBITRUM_SEPOLIA_FAUCETS, type Faucet } from "./faucets";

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
  /** The season index's API (plan M5.28; docs/INDEXER.md), a cache the chain checks; none on a local chain. */
  seasonIndexUrl?: string;
}

export const ARBITRUM_SEPOLIA: Network = {
  name: "arbitrum-sepolia",
  chainId: 421614,
  chainName: "Arbitrum Sepolia",
  rpcUrls: ["https://sepolia-rollup.arbitrum.io/rpc"],
  blockExplorerUrls: ["https://sepolia.arbiscan.io"],
  // The one faucet that was up (owner, 2026-11-30).
  faucetUrl: ALCHEMY_FAUCET.url,
  faucets: ARBITRUM_SEPOLIA_FAUCETS,
  seasonIndexUrl: "https://jiro-ikusu.win/api/index",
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

/** How long the pages wait for one answer of the RPC: a request that hangs fails then, and the run
 *  flow retries it (plan M5.31), where ethers would wait 300 s. */
export const RPC_TIMEOUT_MS = 8_000;
/** How often a page asks its RPC for a new block while it waits for a receipt, as the wallet's
 *  provider asked before every read went through the page's (plan M5.31). */
const RECEIPT_POLL_MS = 1_000;

/** The public RPC that the pages read `network` through. */
export function publicRpcOf(network: Network): string {
  const [rpc] = network.rpcUrls;
  if (rpc === undefined) throw new Error(`${network.chainName} has no public RPC`);
  return rpc;
}

/** A provider that reads `network` through its public RPC, with no wallet. */
export function readOnlyProvider(network: Network): JsonRpcProvider {
  const request = new FetchRequest(publicRpcOf(network));
  request.timeout = RPC_TIMEOUT_MS;
  return new JsonRpcProvider(request, network.chainId, { staticNetwork: true, cacheTimeout: -1, pollingInterval: RECEIPT_POLL_MS });
}
