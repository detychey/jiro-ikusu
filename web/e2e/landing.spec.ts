// The root is the Challenge page, the site's landing page (plans M5.22, M5.32): it marks
// Challenge current, says it plays on a testnet, shows the season without a wallet and a paid
// level's field, offers Training first when the browser has no wallet and Connect when it has
// one, points newcomers to Training and About, and the old Challenge URL forwards to the root
// with its query.

import { expect, test } from "@playwright/test";
import { stubChain, stubWallet } from "./chain-stub";

/** testnet-1's end, 2026-12-03 18:01:40 UTC. */
const TESTNET_1_END = 1_796_320_900n;

// The page reads the season on load: never from the live network.
test.beforeEach(({ page }) => stubChain(page, { balance: 0n }));

test("without a wallet, the primary action is Training, then a wallet to get, with no error", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Challenge");
  await expect(page.getByRole("link", { name: "Play Training free" })).toHaveAttribute("href", "training.html");
  await expect(page.getByRole("link", { name: "Get a wallet (MetaMask) ↗" })).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeHidden();
  await expect(page.locator("#wallet-error")).toBeEmpty();
});

test("with a wallet, the primary action is Connect", async ({ page }) => {
  await stubWallet(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Play Training free" })).toBeHidden();
});

test("a band says that runs cost test ETH, which has no value", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#testnet")).toHaveText("Testnet: runs cost free test ETH on Arbitrum Sepolia, which has no value.");
});

test("the season card shows the open season, its price and pot, read with no wallet", async ({ page }) => {
  await stubChain(page, { balance: 0n, seasonEnd: TESTNET_1_END, timestamp: Number(TESTNET_1_END) - 3_600 });
  await page.clock.setFixedTime(new Date((Number(TESTNET_1_END) - 254_000) * 1000));
  await page.goto("/");
  await expect(page.locator("#season-card-text")).toHaveText(
    "Season 1 · open · 2 d 22 h left · a run: 0.000176 test ETH plus gas, 6 levels · the pot so far: 0.0 test ETH",
  );
});

test("the field shows a paid level before any run", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#field")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const canvas = document.getElementById("field") as HTMLCanvasElement;
        const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data ?? new Uint8ClampedArray();
        return pixels.some((value, i) => i % 4 !== 3 && value !== 0);
      }),
    )
    .toBe(true);
});

test("the intro links the Season's Ranking, Training and How it works, and no longer Replay or the Editor", async ({ page }) => {
  await page.goto("/");
  const intro = page.locator(".intro");
  await expect(intro.getByRole("link")).toHaveText(["Season's Ranking", "Training", "How it works"]);
  await intro.getByRole("link", { name: "Training" }).click();
  await expect(page).toHaveURL(/\/training(\.html)?$/);
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Training");
});

test("the root's intro links to the About page", async ({ page }) => {
  await page.goto("/");
  await page.locator(".intro").getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/about(\.html)?$/);
});

test("the old Challenge URL forwards to the root, keeping its query", async ({ page }) => {
  await page.goto("/challenge.html?network=arbitrum-sepolia");
  await expect(page).toHaveURL(/\/\?network=arbitrum-sepolia$/);
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Challenge");
});
