// The Challenge page's funding panel (plan M5.26), with a stubbed wallet on Arbitrum Sepolia whose
// Season holds an open season 1 at testnet-1's run fee, and answers every other eth_call with a zero
// word. At 0 ETH the panel lists the faucets; with enough for a run, it stays hidden; "I've got
// funds" checks the balance again.

import { expect, type Page, test } from "@playwright/test";
import { Interface } from "ethers";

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

/** Puts a wallet holding `balance` wei, read from `window.stubBalance`, at window.ethereum. */
async function stubWallet(page: Page, balance: bigint): Promise<void> {
  await page.addInitScript(({ initial, seasonAnswers }: { initial: string; seasonAnswers: Record<string, string> }) => {
    const state = window as unknown as { stubBalance: string; ethereum: unknown };
    state.stubBalance = initial;
    const answers: Record<string, () => unknown> = {
      eth_requestAccounts: () => ["0x0000000000000000000000000000000000000abc"],
      eth_accounts: () => ["0x0000000000000000000000000000000000000abc"],
      eth_chainId: () => "0x66eee",
      eth_getBalance: () => `0x${BigInt(state.stubBalance).toString(16)}`,
      eth_gasPrice: () => "0x1312d00",
      eth_blockNumber: () => "0x1",
    };
    const call = (data: string) => seasonAnswers[data.slice(0, 10)] ?? `0x${"0".repeat(64)}`;
    state.ethereum = {
      request: ({ method, params }: { method: string; params?: [{ data: string }] }) => {
        if (method === "eth_call" && params !== undefined) return Promise.resolve(call(params[0].data));
        const answer = answers[method];
        return answer === undefined ? Promise.reject(new Error(`stub wallet: no ${method}`)) : Promise.resolve(answer());
      },
      on: () => undefined,
    };
  }, { initial: balance.toString(), seasonAnswers: SEASON_ANSWERS });
}

async function connectAt(page: Page, balance: bigint): Promise<void> {
  await stubWallet(page, balance);
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.locator("#balance")).toHaveText(/^Balance: /);
}

test("an empty wallet sees where to get test ETH", async ({ page }) => {
  await connectAt(page, 0n);
  const panel = page.locator("#funding");
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText("You need test ETH on Arbitrum Sepolia to play");
  await expect(panel).toContainText("One run needs ≈ 0.0003301 ETH: the run fee, 0.000176 ETH");
  await expect(panel.locator("li a")).toHaveText(["Alchemy", "Ask us"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a wallet that can pay a run sees no funding panel", async ({ page }) => {
  await connectAt(page, ENOUGH);
  await expect(page.locator("#funding")).toBeHidden();
});

test("I've got funds checks the balance again", async ({ page }) => {
  await connectAt(page, 0n);
  await expect(page.locator("#funding")).toBeVisible();
  await page.evaluate((enough) => ((window as unknown as { stubBalance: string }).stubBalance = enough), ENOUGH.toString());
  await page.getByRole("button", { name: "I've got funds" }).click();
  await expect(page.locator("#funding")).toBeHidden();
});

test("the wallet panel links the Alchemy faucet", async ({ page }) => {
  await connectAt(page, ENOUGH);
  await expect(page.locator("#faucet")).toHaveText("Get test ETH from the Alchemy Arbitrum Sepolia faucet");
  await expect(page.getByRole("link", { name: "Alchemy Arbitrum Sepolia faucet" })).toHaveAttribute("href", "https://www.alchemy.com/faucets/arbitrum-sepolia");
});
