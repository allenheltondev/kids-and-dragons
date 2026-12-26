/**
 * Games from Camp on a narrow phone (#803): the way in, the four choices by
 * name, nothing wider than the screen, and the way back. The rules and the
 * round controls are the unit suites' (game-picker.test.ts,
 * camp-games.test.tsx); this is the layout, which jsdom cannot measure.
 */

import { test, expect, type Locator } from "@playwright/test";
import { phoneStorage, seedTable } from "./seed";

const TAP = { timeout: 20_000 } as const;
const GAMES = ["Hide and Seek", "Who Am I?", "What's Missing?", "Matching Pairs"];

/** Whole within the screen's width. */
async function expectAcross(target: Locator, width: number): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

for (const width of [320, 390]) {
  test(`Games opens from Camp and fits a ${width}px phone`, async ({ browser }) => {
    const table = await seedTable({
      mode: "travel",
      ready: false,
      heroes: [{ name: "Moonbeam", species: "unicorn", class: "songkeeper" }],
      camp: { real: true, friends: ["duckling", "bun"] },
    });
    const context = await browser.newContext({ viewport: { width, height: 700 }, storageState: phoneStorage(table.phones[0]!) });
    const page = await context.newPage();
    await page.goto("/journal");
    await page.getByRole("navigation", { name: "What to look at" }).getByRole("button", { name: "Camp" }).click(TAP);
    await page.getByRole("button", { name: "Games", exact: true }).click(TAP);

    for (const name of GAMES) {
      const choice = page.getByRole("button", { name, exact: true });
      await expect(choice).toBeVisible(TAP);
      await expectAcross(choice, width);
    }
    expect(await page.getByTestId("book-camp").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Back to camp" }).click();
    await expect(page.getByRole("heading", { name: "The first crew's camp" })).toBeVisible(TAP);
    await context.close();
  });
}
