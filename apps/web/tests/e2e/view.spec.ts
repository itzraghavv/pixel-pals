import { expect, type Page } from "@playwright/test";
import { createSpace, newPerson, tileOf, test } from "./helpers";

/** Clicks the page and returns the tile the person ends up on. */
async function walkTo(page: Page, username: string, x: number, y: number) {
  await page.mouse.click(x, y);
  let last = "";
  await expect(async () => {
    const now = String(await tileOf(page, username));
    const settled = now === last;
    last = now;
    expect(settled).toBe(true);
  }).toPass({ intervals: [600], timeout: 20_000 });
  return last.split(",").map(Number) as [number, number];
}

test("dragging moves the view and never the person", async ({ browser }) => {
  const { page, username } = await newPerson(browser, "ned");
  // The whole map fits, so without a drag the view stays still.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await createSpace(page, "Drag", "Blank");
  const stage = (await page.locator("main").boundingBox())!;
  const at = {
    x: stage.x + stage.width / 2 + 10,
    y: stage.y + stage.height / 2 + 10,
  };
  await page.waitForTimeout(500);
  const [x, y] = await walkTo(page, username, at.x, at.y);

  // Two tiles right and one down, at 48 pixels a tile.
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 96, at.y + 48, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  expect(await tileOf(page, username)).toEqual([x, y]);
  expect(await walkTo(page, username, at.x, at.y)).toEqual([x - 2, y - 1]);

  // Dragging away and back is still a drag.
  await page.mouse.move(at.x + 200, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 260, at.y, { steps: 4 });
  await page.mouse.move(at.x + 200, at.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  expect(await tileOf(page, username)).toEqual([x - 2, y - 1]);

  // Choosing yourself in the list brings the view back.
  await page.getByRole("button", { name: `${username} (you)` }).click();
  await page.waitForTimeout(1000);
  expect(await walkTo(page, username, at.x, at.y)).toEqual([x, y]);
});

test("a browser move without a button is not a drag", async ({ browser }) => {
  const { page, username } = await newPerson(browser, "ivo");
  await page.setViewportSize({ width: 1600, height: 1000 });
  await createSpace(page, "Steady", "Blank");
  const stage = (await page.locator("main").boundingBox())!;
  // The middle of tile 10, 7, as the whole map fits and is centered.
  const at = {
    x: stage.x + stage.width / 2 + 10,
    y: stage.y + stage.height / 2,
  };
  const strayMove = () =>
    page
      .locator("main canvas")
      .first()
      .evaluate((canvas, { x, y }) => {
        const move = { clientX: x - 120, clientY: y - 200, buttons: 0 };
        canvas.dispatchEvent(
          new MouseEvent("mousemove", { ...move, bubbles: true }),
        );
      }, at);
  await page.waitForTimeout(500);

  // During a click, which still walks there.
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await strayMove();
  await page.mouse.up();
  await expect.poll(() => tileOf(page, username)).toEqual([10, 7]);

  // During a drag of two tiles right, which still moves the view by two tiles.
  await page.mouse.down();
  await page.mouse.move(at.x + 48, at.y, { steps: 3 });
  await strayMove();
  await page.mouse.move(at.x + 96, at.y, { steps: 3 });
  await page.mouse.up();
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => tileOf(page, username)).toEqual([8, 7]);
});

test("the map stays centered when the window changes size", async ({
  browser,
}) => {
  const { page, username } = await newPerson(browser, "pia");
  await page.setViewportSize({ width: 1000, height: 600 });
  await createSpace(page, "Stretch", "Blank");
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const stage = page.locator("main");
  await expect
    .poll(() => page.locator("main canvas").first().boundingBox())
    .toEqual(await stage.boundingBox());
  // 20 by 15 tiles, so the middle of the screen is the middle of tile 10, 7.
  const box = (await stage.boundingBox())!;
  await page.waitForTimeout(500);
  expect(
    await walkTo(
      page,
      username,
      box.x + box.width / 2 + 10,
      box.y + box.height / 2,
    ),
  ).toEqual([10, 7]);
});
