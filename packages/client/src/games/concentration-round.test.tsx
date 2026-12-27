// @vitest-environment jsdom
/**
 * A round of Creature Concentration (#812) as a child plays it, through the
 * shared Camp Games shell: rapid taps, a mismatch, the final pair, replay,
 * board sizes, too few pictures, and what a screen reader is told.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { CampGames } from "./camp-games-shell";
import { ConcentrationRound } from "./concentration-round";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NAMES = ["Embermoth", "Gullet", "Posy", "Pellam", "Nettle", "Bramble", "Ollie", "Fern"];

const entry = (name: string): CampGameEntry => ({
  id: name.toLowerCase(), kind: "creature", name, art: `/assets/${name.toLowerCase()}.webp`, source: "household",
});

/** Each test has its own hero, so one's chosen board size is not another's. */
let heroes = 0;
function catalog(count: number, pictures = NAMES.slice(0, count).map(entry)): CampGameCatalog {
  heroes += 1;
  return {
    heroId: `hero-${heroes}`, crewId: null, crewName: "The Otter Crew",
    creatures: pictures, characters: [], settings: [], friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures,
  };
}

function start(cat: CampGameCatalog): void {
  render(<CampGames catalog={cat} production />);
  fireEvent.click(screen.getByRole("button", { name: "Open games" }));
  fireEvent.click(screen.getByRole("button", { name: "Play Creature Concentration" }));
}

const board = (): HTMLElement => screen.getByRole("list", { name: "Cards" });
const cards = (): HTMLButtonElement[] => within(board()).getAllByRole("button") as HTMLButtonElement[];
const label = (index: number): string => cards()[index]!.getAttribute("aria-label")!;
const tap = (index: number): void => { fireEvent.click(cards()[index]!); };
const faceDown = (): number => cards().filter((c) => c.getAttribute("aria-label")!.endsWith("face down")).length;

/** The layout, learned by the test from the pictures' sources as each card turns. */
function layout(): string[] {
  const found: string[] = [];
  for (let i = 0; i < cards().length; i += 1) {
    tap(i);
    found.push(cards()[i]!.querySelector("img")!.getAttribute("src")!);
    // Leave the board as it was: restart the round to turn the card back.
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
  }
  return found;
}

/** Deal the same way every time, so a layout can be learned across replays. */
function fixedDeal(): void {
  vi.spyOn(Math, "random").mockReturnValue(0.3);
}

