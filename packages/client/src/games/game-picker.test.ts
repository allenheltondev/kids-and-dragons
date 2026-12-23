/**
 * The Camp Games picker and round shell (#803). A sample game — one of the
 * declared four, marked finished and ready — stands in for a real game, so
 * the shell is proven before any game's play screen lands.
 */

import { describe, expect, it } from "vitest";
import {
  CAMP_GAMES,
  FINISHED_CAMP_GAMES,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type CampGameAvailability,
  type GameAvailabilityCatalog,
  type GameShellState,
} from "./game-picker";

const entry = (id: string, art: string | null = `/assets/${id}.png`) => ({ id, name: id, art });

/** A catalog with everything every game needs. */
function richCatalog(): GameAvailabilityCatalog {
  return {
    creatures: [entry("creature.a"), entry("creature.b")],
    settings: [entry("place.a")],
    friends: [entry("friend.a")],
    campPieces: [entry("piece.a")],
    pictures: [entry("creature.a"), entry("creature.b"), entry("friend.a")],
    buddy: entry("friend.a"),
  };
}

/** The sample game: hide-and-seek, finished and ready, as gameAvailability returns it. */
function sampleGame(overrides: Partial<CampGameAvailability> = {}): CampGameAvailability {
  const found = gameAvailability(richCatalog(), { finished: ["hide-and-seek"] }).find((g) => g.id === "hide-and-seek");
  if (!found) throw new Error("sample game missing");
  return { ...found, ...overrides };
}

describe("CAMP_GAMES (#803)", () => {
  it("declares the four games in order, each with id, title, blurb and art", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    for (const game of CAMP_GAMES) {
      expect(Object.keys(game).sort()).toEqual(["art", "blurb", "id", "title"]);
      expect(game.title.length).toBeGreaterThan(0);
      expect(game.blurb.length).toBeGreaterThan(0);
      expect(typeof game.art).toBe("string");
      expect(game.art.length).toBeGreaterThan(0);
    }
  });

  it("lands the shell first: no game is finished yet", () => {
    expect(FINISHED_CAMP_GAMES).toEqual([]);
  });
});

