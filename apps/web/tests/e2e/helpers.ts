import {
  test as base,
  expect,
  type Browser,
  type Page,
} from "@playwright/test";

/**
 * Closes the contexts a test opened. The browser outlives the test, and every
 * world left open keeps rendering, which slows later tests until they time out.
 */
export const test = base.extend<{ closeContexts: void }>({
  closeContexts: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});

export const PASSWORD = "correct-horse-battery";
export const unique = (name: string) =>
  `${name}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

/** Signs up in a new browser context and picks an avatar. */
export async function newPerson(
  browser: Browser,
  name: string,
  path = "/signup",
) {
  const page = await (await browser.newContext()).newPage();
  const username = unique(name);
  await page.goto(path);
  if (!path.startsWith("/signup"))
    await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByRole("heading", { name: "Create an account" }).waitFor();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Fern", { exact: true }).click();
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(page).not.toHaveURL(/onboarding/);
  return { page, username };
}

export async function createSpace(
  page: Page,
  name: string,
  map: "Lounge" | "Garden" | "Blank" = "Lounge",
) {
  await page.getByRole("button", { name: "New space" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByText(map, { exact: true }).click();
  await page.getByRole("button", { name: "Create space" }).click();
  await page.waitForURL(/\/space\/[\w-]+$/);
  await expect(connection(page)).toHaveText("Connected");
  return page.url();
}

export async function inviteLink(page: Page, space: string) {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: `Invite people to ${space}` }).click();
  return page.getByLabel("Invite link").inputValue();
}

export const connection = (page: Page) =>
  page.locator("header").getByRole("status");
export const person = (page: Page, username: string) =>
  page.locator(`li[data-user="${username}"]`);
export const tileOf = async (page: Page, username: string) =>
  (await person(page, username).getAttribute("data-tile"))!
    .split(",")
    .map(Number) as [number, number];

/** Walks one tile in the first direction that is not blocked, and returns the new tile. */
export async function walkOneTile(page: Page, username: string) {
  const before = await tileOf(page, username);
  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
    const after = await tileOf(page, username);
    if (String(after) !== String(before)) return String(after);
  }
  throw new Error("Every direction is blocked");
}
