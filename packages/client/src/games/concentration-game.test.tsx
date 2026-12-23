// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { CampGames } from "./camp-games-shell";
import { concentrationPictures, dealDeck } from "./concentration";
import { ConcentrationGame } from "./concentration-game";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const entry = (name: string): CampGameEntry => ({
  id: name, kind: "creature", name, art: `/assets/${name}.webp`, source: "household",
});
const NAMES = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta"];
const catalog = (count: number): CampGameCatalog => {
  const pictures = NAMES.slice(0, count).map(entry);
  return {
    heroId: "h", crewId: null, crewName: null, creatures: pictures, characters: [], settings: [], friends: [],
    buddy: null, campPieces: [], visibleCampPieces: [], items: [], pictures,
  };
};

const cards = (): HTMLElement[] => within(screen.getByRole("list", { name: "Cards" })).getAllByRole("button");
const tap = (index: number): void => { fireEvent.click(cards()[index]!); };
const labels = (): string[] => cards().map((card) => card.getAttribute("aria-label")!);
const status = (): string => screen.getByRole("status").textContent!;

/** A dealt board of three pairs with chance pinned, and where each pair lies on it. */
function deal(): [number[], number[], number[]] {
  const random = (): number => 0.5;
  render(<ConcentrationGame catalog={catalog(3)} random={random} />);
  const deck = dealDeck(concentrationPictures(catalog(3)), 3, random);
  const positions = new Map<string, number[]>();
  deck.forEach((card, index) => positions.set(card.picture, [...(positions.get(card.picture) ?? []), index]));
  return [...positions.values()] as [number[], number[], number[]];
}

describe("ConcentrationGame (#812)", () => {
  it("says nothing about a face-down card: no name, no picture", () => {
    const { container } = render(<ConcentrationGame catalog={catalog(3)} />);
    expect(labels()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Card ${n}, face down`));
    expect(container.querySelectorAll("img[src^='/assets/']")).toHaveLength(0);
    expect(container.innerHTML).not.toMatch(/Alpha|Beta|Gamma/);
  });

  it("ignores rapid taps: one card twice, and a third card while comparing", () => {
    const [first, second] = deal();
    act(() => {
      cards()[first[0]!]!.click();
      cards()[first[0]!]!.click();
    });
    expect(labels().filter((l) => !l.endsWith("face down"))).toHaveLength(1);
    act(() => {
      cards()[second[0]!]!.click();
      cards()[second[1]!]!.click();
      cards()[first[1]!]!.click();
    });
    expect(labels().filter((l) => !l.endsWith("face down"))).toHaveLength(2);
    expect(status()).toMatch(/are not the same/);
  });

  it("keeps a mismatch up until the child turns it back, then plays on to the final pair", () => {
    const pairs = deal();
    tap(pairs[0][0]!);
    tap(pairs[1][0]!);
    expect(labels()[pairs[1][0]!]).toMatch(/^Card \d: \w+$/);
    fireEvent.click(screen.getByRole("button", { name: "Turn them back over" }));
    expect(labels().every((l) => l.endsWith("face down"))).toBe(true);
    expect(document.activeElement).toBe(cards()[pairs[0][0]!]);

    for (const [i, j] of pairs) {
      tap(i!);
      tap(j!);
      expect(labels()[i!]).toMatch(/, matched$/);
      expect(labels()[j!]).toMatch(/, matched$/);
    }
    expect(labels().every((l) => l.endsWith(", matched"))).toBe(true);
    expect(status()).toMatch(/You found every pair!/);
  });

  it("starts small and deals a bigger board when asked", () => {
    render(<ConcentrationGame catalog={catalog(8)} />);
    expect(cards()).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "8 pairs" }));
    expect(cards()).toHaveLength(16);
    expect(screen.getByRole("button", { name: "8 pairs" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "3 pairs" }));
    expect(cards()).toHaveLength(6);
  });

  it("shows a name when a picture will not load", () => {
    const { container } = render(<ConcentrationGame catalog={catalog(3)} />);
    tap(0);
    const name = labels()[0]!.replace("Card 1: ", "");
    fireEvent.error(container.querySelector(".concentration__picture")!);
    expect(cards()[0]!.textContent).toBe(name);
  });

  it("explains too few pictures instead of dealing a board", () => {
    render(<ConcentrationGame catalog={catalog(2)} />);
    expect(screen.queryByRole("list", { name: "Cards" })).toBeNull();
    expect(screen.getByText(/Find a few more pictures/)).toBeTruthy();
  });
});

describe("Creature Concentration in Camp Games (#812)", () => {
  const open = (count: number): void => {
    render(<CampGames catalog={catalog(count)} production />);
    fireEvent.click(screen.getByRole("button", { name: "Open games" }));
  };

  it("cannot be started with too few pictures", () => {
    open(2);
    const button = screen.getByRole("button", { name: /Creature Concentration/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("replays with every card face down and freshly shuffled", () => {
    const chance = vi.spyOn(Math, "random").mockReturnValue(0);
    open(3);
    fireEvent.click(screen.getByRole("button", { name: "Play Creature Concentration" }));
    tap(0);
    const first = labels()[0];
    chance.mockReturnValue(0.999999);
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(labels().every((l) => l.endsWith("face down"))).toBe(true);
    tap(0);
    expect(labels()[0]).not.toBe(first);
  });
});
