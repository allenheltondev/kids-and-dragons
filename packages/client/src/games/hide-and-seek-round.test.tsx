// @vitest-environment jsdom
/**
 * The Hide and Seek round on screen (#806): a miss, both hints, a find, replay
 * and exit, with reduced motion and sound off, and the round reached from the
 * Camp Games shell. The spot is whichever one the round deals; the tests find
 * the friend's figure on screen and tap there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setAudioProbe, type AudioProbe } from "../audio/cue";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { CAMP_GAMES, CampGames } from "./camp-games-shell";
import { HideAndSeekRound } from "./hide-and-seek-round";

const SCENE = { width: 400, height: 300 };
const bun: CampGameEntry = { id: "bun", kind: "friend", name: "Bun", art: "/bun.png", source: "crew", isBuddy: true };
const woods: CampGameEntry = { id: "biome.enchanted_woods", kind: "setting", name: "Enchanted Woods", art: "/w.png", source: "household" };

function catalog(): CampGameCatalog {
  return {
    heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
    creatures: [], characters: [], settings: [woods], friends: [bun], buddy: bun,
    campPieces: [], visibleCampPieces: [], items: [], pictures: [bun],
  };
}

const rect = (): DOMRect => ({ left: 0, top: 0, width: SCENE.width, height: SCENE.height, right: SCENE.width, bottom: SCENE.height, x: 0, y: 0, toJSON() { return {}; } }) as DOMRect;

/** The friend's peeking figure, as the screen drew it: its centre is the spot. */
function peekCentre(): { x: number; y: number } {
  const peek = screen.getByTestId("hide-seek-peek") as HTMLImageElement;
  const left = parseFloat(peek.style.left), top = parseFloat(peek.style.top);
  return { x: left + parseFloat(peek.style.width) / 2, y: top + parseFloat(peek.style.height) / 2 };
}

/** A tap on the screen at a viewport point (the scene is the viewport). */
function tapAt(point: { x: number; y: number }): void {
  fireEvent.click(screen.getByTestId("hide-seek-scene"), { clientX: point.x, clientY: point.y, detail: 1 });
}

/** A tap well away from the woods' spots: a miss. */
const MISS = { x: SCENE.width - 2, y: 2 };

function feedback(): string {
  return screen.getByTestId("hide-seek-feedback").textContent ?? "";
}

/** The label of the spot, as revealed by hint 2 (the ring is only drawn then). */
function revealLabel(): string {
  fireEvent.click(screen.getByRole("button", { name: "Give me a hint" }));
  fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
  return feedback().replace(/^.* is hiding behind | Tap there!$/g, "");
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(rect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setAudioProbe(null);
  document.documentElement.removeAttribute("data-motion");
});

