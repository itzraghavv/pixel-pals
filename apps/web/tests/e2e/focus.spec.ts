import { expect } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  person,
  test,
} from "./helpers";

test("a shared focus timer counts time and ranks people", async ({
  browser,
}) => {
  const ada = await newPerson(browser, "fay");
  const url = await createSpace(ada.page, "Library");
  const link = await inviteLink(ada.page, "Library");
  await ada.page.goto(url);
  const bob = await newPerson(browser, "gus", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(connection(bob.page)).toHaveText("Connected");

  await ada.page.getByRole("tab", { name: "Focus" }).click();
  await ada.page.getByRole("button", { name: "Start focusing" }).click();
  await expect(ada.page.getByRole("timer")).toHaveText(/^2[45]:\d\d$/);
  await expect(person(bob.page, ada.username)).toContainText("Focusing");

  await bob.page.getByRole("tab", { name: "Focus" }).click();
  await expect(bob.page.getByRole("timer")).toBeVisible();
  // Only people taking part, or the owner, can stop it.
  await expect(
    bob.page.getByRole("button", { name: "Stop timer" }),
  ).toBeHidden();
  await bob.page.getByRole("button", { name: "Join in" }).click();
  await bob.page.waitForTimeout(2500);

  // The timer survives a reload.
  await ada.page.reload();
  await ada.page.getByRole("tab", { name: "Focus" }).click();
  await expect(ada.page.getByRole("timer")).toBeVisible();
  await ada.page.getByRole("button", { name: "Stop timer" }).click();
  await expect(
    bob.page.getByRole("button", { name: "Start focusing" }),
  ).toBeVisible();

  await bob.page.reload();
  await bob.page.getByRole("tab", { name: "Focus" }).click();
  const ranks = bob.page.getByRole("list", { name: "Leaderboard" });
  await expect(ranks).toContainText(ada.username);
  await expect(ranks).toContainText(bob.username);
});
