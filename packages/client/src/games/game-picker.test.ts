/**
 * The Camp Games shell (#803): the four games in order, each game's
 * availability minima against a sample catalog, the kid-friendly words for
 * every way a game cannot start (naming no undiscovered content), unfinished
 * games hidden in production, download words only offline, and the shell's
 * back navigation, repeated starts, crew changes and pending-action cleanup —
 * all driven with a sample game, so the shell lands before any real game.
 */

import { describe, expect, it } from "vitest";
import {
  CAMP_GAMES,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type GameAvailability,
  type GameAvailabilityCatalog,
  type GameShellState,
} from "./game-picker";

const entry = (id: string, name: string, art: string | null = `/art/${id}.webp`) => ({ id, name, art });

/** A sample catalog with everything every game needs. */
function richCatalog(): GameAvailabilityCatalog {
  return {
    creatures: [entry("creature.mosshorn", "Mosshorn"), entry("creature.emberkit", "Emberkit")],
    settings: [entry("place.ashspan", "Ashspan Bridge")],
    friends: [entry("pip", "Pip"), entry("fern", "Fern")],
    campPieces: [entry("shop_striped_awning", "Striped awning")],
    pictures: [
      entry("creature.mosshorn", "Mosshorn"),
      entry("pip", "Pip"),
      entry("shop_striped_awning", "Striped awning"),
    ],
    buddy: entry("fern", "Fern"),
  };
}

/** A sample game, ready to start, as the shell's `start` action carries it. */
function sampleGame(over: Partial<GameAvailability> = {}): GameAvailability {
  return {
    id: "hide-and-seek",
    title: "Hide-and-seek",
    blurb: "A friend hides somewhere at camp. Can you find them?",
    art: "/assets/story-props/prop_tall_grass.webp",
    available: true,
    reason: "ready",
    message: "",
    ...over,
  };
}

const byId = (results: GameAvailability[], id: string): GameAvailability => {
  const found = results.find((game) => game.id === id);
  if (!found) throw new Error(`no result for ${id}`);
  return found;
};

