import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { newPerson, unique, test } from "./helpers";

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

/** Signs in as the seeded administrator and opens the catalogue. */
async function openCatalogue(page: Page) {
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
}

test("an administrator uploads images and builds a map", async ({ page }) => {
  test.skip(!password, "Set SEED_PASSWORD to the password used by `make seed`");
  await openCatalogue(page);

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

test("an administrator deletes an avatar and an element", async ({
  page,
  browser,
}) => {
  test.skip(!password, "Set SEED_PASSWORD to the password used by `make seed`");
  await openCatalogue(page);

  const name = unique("Gone");
  const avatarForm = page.getByRole("form", { name: "Add an avatar" });
  await avatarForm.getByLabel("Avatar name").fill(name);
  await avatarForm
    .getByLabel("Avatar image")
    .setInputFiles(asset("avatars/fern.png"));
  await avatarForm.getByRole("button", { name: "Add avatar" }).click();
  const avatar = page.getByRole("listitem").filter({ hasText: name });
  await expect(avatar).toBeVisible();

  // Someone wears the avatar before it goes.
  const wearer = (await newPerson(browser, "wes")).page;
  await wearer.goto("/onboarding/avatar");
  await wearer.getByText(name, { exact: true }).click();
  await wearer.getByRole("button", { name: "Save avatar" }).click();
  await expect(wearer).not.toHaveURL(/onboarding/);

  await avatar.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("button", { name: "Keep avatar" }).click();
  await expect(avatar).toBeVisible();
  await avatar.getByRole("button", { name: `Delete ${name}` }).click();
  // While the delete runs, the dialog cannot be dismissed as if it were cancelled.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/admin/avatar/*", async (route) => {
    await held;
    await route.continue();
  });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name })).toBeVisible();
  await dialog.getByRole("button", { name: "Delete avatar" }).click();
  await expect(
    dialog.getByRole("button", { name: "Keep avatar" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  release();
  await expect(avatar).toHaveCount(0);

  // They keep it, but it can no longer be chosen.
  await wearer.goto("/dashboard");
  await expect(
    wearer.getByRole("heading", { name: "Your spaces" }),
  ).toBeVisible();
  await wearer.goto("/onboarding/avatar");
  await expect(wearer.getByText("Fern", { exact: true })).toBeVisible();
  await expect(wearer.getByText(name, { exact: true })).toHaveCount(0);
  await expect(
    wearer.getByRole("button", { name: "Save avatar" }),
  ).toBeDisabled();

  // The size tells this element apart from the ones other tests add.
  const width = 100 + Math.floor(Math.random() * 900);
  const elementForm = page.getByRole("form", { name: "Add an element" });
  await elementForm
    .getByLabel("Element image")
    .setInputFiles(asset("elements/lamp.png"));
  await elementForm.getByLabel("Width in tiles").fill(String(width));
  await elementForm.getByRole("button", { name: "Add element" }).click();
  const element = page
    .getByRole("listitem")
    .filter({ hasText: `Element, ${width} by 1 tiles` });
  await expect(element).toBeVisible();
  await element.getByRole("button", { name: /^Delete/ }).click();
  await expect(page.getByRole("dialog").locator("img")).toHaveAttribute(
    "src",
    (await element.locator("img").first().getAttribute("src"))!,
  );
  await page
    .getByRole("button", { name: "Delete element", exact: true })
    .click();
  await expect(element).toHaveCount(0);
});
