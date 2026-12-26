import { expect } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  walkOneTile,
  test,
} from "./helpers";

test("an owner records a space and a member scrubs through it", async ({
  browser,
}) => {
  const ada = await newPerson(browser, "jo");
  const url = await createSpace(ada.page, "Stage");
  const link = await inviteLink(ada.page, "Stage");
  await ada.page.goto(url);
  const bob = await newPerson(browser, "kit", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(connection(bob.page)).toHaveText("Connected");
  // Only the owner decides whether a space is recorded.
  await expect(
    bob.page.getByRole("button", { name: "Turn replay on" }),
  ).toBeHidden();

  await ada.page.getByRole("button", { name: "Turn replay on" }).click();
  await expect(bob.page.getByText("Recording for replay")).toBeVisible();
  await walkOneTile(ada.page, ada.username);
  await ada.page.getByRole("tab", { name: "Chat" }).click();
  await ada.page
    .getByRole("textbox", { name: "Message" })
    .fill("on the record");
  await ada.page.keyboard.press("Enter");
  await ada.page.waitForTimeout(500);

  await bob.page.getByRole("link", { name: "Watch replay" }).click();
  const timeline = bob.page.getByRole("slider", { name: "Timeline" });
  await timeline.press("End");
  await expect(
    bob.page.locator(`[data-ghost="${ada.username}"]`),
  ).toBeVisible();
  await expect(
    bob.page.getByRole("region", { name: "Chat at this moment" }),
  ).toContainText("on the record");
  await timeline.press("Home");
  await expect(
    bob.page.getByRole("region", { name: "Chat at this moment" }),
  ).toContainText("Nothing said yet");

  await ada.page.getByRole("button", { name: "Turn replay off" }).click();
  await expect(
    ada.page.getByRole("link", { name: "Watch replay" }),
  ).toBeHidden();
  await bob.page.reload();
  await expect(
    bob.page.getByText("Replay is switched off for this space."),
  ).toBeVisible();
});
