// The Challenge page's funding panel (plan M5.26), on the stubbed Arbitrum Sepolia of
// chain-stub.ts: at 0 ETH the panel lists the faucets and Buy, disabled, says what a run needs
// (plan M5.32); with enough for a run, it stays hidden; "I've got funds" checks the balance again.

import { expect, type Page, test } from "@playwright/test";
import { type StubChain, stubChain, stubWallet } from "./chain-stub";

const ENOUGH = 10n ** 16n;

async function connectAt(page: Page, chain: StubChain): Promise<void> {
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

test("an empty wallet cannot press Buy, which says what one run needs", async ({ page }) => {
  await connectAt(page, { balance: 0n });
  await expect(page.locator("#buy")).toHaveText("Buy a run (needs ≈ 0.0003301 test ETH)");
  await expect(page.locator("#buy")).toBeDisabled();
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
