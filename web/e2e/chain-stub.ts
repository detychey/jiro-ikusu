// A stubbed Arbitrum Sepolia for the Challenge page's specs (plans M5.26, M5.31): the page reads
// the chain through the public RPC, which the test answers, and the wallet only names the account
// and the network. Season 1 is open, with testnet-1's terms, until `chain.seasonEnd`; the latest
// block is at `chain.timestamp`; runs(n) names the account's run, neither revealed nor committed;
// every other eth_call gives zero words, so runCount says the chain holds no run;
// and the account holds `chain.balance`. `chain.runCount` may hold the answer of runCount, which
// the page reads first when it looks for the player's runs, until the test answers it.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { Interface } from "ethers";

const PUBLIC_RPC = "https://sepolia-rollup.arbitrum.io/rpc";
export const ACCOUNT = "0x0000000000000000000000000000000000000abc";
const TESTNET_1 = JSON.parse(readFileSync(new URL("../../seasons/testnet-1.json", import.meta.url), "utf8"));
const CONTRACTS = new Interface([
  "function currentSeason() view returns (uint256)",
  "function endOf(uint256) view returns (uint256)",
  "function paramsOf(uint256) view returns (tuple(address referee, uint16 rulesVersion, bytes32[16] levelIds, uint16[16] weightsBp, uint256 runFee, uint16 rakeBp, uint64 length, uint64 grace, uint64 commitSlack))",
  "function seasons(uint256) view returns (uint256 start, bool closed, bytes32 refereeCodehash, uint256 fees, uint256 games, uint256 tickets, uint256 playersPot, uint256 totalClaimed)",
  "function runCount() view returns (uint256)",
  "function runs(uint256) view returns (address player, uint64 revealedAt, uint64 committedAt, uint256 season, bytes32 runNonce, bytes32 commitment)",
]);
const ZERO_WORD = `0x${"0".repeat(64)}`;
const selector = (name: string, args: unknown[] = []) => CONTRACTS.encodeFunctionData(name, args).slice(0, 10);

export interface StubChain {
  balance: bigint;
  /** Season 1's end, a block timestamp: far ahead unless given. */
  seasonEnd?: bigint;
  /** The latest block's timestamp: 1 unless given. */
  timestamp?: number;
  /** Holds the answer of runCount until it resolves. */
  runCount?: Promise<void>;
}

/** The answers of season 1's calls, by selector. */
function seasonAnswers(chain: StubChain): Record<string, string> {
  const { referee, rulesVersion, levelIds, weightsBp, runFee, rakeBp, length, grace, commitSlack } = TESTNET_1;
  const params = [referee, rulesVersion, levelIds, weightsBp, BigInt(runFee), rakeBp, length, grace, commitSlack];
  return {
    [selector("currentSeason")]: CONTRACTS.encodeFunctionResult("currentSeason", [1n]),
    [selector("endOf", [1n])]: CONTRACTS.encodeFunctionResult("endOf", [chain.seasonEnd ?? 2n ** 40n]),
    [selector("paramsOf", [1n])]: CONTRACTS.encodeFunctionResult("paramsOf", [params]),
    [selector("seasons", [1n])]: CONTRACTS.encodeFunctionResult("seasons", [0n, false, ZERO_WORD, 0n, 0n, 0n, 0n, 0n]),
    // Every run reads as neither revealed nor committed onchain: the page goes by its run store.
    [selector("runs", [1n])]: CONTRACTS.encodeFunctionResult("runs", [ACCOUNT, 0n, 0n, 1n, ZERO_WORD, ZERO_WORD]),
  };
}

interface RpcRequest {
  id: number;
  method: string;
  params?: [{ data?: string }];
}

/** Answers the public RPC for an account holding `chain.balance` wei. */
export async function stubChain(page: Page, chain: StubChain): Promise<void> {
  const answers = seasonAnswers(chain);
  const answer = async ({ id, method, params }: RpcRequest) => {
    const data = params?.[0]?.data?.slice(0, 10) ?? "";
    if (method === "eth_call" && data === selector("runCount")) await chain.runCount;
    const results: Record<string, () => unknown> = {
      eth_chainId: () => "0x66eee",
      eth_getBalance: () => `0x${chain.balance.toString(16)}`,
      eth_gasPrice: () => "0x1312d00",
      eth_blockNumber: () => "0x1",
      eth_call: () => answers[data] ?? ZERO_WORD,
      eth_getBlockByNumber: () => ({
        number: "0x1",
        hash: ZERO_WORD,
        parentHash: ZERO_WORD,
        timestamp: `0x${(chain.timestamp ?? 1).toString(16)}`,
        nonce: "0x0000000000000000",
        difficulty: "0x0",
        gasLimit: "0x1",
        gasUsed: "0x0",
        miner: ACCOUNT,
        extraData: "0x",
        baseFeePerGas: "0x0",
        transactions: [],
      }),
    };
    const result = results[method];
    if (result === undefined) throw new Error(`stub chain: no ${method}`);
    return { jsonrpc: "2.0", id, result: result() };
  };
  await page.route(PUBLIC_RPC, async (route) => {
    const request = JSON.parse(route.request().postData() ?? "null") as RpcRequest | RpcRequest[];
    const body = Array.isArray(request) ? await Promise.all(request.map(answer)) : await answer(request);
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
}

/** The session storage key that, set to "1", makes the stub wallet start connected on the next load. */
export const CONNECTED_KEY = "stub-wallet-connected";

/** Puts a wallet at window.ethereum that names the account and Arbitrum Sepolia, and reads nothing.
 *  Like a real wallet, it shares the account only once connected: by eth_requestAccounts, which
 *  lasts through reloads, or before the page loaded when `connected` (plan M5.32). */
export async function stubWallet(page: Page, { connected = false } = {}): Promise<void> {
  await page.addInitScript(([account, before, key]: [string, boolean, string]) => {
    let shared = before || sessionStorage.getItem(key) === "1";
    const answers: Record<string, () => unknown> = {
      eth_requestAccounts: () => {
        shared = true;
        sessionStorage.setItem(key, "1");
        return [account];
      },
      eth_accounts: () => (shared ? [account] : []),
      eth_chainId: () => "0x66eee",
    };
    (window as unknown as { ethereum: unknown }).ethereum = {
      request: ({ method }: { method: string }) => {
        const answer = answers[method];
        return answer === undefined ? Promise.reject(new Error(`stub wallet: no ${method}`)) : Promise.resolve(answer());
      },
      on: () => undefined,
    };
  }, [ACCOUNT, connected, CONNECTED_KEY] as [string, boolean, string]);
}
