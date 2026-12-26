import path from "node:path";
import { expect, test } from "@playwright/test";
import { newPerson, unique } from "./helpers";

const asset = (file: string) =>
  path.join(import.meta.dirname, "../../public/assets", file);
const username = process.env.E2E_ADMIN ?? "demo-admin";
const password = process.env.E2E_ADMIN_PASSWORD ?? process.env.SEED_PASSWORD;

test("the catalogue is only for administrators", async ({ browser }) => {
  const { page } = await newPerson(browser, "jo");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/admin");
  await expect(
    page.getByText("Only administrators can change the catalogue"),
  ).toBeVisible();
});

test("an administrator uploads images and builds a map", async ({ page }) => {
  test.skip(!password, "Set SEED_PASSWORD to the password used by `make seed`");
  await page.goto("/signin?next=/admin");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();

  // The seeded administrator has no avatar until the first run of this test.
  const catalogue = page.getByRole("heading", { name: "Catalogue" });
  const save = page.getByRole("button", { name: "Save avatar" });
  await expect(catalogue.or(save)).toBeVisible();
  if (await save.isVisible()) {
    await page.getByText("Juno", { exact: true }).click();
    await save.click();
  }

  const avatar = unique("Kit");
  const avatarForm = page.getByRole("form", { name: "Add an avatar" });
  await avatarForm.getByLabel("Avatar name").fill(avatar);
  await avatarForm
    .getByLabel("Avatar image")
    .setInputFiles(asset("avatars/fern.png"));
  await avatarForm.getByRole("button", { name: "Add avatar" }).click();
  const added = page.getByRole("listitem").filter({ hasText: avatar });
  await expect(added).toBeVisible();
  await expect
    .poll(() =>
      added
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(96);

  const elementForm = page.getByRole("form", { name: "Add an element" });
  await elementForm
    .getByLabel("Element image")
    .setInputFiles(asset("elements/lamp.png"));
  await elementForm.getByRole("button", { name: "Add element" }).click();
  await expect(elementForm.getByText("Added.")).toBeVisible();

  const map = unique("Nook");
  await page.getByRole("link", { name: "Build a map" }).click();
  await page.getByLabel("Map name").fill(map);
  await page.getByRole("button", { name: "Start building" }).click();
  // An uploaded image has to load into WebGL, which needs CORS from storage.
  await page
    .getByRole("button", { name: /^Element/ })
    .last()
    .click();
  await page.locator("canvas").click({ position: { x: 300, y: 300 } });
  await page.getByRole("button", { name: "Add map" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText(map)).toBeVisible();
});
