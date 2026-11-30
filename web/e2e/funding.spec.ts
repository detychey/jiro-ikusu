// The Challenge page's funding panel (plan M5.26). The wallet is a stub that only names the account
// and the network, since the page reads the chain through Arbitrum Sepolia's public RPC, which the
// test answers: its Season holds an open season 1 at testnet-1's run fee, every other eth_call
// gives a zero word, and the account holds `chain.balance`. At 0 ETH the panel lists the faucets;
// with enough for a run, it stays hidden; "I've got funds" checks the balance again.

import { expect, type Page, test } from "@playwright/test";
import { Interface } from "ethers";

const PUBLIC_RPC = "https://sepolia-rollup.arbitrum.io/rpc";
const ACCOUNT = "0x0000000000000000000000000000000000000abc";
const SEASON = new Interface([
  "function currentSeason() view returns (uint256)",
  "function paramsOf(uint256) view returns (tuple(address referee, uint16 rulesVersion, bytes32[16] levelIds, uint16[16] weightsBp, uint256 runFee, uint16 rakeBp, uint64 length, uint64 grace, uint64 commitSlack))",
]);
const ZERO_WORD = `0x${"0".repeat(64)}`;
/** The open season's answers, by call selector. */
const SEASON_ANSWERS: Record<string, string> = {
  [SEASON.encodeFunctionData("currentSeason").slice(0, 10)]: SEASON.encodeFunctionResult("currentSeason", [1n]),
  [SEASON.encodeFunctionData("paramsOf", [1n]).slice(0, 10)]: SEASON.encodeFunctionResult("paramsOf", [
    [`0x${"11".repeat(20)}`, 6, Array(16).fill(ZERO_WORD), Array(16).fill(10_000), 176_000_000_000_000n, 2_000, 259_200n, 86_400n, 120n],
  ]),
};

const ENOUGH = 10n ** 16n;

interface RpcRequest {
  id: number;
  method: string;
  params?: [{ data?: string }];
}

/** Answers the public RPC for an account holding `chain.balance` wei. */
async function stubChain(page: Page, chain: { balance: bigint }): Promise<void> {
  const answer = ({ id, method, params }: RpcRequest) => {
    const results: Record<string, () => unknown> = {
      eth_chainId: () => "0x66eee",
      eth_getBalance: () => `0x${chain.balance.toString(16)}`,
      eth_gasPrice: () => "0x1312d00",
      eth_blockNumber: () => "0x1",
      eth_call: () => SEASON_ANSWERS[params?.[0].data?.slice(0, 10) ?? ""] ?? ZERO_WORD,
      eth_getBlockByNumber: () => ({
        number: "0x1",
        hash: ZERO_WORD,
        parentHash: ZERO_WORD,
        timestamp: "0x1",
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
    const body = Array.isArray(request) ? request.map(answer) : answer(request);
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
}

/** Puts a wallet at window.ethereum that names the account and Arbitrum Sepolia, and reads nothing. */
async function stubWallet(page: Page): Promise<void> {
  await page.addInitScript((account: string) => {
    const answers: Record<string, () => unknown> = {
      eth_requestAccounts: () => [account],
      eth_accounts: () => [account],
      eth_chainId: () => "0x66eee",
    };
    (window as unknown as { ethereum: unknown }).ethereum = {
      request: ({ method }: { method: string }) => {
        const answer = answers[method];
        return answer === undefined ? Promise.reject(new Error(`stub wallet: no ${method}`)) : Promise.resolve(answer());
      },
      on: () => undefined,
    };
  }, ACCOUNT);
}

async function connectAt(page: Page, chain: { balance: bigint }): Promise<void> {
  await stubChain(page, chain);
  await stubWallet(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.locator("#balance")).toHaveText(/^Balance: /);
}

test("an empty wallet sees where to get test ETH", async ({ page }) => {
  await connectAt(page, { balance: 0n });
  const panel = page.locator("#funding");
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText("You need test ETH on Arbitrum Sepolia to play");
  await expect(panel).toContainText("One run needs ≈ 0.0003301 ETH: the run fee, 0.000176 ETH");
  await expect(panel.locator("li a")).toHaveText(["Alchemy", "Ask us"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a wallet that can pay a run sees no funding panel", async ({ page }) => {
  await connectAt(page, { balance: ENOUGH });
  await expect(page.locator("#funding")).toBeHidden();
});

test("I've got funds checks the balance again", async ({ page }) => {
  const chain = { balance: 0n };
  await connectAt(page, chain);
  await expect(page.locator("#funding")).toBeVisible();
  chain.balance = ENOUGH;
  await page.getByRole("button", { name: "I've got funds" }).click();
  await expect(page.locator("#funding")).toBeHidden();
});

test("the wallet panel links the Alchemy faucet", async ({ page }) => {
  await connectAt(page, { balance: ENOUGH });
  await expect(page.locator("#faucet")).toHaveText("Get test ETH from the Alchemy Arbitrum Sepolia faucet");
  await expect(page.getByRole("link", { name: "Alchemy Arbitrum Sepolia faucet" })).toHaveAttribute("href", "https://www.alchemy.com/faucets/arbitrum-sepolia");
});
