// @vitest-environment jsdom
/**
 * The Camp Games shell (#803) with a sample game, so the picker and shared
 * round controls can land before any real game does: four illustrated
 * choices, unfinished games hidden in production, kid-friendly reasons
 * naming nothing undiscovered, back navigation, repeated starts, changing
 * crews and cleanup of pending round actions.
 */

import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { runBackStep } from "../store/back-steps";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { CAMP_GAMES, CampGames, visibleCampGames, type CampGameDefinition } from "./camp-games-shell";

afterEach(cleanup);

/** Open Games from Camp, as a child does, before the picker shows. */
function openGames(): void {
  fireEvent.click(screen.getByRole("button", { name: "Open games" }));
}

const entry = (id: string, name: string): CampGameEntry => ({
  id, kind: "creature", name, art: `/assets/${id}.webp`, source: "household",
});

function catalog(pictures: CampGameEntry[] = [entry("a", "Alpha"), entry("b", "Beta"), entry("c", "Gamma")]): CampGameCatalog {
  return {
    heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
    creatures: pictures, characters: [], settings: [], friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures,
  };
}

/** A sample game whose round schedules a pending action, cleaned up on unmount. */
function sampleGame(cleaned: () => void): CampGameDefinition {
  return {
    id: "sample",
    title: "Sample Game",
    blurb: "A sample round for the shell.",
    finished: true,
    availability: (cat) =>
      cat.pictures.length >= 3
        ? { available: true }
        : { available: false, reason: "Find a few more pictures on your adventures, then come back and play." },
    render: ({ catalog: cat, round }) => {
      function Round() {
        useEffect(() => {
          const timer = setTimeout(() => undefined, 60_000);
          return () => { clearTimeout(timer); cleaned(); };
        }, []);
        return <p>{`Sample round ${round} with ${cat.pictures.length} pictures`}</p>;
      }
      return <Round />;
    },
  };
}

