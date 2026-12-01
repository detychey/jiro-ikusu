// The replay viewer (plan M5.35): a link names a committed run's level and loads it at once,
// through a public RPC that answers as Arbitrum Sepolia answered for run 2 (fixtures/, recorded
// read-only), saying so while it loads; what the referee saw fits a phone; and the transport bar's
// keys play, pause, step and seek without loading again.

import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const PUBLIC_RPC = "https://sepolia-rollup.arbitrum.io/rpc";
const RUN_2 = JSON.parse(readFileSync(new URL("fixtures/run-2-arbitrum-sepolia.json", import.meta.url), "utf8")) as {
  calls: { method: string; params: unknown; result?: unknown; error?: unknown }[];
};
const COMMIT_TX = "0x555e14d20aff7f7cb8fdc994e7d2c101d44a66e9bccb49577ac55e3d651db82f";

interface RpcRequest {
  id: number;
  method: string;
  params?: unknown;
}

/** Answers the public RPC from run 2's recorded calls, in their order for calls asked twice, once
 *  `held` resolves; a call the recording lacks fails the test. Returns the calls answered. */
async function replayRun2(page: Page, held: Promise<void> = Promise.resolve()): Promise<RpcRequest[]> {
  const asked: RpcRequest[] = [];
  const used = new Set<number>();
  const answer = ({ id, method, params }: RpcRequest) => {
    asked.push({ id, method, params });
    const key = JSON.stringify([method, params ?? []]);
    const matches = RUN_2.calls.map((call, i) => [call, i] as const).filter(([call]) => JSON.stringify([call.method, call.params]) === key);
    const [call, index] = matches.find(([, i]) => !used.has(i)) ?? matches.at(-1) ?? [];
    if (call === undefined || index === undefined) throw new Error(`run 2's recording has no answer to ${key}`);
    used.add(index);
    return call.error === undefined ? { jsonrpc: "2.0", id, result: call.result } : { jsonrpc: "2.0", id, error: call.error };
  };
  await page.route(PUBLIC_RPC, async (route) => {
    await held;
    const body = route.request().postDataJSON() as RpcRequest | RpcRequest[];
    const answers = Array.isArray(body) ? body.map(answer) : answer(body);
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(answers) });
  });
  return asked;
}

test("a link to a committed run's level loads it at once, saying so while the chain answers", async ({ page }) => {
  let release = () => {};
  await replayRun2(page, new Promise((resolve) => (release = resolve)));
  await page.goto("/replay.html?run=2&level=1");
  await expect(page.locator("#load-status")).toHaveText("Loading run 2 from Arbitrum Sepolia…");
  await expect(page.getByRole("button", { name: "Replay level 1" })).toBeDisabled();
  release();
  await expect(page.locator("#loaded-name")).toHaveText("Run 2 · level 1 of 6");
  await expect(page.locator("#referee-check")).toHaveText(/^✓ These six journals hash to run 2's commitment on Challenge 0x[0-9a-f]{4}…$/);
  await expect(page.locator("#referee-facts a")).toHaveAttribute("href", `https://sepolia.arbiscan.io/tx/${COMMIT_TX}`);
  await expect(page.locator("#referee-facts a")).toHaveText("0x555e…");
  await expect(page.locator("#position")).toHaveText("0.0 s of 14.1 s · tick 0 of 212");
  await expect(page.locator("#hud-claim")).toHaveText("0.00 % of 50.00 %");
  await expect(page.locator("#trace-term")).toBeHidden();
  await expect(page.locator("#load-status")).toHaveText("");
});

test("what the referee saw fits the page's width", async ({ page }) => {
  await replayRun2(page);
  await page.goto("/replay.html?run=2&level=1");
  await expect(page.locator("#referee")).toBeVisible();
  const [scrollWidth, width] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scrollWidth).toBeLessThanOrEqual(width);
});

test("another level of a loaded run loads from the run already read, and the link follows", async ({ page }) => {
  const asked = await replayRun2(page);
  await page.goto("/replay.html?run=2&level=1");
  await expect(page.locator("#loaded-name")).toHaveText("Run 2 · level 1 of 6");
  const readOnce = asked.length;
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByRole("button", { name: "Replay level 4" }).click();
  await expect(page.locator("#loaded-name")).toHaveText("Run 2 · level 4 of 6");
  expect([asked.length, new URL(page.url()).search]).toEqual([readOnce, "?run=2&level=4"]);
});

test.describe("the transport's keys", () => {
  test.beforeEach(async ({ page }) => {
    const journal = JSON.parse(readFileSync(new URL("../../vectors/format/journal-open-field-empty.json", import.meta.url), "utf8")) as { input: string };
    await page.goto("/replay.html");
    await page.locator("#advanced summary").click();
    await page.locator("#journal-hex").fill(journal.input);
    await page.getByRole("button", { name: "Replay", exact: true }).click();
    await expect(page.locator("#loaded-name")).toHaveText("Journal from hex");
  });

  test("step a tick, jump a second with Shift and go to the ends", async ({ page }) => {
    const position = page.locator("#position");
    await page.keyboard.press("ArrowRight");
    await expect(position).toContainText("tick 1 of");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(position).toContainText("tick 16 of");
    await page.keyboard.press("ArrowLeft");
    await expect(position).toContainText("tick 15 of");
    await page.keyboard.press("End");
    await expect(position).toHaveText("180.0 s of 180.0 s · tick 2700 of 2700");
    await expect(page.locator("#result")).toHaveAttribute("open", "");
    await page.keyboard.press("Home");
    await expect(position).toContainText("tick 0 of");
  });

  test("Space plays and pauses, and loads nothing again", async ({ page }) => {
    const playPause = page.locator("#play-pause");
    await page.keyboard.press("Space");
    await expect(playPause).toHaveText("Pause");
    await expect(page.locator("#position")).not.toContainText("tick 0 of");
    await page.keyboard.press("Space");
    await expect(playPause).toHaveText("Play");
    await expect(page.locator("#sources")).toBeHidden();
    await expect(page.locator("#loaded-name")).toHaveText("Journal from hex");
  });
});