describe("CAMP_GAMES (#803)", () => {
  it("declares the four games in the picker's order, each with title, blurb and art", () => {
    expect(CAMP_GAMES.map((game) => game.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    for (const game of CAMP_GAMES) {
      expect(game.title.length).toBeGreaterThan(0);
      expect(game.blurb.length).toBeGreaterThan(0);
      expect(game.art.length).toBeGreaterThan(0);
    }
  });
});

describe("gameAvailability (#803)", () => {
  it("readies every game whose minima the catalog meets, in order", () => {
    const results = gameAvailability(richCatalog());
    expect(results.map((game) => game.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    for (const game of results) {
      expect(game.available).toBe(true);
      expect(game.reason).toBe("ready");
      expect(game.message).toBe("");
      expect(game.title).toBe(CAMP_GAMES.find((g) => g.id === game.id)?.title);
      expect(game.blurb).toBe(CAMP_GAMES.find((g) => g.id === game.id)?.blurb);
      expect(game.art).toBe(CAMP_GAMES.find((g) => g.id === game.id)?.art);
    }
  });

  it("enforces each game's minimum exactly at its boundary", () => {
    const empty: GameAvailabilityCatalog = { creatures: [], settings: [], friends: [], campPieces: [] };
    const none = gameAvailability(empty);
    for (const game of none) {
      expect(game.available).toBe(false);
      expect(game.reason).toBe("needs-discoveries");
    }

    // Hide-and-seek: one visited setting and one friend, not one or the other.
    expect(byId(gameAvailability({ ...empty, settings: [entry("place.ashspan", "Ashspan")] }), "hide-and-seek").reason).toBe(
      "needs-discoveries",
    );
    expect(byId(gameAvailability({ ...empty, friends: [entry("pip", "Pip")] }), "hide-and-seek").reason).toBe("needs-discoveries");
    expect(
      byId(
        gameAvailability({ ...empty, settings: [entry("place.ashspan", "Ashspan")], friends: [entry("pip", "Pip")] }),
        "hide-and-seek",
      ).available,
    ).toBe(true);

    // Who am I?: two creatures, not one.
    expect(byId(gameAvailability({ ...empty, creatures: [entry("creature.mosshorn", "Mosshorn")] }), "who-am-i").reason).toBe(
      "needs-discoveries",
    );
    expect(
      byId(
        gameAvailability({ ...empty, creatures: [entry("creature.mosshorn", "Mosshorn"), entry("creature.emberkit", "Emberkit")] }),
        "who-am-i",
      ).available,
    ).toBe(true);

    // What's missing?: one camp piece.
    expect(byId(gameAvailability({ ...empty, campPieces: [entry("shop_striped_awning", "Awning")] }), "whats-missing").available).toBe(
      true,
    );

    // Concentration: three distinct pictures, not three entries sharing images.
    expect(
      byId(
        gameAvailability({
          ...empty,
          creatures: [entry("a", "A", "/one.webp"), entry("b", "B", "/one.webp"), entry("c", "C", "/two.webp")],
        }),
        "concentration",
      ).reason,
    ).toBe("needs-discoveries");
    expect(
      byId(
        gameAvailability({
          ...empty,
          creatures: [entry("a", "A", "/one.webp"), entry("b", "B", "/two.webp"), entry("c", "C", "/three.webp")],
        }),
        "concentration",
      ).available,
    ).toBe(true);
  });

  it("falls back to the creatures' and friends' pictures when the catalog has no pictures pool", () => {
    // The hidden-fixture shape: no `pictures` field at all.
    const noPicturesField = {
      creatures: [entry("a", "A", "/one.webp"), entry("b", "B", "/two.webp")],
      settings: [],
      friends: [entry("pip", "Pip", "/three.webp")],
      campPieces: [],
    };
    expect(byId(gameAvailability(noPicturesField), "concentration").available).toBe(true);

    // An empty pictures pool falls back the same way.
    expect(byId(gameAvailability({ ...noPicturesField, pictures: [] }), "concentration").available).toBe(true);

    // A non-empty pictures pool is the pool, even when it is smaller.
    const smallPool = { ...noPicturesField, pictures: [entry("a", "A", "/one.webp"), entry("b", "B", "/two.webp")] };
    expect(byId(gameAvailability(smallPool), "concentration").reason).toBe("needs-discoveries");

    // Entries without a picture contribute nothing.
    const noArt = { ...noPicturesField, creatures: [entry("a", "A", null), entry("b", "B", null)], friends: [] };
    expect(byId(gameAvailability(noArt), "concentration").reason).toBe("needs-discoveries");
  });

  it("hides unfinished games in production and shows them with a kind word elsewhere", () => {
    const options = { finished: ["hide-and-seek"] };
    const dev = gameAvailability(richCatalog(), options);
    expect(dev.map((game) => game.id)).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(byId(dev, "who-am-i")).toMatchObject({ available: false, reason: "unfinished" });
    expect(byId(dev, "who-am-i").message.length).toBeGreaterThan(0);

    const prod = gameAvailability(richCatalog(), { ...options, production: true });
    expect(prod.map((game) => game.id)).toEqual(["hide-and-seek"]);

    // A per-game record marks unfinished games the same way.
    const record = gameAvailability(richCatalog(), { finished: { "who-am-i": false }, production: true });
    expect(record.map((game) => game.id)).toEqual(["hide-and-seek", "whats-missing", "concentration"]);

    // Absent `finished`, every game counts as finished.
    expect(gameAvailability(richCatalog(), { production: true })).toHaveLength(4);
  });

  it("says a game needs downloading only when offline and the game is not on the phone", () => {
    const catalog = richCatalog();
    // Online: download state never matters.
    expect(
      byId(gameAvailability(catalog, { offline: false, downloaded: { "hide-and-seek": false } }), "hide-and-seek").reason,
    ).toBe("ready");
    // Offline but downloaded (or unknown): ready.
    expect(byId(gameAvailability(catalog, { offline: true, downloaded: { "hide-and-seek": true } }), "hide-and-seek").reason).toBe(
      "ready",
    );
    expect(byId(gameAvailability(catalog, { offline: true }), "hide-and-seek").reason).toBe("ready");
    // Offline and explicitly not downloaded: needs-download, with kid-friendly words.
    const offline = gameAvailability(catalog, { offline: true, downloaded: { "hide-and-seek": false } });
    expect(byId(offline, "hide-and-seek")).toMatchObject({ available: false, reason: "needs-download" });
    expect(byId(offline, "hide-and-seek").message).toContain("downloading");
    // Other games keep their own download state.
    expect(byId(offline, "who-am-i").reason).toBe("ready");
    // An unfinished game reads unfinished, not needs-download.
    const unfinished = gameAvailability(catalog, {
      finished: [],
      offline: true,
      downloaded: { "hide-and-seek": false },
    });
    expect(byId(unfinished, "hide-and-seek").reason).toBe("unfinished");
  });

  it("explains every way a game cannot start in kid-friendly words that name no undiscovered content", () => {
    // A catalog whose entries carry distinctive names; no message may name them.
    const catalog: GameAvailabilityCatalog = {
      creatures: [entry("creature.mosshorn", "Mosshorn")],
      settings: [],
      friends: [],
      campPieces: [],
      pictures: [],
    };
    const names = ["Mosshorn", "Pip", "Fern", "Ashspan", "Striped awning", "Emberkit"];
    const results = gameAvailability(catalog, { finished: [], offline: true, downloaded: { "who-am-i": false } });
    for (const game of results) {
      expect(game.available).toBe(false);
      expect(game.message.length).toBeGreaterThan(0);
      for (const name of names) expect(game.message).not.toContain(name);
    }
    // The words name the game and what it needs, in a child's words.
    expect(byId(results, "hide-and-seek").message).toContain("Hide-and-seek");
    expect(byId(gameAvailability(catalog), "whats-missing").message).toContain("camp");
    // Ready games carry no notice.
    expect(byId(gameAvailability(richCatalog()), "hide-and-seek").message).toBe("");
  });

  it("reads the catalog without mutating it", () => {
    const catalog = richCatalog();
    const before = JSON.stringify(catalog);
    gameAvailability(catalog, { finished: ["hide-and-seek"], offline: true, downloaded: { "who-am-i": false } });
    expect(JSON.stringify(catalog)).toBe(before);
  });

  it("tolerates a missing or partial catalog", () => {
    for (const game of gameAvailability({})) {
      expect(game.reason).toBe("needs-discoveries");
    }
    expect(gameAvailability(undefined)).toHaveLength(4);
    expect(gameAvailability(null)).toHaveLength(4);
  });
});

describe("the game shell (#803)", () => {
  const context = { heroId: "hero-a", crewId: "crew-1" };

  it("starts at rest in Camp, in the given context", () => {
    expect(initialGameShell()).toEqual({
      screen: "camp",
      gameId: null,
      round: 0,
      context: { heroId: null, crewId: null },
      pending: [],
      message: "",
    });
    expect(initialGameShell(context).context).toEqual(context);
    expect(initialGameShell({ heroId: "hero-a" }).context).toEqual({ heroId: "hero-a", crewId: null });
  });

  it("opens the picker from Camp and nowhere else", () => {
    const camp = initialGameShell(context);
    const picker = gameShellReduce(camp, { type: "open-picker" });
    expect(picker.screen).toBe("picker");
    expect(picker.context).toEqual(context);
    // A fresh picker clears an old notice.
    const noticed = gameShellReduce({ ...camp, message: "old news" }, { type: "open-picker" });
    expect(noticed.message).toBe("");
    // Already open, or playing: a no-op, the very same state.
    expect(gameShellReduce(picker, { type: "open-picker" })).toBe(picker);
    const playing = gameShellReduce(picker, { type: "start", availability: sampleGame() });
    expect(gameShellReduce(playing, { type: "open-picker" })).toBe(playing);
  });

  it("starts an available game, and a repeated start of the playing game is a no-op", () => {
    const picker = gameShellReduce(initialGameShell(context), { type: "open-picker" });
    const playing = gameShellReduce(picker, { type: "start", availability: sampleGame() });
    expect(playing).toMatchObject({ screen: "playing", gameId: "hide-and-seek", round: 1, message: "" });
    expect(playing.context).toEqual(context);

    // A double tap on start changes nothing at all, pending actions included.
    const withPending = gameShellReduce(playing, { type: "pending", id: "action-1" });
    expect(gameShellReduce(withPending, { type: "start", availability: sampleGame() })).toBe(withPending);

    // Starting a different game switches to it at round 1.
    const other = gameShellReduce(withPending, { type: "start", availability: sampleGame({ id: "who-am-i" }) });
    expect(other).toMatchObject({ screen: "playing", gameId: "who-am-i", round: 1, pending: [] });

    // Starting the same game again after backing out begins its next round.
    const back = gameShellReduce(playing, { type: "back" });
    const again = gameShellReduce(back, { type: "start", availability: sampleGame() });
    expect(again).toMatchObject({ screen: "playing", gameId: "hide-and-seek", round: 2 });
  });

  it("keeps an unavailable game in the picker with its message", () => {
    const picker = gameShellReduce(initialGameShell(context), { type: "open-picker" });
    const unavailable = sampleGame({ available: false, reason: "needs-discoveries", message: "Go adventuring first!" });
    const stayed = gameShellReduce(picker, { type: "start", availability: unavailable });
    expect(stayed.screen).toBe("picker");
    expect(stayed.message).toBe("Go adventuring first!");
    expect(stayed.gameId).toBeNull();
    expect(stayed.context).toEqual(context);
  });

  it("walks back playing → picker → camp, preserving the context", () => {
    const playing = gameShellReduce(
      gameShellReduce(initialGameShell(context), { type: "open-picker" }),
      { type: "start", availability: sampleGame() },
    );
    const picker = gameShellReduce(playing, { type: "back" });
    expect(picker.screen).toBe("picker");
    expect(picker.context).toEqual(context);
    expect(picker.gameId).toBe("hide-and-seek");
    const camp = gameShellReduce(picker, { type: "back" });
    expect(camp.screen).toBe("camp");
    expect(camp.context).toEqual(context);
    // From Camp, back is a no-op.
    expect(gameShellReduce(camp, { type: "back" })).toBe(camp);
  });

  it("replays the playing game into its next round, and nowhere else", () => {
    const playing = gameShellReduce(
      gameShellReduce(initialGameShell(context), { type: "open-picker" }),
      { type: "start", availability: sampleGame() },
    );
    const withPending = gameShellReduce(playing, { type: "pending", id: "action-1" });
    const replayed = gameShellReduce(withPending, { type: "replay" });
    expect(replayed).toMatchObject({ screen: "playing", gameId: "hide-and-seek", round: 2, pending: [], message: "" });
    // Not playing: a no-op, the very same state.
    const picker = gameShellReduce(replayed, { type: "back" });
    expect(gameShellReduce(picker, { type: "replay" })).toBe(picker);
  });

  it("exits to Camp with the round's pending actions cleaned up, context preserved", () => {
    const playing = gameShellReduce(
      gameShellReduce(initialGameShell(context), { type: "open-picker" }),
      { type: "start", availability: sampleGame() },
    );
    const withPending = gameShellReduce(
      gameShellReduce(playing, { type: "pending", id: "action-1" }),
      { type: "pending", id: "action-2" },
    );
    expect(withPending.pending).toEqual(["action-1", "action-2"]);
    const exited = gameShellReduce(withPending, { type: "exit" });
    expect(exited).toEqual({
      screen: "camp",
      gameId: null,
      round: 0,
      context,
      pending: [],
      message: "",
    });
  });

  it("returns a mid-round crew change to the picker with the new context, pending cleared", () => {
    const playing = gameShellReduce(
      gameShellReduce(initialGameShell(context), { type: "open-picker" }),
      { type: "start", availability: sampleGame() },
    );
    const withPending = gameShellReduce(playing, { type: "pending", id: "action-1" });
    const changed = gameShellReduce(withPending, {
      type: "crew-changed",
      context: { heroId: "hero-a", crewId: "crew-2" },
    });
    expect(changed.screen).toBe("picker");
    expect(changed.context).toEqual({ heroId: "hero-a", crewId: "crew-2" });
    expect(changed.pending).toEqual([]);

    // In the picker or at Camp, the context follows without leaving the screen.
    const pickerChanged = gameShellReduce(changed, {
      type: "crew-changed",
      context: { heroId: "hero-b", crewId: null },
    });
    expect(pickerChanged.screen).toBe("picker");
    expect(pickerChanged.context).toEqual({ heroId: "hero-b", crewId: null });
    const camp = gameShellReduce(initialGameShell(context), {
      type: "crew-changed",
      context: { heroId: "hero-b", crewId: "crew-2" },
    });
    expect(camp.screen).toBe("camp");
    expect(camp.context).toEqual({ heroId: "hero-b", crewId: "crew-2" });
  });

  it("adds and resolves pending round actions without duplicates", () => {
    const playing = gameShellReduce(
      gameShellReduce(initialGameShell(context), { type: "open-picker" }),
      { type: "start", availability: sampleGame() },
    );
    const one = gameShellReduce(playing, { type: "pending", id: "action-1" });
    expect(one.pending).toEqual(["action-1"]);
    // The same action queued twice counts once.
    expect(gameShellReduce(one, { type: "pending", id: "action-1" })).toBe(one);
    const two = gameShellReduce(one, { type: "pending", id: "action-2" });
    expect(two.pending).toEqual(["action-1", "action-2"]);
    const done = gameShellReduce(two, { type: "pending-done", id: "action-1" });
    expect(done.pending).toEqual(["action-2"]);
    // Resolving an action that is not waiting changes nothing.
    expect(gameShellReduce(done, { type: "pending-done", id: "action-1" })).toBe(done);
  });

  it("never mutates the state going in", () => {
    const state: GameShellState = {
      ...initialGameShell(context),
      screen: "playing",
      gameId: "hide-and-seek",
      round: 1,
      pending: ["action-1"],
      message: "note",
    };
    const before = JSON.stringify(state);
    for (const action of [
      { type: "open-picker" },
      { type: "start", availability: sampleGame() },
      { type: "start", availability: sampleGame({ id: "who-am-i" }) },
      { type: "replay" },
      { type: "back" },
      { type: "exit" },
      { type: "crew-changed", context: { heroId: "hero-b", crewId: "crew-2" } },
      { type: "pending", id: "action-2" },
      { type: "pending-done", id: "action-1" },
    ] as const) {
      gameShellReduce(state, action);
    }
    expect(JSON.stringify(state)).toBe(before);
  });
});
