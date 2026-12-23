import { describe, expect, it } from "vitest";
import { CAMP_GAMES, gameAvailability, gameShellReduce, initialGameShell, type GameShellState } from "./game-picker";

const e = (id: string, art = `/a/${id}.png`) => ({ id, name: id, art });
const full = {
  creatures: [e("c1"), e("c2")],
  settings: [e("s1")],
  friends: [e("f1")],
  campPieces: [e("p1")],
  pictures: [e("c1"), e("c2"), e("f1")],
  buddy: null,
};
const empty = { creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null };
const ids = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"];

describe("gameAvailability", () => {
  it("lists four games in order", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(ids);
    expect(gameAvailability(full).map((g) => [g.id, g.available, g.reason])).toEqual(ids.map((id) => [id, true, "ready"]));
  });
  it("needs discoveries, kindly, without naming anything", () => {
    const out = gameAvailability(empty);
    expect(out.every((g) => g.reason === "needs-discoveries" && !g.available && g.message.length > 0)).toBe(true);
    const sparse = gameAvailability({ ...full, settings: [], creatures: [e("c1")], campPieces: [], pictures: [e("x"), e("x")] });
    expect(sparse.every((g) => g.reason === "needs-discoveries")).toBe(true);
    expect(sparse.map((g) => g.message).join(" ")).not.toMatch(/c1|x\b/);
  });
  it("builds concentration's pool from creatures and friends when pictures is absent", () => {
    const { pictures: _p, ...noPictures } = full;
    expect(gameAvailability(noPictures)[3]?.reason).toBe("ready");
    expect(gameAvailability({ ...noPictures, friends: [] })[3]?.reason).toBe("needs-discoveries");
  });
  it("asks for a download only offline and only when false", () => {
    expect(gameAvailability(full, { offline: true, downloaded: { "who-am-i": false } })[1]?.reason).toBe("needs-download");
    expect(gameAvailability(full, { offline: false, downloaded: { "who-am-i": false } })[1]?.reason).toBe("ready");
    expect(gameAvailability(full, { offline: true, downloaded: {} })[1]?.reason).toBe("ready");
  });
  it("hides unfinished games in production and shows them unavailable otherwise", () => {
    const finished = { "who-am-i": true };
    expect(gameAvailability(full, { finished, production: true }).map((g) => g.id)).toEqual(["who-am-i"]);
    const dev = gameAvailability(full, { finished });
    expect(dev).toHaveLength(4);
    expect(dev[0]).toMatchObject({ reason: "unfinished", available: false });
  });
  it("does not mutate the catalog", () => {
    const copy = JSON.stringify(full);
    gameAvailability(full);
    expect(JSON.stringify(full)).toBe(copy);
  });
});

describe("gameShellReduce", () => {
  const ready = gameAvailability(full);
  const blocked = gameAvailability(empty);
  const ctx = { heroId: "h1", crewId: "c1" };
  const playing = (): GameShellState => {
    let s = initialGameShell(ctx);
    s = gameShellReduce(s, { type: "open-picker" });
    return gameShellReduce(s, { type: "start", availability: ready, gameId: "who-am-i" });
  };

  it("starts, ignores a repeated start, and replays", () => {
    const s = playing();
    expect(s).toMatchObject({ screen: "playing", gameId: "who-am-i", round: 1 });
    expect(gameShellReduce(s, { type: "start", availability: ready, gameId: "who-am-i" })).toBe(s);
    expect(gameShellReduce(gameShellReduce(s, { type: "pending", id: "t" }), { type: "replay" })).toMatchObject({ round: 2, pending: [] });
  });
  it("keeps an unavailable game in the picker with its message", () => {
    const s = gameShellReduce(gameShellReduce(initialGameShell(ctx), { type: "open-picker" }), { type: "start", availability: blocked, gameId: "who-am-i" });
    expect(s.screen).toBe("picker");
    expect(s.message).toBe(blocked[1]?.message);
  });
  it("goes back playing to picker to camp, keeping context", () => {
    let s = gameShellReduce(playing(), { type: "back" });
    expect(s).toMatchObject({ screen: "picker", context: ctx });
    s = gameShellReduce(s, { type: "back" });
    expect(s).toMatchObject({ screen: "camp", context: ctx });
  });
  it("clears pending on exit and crew change, returning to the picker with the new crew", () => {
    const withPending = gameShellReduce(playing(), { type: "pending", id: "flip" });
    expect(withPending.pending).toEqual(["flip"]);
    expect(gameShellReduce(withPending, { type: "pending-done", id: "flip" }).pending).toEqual([]);
    expect(gameShellReduce(withPending, { type: "exit" })).toMatchObject({ screen: "camp", pending: [] });
    const moved = gameShellReduce(withPending, { type: "crew-changed", context: { heroId: "h1", crewId: "c2" } });
    expect(moved).toMatchObject({ screen: "picker", pending: [], context: { crewId: "c2" } });
  });
});
