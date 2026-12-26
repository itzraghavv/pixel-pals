import { expect, type Page } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  tileOf,
  test,
} from "./helpers";

const open = (page: Page) =>
  page.getByRole("button", { name: "Open the desk editor" });
const code = (page: Page) => page.getByRole("textbox", { name: "Shared code" });

/** Walks along an open floor until the tile satisfies the target. */
async function walkTo(page: Page, username: string, [x, y]: [number, number]) {
  for (let i = 0; i < 80; i++) {
    const [atX, atY] = await tileOf(page, username);
    if (atX === x && atY === y) return;
    await page.keyboard.press(
      atX < x
        ? "ArrowRight"
        : atX > x
          ? "ArrowLeft"
          : atY < y
            ? "ArrowDown"
            : "ArrowUp",
    );
    await page.waitForTimeout(200);
  }
  throw new Error("Could not walk there");
}

test("two people write code together at a desk", async ({ browser }) => {
  const ada = await newPerson(browser, "lin");
  const url = await createSpace(ada.page, "Studio", "Blank");
  const link = await inviteLink(ada.page, "Studio");
  await ada.page.goto(url);
  const bob = await newPerson(browser, "max", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(connection(bob.page)).toHaveText("Connected");
  await expect(
    bob.page.getByRole("button", { name: "Put a desk here" }),
  ).toBeHidden();

  const desk = await tileOf(ada.page, ada.username);
  const away: [number, number] = [
    desk[0] > 3 ? desk[0] - 3 : desk[0] + 3,
    desk[1],
  ];
  await ada.page.getByRole("button", { name: "Put a desk here" }).click();
  await open(ada.page).click();
  await code(ada.page).pressSequentially("const ada = 1;");

  // Spawns are random, so bring Bob over.
  await walkTo(bob.page, bob.username, desk);
  await open(bob.page).click();
  await expect(code(bob.page)).toContainText("const ada = 1;");
  await code(bob.page).press("Control+End");
  await code(bob.page).pressSequentially("\nconst bob = 2;");
  await expect(code(ada.page)).toContainText("const bob = 2;");
  await expect(
    ada.page.getByRole("region", { name: "Desk editor" }),
  ).toContainText(bob.username);
  await expect(ada.page.locator(".cm-ySelectionInfo")).toHaveText(bob.username);

  await bob.page.getByLabel("Language").selectOption("python");
  await expect(ada.page.getByLabel("Language")).toHaveValue("python");

  // Walking away closes the desk; the code is still there for whoever returns.
  await ada.page.getByRole("button", { name: "Close" }).click();
  await bob.page.getByRole("button", { name: "Close" }).click();
  await walkTo(ada.page, ada.username, away);
  await walkTo(bob.page, bob.username, away);
  await expect(open(ada.page)).toBeHidden();
  await bob.page.reload();
  await ada.page.reload();
  await expect(connection(ada.page)).toHaveText("Connected");
  await walkTo(ada.page, ada.username, desk);
  await open(ada.page).click();
  await expect(code(ada.page)).toContainText("const bob = 2;");
  await ada.page.getByRole("button", { name: "Remove desk" }).click();
  await ada.page.getByRole("button", { name: "Delete desk and code" }).click();
  await expect(code(ada.page)).toBeHidden();
});
