// @vitest-environment jsdom
/**
 * Games from Camp in the adventure book (#803), played with a sample game: the
 * shell lands before any real one. Covers the way in and back, Back from a
 * round, repeated starts, changing crews, and that a round's delayed actions
 * die with it.
 */

import { StrictMode, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import type { CampGameModules, CampGameRoundProps } from "../games/camp-game-modules";
import { useGameStore } from "../store";
import { runBackStep } from "../store/back-steps";
import { makeCharacter } from "../testing/fixtures";
import CampPane from "./CampPane";
import { resetFieldGuideCache } from "./content";

const HERO = makeCharacter({ id: "c_1", name: "Sparklehoof" });

const GUIDE: FieldGuide = {
  version: 1,
  entries: {
    "creature.one": { id: "creature.one", category: "creatures", kind: "creature", title: "One", art: "/assets/entities/one/assembled.png" },
    "creature.two": { id: "creature.two", category: "creatures", kind: "creature", title: "Two", art: "/assets/entities/two/assembled.png" },
    "creature.unmet": { id: "creature.unmet", category: "creatures", kind: "creature", title: "Secretbeast", art: "/assets/entities/unmet/assembled.png" },
  },
};

const crew = (id: string | null, name: string) => ({
  crew: id,
  name,
  camp: { revision: 1, frameStage: 1, grownBy: [], dashCash: 0, owned: [], placed: {}, friends: [], shopOpen: false },
  friends: [],
  sources: {},
});

function journal(): JournalResponse {
  const found = { firstFoundBy: "p_1", foundAt: "2026-07-04T18:00:00.000Z" };
  return {
    heroes: [HERO],
    fieldGuide: { "creature.one": found, "creature.two": found },
    finders: {},
    whereabouts: null,
    camp: {
      crews: [crew(null, "The Otter Crew"), crew("crew-2", "The Fox Crew")],
      kits: { c_1: { revision: 1, style: null, tent: null, color: null, slots: [], unlocked: [], buddies: {} } },
    },
  } as unknown as JournalResponse;
}

const acted = vi.fn();
const onMount = vi.fn();

function Sample({ catalog, round, replay, exit, later }: CampGameRoundProps) {
  const [said, setSaid] = useState("waiting");
  useEffect(() => later(() => onMount(round), 500), [later, round]);
  return (
    <div>
      <p data-testid="sample">{`round ${round} with ${catalog.crewName}, ${catalog.creatures.length} creatures, ${said}`}</p>
      <button type="button" onClick={() => later(() => { acted(round); setSaid("flipped"); }, 1000)}>Flip</button>
      <button type="button" onClick={replay}>Sample again</button>
      <button type="button" onClick={exit}>Sample done</button>
    </div>
  );
}

const SAMPLE: CampGameModules = { "who-am-i": { Round: Sample } };
const onKit = vi.fn();

beforeEach(() => {
  resetFieldGuideCache();
  acted.mockClear();
  onMount.mockClear();
  vi.stubGlobal("fetch", async (url: string) => {
    if (url === "/content/field-guide.json") return new Response(JSON.stringify(GUIDE), { status: 200 });
    throw new TypeError(url);
  });
  useGameStore.setState({ items: {}, loadContent: async () => undefined, session: null, state: null });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetFieldGuideCache();
});

function mount(props: { games?: CampGameModules; production?: boolean } = {}, book = journal()) {
  return render(
    <StrictMode>
      <CampPane journal={book} fresh={false} hero={HERO} onHero={() => undefined} onKit={onKit} games={SAMPLE} {...props} />
    </StrictMode>,
  );
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });

async function openGames() {
  fireEvent.click(button("Games"));
  await screen.findByRole("button", { name: /^(Play Who am I\?|Who am I\?, not ready yet)$/ });
}

async function play() {
  await openGames();
  fireEvent.click(button("Play Who am I?"));
}

const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const back = () => act(() => { runBackStep(); });

