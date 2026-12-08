import { expect, test } from "@playwright/test";

// Public flows: need only the dev server and placeholder Firebase env vars.
test("landing page shows the brand and tagline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dish is yours." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Get started" })).toBeVisible();
});

test("protected pages redirect to login with a return path", async ({ page }) => {
  await page.goto("/events");
  await expect(page).toHaveURL(/\/login\?next=%2Fevents/);
});

test("login form validates before talking to Firebase", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
});

test("manifest and offline page are served", async ({ request }) => {
  const m = await request.get("/manifest.json");
  expect(m.ok()).toBeTruthy();
  expect((await m.json()).display).toBe("standalone");
  expect((await request.get("/offline.html")).ok()).toBeTruthy();
});

test("mobile layout has no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const path of ["/", "/login", "/register"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow, path).toBe(false);
  }
});
