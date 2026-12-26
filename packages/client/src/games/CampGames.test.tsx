// @vitest-environment jsdom
/**
 * Games from Camp (#803), with a sample game standing in for the four: opening
 * and coming back, stepping back, repeated starts, changing crews, and that no
 * delayed action of a round outlives it.
 */

import { StrictMode, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { JournalResponse } from "@kad/shared";
import { runBackStep } from "../store/back-steps";
import { useGameStore } from "../store";
import { resetFieldGuideCache } from "../screens/content";
import { CampGames } from "./CampGames";
import type { CampGame, CampGameRoundProps } from "./camp-game";

const flipped = vi.fn();

/** The sample game: its replay, its exit, and a turn that happens a moment later. */
function Sample({ catalog, round, later, replay, exit }: CampGameRoundProps) {
  const [turns, setTurns] = useState(0);
  return (
    <div>
      <p>{`Round ${round} at ${catalog.crewName}, ${turns} turns`}</p>
      <button type="button" onClick={() => later(() => { flipped(round); setTurns((n) => n + 1); }, 1000)}>Turn a card</button>
      <button type="button" onClick={replay}>Sample replay</button>
      <button type="button" onClick={exit}>Sample exit</button>
    </div>
  );
}

/** A game that starts its own delayed action as soon as it is up. */
function Eager({ later, round }: CampGameRoundProps) {
  useEffect(() => later(() => flipped(round), 1000), [later, round]);
  return <p>Eager</p>;
}

const SAMPLE: readonly CampGame[] = [{ id: "whats-missing", Play: Sample }];

const camp = (owned: string[]) => ({ revision: 1, frameStage: 1, grownBy: [], dashCash: 0, owned, placed: {}, friends: [], shopOpen: false });
const journal = {
  heroes: [{ id: "hero-a", name: "Ada", inventory: [] }],
  fieldGuide: {},
  finders: {},
  whereabouts: null,
  camp: {
    crews: [
      { crew: null, name: "The Otter Crew", camp: camp(["find_picnic_blanket"]), friends: [], sources: {} },
      { crew: "crew-2", name: "The Fox Crew", camp: camp([]), friends: [], sources: {} },
    ],
    kits: {},
  },
} as unknown as JournalResponse;

function view(props: { crewId?: string | null; games?: readonly CampGame[]; production?: boolean } = {}) {
  return (
    <CampGames journal={journal} heroId="hero-a" crewId={props.crewId ?? null} games={props.games ?? SAMPLE} production={props.production ?? false}>
      <button type="button">Edit my camp</button>
    </CampGames>
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** Camp → Games, waiting for the field guide. */
async function openGames() {
  press("Games");
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}
async function startSample() {
  await openGames();
  press("Play What's Missing?");
}
const wait = (ms = 2000) => act(() => { vi.advanceTimersByTime(ms); });
const back = () => act(() => { runBackStep(); });
const campShown = () => screen.queryByRole("button", { name: "Edit my camp" }) !== null;

beforeEach(() => {
  vi.useFakeTimers();
  flipped.mockClear();
  resetFieldGuideCache();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 1, entries: {} }))));
  useGameStore.setState({ loadContent: async () => undefined });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Games from Camp (#803)", () => {
  it("shows four pictured, named choices and keeps camp editing outside them", async () => {
    render(view());
    expect(campShown()).toBe(true);
    await openGames();
    expect(campShown()).toBe(false);
    for (const name of ["Hide and Seek, not ready yet", "Who Am I?, not ready yet", "Play What's Missing?", "Concentration, not ready yet"]) {
      expect(screen.getByRole("button", { name }).querySelector("img")?.getAttribute("src")).toBeTruthy();
    }
    press("Hide and Seek, not ready yet");
    expect(screen.getByRole("status").textContent).toContain("still building");
    press("Back to camp");
    expect(campShown()).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Games" }));
  });

  it("says what is still to be found, or downloaded, in plain words", async () => {
    const games: readonly CampGame[] = [{ id: "who-am-i", Play: Sample }];
    render(view({ games }));
    await openGames();
    const card = () => screen.getByRole("button", { name: "Who Am I?, not ready yet" });
    expect(card().textContent).toContain("Meet two creatures");
    fireEvent.click(card());
    expect(screen.getByRole("status").textContent).toContain("Meet two creatures");
    expect(screen.getByRole("heading", { name: "Games" })).toBeTruthy();
    cleanup();

    resetFieldGuideCache();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no signal"); }));
    render(view({ games }));
    await openGames();
    expect(card().textContent).toContain("not on this device yet");
  });

  it("hides unbuilt games in production, and the way in when there are none", async () => {
    const { rerender } = render(view({ production: true, games: [] }));
    expect(screen.queryByRole("button", { name: "Games" })).toBeNull();
    expect(campShown()).toBe(true);
    rerender(view({ production: true }));
    await openGames();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Play What's Missing?" })).toBeTruthy();
  });

  it("steps back from a round to the picker to the same camp", async () => {
    render(view());
    await startSample();
    expect(screen.getByRole("heading", { name: "What's Missing?" })).toBe(document.activeElement);
    back();
    expect(screen.getByRole("heading", { name: "Games" })).toBeTruthy();
    expect(screen.getByText("The Otter Crew's camp", { selector: "p" })).toBeTruthy();
    back();
    expect(campShown()).toBe(true);
    expect(runBackStep()).toBe(false);
  });

  it("starts one round from a repeated tap, and another from replay", async () => {
    render(view());
    await openGames();
    const card = screen.getByRole("button", { name: "Play What's Missing?" });
    fireEvent.click(card);
    fireEvent.click(card);
    expect(screen.getByText("Round 1 at The Otter Crew, 0 turns")).toBeTruthy();
    press("Play again");
    expect(screen.getByText("Round 2 at The Otter Crew, 0 turns")).toBeTruthy();
    press("Sample replay");
    expect(screen.getByText("Round 3 at The Otter Crew, 0 turns")).toBeTruthy();
    press("Sample exit");
    expect(campShown()).toBe(true);
    await startSample();
    expect(screen.getByText("Round 4 at The Otter Crew, 0 turns")).toBeTruthy();
  });

  it("runs a delayed action in its own round, and never after it", async () => {
    render(view());
    await startSample();
    press("Turn a card");
    wait();
    expect(flipped.mock.calls).toEqual([[1]]);
    expect(screen.getByText("Round 1 at The Otter Crew, 1 turns")).toBeTruthy();
    flipped.mockClear();
    for (const leave of [() => press("Play again"), () => press("Other games"), () => press("Back to camp"), () => back()]) {
      if (!screen.queryByRole("button", { name: "Turn a card" })) {
        if (campShown()) await openGames();
        press("Play What's Missing?");
      }
      press("Turn a card");
      leave();
      wait();
      expect(flipped).not.toHaveBeenCalled();
    }
  });

  it("returns a round to the picker when the crew changes, dropping what was pending", async () => {
    const { rerender } = render(view());
    await startSample();
    press("Turn a card");
    rerender(view({ crewId: "crew-2" }));
    wait();
    expect(flipped).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Games" })).toBeTruthy();
    expect(screen.getByText("The Fox Crew's camp", { selector: "p" })).toBeTruthy();
  });

  it("cancels on unmount, and runs an action once under StrictMode", async () => {
    const games: readonly CampGame[] = [{ id: "whats-missing", Play: Eager }];
    render(<StrictMode>{view({ games })}</StrictMode>);
    await startSample();
    wait();
    expect(flipped).toHaveBeenCalledTimes(1);
    flipped.mockClear();
    press("Play again");
    cleanup();
    wait();
    expect(flipped).not.toHaveBeenCalled();
  });
});
