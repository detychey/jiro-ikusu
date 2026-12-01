// The level editor (plan M5.35): the level lives in the page's URL, so that a reload, or Back from
// Training after Play, finds it again; a broken rule is said plainly, with the core's code in its
// title; undo and redo step through the edits; and a first minion gets a move period and a respawn delay.

import { expect, type Page, test } from "@playwright/test";

/** Clicks or drags on the field from cell `from` to cell `to`. */
async function onField(page: Page, from: [number, number], to: [number, number] = from): Promise<void> {
  await page.locator("#field").evaluate((field) => field.scrollIntoView({ block: "center" }));
  const box = await page.locator("#field").boundingBox();
  if (box === null) throw new Error("the field is not shown");
  const at = ([x, y]: [number, number]) => [box.x + ((x + 0.5) * box.width) / 60, box.y + ((y + 0.5) * box.height) / 60] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 8 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/editor.html");
  await expect(page.locator("#status")).toHaveText("Valid level.");
});

test("a wall across the field is said plainly, and kept through a reload", async ({ page }) => {
  await onField(page, [1, 8], [58, 8]);
  const status = page.locator("#status");
  await expect(status).toHaveText("The field is cut in two: open a gap in the wall.");
  await expect(status).toHaveAttribute("title", /^error 35 \(OpenAreaSplit\)/);
  expect(new URL(page.url()).hash).toMatch(/^#hex=01[0-9a-f]+$/);
  const levelId = await page.locator("#level-id").textContent();
  await page.reload();
  await expect(status).toHaveText("The field is cut in two: open a gap in the wall.");
  await expect(page.locator("#level-id")).toHaveText(levelId ?? "");
});

test("undo and redo step through the edits", async ({ page }) => {
  await onField(page, [1, 8], [58, 8]);
  const status = page.locator("#status");
  await expect(status).toHaveText("The field is cut in two: open a gap in the wall.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(status).toHaveText("Valid level.");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(status).toHaveText("The field is cut in two: open a gap in the wall.");
});

test("Back from Training after Play finds the edited level", async ({ page }) => {
  await onField(page, [10, 8], [20, 8]);
  const levelId = await page.locator("#level-id").textContent();
  await page.getByRole("link", { name: "Play this level" }).click();
  await expect(page).toHaveURL(/training\.html\?hex=/);
  await page.goBack();
  await expect(page.locator("#level-id")).toHaveText(levelId ?? "");
  await expect(page.locator("#status")).toHaveText("Valid level.");
});

test("a first minion gets a move period and a respawn delay, so the level stays valid", async ({ page }) => {
  await page.getByLabel("Minion spawn (add or remove)").check();
  await onField(page, [30, 0]);
  await expect(page.locator("#minions")).toHaveText("(30, 0)");
  await expect(page.locator("#status")).toHaveText("Valid level.");
  await expect(page.locator("#minion-period")).toHaveValue("2");
  await expect(page.locator("#respawn-delay")).toHaveValue("60");
});
