// @vitest-environment jsdom
/**
 * The Hide and Seek round on screen (#806): tap misses, both hints, the find,
 * Play again onto a new spot, and a whole round with reduced motion on and
 * sound off. The stage is measured by stubbing its rect, and Math.random is
 * fixed so the first spot is the first authored spot of the one visited setting.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { HideAndSeekRound } from "./hide-and-seek-round";
import { HIDING_SETTINGS } from "./hiding-spots";

const woods = HIDING_SETTINGS.find((s) => s.settingId === "biome.enchanted_woods")!;
const hollow = woods.spots.find((s) => s.id === "woods-hollow-tree")!;

const buddy: CampGameEntry = { id: "bun", kind: "friend", name: "Bun", art: "/assets/entities/bun/portrait.webp", source: "crew", isBuddy: true };
const setting: CampGameEntry = { id: "biome.enchanted_woods", kind: "setting", name: "Enchanted Woods", art: "/w.png", source: "household" };

function catalog(): CampGameCatalog {
  return {
    heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
    creatures: [], characters: [], settings: [setting], friends: [buddy], buddy,
    campPieces: [], visibleCampPieces: [], items: [], pictures: [],
  };
}

const STAGE = { left: 0, top: 0, width: 400, height: 225, right: 400, bottom: 225, x: 0, y: 0, toJSON: () => ({}) };
/** Painting coordinates to a client point on the 400 by 225 stage (16:9, so the painting maps straight through). */
const at = (p: { x: number; y: number }) => ({ clientX: p.x * STAGE.width, clientY: p.y * STAGE.height });

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(STAGE as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute("data-motion");
});

const stage = () => screen.getByTestId("hide-seek-stage");
const says = () => screen.getByRole("status").textContent;

describe("Hide and Seek round (#806)", () => {
  it("starts by naming the friend and offers the hint button", () => {
    render(<HideAndSeekRound catalog={catalog()} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
    expect(says()).toBe("Where is Bun? Tap the painting to look.");
    expect(screen.getByRole("button", { name: "Give me a hint" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
  });

  it("a miss is gentle feedback and the round goes on", () => {
    render(<HideAndSeekRound catalog={catalog()} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
    fireEvent.click(stage(), at({ x: 0.97, y: 0.04 }));
    expect(says()).toBe("Not quite. Keep looking, or ask for a hint.");
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
  });

  it("hint 1 names the area, hint 2 points at the hiding place, and the hints stop there", () => {
    render(<HideAndSeekRound catalog={catalog()} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Give me a hint" }));
    expect(says()).toBe(`Look ${hollow.area}.`);
    expect(screen.getByTestId("hide-seek-hint-area")).toBeTruthy();
    expect(screen.queryByTestId("hide-seek-ring")).toBeNull();
    expect(document.body.textContent).not.toContain(hollow.label);

    fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
    expect(says()).toBe(`Bun is hiding by ${hollow.label}.`);
    expect(screen.getByTestId("hide-seek-ring")).toBeTruthy();

    const capped = screen.getByRole("button", { name: "No more hints" }) as HTMLButtonElement;
    expect(capped.disabled).toBe(true);
  });

  it("a tap on the hiding place finds the friend, reveals the spot and offers another round", () => {
    render(<HideAndSeekRound catalog={catalog()} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
    fireEvent.click(stage(), at(hollow));
    expect(says()).toBe("You found Bun! Want to play again?");
    expect(screen.getByTestId("hide-and-seek").getAttribute("data-phase")).toBe("found");
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(screen.getByTestId("hide-seek-ring")).toBeTruthy();
    // After the find, taps change nothing.
    fireEvent.click(stage(), at({ x: 0.97, y: 0.04 }));
    expect(says()).toBe("You found Bun! Want to play again?");
  });

  it("play again starts a new round at a different spot, with no hints left over", () => {
    render(<HideAndSeekRound catalog={catalog()} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
    fireEvent.click(stage(), at(hollow));
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(says()).toBe("Where is Bun? Tap the painting to look.");
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
    // Math.random is 0, so the first spot that is not the last one is the mushroom ring.
    fireEvent.click(screen.getByRole("button", { name: "Give me a hint" }));
    fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
    expect(says()).toBe("Bun is hiding by the mushroom ring.");
  });

  it("a whole round is solvable with reduced motion on and sound off", () => {
    localStorage.setItem("kad-audio", JSON.stringify({ muted: true, volume: 0.8 }));
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn() }));
    try {
      render(<HideAndSeekRound catalog={catalog()} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
      expect(screen.getByTestId("hide-and-seek").className).toContain("hide-seek--still");
      fireEvent.click(stage(), at({ x: 0.97, y: 0.04 }));
      expect(says()).toMatch(/Not quite|So close/);
      fireEvent.click(screen.getByRole("button", { name: "Give me a hint" }));
      expect(says()).toBe(`Look ${hollow.area}.`);
      fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
      expect(says()).toBe(`Bun is hiding by ${hollow.label}.`);
      fireEvent.click(stage(), at(hollow));
      expect(says()).toBe("You found Bun! Want to play again?");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says so, in words, when the catalog has no painting to search", () => {
    render(<HideAndSeekRound catalog={{ ...catalog(), settings: [] }} round={1} onReplay={vi.fn()} onExit={vi.fn()} />);
    expect(says()).toMatch(/Find a few more places/);
  });
});
