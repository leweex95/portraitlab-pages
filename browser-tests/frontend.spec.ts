import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("serves only the expected unauthenticated public shell at the Pages base path", async ({ page }) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));

  await expect(page).toHaveTitle("PortraitLab");
  await expect(page.getByRole("heading", { name: "PortraitLab", level: 1 })).toBeVisible();
  await expect(page.locator(".service-note")).toContainText("API address is not configured");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Cancel analysis and delete images" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Prepare analysis" })).toBeDisabled();
  await expect(page.locator("input[type=file]")).toHaveCount(2);
  await expect(page.locator("#job-panel")).toBeHidden();
  expect(failures).toEqual([]);
});

test("supports keyboard navigation to the upload controls and authorization checkbox", async ({ page }) => {
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Choose image a")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Choose image b")).toBeFocused();
  await page.keyboard.press("Tab");
  const authorization = page.getByRole("checkbox", { name: "I am authorized to use both images for this analysis." });
  await expect(authorization).toBeFocused();
  await page.keyboard.press("Space");
  await expect(authorization).toBeChecked();
});

test("fits desktop and mobile viewports without horizontal overflow", async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
  }
});

test("honors both system color schemes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const lightSurface = await page.locator("html").evaluate((element) =>
    getComputedStyle(element).getPropertyValue("--surface").trim(),
  );
  await page.emulateMedia({ colorScheme: "dark" });
  const darkSurface = await page.locator("html").evaluate((element) =>
    getComputedStyle(element).getPropertyValue("--surface").trim(),
  );
  expect(lightSurface).toBe("#fff");
  expect(darkSurface).toBe("#19221f");
  expect(darkSurface).not.toBe(lightSurface);
});
