/**
 * Games from the adventure book's Camp (#803), on narrow phones: the four
 * pictured choices fit without scrolling sideways, each has a name a screen
 * reader can say, and back returns to the same camp. The dev server shows the
 * unbuilt games as such; the round controls are covered by
 * packages/client/src/games/CampGames.test.tsx.
 */

import { test, expect } from "@playwright/test";
import { phoneStorage, seedTable } from "./seed";

const TAP = { timeout: 20_000 } as const;

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
  test(`Games fits a ${viewport.width}px phone and returns to the camp`, async ({ browser }) => {
    const table = await seedTable({
      mode: "travel",
      ready: false,
      heroes: [{ name: "Moonbeam", species: "unicorn", class: "songkeeper" }],
      camp: { real: true, owned: [], friends: ["bun"] },
    });
    const context = await browser.newContext({ viewport, storageState: phoneStorage(table.phones[0]!) });
    const page = await context.newPage();
    await page.goto("/journal");
    await page.getByRole("navigation", { name: "What to look at" }).getByRole("button", { name: "Camp" }).click(TAP);
    const camp = page.getByRole("heading", { name: "The first crew's camp" });
    await expect(camp).toBeVisible(TAP);

    await page.getByRole("button", { name: "Games", exact: true }).click(TAP);
    await expect(page.getByRole("heading", { name: "Games" })).toBeVisible(TAP);
    for (const title of ["Hide and Seek", "Who Am I?", "What's Missing?", "Concentration"]) {
      const card = page.getByRole("button", { name: `${title}, not ready yet` });
      await expect(card).toBeVisible(TAP);
      const box = (await card.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await expect.poll(() => card.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    const overflow = await page.getByTestId("book-camp").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Go back" }).click();
    await expect(camp).toBeVisible(TAP);
    await context.close();
  });
}
