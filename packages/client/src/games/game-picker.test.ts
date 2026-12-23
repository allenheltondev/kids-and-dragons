import { describe, expect, it } from "vitest";
import {
  CAMP_GAMES,
  declaredFinished,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type CampGameDeclaration,
  type GameAvailability,
  type GameShellAction,
  type GameShellState,
  type PickerCatalog,
} from "./game-picker";

const e = (id: string, art: string | null = `/a/${id}.png`) => ({ id, name: id, art });
const rich: PickerCatalog = {
  creatures: [e("c1"), e("c2")],
  settings: [e("s1")],
  friends: [e("f1")],
  campPieces: [e("p1")],
  pictures: [e("c1"), e("c2"), e("f1")],
  buddy: null,
};
const by = (list: GameAvailability[], id: string) => list.find((g) => g.id === id)!;
const run = (state: GameShellState, ...actions: GameShellAction[]) => actions.reduce(gameShellReduce, state);

/** A sample game, as each real game will declare itself. */
const log: string[] = [];
const sample: CampGameDeclaration = {
  id: "who-am-i",
  finished: true,
  start: (ctx, round) => {
    log.push(`start:${ctx.crewId}:${round}`);
    return () => log.push(`stop:${round}`);
  },
};

describe("CAMP_GAMES", () => {
  it("lists the four games in order with art", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    for (const g of CAMP_GAMES) expect(g.art).toBeTruthy();
  });
});

describe("gameAvailability", () => {
  it("opens every game for a full catalog", () => {
    expect(gameAvailability(rich).every((g) => g.available && g.reason === "ready")).toBe(true);
  });
  it("explains missing discoveries without naming anything", () => {
    const list = gameAvailability({ creatures: [e("secret-dragon")], settings: [], friends: [], campPieces: [] });
    for (const g of list) {
      expect(g.reason).toBe("needs-discoveries");
      expect(g.message).not.toMatch(/secret-dragon/);
    }
  });
  it("applies the minima", () => {
    expect(by(gameAvailability({ ...rich, friends: [] }), "hide-and-seek").reason).toBe("needs-discoveries");
    expect(by(gameAvailability({ ...rich, creatures: [e("c1")] }), "who-am-i").reason).toBe("needs-discoveries");
    expect(by(gameAvailability({ ...rich, campPieces: [] }), "whats-missing").reason).toBe("needs-discoveries");
  });
  it("needs three distinct pictures, from creatures and friends when there is no pool", () => {
    const base = { creatures: [e("a", "/x"), e("b", "/x")], settings: [], friends: [e("f", "/y")], campPieces: [] };
    expect(by(gameAvailability(base), "concentration").available).toBe(false);
    expect(by(gameAvailability({ ...base, friends: [e("f", "/y"), e("g", "/z")] }), "concentration").available).toBe(true);
    expect(by(gameAvailability({ ...base, pictures: [e("p", "/1")] }), "concentration").available).toBe(false);
  });
  it("hides unfinished games in production and shows them unavailable elsewhere", () => {
    const finished = { "who-am-i": true };
    const dev = gameAvailability(rich, { finished: { ...finished, "hide-and-seek": false } });
    expect(by(dev, "hide-and-seek")).toMatchObject({ available: false, reason: "unfinished" });
    const prod = gameAvailability(rich, { finished: { "hide-and-seek": false }, production: true });
    expect(prod.map((g) => g.id)).toEqual(["who-am-i", "whats-missing", "concentration"]);
    expect(gameAvailability(rich, { finished: false, production: true })).toEqual([]);
  });
  it("asks for a download only offline and only when told it is missing", () => {
    expect(by(gameAvailability(rich, { offline: true, downloaded: { "who-am-i": false } }), "who-am-i").reason).toBe("needs-download");
    expect(by(gameAvailability(rich, { offline: false, downloaded: { "who-am-i": false } }), "who-am-i").reason).toBe("ready");
    expect(by(gameAvailability(rich, { offline: true }), "who-am-i").reason).toBe("ready");
  });
  it("does not mutate the catalog", () => {
    const copy = JSON.stringify(rich);
    gameAvailability(rich, { offline: true });
    expect(JSON.stringify(rich)).toBe(copy);
  });
});

describe("gameShellReduce", () => {
  const ctx = { heroId: "h1", crewId: "crew-a" };
  const games = gameAvailability(rich, { finished: { "hide-and-seek": false } });
  const start = (gameId: "who-am-i" | "hide-and-seek"): GameShellAction => ({ type: "start", gameId, availability: games });
  const playing = () => run(initialGameShell(ctx), { type: "open-picker" }, start("who-am-i"));

  it("goes camp, picker, playing and back again with context kept", () => {
    const s = playing();
    expect(s).toMatchObject({ screen: "playing", gameId: "who-am-i", round: 1, context: ctx });
    const picker = gameShellReduce(s, { type: "back" });
    expect(picker.screen).toBe("picker");
    expect(gameShellReduce(picker, { type: "back" })).toMatchObject({ screen: "camp", context: ctx });
  });
  it("ignores a repeated start of the playing game", () => {
    const s = playing();
    expect(gameShellReduce(s, start("who-am-i"))).toBe(s);
  });
  it("stays in the picker with the message for an unavailable game", () => {
    const s = run(initialGameShell(ctx), { type: "open-picker" }, start("hide-and-seek"));
    expect(s).toMatchObject({ screen: "picker", gameId: null, message: games[0]!.message });
  });
  it("replay starts a new round and clears pending", () => {
    const s = run(playing(), { type: "pending", id: "a" }, { type: "replay" });
    expect(s).toMatchObject({ round: 2, pending: [], screen: "playing" });
  });
  it("tracks pending actions once and clears them on back and exit", () => {
    const s = run(playing(), { type: "pending", id: "a" }, { type: "pending", id: "a" }, { type: "pending", id: "b" }, { type: "pending-done", id: "a" });
    expect(s.pending).toEqual(["b"]);
    expect(gameShellReduce(s, { type: "back" }).pending).toEqual([]);
    expect(gameShellReduce(s, { type: "exit" })).toMatchObject({ screen: "camp", pending: [], gameId: null });
  });
  it("ignores pending outside a round", () => {
    const s = initialGameShell(ctx);
    expect(gameShellReduce(s, { type: "pending", id: "a" })).toBe(s);
  });
  it("a crew change mid-round returns to the picker with the new context", () => {
    const next = { heroId: "h1", crewId: "crew-b" };
    const s = run(playing(), { type: "pending", id: "a" }, { type: "crew-changed", context: next });
    expect(s).toMatchObject({ screen: "picker", gameId: null, pending: [], context: next });
    expect(s.message).toBeTruthy();
  });
  it("a crew change in camp keeps the screen", () => {
    const next = { heroId: "h1", crewId: "crew-b" };
    expect(gameShellReduce(initialGameShell(ctx), { type: "crew-changed", context: next })).toMatchObject({ screen: "camp", context: next });
  });
  it("does not mutate the previous state", () => {
    const s = playing();
    const copy = JSON.stringify(s);
    run(s, { type: "pending", id: "a" }, { type: "replay" }, { type: "exit" });
    expect(JSON.stringify(s)).toBe(copy);
  });
});

describe("a sample game declaration", () => {
  it("declares itself finished and is stopped when its round ends", () => {
    expect(declaredFinished([sample])).toEqual({ "hide-and-seek": false, "who-am-i": true, "whats-missing": false, concentration: false });
    const stop = sample.start({ heroId: "h", crewId: "c" }, 1) as () => void;
    stop();
    expect(log).toEqual(["start:c:1", "stop:1"]);
  });
});
