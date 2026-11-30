// The Feedback page (plan M5.23), with /api/feedback, the feedback Worker's route, stubbed: the
// header bar's Feedback link leads there from Training and names the page it came from, the page
// takes its season and run from the link's query, posts the form as JSON, and shows the Worker's
// answer, an error included.

import { expect, test } from "@playwright/test";

test("the Feedback link leads from Training to the form, which posts it and says it is sent", async ({ page }) => {
  const posted: unknown[] = [];
  await page.route("**/api/feedback", async (route) => {
    posted.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto("/");
  await page.locator("header.bar nav").getByRole("link", { name: "Feedback" }).click();
  await expect(page).toHaveURL(/\/feedback(\.html)?$/);
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Feedback");
  await expect(page.locator("#feedback-page")).toHaveValue("/");
  await page.getByLabel("Message").fill("The boss went through my trail.");
  await page.getByRole("button", { name: "Send feedback" }).click();
  await expect(page.locator("#feedback-status")).toHaveText("Sent. Thank you for your feedback.");
  await expect(page.getByLabel("Message")).toHaveValue("");
  expect(posted).toEqual([{ message: "The boss went through my trail.", contact: "", page: "/", season: "", run: "", website: "" }]);
});

test("the form starts with the page, season and run of its link", async ({ page }) => {
  await page.goto("/feedback.html?page=%2Fchallenge.html&season=1&run=7");
  await expect(page.locator("#feedback-page")).toHaveValue("/challenge.html");
  await expect(page.locator("#feedback-season")).toHaveValue("1");
  await expect(page.locator("#feedback-run")).toHaveValue("7");
});

test("the form shows the Worker's error", async ({ page }) => {
  await page.route("**/api/feedback", (route) => route.fulfill({ status: 429, json: { error: "too many messages from your address: wait a minute and send again" } }));
  await page.goto("/feedback.html");
  await page.getByLabel("Message").fill("Hello");
  await page.getByRole("button", { name: "Send feedback" }).click();
  await expect(page.locator("#feedback-error")).toHaveText("too many messages from your address: wait a minute and send again");
  await expect(page.locator("#feedback-status")).toBeEmpty();
});

test("the form refuses HTML before it posts", async ({ page }) => {
  let posts = 0;
  await page.route("**/api/feedback", async (route) => {
    posts += 1;
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto("/feedback.html");
  await page.getByLabel("Message").fill('<script>alert("x")</script>');
  await page.getByRole("button", { name: "Send feedback" }).click();
  await expect(page.locator("#feedback-error")).toHaveText("message contains HTML: write plain text");
  expect(posts).toBe(0);
});