describe("Games from Camp (#803)", () => {
  it("shows four named, pictured choices, and says why the others are waiting", async () => {
    mount();
    await openGames();
    const names = screen.getAllByRole("listitem").map((li) => within(li).getByRole("button").getAttribute("aria-label"));
    expect(names).toEqual([
      "Hide and seek, not ready yet",
      "Play Who am I?",
      "What's missing?, not ready yet",
      "Matching pairs, not ready yet",
    ]);
    for (const li of screen.getAllByRole("listitem")) expect(li.querySelector("img")?.getAttribute("src")).toBeTruthy();
    fireEvent.click(button("Matching pairs, not ready yet"));
    expect(screen.getByTestId("camp-games-said").textContent).toContain("still making this game");
    expect(screen.queryByTestId("sample")).toBeNull();
    expect(document.body.textContent).not.toContain("Secretbeast");
  });

  it("asks for discoveries in a kid's words", async () => {
    const book = journal();
    book.fieldGuide = {};
    mount({}, book);
    await openGames();
    expect(screen.getByRole("button", { name: "Who am I?, not ready yet" }).textContent).toContain("Discover two creatures");
  });

  it("asks for a download with no signal and nothing saved", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    mount({ games: { "who-am-i": { Round: Sample, downloaded: async () => false } } });
    await openGames();
    expect(await screen.findByText(/not saved on your phone yet/)).toBeTruthy();
  });

  it("asks for a download, not discoveries, when the book's pictures could not be fetched", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    mount();
    await openGames();
    expect(button("Who am I?, not ready yet").textContent).toContain("not saved on your phone yet");
  });

  it("hides unfinished games in production, and the way in when none is built", async () => {
    mount({ production: true });
    await openGames();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    cleanup();
    mount({ production: true, games: {} });
    expect(screen.queryByRole("button", { name: "Games" })).toBeNull();
    expect(screen.getByTestId("kit-editor")).toBeTruthy();
  });

  it("goes back from a round to the picker to the same camp, with its editing", async () => {
    mount();
    fireEvent.click(screen.getByRole("radio", { name: "The Fox Crew" }));
    const page = screen.getByTestId("book-camp");
    page.scrollTop = 120;
    await play();
    expect(screen.getByTestId("sample").textContent).toContain("The Fox Crew");
    expect(screen.queryByRole("button", { name: "Games" })).toBeNull();

    back();
    expect(screen.queryByTestId("sample")).toBeNull();
    expect(button("Play Who am I?")).toBeTruthy();
    back();
    expect(screen.queryByTestId("camp-games")).toBeNull();
    expect(screen.getByRole("heading", { name: "The Fox Crew's camp" })).toBeTruthy();
    expect(screen.getByTestId("kit-editor")).toBeTruthy();
    expect(screen.getByTestId("book-camp")).toBe(page);
    expect(page.scrollTop).toBe(120);
    expect(document.activeElement).toBe(button("Games"));
    // And nothing is left for Back to undo here.
    expect(runBackStep()).toBe(false);
  });

  it("leaves from the picker's and the round's own buttons", async () => {
    mount();
    await openGames();
    fireEvent.click(button("Back to camp"));
    expect(screen.queryByTestId("camp-games")).toBeNull();
    await play();
    fireEvent.click(button("All games"));
    expect(button("Play Who am I?")).toBeTruthy();
    fireEvent.click(button("Play Who am I?"));
    fireEvent.click(button("Sample done"));
    expect(screen.queryByTestId("camp-games")).toBeNull();
    expect(onKit).not.toHaveBeenCalled();
  });

  it("starts one round however fast the card is tapped", async () => {
    mount();
    await openGames();
    const card = button("Play Who am I?");
    act(() => {
      fireEvent.click(card);
      fireEvent.click(card);
    });
    expect(screen.getAllByTestId("sample")).toHaveLength(1);
    expect(screen.getByTestId("sample").textContent).toContain("round 1 ");
  });

  it("runs a waiting action, and drops it on replay, Back, exit, another hero's crew and leaving the tab", async () => {
    const view = mount();
    await play();
    vi.useFakeTimers();

    fireEvent.click(button("Flip"));
    tick(1000);
    expect(acted).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sample").textContent).toContain("flipped");
    acted.mockClear();
    onMount.mockClear();

    fireEvent.click(button("Flip"));
    fireEvent.click(button("Play again"));
    expect(screen.getByTestId("sample").textContent).toContain("round 2");
    expect(screen.getByTestId("sample").textContent).toContain("waiting");
    tick(5000);
    expect(acted).not.toHaveBeenCalled();
    // Only the new round's own action ran, once, under StrictMode's double mount.
    expect(onMount.mock.calls).toEqual([[2]]);

    fireEvent.click(button("Flip"));
    fireEvent.click(button("All games"));
    tick(5000);
    fireEvent.click(button("Play Who am I?"));
    fireEvent.click(button("Flip"));
    fireEvent.click(button("Back to camp"));
    tick(5000);
    expect(acted).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(button("Games")); });
    fireEvent.click(button("Play Who am I?"));
    fireEvent.click(button("Flip"));
    view.unmount();
    tick(5000);
    expect(acted).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refuses an action asked for after its round ended", async () => {
    let kept: CampGameRoundProps["later"] | null = null;
    mount({ games: { "who-am-i": { Round: ({ later }) => { kept = later; return <p data-testid="sample">kept</p>; } } } });
    await play();
    vi.useFakeTimers();
    const old = kept!;
    fireEvent.click(button("Play again"));
    act(() => { old(acted, 10); });
    expect(vi.getTimerCount()).toBe(0);
    tick(5000);
    expect(acted).not.toHaveBeenCalled();
  });

  it("ends the round when the book moves to another crew, and deals the next from it", async () => {
    mount();
    await play();
    vi.useFakeTimers();
    fireEvent.click(button("Flip"));
    fireEvent.click(button("All games"));
    fireEvent.click(screen.getByRole("radio", { name: "The Fox Crew" }));
    tick(5000);
    expect(acted).not.toHaveBeenCalled();
    fireEvent.click(button("Play Who am I?"));
    expect(screen.getByTestId("sample").textContent).toContain("The Fox Crew");
  });

  it("ends a live round when the book's hero changes under it", async () => {
    const other = makeCharacter({ id: "c_2", name: "Thistle" });
    const book = { ...journal(), heroes: [HERO, other] };
    const view = mount({}, book);
    await play();
    vi.useFakeTimers();
    fireEvent.click(button("Flip"));
    view.rerender(
      <StrictMode>
        <CampPane journal={book} fresh={false} hero={other} onHero={() => undefined} onKit={onKit} games={SAMPLE} />
      </StrictMode>,
    );
    expect(screen.queryByTestId("sample")).toBeNull();
    expect(button("Play Who am I?")).toBeTruthy();
    tick(5000);
    expect(acted).not.toHaveBeenCalled();
  });
});
