import { expect } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  person,
  test,
  walkOneTile,
} from "./helpers";

test("a dialog closes by its button, the background or Escape", async ({
  browser,
}) => {
  const { page } = await newPerson(browser, "ada");
  await createSpace(page, "Studio");
  await inviteLink(page, "Studio");
  const dialog = page.getByRole("dialog");
  const reopen = () =>
    page.getByRole("button", { name: "Invite people to Studio" }).click();

  // A click inside, on the padding included, is not a click on the background.
  await dialog.click({ position: { x: 8, y: 8 } });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  await reopen();
  await expect(dialog).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(dialog).toBeHidden();

  await reopen();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("a dialog stays open while it is deleting", async ({ browser }) => {
  const { page } = await newPerson(browser, "ada");
  await createSpace(page, "Studio");
  await page.goto("/dashboard");
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  await page.route("**/api/v1/space/*", async (route) => {
    if (route.request().method() === "DELETE") await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Delete Studio" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Delete space" }).click();

  await expect(dialog.getByRole("button", { name: "Close" })).toBeDisabled();
  await page.mouse.click(10, 10);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  finish();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("You have no spaces yet")).toBeVisible();
});

test("the owner invites someone without leaving the space", async ({
  browser,
}) => {
  const ada = await newPerson(browser, "ada");
  const space = await createSpace(ada.page, "Studio");
  await ada.page.getByRole("button", { name: "Invite" }).click();
  const link = await ada.page.getByLabel("Invite link").inputValue();
  await expect(connection(ada.page)).toHaveText("Connected");
  await ada.page.getByRole("button", { name: "Close" }).click();
  await walkOneTile(ada.page, ada.username);

  const bob = await newPerson(browser, "bob", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(bob.page).toHaveURL(space);
  await expect(person(ada.page, bob.username)).toBeVisible();
  // Only the owner can invite.
  await expect(bob.page.getByRole("button", { name: "Invite" })).toHaveCount(0);
});