describe("gameAvailability (#803)", () => {
  it("readies every game whose pool meets its minimum", () => {
    const availability = gameAvailability(richCatalog());
    expect(availability.map((g) => [g.id, g.available, g.reason])).toEqual([
      ["hide-and-seek", true, "ready"],
      ["who-am-i", true, "ready"],
      ["whats-missing", true, "ready"],
      ["concentration", true, "ready"],
    ]);
    for (const game of availability) {
      expect(game.message).toBe("Ready to play!");
      expect(game.title).toBe(CAMP_GAMES.find((g) => g.id === game.id)?.title);
    }
  });

  it("explains a short pool in kid-friendly words that name no undiscovered content", () => {
    const empty = gameAvailability({});
    expect(empty.map((g) => g.reason)).toEqual([
      "needs-discoveries",
      "needs-discoveries",
      "needs-discoveries",
      "needs-discoveries",
    ]);
    for (const game of empty) {
      expect(game.available).toBe(false);
      expect(game.message.length).toBeGreaterThan(0);
      // No undiscovered content is named: no entry id or name from any catalog.
      expect(game.message).not.toMatch(/creature\.|place\.|friend\.|piece\./);
    }
    // Each game asks for what it actually needs.
    expect(gameAvailability({ settings: [entry("place.a")] })[0]?.reason).toBe("needs-discoveries"); // no friend
    expect(gameAvailability({ friends: [entry("friend.a")] })[0]?.reason).toBe("needs-discoveries"); // no setting
    expect(gameAvailability({ settings: [entry("place.a")], friends: [entry("friend.a")] })[0]?.reason).toBe("ready");
    expect(gameAvailability({ creatures: [entry("creature.a")] })[1]?.reason).toBe("needs-discoveries"); // one creature
    expect(gameAvailability({ campPieces: [] })[2]?.reason).toBe("needs-discoveries");
    expect(gameAvailability({ campPieces: [entry("piece.a")] })[2]?.reason).toBe("ready");
  });

  it("deals concentration from the catalog's pictures when it has any", () => {
    const catalog = { ...richCatalog(), pictures: [entry("a", "/one.png"), entry("b", "/two.png")] };
    expect(gameAvailability(catalog)[3]?.reason).toBe("needs-discoveries"); // only two pictures
    const three = { ...catalog, pictures: [entry("a", "/one.png"), entry("b", "/two.png"), entry("c", "/one.png")] };
    // Two entries sharing one picture count once: still only two distinct.
    expect(gameAvailability(three)[3]?.reason).toBe("needs-discoveries");
    const distinct = {
      ...catalog,
      pictures: [entry("a", "/one.png"), entry("b", "/two.png"), entry("c", "/three.png")],
    };
    expect(gameAvailability(distinct)[3]?.reason).toBe("ready");
  });

  it("falls back to the creatures and friends when the catalog has no pictures field", () => {
    // The reviewer's fixture shape: no `pictures` key at all.
    const noPictures: GameAvailabilityCatalog = {
      creatures: [entry("creature.a", "/a.png"), entry("creature.b", "/b.png")],
      friends: [entry("friend.a", "/c.png")],
    };
    expect(gameAvailability(noPictures)[3]?.reason).toBe("ready");
    const twoPictures: GameAvailabilityCatalog = {
      creatures: [entry("creature.a", "/a.png"), entry("creature.b", "/a.png")], // one shared picture
      friends: [entry("friend.a", "/b.png")],
    };
    expect(gameAvailability(twoPictures)[3]?.reason).toBe("needs-discoveries");
    // An empty pictures array falls back the same way.
    expect(gameAvailability({ ...noPictures, pictures: [] })[3]?.reason).toBe("ready");
    // Entries with no picture count for nothing.
    expect(gameAvailability({ creatures: [entry("a", null), entry("b", null), entry("c", null)] })[3]?.reason).toBe(
      "needs-discoveries",
    );
  });

  it("hides unfinished games in production and shows them unavailable elsewhere", () => {
    const options = { finished: ["hide-and-seek"] };
    const dev = gameAvailability(richCatalog(), options);
    expect(dev.map((g) => g.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(dev.slice(1).every((g) => g.reason === "unfinished" && !g.available)).toBe(true);
    expect(dev.slice(1).every((g) => g.message.length > 0)).toBe(true);

    const production = gameAvailability(richCatalog(), { ...options, production: true });
    expect(production.map((g) => g.id)).toEqual(["hide-and-seek"]);

    // A record marks a game unfinished with `false`; an absent key stays finished.
    const record = gameAvailability(richCatalog(), { finished: { "who-am-i": false }, production: true });
    expect(record.map((g) => g.id)).toEqual(["hide-and-seek", "whats-missing", "concentration"]);
    // A boolean marks all games one way.
    expect(gameAvailability(richCatalog(), { finished: false, production: true })).toEqual([]);
    expect(gameAvailability(richCatalog(), { finished: true }).every((g) => g.reason !== "unfinished")).toBe(true);
    // Absent: every game counts as finished, so the minima decide.
    expect(gameAvailability(richCatalog()).every((g) => g.reason !== "unfinished")).toBe(true);
  });

  it("says needs-download only offline, and only when the game was not saved", () => {
    const catalog = richCatalog();
    const notSaved = { downloaded: { "hide-and-seek": false } };
    expect(gameAvailability(catalog, { offline: true, ...notSaved })[0]?.reason).toBe("needs-download");
    expect(gameAvailability(catalog, { offline: true, ...notSaved })[0]?.message.length).toBeGreaterThan(0);
    // Online, the same unsaved game is fine.
    expect(gameAvailability(catalog, { offline: false, ...notSaved })[0]?.reason).toBe("ready");
    expect(gameAvailability(catalog, notSaved)[0]?.reason).toBe("ready");
    // Offline but saved (or unknown) is fine.
    expect(gameAvailability(catalog, { offline: true, downloaded: { "hide-and-seek": true } })[0]?.reason).toBe("ready");
    expect(gameAvailability(catalog, { offline: true })[0]?.reason).toBe("ready");
    // Only the unsaved game says so.
    const reasons = gameAvailability(catalog, { offline: true, ...notSaved }).map((g) => g.reason);
    expect(reasons).toEqual(["needs-download", "ready", "ready", "ready"]);
  });

  it("decides unfinished before download before discoveries", () => {
    const short = { creatures: [entry("creature.a")] };
    // Unfinished beats everything: shown unavailable outside production.
    expect(gameAvailability(short, { finished: [], offline: true, downloaded: { "who-am-i": false } })[1]?.reason).toBe(
      "unfinished",
    );
    // Download beats a short pool.
    expect(gameAvailability(short, { offline: true, downloaded: { "who-am-i": false } })[1]?.reason).toBe(
      "needs-download",
    );
    // A short pool online is discoveries.
    expect(gameAvailability(short)[1]?.reason).toBe("needs-discoveries");
  });

  it("reads a partial or missing catalog as empty, and never mutates what it is given", () => {
    expect(gameAvailability(null).every((g) => g.reason === "needs-discoveries")).toBe(true);
    expect(gameAvailability(undefined)[0]?.available).toBe(false);

    const catalog = richCatalog();
    const before = JSON.stringify(catalog);
    const first = gameAvailability(catalog, { finished: ["hide-and-seek"], offline: true, downloaded: { "who-am-i": false } });
    expect(JSON.stringify(catalog)).toBe(before);
    // Fresh objects every call: mutating a result changes nothing elsewhere.
    first[0]!.message = "changed";
    first.pop();
    const second = gameAvailability(catalog);
    expect(second).toHaveLength(4);
    expect(second[0]?.message).toBe("Ready to play!");
  });
});

describe("the round shell (#803)", () => {
  const context = { heroId: "hero-a", crewId: "crew-1" };

  const playing = (overrides: Partial<GameShellState> = {}): GameShellState => ({
    ...gameShellReduce(gameShellReduce(initialGameShell(context), { type: "open-picker" }), {
      type: "start",
      availability: sampleGame(),
    }),
    ...overrides,
  });

  it("starts at camp with the given book context", () => {
    expect(initialGameShell()).toEqual({
      screen: "camp",
      gameId: null,
      round: 0,
      context: { heroId: null, crewId: null },
      pending: [],
      message: null,
    });
    expect(initialGameShell(context).context).toEqual(context);
    expect(initialGameShell({ heroId: "hero-a" }).context).toEqual({ heroId: "hero-a", crewId: null });
  });

  it("opens the picker from camp, and nowhere else", () => {
    const atCamp = initialGameShell(context);
    const picker = gameShellReduce(atCamp, { type: "open-picker" });
    expect(picker.screen).toBe("picker");
    expect(picker.context).toEqual(context);
    expect(gameShellReduce(picker, { type: "open-picker" })).toBe(picker); // already there
    expect(gameShellReduce(playing(), { type: "open-picker" }).screen).toBe("playing"); // not mid-round
  });

  it("starts the sample game, and treats a repeated start of the playing game as a no-op", () => {
    const started = playing();
    expect(started.screen).toBe("playing");
    expect(started.gameId).toBe("hide-and-seek");
    expect(started.round).toBe(1);
    expect(started.pending).toEqual([]);
    expect(started.message).toBeNull();
    // A repeated start changes nothing at all.
    expect(gameShellReduce(started, { type: "start", availability: sampleGame() })).toBe(started);
    // Starting a different game switches to it at round 1.
    const other = gameShellReduce(started, {
      type: "start",
      availability: sampleGame({ id: "who-am-i", title: "Who Am I?" }),
    });
    expect(other.gameId).toBe("who-am-i");
    expect(other.round).toBe(1);
    expect(other.screen).toBe("playing");
  });

  it("keeps an unavailable game in the picker with its message", () => {
    const unavailable = sampleGame({ available: false, reason: "needs-discoveries", message: "Come back later!" });
    const picker = gameShellReduce(initialGameShell(context), { type: "open-picker" });
    const stayed = gameShellReduce(picker, { type: "start", availability: unavailable });
    expect(stayed.screen).toBe("picker");
    expect(stayed.message).toBe("Come back later!");
    expect(stayed.gameId).toBeNull();
    expect(stayed.round).toBe(0);
  });

  it("walks back playing→picker→camp without losing the book context", () => {
    const started = playing();
    const picker = gameShellReduce(started, { type: "back" });
    expect(picker.screen).toBe("picker");
    expect(picker.context).toEqual(context);
    expect(picker.gameId).toBe("hide-and-seek"); // offered again
    const camp = gameShellReduce(picker, { type: "back" });
    expect(camp.screen).toBe("camp");
    expect(camp.context).toEqual(context);
    expect(gameShellReduce(camp, { type: "back" })).toBe(camp); // now nowhere to go
  });

  it("counts rounds across back and replay", () => {
    const started = playing();
    const again = gameShellReduce(gameShellReduce(started, { type: "back" }), {
      type: "start",
      availability: sampleGame(),
    });
    expect(again.round).toBe(2);
    const replayed = gameShellReduce(again, { type: "replay" });
    expect(replayed.round).toBe(3);
    expect(replayed.screen).toBe("playing");
    expect(gameShellReduce(initialGameShell(context), { type: "replay" })).toEqual(initialGameShell(context));
  });

  it("cleans up pending round actions on exit, replay and crew change", () => {
    const withPending = gameShellReduce(gameShellReduce(playing(), { type: "pending", id: "flip-1" }), {
      type: "pending",
      id: "flip-2",
    });
    expect(withPending.pending).toEqual(["flip-1", "flip-2"]);

    const exited = gameShellReduce(withPending, { type: "exit" });
    expect(exited.pending).toEqual([]);
    expect(exited.screen).toBe("camp");
    expect(exited.gameId).toBeNull();
    expect(exited.round).toBe(0);
    expect(exited.context).toEqual(context); // exit keeps the book context

    expect(gameShellReduce(withPending, { type: "replay" }).pending).toEqual([]);
    expect(gameShellReduce(withPending, { type: "crew-changed", context: { heroId: "hero-b", crewId: null } }).pending).toEqual(
      [],
    );
    // A new round also starts clean.
    const restarted = gameShellReduce(gameShellReduce(withPending, { type: "back" }), {
      type: "start",
      availability: sampleGame(),
    });
    expect(restarted.pending).toEqual([]);
  });

  it("adds and resolves pending round actions without duplicates", () => {
    const started = playing();
    const one = gameShellReduce(started, { type: "pending", id: "flip-1" });
    expect(one.pending).toEqual(["flip-1"]);
    expect(gameShellReduce(one, { type: "pending", id: "flip-1" })).toBe(one); // no duplicate
    const done = gameShellReduce(one, { type: "pending-done", id: "flip-1" });
    expect(done.pending).toEqual([]);
    expect(gameShellReduce(done, { type: "pending-done", id: "flip-1" })).toBe(done); // nothing to resolve
    expect(started.pending).toEqual([]); // the state it was given is never mutated
  });

  it("returns a crew change mid-round to the picker with the new context", () => {
    const started = playing();
    const changed = gameShellReduce(started, { type: "crew-changed", context: { heroId: "hero-b", crewId: "crew-2" } });
    expect(changed.screen).toBe("picker");
    expect(changed.context).toEqual({ heroId: "hero-b", crewId: "crew-2" });
    expect(changed.pending).toEqual([]);
    // Outside a round, a crew change only moves the context.
    const atCamp = gameShellReduce(initialGameShell(context), { type: "crew-changed", context: { heroId: "hero-b", crewId: null } });
    expect(atCamp.screen).toBe("camp");
    expect(atCamp.context).toEqual({ heroId: "hero-b", crewId: null });
    const inPicker = gameShellReduce(gameShellReduce(initialGameShell(context), { type: "open-picker" }), {
      type: "crew-changed",
      context: { heroId: "hero-b", crewId: null },
    });
    expect(inPicker.screen).toBe("picker");
  });

  it("is pure: the state and action it is given are never mutated", () => {
    const started = playing();
    const before = JSON.stringify(started);
    const action = { type: "start", availability: sampleGame() } as const;
    const actionBefore = JSON.stringify(action);
    gameShellReduce(started, action);
    gameShellReduce(started, { type: "pending", id: "flip-1" });
    gameShellReduce(started, { type: "crew-changed", context: { heroId: "hero-b", crewId: null } });
    expect(JSON.stringify(started)).toBe(before);
    expect(JSON.stringify(action)).toBe(actionBefore);
    // An unknown action changes nothing.
    expect(gameShellReduce(started, { type: "no-such-action" } as never)).toBe(started);
  });
});
