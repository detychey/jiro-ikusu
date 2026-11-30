// The Challenge page's funding panel (plan M5.26), with a stubbed wallet on Arbitrum Sepolia that
// answers every eth_call with a zero word: no season has opened, so the run fee comes from the
// season file that awaits its open. At 0 ETH the panel lists the faucets; with enough for a run,
// it stays hidden; "I've got funds" checks the balance again.

import { expect, type Page, test } from "@playwright/test";

const ENOUGH = 10n ** 16n;

/** Puts a wallet holding `balance` wei, read from `window.stubBalance`, at window.ethereum. */
async function stubWallet(page: Page, balance: bigint): Promise<void> {
  await page.addInitScript((initial: string) => {
    const state = window as unknown as { stubBalance: string; ethereum: unknown };
    state.stubBalance = initial;
    const answers: Record<string, () => unknown> = {
      eth_requestAccounts: () => ["0x0000000000000000000000000000000000000abc"],
      eth_accounts: () => ["0x0000000000000000000000000000000000000abc"],
      eth_chainId: () => "0x66eee",
      eth_getBalance: () => `0x${BigInt(state.stubBalance).toString(16)}`,
      eth_gasPrice: () => "0x1312d00",
      eth_blockNumber: () => "0x1",
      eth_call: () => `0x${"0".repeat(64)}`,
    };
    state.ethereum = {
      request: ({ method }: { method: string }) => {
        const answer = answers[method];
        return answer === undefined ? Promise.reject(new Error(`stub wallet: no ${method}`)) : Promise.resolve(answer());
      },
      on: () => undefined,
    };
  }, balance.toString());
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
  await expect(panel.locator("li a")).toHaveText([
    "Sepolia PoW Faucet",
    "the Arbitrum bridge",
    "Alchemy",
    "QuickNode",
    "GetBlock",
    "Ask us",
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a wallet that can pay a run sees no funding panel", async ({ page }) => {
  await connectAt(page, ENOUGH);
  // The page reads the season after the balance check; under the stub, none has opened.
  await expect(page.locator("#wallet-error")).toHaveText("no season has opened yet");
  await expect(page.locator("#funding")).toBeHidden();
});

test("I've got funds checks the balance again", async ({ page }) => {
  await connectAt(page, 0n);
  await expect(page.locator("#funding")).toBeVisible();
  await page.evaluate((enough) => ((window as unknown as { stubBalance: string }).stubBalance = enough), ENOUGH.toString());
  await page.getByRole("button", { name: "I've got funds" }).click();
  await expect(page.locator("#funding")).toBeHidden();
});

test("the wallet panel links Arbitrum's faucet list and the Alchemy faucet", async ({ page }) => {
  await connectAt(page, ENOUGH);
  await expect(page.locator("#faucet")).toHaveText(/Get test ETH from an Arbitrum Sepolia faucet\s+like the Alchemy faucet/);
  await expect(page.getByRole("link", { name: "Arbitrum Sepolia faucet" })).toHaveAttribute("href", "https://docs.arbitrum.io/chain-info#faucet-list");
  await expect(page.getByRole("link", { name: "Alchemy faucet" })).toHaveAttribute("href", "https://www.alchemy.com/faucets/arbitrum-sepolia");
});
