import { expect } from "@playwright/test";
import { createSpace, newPerson, tileOf, test } from "./helpers";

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

test("the minimap leaves the world beside its button clickable", async ({
  browser,
}) => {
  const { page, username } = await newPerson(browser, "noa");
  await createSpace(page, "Strip", "Blank");
  const map = (await page
    .getByRole("img", { name: /^Minimap/ })
    .boundingBox())!;
  const button = (await page
    .getByRole("button", { name: "Map", exact: true })
    .boundingBox())!;
  const before = await tileOf(page, username);
  // The world is drawn a moment after joining, so click until it answers.
  await expect(async () => {
    await page.mouse.click(map.x + 10, button.y + button.height / 2);
    await page.waitForTimeout(500);
    expect(await tileOf(page, username)).not.toEqual(before);
  }).toPass({ timeout: 10_000 });
});

test("the shortcut follows the letter M on any keyboard layout", async ({
  browser,
}) => {
  const { page } = await newPerson(browser, "lou");
  await createSpace(page, "Layouts", "Blank");
  const map = page.getByRole("img", { name: /^Minimap/ });
  const press = (key: string, code: string) =>
    page.evaluate(
      (init) =>
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { ...init, bubbles: true }),
        ),
      { key, code },
    );
  await expect(map).toBeVisible();
  // French: M sits where English has a semicolon, and a comma sits on M.
  await press(",", "KeyM");
  await expect(map).toBeVisible();
  await press("m", "Semicolon");
  await expect(map).toBeHidden();
  // Russian has no Latin M, so the key's position decides.
  await press("ь", "KeyM");
  await expect(map).toBeVisible();
});

test("the minimap fades on a phone while it covers you", async ({
  browser,
}) => {
  const { page, username } = await newPerson(browser, "zoe");
  await page.setViewportSize({ width: 390, height: 664 });
  await createSpace(page, "Pocket", "Blank");
  const map = page.getByRole("img", { name: /^Minimap/ });
  const walkTo = async (right: boolean) => {
    const box = (await map.boundingBox())!;
    await map.click({
      position: right
        ? { x: box.width * 0.7, y: 2 }
        : { x: 2, y: box.height - 2 },
    });
    await expect
      .poll(async () => (await tileOf(page, username))[1], { timeout: 20_000 })
      .toBe(right ? 0 : 14);
  };
  await walkTo(true);
  await expect(map).toHaveAttribute("data-faded");
  await walkTo(false);
  await expect(map).not.toHaveAttribute("data-faded");
});
