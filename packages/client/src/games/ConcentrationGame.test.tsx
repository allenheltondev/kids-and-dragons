// @vitest-environment jsdom
/**
 * Creature Concentration's screen (#812): face-down cards leak no name or
 * picture, a mismatch can be compared before it turns back, rapid taps do
 * nothing extra, too few pictures is explained in kid-friendly words, and
 * replay reshuffles. The pending mismatch settle is cleaned up on leaving.
 */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { ConcentrationGame, CONCENTRATION_COMPARE_MS } from "./ConcentrationGame";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const picture = (n: number): CampGameEntry => ({
  id: `creature.${n}`,
  kind: "creature",
  name: `Creature ${n}`,
  art: `/art/${n}.png`,
  source: "household",
});

function catalog(count: number): CampGameCatalog {
  const pictures = Array.from({ length: count }, (_, i) => picture(i));
  return {
    heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
    creatures: pictures, characters: [], settings: [], friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures,
  };
}

/** random() === 0 every time: Fisher-Yates walks each card to the front, deterministically. */
const zero = (): number => 0;

describe("ConcentrationGame (#812)", () => {
  it("deals a small face-down board that leaks no names or pictures", () => {
    const { container } = render(<ConcentrationGame catalog={catalog(8)} random={zero} />);
    expect(screen.getAllByRole("button", { name: /^Face-down card \d+$/ })).toHaveLength(6);
    expect(container.innerHTML).not.toMatch(/Creature \d/);
    expect(container.querySelector("img")).toBeNull();
    // Larger boards are offered because discoveries allow them.
    expect(screen.getByRole("button", { name: "12 cards" })).toBeTruthy();
  });

  it("lets a child compare a mismatch, ignores rapid extra taps, then turns it back", () => {
    vi.useFakeTimers();
    render(<ConcentrationGame catalog={catalog(3)} random={zero} />);
    const cards = screen.getAllByRole("button", { name: /^Face-down card \d+$/ });
    fireEvent.click(cards[0]!);
    fireEvent.click(cards[0]!); // double tap on the card already up
    expect(screen.getByRole("status").textContent).toContain("0 of 3 pairs");
    // Find a card that is not the first card's pair by trying the next one;
    // with the zero shuffle the deck order is fixed, so walk until comparing.
    let comparing = false;
    for (let i = 1; i < cards.length && !comparing; i++) {
      fireEvent.click(screen.getAllByRole("button")[i]!);
      comparing = screen.getByRole("status").textContent?.includes("different") ?? false;
      if (!comparing) {
        // That was the pair; start the mismatch hunt from a fresh face-down card.
        const down = screen.getAllByRole("button", { name: /^Face-down card \d+$/ });
        if (down.length === 0) break;
        fireEvent.click(down[0]!);
      }
    }
    expect(comparing).toBe(true);
    const upBefore = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(upBefore).toHaveLength(2);
    // Extra flips during comparison change nothing.
    const down = screen.getAllByRole("button", { name: /^Face-down card \d+$/ });
    if (down[0]) fireEvent.click(down[0]);
    expect(screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true")).toHaveLength(2);
    // After the compare pause the mismatch turns back over.
    act(() => vi.advanceTimersByTime(CONCENTRATION_COMPARE_MS));
    expect(screen.getByRole("status").textContent).not.toContain("different");
  });

  it("explains too few pictures without naming anything undiscovered", () => {
    const { container } = render(<ConcentrationGame catalog={catalog(2)} random={zero} onExit={() => undefined} />);
    expect(screen.getByText(/Find a few more friends and creatures/)).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/Creature \d/);
    expect(screen.getByRole("button", { name: "Back to camp" })).toBeTruthy();
  });

  it("cleans up the pending mismatch settle when the screen leaves", () => {
    vi.useFakeTimers();
    const { unmount } = render(<ConcentrationGame catalog={catalog(3)} random={zero} />);
    const cards = screen.getAllByRole("button", { name: /^Face-down card \d+$/ });
    fireEvent.click(cards[0]!);
    // Second card: pair or mismatch, either way no timer may fire after unmount.
    fireEvent.click(cards[1]!);
    unmount();
    expect(() => act(() => vi.advanceTimersByTime(CONCENTRATION_COMPARE_MS * 2))).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
});
