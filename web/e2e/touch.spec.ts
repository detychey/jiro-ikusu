// Play by touch (plan M3.13, M5.34, docs/PHONE.md §9.4), in the phone projects only: a tap on
// Play, the stick that starts the level and steers, §3.4's sizes (A5) and the mirrored setting.
// Playwright's touchscreen only taps, so drags are PointerEvents of pointerType "touch" dispatched
// in the page.

import { expect, type Page, test } from "@playwright/test";

/** A finger, in the page: it goes down on element `id` at `from`, an offset from the element's
 *  top-left corner, moves to `to`, and moves there in place on every frame until `ticks` ticks have
 *  run or the level has ended, then lifts. Returns the ticks used at its down and at its lift. */
async function finger(page: Page, id: string, from: number[], to: number[], ticks: number): Promise<[number, number]> {
  return page.evaluate(([id, from, to, ticks]) => new Promise<[number, number]>((resolve) => {
    const field = document.getElementById("field") as HTMLElement;
    const target = document.getElementById(id) as HTMLElement;
    const { left, top } = target.getBoundingClientRect();
    const send = (type: string, [x = 0, y = 0]: number[]) =>
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 2, pointerType: "touch", clientX: left + x, clientY: top + y }));
    const used = () => Number(field.dataset.ticksUsed);
    const down = used();
    send("pointerdown", from);
    const frame = () => {
      const done = used() >= down + ticks || field.dataset.endReason !== undefined;
      send(done ? "pointerup" : "pointermove", to);
      if (done) resolve([down, used()]);
      else requestAnimationFrame(frame);
    };
    frame();
  }), [id, from, to, ticks] as const);
}

/** The player's cell: the field's one white cell, in whole cells of the canvas's 60. */
async function playerCell(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const canvas = document.getElementById("field") as HTMLCanvasElement;
    const { data, width } = (canvas.getContext("2d") as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height);
    const pixel = data.findIndex((_, i) => i % 4 === 0 && data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) / 4;
    if (pixel < 0) throw new Error("the field shows no player");
    const cell = width / 60;
    return { x: Math.floor((pixel % width) / cell), y: Math.floor(pixel / width / cell) };
  });
}

/** Opens Training on the open field, with `query`, and readies the level with a tap on Play. */
async function readyByTap(page: Page, query = ""): Promise<void> {
  await page.goto(`/training.html?level=Open%20field${query}`);
  // The page names the keyboard's layout just before it listens for Play.
  await expect(page.locator("#layout-note")).not.toBeEmpty();
  await page.locator("#play").tap();
  await expect(page.locator("#touch"), "(pointer: coarse) shows the touch controls in play").toBeVisible();
}

test("a tap on Play readies the level, and the stick starts it and steers the player", async ({ page }) => {
  await readyByTap(page);
  await expect(page.locator("#start-prompt .touch-help")).toHaveText("Drag the stick to start");
  const start = await playerCell(page);
  const [down] = await finger(page, "stick", [72, 72], [40, 72], 8);
  const end = await playerCell(page);
  expect([down, end.x < start.x - 3, end.y]).toEqual([0, true, start.y]);
});

test("the whole controls bar takes the first touch, and the pad stops saying how", async ({ page }) => {
  await readyByTap(page);
  await expect(page.locator("#stick-label")).toHaveText("Drag to steer");
  const bar = await page.locator("#touch").boundingBox();
  const start = await playerCell(page);
  await finger(page, "touch", [(bar?.width ?? 0) - 60, 72], [(bar?.width ?? 0) - 100, 72], 8);
  const end = await playerCell(page);
  expect([end.x < start.x - 3, await page.locator("#stick-label").isHidden()]).toEqual([true, true]);
});

for (const width of [320, 412]) {
  test(`the controls' sizes meet docs/PHONE.md §3.4 at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await readyByTap(page);
    const stick = await page.evaluate(() => document.getElementById("stick")?.getBoundingClientRect().toJSON());
    expect([stick.width >= 144 && stick.height >= 144, stick.left >= 16, width - stick.right >= 16]).toEqual([true, true, true]);
  });
}

test("the mirrored setting puts the stick on the right, and stays after a reload", async ({ page }) => {
  await page.goto("/training.html");
  await page.locator(".controls summary").tap();
  await page.locator("#touch-mirrored").tap();
  await page.reload();
  await expect(page.locator("#touch-mirrored")).toBeChecked();
  await page.locator("#play").tap();
  const [stick, touch] = await Promise.all([page.locator("#stick").boundingBox(), page.locator("#touch").boundingBox()]);
  const middle = (box: typeof stick) => (box?.x ?? 0) + (box?.width ?? 0) / 2;
  expect(middle(stick) > middle(touch)).toBe(true);
});
