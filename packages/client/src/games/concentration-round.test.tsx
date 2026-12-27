// @vitest-environment jsdom
/** A round of Creature Concentration on the Camp Games shell (#812). */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { CampGames } from "./camp-games-shell";
import { ConcentrationRound } from "./concentration-round";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NAMES = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta"];
const entries = (count: number): CampGameEntry[] =>
  NAMES.slice(0, count).map((name) => ({
    id: name.toLowerCase(), kind: "creature", name, art: `/assets/${name}.webp`, source: "household",
  }));

const catalog = (pictures: CampGameEntry[]): CampGameCatalog => ({
  heroId: "hero-a", crewId: null, crewName: null,
  creatures: pictures, characters: [], settings: [], friends: [], buddy: null,
  campPieces: [], visibleCampPieces: [], items: [], pictures,
});

const cards = (): HTMLElement[] => within(screen.getByRole("list", { name: "Cards" })).getAllByRole("button");
const label = (card: HTMLElement): string => card.getAttribute("aria-label")!;
const status = (): string => screen.getByRole("status").textContent!;
const turnBack = (): HTMLElement | null => screen.queryByRole("button", { name: "Turn them back" });

/** Which picture each position holds, learned by playing a board through: turn two, keep or turn back. */
function layout(): string[] {
  const names: string[] = [];
  const all = cards();
  for (let i = 0; i < all.length; i++) {
    if (names[i]) continue;
    // Try this card against each unknown one until its partner is found.
    for (let j = i + 1; j < all.length && !names[i]; j++) {
      if (names[j]) continue;
      fireEvent.click(all[i]!);
      fireEvent.click(all[j]!);
      if (label(all[i]!).includes("matched")) {
        names[i] = names[j] = label(all[i]!).split(", ")[1]!;
      } else {
        fireEvent.click(turnBack()!);
      }
    }
  }
  return names;
}

/** Math.random held at zero deals the same board every time, so a test can learn it and replay it. */
function knownBoard(count = 3): { names: string[]; partner: (i: number) => number; other: (i: number) => number } {
  vi.spyOn(Math, "random").mockReturnValue(0);
  const scout = render(<ConcentrationRound pictures={entries(count)} />);
  const names = layout();
  scout.unmount();
  render(<ConcentrationRound pictures={entries(count)} />);
  return {
    names,
    partner: (i) => names.findIndex((name, j) => j !== i && name === names[i]),
    other: (i) => names.findIndex((name) => name !== names[i]),
  };
}

describe("ConcentrationRound (#812)", () => {
  it("says nothing of a face-down card's picture, in labels or anywhere else", () => {
    const { container } = render(<ConcentrationRound pictures={entries(3)} />);
    expect(cards().map(label)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Card ${n}, face down`));
    expect(container.innerHTML).not.toMatch(new RegExp(NAMES.join("|"), "i"));
    expect(container.querySelector("img")).toBeNull();
  });

  it("ignores a double tap, holds a mismatch against extra flips, then recovers", () => {
    const { names, partner, other } = knownBoard();
    const all = cards();
    const miss = other(0);
    fireEvent.click(all[0]!);
    fireEvent.click(all[0]!);
    expect(label(all[0]!)).toBe(`Card 1, ${names[0]}`);
    expect(turnBack()).toBeNull();

    fireEvent.click(all[miss]!);
    expect(status()).toContain("are different");
    for (const card of all) fireEvent.click(card);
    expect(all.flatMap((card, i) => (label(card).includes("face down") ? [] : [i]))).toEqual([0, miss].sort((a, b) => a - b));

    fireEvent.click(turnBack()!);
    expect(cards().every((card) => label(card).includes("face down"))).toBe(true);
    expect(document.activeElement).toBe(all[0]);
    fireEvent.click(all[0]!);
    fireEvent.click(all[partner(0)]!);
    expect(label(all[0]!)).toBe(`Card 1, ${names[0]}, matched`);
  });

  it("keeps the rules when taps land before a redraw", () => {
    const { other } = knownBoard();
    const all = cards();
    const third = all.findIndex((_, i) => i !== 0 && i !== other(0));
    act(() => {
      all[0]!.click();
      all[0]!.click();
      all[other(0)]!.click();
      all[third]!.click();
    });
    expect(cards().filter((card) => !label(card).includes("face down"))).toHaveLength(2);
    expect(label(all[third]!)).toContain("face down");
  });

  it("keeps matches up and says so when the final pair is found", () => {
    const { partner } = knownBoard();
    const all = cards();
    for (let i = 0; i < all.length; i++) {
      if (label(all[i]!).includes("matched")) continue;
      expect(status()).not.toContain("all the pairs");
      fireEvent.click(all[i]!);
      fireEvent.click(all[partner(i)]!);
    }
    expect(cards().every((card) => label(card).endsWith("matched"))).toBe(true);
    expect(all[0]!.querySelector("img")?.getAttribute("src")).toMatch(/\/assets\/\w+\.webp/);
    expect(status()).toContain("You found all the pairs!");
  });

  it("starts small and offers larger boards as discoveries allow", () => {
    const small = render(<ConcentrationRound pictures={entries(5)} />);
    expect(cards()).toHaveLength(6);
    expect(screen.queryByRole("group", { name: "Board size" })).toBeNull();
    small.unmount();
    render(<ConcentrationRound pictures={entries(8)} />);
    expect(cards()).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "16 cards" }));
    expect(cards()).toHaveLength(16);
  });

  it("shows the name of a picture that will not load", () => {
    render(<ConcentrationRound pictures={entries(3)} />);
    fireEvent.click(cards()[0]!);
    const name = label(cards()[0]!).split(", ")[1]!;
    fireEvent.error(cards()[0]!.querySelector("img")!);
    expect(cards()[0]!.textContent).toBe(name);
  });

  it("explains too few pictures", () => {
    render(<ConcentrationRound pictures={entries(2)} />);
    expect(screen.getByText(/Find a few more pictures/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Cards" })).toBeNull();
    cleanup();
    render(<CampGames catalog={catalog(entries(2))} production />);
    fireEvent.click(screen.getByRole("button", { name: "Open games" }));
    expect((screen.getByRole("button", { name: /Creature Concentration/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Play again reshuffles face down and keeps the chosen size; a new start is small again", () => {
    render(<CampGames catalog={catalog(entries(8))} production />);
    fireEvent.click(screen.getByRole("button", { name: "Open games" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Creature Concentration" }));
    fireEvent.click(screen.getByRole("button", { name: "12 cards" }));
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    fireEvent.click(cards()[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(cards()).toHaveLength(12);
    expect(cards().every((card) => label(card).includes("face down"))).toBe(true);
    expect(random).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Creature Concentration" }));
    expect(cards()).toHaveLength(6);
  });
});