describe("Hide and Seek round (#806)", () => {
  it("shows whom to find and the painting, and gives away no spot before a hint", () => {
    const { container } = render(<HideAndSeekRound catalog={catalog()} />);
    expect(screen.getByText("Find Bun!")).toBeTruthy();
    expect(feedback()).toContain("Where is Bun?");
    expect(container.querySelector(".hide-seek__painting")).not.toBeNull();
    expect(screen.getByTestId("hide-seek-peek").getAttribute("src")).toBe("/bun.png");
    expect(screen.queryByTestId("hide-seek-ring")).toBeNull();
    expect(screen.queryByTestId("hide-seek-area")).toBeNull();
    expect(container.textContent).not.toMatch(/hollow tree|mushroom ring|fern bank/);
  });

  it("a miss gives gentle feedback and the round goes on", () => {
    render(<HideAndSeekRound catalog={catalog()} />);
    const before = feedback();
    tapAt(MISS);
    expect(feedback()).not.toBe(before);
    expect(feedback()).not.toMatch(/found|hiding behind/);
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("searching");
    expect((screen.getByRole("button", { name: "Give me a hint" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("hint 1 narrows to the area, hint 2 points at the hiding place, and there are no more after that", () => {
    render(<HideAndSeekRound catalog={catalog()} />);
    fireEvent.click(screen.getByRole("button", { name: "Give me a hint" }));
    expect(screen.getByTestId("hide-seek-area")).toBeTruthy();
    expect(screen.queryByTestId("hide-seek-ring")).toBeNull();
    expect(feedback()).toMatch(/^Look /);

    fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
    expect(screen.getByTestId("hide-seek-ring")).toBeTruthy();
    expect(feedback()).toContain("is hiding behind");
    const last = screen.getByRole("button", { name: "No more hints" }) as HTMLButtonElement;
    expect(last.disabled).toBe(true);
  });

  it("a tap on the figure finds the friend, reveals them and stops taking taps", () => {
    render(<HideAndSeekRound catalog={catalog()} />);
    tapAt(peekCentre());
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("found");
    expect(screen.getByTestId("hide-seek-found").getAttribute("src")).toBe("/bun.png");
    expect(feedback()).toMatch(/^You found Bun behind /);
    expect(screen.queryByRole("button", { name: /hint/i })).toBeNull();
    const done = feedback();
    tapAt(MISS);
    expect(feedback()).toBe(done);
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("found");
  });

  it("finds the friend after a miss and both hints, with the same tap target", () => {
    render(<HideAndSeekRound catalog={catalog()} />);
    tapAt(MISS);
    revealLabel();
    const ring = screen.getByTestId("hide-seek-ring");
    const centre = { x: parseFloat(ring.style.left) + parseFloat(ring.style.width) / 2, y: parseFloat(ring.style.top) + parseFloat(ring.style.height) / 2 };
    tapAt(centre);
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("found");
  });

  it("the figure, the ring and a tap all sit at the same painting spot", () => {
    render(<HideAndSeekRound catalog={catalog()} />);
    const figure = peekCentre();
    fireEvent.click(screen.getByRole("button", { name: "Give me a hint" }));
    fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
    const ring = screen.getByTestId("hide-seek-ring");
    const ringCentre = { x: parseFloat(ring.style.left) + parseFloat(ring.style.width) / 2, y: parseFloat(ring.style.top) + parseFloat(ring.style.height) / 2 };
    expect(ringCentre.x).toBeCloseTo(figure.x, 6);
    expect(ringCentre.y).toBeCloseTo(figure.y, 6);
  });

  it("replay: a new round deals a different spot, not the one just found", () => {
    const first = render(<HideAndSeekRound catalog={catalog()} />);
    const firstLabel = revealLabel();
    first.unmount();
    render(<HideAndSeekRound catalog={catalog()} />);
    expect(revealLabel()).not.toBe(firstLabel);
  });

  it("stays solvable with reduced motion and sound off, with the words alone", () => {
    document.documentElement.setAttribute("data-motion", "reduced");
    const muted: AudioProbe = { state: () => "running", onStateChange: () => () => undefined, muted: () => true, unlock: () => undefined };
    setAudioProbe(muted);
    const { container } = render(<HideAndSeekRound catalog={catalog()} />);
    expect(container.querySelector(".hide-seek--still")).not.toBeNull();
    tapAt(MISS);
    expect(feedback().length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Give me a hint" }));
    expect(feedback()).toMatch(/^Look /);
    fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
    expect(feedback()).toContain("is hiding behind");
    tapAt(peekCentre());
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("found");
    expect(feedback()).toMatch(/^You found Bun behind /);
  });

  it("is reached from the Camp Games shell, with the real round in place of the still-being-made note", () => {
    render(<CampGames catalog={catalog()} games={CAMP_GAMES} />);
    fireEvent.click(screen.getByRole("button", { name: "Open games" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Hide and Seek" }));
    expect(screen.getByTestId("hide-and-seek")).toBeTruthy();
    expect(screen.queryByText("Hide and Seek is still being made. Come back soon!")).toBeNull();
    // Find the friend, then replay from the shell: a fresh, searching round.
    tapAt(peekCentre());
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("found");
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("searching");
    expect(feedback()).toContain("Where is Bun?");
    fireEvent.click(screen.getByRole("button", { name: "Back to camp" }));
    expect(screen.getByRole("button", { name: "Play Hide and Seek" })).toBeTruthy();
  });

  it("explains, rather than crashing, when no visited place can hold a hiding game", () => {
    render(<HideAndSeekRound catalog={{ ...catalog(), settings: [] }} />);
    expect(screen.getByRole("status").textContent).toContain("familiar place to hide");
  });
});
