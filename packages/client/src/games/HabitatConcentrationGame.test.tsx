// @vitest-environment jsdom
/**
 * Habitat mode's screen (#813): offered only when the finds make a fair
 * board, the rule shown before play, a reason for each match, and a clean
 * board after switching modes part way through a round.
 */

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { ConcentrationGame, CONCENTRATION_COMPARE_MS } from "./ConcentrationGame";
import { CampGames } from "./camp-games-shell";
import { dealHabitatConcentration } from "./habitat-concentration";
import { habitatRelationships } from "./habitat-relationships";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const entry = (id: string, kind: "creature" | "setting", name: string): CampGameEntry => ({
  id,
  kind,
  name,
  art: `/art/${id}.png`,
  source: "household",
});

function catalog(settingIds: string[]): CampGameCatalog {
  const creatures = [
    entry("creature.cloud_whale", "creature", "Cloud Whale"),
    entry("creature.reefglider", "creature", "Reefglider"),
    entry("creature.legend_dragon", "creature", "Legend Dragon"),
  ];
  const settings = [
    entry("biome.sky_islands", "setting", "Sky Islands"),
    entry("biome.mermaid_cove", "setting", "Mermaid Cove"),
  ].filter((s) => settingIds.includes(s.id));
  return {
    heroId: "hero-a", crewId: null, crewName: null,
    creatures, characters: [], settings, friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures: creatures,
  };
}
const BOTH = ["biome.sky_islands", "biome.mermaid_cove"];
const zero = (): number => 0;
const faceDown = () => screen.queryAllByRole("button", { name: /^Face-down card \d+$/ });
const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const cards = () =>
  [...document.querySelectorAll<HTMLButtonElement>(".concentration__card")];

/** Where a picture lies in the habitat board the zero shuffle deals. */
function placeOf(pictureId: string): number {
  const deal = dealHabitatConcentration(habitatRelationships(catalog(BOTH)), { random: zero });
  if (!deal.ok) throw new Error("expected a deal");
  return deal.state.cards.findIndex((card) => card.picture.id === pictureId);
}

describe("habitat mode (#813)", () => {
  it("keeps classic play, with no mode choice, when the finds lack pairs", () => {
    render(<ConcentrationGame catalog={catalog(["biome.sky_islands"])} random={zero} />);
    expect(screen.queryByRole("button", { name: "Creature homes" })).toBeNull();
    expect(faceDown()).toHaveLength(6);
  });

  it("shows the rule as a picture before any card, naming no creature", () => {
    const { container } = render(<ConcentrationGame catalog={catalog(BOTH)} random={zero} />);
    tap("Creature homes");
    expect(screen.getByText(/Match each creature to its home/)).toBeTruthy();
    expect(container.querySelector(".concentration__example")?.textContent).toMatch(/Creature.*Home/);
    expect(cards()).toHaveLength(0);
    expect(container.innerHTML).not.toMatch(/Cloud Whale|Sky Islands|Reefglider/);
    tap("Let's play");
    expect(faceDown()).toHaveLength(4);
  });

  it("explains each match once it is made", () => {
    render(<ConcentrationGame catalog={catalog(BOTH)} random={zero} />);
    tap("Creature homes");
    tap("Let's play");
    const why = screen.getByRole("list", { name: "Why they match" });
    fireEvent.click(cards()[placeOf("creature.cloud_whale")]!);
    expect(within(why).queryAllByRole("listitem")).toHaveLength(0);
    fireEvent.click(cards()[placeOf("biome.sky_islands")]!);
    expect(within(why).getByRole("listitem").textContent).toBe(
      "Cloud whales swim the same high winds that carry the Sky Islands.",
    );
    expect(screen.getByRole("button", { name: "Sky Islands, home, matched" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("1 of 2 homes found.");
  });

  it("deals afresh after switching modes part way through a round", () => {
    vi.useFakeTimers();
    render(<ConcentrationGame catalog={catalog(BOTH)} random={zero} />);
    // Classic: leave a card up.
    fireEvent.click(cards()[0]!);
    tap("Creature homes");
    tap("Let's play");
    expect(faceDown()).toHaveLength(4);
    // Habitat: leave a mismatch waiting to settle.
    fireEvent.click(cards()[placeOf("creature.cloud_whale")]!);
    fireEvent.click(cards()[placeOf("biome.mermaid_cove")]!);
    expect(screen.getByRole("status").textContent).toMatch(/don't go together/);
    tap("Matching pictures");
    expect(vi.getTimerCount()).toBe(0);
    expect(faceDown()).toHaveLength(6);
    expect(screen.getByRole("status").textContent).toBe("0 of 3 pairs found.");
    tap("Creature homes");
    tap("Let's play");
    expect(faceDown()).toHaveLength(4);
  });

  it("stays in the chosen mode when the shell plays again", () => {
    render(<CampGames catalog={catalog(BOTH)} />);
    tap("Open games");
    tap("Play Creature Concentration");
    tap("Creature homes");
    tap("Play again");
    expect(screen.getByRole("button", { name: "Creature homes" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Let's play" })).toBeTruthy();
  });
});
