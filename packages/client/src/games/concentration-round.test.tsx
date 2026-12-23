// @vitest-environment jsdom
/**
 * The Creature Concentration round (#812): the board deals from the catalog,
 * face-down names stay out of assistive labels, double taps and extra flips
 * during a comparison are ignored, a mismatch stays up for the comparison
 * window before turning back over, matches stay visible, and the board fits
 * a phone (fixed-column grid).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { dealConcentration } from "./concentration";
import type { ConcentrationState } from "./concentration";
import {
  CONCENTRATION_MISMATCH_MS,
  ConcentrationRound,
  concentrationPairsFor,
} from "./concentration-round";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const entry = (id: string, name: string): CampGameEntry => ({
  id,
  kind: "creature",
  name,
  art: `/assets/${id}.webp`,
  source: "household",
});

function catalog(pictures: CampGameEntry[]): CampGameCatalog {
  return {
    heroId: "hero-a",
    crewId: null,
    crewName: "The Otter Crew",
    creatures: pictures,
    characters: [],
    settings: [],
    friends: [],
    buddy: null,
    campPieces: [],
    visibleCampPieces: [],
    items: [],
    pictures,
  };
}

/** A deterministic random source: same seed, same sequence, in [0,1). */
function makeRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const SEED = 7;
const PICTURES = [entry("a", "Alpha"), entry("b", "Beta"), entry("c", "Gamma"), entry("d", "Delta")];

/** The board the round will deal, computed with the same seed it is given. */
function expectedState(cat: CampGameCatalog): ConcentrationState {
  const result = dealConcentration(cat.pictures, concentrationPairsFor(cat), makeRandom(SEED));
  if (!result.ok) throw new Error(`deal refused: ${result.reason}`);
  return result.state;
}

function pairIndices(state: ConcentrationState, id: string): [number, number] {
  const indices = state.cards
    .map((card, index) => (card.picture.id === id ? index : -1))
    .filter((index) => index >= 0);
  if (indices.length !== 2) throw new Error(`picture ${id} does not have exactly two cards`);
  return [indices[0] as number, indices[1] as number];
}

function renderRound(cat: CampGameCatalog = catalog(PICTURES)) {
  render(
    <ConcentrationRound
      catalog={cat}
      round={1}
      onReplay={() => undefined}
      onExit={() => undefined}
      random={makeRandom(SEED)}
    />,
  );
  return screen.getAllByRole("button");
}

const labelOf = (button: HTMLElement): string => button.getAttribute("aria-label") ?? "";

