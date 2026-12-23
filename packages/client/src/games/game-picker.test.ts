/**
 * The Camp Games picker and shared round shell (#803, epic #801, catalog #802).
 *
 * A sample game stands in for the real ones so the shell can land first:
 * availability minima per game, kid-friendly messages that name no
 * undiscovered content, unfinished games hidden in production, and the
 * shell's back navigation, repeated starts, crew changes and pending-action
 * cleanup — all pure, with the catalog asserted unchanged.
 */

import { describe, expect, it } from "vitest";
import {
  CAMP_GAMES,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type GameAvailability,
  type GameCatalog,
  type GameShellState,
} from "./game-picker";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const entry = (id: string, name: string, art: string | null = `/assets/${id}.png`) => ({ id, name, art });

/** A catalog with everything every game needs. */
function fullCatalog(): GameCatalog {
  return {
    creatures: [entry("creature.mosshorn", "Mosshorn"), entry("creature.bun", "Bun")],
    settings: [entry("place.ashspan", "Ashspan Bridge")],
    friends: [entry("pip", "Pip"), entry("fern", "Fern")],
    campPieces: [entry("shop_striped_awning", "Striped awning")],
    pictures: [
      entry("creature.mosshorn", "Mosshorn"),
      entry("creature.bun", "Bun"),
      entry("pip", "Pip"),
    ],
    buddy: entry("fern", "Fern"),
  };
}

/** A catalog with nothing discovered yet. */
function emptyCatalog(): GameCatalog {
  return { creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null };
}

/** The hidden-fixture shape (reviewer pin Dec 21 2026): no `pictures` field. */
function catalogWithoutPictures(): GameCatalog {
  const catalog = fullCatalog();
  const { pictures: _pictures, ...rest } = catalog;
  return rest;
}

// ---------------------------------------------------------------------------
// CAMP_GAMES
// ---------------------------------------------------------------------------

