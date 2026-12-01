// The Challenge page's run view (plan M5.32), on the stubbed Arbitrum Sepolia of chain-stub.ts,
// with a run that this browser's run store holds, as a reload leaves it: on load the page shows
// the run before any wallet connects; a wallet connected before reconnects by itself and the run
// resumes, with "Get ready" on the field, then the run panel beside the field on a desktop and
// above it on a phone, the run clock, a level's end and the countdown to the next level; and
// before committing a run already late, the page asks.

import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { getAddress } from "ethers";
import { Core, fromHex, hex } from "../src/core";
import { closeLevel, ticksUsedOf } from "../src/run/play";
import type { RunRecord } from "../src/run/store";
import { ACCOUNT, CONNECTED_KEY, type StubChain, stubChain, stubWallet } from "./chain-stub";

const RUN_NONCE = "0x277b9e3cebd776c6d46a8b4eb9b83ac165961f4b46a79baef5df1514bb5219cd";
const CHALLENGE = JSON.parse(readFileSync(new URL("../../deployments/arbitrum-sepolia.json", import.meta.url), "utf8")).generations[0].Challenge as string;
const LEVEL_FILES = ["01-open", "02-sentry", "03-heavy", "04-pair", "05-comb", "06-serpent", "07-rush", "08-storm", "09-cross", "10-maze", "11-labyrinth", "12-ring", "13-trio", "14-titan", "15-swarm", "16-doom"];
const LEVELS = LEVEL_FILES.map((name) => new Uint8Array(readFileSync(new URL(`../../levels/paid/${name}.bin`, import.meta.url))));
const core = await Core.load(readFileSync(new URL("../../target/wasm32-unknown-unknown/release/jiro_wasm.wasm", import.meta.url)));
const DRAW_SLOTS = core.draw(fromHex(RUN_NONCE));

/** Run 7 of the stubbed season, revealed at `revealedAt` with `journals` closed, on the page's clock. */
function storedRun(revealedAt: number, journals: string[] = [], live?: RunRecord["live"]): RunRecord {
  return {
    key: `421614/${CHALLENGE.toLowerCase()}/7`,
    chainId: 421614,
    challenge: CHALLENGE,
    player: ACCOUNT,
    runId: "7",
    season: "1",
    commitSlack: 120,
    weightsBp: Array(16).fill(10_000),
    reveal: { runNonce: RUN_NONCE, revealedAt, chainOffsetMs: 0, drawSlots: DRAW_SLOTS },
    journals,
    ...(live === undefined ? {} : { live }),
  };
}

/** The six levels of run 7, each closed at once, as a run ended early closes them. */
function closedJournals(): string[] {
  return DRAW_SLOTS.map((slot, levelIndex) => hex(closeLevel(core, LEVELS[slot] as Uint8Array, fromHex(RUN_NONCE), { levelIndex, events: [], ticks: 0 })));
}

/** Opens the page on `chain`, puts `record(nowSeconds)` in its run store, then reloads it, with
 *  the wallet connected before when `connected`. */
