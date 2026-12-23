// @vitest-environment jsdom
/**
 * The Camp Games picker as rendered (#803): the Games entry, the four
 * illustrated choices with accessible button names, and back navigation
 * returning to the same book context. A sample finished game (hide-and-seek)
 * stands in for a real one.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CampGames } from "./CampGames";
import type { GameAvailabilityCatalog } from "./game-picker";

afterEach(() => {
  cleanup();
});

const entry = (id: string, art = `/assets/${id}.png`) => ({ id, name: id, art });

const catalog: GameAvailabilityCatalog = {
  creatures: [entry("creature.a"), entry("creature.b")],
  settings: [entry("place.a")],
  friends: [entry("friend.a")],
  campPieces: [entry("piece.a")],
  pictures: [entry("creature.a"), entry("creature.b"), entry("friend.a")],
  buddy: entry("friend.a"),
};

const context = { heroId: "hero-a", crewId: "crew-1" };

function renderGames(overrides: { catalog?: GameAvailabilityCatalog; options?: object; context?: object } = {}) {
  return render(
    <CampGames
      catalog={overrides.catalog ?? catalog}
      context={{ ...context, ...(overrides.context ?? {}) }}
      options={{ finished: ["hide-and-seek"], ...(overrides.options ?? {}) }}
    />,
  );
}

describe("CampGames picker (#803)", () => {
  it("offers a Games entry in camp and opens the picker with four illustrated choices", () => {
    renderGames();
    const open = screen.getByRole("button", { name: "Choose a camp game" });
    fireEvent.click(open);
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
    // Four choices, each with its picture and title.
    for (const title of ["Hide and Seek", "Who Am I?", "What's Missing?", "Concentration"]) {
      expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    }
    expect(document.querySelectorAll(".camp-games__game img").length).toBe(4);
  });

  it("names its buttons for a screen reader and explains unavailable games in kid words", () => {
    renderGames();
    fireEvent.click(screen.getByRole("button", { name: "Choose a camp game" }));
    // The sample finished game is ready; the others say why not, in words.
    const play = screen.getByRole("button", { name: "Play Hide and Seek" });
    expect(play).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play Who Am I?" })).toBeNull();
    // Each unfinished game says why, in words a kid understands.
    expect(screen.getAllByText(/still being built/i).length).toBe(3);
    // Back returns to the camp entry, same book context.
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(screen.getByRole("button", { name: "Choose a camp game" })).toBeTruthy();
  });

  it("plays the sample game and walks back out through the picker to camp", () => {
    renderGames();
    fireEvent.click(screen.getByRole("button", { name: "Choose a camp game" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Hide and Seek" }));
    expect(screen.getByTestId("camp-games-playing")).toBeTruthy();
    expect(screen.getByText("Round 1")).toBeTruthy();
    // Repeated play again counts rounds; back walks playing→picker→camp.
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.getByText("Round 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to games" }));
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(screen.getByRole("button", { name: "Choose a camp game" })).toBeTruthy();
  });

  it("hides the Games entry when production lists no finished game", () => {
    const { container } = render(
      <CampGames catalog={catalog} context={context} options={{ finished: [], production: true }} />,
    );
    expect(container.querySelector("[data-testid='camp-games']")).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose a camp game" })).toBeNull();
  });

  it("follows a changed crew back to the picker with the new context", () => {
    const { rerender } = render(
      <CampGames catalog={catalog} context={context} options={{ finished: ["hide-and-seek"] }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose a camp game" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Hide and Seek" }));
    expect(screen.getByTestId("camp-games-playing")).toBeTruthy();
    // The crew changed mid-round: the shell returns to the picker.
    rerender(<CampGames catalog={catalog} context={{ heroId: "hero-a", crewId: "crew-2" }} options={{ finished: ["hide-and-seek"] }} />);
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
  });
});
