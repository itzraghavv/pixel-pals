import { expect, test } from "@playwright/test";
import { createSpace, newPerson, tileOf } from "./helpers";

test("the minimap walks you across the space and can be hidden", async ({
  browser,
}) => {
  const { page, username } = await newPerson(browser, "mia");
  await createSpace(page, "Big garden", "Blank");
  const map = page.getByRole("img", { name: /^Minimap/ });
  const toggle = page.getByRole("button", { name: "Map", exact: true });
  await expect(map).toBeVisible();
  await expect(map).toHaveAttribute("data-self", /./);

  // Far corners, so the walk cannot be mistaken for a click on the world behind.
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width - 2, y: box.height - 2 } });
  await expect
    .poll(async () => (await tileOf(page, username))[0], { timeout: 20_000 })
    .toBeGreaterThan(15);
  const [, bottom] = await tileOf(page, username);
  await map.click({ position: { x: 2, y: 2 } });
  await expect
    .poll(() => tileOf(page, username), { timeout: 20_000 })
    .toEqual([0, 0]);
  expect(bottom).toBeGreaterThan(0);

  await page.keyboard.press("m");
  await expect(map).toBeHidden();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(map).toBeHidden();
  await toggle.click();
  await expect(map).toBeVisible();

  // Typing an m in chat leaves the map alone.
  await page.getByRole("tab", { name: /^Chat/ }).click();
  await page.getByRole("textbox").first().pressSequentially("mmm");
  await expect(map).toBeVisible();
});
