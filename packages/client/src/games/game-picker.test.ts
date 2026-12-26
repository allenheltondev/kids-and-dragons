/**
 * The Camp Games picker and shared round controls (#803): what each game needs,
 * what a card says, and the camp → picker → round state machine.
 */

import { describe, expect, it } from "vitest";
import {
  CAMP_GAMES,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type CampGameId,
  type GameShellAction,
  type GameShellState,
  type PickerCatalog,
  type PickerEntry,
} from "./game-picker";

const IDS: CampGameId[] = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"];

const entry = (id: string): PickerEntry => ({ id, name: `Name of ${id}`, art: `/assets/${id}.png` });

function catalog(over: Partial<PickerCatalog> = {}): PickerCatalog {
  return { creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null, ...over };
}

const reasons = (c: PickerCatalog) => Object.fromEntries(gameAvailability(c).map((g) => [g.id, g.reason]));

const full = (): PickerCatalog =>
  catalog({
    creatures: [entry("a"), entry("b")],
    settings: [entry("place")],
    friends: [entry("pal")],
    campPieces: [entry("piece")],
    pictures: [entry("a"), entry("b"), entry("pal")],
  });

describe("CAMP_GAMES (#803)", () => {
  it("offers four illustrated choices in order", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(IDS);
    for (const game of CAMP_GAMES) {
      expect(game.title).toBeTruthy();
      expect(game.blurb).toBeTruthy();
      expect(game.art).toBeTruthy();
    }
    expect(new Set(CAMP_GAMES.map((g) => g.art)).size).toBe(4);
  });
});

describe("gameAvailability", () => {
  it("needs discoveries for every game from an empty book", () => {
    expect(Object.values(reasons(catalog()))).toEqual(Array(4).fill("needs-discoveries"));
    expect(gameAvailability(catalog()).every((g) => !g.available)).toBe(true);
    expect(gameAvailability(full()).every((g) => g.available && g.reason === "ready")).toBe(true);
  });

  it("holds each game to its minimum", () => {
    expect(reasons(catalog({ settings: [entry("s")] }))["hide-and-seek"]).toBe("needs-discoveries");
    expect(reasons(catalog({ friends: [entry("f")] }))["hide-and-seek"]).toBe("needs-discoveries");
    expect(reasons(catalog({ settings: [entry("s")], friends: [entry("f")] }))["hide-and-seek"]).toBe("ready");
    expect(reasons(catalog({ creatures: [entry("a")] }))["who-am-i"]).toBe("needs-discoveries");
    expect(reasons(catalog({ creatures: [entry("a"), entry("b")] }))["who-am-i"]).toBe("ready");
    expect(reasons(catalog({ campPieces: [entry("p")] }))["whats-missing"]).toBe("ready");
  });

  it("counts distinct pictures for matching, from creatures and friends when there is no picture pool", () => {
    const pair = [entry("a"), entry("b")];
    expect(reasons(catalog({ pictures: [...pair, entry("a")] })).concentration).toBe("needs-discoveries");
    expect(reasons(catalog({ pictures: [...pair, entry("c")] })).concentration).toBe("ready");
    expect(reasons(catalog({ creatures: pair, friends: [entry("a")] })).concentration).toBe("needs-discoveries");
    const { pictures: _none, ...bare } = catalog({ creatures: pair, friends: [entry("c")] });
    expect(reasons(bare).concentration).toBe("ready");
  });

  it("says what is missing without naming anything", () => {
    const some = catalog({ creatures: [entry("secretbeast")], settings: [entry("secretplace")] });
    for (const game of gameAvailability(some)) {
      expect(game.message).not.toMatch(/secret|Name of/i);
      expect(game.message.length).toBeGreaterThan(10);
    }
  });

  it("shows unfinished games as unavailable in development and hides them in production", () => {
    const finished = ["who-am-i"];
    const dev = gameAvailability(full(), { finished });
    expect(dev.map((g) => g.id)).toEqual(IDS);
    expect(dev.map((g) => g.reason)).toEqual(["unfinished", "ready", "unfinished", "unfinished"]);
    expect(gameAvailability(full(), { finished, production: true }).map((g) => g.id)).toEqual(["who-am-i"]);
    expect(gameAvailability(full(), { finished: { "who-am-i": true }, production: true }).map((g) => g.id)).toEqual(["who-am-i"]);
    expect(gameAvailability(full(), { finished: [], production: true })).toEqual([]);
  });

  it("asks for a download only with no signal and a game known not to be saved", () => {
    const downloaded = { "who-am-i": false };
    const offline = gameAvailability(full(), { offline: true, downloaded });
    expect(offline.map((g) => g.reason)).toEqual(["ready", "needs-download", "ready", "ready"]);
    expect(offline[1]!.message).toMatch(/signal/);
    expect(gameAvailability(full(), { offline: false, downloaded })[1]!.reason).toBe("ready");
    expect(gameAvailability(full(), { offline: true })[1]!.reason).toBe("ready");
  });

  it("leaves the catalog unchanged", () => {
    const source = full();
    const before = JSON.stringify(source);
    gameAvailability(source, { offline: true, downloaded: { concentration: false }, finished: [] });
    expect(JSON.stringify(source)).toBe(before);
  });
});

