// @vitest-environment jsdom
/** Creature Concentration on screen (#812), played through the Camp Games shell. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { CampGames } from "./camp-games-shell";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NAMES = ["Mosshorn", "Embermoth", "Duckling", "Lantern", "Keeper", "Bun"];

const entry = (name: string): CampGameEntry => ({
  id: name.toLowerCase(), kind: "creature", name, art: `/assets/${name.toLowerCase()}.webp`, source: "household",
});

function catalog(count: number): CampGameCatalog {
  const pictures = NAMES.slice(0, count).map(entry);
  return {
    heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
    creatures: pictures, characters: [], settings: [], friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures,
  };
}

function start(count = 3): void {
  render(<CampGames catalog={catalog(count)} production />);
  fireEvent.click(screen.getByRole("button", { name: "Open games" }));
  fireEvent.click(screen.getByRole("button", { name: "Play Creature Concentration" }));
}

const cards = (): HTMLButtonElement[] =>
  within(screen.getByRole("list", { name: "Cards" })).getAllByRole("button") as HTMLButtonElement[];
const labels = (): string[] => cards().map((card) => card.getAttribute("aria-label")!);
const tap = (index: number): void => void fireEvent.click(cards()[index]!);
const status = (): string => screen.getByRole("status").textContent!;

/** Where each pair lies: turns every card over once, then has the same deck dealt again. */
function startKnowing(): number[][] {
  let n = 0;
  vi.spyOn(Math, "random").mockImplementation(() => ((n++ * 7) % 11) / 11);
  start();
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    tap(i);
    seen[i] = cards()[i]!.textContent!;
    const back = screen.queryByRole("button", { name: "Turn them back" });
    if (back) fireEvent.click(back);
  }
  n = 0;
  fireEvent.click(screen.getByRole("button", { name: "Play again" }));
  const byName = new Map<string, number[]>();
  seen.forEach((name, i) => byName.set(name, [...(byName.get(name) ?? []), i]));
  return [...byName.values()];
}

describe("Creature Concentration round (#812)", () => {
  it("is playable in production and says nothing of a face-down card", () => {
    start();
    expect(labels()).toEqual([1, 2, 3, 4, 5, 6].map((i) => `Card ${i}, face down`));
    const board = screen.getByRole("list", { name: "Cards" });
    expect(board.querySelector("img")).toBeNull();
    for (const name of NAMES) expect(board.outerHTML.toLowerCase()).not.toContain(name.toLowerCase());
  });

  it("starts small and offers larger boards only when there are pictures for them", () => {
    start(3);
    expect(screen.queryByRole("radiogroup", { name: "Board size" })).toBeNull();
    cleanup();
    start(6);
    expect(cards()).toHaveLength(6);
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["3 pairs", "4 pairs", "6 pairs"]);
    fireEvent.click(screen.getByRole("radio", { name: "6 pairs" }));
    expect(cards()).toHaveLength(12);
    // Replay keeps the chosen size.
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(cards()).toHaveLength(12);
    fireEvent.click(screen.getByRole("radio", { name: "3 pairs" }));
    expect(cards()).toHaveLength(6);
  });

  it("survives rapid taps, holds a mismatch to compare and recovers from it", () => {
    const [[a, a2], [b], [c]] = startKnowing() as [[number, number], number[], number[]];
    // A double tap landing before the page redraws.
    const first = cards()[a]!;
    act(() => { first.click(); first.click(); });
    expect(status()).toBe("Now find its partner.");
    const [second, third] = [cards()[b!]!, cards()[c!]!];
    act(() => { second.click(); third.click(); second.click(); });
    tap(a2);
    expect(labels().filter((l) => !l.endsWith("face down"))).toHaveLength(2);
    expect(status()).toMatch(/Not a match/);

    fireEvent.click(screen.getByRole("button", { name: "Turn them back" }));
    expect(labels().every((l) => l.endsWith("face down"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Turn them back" })).toBeNull();
    expect(document.activeElement).toBe(cards()[a]);
    tap(a);
    tap(a2);
    expect(labels().filter((l) => l.endsWith("matched"))).toHaveLength(2);
  });

  it("keeps matches showing through the final pair, then replays face down", () => {
    const pairs = startKnowing();
    for (const [first, second] of pairs) {
      tap(first!);
      tap(second!);
      expect(cards()[first!]!.getAttribute("aria-label")).toMatch(/, matched$/);
    }
    expect(labels().every((l) => l.endsWith("matched"))).toBe(true);
    expect(screen.getByRole("list", { name: "Cards" }).querySelectorAll("img[src^='/assets/mosshorn']")).toHaveLength(2);
    expect(status()).toMatch(/You found every pair/);

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(labels().every((l) => l.endsWith("face down"))).toBe(true);
    expect(status()).toBe("Turn over two cards.");
  });

  it("shuffles again on replay", () => {
    let value = 0;
    vi.spyOn(Math, "random").mockImplementation(() => value);
    start();
    const order = (): string => {
      tap(0);
      tap(1);
      return cards().slice(0, 2).map((card) => card.textContent).join();
    };
    const before = order();
    value = 0.99;
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(order()).not.toBe(before);
  });

  it("will not start with too few pictures", () => {
    render(<CampGames catalog={catalog(2)} production />);
    fireEvent.click(screen.getByRole("button", { name: "Open games" }));
    const button = screen.getByRole("button", { name: /Creature Concentration/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(screen.queryByRole("list", { name: "Cards" })).toBeNull();
    expect(screen.getByText(/Find a few more pictures/)).toBeTruthy();
  });
});
