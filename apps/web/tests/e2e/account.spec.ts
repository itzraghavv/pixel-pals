import { expect, test } from "@playwright/test";
import { createSpace, newPerson, PASSWORD } from "./helpers";

test("forms validate, sessions survive a reload and signing out ends them", async ({
  browser,
  page,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin\?next=%2Fdashboard$/);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter your username.")).toBeVisible();
  await page.getByLabel("Username").fill("nobody");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByText("That username and password do not match."),
  ).toBeVisible();

  const { page: mine, username } = await newPerson(browser, "fay");
  await mine.reload();
  await expect(mine.getByText("You have no spaces yet")).toBeVisible();
  await mine.getByRole("button", { name: "Sign out" }).click();
  await expect(mine).toHaveURL(/\/signin/);
  await mine.goto("/dashboard");
  await expect(mine).toHaveURL(/\/signin/);
  await mine.getByLabel("Username").fill(username);
  await mine.getByLabel("Password").fill(PASSWORD);
  await mine.getByRole("button", { name: "Sign in" }).click();
  await expect(mine).toHaveURL(/\/dashboard$/);
});

test("spaces can be deleted after confirming", async ({ browser }) => {
  const { page } = await newPerson(browser, "gus");
  await createSpace(page, "Shed");
  await page.getByRole("link", { name: "Leave" }).click();
  await page.getByRole("button", { name: "Delete Shed" }).click();
  await page.getByRole("button", { name: "Delete space" }).click();
  await expect(page.getByText("You have no spaces yet")).toBeVisible();
});

test("someone without an invite cannot enter", async ({ browser }) => {
  const owner = await newPerson(browser, "hal");
  const url = await createSpace(owner.page, "Private");
  const other = await newPerson(browser, "ivy");
  await expect(other.page).toHaveURL(/\/dashboard$/);
  await other.page.goto(url);
  await expect(other.page.getByRole("alert").first()).toBeVisible();
  await expect(other.page.locator("canvas")).toHaveCount(0);
});

test("the demo room answers when you walk up to someone", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("You are close enough to talk")).toBeVisible();
  const room = page.getByRole("application");
  const box = (await room.boundingBox())!;
  await room.click({
    position: { x: (box.width / 16) * 13.5, y: (box.height / 8) * 3.5 },
  });
  await expect(page.getByText("I built this room")).toBeVisible();
});
