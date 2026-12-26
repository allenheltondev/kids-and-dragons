/** The Camp Games picker's rules and the shared round controls (#803). */

import { describe, expect, it } from "vitest";
import {
  CAMP_GAMES,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type GameAvailability,
  type GameCatalogEntry,
  type GameCatalogShape,
  type GameShellAction,
  type GameShellState,
} from "./game-picker";

const thing = (id: string, art: string | null = `/assets/${id}.png`): GameCatalogEntry => ({ id, name: `Name of ${id}`, art });
const catalog = (over: Partial<GameCatalogShape> = {}): GameCatalogShape => ({
  creatures: [], settings: [], friends: [], campPieces: [], buddy: null, ...over,
});
const full = catalog({
  creatures: [thing("moss"), thing("wisp")],
  settings: [thing("bridge")],
  friends: [thing("pip")],
  campPieces: [thing("awning")],
});
const reasons = (cards: GameAvailability[]) => Object.fromEntries(cards.map((c) => [c.id, c.reason]));

describe("gameAvailability (#803)", () => {
  it("lists the four games in order", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(gameAvailability(full).map((c) => c.id)).toEqual(CAMP_GAMES.map((g) => g.id));
    for (const game of CAMP_GAMES) expect(game.art && game.title && game.blurb).toBeTruthy();
  });

  it("needs discoveries for each game, without a `pictures` field", () => {
    expect(reasons(gameAvailability(catalog()))).toEqual({
      "hide-and-seek": "needs-discoveries", "who-am-i": "needs-discoveries",
      "whats-missing": "needs-discoveries", concentration: "needs-discoveries",
    });
    expect(gameAvailability(full).every((c) => c.available && c.reason === "ready")).toBe(true);
    const only = (over: Partial<GameCatalogShape>) => reasons(gameAvailability(catalog(over)));
    expect(only({ settings: [thing("bridge")] })["hide-and-seek"]).toBe("needs-discoveries");
    expect(only({ friends: [thing("pip")] })["hide-and-seek"]).toBe("needs-discoveries");
    expect(only({ creatures: [thing("moss")] })["who-am-i"]).toBe("needs-discoveries");
    expect(only({ campPieces: [thing("awning")] })["whats-missing"]).toBe("ready");
  });

  it("counts distinct pictures, from the pool when there is one", () => {
    const deal = (over: Partial<GameCatalogShape>) => reasons(gameAvailability(catalog(over))).concentration;
    expect(deal({ creatures: [thing("a"), thing("b")], friends: [thing("c")] })).toBe("ready");
    expect(deal({ creatures: [thing("a"), thing("b")], friends: [thing("c", "/assets/a.png")] })).toBe("needs-discoveries");
    expect(deal({ pictures: [], creatures: [thing("a"), thing("b"), thing("c")] })).toBe("ready");
    expect(deal({ pictures: [thing("a")], creatures: [thing("a"), thing("b"), thing("c")] })).toBe("needs-discoveries");
    expect(deal({ pictures: [thing("a"), thing("b"), { ...thing("c", null), icon: "rope" }] })).toBe("ready");
  });

  it("leaves unfinished games out in production, and says so elsewhere", () => {
    expect(gameAvailability(full, { finished: ["who-am-i"], production: true }).map((c) => c.id)).toEqual(["who-am-i"]);
    expect(reasons(gameAvailability(full, { finished: ["who-am-i"] }))).toEqual({
      "hide-and-seek": "unfinished", "who-am-i": "ready", "whats-missing": "unfinished", concentration: "unfinished",
    });
  });

  it("asks for a download only offline, for a game that is not here", () => {
    const downloaded = { "who-am-i": false };
    expect(reasons(gameAvailability(full, { downloaded }))["who-am-i"]).toBe("ready");
    expect(reasons(gameAvailability(full, { offline: true }))["who-am-i"]).toBe("ready");
    expect(reasons(gameAvailability(full, { offline: true, downloaded }))["who-am-i"]).toBe("needs-download");
    expect(reasons(gameAvailability(catalog(), { offline: true, downloaded }))["who-am-i"]).toBe("needs-download");
  });

  it("never names anything from the catalog in its words, and changes nothing", () => {
    const some = catalog({ creatures: [thing("secretbeast")], settings: [thing("secretplace")] });
    const before = JSON.stringify(some);
    const messages = gameAvailability(some).map((c) => c.message).join(" ");
    expect(messages).not.toMatch(/secret|Name of/);
    expect(JSON.stringify(some)).toBe(before);
  });
});

const ready = (id: GameAvailability["id"] = "who-am-i") => ({ id, available: true, message: "Ready to play!" });
const run = (state: GameShellState, ...actions: GameShellAction[]) => actions.reduce(gameShellReduce, state);
const context = { heroId: "hero-a", crewId: null };
const playing = () => run(initialGameShell(context), { type: "open-picker" }, { type: "start", availability: ready() });

describe("gameShellReduce (#803)", () => {
  it("starts once, however often it is asked", () => {
    const state = playing();
    expect(state).toMatchObject({ screen: "playing", gameId: "who-am-i", round: 1 });
    expect(run(state, { type: "start", availability: ready() })).toBe(state);
  });

  it("stays in the picker with the reason when a game cannot be played", () => {
    const state = run(initialGameShell(context), { type: "open-picker" }, {
      type: "start", availability: { id: "who-am-i", available: false, message: "Meet two creatures." },
    });
    expect(state).toMatchObject({ screen: "picker", gameId: null, message: "Meet two creatures.", round: 0 });
  });

  it("goes back a screen at a time, keeping whose book it is", () => {
    const picker = run(playing(), { type: "back" });
    expect(picker).toMatchObject({ screen: "picker", gameId: null, context });
    const camp = run(picker, { type: "back" });
    expect(camp).toMatchObject({ screen: "camp", context });
    expect(run(camp, { type: "back" })).toBe(camp);
  });

  it("drops pending actions on replay, exit, back and a crew change", () => {
    const busy = run(playing(), { type: "pending", id: "flip" });
    expect(busy.pending).toEqual(["flip"]);
    expect(run(busy, { type: "pending-done", id: "flip" }).pending).toEqual([]);
    expect(run(busy, { type: "replay" })).toMatchObject({ screen: "playing", round: 2, pending: [] });
    expect(run(busy, { type: "exit" })).toMatchObject({ screen: "camp", gameId: null, pending: [], context });
    expect(run(busy, { type: "back" }).pending).toEqual([]);
    const other = { heroId: "hero-a", crewId: "crew-2" };
    expect(run(busy, { type: "crew-changed", context: other })).toMatchObject({ screen: "picker", gameId: null, pending: [], context: other });
    // The same crew again is no change.
    expect(run(busy, { type: "crew-changed", context: { ...context } })).toBe(busy);
    // Nothing is pending where no round is on.
    expect(run(initialGameShell(), { type: "pending", id: "late" }).pending).toEqual([]);
  });
});
