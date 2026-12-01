// Paid-run safety on the Challenge page (plan M5.31), on the stubbed Arbitrum Sepolia of
// chain-stub.ts: Buy waits for the scan for unfinished runs that follows Connect; after the
// season's end the page says so, with Buy disabled and no error; and on a touch-only device a
// notice takes Buy's place until a key is pressed.

import { expect, type Page, test } from "@playwright/test";
import { type StubChain, stubChain, stubWallet } from "./chain-stub";

const ENOUGH = 10n ** 16n;
/** testnet-1's end, 2026-12-03 18:01:40 UTC. */
const TESTNET_1_END = 1_796_320_900n;

async function connectAt(page: Page, chain: StubChain): Promise<void> {
  await stubChain(page, chain);
  await stubWallet(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet" }).click();
}

/** Whether the page's device has only coarse pointers, as the page asks. */
function touchOnly(page: Page): Promise<boolean> {
  return page.evaluate(() => matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches);
}

test("Buy waits, as Checking for unfinished runs, until the page has looked for them", async ({ page }) => {
  let answer = () => {};
  await connectAt(page, { balance: ENOUGH, runCount: new Promise<void>((resolve) => (answer = resolve)) });
  const buy = page.locator("#buy");
  await expect(buy).toHaveText("Checking for unfinished runs…");
  await expect(buy).toBeDisabled();
  answer();
  await expect(buy).toHaveText("Buy a run · 0.000176 ETH");
  await expect(buy).toBeEnabled();
});

test("after the season's end, the page says so, keeps Buy disabled and shows no error", async ({ page }) => {
  await connectAt(page, { balance: ENOUGH, seasonEnd: TESTNET_1_END, timestamp: Number(TESTNET_1_END) + 60 });
  await expect(page.locator("#season-status")).toHaveText("Season 1 ended on Thu 3 Dec, 18:01 UTC. No season accepts runs now.");
  await expect(page.locator("#buy")).toHaveText("Buy a run");
  await expect(page.locator("#buy")).toBeDisabled();
  await expect(page.locator("#wallet-error")).toBeEmpty();
  await expect(page.locator("#season-error")).toBeEmpty();
});

test("a device with a fine pointer offers Buy, with no keyboard notice", async ({ page }) => {
  await connectAt(page, { balance: ENOUGH });
  test.skip(await touchOnly(page), "a touch-only device");
  await expect(page.locator("#buy")).toBeEnabled();
  await expect(page.locator("#keyboard-notice")).toBeHidden();
});

test("a touch-only device shows that a run needs a keyboard in place of Buy, and links Training", async ({ page }) => {
  await connectAt(page, { balance: ENOUGH });
  test.skip(!(await touchOnly(page)), "a device with a fine pointer");
  const notice = page.locator("#keyboard-notice");
  await expect(notice).toContainText("Challenge runs need a keyboard for now. Play Training on this device, it has touch controls, or buy runs from a computer.");
  await expect(notice.getByRole("link", { name: "Training" })).toHaveAttribute("href", "training.html");
  await expect(page.locator("#buy")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("on a touch-only device, a key bound to a control brings Buy back once the player says a keyboard is connected", async ({ page }) => {
  await connectAt(page, { balance: ENOUGH });
  test.skip(!(await touchOnly(page)), "a device with a fine pointer");
  await page.getByRole("button", { name: "I have a keyboard connected" }).click();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#buy")).toBeVisible();
  await expect(page.locator("#keyboard-notice")).toBeHidden();
});
