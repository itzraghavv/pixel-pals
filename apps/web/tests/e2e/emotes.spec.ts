import { expect } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  person,
  test,
} from "./helpers";

test("a reaction reaches the other person and then clears", async ({
  browser,
}) => {
  const ada = await newPerson(browser, "ada");
  const url = await createSpace(ada.page, "Parlour");
  const link = await inviteLink(ada.page, "Parlour");
  await ada.page.goto(url);
  const bob = await newPerson(browser, "bob", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(connection(bob.page)).toHaveText("Connected");
  await expect(person(bob.page, ada.username)).toBeVisible();

  await ada.page.getByRole("button", { name: "Wave" }).click();
  const seen = person(bob.page, ada.username).getByRole("img", {
    name: "Wave",
  });
  await expect(seen).toBeVisible();
  await expect(seen).toBeHidden({ timeout: 6000 });

  // A number key does the same, but not while typing a message.
  await ada.page.keyboard.press("5");
  await expect(
    person(bob.page, ada.username).getByRole("img", { name: "Celebrate" }),
  ).toBeVisible();
  await ada.page.getByRole("tab", { name: "Chat" }).click();
  await ada.page
    .getByRole("textbox", { name: "Message" })
    .pressSequentially("2");
  await ada.page.waitForTimeout(500);
  await expect(
    person(bob.page, ada.username).getByRole("img", { name: "Thumbs up" }),
  ).toHaveCount(0);
});
