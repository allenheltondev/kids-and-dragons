import { describe, expect, it } from "vitest";
import { CAMP_GAMES, gameAvailability, gameShellReduce, initialGameShell } from "./game-picker";
import type { GameAvailability, GameShellAction, GameShellState } from "./game-picker";

const e = (id: string, art: string | null = `/a/${id}.png`) => ({ id, name: id, art });
const full = {
  creatures: [e("c1"), e("c2")],
  settings: [e("s1")],
  friends: [e("f1")],
  campPieces: [e("p1")],
  pictures: [e("c1"), e("c2"), e("f1")],
  buddy: null,
};
const empty = { creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null };
const run = (state: GameShellState, ...actions: GameShellAction[]) => actions.reduce(gameShellReduce, state);
const sample = (over: Partial<GameAvailability> = {}): GameAvailability => ({
  ...CAMP_GAMES[0]!, available: true, reason: "ready", message: "Ready to play!", ...over,
});

describe("gameAvailability", () => {
  it("lists the four games in order, each with art", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(gameAvailability(full).every((g) => g.available && g.reason === "ready")).toBe(true);
  });
  it("explains missing discoveries without naming anything", () => {
    const games = gameAvailability(empty);
    expect(games.every((g) => g.reason === "needs-discoveries" && !g.available && g.message.length > 0)).toBe(true);
    expect(gameAvailability({ ...full, creatures: [e("c1")], pictures: [] }).find((g) => g.id === "who-am-i")?.reason).toBe("needs-discoveries");
  });
  it("needs a visited setting and a friend for hide and seek", () => {
    expect(gameAvailability({ ...full, settings: [] })[0]?.available).toBe(false);
    expect(gameAvailability({ ...full, friends: [] })[0]?.available).toBe(false);
  });
  it("counts distinct pictures for concentration, falling back without a pictures field", () => {
    const { pictures: _p, ...noPictures } = full;
    expect(gameAvailability(noPictures).find((g) => g.id === "concentration")?.available).toBe(true);
    expect(gameAvailability({ ...full, pictures: [e("a", "/x"), e("b", "/x"), e("c", "/y")] }).find((g) => g.id === "concentration")?.available).toBe(false);
  });
  it("hides unfinished games in production and shows them unavailable otherwise", () => {
    expect(gameAvailability(full, { finished: ["who-am-i"], production: true }).map((g) => g.id)).toEqual(["who-am-i"]);
    const dev = gameAvailability(full, { finished: ["who-am-i"] });
    expect(dev).toHaveLength(4);
    expect(dev[0]).toMatchObject({ reason: "unfinished", available: false });
  });
  it("asks for a download only offline and only when it is false", () => {
    expect(gameAvailability(full, { offline: true, downloaded: { "who-am-i": false } })[1]?.reason).toBe("needs-download");
    expect(gameAvailability(full, { offline: false, downloaded: { "who-am-i": false } })[1]?.reason).toBe("ready");
    expect(gameAvailability(full, { offline: true, downloaded: {} })[1]?.reason).toBe("ready");
  });
  it("does not mutate the catalog", () => {
    const copy = JSON.stringify(full);
    gameAvailability(full, { offline: true });
    expect(JSON.stringify(full)).toBe(copy);
  });
});

describe("gameShellReduce with a sample game", () => {
  const ctx = { heroId: "h1", crewId: "red" };
  const playing = () => run(initialGameShell(ctx), { type: "open-picker" }, { type: "start", gameId: "hide-and-seek", availability: [sample()] });

  it("starts in camp, opens the picker and starts a game", () => {
    expect(initialGameShell(ctx).screen).toBe("camp");
    expect(playing()).toMatchObject({ screen: "playing", gameId: "hide-and-seek", round: 1, context: ctx });
  });
  it("ignores a repeated start of the playing game", () => {
    const s = playing();
    expect(gameShellReduce(s, { type: "start", gameId: "hide-and-seek", availability: [sample()] })).toBe(s);
  });
  it("keeps an unavailable game in the picker with its message", () => {
    const s = run(initialGameShell(ctx), { type: "open-picker" }, { type: "start", gameId: "hide-and-seek", availability: [sample({ available: false, reason: "needs-discoveries", message: "Find more!" })] });
    expect(s).toMatchObject({ screen: "picker", message: "Find more!" });
  });
  it("goes back from playing to picker to camp, keeping the context", () => {
    const picker = gameShellReduce(playing(), { type: "back" });
    expect(picker.screen).toBe("picker");
    const camp = gameShellReduce(picker, { type: "back" });
    expect(camp).toMatchObject({ screen: "camp", context: ctx });
  });
  it("clears pending round actions on replay, exit, back and crew change", () => {
    const withPending = () => run(playing(), { type: "pending", id: "reveal" }, { type: "pending", id: "reveal" }, { type: "pending", id: "timer" });
    expect(withPending().pending).toEqual(["reveal", "timer"]);
    expect(run(withPending(), { type: "pending-done", id: "reveal" }).pending).toEqual(["timer"]);
    const replayed = gameShellReduce(withPending(), { type: "replay" });
    expect(replayed).toMatchObject({ pending: [], round: 2, screen: "playing" });
    expect(gameShellReduce(withPending(), { type: "exit" })).toMatchObject({ pending: [], screen: "camp" });
    expect(gameShellReduce(withPending(), { type: "back" }).pending).toEqual([]);
    const next = { heroId: "h1", crewId: "blue" };
    const changed = gameShellReduce(withPending(), { type: "crew-changed", context: next });
    expect(changed).toMatchObject({ pending: [], screen: "picker", context: next });
    expect(changed.message).not.toBe("");
  });
  it("does not queue pending actions outside a round", () => {
    expect(gameShellReduce(initialGameShell(ctx), { type: "pending", id: "x" }).pending).toEqual([]);
  });
  it("takes a new crew in camp without leaving it", () => {
    const next = { heroId: "h1", crewId: "blue" };
    expect(gameShellReduce(initialGameShell(ctx), { type: "crew-changed", context: next })).toMatchObject({ screen: "camp", context: next });
  });
});
