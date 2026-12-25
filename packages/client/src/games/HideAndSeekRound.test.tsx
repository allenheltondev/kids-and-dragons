// @vitest-environment jsdom
/**
 * The Hide and Seek painting (#806): taps, misses, both hints, the find, replay
 * and exit, with the sound off and reduced motion on. The rules are tested in
 * hide-and-seek.test.ts; this checks what the child sees and taps.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cue, setAudioProbe } from "../audio/cue";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { paintingToScreen, paintingRect, type Viewport } from "./hide-and-seek";
import { HideAndSeekRound } from "./HideAndSeekRound";
import { HIDING_SETTINGS } from "./hiding-spots";

vi.mock("../audio/cue", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../audio/cue")>()),
  cue: vi.fn(),
}));

const VIEWPORT: Viewport = { width: 390, height: 844 };
const ASPECT = 16 / 9;
const woods: CampGameEntry = { id: "biome.enchanted_woods", kind: "setting", name: "Enchanted Woods", art: "/assets/biomes/enchanted_woods/portrait.webp", source: "household" };
const bun: CampGameEntry = { id: "bun", kind: "friend", name: "Bun", art: "/assets/cast/bun.webp", source: "crew", isBuddy: true };
const hollow = HIDING_SETTINGS[0]!.spots[0]!;

const catalog: CampGameCatalog = {
  heroId: "hero-a", crewId: null, crewName: "The Otter Crew",
  creatures: [], characters: [], settings: [woods], friends: [bun], buddy: bun,
  campPieces: [], visibleCampPieces: [], items: [], pictures: [],
};

/** A screen point, as the child's tap lands on the picture. */
function onScreen(painting: { x: number; y: number }): { clientX: number; clientY: number } {
  const p = paintingToScreen(VIEWPORT, painting, ASPECT);
  return { clientX: p.x * VIEWPORT.width, clientY: p.y * VIEWPORT.height };
}

const MISS = { x: 0.95, y: 0.05 };

function picture(): HTMLElement {
  return screen.getByTestId("hide-seek-picture");
}

function tapScreen(point: { clientX: number; clientY: number }): void {
  fireEvent.click(picture(), point);
}

function feedback(): string {
  return screen.getByTestId("hide-seek-feedback").textContent ?? "";
}

function mount(onReplay = vi.fn()) {
  return render(
    <HideAndSeekRound
      catalog={catalog}
      round={1}
      onReplay={onReplay}
      onExit={vi.fn()}
      choose={() => ({ ok: true, setting: woods, friend: bun, spot: hollow })}
    />,
  );
}

beforeEach(() => {
  // The screen is the phone the round is sized for.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0, top: 0, right: VIEWPORT.width, bottom: VIEWPORT.height,
    width: VIEWPORT.width, height: VIEWPORT.height, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect);
  vi.mocked(cue).mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setAudioProbe(null);
  document.documentElement.removeAttribute("data-motion");
});

describe("Hide and Seek on screen (#806)", () => {
  it("shows whom to find and a painting, with a gentle start line", () => {
    mount();
    expect(screen.getByText("Bun")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Enchanted Woods" })).toBeTruthy();
    expect(feedback()).toBe("Where is Bun hiding? Tap the picture to look.");
    expect(screen.queryByTestId("hide-seek-area")).toBeNull();
    expect(screen.queryByTestId("hide-seek-ring")).toBeNull();
  });

  it("keeps the spot out of the page until hint 2 or the find", () => {
    mount();
    tapScreen(onScreen(MISS));
    expect(document.body.innerHTML).not.toContain(hollow.id);
    expect(document.body.textContent).not.toContain(hollow.label);
  });

  it("a miss is gentle and the round goes on", () => {
    mount();
    tapScreen(onScreen(MISS));
    expect(feedback()).toBe("Not there. Keep looking!");
    expect(screen.getByTestId("hide-seek-round").getAttribute("data-phase")).toBe("searching");
  });

  it("a tap on the bars around the picture counts for nothing", () => {
    mount();
    const before = feedback();
    // On a phone held upright the picture is letterboxed top and bottom.
    const { top } = paintingRect(VIEWPORT, ASPECT);
    expect(top).toBeGreaterThan(0);
    tapScreen({ clientX: VIEWPORT.width / 2, clientY: (top * VIEWPORT.height) / 2 });
    expect(feedback()).toBe(before);
    expect(screen.getByTestId("hide-seek-round").getAttribute("data-phase")).toBe("searching");
  });

  it("hint 1 narrows to the area; hint 2 points at the hiding place", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "A little hint" }));
    expect(feedback()).toBe("Here is a clue: look on the left, by the trees.");
    expect(screen.getByTestId("hide-seek-area")).toBeTruthy();
    expect(screen.queryByTestId("hide-seek-ring")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
    expect(feedback()).toContain("hollow tree");
    expect(screen.getByTestId("hide-seek-ring")).toBeTruthy();
    const hint = screen.getByRole("button", { name: "No more hints" }) as HTMLButtonElement;
    expect(hint.disabled).toBe(true);
  });

  it("finding the friend reveals them, and offers another round", () => {
    const onReplay = vi.fn();
    mount(onReplay);
    tapScreen(onScreen({ x: hollow.x, y: hollow.y }));
    expect(feedback()).toBe("You found Bun! Well done!");
    expect(screen.getByTestId("hide-seek-round").getAttribute("data-phase")).toBe("found");
    expect(document.querySelector(".hide-seek__friend")!.className).toContain("is-found");
    fireEvent.click(screen.getByRole("button", { name: "Another round" }));
    expect(onReplay).toHaveBeenCalledTimes(1);
  });

  it("taps after the find do nothing", () => {
    mount();
    tapScreen(onScreen({ x: hollow.x, y: hollow.y }));
    const found = feedback();
    tapScreen(onScreen(MISS));
    expect(feedback()).toBe(found);
  });

  it("explains, without a spoiler, when there is no place to hide the friend", () => {
    render(
      <HideAndSeekRound
        catalog={catalog}
        round={1}
        onReplay={vi.fn()}
        onExit={vi.fn()}
        choose={() => ({ ok: false, reason: "no-visited-setting" })}
      />,
    );
    expect(screen.getByText(/Visit a familiar place/)).toBeTruthy();
  });
});

describe("Hide and Seek with reduced motion and sound off (#806)", () => {
  it("is solvable with the sound off and reduced motion on, and plays no cue", () => {
    document.documentElement.setAttribute("data-motion", "reduced");
    setAudioProbe({ state: () => "running", onStateChange: () => () => {}, muted: () => true, unlock: () => {} });
    mount();

    tapScreen(onScreen(MISS));
    expect(feedback()).toBe("Not there. Keep looking!");
    fireEvent.click(screen.getByRole("button", { name: "A little hint" }));
    expect(feedback()).toContain("Here is a clue");
    fireEvent.click(screen.getByRole("button", { name: "Show me where" }));
    expect(feedback()).toContain("hollow tree");
    tapScreen(onScreen({ x: hollow.x, y: hollow.y }));
    expect(feedback()).toBe("You found Bun! Well done!");

    expect(cue).not.toHaveBeenCalled();
  });

  it("plays the tap and the find when the sound is on", () => {
    setAudioProbe({ state: () => "running", onStateChange: () => () => {}, muted: () => false, unlock: () => {} });
    mount();
    tapScreen(onScreen(MISS));
    tapScreen(onScreen({ x: hollow.x, y: hollow.y }));
    expect(cue).toHaveBeenCalledWith("tap");
    expect(cue).toHaveBeenCalledWith("catch");
  });
});
