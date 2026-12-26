/**
 * Games from Camp in the adventure book, on a narrow phone (#803): the four
 * choices have names a screen reader can say, nothing is wider than the
 * screen, every button is big enough to tap, and Back returns to the camp.
 *
 * The suite runs the dev server, where games not yet built are listed as not
 * ready; a production build leaves them out.
 */

import { test, expect } from "@playwright/test";
import { phoneStorage, seedTable } from "./seed";

const TAP = { timeout: 20_000 } as const;
const NAMES = ["Hide and seek", "Who am I?", "What's missing?", "Matching pairs"];

test("Games opens from Camp and fits a 320px phone", async ({ browser }) => {
  const table = await seedTable({
    mode: "travel",
    ready: false,
    heroes: [{ name: "Moonbeam", species: "unicorn", class: "songkeeper" }],
    camp: { real: true, grownBy: [], owned: [], placed: {}, friends: ["bun"] },
  });
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, storageState: phoneStorage(table.phones[0]!) });
  const page = await context.newPage();
  await page.goto("/journal");
  await page.getByRole("navigation", { name: "What to look at" }).getByRole("button", { name: "Camp" }).click(TAP);
  await page.getByRole("button", { name: "Games", exact: true }).click(TAP);

  const games = page.getByTestId("camp-games");
  await expect(games.getByRole("listitem")).toHaveCount(4, TAP);
  for (const name of NAMES) {
    await expect(games.getByRole("button", { name: `${name}, not ready yet`, exact: true })).toBeVisible();
  }
  expect(await games.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  for (const button of await games.getByRole("button").all()) {
    const box = (await button.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }

  await games.getByRole("button", { name: "Matching pairs, not ready yet" }).click();
  await expect(page.getByTestId("camp-games-said")).toContainText("still making this game");

  await page.getByRole("button", { name: "Go back" }).click();
  await expect(games).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "The first crew's camp" })).toBeVisible();
  await context.close();
});