async function reloadWith(page: Page, chain: StubChain, record: (now: number) => RunRecord, connected: boolean): Promise<void> {
  await stubChain(page, chain);
  await stubWallet(page);
  await page.goto("/");
  const now = await page.evaluate(() => Math.floor(Date.now() / 1000));
  chain.timestamp = now;
  await page.evaluate(
    async ([stored, key, connect]) => {
      // The run store's schema (src/run/store.ts), made here when the page has not made it yet.
      const opening = indexedDB.open("jiro-ikusu", 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore("runs", { keyPath: "key" });
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      const transaction = database.transaction("runs", "readwrite");
      transaction.objectStore("runs").put(stored);
      await new Promise((resolve) => (transaction.oncomplete = resolve));
      database.close();
      if (connect) sessionStorage.setItem(key, "1");
    },
    [record(now), CONNECTED_KEY, connected] as const,
  );
  await page.reload();
}

const ENOUGH = 10n ** 16n;

test("on load, before any wallet connects, the page shows the run in progress and that its clock runs", async ({ page }) => {
  await reloadWith(page, { balance: ENOUGH }, (now) => storedRun(now - 30, [], { levelIndex: 0, events: [], ticks: 9 }), false);
  await expect(page.locator("#run-status")).toHaveText("Run 7 is in progress (level 1 of 6). Its clock is running. Connect your wallet to continue it.");
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
});

test("a wallet connected before reconnects with no prompt, and the run resumes with Get ready", async ({ page }) => {
  await reloadWith(page, { balance: ENOUGH }, (now) => storedRun(now), true);
  await expect(page.locator("#wallet-status")).toHaveText(`Connected as ${getAddress(ACCOUNT)}, on Arbitrum Sepolia.`);
  await expect(page.locator("#end-title")).toHaveText("Get ready");
  await expect(page.locator("#end-next")).toHaveText(new RegExp(`^Level 1 of 6 · \\w[\\w ]* \\(\\d\\d\\) · 3`));
});

test("during a run, the page shows only the run panel and the field, the panel beside the field or above it", async ({ page }) => {
  await reloadWith(page, { balance: ENOUGH }, (now) => storedRun(now), true);
  await expect(page.locator("#stop")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("body")).toHaveClass(/in-run/);
  for (const hidden of [".intro", "#season-card", "#wallet", "#season"]) await expect(page.locator(hidden)).toBeHidden();
  await expect(page.locator("#run-status")).toHaveText(/^Level 1 of 6 · /);
  await expect(page.locator("#run-clock")).toHaveText(/^Time to spare [0-9]:[0-5][0-9]$/);
  const run = await page.locator("#run").boundingBox();
  const field = await page.locator("#field").boundingBox();
  if (run === null || field === null) throw new Error("the run panel or the field is not shown");
  const viewport = page.viewportSize();
  const beside = run.x + run.width <= field.x && Math.abs(run.y - field.y) <= 8;
  const above = run.y + run.height <= field.y;
  expect(viewport !== null && viewport.width >= 752 ? beside : above).toBe(true);
  expect(field.y + field.height).toBeLessThanOrEqual(viewport?.height ?? 0);
});

test("a level's end shows on the field, then a whole-second countdown naming the next level", async ({ page }) => {
  await page.clock.install();
  await reloadWith(page, { balance: ENOUGH }, (now) => storedRun(now), true);
  await expect(page.locator("#stop")).toBeVisible({ timeout: 10_000 });
  // Every level ends by its time limit, 3 min, if not before: the clock runs a tick at a time
  // until it has.
  const overlay = page.locator("#end");
  for (let ms = 0; ms < 181_000 && !(await overlay.isVisible()); ms += 67) await page.clock.runFor(67);
  await expect(page.locator("#end-title")).toHaveText(/^(Cleared|Out of lives|Time limit)$/);
  await expect(page.locator("#end-detail")).toHaveText(/^(Claim \d+\.\d % of 50 % · ticket \d\.\d\d|Your last life was lost, so this level scores 0\.)$/);
  const next = page.locator("#end-next");
  await expect(next).toHaveText(/^Level 2 of 6 · .+ \(\d\d\) · 3$/);
  await page.clock.runFor(1_000);
  await expect(next).toHaveText(/ · 3 · 2$/);
});

test("before committing a run already late, the page asks, and Skip commits nothing", async ({ page }) => {
  const journals = closedJournals();
  const seconds = DRAW_SLOTS.reduce((sum, slot, i) => sum + ticksUsedOf(core, LEVELS[slot] as Uint8Array, fromHex(journals[i] as string)), 0) / 15;
  // Late by 30 s, and well before commitRun's bound of 1,080 + 120 s after the reveal.
  const sinceReveal = Math.ceil(seconds) + 120 + 30;
  expect(sinceReveal).toBeLessThan(1_200);
  await reloadWith(page, { balance: ENOUGH }, (now) => storedRun(now - sinceReveal, journals), true);
  await expect(page.locator("#run-ask-text")).toHaveText("Run 7 is late, so its games earn no tickets. Commit anyway to publish them (costs gas), or skip.");
  await expect(page.locator("#run-clock")).toHaveText("Late: this run earns no tickets");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.locator("#run-status")).toHaveText("Run 7 is not committed: it is late, so its games earn a ticket of 0 either way.");
});
