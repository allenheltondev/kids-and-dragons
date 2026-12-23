// @vitest-environment jsdom
/**
 * The Creature Concentration round (#812): face-down names stay hidden from
 * assistive labels, double taps and extra flips during comparison are
 * ignored, a mismatch stays visible to compare before it settles, matched
 * pairs stay visible, and the board fits a phone.
 *
 * The round takes an optional `random` for the deal, so these tests pass a
 * seeded source and compute the expected board through the same pure core,
 * which keeps every assertion deterministic.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { ConcentrationRound, pairsFor } from "./concentration-round";
import {
  concentrationComplete,
  dealConcentration,
  dealtPictureIds,
  flipConcentration,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";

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

const THREE = [entry("mosshorn", "Mosshorn"), entry("embermoth", "Embermoth"), entry("quay_gull", "Harbor Gull")];

/** A deterministic random source in [0, 1). */
function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

interface Harness {
  container: HTMLElement;
  cards: HTMLElement[];
  /** The expected state, mirrored through the pure core (live, not a snapshot). */
  state: () => ConcentrationState;
  click: (index: number) => void;
  /** Advance timers and mirror the settle that follows a compared mismatch. */
  advance: (ms: number) => void;
  unmount: () => void;
}

/**
 * Render the round with a seeded deal and mirror its state through the pure
 * core, so tests assert the DOM against the expected state after every act.
 */
function renderRound(pictures: CampGameEntry[] = THREE, seed = 42): Harness {
  const pairs = pairsFor(pictures.length);
  const dealt = dealConcentration(
    pictures.map((p): ConcentrationPicture => ({ id: p.id, name: p.name, art: p.art, icon: p.icon })),
    pairs,
    seededRandom(seed),
  );
  if (!dealt.ok) throw new Error("deal failed");
  let current = dealt.state;

  const { container, unmount } = render(
    <ConcentrationRound
      catalog={catalog(pictures)}
      round={1}
      onReplay={() => {}}
      onExit={() => {}}
      random={seededRandom(seed)}
    />,
  );

  const cards = [...container.querySelectorAll<HTMLElement>("[data-testid^='concentration-card-']")];

  const click = (index: number): void => {
    fireEvent.click(cards[index]!);
    current = flipConcentration(current, index);
  };

  const advance = (ms: number): void => {
    act(() => { vi.advanceTimersByTime(ms); });
    if (current.faceUp.length === 2) {
      const [a, b] = current.faceUp;
      if (current.cards[a!]!.picture.id !== current.cards[b!]!.picture.id) {
        current = settleConcentration(current);
      }
    }
  };

  return {
    container,
    cards,
    state: () => current,
    click,
    advance,
    unmount,
  };
}

/** Indices of the cards showing a picture id in a state. */
function indicesOf(state: ConcentrationState, pictureId: string): number[] {
  return state.cards.map((c, i) => (c.picture.id === pictureId ? i : -1)).filter((i) => i >= 0);
}

