// The networks the web app plays on, each with the parameters a wallet needs to add it
// (EIP-3085), by the name of its record in deployments/ (deployments/README.md), and a provider
// for the pages that only read the chain, through the network's public RPC.

import { JsonRpcProvider } from "ethers";
import { ALCHEMY_FAUCET, ARBITRUM_SEPOLIA_FAUCETS, type Faucet } from "./faucets";

export interface Network {
  name: string;
  chainId: number;
  chainName: string;
  rpcUrls: string[];
  blockExplorerUrls: string[];
  /** Where testers get the network's ETH; none on a local chain, whose accounts start funded. */
  faucetUrl?: string;
  /** One faucet the wallet panel names beside `faucetUrl`. */
  featuredFaucet?: Faucet;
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
  // Arbitrum's own list of faucets, which stays current as single faucets come and go.
  faucetUrl: "https://docs.arbitrum.io/chain-info#faucet-list",
  featuredFaucet: ALCHEMY_FAUCET,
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

/** A provider that reads `network` through its public RPC, with no wallet. */
export function readOnlyProvider(network: Network): JsonRpcProvider {
  const [rpc] = network.rpcUrls;
  if (rpc === undefined) throw new Error(`${network.chainName} has no public RPC`);
  return new JsonRpcProvider(rpc, network.chainId, { staticNetwork: true, cacheTimeout: -1 });
}
