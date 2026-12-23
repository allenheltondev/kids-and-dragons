// @vitest-environment jsdom
/**
 * The Creature Concentration round (#812): face-down names stay out of
 * assistive labels, double taps and extra flips during comparison are
 * ignored, a mismatch stays visible to compare before settling, matches
 * stay visible, and the board fits a phone.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { ConcentrationRound } from "./concentration-round";

afterEach(cleanup);

const entry = (id: string, name: string): CampGameEntry => ({
  id, kind: "creature", name, art: `/assets/${id}.webp`, source: "household",
});

function catalog(pictures: CampGameEntry[]): CampGameCatalog {
  return {
    heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
    creatures: pictures, characters: [], settings: [], friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures,
  };
}

const threePictures = [entry("a", "Alpha"), entry("b", "Beta"), entry("c", "Gamma")];

function roundProps(pictures = threePictures) {
  return { catalog: catalog(pictures), round: 1, onReplay: () => {}, onExit: () => {} };
}

/** All card buttons currently rendered. */
function cardButtons(): HTMLButtonElement[] {
  return screen.getAllByRole("button").filter((b) =>
    b.className.includes("concentration__card"),
  ) as HTMLButtonElement[];
}

/** Cards showing their picture: face up or matched. */
function visibleCards(): HTMLButtonElement[] {
  return cardButtons().filter((b) => b.getAttribute("data-face-up") === "true");
}

/** Cards face up but not yet matched: one flipping, or two being compared. */
function unmatchedFaceUp(): HTMLButtonElement[] {
  return visibleCards().filter((b) => b.getAttribute("data-matched") !== "true");
}

describe("ConcentrationRound (#812)", () => {
  it("keeps face-down names out of assistive labels", () => {
    render(<ConcentrationRound {...roundProps()} />);
    const faceDown = cardButtons().filter((b) => b.getAttribute("data-face-up") === "false");
    expect(faceDown.length).toBe(6);
    for (const card of faceDown) {
      expect(card.getAttribute("aria-label")).toBe("Face-down card");
    }
    // No picture name leaks into the page text while all cards are down.
    expect(document.body.textContent).not.toContain("Alpha");
    expect(document.body.textContent).not.toContain("Beta");
    expect(document.body.textContent).not.toContain("Gamma");
  });

  it("shows the name in the label once a card is face up", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.999999);
    try {
      render(<ConcentrationRound {...roundProps()} />);
      const first = cardButtons()[0]!;
      fireEvent.click(first);
      expect(first.getAttribute("data-face-up")).toBe("true");
      // Identity shuffle: card 0 is the first picture, "Alpha".
      expect(first.getAttribute("aria-label")).toBe("Alpha");
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("ignores a double tap on one card", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.999999);
    try {
      render(<ConcentrationRound {...roundProps()} />);
      const first = cardButtons()[0]!;
      fireEvent.click(first);
      fireEvent.click(first); // double tap
      expect(unmatchedFaceUp()).toHaveLength(1);
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("leaves a mismatch visible to compare, ignores extra flips, then settles", () => {
    vi.useFakeTimers();
    // Deterministic deal: identity shuffle, so cards are a#0, a#1, b#0, b#1, c#0, c#1.
    // Cards 0 (Alpha) and 2 (Beta) are a mismatch.
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.999999);
    try {
      render(<ConcentrationRound {...roundProps()} />);
      const cards = cardButtons();
      expect(cards).toHaveLength(6);

      // Flip card 0 (Alpha) and card 2 (Beta): a mismatch.
      fireEvent.click(cards[0]!);
      fireEvent.click(cards[2]!);

      // Both stay face up for comparison, with different names.
      const comparing = unmatchedFaceUp();
      expect(comparing).toHaveLength(2);
      const names = comparing.map((b) => b.getAttribute("aria-label"));
      expect(names[0]).not.toBe(names[1]);

      // Extra taps during comparison are ignored.
      fireEvent.click(cards[4]!); // face-down card during comparison
      fireEvent.click(cards[0]!); // double tap on a compared card
      expect(unmatchedFaceUp().map((b) => b.getAttribute("aria-label"))).toEqual(names);

      // After the settle timer, both turn back over.
      act(() => { vi.advanceTimersByTime(1500); });
      expect(unmatchedFaceUp()).toHaveLength(0);

      // And play can continue: card 0 can be flipped again.
      fireEvent.click(cards[0]!);
      expect(unmatchedFaceUp()).toHaveLength(1);
    } finally {
      randomSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps matched pairs visible with a matched label", () => {
    // Deterministic deal: Math.random returning ~1 makes Fisher-Yates pick
    // j = i (no swap), so cards stay in deal order: a#0, a#1, b#0, b#1, ...
    // Cards 0+1 match, 2+3 match, 4+5 match.
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.999999);
    try {
      render(<ConcentrationRound {...roundProps()} />);
      const cards = cardButtons();
      expect(cards).toHaveLength(6);

      // Flip cards 0 and 1: they are the two "a" cards, a match.
      fireEvent.click(cards[0]!);
      fireEvent.click(cards[1]!);

      const matched = cardButtons().filter((b) => b.getAttribute("data-matched") === "true");
      expect(matched).toHaveLength(2);
      for (const card of matched) {
        expect(card.getAttribute("data-face-up")).toBe("true"); // stays visible
        expect(card.getAttribute("aria-label")).toContain("matched");
        expect(card.getAttribute("aria-label")).toContain("Alpha");
      }
      // Matched cards cannot be flipped again.
      fireEvent.click(cards[0]!);
      expect(cardButtons().filter((b) => b.getAttribute("data-matched") === "true")).toHaveLength(2);
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("explains in kid-friendly words when there are too few pictures", () => {
    render(<ConcentrationRound {...roundProps([entry("a", "Alpha")])} />);
    expect(screen.getByText(/Find a few more pictures/)).toBeTruthy();
  });

  it("renders the board as a phone-fit grid", () => {
    const { container } = render(<ConcentrationRound {...roundProps()} />);
    const board = screen.getByTestId("concentration-board");
    expect(board.className).toContain("concentration__board");
    expect(container.querySelector(".concentration__board")).toBeTruthy();
    // Six cards for three pairs.
    expect(cardButtons()).toHaveLength(6);
  });
});