describe("CAMP_GAMES", () => {
  it("lists the four games in order, each with id, title, blurb and art", () => {
    expect(CAMP_GAMES.map((g) => g.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    for (const game of CAMP_GAMES) {
      expect(game.title.length).toBeGreaterThan(0);
      expect(game.blurb.length).toBeGreaterThan(0);
      expect(game.art.length).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// gameAvailability
// ---------------------------------------------------------------------------

describe("gameAvailability", () => {
  it("marks every game ready when the catalog meets every minimum", () => {
    const results = gameAvailability(fullCatalog());
    expect(results.map((r) => r.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    for (const result of results) {
      expect(result.available).toBe(true);
      expect(result.reason).toBe("ready");
    }
  });

  it("marks hide-and-seek needs-discoveries without a visited setting or a friend", () => {
    const noSettings = { ...fullCatalog(), settings: [] };
    const noFriends = { ...fullCatalog(), friends: [] };
    expect(gameAvailability(noSettings).find((r) => r.id === "hide-and-seek")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
    expect(gameAvailability(noFriends).find((r) => r.id === "hide-and-seek")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
  });

  it("marks who-am-i needs-discoveries with fewer than two creatures", () => {
    const one = { ...fullCatalog(), creatures: [entry("creature.mosshorn", "Mosshorn")] };
    expect(gameAvailability(one).find((r) => r.id === "who-am-i")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
    expect(gameAvailability(emptyCatalog()).find((r) => r.id === "who-am-i")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
  });

  it("marks whats-missing needs-discoveries with no camp piece", () => {
    const none = { ...fullCatalog(), campPieces: [] };
    expect(gameAvailability(none).find((r) => r.id === "whats-missing")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
  });

  it("marks concentration needs-discoveries with fewer than three distinct pictures", () => {
    const twoPictures = {
      ...fullCatalog(),
      pictures: [entry("creature.mosshorn", "Mosshorn"), entry("creature.bun", "Bun")],
    };
    expect(gameAvailability(twoPictures).find((r) => r.id === "concentration")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
  });

  it("falls back to creatures and friends pictures when the catalog has no pictures field", () => {
    // The hidden fixture (reviewer pin Dec 21 2026) has no `pictures` field.
    const catalog = catalogWithoutPictures();
    // creatures (2) + friends (2) = 4 distinct pictures, so concentration is ready.
    expect(gameAvailability(catalog).find((r) => r.id === "concentration")).toMatchObject({
      available: true,
      reason: "ready",
    });
    // With only two distinct pictures across creatures and friends, it is not.
    const sparse = catalogWithoutPictures();
    sparse.creatures = [entry("creature.mosshorn", "Mosshorn")];
    sparse.friends = [entry("pip", "Pip", "/assets/creature.mosshorn.png")]; // same picture
    expect(gameAvailability(sparse).find((r) => r.id === "concentration")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
  });

  it("counts distinct pictures, not entries, in the fallback pool", () => {
    const catalog = catalogWithoutPictures();
    // Three entries but only two distinct pictures.
    catalog.creatures = [
      entry("creature.mosshorn", "Mosshorn", "/assets/shared.png"),
      entry("creature.bun", "Bun", "/assets/shared.png"),
    ];
    catalog.friends = [entry("pip", "Pip", "/assets/other.png")];
    expect(gameAvailability(catalog).find((r) => r.id === "concentration")).toMatchObject({
      available: false,
      reason: "needs-discoveries",
    });
  });

  it("marks a game needs-download only when offline and its download is false", () => {
    const catalog = fullCatalog();
    // Online: download state does not matter.
    expect(
      gameAvailability(catalog, { offline: false, downloaded: { "hide-and-seek": false } }).find(
        (r) => r.id === "hide-and-seek",
      ),
    ).toMatchObject({ available: true, reason: "ready" });
    // Offline but downloaded (or unknown): still ready.
    expect(
      gameAvailability(catalog, { offline: true, downloaded: { "hide-and-seek": true } }).find(
        (r) => r.id === "hide-and-seek",
      ),
    ).toMatchObject({ available: true, reason: "ready" });
    expect(gameAvailability(catalog, { offline: true }).find((r) => r.id === "hide-and-seek")).toMatchObject({
      available: true,
      reason: "ready",
    });
    // Offline and explicitly not downloaded: needs-download.
    expect(
      gameAvailability(catalog, { offline: true, downloaded: { "hide-and-seek": false } }).find(
        (r) => r.id === "hide-and-seek",
      ),
    ).toMatchObject({ available: false, reason: "needs-download" });
  });

  it("omits unfinished games in production and shows them unavailable elsewhere", () => {
    const catalog = fullCatalog();
    const finished = ["hide-and-seek", "who-am-i", "whats-missing"]; // concentration unfinished

    const production = gameAvailability(catalog, { finished, production: true });
    expect(production.map((r) => r.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing"]);

    const dev = gameAvailability(catalog, { finished, production: false });
    expect(dev.map((r) => r.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(dev.find((r) => r.id === "concentration")).toMatchObject({
      available: false,
      reason: "unfinished",
    });

    // No `finished` option: every game is finished.
    expect(gameAvailability(catalog).every((r) => r.reason !== "unfinished")).toBe(true);
  });

  it("gives kid-friendly messages that name no undiscovered content", () => {
    const results = gameAvailability(emptyCatalog());
    for (const result of results) {
      expect(result.message.length).toBeGreaterThan(0);
      // No entry name from the full content catalog leaks into a message.
      expect(result.message).not.toContain("Mosshorn");
      expect(result.message).not.toContain("Never Met");
      expect(result.message).not.toContain("Far Away");
    }
    // Each reason has its own words: ready, needs-discoveries, needs-download, unfinished.
    const catalog = fullCatalog();
    const messages = new Set<string>();
    messages.add(gameAvailability(catalog).find((r) => r.id === "hide-and-seek")!.message); // ready
    messages.add(gameAvailability(emptyCatalog()).find((r) => r.id === "hide-and-seek")!.message); // needs-discoveries
    messages.add(
      gameAvailability(catalog, { offline: true, downloaded: { "hide-and-seek": false } }).find(
        (r) => r.id === "hide-and-seek",
      )!.message, // needs-download
    );
    messages.add(
      gameAvailability(catalog, { finished: [], production: false }).find((r) => r.id === "hide-and-seek")!.message, // unfinished
    );
    expect(messages.size).toBe(4);
  });

  it("leaves the catalog unchanged", () => {
    const catalog = fullCatalog();
    const before = JSON.stringify(catalog);
    gameAvailability(catalog, { offline: true, downloaded: { "hide-and-seek": false }, finished: ["hide-and-seek"] });
    expect(JSON.stringify(catalog)).toBe(before);
  });

  it("returns new objects, not references into CAMP_GAMES", () => {
    const results = gameAvailability(fullCatalog());
    for (let i = 0; i < results.length; i++) {
      expect(results[i]).not.toBe(CAMP_GAMES[i]);
      expect(results[i]!.id).toBe(CAMP_GAMES[i]!.id);
    }
  });
});

// ---------------------------------------------------------------------------
// initialGameShell / gameShellReduce
// ---------------------------------------------------------------------------

/** A ready availability for the sample game, as `start` carries it. */
function readyGame(id: string = "hide-and-seek"): GameAvailability {
  const game = CAMP_GAMES.find((g) => g.id === id)!;
  return { ...game, available: true, reason: "ready", message: `Ready to play ${game.title}!` };
}

function unavailableGame(id: string = "who-am-i"): GameAvailability {
  const game = CAMP_GAMES.find((g) => g.id === id)!;
  return { ...game, available: false, reason: "needs-discoveries", message: "Find more things on your adventures!" };
}

describe("initialGameShell", () => {
  it("starts at camp with no game, no pending actions and the given context", () => {
    expect(initialGameShell()).toEqual({
      screen: "camp",
      gameId: null,
      round: 0,
      context: { heroId: null, crewId: null },
      pending: [],
      message: null,
    });
    expect(initialGameShell({ heroId: "hero-a", crewId: "crew-2" })).toMatchObject({
      screen: "camp",
      context: { heroId: "hero-a", crewId: "crew-2" },
    });
  });
});

describe("gameShellReduce", () => {
  it("opens the picker from camp", () => {
    const state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    expect(state.screen).toBe("picker");
    expect(state.message).toBeNull();
  });

  it("starts an available game from the picker", () => {
    let state = gameShellReduce(initialGameShell({ heroId: "hero-a", crewId: null }), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });
    expect(state).toMatchObject({ screen: "playing", gameId: "hide-and-seek", round: 1, message: null });
    expect(state.context).toEqual({ heroId: "hero-a", crewId: null });
  });

  it("treats a repeated start of the playing game as a no-op", () => {
    let state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });
    const again = gameShellReduce(state, { type: "start", availability: readyGame() });
    expect(again).toBe(state); // same object: no-op
    expect(again.round).toBe(1);
  });

  it("keeps an unavailable game in the picker with its message", () => {
    let state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: unavailableGame() });
    expect(state.screen).toBe("picker");
    expect(state.gameId).toBe("who-am-i");
    expect(state.message).toBe("Find more things on your adventures!");
  });

  it("walks back playing → picker → camp, preserving context", () => {
    let state = initialGameShell({ heroId: "hero-a", crewId: "crew-2" });
    state = gameShellReduce(state, { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });
    expect(state.screen).toBe("playing");

    state = gameShellReduce(state, { type: "back" });
    expect(state.screen).toBe("picker");
    expect(state.context).toEqual({ heroId: "hero-a", crewId: "crew-2" });

    state = gameShellReduce(state, { type: "back" });
    expect(state.screen).toBe("camp");
    expect(state.gameId).toBeNull();
    expect(state.context).toEqual({ heroId: "hero-a", crewId: "crew-2" });

    // Back at camp is a no-op.
    expect(gameShellReduce(state, { type: "back" })).toBe(state);
  });

  it("replays into the next round and clears pending actions", () => {
    let state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });
    state = gameShellReduce(state, { type: "pending", id: "action-1" });
    state = gameShellReduce(state, { type: "pending", id: "action-2" });
    expect(state.pending).toEqual(["action-1", "action-2"]);

    state = gameShellReduce(state, { type: "replay" });
    expect(state.screen).toBe("playing");
    expect(state.round).toBe(2);
    expect(state.pending).toEqual([]);
  });

  it("exits to camp from any screen, clearing pending actions and the game", () => {
    let state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });
    state = gameShellReduce(state, { type: "pending", id: "action-1" });

    state = gameShellReduce(state, { type: "exit" });
    expect(state).toMatchObject({ screen: "camp", gameId: null, round: 0, pending: [], message: null });

    // Exit at camp is a no-op.
    expect(gameShellReduce(state, { type: "exit" })).toBe(state);
  });

  it("returns to the picker with the new context when the crew changes mid-round", () => {
    let state = gameShellReduce(initialGameShell({ heroId: "hero-a", crewId: null }), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });
    state = gameShellReduce(state, { type: "pending", id: "action-1" });
    expect(state.screen).toBe("playing");

    state = gameShellReduce(state, { type: "crew-changed", context: { heroId: "hero-a", crewId: "crew-2" } });
    expect(state.screen).toBe("picker");
    expect(state.context).toEqual({ heroId: "hero-a", crewId: "crew-2" });
    expect(state.pending).toEqual([]);
  });

  it("updates context and clears pending on a crew change outside play", () => {
    let state = gameShellReduce(initialGameShell({ heroId: "hero-a", crewId: null }), { type: "open-picker" });
    state = gameShellReduce(state, { type: "pending", id: "action-1" });
    state = gameShellReduce(state, { type: "crew-changed", context: { heroId: "hero-b", crewId: "crew-2" } });
    expect(state.screen).toBe("picker");
    expect(state.context).toEqual({ heroId: "hero-b", crewId: "crew-2" });
    expect(state.pending).toEqual([]);
  });

  it("tracks pending round actions and cleans them up when they finish", () => {
    let state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });

    state = gameShellReduce(state, { type: "pending", id: "a" });
    state = gameShellReduce(state, { type: "pending", id: "b" });
    expect(state.pending).toEqual(["a", "b"]);

    // A duplicate pending id is a no-op.
    expect(gameShellReduce(state, { type: "pending", id: "a" })).toBe(state);

    state = gameShellReduce(state, { type: "pending-done", id: "a" });
    expect(state.pending).toEqual(["b"]);

    // Finishing an id that is not pending is a no-op.
    expect(gameShellReduce(state, { type: "pending-done", id: "zzz" })).toBe(state);

    state = gameShellReduce(state, { type: "pending-done", id: "b" });
    expect(state.pending).toEqual([]);
  });

  it("clears pending on back out of a game", () => {
    let state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame() });
    state = gameShellReduce(state, { type: "pending", id: "action-1" });
    state = gameShellReduce(state, { type: "back" });
    expect(state.screen).toBe("picker");
    expect(state.pending).toEqual([]);
  });

  it("is pure: it never mutates the old state", () => {
    const state: GameShellState = {
      screen: "playing",
      gameId: "hide-and-seek",
      round: 1,
      context: { heroId: "hero-a", crewId: null },
      pending: ["action-1"],
      message: null,
    };
    const before = JSON.stringify(state);
    gameShellReduce(state, { type: "replay" });
    gameShellReduce(state, { type: "pending", id: "action-2" });
    gameShellReduce(state, { type: "pending-done", id: "action-1" });
    gameShellReduce(state, { type: "crew-changed", context: { heroId: "hero-b", crewId: "crew-2" } });
    gameShellReduce(state, { type: "exit" });
    gameShellReduce(state, { type: "back" });
    expect(JSON.stringify(state)).toBe(before);
  });

  it("ignores actions that do not apply to the current screen", () => {
    const camp = initialGameShell();
    // Replay, back and start-from-nowhere at camp do nothing harmful.
    expect(gameShellReduce(camp, { type: "replay" })).toBe(camp);
    expect(gameShellReduce(camp, { type: "back" })).toBe(camp);
    // open-picker from the picker is a no-op.
    const picker = gameShellReduce(camp, { type: "open-picker" });
    expect(gameShellReduce(picker, { type: "open-picker" })).toBe(picker);
  });

  it("starts a different game while playing, resetting to round 1", () => {
    let state = gameShellReduce(initialGameShell(), { type: "open-picker" });
    state = gameShellReduce(state, { type: "start", availability: readyGame("hide-and-seek") });
    state = gameShellReduce(state, { type: "replay" });
    expect(state.round).toBe(2);

    // Starting a different game goes back to round 1.
    state = gameShellReduce(state, { type: "start", availability: readyGame("who-am-i") });
    expect(state).toMatchObject({ screen: "playing", gameId: "who-am-i", round: 1 });
  });
});
