import { expect, type Page } from "@playwright/test";
import { test } from "./helpers";

const room = (page: Page) => page.getByRole("application");
const open = async (page: Page) => {
  await page.goto("/");
  await expect(room(page)).toHaveAttribute("data-ready");
};
/** What is being said over people's heads, without the copy for screen readers. */
const bubble = (page: Page, text: string) =>
  page.locator("p[aria-hidden]:visible", { hasText: text });
const heard = (page: Page, text: string) =>
  expect(bubble(page, text)).toBeVisible();

test("walking over to people at night lets you hear them", async ({ page }) => {
  await open(page);
  await heard(page, "Morning!");
  await page.getByRole("link", { name: "22:00" }).click();
  await expect(page.getByRole("link", { name: "22:00" })).toHaveAttribute(
    "aria-current",
  );
  await heard(page, "…");
  await expect(bubble(page, "how I lost the turtle")).toHaveCount(0);
  // The three dots hang over the speaker, and the rug is under their feet.
  const dots = await bubble(page, "…").boundingBox();
  const near = { x: dots!.x - 20, y: dots!.y + 150 };
  await room(page).click({ position: near });
  await heard(page, "how I lost the turtle");
});

test("the arrow keys walk while the room has focus", async ({ page }) => {
  await open(page);
  await heard(page, "Morning!");
  await room(page).focus();
  await page.keyboard.down("ArrowRight");
  await expect(bubble(page, "Morning!")).toHaveCount(0);
  await page.keyboard.up("ArrowRight");
});

test("the game answers, and the pickers change who you are", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("link", { name: "17:30" }).click();
  await page.getByRole("button", { name: "Square 5" }).click();
  await expect(page.getByRole("button", { name: /, X$/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /, O$/ })).toHaveCount(1);
  await page.getByRole("link", { name: "Next day" }).click();
  await page.locator("label", { hasText: "Juno" }).click();
  await expect(page.getByRole("radio", { name: "Juno" })).toBeChecked();
  await page.locator("label", { hasText: "Pebble" }).click();
  await expect(page.getByRole("radio", { name: "Pebble" })).toBeChecked();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Create an account" })
    .click();
  await expect(page).toHaveURL(/\/signup$/);
});

test("without WebGL the page shows a flat picture of the room", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      return type.startsWith("webgl")
        ? null
        : Reflect.apply(original, this, [type, ...rest]);
    } as typeof original;
  });
  await page.goto("/");
  await expect(
    page.getByRole("img", { name: /A Pixel Pals room/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Somebody is already up" }),
  ).toBeVisible();
});
