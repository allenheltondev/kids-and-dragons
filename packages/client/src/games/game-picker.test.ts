/** The Camp Games picker's rules and shared round controls (#803). */

import { describe, expect, it } from "vitest";
import {
  CAMP_GAMES,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type GamePickerCatalog,
  type GameShellAction,
  type GameShellState,
} from "./game-picker";

const entry = (id: string) => ({ id, name: id, art: `/assets/${id}.png` });
const empty: GamePickerCatalog = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };
const full: GamePickerCatalog = {
  creatures: [entry("moth"), entry("toad")],
  settings: [entry("bridge")],
  friends: [entry("pip")],
  campPieces: [entry("awning")],
  buddy: null,
};
const byId = (catalog: GamePickerCatalog, options?: Parameters<typeof gameAvailability>[1]) =>
  Object.fromEntries(gameAvailability(catalog, options).map((g) => [g.id, g]));

describe("gameAvailability", () => {
  it("offers the four illustrated choices in order", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    for (const game of CAMP_GAMES) expect(game.title && game.blurb && game.art).toBeTruthy();
    expect(new Set(CAMP_GAMES.map((g) => g.art)).size).toBe(4);
  });

  it("is ready when each game has what it needs, and says what is missing when not", () => {
    expect(gameAvailability(full).map((g) => g.reason)).toEqual(["ready", "ready", "ready", "ready"]);
    for (const game of gameAvailability(empty)) {
      expect(game).toMatchObject({ available: false, reason: "needs-discoveries" });
      expect(game.message).toMatch(/Then you can play/);
    }
  });

  it("holds each minimum", () => {
    expect(byId({ ...full, settings: [] })["hide-and-seek"]!.available).toBe(false);
    expect(byId({ ...full, friends: [] })["hide-and-seek"]!.available).toBe(false);
    expect(byId({ ...full, creatures: [entry("moth")] })["who-am-i"]!.available).toBe(false);
    expect(byId({ ...full, campPieces: [] })["whats-missing"]!.available).toBe(false);
  });

  it("counts distinct pictures, from the pictures pool when there is one", () => {
    const three = (catalog: GamePickerCatalog) => byId(catalog)["concentration"]!.available;
    expect(three(full)).toBe(true); // no `pictures`: two creatures and a friend
    expect(three({ ...full, pictures: [] })).toBe(true);
    expect(three({ ...full, pictures: [entry("a"), entry("b")] })).toBe(false);
    expect(three({ ...full, friends: [{ ...entry("pip"), art: entry("moth").art }] })).toBe(false);
    expect(three({ ...empty, pictures: [entry("a"), entry("b"), { id: "rope", name: "Rope", art: null, icon: "rope" }] })).toBe(true);
  });

  it("names nothing in any message", () => {
    const secret: GamePickerCatalog = { ...empty, creatures: [{ id: "creature.secret", name: "Zyzzyx", art: null }] };
    expect(JSON.stringify(gameAvailability(secret))).not.toMatch(/Zyzzyx|creature\.secret/);
  });

  it("leaves unfinished games out of production, and shows them waiting elsewhere", () => {
    const finished = ["who-am-i"];
    expect(gameAvailability(full, { finished, production: true }).map((g) => g.id)).toEqual(["who-am-i"]);
    expect(gameAvailability(full, { finished: { "who-am-i": true }, production: true }).map((g) => g.id)).toEqual(["who-am-i"]);
    expect(gameAvailability(full, { production: true })).toEqual([]);
    expect(gameAvailability(full, { finished }).map((g) => g.reason)).toEqual(["unfinished", "ready", "unfinished", "unfinished"]);
  });

  it("asks for a download only with no signal and a game that is not saved", () => {
    const downloaded = { "who-am-i": false };
    expect(byId(full, { offline: true, downloaded })["who-am-i"]).toMatchObject({ available: false, reason: "needs-download" });
    expect(byId(full, { offline: false, downloaded })["who-am-i"]!.reason).toBe("ready");
    expect(byId(full, { offline: true })["who-am-i"]!.reason).toBe("ready");
    expect(byId(full, { offline: true, downloaded })["concentration"]!.reason).toBe("ready");
  });

  it("leaves the catalog unchanged", () => {
    const before = JSON.stringify(full);
    gameAvailability(full, { offline: true });
    expect(JSON.stringify(full)).toBe(before);
  });
});

describe("gameShellReduce", () => {
  const context = { heroId: "hero-a", crewId: null };
  const run = (state: GameShellState, ...actions: GameShellAction[]) => actions.reduce(gameShellReduce, state);
  const sample = { id: "who-am-i", available: true, message: "Ready to play!" } as const;
  const start: GameShellAction = { type: "start", availability: sample };
  const playing = () => run(initialGameShell(context), { type: "open-picker" }, start);

  it("starts in camp", () => {
    expect(initialGameShell()).toEqual({
      screen: "camp", gameId: null, round: 0, context: { heroId: null, crewId: null }, pending: [], message: null,
    });
  });

  it("ignores a repeated start of the game under way", () => {
    const state = run(playing(), { type: "pending", id: "deal" });
    expect(gameShellReduce(state, start)).toBe(state);
    expect(state.round).toBe(1);
  });

  it("stays in the picker, saying why, for a game that cannot be played", () => {
    const state = run(initialGameShell(context), { type: "open-picker" }, {
      type: "start", availability: { id: "who-am-i", available: false, message: "Meet two creatures." },
    });
    expect(state).toMatchObject({ screen: "picker", gameId: null, round: 0, message: "Meet two creatures." });
  });

  it("steps back to the picker and then to camp, keeping the context", () => {
    const picker = run(playing(), { type: "pending", id: "deal" }, { type: "back" });
    expect(picker).toMatchObject({ screen: "picker", gameId: null, pending: [], context });
    const camp = gameShellReduce(picker, { type: "back" });
    expect(camp).toMatchObject({ screen: "camp", context });
    expect(gameShellReduce(camp, { type: "back" })).toBe(camp);
  });

  it("drops pending actions on replay, exit and a change of crew", () => {
    const waiting = run(playing(), { type: "pending", id: "deal" }, { type: "pending", id: "flip" });
    expect(gameShellReduce(waiting, { type: "pending-done", id: "deal" }).pending).toEqual(["flip"]);
    expect(gameShellReduce(waiting, { type: "replay" })).toMatchObject({ screen: "playing", round: 2, pending: [] });
    expect(gameShellReduce(waiting, { type: "exit" })).toMatchObject({ screen: "camp", gameId: null, pending: [], context });
    const other = { heroId: "hero-a", crewId: "crew-2" };
    expect(gameShellReduce(waiting, { type: "crew-changed", context: other })).toMatchObject({
      screen: "picker", gameId: null, pending: [], context: other,
    });
  });

  it("takes no pending action once no round is under way", () => {
    const camp = run(playing(), { type: "exit" });
    expect(gameShellReduce(camp, { type: "pending", id: "late" })).toBe(camp);
  });

  it("never changes the state it was given", () => {
    const state = playing();
    const before = JSON.stringify(state);
    run(state, { type: "pending", id: "a" }, { type: "replay" }, { type: "back" });
    expect(JSON.stringify(state)).toBe(before);
  });
});
