// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { ConcentrationRound } from "./concentration-round";

const e = (id: string): CampGameEntry => ({ id, kind: "creature", name: `Name${id}`, art: null, source: "household" });
const cat = (n: number): CampGameCatalog => {
  const pictures = Array.from({ length: n }, (_, i) => e(String(i)));
  return { heroId: null, crewId: null, crewName: null, creatures: pictures, characters: [], settings: [], friends: [], buddy: null,
    campPieces: [], visibleCampPieces: [], items: [], pictures };
};
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("ConcentrationRound (#812)", () => {
  it("deals a small board with hidden names and positions", () => {
    render(<ConcentrationRound catalog={cat(3)} round={1} />);
    const cards = screen.getAllByRole("button", { name: /^Card \d+, face down$/ });
    expect(cards).toHaveLength(6);
    expect(document.body.innerHTML).not.toContain("Name0");
    expect(screen.queryByRole("group", { name: "Board size" })).toBeNull();
  });
  it("offers larger boards only when pictures allow", () => {
    render(<ConcentrationRound catalog={cat(6)} round={1} />);
    expect(screen.getByRole("button", { name: "6 pairs" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "8 pairs" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "6 pairs" }));
    expect(screen.getAllByRole("button", { name: /face down$/ })).toHaveLength(12);
  });
  const label = (n: number) => screen.getByRole("button", { name: new RegExp(`^Card ${String(n)},`) });
  const upCount = () => screen.queryAllByRole("button", { name: /^Card \d+, Name/ }).length;
  /** Flip cards one at a time until two unmatched cards are up that differ. */
  function makeMismatch(): void {
    const names = new Map<number, string>();
    fireEvent.click(label(1)); names.set(1, label(1).getAttribute("aria-label")!.split(", ")[1]!);
    for (let n = 2; n <= 6; n++) {
      fireEvent.click(label(n));
      if (screen.queryByRole("button", { name: "Turn them back over" })) return;
      // It matched card 1: start over from a fresh pair.
      const down = screen.getAllByRole("button", { name: /face down$/ });
      fireEvent.click(down[0]!);
      for (const d of screen.getAllByRole("button", { name: /face down$/ })) {
        fireEvent.click(d);
        if (screen.queryByRole("button", { name: "Turn them back over" })) return;
      }
    }
  }
  it("holds a mismatch, ignores extra flips, then turns it back on the timer", () => {
    vi.useFakeTimers();
    render(<ConcentrationRound catalog={cat(3)} round={1} />);
    makeMismatch();
    const compared = screen.getAllByRole("button", { name: /^Card \d+, Name/ });
    const before = compared.length;
    const down = screen.getAllByRole("button", { name: /face down$/ });
    fireEvent.click(down[0]!); // extra flip during comparison is ignored
    expect(upCount()).toBe(before);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.queryByRole("button", { name: "Turn them back over" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /face down$/ }).length).toBeGreaterThan(before - 1);
  });
  it("turns a mismatch back with the button, and clears the timer on unmount", () => {
    vi.useFakeTimers();
    const { unmount } = render(<ConcentrationRound catalog={cat(3)} round={1} />);
    makeMismatch();
    const matchedUp = upCount() - 2;
    fireEvent.click(screen.getByRole("button", { name: "Turn them back over" }));
    expect(upCount()).toBe(matchedUp);
    makeMismatch();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("finishes a round by matching every pair", () => {
    render(<ConcentrationRound catalog={cat(3)} round={1} />);
    const known = new Map<number, string>(); // position -> name, learned from labels when turned up
    const learn = (): void => {
      for (const b of screen.queryAllByRole("button", { name: /^Card \d+, Name/ })) {
        const m = /^Card (\d+), (.*)$/.exec(b.getAttribute("aria-label")!)!;
        known.set(Number(m[1]), m[2]!);
      }
    };
    const click = (n: number): void => { fireEvent.click(label(n)); learn(); };
    for (let guard = 0; guard < 20 && !screen.queryByRole("status"); guard++) {
      const settle = screen.queryByRole("button", { name: "Turn them back over" });
      if (settle) fireEvent.click(settle);
      const down = screen.getAllByRole("button", { name: /face down$/ })
        .map((b) => Number(/^Card (\d+)/.exec(b.getAttribute("aria-label")!)![1]));
      const a = down.find((n) => !known.has(n)) ?? down[0]!;
      click(a);
      const twin = down.find((n) => n !== a && known.get(n) === known.get(a))
        ?? down.find((n) => n !== a && !known.has(n)) ?? down.find((n) => n !== a)!;
      click(twin);
    }
    expect(screen.getByRole("status").textContent).toMatch(/matched them all/);
  });
});
