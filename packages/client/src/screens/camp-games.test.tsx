// @vitest-environment jsdom
/**
 * The Camp Games panel (#803): the Games entry in Camp with its accessible
 * name, the picker's four illustrated choices, a game that cannot start
 * staying in the picker with its kid-friendly message, start → replay → back
 * → exit navigation, a crew change mid-round returning to the picker, and the
 * narrow-phone layout rules in the panel's CSS (one column, wrapping
 * controls). Camp editing below the panel is CampPane's own test's concern;
 * nothing here touches it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { JournalResponse } from "@kad/shared";
import type { GameAvailabilityCatalog } from "../games/game-picker";
import CampGames from "./CampGames";

afterEach(cleanup);

const journal = {} as JournalResponse;

const entry = (id: string, name: string, art: string | null = `/art/${id}.webp`) => ({ id, name, art });

/** A catalog with everything every game needs. */
const richCatalog: GameAvailabilityCatalog = {
  creatures: [entry("creature.mosshorn", "Mosshorn"), entry("creature.emberkit", "Emberkit")],
  settings: [entry("place.ashspan", "Ashspan Bridge")],
  friends: [entry("pip", "Pip")],
  campPieces: [entry("shop_striped_awning", "Striped awning")],
  pictures: [entry("a", "A", "/one.webp"), entry("b", "B", "/two.webp"), entry("c", "C", "/three.webp")],
  buddy: entry("pip", "Pip"),
};

/** Every game finished, so the shell's start/replay/exit can be driven. */
const allFinished = { finished: ["hide-and-seek", "who-am-i", "whats-missing", "concentration"] };

function open(journalProps: { catalog?: GameAvailabilityCatalog; options?: object; crewId?: string | null } = {}) {
  return render(
    <CampGames
      journal={journal}
      heroId="hero-a"
      crewId={journalProps.crewId ?? "crew-1"}
      catalog={journalProps.catalog ?? richCatalog}
      options={journalProps.options ?? allFinished}
    />,
  );
}

describe("the Games entry in Camp (#803)", () => {
  it("opens the picker from a button with an accessible name", () => {
    open();
    const entry2 = screen.getByRole("button", { name: "Open camp games" });
    expect(entry2).toBeTruthy();
    fireEvent.click(entry2);
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
  });

  it("shows no Games entry when no game is visible (unfinished, in production)", () => {
    const { container } = render(
      <CampGames
        journal={journal}
        heroId="hero-a"
        crewId="crew-1"
        catalog={richCatalog}
        options={{ finished: [], production: true }}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});

describe("the picker (#803)", () => {
  it("lists the four illustrated choices, each a button with an accessible name", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Open camp games" }));
    for (const name of ["Play Hide-and-seek", "Play Who am I?", "Play What's missing?", "Play Concentration"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    // Each choice carries its painting.
    const arts = document.querySelectorAll(".camp-games__art");
    expect(arts.length).toBe(4);
  });

  it("keeps an unavailable game in the picker with its kid-friendly message", () => {
    open({ options: { finished: ["hide-and-seek"] } });
    fireEvent.click(screen.getByRole("button", { name: "Open camp games" }));
    // Who am I? is unfinished here: shown with a kind word, not startable.
    const unavailable = screen.getByRole("button", { name: /^Who am I\?:/ });
    fireEvent.click(unavailable);
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
    expect(screen.getByTestId("camp-games-message").textContent).toContain("still being built");
  });

  it("explains missing discoveries in kid-friendly words", () => {
    open({ catalog: { creatures: [], settings: [], friends: [], campPieces: [] }, options: allFinished });
    fireEvent.click(screen.getByRole("button", { name: "Open camp games" }));
    const unavailable = screen.getByRole("button", { name: /^Hide-and-seek:/ });
    expect(unavailable.textContent).toContain("Go adventuring");
    fireEvent.click(unavailable);
    expect(screen.getByTestId("camp-games-message").textContent).toContain("Go adventuring");
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
  });
});

describe("the shell's navigation (#803)", () => {
  it("starts a game, replays it, and walks back to the same camp", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Open camp games" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Hide-and-seek" }));
    expect(screen.getByTestId("camp-games-playing")).toBeTruthy();
    expect(screen.getByTestId("camp-games-round").textContent).toBe("Round 1");

    // Play again begins the next round.
    fireEvent.click(screen.getByRole("button", { name: "Play Hide-and-seek again" }));
    expect(screen.getByTestId("camp-games-round").textContent).toBe("Round 2");

    // Back returns to the picker, then to Camp with its Games entry.
    fireEvent.click(screen.getByRole("button", { name: "Back to the game picker" }));
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(screen.getByRole("button", { name: "Open camp games" })).toBeTruthy();
  });

  it("exits a game straight back to Camp", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Open camp games" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Hide-and-seek" }));
    fireEvent.click(screen.getByRole("button", { name: "Exit games to camp" }));
    expect(screen.getByRole("button", { name: "Open camp games" })).toBeTruthy();
    expect(screen.queryByTestId("camp-games-playing")).toBeNull();
  });

  it("returns a mid-round crew change to the picker with the new context", () => {
    const view = open();
    fireEvent.click(screen.getByRole("button", { name: "Open camp games" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Hide-and-seek" }));
    expect(screen.getByTestId("camp-games-playing")).toBeTruthy();

    // The book's crew changes under the open game.
    view.rerender(
      <CampGames journal={journal} heroId="hero-a" crewId="crew-2" catalog={richCatalog} options={allFinished} />,
    );
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
    expect(screen.queryByTestId("camp-games-playing")).toBeNull();
  });
});

describe("narrow phone layouts and accessible names (#803)", () => {
  it("stacks the choices in one column and wraps the controls on a narrow phone", () => {
    const css = readFileSync(join(import.meta.dirname, "CampGames.css"), "utf8");
    // A narrow-width media query exists, and inside it the list is one column.
    expect(css).toMatch(/@media \(max-width: [^)]+\)/);
    const narrow = css.slice(css.indexOf("@media"));
    expect(narrow).toMatch(/grid-template-columns:\s*1fr/);
    expect(narrow).toMatch(/flex-direction:\s*column/);
    // Outside it, the list only adds columns when they fit and controls wrap.
    expect(css).toMatch(/grid-template-columns:\s*repeat\(auto-fit, minmax\(min\(100%/);
    expect(css).toMatch(/\.camp-games__controls\s*\{[^}]*flex-wrap:\s*wrap/s);
  });

  it("names every control accessibly", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Open camp games" }));
    // Picker: each game and the way back.
    expect(screen.getByRole("button", { name: "Play Hide-and-seek" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to camp" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Play Hide-and-seek" }));
    // Playing: replay, back and exit, each named.
    expect(screen.getByRole("button", { name: "Play Hide-and-seek again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to the game picker" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Exit games to camp" })).toBeTruthy();
  });
});
