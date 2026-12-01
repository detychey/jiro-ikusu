// Training's guidance and cues (plan M5.34): the first visit's "How to play" card, the level
// card and the Challenge levels, the prompt that waits for the first direction, the end screen
// of a separation clear, the rebinding keys, and on a phone the first screen and the play view.

import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const repo = new URL("../../", import.meta.url);

async function field(page: Page): Promise<Record<string, string | undefined>> {
  return page.evaluate(() => ({ ...document.getElementById("field")?.dataset }));
}

/** Opens Training once the picker is listed and the "How to play" card was seen. */
async function open(page: Page, query = ""): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("jiro-ikusu.how-to-seen", "true"));
  await page.goto(`/training.html${query}`);
  await expect(page.locator("#layout-note")).not.toBeEmpty();
}

test("the first visit shows How to play, and Got it keeps it closed after a reload", async ({ page }) => {
  await page.goto("/training.html");
  await expect(page.locator("#how-to")).toBeVisible();
  await page.locator("#how-to-close").click();
  await page.reload();
  await expect(page.locator("#layout-note")).not.toBeEmpty();
  await expect(page.locator("#how-to")).toBeHidden();
});

test("the picker offers the Challenge levels, whose card shows their target and lives", async ({ page }) => {
  await open(page, "?level=paid/10-maze");
  const labels = await page.locator("#level optgroup").evaluateAll((groups) => groups.map((group) => [(group as HTMLOptGroupElement).label, group.children.length]));
  expect(labels.slice(0, 2)).toEqual([
    ["Training levels", 16],
    ["Challenge levels (50 % target, +3 lives)", 16],
  ]);
  await expect(page.locator("#level-card dd").first()).toHaveText("50.00 %");
});

test.describe("on a desktop", () => {
  test.skip(({ isMobile }) => isMobile, "keyboard play");

  test("Play waits for an arrow, and the level runs from it", async ({ page }) => {
    await open(page, "?level=Open%20field");
    await page.locator("#play").click();
    await expect(page.locator("#start-prompt .keys-help")).toHaveText("Press an arrow to start");
    await expect(page.locator("#play")).toHaveText("Restart");
    await page.waitForTimeout(300);
    expect((await field(page)).ticksUsed).toBe("0");
    await page.keyboard.press("ArrowUp");
    await expect.poll(async () => Number((await field(page)).ticksUsed)).toBeGreaterThan(0);
    await expect(page.locator("#start-prompt")).toBeHidden();
  });

  test("a clear by separation says so, and focuses the next level", async ({ page }) => {
    const vector = JSON.parse(readFileSync(new URL("vectors/game/twin-bosses-separation-floor.json", repo), "utf8"));
    const journal = Buffer.from(vector.journal.slice(2), "hex");
    const masks = new Map<number, number>();
    for (let at = 71; at + 3 <= journal.length; at += 3) masks.set(journal.readUInt16BE(at), journal[at + 2] ?? 0);
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1_000);
    await open(page, `?hex=${vector.level}&nonce=${vector.runNonce}&autoplay`);
    const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
    let held = 0;
    for (let tick = 0; (await field(page)).endReason === undefined; tick += 1) {
      const mask = masks.get(tick) ?? held;
      for (const [bit, key] of keys.entries()) {
        const wanted = (mask >> bit) & 1;
        if (wanted !== ((held >> bit) & 1)) await (wanted ? page.keyboard.down(key) : page.keyboard.up(key));
      }
      held = mask;
      while (Number((await field(page)).ticksUsed) < tick + 1 && (await field(page)).endReason === undefined) await page.clock.runFor(16);
    }
    await page.clock.runFor(1_000);
    await expect(page.locator("#end-title")).toHaveText("Cleared: bosses apart");
    await expect(page.locator("#end-primary")).toBeFocused();
    await expect(page.locator("#end-primary")).toHaveText("Next level: Open field");
  });

  test("a level from the editor links back to the editor with the same level", async ({ page }) => {
    const level = JSON.parse(readFileSync(new URL("vectors/format/level-open-field.json", repo), "utf8")).input as string;
    await open(page, `?hex=${level}`);
    await expect(page.getByRole("link", { name: "Back to the editor" })).toHaveAttribute("href", `editor.html#hex=${level.replace(/^0x/, "")}`);
  });

  test("rebinding refuses Tab, cancels on Escape, and says the new key", async ({ page }) => {
    await open(page);
    await page.locator(".controls summary").click();
    const up = page.getByRole("button", { name: "Rebind Up" });
    const message = page.locator("#bindings-message");
    await up.click();
    await page.keyboard.press("Tab");
    await expect(message).toHaveText(/^Tab moves between controls/);
    await page.keyboard.press("Escape");
    await expect(message).toHaveText(/^Up is still /);
    await up.click();
    await page.keyboard.press("KeyW");
    await expect(message).toHaveText(/^Up is now W\b.*\.$/);
    await expect(page.locator("#rebind-up")).toBeFocused();
    await page.locator("#bindings-reset").click();
    await expect(message).toHaveText("Controls reset to the arrow keys.");
  });
});

test.describe("on a phone", () => {
  test.skip(({ isMobile }) => !isMobile, "the play view of coarse pointers");

  test("Play is on the first screen, and the field and the stick wait for it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const play = await page.locator("#play").boundingBox();
    expect([(play?.y ?? 0) + (play?.height ?? 0) <= 844, await page.locator("#field").isHidden(), await page.locator("#touch").isHidden()]).toEqual([
      true,
      true,
      true,
    ]);
  });

  test("the play view draws the field in whole cells, and a swipe on it is the game's", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.locator("#play").tap();
    const canvas = page.locator("#field");
    expect(await canvas.evaluate((element) => [(element as HTMLCanvasElement).width, element.getBoundingClientRect().width, getComputedStyle(element).touchAction])).toEqual([
      300,
      300,
      "none",
    ]);
  });

  test("in landscape, the HUD, the field and the stick stay on screen", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page);
    await page.locator("#play").tap();
    const inView = async (id: string) => {
      const box = await page.locator(`#${id}`).boundingBox();
      return box !== null && box.y >= 0 && box.y + box.height <= 390 && box.x >= 0 && box.x + box.width <= 844;
    };
    expect([await inView("hud"), await inView("field"), await inView("stick")]).toEqual([true, true, true]);
  });
});