describe("CampGames shell (#803)", () => {
  it("offers the four games as illustrated choices outside production", () => {
    const { container } = render(<CampGames catalog={catalog()} production={false} />);
    openGames();
    for (const title of ["Hide and Seek", "Who Am I?", "What's Missing?", "Creature Concentration"]) {
      expect(screen.getByRole("button", { name: new RegExp(title.replace(/[?]/g, "\\?")) })).toBeTruthy();
    }
    // Illustrated from discovered pictures only.
    const imgs = [...container.querySelectorAll("img")].map((img) => img.getAttribute("src"));
    expect(imgs.length).toBeGreaterThan(0);
    expect(imgs.every((src) => ["/assets/a.webp", "/assets/b.webp", "/assets/c.webp"].includes(src ?? ""))).toBe(true);
    // Hide and Seek is finished (#806); the other three are still being made.
    expect(screen.getAllByText("This game is still being made.")).toHaveLength(3);
  });

  it("hides unfinished games in production", () => {
    // Hide and Seek is finished (#806); the other three are hidden in production.
    expect(visibleCampGames(CAMP_GAMES, true).map((game) => game.id)).toEqual(["hide-and-seek"]);
    const { container } = render(<CampGames catalog={catalog()} games={CAMP_GAMES.filter((game) => !game.finished)} production />);
    expect(container.firstChild).toBeNull();
    const cleaned = vi.fn();
    render(<CampGames catalog={catalog()} games={[sampleGame(cleaned), ...CAMP_GAMES]} production />);
    openGames();
    expect(screen.getByRole("button", { name: "Play Sample Game" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Hide and Seek/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Who Am I/ })).toBeNull();
  });

  it("starts a real Hide and Seek round from the picker, with the buddy and a visited place", () => {
    const buddy = { id: "bun", name: "Bun", art: "/assets/cast/bun.webp", kind: "friend", source: "crew" } as CampGameEntry;
    const place = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/assets/biomes/enchanted_woods/portrait.webp", kind: "setting", source: "household" } as CampGameEntry;
    const withBuddy: CampGameCatalog = { ...catalog(), friends: [buddy], buddy, settings: [place] };
    render(<CampGames catalog={withBuddy} production />);
    openGames();
    fireEvent.click(screen.getByRole("button", { name: "Play Hide and Seek" }));
    expect(screen.getByTestId("camp-games-round")).toBeTruthy();
    expect(screen.getByTestId("hide-seek-round")).toBeTruthy();
    expect(screen.getByText("Bun")).toBeTruthy();
  });

  it("Hide and Seek says what it needs when there is no buddy yet", () => {
    render(<CampGames catalog={catalog()} production />);
    openGames();
    const button = screen.getByRole("button", { name: /Hide and Seek:/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/Your buddy needs a familiar place to hide/)).toBeTruthy();
  });

  it("explains missing discoveries and downloads in kid-friendly words, naming nothing undiscovered", () => {
    render(<CampGames catalog={catalog([])} games={[sampleGame(vi.fn())]} downloadsMissing />);
    openGames();
    const button = screen.getByRole("button", { name: /Sample Game/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/Find a few more pictures on your adventures/)).toBeTruthy();
    expect(screen.getByText(/Some pictures are still on their way/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Secretwyrm");
  });

  it("starts, replays, exits and restarts a sample round, cleaning up pending actions each time", () => {
    const cleaned = vi.fn();
    render(<CampGames catalog={catalog()} games={[sampleGame(cleaned)]} />);
    openGames();
    fireEvent.click(screen.getByRole("button", { name: "Play Sample Game" }));
    expect(screen.getByText(/Sample round \d+ with 3 pictures/)).toBeTruthy();
    expect(cleaned).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(cleaned).toHaveBeenCalledTimes(1); // replay unmounts the old round
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(cleaned).toHaveBeenCalledTimes(2); // leaving cleans up too
    expect(screen.getByRole("button", { name: "Play Sample Game" })).toBeTruthy();
    // Repeated starts work and deal a fresh round.
    fireEvent.click(screen.getByRole("button", { name: "Play Sample Game" }));
    expect(screen.getByText(/Sample round \d+ with 3 pictures/)).toBeTruthy();
  });

  it("the book's back step leaves the round for the picker", () => {
    const cleaned = vi.fn();
    render(<CampGames catalog={catalog()} games={[sampleGame(cleaned)]} />);
    openGames();
    fireEvent.click(screen.getByRole("button", { name: "Play Sample Game" }));
    expect(screen.getByTestId("camp-games-round")).toBeTruthy();
    act(() => { expect(runBackStep()).toBe(true); });
    expect(screen.queryByTestId("camp-games-round")).toBeNull();
    expect(screen.getByRole("button", { name: "Play Sample Game" })).toBeTruthy();
    expect(cleaned).toHaveBeenCalledTimes(1);
  });

  it("changing crew remounts the shell: the old round and its pending actions are gone", () => {
    const cleaned = vi.fn();
    const games = [sampleGame(cleaned)];
    // CampPane keys the camp (and so the shell) by hero and crew.
    const { rerender } = render(<CampGames key="hero-a:" catalog={catalog()} games={games} />);
    openGames();
    fireEvent.click(screen.getByRole("button", { name: "Play Sample Game" }));
    expect(screen.getByTestId("camp-games-round")).toBeTruthy();
    rerender(
      <CampGames
        key="hero-a:crew_b"
        catalog={{ ...catalog([entry("d", "Delta")]), crewId: "crew_b", crewName: "The Badger Crew" }}
        games={games}
      />,
    );
    expect(screen.queryByTestId("camp-games-round")).toBeNull();
    expect(cleaned).toHaveBeenCalledTimes(1);
    openGames();
    // The new crew's catalog governs availability: one picture is too few.
    expect((screen.getByRole("button", { name: /Sample Game/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("loads nothing until Games is opened", () => {
    const onOpen = vi.fn();
    render(<CampGames catalog={catalog()} games={[sampleGame(vi.fn())]} onOpen={onOpen} />);
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Play Sample Game" })).toBeNull();
    openGames();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Play Sample Game" })).toBeTruthy();
  });
});
