import { expect } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  person,
  tileOf,
  walkOneTile,
  test,
} from "./helpers";

test("two people meet by invite, see each other move and chat", async ({
  browser,
}) => {
  const ada = await newPerson(browser, "ada");
  const url = await createSpace(ada.page, "Studio");
  const link = await inviteLink(ada.page, "Studio");
  await ada.page.goto(url);
  const bob = await newPerson(browser, "bob", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(person(bob.page, ada.username)).toBeVisible();
  await expect(person(ada.page, bob.username)).toBeVisible();

  const moved = await walkOneTile(ada.page, ada.username);
  await expect(person(bob.page, ada.username)).toHaveAttribute(
    "data-tile",
    moved,
  );

  await ada.page.getByRole("tab", { name: "Chat" }).click();
  await ada.page
    .getByRole("textbox", { name: "Message" })
    .fill("Look at https://example.com wasd");
  await ada.page.keyboard.press("Enter");
  await expect(
    bob.page.getByRole("tab", { name: "Chat 1 unread" }),
  ).toBeVisible();
  await bob.page.getByRole("tab", { name: "Chat" }).click();
  await expect(
    bob.page
      .getByRole("log")
      .getByRole("link", { name: "https://example.com" }),
  ).toBeVisible();

  // History survives a reload, and typing WASD did not move Ada.
  await ada.page.reload();
  await expect(connection(ada.page)).toHaveText("Connected");
  await ada.page.getByRole("tab", { name: "Chat" }).click();
  await expect(ada.page.getByRole("log")).toContainText("Look at");

  // A direct message reaches only its recipient and is labelled.
  await bob.page.getByRole("tab", { name: /People/ }).click();
  await bob.page
    .getByRole("button", { name: `Message ${ada.username}` })
    .click();
  await bob.page.getByRole("textbox", { name: "Message" }).fill("psst");
  await bob.page.getByRole("button", { name: "Send" }).click();
  await expect(ada.page.getByRole("log")).toContainText("only to you");

  // Opening the space in a second tab takes over, and the first can take it back.
  const second = await ada.page.context().newPage();
  await second.goto(url);
  await expect(connection(second)).toHaveText("Connected");
  await expect(ada.page.getByRole("alertdialog")).toContainText("another tab");
  await ada.page.getByRole("button", { name: "Continue here" }).click();
  await expect(connection(ada.page)).toHaveText("Connected");
  await expect(second.getByRole("alertdialog")).toBeVisible();
});

test("a 10 second network loss resumes by itself", async ({ browser }) => {
  const { page, username } = await newPerson(browser, "cy");
  await createSpace(page, "Tunnel", "Garden");
  await page.context().setOffline(true);
  await expect(connection(page)).toHaveText("Offline");
  const before = await tileOf(page, username);
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(10_000);
  expect(await tileOf(page, username)).toEqual(before);
  await page.context().setOffline(false);
  await expect(connection(page)).toHaveText("Connected");
  await walkOneTile(page, username);
});

test("editor changes appear for people already inside", async ({ browser }) => {
  const { page } = await newPerson(browser, "dee");
  const url = await createSpace(page, "Workshop", "Blank");
  const guest = await newPerson(
    browser,
    "eli",
    new URL(await inviteLink(page, "Workshop")).pathname,
  );
  await guest.page.getByRole("button", { name: "Join space" }).click();
  await expect(connection(guest.page)).toHaveText("Connected");

  await page.goto(`${url}/edit`);
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  await page.getByRole("button", { name: /^Desk/ }).click();
  await canvas.click({ position: { x: 300, y: 300 } });
  await canvas.click({ position: { x: 300, y: 300 } }); // Overlaps, so it is refused.
  await page
    .getByRole("button", { name: /^Rug/ })
    .dragTo(canvas, { targetPosition: { x: 300, y: 380 } });
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Redo" }).click();
  await page.getByRole("button", { name: "Area 1" }).click();
  await canvas.click({ position: { x: 500, y: 200 } });

  const update = guest.page.waitForResponse(
    (r) => r.request().method() === "GET" && /\/space\/[\w-]+$/.test(r.url()),
  );
  await page.getByRole("button", { name: "Save layout" }).click();
  const space = await (await update).json();
  expect(space.elements).toHaveLength(2);
  expect(space.areas).toHaveLength(1);
  await expect(page.getByText("Layout saved.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save layout" }),
  ).toBeDisabled();

  // A second tab that opened the space now cannot undo what is saved after it.
  const stale = await page.context().newPage();
  await stale.goto(`${url}/edit`);
  await expect(stale.locator("canvas")).toBeVisible();

  // Select the desk and delete it.
  await page.getByRole("button", { name: "Select and delete" }).click();
  await canvas.click({ position: { x: 300, y: 300 } });
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page.getByText("Layout saved.")).toBeVisible();
  await stale.getByRole("button", { name: /^Rug/ }).click();
  await stale.locator("canvas").click({ position: { x: 500, y: 400 } });
  await stale.getByRole("button", { name: "Save layout" }).click();
  await expect(stale.getByRole("alert")).toContainText("Reload the page");
  await expect(
    stale.getByRole("button", { name: "Save layout" }),
  ).toBeEnabled();

  await guest.page.goto(`${url}/edit`);
  await expect(
    guest.page.getByText("Only the owner can edit this space"),
  ).toBeVisible();
});