describe("gameShellReduce", () => {
  const context = { heroId: "hero-a", crewId: null };
  const run = (state: GameShellState, ...actions: GameShellAction[]) => actions.reduce(gameShellReduce, state);
  const ready = { id: "who-am-i" as const, available: true, message: "Ready to play!" };
  const start: GameShellAction = { type: "start", availability: ready };
  const playing = () => run(initialGameShell(context), { type: "open-picker" }, start, { type: "pending", id: "flip" });

  it("starts in Camp and opens the picker", () => {
    const first = initialGameShell(context);
    expect(first).toEqual({ screen: "camp", gameId: null, round: 0, context, pending: [], message: null });
    expect(run(first, { type: "open-picker" }).screen).toBe("picker");
  });

  it("starts once however many times the card is tapped", () => {
    const once = playing();
    expect(once).toMatchObject({ screen: "playing", gameId: "who-am-i", round: 1, pending: ["flip"] });
    expect(gameShellReduce(once, start)).toBe(once);
  });

  it("stays in the picker, saying why, for a game that cannot be played", () => {
    const state = run(initialGameShell(context), { type: "open-picker" }, {
      type: "start",
      availability: { id: "concentration", available: false, message: "Find more first." },
    });
    expect(state).toMatchObject({ screen: "picker", gameId: null, round: 0, message: "Find more first." });
  });

  it("steps back from a round to the picker to Camp, keeping the context", () => {
    const picker = run(playing(), { type: "back" });
    expect(picker).toMatchObject({ screen: "picker", gameId: null, pending: [], context });
    const camp = run(picker, { type: "back" });
    expect(camp).toMatchObject({ screen: "camp", context });
    expect(gameShellReduce(camp, { type: "back" })).toBe(camp);
  });

  it("drops the round's waiting actions on replay, exit and a change of crew", () => {
    expect(run(playing(), { type: "replay" })).toMatchObject({ screen: "playing", round: 2, pending: [] });
    expect(run(playing(), { type: "exit" })).toMatchObject({ screen: "camp", gameId: null, pending: [], context });
    const other = { heroId: "hero-a", crewId: "crew-2" };
    expect(run(playing(), { type: "crew-changed", context: other })).toMatchObject({
      screen: "picker", gameId: null, pending: [], context: other,
    });
    // The same crew again is no change.
    const same = playing();
    expect(gameShellReduce(same, { type: "crew-changed", context: { ...context } })).toBe(same);
    // A new round after leaving never reuses an old round's number.
    expect(run(playing(), { type: "back" }, start).round).toBe(2);
  });

  it("tracks pending actions only while a round is up, without touching the old state", () => {
    const state = playing();
    const before = JSON.stringify(state);
    expect(run(state, { type: "pending", id: "flip" }).pending).toEqual(["flip"]);
    expect(run(state, { type: "pending-done", id: "flip" }).pending).toEqual([]);
    expect(run(initialGameShell(context), { type: "pending", id: "late" }).pending).toEqual([]);
    expect(JSON.stringify(state)).toBe(before);
  });
});
