// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach } from "vitest";
import { CampGames } from "./CampGames";

afterEach(cleanup);
const e = (id: string) => ({ id, name: id, art: `/a/${id}.png` });
const catalog = { creatures: [e("c1"), e("c2")], settings: [e("s")], friends: [e("f")], campPieces: [e("p")], pictures: [], buddy: null };
const options = { finished: { "who-am-i": true } };
const ctx = { heroId: "h", crewId: "a" };

describe("CampGames", () => {
  it("opens the four choices with accessible names, starts a sample game and goes back", () => {
    const onCleanup = vi.fn();
    const renderGame = vi.fn(({ addPending, round }) => (
      <button type="button" onClick={() => addPending("flip")}>{`Sample round ${round}`}</button>
    ));
    render(<CampGames catalog={catalog} context={ctx} options={options} renderGame={renderGame} onCleanup={onCleanup} />);
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Play Who Am I?" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Hide and Seek\. / }));
    expect(screen.getByTestId("camp-games-message").textContent).toMatch(/still being made/);

    fireEvent.click(screen.getByRole("button", { name: "Play Who Am I?" }));
    fireEvent.click(screen.getByRole("button", { name: "Sample round 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(onCleanup).toHaveBeenCalledWith(["flip"]);
    expect(screen.getByRole("button", { name: "Sample round 2" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Back to games" }));
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(screen.getByRole("button", { name: "Games" })).toBeTruthy();
  });

  it("returns to the picker and cancels pending actions when the crew changes mid-round", () => {
    const onCleanup = vi.fn();
    const renderGame = ({ addPending }: { addPending: (id: string) => void }) => (
      <button type="button" onClick={() => addPending("t")}>Tap</button>
    );
    const { rerender } = render(<CampGames catalog={catalog} context={ctx} options={options} renderGame={renderGame} onCleanup={onCleanup} />);
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Who Am I?" }));
    fireEvent.click(screen.getByRole("button", { name: "Tap" }));
    act(() => rerender(<CampGames catalog={catalog} context={{ heroId: "h", crewId: "b" }} options={options} renderGame={renderGame} onCleanup={onCleanup} />));
    expect(onCleanup).toHaveBeenCalledWith(["t"]);
    expect(screen.getByTestId("camp-games-picker")).toBeTruthy();
  });

  it("shows no Games button when nothing is finished in production", () => {
    render(<CampGames catalog={catalog} context={ctx} options={{ finished: {}, production: true }} />);
    expect(screen.queryByRole("button", { name: "Games" })).toBeNull();
  });
});
