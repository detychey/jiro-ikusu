// The About page (plan M5.21): the header bar's How it works link (plan M5.33) leads there from
// Training, the page marks its own link current and shows its sections, and it reads its season
// and its referee from the chain. The public RPC is answered here, every call with a zero word: no season has
// opened, so the page names the season file that awaits its open, or says that none does.

import { expect, test } from "@playwright/test";

const ZERO_WORD = `0x${"0".repeat(64)}`;

test("the How it works link leads from Training to the About page, which reads its season and referee", async ({ page }) => {
  await page.route("https://sepolia-rollup.arbitrum.io/rpc", async (route) => {
    const body: unknown = route.request().postDataJSON();
    const answer = ({ id, method }: { id: number; method: string }) => ({ jsonrpc: "2.0", id, result: method === "eth_call" ? ZERO_WORD : "0x1" });
    await route.fulfill({ json: Array.isArray(body) ? body.map(answer) : answer(body as { id: number; method: string }) });
  });
  await page.goto("/training.html");
  await page.locator("header.bar nav").getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/about(\.html)?$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("About Jiro-ikusu");
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("How it works");
  await expect(page.locator("section > h2")).toHaveText([
    "This season",
    "The game",
    "Training and Challenge",
    "A Challenge run",
    "Payouts",
    "Settlement and fairness",
    "The zk proof",
    "Seasons",
  ]);
  await expect(page.locator("#season-status")).toHaveText(/^No season has opened on Arbitrum Sepolia yet\./);
  await expect(page.locator("#referee-facts dt")).toHaveText(["ZkReferee", "Source", "Image id", "Rules version", "Verifier"]);
  await expect(page.locator("#season-error")).toBeEmpty();
  await expect(page.locator("#referee-error")).toBeEmpty();
});