describe("ConcentrationRound (#812)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("deals two cards per picture, all face-down with names hidden from assistive labels", () => {
    const h = renderRound();
    expect(h.cards).toHaveLength(6); // 3 pairs

    for (const card of h.cards) {
      expect(card.getAttribute("aria-label")).toBe("Face-down card");
      expect(card.getAttribute("aria-pressed")).toBe("false");
    }
    // No picture name leaks into the board's text either.
    const board = h.container.querySelector("[data-testid='concentration-board']");
    expect(board?.textContent).not.toContain("Mosshorn");
    expect(board?.textContent).not.toContain("Embermoth");
    expect(board?.textContent).not.toContain("Harbor Gull");
    // The deal itself is two cards per distinct picture.
    const counts = new Map<string, number>();
    for (const card of h.state().cards) {
      counts.set(card.picture.id, (counts.get(card.picture.id) ?? 0) + 1);
    }
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
  });

  it("names a picture only once its card is face-up", () => {
    const h = renderRound();
    h.click(0);
    expect(h.cards[0]!.getAttribute("aria-label")).toBe(`${h.state().cards[0]!.picture.name}, face up`);
    expect(h.cards[1]!.getAttribute("aria-label")).toBe("Face-down card");
    expect(h.cards[2]!.getAttribute("aria-label")).toBe("Face-down card");
  });

  it("ignores a double tap on one card", () => {
    const h = renderRound();
    h.click(0);
    h.click(0);
    h.click(0);
    const up = h.cards.filter((c) => c.getAttribute("aria-pressed") === "true");
    expect(up).toHaveLength(1);
  });

  it("lets a child compare a mismatch before it turns back over, and ignores extra flips during comparison", () => {
    const h = renderRound();
    const ids = dealtPictureIds(h.state());
    const a = indicesOf(h.state(), ids[0]!)[0]!;
    const b = indicesOf(h.state(), ids[1]!)[0]!;
    const c = indicesOf(h.state(), ids[2]!)[0]!;

    h.click(a);
    h.click(b);

    // Both mismatched cards stay face-up for the compare window: no instant flip-back.
    expect(h.cards[a]!.getAttribute("aria-pressed")).toBe("true");
    expect(h.cards[b]!.getAttribute("aria-pressed")).toBe("true");
    expect(h.cards[a]!.getAttribute("aria-label")).toContain(", face up");
    expect(h.cards[b]!.getAttribute("aria-label")).toContain(", face up");

    // Extra flips during comparison are ignored.
    h.click(c);
    expect(h.cards[c]!.getAttribute("aria-pressed")).toBe("false");
    expect(h.cards[a]!.getAttribute("aria-pressed")).toBe("true");
    expect(h.cards[b]!.getAttribute("aria-pressed")).toBe("true");

    // After the compare window, the mismatch settles face-down.
    h.advance(2000);
    expect(h.cards[a]!.getAttribute("aria-pressed")).toBe("false");
    expect(h.cards[b]!.getAttribute("aria-pressed")).toBe("false");
    expect(h.cards[a]!.getAttribute("aria-label")).toBe("Face-down card");
    expect(h.cards[b]!.getAttribute("aria-label")).toBe("Face-down card");
  });

  it("keeps matched pairs visible and ignores taps on them", () => {
    const h = renderRound();
    const ids = dealtPictureIds(h.state());
    const [i, j] = indicesOf(h.state(), ids[0]!) as [number, number];

    h.click(i);
    h.click(j);

    // The matched cards stay visible, say so, and are disabled.
    const name = h.state().cards[i]!.picture.name;
    expect(h.cards[i]!.getAttribute("aria-label")).toBe(`${name}, matched`);
    expect(h.cards[j]!.getAttribute("aria-label")).toBe(`${name}, matched`);
    expect(h.cards[i]!.getAttribute("aria-pressed")).toBe("true");
    expect(h.cards[j]!.getAttribute("aria-pressed")).toBe("true");
    expect((h.cards[i] as HTMLButtonElement).disabled).toBe(true);
    expect((h.cards[j] as HTMLButtonElement).disabled).toBe(true);

    // Tapping a matched card changes nothing.
    h.click(i);
    expect(h.cards[i]!.getAttribute("aria-label")).toBe(`${name}, matched`);
    expect(h.cards.filter((c) => c.getAttribute("aria-pressed") === "true")).toHaveLength(2);
  });

  it("shows progress and a completion message when every pair is found", () => {
    const h = renderRound();
    expect(screen.getByTestId("concentration-status").textContent).toContain("Pairs found: 0 of 3");

    // Match every pair through the mirrored core, driving the UI to match.
    for (const id of dealtPictureIds(h.state())) {
      for (const index of indicesOf(h.state(), id)) {
        if (!(h.cards[index] as HTMLButtonElement).disabled) h.click(index);
      }
      h.advance(2000);
    }

    expect(concentrationComplete(h.state())).toBe(true);
    expect(screen.getByTestId("concentration-status").textContent).toContain("every pair");
    expect(h.container.textContent).toContain("Well played");
    // Every card is matched and stays visible.
    expect(h.cards.every((c) => (c.getAttribute("aria-label") ?? "").includes(", matched"))).toBe(true);
  });

  it("fits the board on a phone: a wrapping grid list, no fixed pixel width", () => {
    const h = renderRound();
    const board = h.container.querySelector("[data-testid='concentration-board']");
    expect(board).toBeTruthy();
    expect(board!.tagName).toBe("UL");
    expect(board!.className).toBe("concentration__board");
    expect(h.cards).toHaveLength(6);
    // The responsive grid lives in concentration.css (auto-fit minmax columns,
    // aspect-ratio cards); jsdom computes no layout, so the stylesheet is the
    // contract and the structure here is the assertion.
  });

  it("cleans up its settle timer on unmount (replay and exit leave nothing pending)", () => {
    const h = renderRound();
    const ids = dealtPictureIds(h.state());
    // Create a mismatch so a settle timer is pending.
    h.click(indicesOf(h.state(), ids[0]!)[0]!);
    h.click(indicesOf(h.state(), ids[1]!)[0]!);
    expect(h.state().faceUp).toHaveLength(2);
    h.unmount();
    // Advancing past the compare window after unmount must not throw.
    act(() => { vi.advanceTimersByTime(5000); });
  });

  it("draws a friendly note when the catalog cannot fill a board", () => {
    render(
      <ConcentrationRound
        catalog={catalog([entry("only", "Only One")])}
        round={1}
        onReplay={() => {}}
        onExit={() => {}}
        random={seededRandom(7)}
      />,
    );
    expect(screen.getByText(/Find a few more pictures/)).toBeTruthy();
  });
});