describe("Creature Concentration round (#812)", () => {
  it("is offered in production and starts on a small board, every card face down and nameless", () => {
    start(catalog(8));
    expect(cards()).toHaveLength(6);
    cards().forEach((card, i) => expect(card.getAttribute("aria-label")).toBe(`Card ${i + 1}, face down`));
    // Nothing in the page gives a face-down card away.
    expect(board().querySelector("img")).toBeNull();
    for (const name of NAMES) expect(board().innerHTML.toLowerCase()).not.toContain(name.toLowerCase());
    expect(screen.getByRole("status").textContent).toBe("Turn over two cards to find a pair.");
  });

  it("ignores rapid taps on one card and extra flips during a comparison, then recovers", () => {
    fixedDeal();
    start(catalog(3));
    const pictures = layout();
    const other = pictures.findIndex((src) => src !== pictures[0]);

    // Several taps before React draws again: still one card up.
    act(() => { cards()[0]!.click(); cards()[0]!.click(); cards()[0]!.click(); });
    expect(faceDown()).toBe(5);
    // A mismatch, then every card at once: nothing more turns or matches.
    act(() => { cards()[other]!.click(); cards().forEach((card) => card.click()); });
    for (let i = 0; i < 6; i += 1) tap(i);
    expect(faceDown()).toBe(4);
    expect(board().innerHTML).not.toContain("matched");
    expect(screen.getByRole("status").textContent).toContain("do not match");

    cleanup();
    start(catalog(3));
    tap(0);
    tap(other);
    expect(label(0)).toMatch(/face up$/);
    expect(label(other)).toMatch(/face up$/);
    fireEvent.click(screen.getByRole("button", { name: "Turn them back" }));
    expect(faceDown()).toBe(6);
    expect(board().querySelector("img")).toBeNull();
    expect(document.activeElement).toBe(cards()[other]);
    expect(screen.queryByRole("button", { name: "Turn them back" })).toBeNull();
    tap(0);
    expect(faceDown()).toBe(5);
  });

  it("keeps a mismatch up however long the child looks", () => {
    fixedDeal();
    start(catalog(3));
    const pictures = layout();
    vi.useFakeTimers();
    try {
      tap(0);
      tap(pictures.findIndex((src) => src !== pictures[0]));
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(faceDown()).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps matches up through the final pair, then replays face down", () => {
    fixedDeal();
    start(catalog(3));
    const pictures = layout();
    const pairs = [...new Set(pictures)].map((src) => pictures.flatMap((p, i) => (p === src ? [i] : [])));
    expect(pairs).toHaveLength(3);

    pairs.forEach(([a, b], n) => {
      expect(screen.queryByRole("button", { name: "Shuffle and play again" })).toBeNull();
      tap(a!);
      tap(b!);
      expect(label(a!)).toMatch(/, matched$/);
      expect(label(b!)).toMatch(/, matched$/);
      expect(faceDown()).toBe(6 - 2 * (n + 1));
    });
    expect(screen.getByRole("status").textContent).toBe("You found every pair!");
    expect(board().querySelectorAll("img")).toHaveLength(6);

    vi.spyOn(Math, "random").mockReturnValue(0.9);
    fireEvent.click(screen.getByRole("button", { name: "Shuffle and play again" }));
    expect(faceDown()).toBe(6);
    expect(layout()).not.toEqual(pictures);
  });

  it("offers bigger boards as discoveries allow, and keeps the chosen size on replay", () => {
    start(catalog(8));
    const sizes = screen.getByRole("radiogroup", { name: "Board size" });
    expect(within(sizes).getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "Small: 6 cards", "Medium: 12 cards", "Big: 16 cards",
    ]);
    tap(0);
    fireEvent.click(screen.getByRole("radio", { name: "Big: 16 cards" }));
    expect(cards()).toHaveLength(16);
    expect(faceDown()).toBe(16);
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(cards()).toHaveLength(16);

    cleanup();
    start(catalog(6));
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    cleanup();
    start(catalog(5));
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("deals a friend and a find that share an id as two different pictures", () => {
    const shared: CampGameEntry = { ...entry("Gullet"), kind: "friend", art: "/assets/friend.webp", source: "crew" };
    start(catalog(3, [entry("Gullet"), shared, entry("Posy")]));
    expect(cards()).toHaveLength(6);
  });

  it("shows an item's name with its icon, and a name for a picture that will not load", () => {
    const item = (id: string, name: string): CampGameEntry => ({
      id, kind: "item", name, art: null, icon: "cake", source: "hero",
    });
    start(catalog(3, [item("a", "Honeycake"), item("b", "Plum Tart"), item("c", "Seed Bun")]));
    tap(0);
    expect(cards()[0]!.textContent).toMatch(/Honeycake|Plum Tart|Seed Bun/);

    cleanup();
    start(catalog(3));
    tap(0);
    fireEvent.error(cards()[0]!.querySelector("img")!);
    expect(NAMES).toContain(cards()[0]!.textContent);
  });

  it("cannot be started with too few pictures, and deals nothing if asked anyway", () => {
    render(<CampGames catalog={catalog(2)} production />);
    fireEvent.click(screen.getByRole("button", { name: "Open games" }));
    const pick = screen.getByRole("button", { name: /Creature Concentration/ }) as HTMLButtonElement;
    expect(pick.disabled).toBe(true);
    expect(screen.getByText(/Find a few more pictures/)).toBeTruthy();

    cleanup();
    render(<ConcentrationRound catalog={catalog(2)} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
    expect(screen.queryByRole("list", { name: "Cards" })).toBeNull();
    expect(screen.getByText(/Find a few more pictures/)).toBeTruthy();
  });
});
