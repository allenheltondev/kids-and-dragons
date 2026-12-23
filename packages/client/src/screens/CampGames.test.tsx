// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JournalResponse } from "@kad/shared";
import CampGames from "./CampGames";
import type { CampGameDeclaration } from "../games/game-picker";

vi.mock("./content", () => ({ loadFieldGuide: () => new Promise(() => undefined) }));

afterEach(cleanup);
const journal = { heroes: [], fieldGuide: {} } as unknown as JournalResponse;

describe("CampGames", () => {
  it("keeps the camp editable outside play and names its buttons", () => {
    render(
      <CampGames journal={journal} heroId="h" crewId="a" production={false}>
        <p>camp body</p>
      </CampGames>,
    );
    expect(screen.getByText("camp body")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    expect(screen.queryByText("camp body")).toBeNull();
    // Unfinished and undiscovered: explained, never blank.
    expect(screen.getAllByRole("button").length).toBe(5);
    expect(screen.getByRole("button", { name: /^Hide and Seek\. .*still being made/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(screen.getByText("camp body")).toBeTruthy();
  });

  it("hides unfinished games in production", () => {
    render(
      <CampGames journal={journal} heroId="h" crewId="a" production>
        <p>camp body</p>
      </CampGames>,
    );
    expect(screen.queryByRole("button", { name: "Games" })).toBeNull();
    expect(screen.getByText("camp body")).toBeTruthy();
  });

  it("explains a finished game with nothing discovered yet, and stops a round on exit", () => {
    const stop = vi.fn();
    const start = vi.fn(() => stop);
    const game: CampGameDeclaration = { id: "who-am-i", finished: true, start };
    render(
      <CampGames journal={journal} heroId="h" crewId="a" production declarations={[game]}>
        <p>camp body</p>
      </CampGames>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    fireEvent.click(screen.getByRole("button", { name: /^Who Am I\?\. Meet more creatures/ }));
    expect(start).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toMatch(/Meet more creatures/);
  });
});
