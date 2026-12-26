import { expect, type Page } from "@playwright/test";
import {
  connection,
  createSpace,
  inviteLink,
  newPerson,
  tileOf,
  test,
} from "./helpers";

const gamesTab = (page: Page) =>
  page.getByRole("tab", { name: "Games" }).click();

/** Walks to within a table's reach if the two spawned far apart. */
async function comeTo(page: Page, table: string) {
  const region = page.getByRole("region", { name: table });
  const walk = region.getByRole("button", { name: "Walk there" });
  if (await walk.isVisible()) await walk.click();
  await expect(walk).toBeHidden({ timeout: 20_000 });
  return region;
}

test("people play tic-tac-toe, a quiz and tag", async ({ browser }) => {
  const ada = await newPerson(browser, "ivy");
  const url = await createSpace(ada.page, "Arcade", "Blank");
  const link = await inviteLink(ada.page, "Arcade");
  await ada.page.goto(url);
  await expect(connection(ada.page)).toHaveText("Connected");
  const bob = await newPerson(browser, "jon", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(connection(bob.page)).toHaveText("Connected");
  await expect(
    bob.page.locator(`li[data-user="${ada.username}"]`),
  ).toBeVisible();
  await tileOf(bob.page, bob.username);

  await gamesTab(ada.page);
  await gamesTab(bob.page);
  await ada.page.getByRole("button", { name: "Tic-tac-toe table" }).click();
  const theirs = await comeTo(bob.page, "Tic-tac-toe table");
  await theirs.getByRole("button", { name: "Sit down" }).click();

  const mine = ada.page.getByRole("region", { name: "Tic-tac-toe table" });
  const square = (region: typeof mine, n: number) =>
    region.getByRole("button", { name: new RegExp(`^Square ${n}`) });
  for (const [region, n] of [
    [mine, 1],
    [theirs, 4],
    [mine, 2],
    [theirs, 5],
    [mine, 3],
  ] as const)
    await square(region, n).click();
  await expect(mine.getByRole("status")).toHaveText("You win.");
  await expect(theirs.getByRole("status")).toHaveText(`${ada.username} wins.`);
  await ada.page.screenshot({ path: "test-results/games-board.png" });
  await mine.getByRole("button", { name: "Remove" }).click();
  await expect(theirs).toBeHidden();

  await ada.page.getByRole("button", { name: "Quiz corner" }).click();
  const quiz = ada.page.getByRole("region", { name: "Quiz corner" });
  await quiz.getByRole("button", { name: "Start quiz" }).click();
  await expect(quiz.getByRole("status")).toContainText("1/5:");
  await quiz.locator("button[aria-pressed]").first().click();
  // The only player has answered, so the right answer shows at once.
  await expect(quiz.getByText("(right)")).toHaveCount(1);
  await expect(quiz.getByRole("status")).toContainText("2/5:", {
    timeout: 10_000,
  });
  await quiz.getByRole("button", { name: "Remove" }).click();

  const tag = ada.page.getByRole("region", { name: "Tag", exact: true });
  const bobTag = bob.page.getByRole("region", { name: "Tag", exact: true });
  await tag.getByRole("button", { name: "Play tag" }).click();
  await bobTag.getByRole("button", { name: "Join tag" }).click();
  await tag.getByRole("button", { name: "Start tag" }).click();
  await expect(tag.getByRole("status")).toContainText("s left");
  await expect(bobTag.getByRole("status")).toContainText("s left");
  await expect(tag.getByText(/^[1-9]\d*s as it$/)).toHaveCount(1);
  await ada.page.screenshot({ path: "test-results/games-tag.png" });
  // With two players, one leaving ends the round.
  await bobTag.getByRole("button", { name: "Leave tag" }).click();
  await expect(tag.getByRole("status")).toContainText("win");
});
