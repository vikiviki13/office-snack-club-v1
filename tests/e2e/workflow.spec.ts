import { expect, test } from "@playwright/test";

// Full organizer + participant journey against a REAL Firebase project seeded with `npm run seed`.
// Skipped unless E2E_ORGANIZER_EMAIL / E2E_PARTICIPANT_EMAIL / E2E_PASSWORD are set (demo logins work locally).
const org = process.env.E2E_ORGANIZER_EMAIL, part = process.env.E2E_PARTICIPANT_EMAIL, pw = process.env.E2E_PASSWORD;
test.skip(!org || !part || !pw, "Set E2E_* variables to run the live workflow");

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(pw!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
}

test("organizer creates and publishes an event via wizard", async ({ page }) => {
  await login(page, org!);
  await page.goto("/events/new");
  await page.getByLabel("Event name").fill("E2E snacks");
  await page.getByLabel("Main dish / highlight").fill("Masala Peanuts");
  await page.getByLabel("Venue").fill("Office Cafeteria");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByRole("heading", { name: "Masala Peanuts" })).toBeVisible();
  await page.getByRole("button", { name: "Publish and open joining" }).click();
  await expect(page.getByText("Open for joining").first()).toBeVisible();
});

test("participant cannot reach organizer pages", async ({ page }) => {
  await login(page, part!);
  await page.goto("/members");
  await expect(page).toHaveURL(/dashboard/);
  await page.goto("/reports");
  await expect(page).toHaveURL(/dashboard/);
});