describe("ConcentrationRound", () => {
  it("deals a face-down board whose labels never name a picture", () => {
    const cat = catalog(PICTURES);
    const buttons = renderRound(cat);
    const expected = expectedState(cat);
    expect(buttons).toHaveLength(expected.cards.length);
    buttons.forEach((button, index) => {
      expect(labelOf(button)).toBe(`Card ${index + 1}, face down`);
    });
    for (const picture of PICTURES) {
      expect(document.body.textContent).not.toContain(picture.name);
      for (const button of buttons) {
        expect(labelOf(button)).not.toContain(picture.name);
      }
    }
    // No picture is drawn while the cards are face down.
    expect(document.querySelectorAll(".concentration__picture")).toHaveLength(0);
  });

  it("fits the board on a phone: a fixed-column grid sized to the card count", () => {
    const cat = catalog(PICTURES);
    renderRound(cat);
    const board = screen.getByTestId("concentration-board");
    // 4 pairs, 8 cards: four columns, two rows.
    expect(board.getAttribute("data-columns")).toBe("4");
    expect(board.className).toContain("concentration__board");
    // A small board uses fewer columns.
    const small = catalog(PICTURES.slice(0, 3));
    cleanup();
    renderRound(small);
    expect(screen.getByTestId("concentration-board").getAttribute("data-columns")).toBe("3");
  });

  it("lets a child compare a mismatch before it turns back over, and ignores extra taps", () => {
    vi.useFakeTimers();
    const cat = catalog(PICTURES);
    const buttons = renderRound(cat);
    const expected = expectedState(cat);
    const [a1] = pairIndices(expected, "a");
    const [b1] = pairIndices(expected, "b");
    const [c1] = pairIndices(expected, "c");

    fireEvent.click(buttons[a1] as HTMLElement);
    expect(labelOf(buttons[a1] as HTMLElement)).toBe(`Card ${a1 + 1}, Alpha`);
    // A double tap on the same card changes nothing.
    fireEvent.click(buttons[a1] as HTMLElement);
    expect(labelOf(buttons[a1] as HTMLElement)).toBe(`Card ${a1 + 1}, Alpha`);
    expect(labelOf(buttons[b1] as HTMLElement)).toContain("face down");

    fireEvent.click(buttons[b1] as HTMLElement);
    // The mismatch stays face up for the comparison window.
    expect(labelOf(buttons[a1] as HTMLElement)).toBe(`Card ${a1 + 1}, Alpha`);
    expect(labelOf(buttons[b1] as HTMLElement)).toBe(`Card ${b1 + 1}, Beta`);
    // Extra flips during the comparison are ignored.
    fireEvent.click(buttons[c1] as HTMLElement);
    expect(labelOf(buttons[c1] as HTMLElement)).toContain("face down");
    fireEvent.click(buttons[a1] as HTMLElement);
    expect(labelOf(buttons[a1] as HTMLElement)).toBe(`Card ${a1 + 1}, Alpha`);

    // After the window, both turn back over.
    act(() => {
      vi.advanceTimersByTime(CONCENTRATION_MISMATCH_MS);
    });
    expect(labelOf(buttons[a1] as HTMLElement)).toBe(`Card ${a1 + 1}, face down`);
    expect(labelOf(buttons[b1] as HTMLElement)).toBe(`Card ${b1 + 1}, face down`);
    // And the board can be played on.
    fireEvent.click(buttons[c1] as HTMLElement);
    expect(labelOf(buttons[c1] as HTMLElement)).toBe(`Card ${c1 + 1}, Gamma`);
  });

  it("keeps matches visible, marked, and untappable", () => {
    const cat = catalog(PICTURES);
    const buttons = renderRound(cat);
    const expected = expectedState(cat);
    const [i, j] = pairIndices(expected, "a");
    fireEvent.click(buttons[i] as HTMLElement);
    fireEvent.click(buttons[j] as HTMLElement);
    expect(labelOf(buttons[i] as HTMLElement)).toBe(`Card ${i + 1}, Alpha, matched`);
    expect(labelOf(buttons[j] as HTMLElement)).toBe(`Card ${j + 1}, Alpha, matched`);
    // Both cards still show their picture.
    const pictures = document.querySelectorAll(".concentration__picture");
    expect(pictures).toHaveLength(2);
    expect(buttons[i]?.querySelector(".concentration__matched-mark")).not.toBeNull();
    // Tapping a matched card does nothing.
    fireEvent.click(buttons[i] as HTMLElement);
    expect(labelOf(buttons[i] as HTMLElement)).toBe(`Card ${i + 1}, Alpha, matched`);
  });

  it("says when every pair is found", () => {
    const cat = catalog(PICTURES);
    const buttons = renderRound(cat);
    const expected = expectedState(cat);
    expect(screen.queryByText(/You found every pair/)).toBeNull();
    for (const id of ["a", "b", "c", "d"]) {
      const [i, j] = pairIndices(expected, id);
      fireEvent.click(buttons[i] as HTMLElement);
      fireEvent.click(buttons[j] as HTMLElement);
    }
    expect(screen.getByText(/You found every pair/)).toBeTruthy();
    // Every card stays visible at the end.
    expect(document.querySelectorAll(".concentration__picture")).toHaveLength(expected.cards.length);
  });

  it("explains in kid-friendly words when there are too few pictures", () => {
    render(
      <ConcentrationRound
        catalog={catalog([entry("a", "Alpha")])}
        round={1}
        onReplay={() => undefined}
        onExit={() => undefined}
        random={makeRandom(SEED)}
      />,
    );
    expect(screen.getByText(/Find a few more pictures on your adventures/)).toBeTruthy();
    expect(screen.queryByTestId("concentration-board")).toBeNull();
  });
});
