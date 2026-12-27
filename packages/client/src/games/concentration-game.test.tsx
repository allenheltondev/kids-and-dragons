// @vitest-environment jsdom
/** A round of Creature Concentration on screen, and in the Camp Games shell (#812). */

import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { CampGames } from "./camp-games-shell";
import { ConcentrationGame } from "./concentration-game";

afterEach(cleanup);

const NAMES = ["Mosshorn", "Duckling", "Quay Gull", "Snowhorn", "Ember Moth", "Cloud Whale", "Pib", "Bun"];
const entry = (name: string, n: number): CampGameEntry => ({
  id: `picture-${n}`, kind: "creature", name, art: `/assets/picture-${n}.webp`, source: "household",
});
const pictures = (count: number): CampGameEntry[] => NAMES.slice(0, count).map(entry);

const cards = (): HTMLButtonElement[] => screen.getAllByRole("button", { name: /^Card / }) as HTMLButtonElement[];
const artOf = (card: HTMLElement): string | null => card.querySelector("img.concentration__art")?.getAttribute("src") ?? null;
const status = (): string => screen.getByRole("status").textContent ?? "";

/** Learn the layout by turning every card over in a throwaway comparison, as a child's memory would. */
function layout(): string[] {
  const seen: string[] = [];
  const count = cards().length;
  for (let i = 0; i < count; i += 1) {
    fireEvent.click(cards()[i]!);
    seen.push(artOf(cards()[i]!)!);
    // Flip a second card to be able to turn this one back, unless the two match.
    const other = (i + 1) % count;
    fireEvent.click(cards()[other]!);
    const back = screen.queryByRole("button", { name: "Turn them back" });
    if (back) fireEvent.click(back);
    else return []; // a lucky match: the caller takes another deal
  }
  return seen;
}

/** A repeatable random in [0,1). */
function seeded(seed: number): () => number {
  let n = seed;
  return () => {
    n = (n * 48271) % 2147483647;
    return (n - 1) / 2147483646;
  };
}

/** A round whose first cards' neighbors never match, so its layout can be read. */
function readableRound(count = 3): string[] {
  for (let seed = 1; seed < 500; seed += 1) {
    render(<ConcentrationGame pictures={pictures(count)} random={seeded(seed)} />);
    const seen = layout();
    if (seen.length > 0) return seen;
    cleanup();
  }
  throw new Error("no readable deal");
}

describe("ConcentrationGame (#812)", () => {
  it("lays face-down cards with no picture and no name anywhere in the page", () => {
    const { container } = render(<ConcentrationGame pictures={pictures(3)} />);
    expect(cards()).toHaveLength(6);
    expect(cards().map((c) => c.getAttribute("aria-label"))).toEqual(
      [1, 2, 3, 4, 5, 6].map((n) => `Card ${n} of 6, face down`),
    );
    for (const name of NAMES) expect(container.innerHTML).not.toContain(name);
    expect(container.innerHTML).not.toContain("picture-");
  });

  it("ignores double taps and extra flips, holds a mismatch until the child turns it back", () => {
    const seen = readableRound();
    const second = seen.findIndex((art) => art !== seen[0]);
    fireEvent.click(cards()[0]!);
    fireEvent.click(cards()[0]!);
    expect(screen.queryByRole("button", { name: "Turn them back" })).toBeNull();
    fireEvent.click(cards()[second]!);
    const up = (): number => cards().filter((c) => artOf(c)).length;
    expect(up()).toBe(2);
    expect(status()).toContain("do not match");
    for (const card of cards()) fireEvent.click(card);
    expect(up()).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Turn them back" }));
    expect(up()).toBe(0);
    expect(cards()[0]!.getAttribute("aria-label")).toBe("Card 1 of 6, face down");
  });

  it("judges taps landing in one batch one at a time", () => {
    render(<ConcentrationGame pictures={pictures(3)} />);
    const all = cards();
    act(() => {
      all[0]!.click();
      all[0]!.click();
    });
    expect(cards().filter((c) => artOf(c))).toHaveLength(1);
    act(() => {
      for (const card of all) card.click();
    });
    // Never more than the two being compared, plus any pair just found.
    const matched = cards().filter((c) => c.getAttribute("aria-label")!.endsWith(", matched")).length;
    expect(cards().filter((c) => artOf(c)).length - matched).toBeLessThanOrEqual(2);
  });

  it("keeps matches up and finishes on the final pair", () => {
    const seen = readableRound();
    const arts = [...new Set(seen)];
    arts.forEach((art, n) => {
      expect(status()).not.toContain("every pair");
      seen.forEach((each, i) => { if (each === art) fireEvent.click(cards()[i]!); });
      expect(cards().filter((c) => artOf(c))).toHaveLength((n + 1) * 2);
    });
    expect(status()).toContain("You found every pair!");
    expect(cards().every((c) => c.getAttribute("aria-label")!.endsWith(", matched"))).toBe(true);
  });

  it("starts small and offers larger boards as there are pictures for them", () => {
    render(<ConcentrationGame pictures={pictures(5)} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    cleanup();
    render(<ConcentrationGame pictures={pictures(8)} />);
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["6 cards", "12 cards", "16 cards"]);
    expect(cards()).toHaveLength(6);
    fireEvent.click(screen.getByRole("radio", { name: "16 cards" }));
    expect(cards()).toHaveLength(16);
    fireEvent.click(cards()[0]!);
    fireEvent.click(screen.getByRole("radio", { name: "16 cards" })); // the open size keeps the board
    expect(cards().filter((c) => artOf(c))).toHaveLength(1);
    cleanup();
    // A replay keeps the size picked, as far as this crew's pictures allow.
    render(<ConcentrationGame pictures={pictures(8)} />);
    expect(cards()).toHaveLength(16);
    cleanup();
    render(<ConcentrationGame pictures={pictures(6)} />);
    expect(cards()).toHaveLength(12);
    fireEvent.click(screen.getByRole("radio", { name: "6 cards" }));
  });

  it("asks for more pictures when there are too few to deal", () => {
    render(<ConcentrationGame pictures={pictures(2)} />);
    expect(screen.queryByRole("button", { name: /^Card / })).toBeNull();
    expect(status()).toContain("Find a few more pictures");
  });

  it("shows the name when a picture will not load", () => {
    render(<ConcentrationGame pictures={pictures(3)} />);
    fireEvent.click(cards()[0]!);
    const img = cards()[0]!.querySelector("img.concentration__art")!;
    fireEvent.error(img);
    const name = cards()[0]!.getAttribute("aria-label")!.split(": ")[1]!;
    expect(cards()[0]!.textContent).toContain(name);
  });

  it("is played from the production shell, and Play again deals face down again", () => {
    const catalog: CampGameCatalog = {
      heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
      creatures: pictures(3), characters: [], settings: [], friends: [], buddy: null,
      campPieces: [], visibleCampPieces: [], items: [], pictures: pictures(3),
    };
    render(<CampGames catalog={catalog} production />);
    fireEvent.click(screen.getByRole("button", { name: "Open games" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Creature Concentration" }));
    fireEvent.click(cards()[0]!);
    expect(artOf(cards()[0]!)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(cards()).toHaveLength(6);
    expect(cards().filter((c) => artOf(c))).toHaveLength(0);
  });
});
