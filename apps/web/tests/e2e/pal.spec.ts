import { expect, type Page } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  person,
  test,
} from "./helpers";

async function adopt(page: Page, name: string) {
  await page.goto("/pal");
  await page.getByText("Pebble", { exact: true }).click();
  await page.getByLabel("Pal's name").fill(name);
  await page.getByRole("button", { name: "Adopt" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("a pal follows its owner and others can look after it", async ({
  browser,
}) => {
  const ada = await newPerson(browser, "hal");
  await adopt(ada.page, "Biscuit");
  await ada.page.goto("/dashboard");
  // One tile, so both people stand on it and are close enough.
  await ada.page.getByRole("button", { name: "New space" }).click();
  await ada.page.getByLabel("Name", { exact: true }).fill("Den");
  await ada.page.getByText("Blank", { exact: true }).click();
  await ada.page.getByLabel("Width").fill("2");
  await ada.page.getByLabel("Height").fill("2");
  await ada.page.getByRole("button", { name: "Create space" }).click();
  await ada.page.waitForURL(/\/space\/[\w-]+$/);
  const url = ada.page.url();
  const link = await inviteLink(ada.page, "Den");
  await ada.page.goto(url);
  await expect(connection(ada.page)).toHaveText("Connected");

  const bob = await newPerson(browser, "ivy", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(person(bob.page, ada.username)).toContainText(
    "Biscuit, level 1, sleepy",
  );
  await bob.page.getByRole("button", { name: "Feed Biscuit" }).click();
  await expect(person(ada.page, ada.username)).toContainText("happy");

  await ada.page.goto("/pal");
  await expect(ada.page.getByText("18 XP to level 2")).toBeVisible();
});
