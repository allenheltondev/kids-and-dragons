// @vitest-environment jsdom
/**
 * Creature homes on screen (#813): offered only with enough pairs, the rule
 * pictured before play, a line for each match, and switching modes after a
 * partial round.
 */

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { ConcentrationGame, CONCENTRATION_COMPARE_MS } from "./ConcentrationGame";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const entry = (id: string, name: string, kind: CampGameEntry["kind"]): CampGameEntry => ({
  id, kind, name, art: `/art/${id}.png`, source: "household",
});
const whale = entry("creature.cloud_whale", "Cloud Whale", "creature");
const moss = entry("creature.mosshorn", "Mosshorn", "creature");
const otter = entry("creature.silver_otter", "Silver Otter", "creature");
const islands = entry("biome.sky_islands", "Sky Islands", "setting");
const mosshome = entry("location.mosshome", "MossHome", "setting");

function catalog(settings: CampGameEntry[]): CampGameCatalog {
  const creatures = [whale, moss, otter];
  return {
    heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
    creatures, characters: [], settings, friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures: creatures,
  };
}

const cards = (): HTMLElement[] =>
  within(document.querySelector(".concentration__board") as HTMLElement).getAllByRole("button");
const up = (): HTMLElement[] => cards().filter((card) => card.getAttribute("aria-pressed") === "true");
const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const zero = (): number => 0;

describe("Creature homes on screen (#813)", () => {
  it("keeps only the classic mode when there are not enough pairs", () => {
    render(<ConcentrationGame catalog={catalog([islands])} random={zero} />);
    expect(screen.queryByRole("group", { name: "Game mode" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Face-down card \d+$/ })).toHaveLength(6);
  });

  it("pictures the rule before play, then explains each match", () => {
    vi.useFakeTimers();
    const { container } = render(<ConcentrationGame catalog={catalog([islands, mosshome])} random={zero} />);
    fireEvent.click(button("Creature homes"));
    expect(screen.getByRole("img", { name: "A creature goes with its home" })).toBeTruthy();
    expect(screen.getByText(/Match each creature to its home/)).toBeTruthy();
    expect(container.querySelector(".concentration__board")).toBeNull();
    fireEvent.click(button("Start matching"));
    expect(cards()).toHaveLength(4);
    expect(container.innerHTML).not.toMatch(/Cloud Whale|Mosshorn|Sky Islands|MossHome/);

    // Try the first card against each other card until its home turns up.
    for (let other = 1; other < 4; other++) {
      fireEvent.click(cards()[0]!);
      fireEvent.click(cards()[other]!);
      if (screen.getByRole("status").textContent?.includes("1 of 2")) break;
      act(() => vi.advanceTimersByTime(CONCENTRATION_COMPARE_MS));
      expect(up()).toHaveLength(0);
    }
    expect(up()).toHaveLength(2);
    const reasons = within(screen.getByRole("list", { name: "Why they go together" })).getAllByRole("listitem");
    expect(reasons).toHaveLength(1);
    expect(reasons[0]!.textContent).toMatch(/Cloud whales swim|Mosshorns graze/);
  });

  it("deals afresh when switching modes after a partial round, leaving no timer behind", () => {
    vi.useFakeTimers();
    render(<ConcentrationGame catalog={catalog([islands, mosshome])} random={zero} />);
    fireEvent.click(cards()[0]!);
    fireEvent.click(button("Creature homes"));
    fireEvent.click(button("Start matching"));
    expect(up()).toHaveLength(0);
    fireEvent.click(cards()[0]!);
    fireEvent.click(cards()[1]!);
    fireEvent.click(button("Same pictures"));
    expect(vi.getTimerCount()).toBe(0);
    expect(up()).toHaveLength(0);
    expect(cards()).toHaveLength(6);
    // Back again: the rule first, then a board with nothing turned or matched.
    fireEvent.click(button("Creature homes"));
    fireEvent.click(button("Start matching"));
    expect(up()).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toBe("0 of 2 homes found.");
    expect(within(screen.getByRole("list", { name: "Why they go together" })).queryAllByRole("listitem")).toHaveLength(0);
  });
});
