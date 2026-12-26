import { expect, type Page } from "@playwright/test";
import { createSpace, newPerson, tileOf, test } from "./helpers";

/** Holds a key until the walker's tile fits. */
async function walkUntil(
  page: Page,
  username: string,
  key: string,
  done: (tile: [number, number]) => boolean,
) {
  await page.keyboard.down(key);
  await expect
    .poll(async () => done(await tileOf(page, username)), {
      timeout: 20_000,
      intervals: [50],
    })
    .toBe(true);
  await page.keyboard.up(key);
}

test("the minimap is only to look at and can be hidden", async ({
  browser,
}) => {
  const { page, username } = await newPerson(browser, "mia");
  await createSpace(page, "Big garden", "Blank");
  const map = page.getByRole("img", { name: /^Minimap/ });
  const toggle = page.getByRole("button", { name: "Map", exact: true });
  await expect(map).toBeVisible();
  await expect(map).toHaveAttribute("data-self", /./);

  // Neither the minimap nor the world behind it takes the click.
  const before = await tileOf(page, username);
  const box = (await map.boundingBox())!;
  for (const [x, y] of [
    [4, 4],
    [box.width - 4, box.height - 4],
  ] as const) {
    await map.click({ position: { x, y } });
    await page.waitForTimeout(600);
    expect(await tileOf(page, username)).toEqual(before);
  }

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
  // You may have spawned on the tile under one spot, so take turns between two tiles.
  const spots = [map.x + 10, button.x - 10];
  let clicks = 0;
  // The world is drawn a moment after joining, so click until it answers.
  await expect(async () => {
    await page.mouse.click(spots[clicks++ % 2]!, button.y + button.height / 2);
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
  // Near the top of the map the view stops, so you stand under the minimap.
  await walkUntil(page, username, "ArrowUp", ([, y]) => y === 0);
  await walkUntil(page, username, "ArrowRight", ([x]) => x >= 8);
  await walkUntil(page, username, "ArrowLeft", ([x]) => x <= 14);
  await expect(map).toHaveAttribute("data-faded");
  await walkUntil(page, username, "ArrowDown", ([, y]) => y === 14);
  await expect(map).not.toHaveAttribute("data-faded");
});
