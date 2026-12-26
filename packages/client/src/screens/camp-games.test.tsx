// @vitest-environment jsdom
/**
 * Games from Camp (#803), with a sample game standing in for the real ones:
 * the way in and back, the shared round controls, and nothing a round left
 * waiting outliving it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode, useEffect } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import type { CampGameModules, CampGameRoundProps } from "../games/camp-game-modules";
import { useGameStore } from "../store";
import { runBackStep } from "../store/back-steps";
import { CampGames, type CampGamesProps } from "./CampGames";
import { resetFieldGuideCache } from "./content";

const guide: FieldGuide = {
  version: 1,
  entries: {
    "creature.moth": { id: "creature.moth", category: "creatures", kind: "creature", title: "Moth", art: "/assets/moth.png" },
    "creature.toad": { id: "creature.toad", category: "creatures", kind: "creature", title: "Toad", art: "/assets/toad.png" },
  },
};
const journal = {
  heroes: [{ id: "hero-a", inventory: [] }],
  fieldGuide: {
    "creature.moth": { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" },
    "creature.toad": { firstFoundBy: "p1", foundAt: "2026-01-02T00:00:00Z" },
  },
  camp: { crews: [{ crew: null, name: "Otters", camp: {}, friends: [] }, { crew: "crew-2", name: "Foxes", camp: {}, friends: [] }], kits: {} },
} as unknown as JournalResponse;

const timedOut = vi.fn();
const ended = vi.fn();

function SampleGame({ round, later, replay, exit }: CampGameRoundProps) {
  useEffect(() => {
    later(() => timedOut(round), 1000);
    return () => ended(round);
  }, []);
  return (
    <div>
      <p>{`Round ${round}`}</p>
      <button type="button" onClick={replay}>Sample replay</button>
      <button type="button" onClick={exit}>Sample done</button>
    </div>
  );
}
const sample: CampGameModules = { "who-am-i": { Play: SampleGame } };

function shell(props: Partial<CampGamesProps> = {}) {
  return (
    <CampGames journal={journal} heroId="hero-a" crewId={null} saved={false} modules={sample} production={false} {...props}>
      {(entry) => <div>{entry}<button type="button">Camp editing</button></div>}
    </CampGames>
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const tap = (name: string) => fireEvent.click(button(name));
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(): Promise<void> {
  tap("Games");
  await settle();
}
async function play(): Promise<void> {
  await open();
  tap("Who Am I?");
}

beforeEach(() => {
  vi.useFakeTimers();
  resetFieldGuideCache();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(guide))));
  useGameStore.setState({ items: {}, loadContent: async () => undefined });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("CampGames", () => {
  it("opens four named choices, says why one is waiting, and keeps camp for outside", async () => {
    render(shell());
    expect(button("Camp editing")).toBeTruthy();
    await open();
    expect(screen.queryByRole("button", { name: "Camp editing" })).toBeNull();
    for (const name of ["Hide and Seek", "Who Am I?", "What's Missing?", "Matching Pairs"]) expect(button(name)).toBeTruthy();
    expect(button("Who Am I?").getAttribute("aria-disabled")).toBe("false");
    expect(button("Hide and Seek").getAttribute("aria-disabled")).toBe("true");
    tap("Hide and Seek");
    expect(screen.getByRole("status").textContent).toContain("still building");
    tap("Back to camp");
    expect(button("Camp editing")).toBeTruthy();
    expect(document.activeElement).toBe(button("Games"));
  });

  it("steps back from a game to the picker to camp with the corner's back", async () => {
    render(shell());
    await play();
    expect(screen.getByText("Round 1")).toBeTruthy();
    act(() => void runBackStep());
    expect(button("Who Am I?")).toBeTruthy();
    act(() => void runBackStep());
    expect(button("Camp editing")).toBeTruthy();
    expect(runBackStep()).toBe(false);
  });

  it.each(["All games", "Play again", "Back to camp", "Sample replay", "Sample done"])("cancels what the round left waiting: %s", async (name) => {
    render(shell());
    await play();
    await wait(500);
    tap(name);
    expect(ended).toHaveBeenCalledWith(1);
    await wait(5000);
    expect(timedOut).not.toHaveBeenCalledWith(1);
  });

  it("starts one round for a double tap, and a fresh one each time after", async () => {
    render(shell());
    await open();
    const choice = button("Who Am I?");
    act(() => {
      choice.click();
      choice.click();
    });
    await wait(1000);
    expect(timedOut.mock.calls).toEqual([[1]]);
    tap("Play again");
    await wait(1000);
    tap("All games");
    tap("Who Am I?");
    await wait(1000);
    expect(timedOut.mock.calls).toEqual([[1], [2], [3]]);
  });

  it("keeps a round's own delayed action under React's double effects", async () => {
    render(<StrictMode>{shell()}</StrictMode>);
    await play();
    await wait(1000);
    expect(timedOut.mock.calls).toEqual([[1]]);
  });

  it.each<[string, Partial<CampGamesProps>]>([["crew", { crewId: "crew-2" }], ["hero", { heroId: "hero-b" }]])(
    "ends the round when the %s changes",
    async (_what, change) => {
      const view = render(shell());
      await play();
      view.rerender(shell(change));
      expect(screen.queryByText("Round 1")).toBeNull();
      expect(button("Who Am I?")).toBeTruthy();
      await wait(5000);
      expect(timedOut).not.toHaveBeenCalled();
    },
  );

  it("cancels the round when the Camp pane itself closes", async () => {
    const view = render(shell());
    await play();
    view.unmount();
    await wait(5000);
    expect(timedOut).not.toHaveBeenCalled();
  });

  it("asks for a signal when the guide was never saved, and tries again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    render(shell());
    await open();
    tap("Who Am I?");
    expect(screen.getByRole("status").textContent).toContain("Find a signal");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(guide))));
    tap("Try again");
    await settle();
    expect(button("Who Am I?").getAttribute("aria-disabled")).toBe("false");
  });

  it("asks for a download of a game not saved here, only with no signal", async () => {
    const unsaved: CampGameModules = { "who-am-i": { Play: SampleGame, downloaded: () => false } };
    const view = render(shell({ modules: unsaved, saved: true }));
    await open();
    expect(button("Who Am I?").getAttribute("aria-disabled")).toBe("true");
    view.rerender(shell({ modules: unsaved, saved: false }));
    expect(button("Who Am I?").getAttribute("aria-disabled")).toBe("false");
  });

  it("lists only finished games in production, and no way in with none", async () => {
    const view = render(shell({ production: true, modules: {} }));
    expect(screen.queryByRole("button", { name: "Games" })).toBeNull();
    expect(button("Camp editing")).toBeTruthy();
    view.rerender(shell({ production: true }));
    await open();
    expect(button("Who Am I?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hide and Seek" })).toBeNull();
  });
});
