// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { JournalResponse } from "@kad/shared";
import { CampGames } from "./CampGames";

vi.mock("./content", () => ({ loadFieldGuide: () => Promise.reject(new Error("none")) }));

afterEach(cleanup);
const journal = { heroes: [], camp: null, fieldGuide: {} } as unknown as JournalResponse;

describe("CampGames", () => {
  it("opens the picker from a named Games button and returns to camp", () => {
    render(<CampGames journal={journal} heroId="h1" crewId={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    const cards = screen.getAllByRole("button").filter((b) => b.classList.contains("camp-games__card"));
    expect(cards).toHaveLength(4);
    for (const card of cards) expect(card.getAttribute("aria-label")).toMatch(/\S/);
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(screen.getByRole("button", { name: "Games" })).toBeTruthy();
  });
  it("returns to the picker's camp when the crew changes", () => {
    const { rerender } = render(<CampGames journal={journal} heroId="h1" crewId="a" />);
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    rerender(<CampGames journal={journal} heroId="h1" crewId="b" />);
    expect(screen.getByRole("heading", { name: "Games" })).toBeTruthy();
  });
});
