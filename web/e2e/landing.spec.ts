// The root is the Challenge page (plan M5.22): it marks Challenge current, points newcomers to
// Training and About, and the old Challenge URL forwards to the root with its query.

import { expect, test } from "@playwright/test";

test("the root is the Challenge page, which links newcomers to Training and About", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Challenge");
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
  await page.locator(".intro").getByRole("link", { name: "Training" }).click();
  await expect(page).toHaveURL(/\/training(\.html)?$/);
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Training");
});

test("the root's intro links to the About page", async ({ page }) => {
  await page.goto("/");
  await page.locator(".intro").getByRole("link", { name: "About" }).click();
  await expect(page).toHaveURL(/\/about(\.html)?$/);
});

test("the old Challenge URL forwards to the root, keeping its query", async ({ page }) => {
  await page.goto("/challenge.html?network=arbitrum-sepolia");
  await expect(page).toHaveURL(/\/\?network=arbitrum-sepolia$/);
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Challenge");
});
