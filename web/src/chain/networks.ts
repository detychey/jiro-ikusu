// The networks the web app plays on, each with the parameters a wallet needs to add it
// (EIP-3085), by the name of its record in deployments/ (deployments/README.md), and a provider
// for the pages' reads, through the network's public RPC, and through a backup public RPC when
// that one fails (plan M5.36).

import { FetchRequest, type JsonRpcApiProviderOptions, type JsonRpcError, type JsonRpcPayload, JsonRpcProvider, type JsonRpcResult } from "ethers";
import { ALCHEMY_FAUCET, ARBITRUM_SEPOLIA_FAUCETS, type Faucet } from "./faucets";
import { isNodeFailureAnswer } from "../../indexer/rpc";
import { isRpcFailure } from "./retry";

export interface Network {
  name: string;
  chainId: number;
  chainName: string;
  rpcUrls: string[];
  /** Another public RPC that the pages read through when the first fails; never sent to a wallet,
   *  which gets `rpcUrls` only. */
  backupRpcUrl?: string;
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
  // PublicNode's: chain 421614, CORS for any origin, batches, and eth_getLogs over 10,000 blocks
  // (checked on 2026-12-01).
  backupRpcUrl: "https://arbitrum-sepolia-rpc.publicnode.com",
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

/** How long the pages read through the backup RPC first, once the public RPC failed. */
export const BACKUP_PREFERRED_MS = 60_000;

type Answer = JsonRpcResult | JsonRpcError;

async function postJsonRpc(request: FetchRequest, payload: JsonRpcPayload | JsonRpcPayload[]): Promise<Answer[]> {
  request.body = JSON.stringify(payload);
  request.setHeader("content-type", "application/json");
  const response = await request.send();
  response.assertOk();
  const answers: unknown = response.bodyJson;
  return (Array.isArray(answers) ? answers : [answers]) as Answer[];
}

function answerOf(answers: Answer[], call: JsonRpcPayload): Answer | undefined {
  return answers.find(({ id }) => id === call.id);
}

function failedOn(answers: Answer[], call: JsonRpcPayload): boolean {
  const answer = answerOf(answers, call);
  return answer === undefined || ("error" in answer && isNodeFailureAnswer(answer.error));
}

/** `request`, failing at once on HTTP 429 instead of waiting it out, so that the backup answers. */
function withoutThrottleRetries(request: FetchRequest): FetchRequest {
  const failing = request.clone();
  failing.retryFunc = async () => false;
  return failing;
}

/**
 * A provider that fails over between two RPCs request by request (plan M5.36). A request that
 * fails on the first RPC (isRpcFailure), or the calls of a batch that it answers with a node's
 * failure (isNodeFailureAnswer) or not at all, go to the other with the same payload; a revert is
 * an answer, never a failure. Once the primary fails, the backup goes first for
 * BACKUP_PREFERRED_MS, then the primary again. Being a JsonRpcProvider, it keeps `send`.
 */
export class FailoverProvider extends JsonRpcProvider {
  readonly #backup: FetchRequest;
  readonly #now: () => number;
  #backupPreferredUntil = -Infinity;

  constructor(primary: FetchRequest, backup: FetchRequest, chainId: number, options: JsonRpcApiProviderOptions, now: () => number = Date.now) {
    super(withoutThrottleRetries(primary), chainId, options);
    this.#backup = backup.clone();
    this.#now = now;
  }

  override async _send(payload: JsonRpcPayload | JsonRpcPayload[]): Promise<JsonRpcResult[]> {
    const backupFirst = this.#now() < this.#backupPreferredUntil;
    const [first, second] = backupFirst ? [this.#backup.clone(), this._getConnection()] : [this._getConnection(), this.#backup.clone()];
    const calls = Array.isArray(payload) ? payload : [payload];
    const answers = await postJsonRpc(first, payload).catch((error: unknown) => {
      if (!isRpcFailure(error)) throw error;
      return [];
    });
    const failed = calls.filter((call) => failedOn(answers, call));
    if (failed.length === 0) return answers as JsonRpcResult[];
    if (!backupFirst) this.#backupPreferredUntil = this.#now() + BACKUP_PREFERRED_MS;
    const retried = await postJsonRpc(second, Array.isArray(payload) ? failed : payload).catch((error: unknown) => {
      if (answers.length === 0) throw error;
      return [];
    });
    return calls.flatMap((call) => {
      const answer = (failed.includes(call) ? answerOf(retried, call) : undefined) ?? answerOf(answers, call);
      return answer === undefined ? [] : [answer as JsonRpcResult];
    });
  }
}

function rpcRequest(url: string): FetchRequest {
  const request = new FetchRequest(url);
  request.timeout = RPC_TIMEOUT_MS;
  return request;
}

/** A provider that reads `network` through its public RPC, and its backup RPC if it has one, with no wallet. */
export function readOnlyProvider(network: Network): JsonRpcProvider {
  const options = { staticNetwork: true, cacheTimeout: -1, pollingInterval: RECEIPT_POLL_MS };
  const primary = rpcRequest(publicRpcOf(network));
  if (network.backupRpcUrl === undefined) return new JsonRpcProvider(primary, network.chainId, options);
  return new FailoverProvider(primary, rpcRequest(network.backupRpcUrl), network.chainId, options);
}
