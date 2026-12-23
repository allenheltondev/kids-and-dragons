import { describe, expect, it } from "vitest";
import {
  OFFLINE_CHECKS,
  OFFLINE_GAMES,
  OFFLINE_STORAGE_KEYS,
  coldLaunchOffline,
  offlineSessionReduce,
  prepareOfflineBook,
  queueOfflineCampEdit,
  recordOfflineChecks,
  verifyReconnect,
  type Catalog,
  type Game,
  type OfflineStorage,
  type QueuedCampEdit,
  type SavedBook,
  type Session,
} from "./offline-launch";

const entry = (id: string, art: string | null = `/art/${id}.webp`) => ({ id, name: `Name ${id}`, art });

/** A representative saved book: two crews, every bucket populated. */
function representativeBook(): SavedBook {
  const catalogA: Catalog = {
    creatures: [entry("creature-1"), entry("creature-2"), entry("creature-3")],
    settings: [entry("setting-1"), entry("setting-2")],
    friends: [entry("friend-1"), entry("friend-2")],
    campPieces: [entry("piece-1"), entry("piece-2")],
    pictures: [entry("creature-1"), entry("friend-1"), entry("piece-1")],
    buddy: entry("friend-1"),
  };
  const catalogB: Catalog = {
    creatures: [entry("other-creature-1"), entry("other-creature-2")],
    settings: [entry("other-setting-1")],
    friends: [entry("other-friend-1")],
    campPieces: [entry("other-piece-1")],
    pictures: [entry("other-creature-1"), entry("other-friend-1"), entry("other-piece-1")],
    buddy: entry("other-friend-1"),
  };
  return {
    householdId: "household-1",
    selectedHeroId: "hero-a",
    selectedCrewId: "crew-a",
    crews: [
      { crewId: "crew-a", heroId: "hero-a", xp: 120, campLayout: { placed: { fire: "piece-1" }, frameStage: 2 }, catalog: catalogA },
      { crewId: "crew-b", heroId: "hero-b", xp: 45, campLayout: { placed: { tent: "other-piece-1" } }, catalog: catalogB },
    ],
    queuedCampEdits: [{ id: "edit-1", kind: "camp:place-piece", payload: { piece: "piece-2" } }],
  };
}

const ALL_ASSETS = [
  "/art/creature-1.webp", "/art/creature-2.webp", "/art/creature-3.webp",
  "/art/setting-1.webp", "/art/setting-2.webp",
  "/art/friend-1.webp", "/art/friend-2.webp",
  "/art/piece-1.webp", "/art/piece-2.webp",
];

function preparedStorage(book: SavedBook = representativeBook()): OfflineStorage {
  return prepareOfflineBook({
    book,
    cachedAssets: ALL_ASSETS,
    requiredAssets: {
      "hide-and-seek": ["/art/setting-1.webp", "/art/friend-1.webp"],
      "who-am-i": ["/art/creature-1.webp", "/art/creature-2.webp"],
      "whats-missing": ["/art/piece-1.webp"],
      concentration: ["/art/creature-1.webp", "/art/friend-1.webp", "/art/piece-1.webp"],
    },
  }).storage;
}

describe("pinned constants (#814)", () => {
  it("pins the games, storage keys and checks in order", () => {
    expect(OFFLINE_GAMES).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(OFFLINE_STORAGE_KEYS).toEqual({
      book: "camp-games:offline-book:v1",
      assets: "camp-games:offline-assets:v1",
      queuedCampEdits: "camp-games:queued-camp-edits:v1",
    });
    expect(OFFLINE_CHECKS).toEqual([
      "cold-offline-launch", "hide-and-seek", "who-am-i",
      "whats-missing", "concentration", "handoff", "habitat-matching",
      "sparse-book", "missing-artwork", "reconnect-no-game-writes",
      "journal-navigation", "crew-isolation",
    ]);
  });
});

describe("prepareOfflineBook", () => {
  it("serializes book, manifest and queued edits under exactly the three pinned keys", () => {
    const book = representativeBook();
    const { storage, preparedFor } = prepareOfflineBook({
      book,
      cachedAssets: ["/a.webp"],
      requiredAssets: { "who-am-i": ["/a.webp"] },
      missingArt: ["/gone.webp"],
    });
    expect(preparedFor).toBe("household-1");
    expect(Object.keys(storage).sort()).toEqual(
      [OFFLINE_STORAGE_KEYS.assets, OFFLINE_STORAGE_KEYS.book, OFFLINE_STORAGE_KEYS.queuedCampEdits].sort(),
    );
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!)).toEqual(book);
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.assets]!)).toEqual({
      cachedAssets: ["/a.webp"],
      requiredAssets: { "who-am-i": ["/a.webp"] },
      missingArt: ["/gone.webp"],
    });
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toEqual(book.queuedCampEdits);
  });

  it("never mutates its input", () => {
    const book = representativeBook();
    const snapshot = JSON.stringify(book);
    const cachedAssets = ["/a.webp"];
    const requiredAssets: Partial<Record<Game, string[]>> = { "who-am-i": ["/a.webp"] };
    prepareOfflineBook({ book, cachedAssets, requiredAssets });
    expect(JSON.stringify(book)).toBe(snapshot);
    expect(cachedAssets).toEqual(["/a.webp"]);
    expect(requiredAssets).toEqual({ "who-am-i": ["/a.webp"] });
  });
});

describe("coldLaunchOffline statuses", () => {
  it("missing assets key is not-prepared, even when a book is present", () => {
    const storage: OfflineStorage = {
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(representativeBook()),
    };
    const result = coldLaunchOffline(storage);
    expect(result.ok).toBe(false);
    expect(result.status).toBe("not-prepared");
  });

  it("assets present but book key missing is no-saved-book", () => {
    const storage: OfflineStorage = {
      [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify({ cachedAssets: [], requiredAssets: {} }),
    };
    const result = coldLaunchOffline(storage);
    expect(result.ok).toBe(false);
    expect(result.status).toBe("no-saved-book");
  });

  it("unparseable JSON under any pinned key is corrupt-storage", () => {
    const good = preparedStorage();
    for (const key of [OFFLINE_STORAGE_KEYS.book, OFFLINE_STORAGE_KEYS.assets, OFFLINE_STORAGE_KEYS.queuedCampEdits]) {
      const result = coldLaunchOffline({ ...good, [key]: "{not json" });
      expect(result.ok).toBe(false);
      expect(result.status).toBe("corrupt-storage");
    }
  });

  it("a different householdId is household-changed", () => {
    const result = coldLaunchOffline(preparedStorage(), { householdId: "someone-else" });
    expect(result.ok).toBe(false);
    expect(result.status).toBe("household-changed");
  });

  it("every failure leaks nothing from the book and never throws", () => {
    const book = representativeBook();
    const storages: OfflineStorage[] = [
      {},
      { [OFFLINE_STORAGE_KEYS.assets]: "{bad" },
      { [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify({ cachedAssets: [], requiredAssets: {} }) },
      preparedStorage(),
    ];
    const results = [
      coldLaunchOffline(storages[0]!),
      coldLaunchOffline(storages[1]!),
      coldLaunchOffline(storages[2]!),
      coldLaunchOffline(storages[3]!, { householdId: "other" }),
    ];
    for (const result of results) {
      expect(result.ok).toBe(false);
      expect(result.heroId).toBeNull();
      expect(result.crewId).toBeNull();
      expect(result.catalog).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null });
      expect(result.xp).toBe(0);
      expect(result.campLayout).toEqual({});
      expect(result.queuedCampEdits).toEqual([]);
      for (const game of OFFLINE_GAMES) {
        expect(result.games[game].available).toBe(false);
      }
      // Nothing from the book leaked anywhere in the result.
      expect(JSON.stringify(result)).not.toContain("creature-1");
      expect(JSON.stringify(result)).not.toContain("hero-a");
      expect(JSON.stringify(result)).not.toContain(book.householdId);
    }
  });
});

describe("coldLaunchOffline restore", () => {
  it("restores a representative book with all four games ready", () => {
    const result = coldLaunchOffline(preparedStorage());
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.heroId).toBe("hero-a");
    expect(result.crewId).toBe("crew-a");
    expect(result.xp).toBe(120);
    expect(result.campLayout).toEqual({ placed: { fire: "piece-1" }, frameStage: 2 });
    expect(result.queuedCampEdits).toEqual([{ id: "edit-1", kind: "camp:place-piece", payload: { piece: "piece-2" } }]);
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game]).toEqual({ available: true, reason: "ready", missing: [] });
    }
  });

  it("a sparse book still restores; per-game availability carries the honesty", () => {
    const sparse: SavedBook = {
      householdId: "household-1",
      selectedHeroId: "hero-a",
      selectedCrewId: "crew-a",
      crews: [{ crewId: "crew-a", heroId: "hero-a", xp: 0, campLayout: {}, catalog: {
        creatures: [], settings: [], friends: [], campPieces: [], buddy: null,
      } }],
      queuedCampEdits: [],
    };
    const storage = prepareOfflineBook({ book: sparse, cachedAssets: [], requiredAssets: {} }).storage;
    const result = coldLaunchOffline(storage);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game].available).toBe(false);
      expect(result.games[game].reason).toBe("needs-discoveries");
    }
    expect(result.session.available).toEqual([]);
  });

  it("pictures is always present in the restored catalog", () => {
    const book = representativeBook();
    delete (book.crews[0]!.catalog as { pictures?: unknown }).pictures;
    const storage = prepareOfflineBook({ book, cachedAssets: ALL_ASSETS, requiredAssets: {} }).storage;
    const result = coldLaunchOffline(storage);
    expect(result.ok).toBe(true);
    expect(result.catalog.pictures).toEqual([]);
  });

  it("options override the book's selection", () => {
    const result = coldLaunchOffline(preparedStorage(), { heroId: "hero-b", crewId: "crew-b" });
    expect(result.ok).toBe(true);
    expect(result.heroId).toBe("hero-b");
    expect(result.crewId).toBe("crew-b");
    expect(result.xp).toBe(45);
  });
});

describe("crew isolation and no spoilers", () => {
  it("another crew's entries appear nowhere in the result", () => {
    const result = coldLaunchOffline(preparedStorage());
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("other-creature-1");
    expect(serialized).not.toContain("other-setting-1");
    expect(serialized).not.toContain("other-friend-1");
    expect(serialized).not.toContain("other-piece-1");
    expect(serialized).not.toContain("hero-b");
    expect(serialized).not.toContain("crew-b");
    expect(result.catalog.creatures.map((e) => e.id)).toEqual(["creature-1", "creature-2", "creature-3"]);
    expect(result.catalog.friends.map((e) => e.id)).toEqual(["friend-1", "friend-2"]);
  });

  it("an unknown crew borrows nothing but the launch still restores and echoes the request", () => {
    const result = coldLaunchOffline(preparedStorage(), { heroId: "hero-x", crewId: "crew-x" });
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.heroId).toBe("hero-x");
    expect(result.crewId).toBe("crew-x");
    expect(result.catalog).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null });
    expect(result.xp).toBe(0);
    expect(result.campLayout).toEqual({});
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game].reason).toBe("needs-discoveries");
      expect(result.games[game].available).toBe(false);
    }
    // Queued edits are book-level, not crew-level: they still restore.
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1"]);
  });

  it("buckets dedupe by id, order preserved", () => {
    const book = representativeBook();
    book.crews[0]!.catalog.creatures = [entry("c1"), entry("c2"), entry("c1"), entry("c3"), entry("c2")];
    const storage = prepareOfflineBook({ book, cachedAssets: ALL_ASSETS, requiredAssets: {} }).storage;
    const result = coldLaunchOffline(storage);
    expect(result.catalog.creatures.map((e) => e.id)).toEqual(["c1", "c2", "c3"]);
  });

  it("buddy survives only while its id is among the crew's friends", () => {
    const book = representativeBook();
    // Buddy is friend-1, who is a friend: kept, and stays in friends.
    let result = coldLaunchOffline(preparedStorage(book));
    expect(result.catalog.buddy?.id).toBe("friend-1");
    expect(result.catalog.friends.map((e) => e.id)).toContain("friend-1");

    // Buddy no longer among friends: dropped to null.
    const gone = representativeBook();
    gone.crews[0]!.catalog.friends = [entry("friend-2")];
    result = coldLaunchOffline(preparedStorage(gone));
    expect(result.catalog.buddy).toBeNull();
  });

  it("an entry whose art is in missingArt is restored with art null", () => {
    const storage = prepareOfflineBook({
      book: representativeBook(),
      cachedAssets: ALL_ASSETS,
      requiredAssets: {},
      missingArt: ["/art/creature-2.webp"],
    }).storage;
    const result = coldLaunchOffline(storage);
    const creature2 = result.catalog.creatures.find((e) => e.id === "creature-2");
    expect(creature2).toEqual({ id: "creature-2", name: "Name creature-2", art: null });
    // Others keep their art.
    expect(result.catalog.creatures.find((e) => e.id === "creature-1")?.art).toBe("/art/creature-1.webp");
  });
});

describe("availability never advertises unplayable", () => {
  function storageWith(catalog: Partial<Catalog>, requiredAssets: Partial<Record<Game, string[]>>, cachedAssets: string[], missingArt?: string[]) {
    const book = representativeBook();
    book.crews[0]!.catalog = {
      creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null,
      ...catalog,
    } as Catalog;
    return prepareOfflineBook({ book, cachedAssets, requiredAssets, missingArt }).storage;
  }

  it("hide-and-seek needs at least one setting and one friend", () => {
    let result = coldLaunchOffline(storageWith({ settings: [entry("s")], friends: [] }, {}, []));
    expect(result.games["hide-and-seek"]).toMatchObject({ available: false, reason: "needs-discoveries" });
    result = coldLaunchOffline(storageWith({ settings: [], friends: [entry("f")] }, {}, []));
    expect(result.games["hide-and-seek"]).toMatchObject({ available: false, reason: "needs-discoveries" });
    result = coldLaunchOffline(storageWith({ settings: [entry("s")], friends: [entry("f")] }, {}, []));
    expect(result.games["hide-and-seek"]).toMatchObject({ available: true, reason: "ready" });
  });

  it("who-am-i needs at least two creatures", () => {
    let result = coldLaunchOffline(storageWith({ creatures: [entry("c1")] }, {}, []));
    expect(result.games["who-am-i"]).toMatchObject({ available: false, reason: "needs-discoveries" });
    result = coldLaunchOffline(storageWith({ creatures: [entry("c1"), entry("c2")] }, {}, []));
    expect(result.games["who-am-i"]).toMatchObject({ available: true, reason: "ready" });
  });

  it("whats-missing needs at least one camp piece", () => {
    let result = coldLaunchOffline(storageWith({ campPieces: [] }, {}, []));
    expect(result.games["whats-missing"]).toMatchObject({ available: false, reason: "needs-discoveries" });
    result = coldLaunchOffline(storageWith({ campPieces: [entry("p1")] }, {}, []));
    expect(result.games["whats-missing"]).toMatchObject({ available: true, reason: "ready" });
  });

  it("concentration needs three distinct picture ids; pool is pictures when non-empty, else creatures+friends", () => {
    // pictures non-empty: pool is pictures only.
    let result = coldLaunchOffline(storageWith({
      pictures: [entry("p1"), entry("p2")],
      creatures: [entry("c1"), entry("c2"), entry("c3")],
      friends: [],
    }, {}, []));
    expect(result.games.concentration).toMatchObject({ available: false, reason: "needs-discoveries" });

    // pictures empty: pool falls back to creatures+friends.
    result = coldLaunchOffline(storageWith({
      pictures: [],
      creatures: [entry("c1"), entry("c2")],
      friends: [entry("f1")],
    }, {}, []));
    expect(result.games.concentration).toMatchObject({ available: true, reason: "ready" });

    // Distinct ids, not raw count: duplicates do not reach three.
    result = coldLaunchOffline(storageWith({
      pictures: [entry("p1"), entry("p1"), entry("p2")],
      creatures: [], friends: [],
    }, {}, []));
    expect(result.games.concentration).toMatchObject({ available: false, reason: "needs-discoveries" });
  });

  it("needs-discoveries wins over asset reasons, but missing still lists asset gaps", () => {
    const result = coldLaunchOffline(storageWith(
      { creatures: [entry("c1")] }, // below who-am-i minima
      { "who-am-i": ["/art/creature-1.webp", "/art/creature-2.webp"] },
      [], // nothing cached
    ));
    expect(result.games["who-am-i"]).toEqual({
      available: false,
      reason: "needs-discoveries",
      missing: ["/art/creature-1.webp", "/art/creature-2.webp"],
    });
  });

  it("an uncached required asset blocks only the games requiring it, as needs-download", () => {
    const result = coldLaunchOffline(storageWith(
      { creatures: [entry("c1"), entry("c2")], settings: [entry("s")], friends: [entry("f")], campPieces: [entry("p")] },
      { "who-am-i": ["/art/creature-1.webp"], "hide-and-seek": ["/art/setting-1.webp"] },
      ["/art/setting-1.webp"], // hide-and-seek's asset cached; who-am-i's is not
    ));
    expect(result.games["who-am-i"]).toEqual({
      available: false, reason: "needs-download", missing: ["/art/creature-1.webp"],
    });
    expect(result.games["hide-and-seek"]).toEqual({ available: true, reason: "ready", missing: [] });
  });

  it("a required asset listed in missingArt blocks as missing-artwork, in required order deduped", () => {
    const result = coldLaunchOffline(storageWith(
      { creatures: [entry("c1"), entry("c2")] },
      { "who-am-i": ["/a.webp", "/b.webp", "/a.webp", "/c.webp"] },
      ["/a.webp", "/b.webp", "/c.webp"],
      ["/b.webp"],
    ));
    expect(result.games["who-am-i"]).toEqual({
      available: false,
      reason: "missing-artwork",
      missing: ["/b.webp"],
    });
  });

  it("missing-artwork wins when any missing asset is in missingArt, even mixed with uncached ones", () => {
    const result = coldLaunchOffline(storageWith(
      { creatures: [entry("c1"), entry("c2")] },
      { "who-am-i": ["/a.webp", "/b.webp"] },
      [], // neither cached
      ["/b.webp"],
    ));
    expect(result.games["who-am-i"]).toEqual({
      available: false,
      reason: "missing-artwork",
      missing: ["/a.webp", "/b.webp"],
    });
  });
});

describe("session journey", () => {
  function launchedSession(): Session {
    const result = coldLaunchOffline(preparedStorage());
    expect(result.ok).toBe(true);
    return result.session;
  }

  it("launch returns a fresh session", () => {
    const session = launchedSession();
    expect(session.screen).toBe("camp");
    expect(session.gameId).toBeNull();
    expect(session.finished).toEqual([]);
    expect(session.replays).toEqual({ "hide-and-seek": 0, "who-am-i": 0, "whats-missing": 0, concentration: 0 });
    expect(session.handoff).toBe(false);
    expect(session.habitatMatched).toBe(false);
    expect(session.available).toEqual(OFFLINE_GAMES);
    expect(session.heroId).toBe("hero-a");
    expect(session.crewId).toBe("crew-a");
    expect(session.message).toBeNull();
  });

  it("open-picker goes camp to picker only", () => {
    const session = launchedSession();
    const picker = offlineSessionReduce(session, { type: "open-picker" });
    expect(picker.screen).toBe("picker");
    // From picker or playing it is a no-op.
    expect(offlineSessionReduce(picker, { type: "open-picker" })).toBe(picker);
  });

  it("start from picker plays an available game; unavailable stays with a kid-friendly message", () => {
    let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    expect(session.screen).toBe("playing");
    expect(session.gameId).toBe("hide-and-seek");
    expect(session.message).toBeNull();

    // Unavailable game: stays in picker with a non-empty message naming no content.
    const sparse = coldLaunchOffline(prepareOfflineBook({
      book: { householdId: "h", selectedHeroId: "hero", selectedCrewId: "crew", crews: [
        { crewId: "crew", heroId: "hero", xp: 0, campLayout: {}, catalog: { creatures: [], settings: [], friends: [], campPieces: [], buddy: null } },
      ], queuedCampEdits: [] },
      cachedAssets: [], requiredAssets: {},
    }).storage);
    let s2 = offlineSessionReduce(sparse.session, { type: "open-picker" });
    s2 = offlineSessionReduce(s2, { type: "start", game: "who-am-i" });
    expect(s2.screen).toBe("picker");
    expect(s2.gameId).toBeNull();
    expect(typeof s2.message).toBe("string");
    expect(s2.message!.length).toBeGreaterThan(0);
    expect(s2.message).not.toContain("creature");
  });

  it("starting while already playing is a no-op, same or different game", () => {
    let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    expect(offlineSessionReduce(session, { type: "start", game: "hide-and-seek" })).toBe(session);
    expect(offlineSessionReduce(session, { type: "start", game: "who-am-i" })).toBe(session);
  });

  it("finish and replay each game, then replay again", () => {
    for (const game of OFFLINE_GAMES) {
      let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
      session = offlineSessionReduce(session, { type: "start", game });
      session = offlineSessionReduce(session, { type: "finish" });
      expect(session.screen).toBe("picker");
      expect(session.gameId).toBeNull();
      expect(session.finished).toEqual([game]);

      // A finished game may be started again, and replay increments its count.
      session = offlineSessionReduce(session, { type: "start", game });
      expect(session.screen).toBe("playing");
      session = offlineSessionReduce(session, { type: "replay" });
      expect(session.replays[game]).toBe(1);
      expect(session.screen).toBe("playing");
      session = offlineSessionReduce(session, { type: "replay" });
      expect(session.replays[game]).toBe(2);
      session = offlineSessionReduce(session, { type: "finish" });
      // finished stays unique, in finish order.
      expect(session.finished).toEqual([game]);
    }
  });

  it("finish order is kept across different games", () => {
    let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "whats-missing" });
    session = offlineSessionReduce(session, { type: "finish" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    session = offlineSessionReduce(session, { type: "finish" });
    expect(session.finished).toEqual(["whats-missing", "hide-and-seek"]);
  });

  it("replay and finish outside playing are no-ops", () => {
    const session = launchedSession();
    expect(offlineSessionReduce(session, { type: "replay" })).toBe(session);
    expect(offlineSessionReduce(session, { type: "finish" })).toBe(session);
    const picker = offlineSessionReduce(session, { type: "open-picker" });
    expect(offlineSessionReduce(picker, { type: "replay" })).toBe(picker);
    expect(offlineSessionReduce(picker, { type: "finish" })).toBe(picker);
  });

  it("handoff works only while playing hide-and-seek", () => {
    let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    // Not playing: no-op.
    expect(offlineSessionReduce(session, { type: "handoff" })).toBe(session);
    // Playing a different game: no-op.
    session = offlineSessionReduce(session, { type: "start", game: "who-am-i" });
    expect(offlineSessionReduce(session, { type: "handoff" })).toBe(session);
    // Playing hide-and-seek: sets handoff.
    let hide = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    hide = offlineSessionReduce(hide, { type: "start", game: "hide-and-seek" });
    hide = offlineSessionReduce(hide, { type: "handoff" });
    expect(hide.handoff).toBe(true);
    expect(hide.screen).toBe("playing");
  });

  it("habitat-match works only while playing concentration", () => {
    let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    expect(offlineSessionReduce(session, { type: "habitat-match" })).toBe(session);
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    expect(offlineSessionReduce(session, { type: "habitat-match" })).toBe(session);
    let conc = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    conc = offlineSessionReduce(conc, { type: "start", game: "concentration" });
    conc = offlineSessionReduce(conc, { type: "habitat-match" });
    expect(conc.habitatMatched).toBe(true);
  });

  it("the session never carries catalog or answer content", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    session = offlineSessionReduce(session, { type: "handoff" });
    const serialized = JSON.stringify(session);
    expect(serialized).not.toContain("creature-1");
    expect(serialized).not.toContain("friend-1");
    expect(serialized).not.toContain("setting-1");
  });

  it("back walks playing to picker to camp; camp is a no-op", () => {
    let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    session = offlineSessionReduce(session, { type: "back" });
    expect(session.screen).toBe("picker");
    expect(session.gameId).toBeNull();
    expect(session.finished).toEqual([]); // back is not finish
    session = offlineSessionReduce(session, { type: "back" });
    expect(session.screen).toBe("camp");
    expect(offlineSessionReduce(session, { type: "back" })).toBe(session);
  });

  it("exit returns to camp from any screen, keeping finished and replays", () => {
    let session = offlineSessionReduce(launchedSession(), { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "who-am-i" });
    session = offlineSessionReduce(session, { type: "replay" });
    session = offlineSessionReduce(session, { type: "finish" });
    session = offlineSessionReduce(session, { type: "start", game: "who-am-i" });
    session = offlineSessionReduce(session, { type: "exit" });
    expect(session.screen).toBe("camp");
    expect(session.gameId).toBeNull();
    expect(session.finished).toEqual(["who-am-i"]);
    expect(session.replays["who-am-i"]).toBe(1);
  });

  it("the reducer never mutates its input session", () => {
    const session = launchedSession();
    const snapshot = JSON.stringify(session);
    const actions = [
      { type: "open-picker" }, { type: "start", game: "hide-and-seek" },
      { type: "replay" }, { type: "finish" }, { type: "handoff" },
      { type: "habitat-match" }, { type: "back" }, { type: "exit" },
    ] as const;
    let current = session;
    for (const action of actions) current = offlineSessionReduce(current, action);
    expect(JSON.stringify(session)).toBe(snapshot);
  });
});

describe("zero gameplay writes; legitimate edits survive", () => {
  it("play (launch + session) never mutates storage", () => {
    const storage = preparedStorage();
    const snapshot = JSON.stringify(storage);
    const result = coldLaunchOffline(storage);
    let session = result.session;
    for (const action of [
      { type: "open-picker" }, { type: "start", game: "hide-and-seek" },
      { type: "handoff" }, { type: "replay" }, { type: "finish" },
      { type: "start", game: "concentration" }, { type: "habitat-match" }, { type: "exit" },
    ] as const) {
      session = offlineSessionReduce(session, action);
    }
    expect(JSON.stringify(storage)).toBe(snapshot);
  });

  it("queueOfflineCampEdit returns a new storage with the edit appended; original unmutated", () => {
    const storage = preparedStorage();
    const snapshot = JSON.stringify(storage);
    const edit: QueuedCampEdit = { id: "edit-2", kind: "camp:move-piece", payload: { piece: "piece-1" } };
    const result = queueOfflineCampEdit(storage, edit);
    expect(result.queued).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.storage).not.toBe(storage);
    expect(JSON.stringify(storage)).toBe(snapshot); // original unmutated
    expect(JSON.parse(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toEqual([
      { id: "edit-1", kind: "camp:place-piece", payload: { piece: "piece-2" } },
      edit,
    ]);
    // Other keys untouched.
    expect(result.storage[OFFLINE_STORAGE_KEYS.book]!).toBe(storage[OFFLINE_STORAGE_KEYS.book]!);
  });

  it("re-queueing the same edit id is idempotent", () => {
    const storage = preparedStorage();
    const result = queueOfflineCampEdit(storage, { id: "edit-1", kind: "camp:place-piece" });
    expect(result.queued).toBe(false);
    expect(result.reason).toBe("duplicate");
    expect(JSON.parse(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toHaveLength(1);
  });

  it("an edit whose kind starts with gameplay: is refused, storage unchanged in content", () => {
    const storage = preparedStorage();
    const snapshot = JSON.stringify(storage);
    const result = queueOfflineCampEdit(storage, { id: "evil", kind: "gameplay:xp" });
    expect(result.queued).toBe(false);
    expect(result.reason).toBe("gameplay-write-refused");
    expect(JSON.stringify(result.storage)).toBe(snapshot);
  });

  it("queued edits are restored by the next cold launch", () => {
    const storage = preparedStorage();
    const queued = queueOfflineCampEdit(storage, { id: "edit-2", kind: "camp:move-piece" });
    const result = coldLaunchOffline(queued.storage);
    expect(result.ok).toBe(true);
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1", "edit-2"]);
  });
});

describe("verifyReconnect", () => {
  it("a clean reconnect after play has no violations", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    // Play, then reconnect with the same storage.
    let session = before.session;
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    session = offlineSessionReduce(session, { type: "finish" });
    const after = verifyReconnect(before, storage);
    expect(after.ok).toBe(true);
    expect(after.violations).toEqual([]);
    expect(after.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1"]);
  });

  it("flags saved-book-lost when book or assets are missing or corrupt", () => {
    const before = coldLaunchOffline(preparedStorage());
    expect(verifyReconnect(before, {}).violations).toContain("saved-book-lost");
    const corrupt = { ...preparedStorage(), [OFFLINE_STORAGE_KEYS.book]: "{bad" };
    expect(verifyReconnect(before, corrupt).violations).toContain("saved-book-lost");
    const noAssets = { ...preparedStorage() };
    delete noAssets[OFFLINE_STORAGE_KEYS.assets];
    expect(verifyReconnect(before, noAssets).violations).toContain("saved-book-lost");
  });

  it("flags crew-isolation when the launched crew is gone or its hero changed", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    const book = JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!);

    const gone = JSON.parse(JSON.stringify(book));
    gone.crews = gone.crews.filter((c: { crewId: string }) => c.crewId !== "crew-a");
    expect(verifyReconnect(before, { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(gone) }).violations)
      .toContain("crew-isolation");

    const heroChanged = JSON.parse(JSON.stringify(book));
    heroChanged.crews[0].heroId = "hero-b";
    expect(verifyReconnect(before, { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(heroChanged) }).violations)
      .toContain("crew-isolation");
  });

  it("flags xp-changed", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    const book = JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!);
    book.crews[0].xp = 999;
    expect(verifyReconnect(before, { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(book) }).violations)
      .toContain("xp-changed");
  });

  it("camp-layout compare is key-order-insensitive at every level but array order is content", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    const book = JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!);

    // Same content, keys re-serialized in a different order at every level: unchanged.
    const reordered = JSON.parse(JSON.stringify(book));
    reordered.crews[0].campLayout = { frameStage: 2, placed: { fire: "piece-1" } };
    expect(verifyReconnect(before, { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(reordered) }).violations)
      .not.toContain("camp-layout-changed");

    // Nested key order also does not matter.
    const nested = representativeBook();
    nested.crews[0]!.campLayout = { outer: { b: 1, a: { y: 2, x: 3 } } };
    const nestedStorage = preparedStorage(nested);
    const nestedBefore = coldLaunchOffline(nestedStorage);
    const nestedBook = JSON.parse(nestedStorage[OFFLINE_STORAGE_KEYS.book]!);
    nestedBook.crews[0].campLayout = { outer: { a: { x: 3, y: 2 }, b: 1 } };
    expect(verifyReconnect(nestedBefore, { ...nestedStorage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(nestedBook) }).violations)
      .not.toContain("camp-layout-changed");

    // Array order is content: a reordered array flags.
    const arrayed = representativeBook();
    arrayed.crews[0]!.campLayout = { list: ["a", "b", "c"] };
    const arrayStorage = preparedStorage(arrayed);
    const arrayBefore = coldLaunchOffline(arrayStorage);
    const arrayBook = JSON.parse(arrayStorage[OFFLINE_STORAGE_KEYS.book]!);
    arrayBook.crews[0].campLayout = { list: ["c", "b", "a"] };
    expect(verifyReconnect(arrayBefore, { ...arrayStorage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(arrayBook) }).violations)
      .toContain("camp-layout-changed");

    // Real content change flags too.
    const changed = JSON.parse(JSON.stringify(book));
    changed.crews[0].campLayout = { placed: { fire: "piece-2" }, frameStage: 2 };
    expect(verifyReconnect(before, { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(changed) }).violations)
      .toContain("camp-layout-changed");
  });

  it("flags queued-camp-edits-lost when a launch-time edit id is absent; extra edits are fine", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);

    const lost = { ...storage, [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify([]) };
    expect(verifyReconnect(before, lost).violations).toContain("queued-camp-edits-lost");

    // Extra legitimate edits are fine.
    const extra = queueOfflineCampEdit(storage, { id: "edit-2", kind: "camp:move-piece" }).storage;
    const result = verifyReconnect(before, extra);
    expect(result.ok).toBe(true);
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1", "edit-2"]);
  });

  it("flags gameplay-writes-queued for any stored edit with a gameplay: kind", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    const withGameplay = {
      ...storage,
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify([
        { id: "edit-1", kind: "camp:place-piece" },
        { id: "evil", kind: "gameplay:xp" },
      ]),
    };
    const result = verifyReconnect(before, withGameplay);
    expect(result.ok).toBe(false);
    expect(result.violations).toContain("gameplay-writes-queued");
  });

  it("never throws, even on hostile storage", () => {
    const before = coldLaunchOffline(preparedStorage());
    expect(() => verifyReconnect(before, { [OFFLINE_STORAGE_KEYS.book]: null as unknown as string })).not.toThrow();
    const result = verifyReconnect(before, { [OFFLINE_STORAGE_KEYS.assets]: "%%%" });
    expect(result.ok).toBe(false);
  });
});

describe("recordOfflineChecks", () => {
  it("lists each outcome in OFFLINE_CHECKS order regardless of input key order", () => {
    const result = recordOfflineChecks({
      "crew-isolation": "passed",
      "sparse-book": "failed",
      "cold-offline-launch": "passed",
      handoff: "failed",
      "who-am-i": "passed",
    });
    expect(result.passed).toEqual(["cold-offline-launch", "who-am-i", "crew-isolation"]);
    expect(result.failed).toEqual(["handoff", "sparse-book"]);
    expect(result.notRun).toEqual([
      "hide-and-seek", "whats-missing", "concentration", "habitat-matching",
      "missing-artwork", "reconnect-no-game-writes", "journal-navigation",
    ]);
    expect(result.complete).toBe(false);
  });

  it("treats absent checks as not-run, never passed", () => {
    const result = recordOfflineChecks({});
    expect(result.passed).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(result.notRun).toEqual([...OFFLINE_CHECKS]);
    expect(result.complete).toBe(false);
  });

  it("is complete only when every check passed", () => {
    const all: Record<string, "passed"> = {};
    for (const check of OFFLINE_CHECKS) all[check] = "passed";
    const result = recordOfflineChecks(all);
    expect(result.complete).toBe(true);
    expect(result.passed).toEqual([...OFFLINE_CHECKS]);
    expect(result.failed).toEqual([]);
    expect(result.notRun).toEqual([]);

    // One not-run is enough to break completeness.
    const almost = { ...all };
    delete almost["journal-navigation"];
    expect(recordOfflineChecks(almost).complete).toBe(false);
  });

  it("an explicit not-run is not-run", () => {
    const result = recordOfflineChecks({ "cold-offline-launch": "not-run" });
    expect(result.notRun).toContain("cold-offline-launch");
    expect(result.passed).not.toContain("cold-offline-launch");
  });
});

describe("end-to-end: prepare once, play cold offline, reconnect clean (#814 journey)", () => {
  it("a family prepares once, closes the app, plays every game offline, and reconnects with no writes", () => {
    // Online, once: prepare the representative book.
    const { storage, preparedFor } = prepareOfflineBook({
      book: representativeBook(),
      cachedAssets: ALL_ASSETS,
      requiredAssets: {
        "hide-and-seek": ["/art/setting-1.webp", "/art/friend-1.webp"],
        "who-am-i": ["/art/creature-1.webp", "/art/creature-2.webp"],
        "whats-missing": ["/art/piece-1.webp"],
        concentration: ["/art/creature-1.webp", "/art/friend-1.webp", "/art/piece-1.webp"],
      },
    });
    expect(preparedFor).toBe("household-1");
    const storageSnapshot = JSON.stringify(storage);

    // Offline, fresh: cold launch from the seeded strings alone.
    const launched = coldLaunchOffline(storage);
    expect(launched.ok).toBe(true);
    expect(launched.status).toBe("restored");

    // Finish and replay each game, exercising handoff and habitat matching.
    let session = launched.session;
    session = offlineSessionReduce(session, { type: "open-picker" });
    for (const game of OFFLINE_GAMES) {
      session = offlineSessionReduce(session, { type: "start", game });
      expect(session.screen).toBe("playing");
      if (game === "hide-and-seek") session = offlineSessionReduce(session, { type: "handoff" });
      if (game === "concentration") session = offlineSessionReduce(session, { type: "habitat-match" });
      session = offlineSessionReduce(session, { type: "finish" });
      // Replay it.
      session = offlineSessionReduce(session, { type: "start", game });
      session = offlineSessionReduce(session, { type: "replay" });
      session = offlineSessionReduce(session, { type: "finish" });
    }
    expect(session.finished).toEqual([...OFFLINE_GAMES]);
    expect(session.handoff).toBe(true);
    expect(session.habitatMatched).toBe(true);
    for (const game of OFFLINE_GAMES) expect(session.replays[game]).toBe(1);

    // Play wrote nothing.
    expect(JSON.stringify(storage)).toBe(storageSnapshot);

    // Reconnect: no game writes, no XP change, no lost queued camp edits.
    const reconnect = verifyReconnect(launched, storage);
    expect(reconnect.ok).toBe(true);
    expect(reconnect.violations).toEqual([]);
    expect(reconnect.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1"]);
  });

  it("a sparse book with missing artwork still opens the journal and reports honestly", () => {
    const sparse: SavedBook = {
      householdId: "household-1",
      selectedHeroId: "hero-a",
      selectedCrewId: "crew-a",
      crews: [{
        crewId: "crew-a", heroId: "hero-a", xp: 10, campLayout: {},
        catalog: {
          creatures: [entry("creature-1", "/art/creature-1.webp")],
          settings: [], friends: [], campPieces: [], buddy: null,
        },
      }],
      queuedCampEdits: [{ id: "edit-1", kind: "camp:place-piece" }],
    };
    const { storage } = prepareOfflineBook({
      book: sparse,
      cachedAssets: ["/art/creature-1.webp"],
      requiredAssets: { "who-am-i": ["/art/creature-1.webp", "/art/creature-2.webp"] },
      missingArt: ["/art/creature-1.webp"],
    });
    const launched = coldLaunchOffline(storage);
    // The journal opens: launch restores.
    expect(launched.ok).toBe(true);
    expect(launched.status).toBe("restored");
    // Missing artwork is honest: art null, never a broken reference.
    expect(launched.catalog.creatures[0]!.art).toBeNull();
    // who-am-i is below minima (one creature): needs-discoveries wins, and missing
    // lists both asset gaps — creature-1 is in missingArt (missing even though
    // cached), creature-2 was never cached.
    expect(launched.games["who-am-i"].reason).toBe("needs-discoveries");
    expect(launched.games["who-am-i"].missing).toEqual(["/art/creature-1.webp", "/art/creature-2.webp"]);

    // A legitimate camp edit queued offline survives reconnect.
    const queued = queueOfflineCampEdit(storage, { id: "edit-2", kind: "camp:move-piece" });
    expect(queued.queued).toBe(true);
    const reconnect = verifyReconnect(launched, queued.storage);
    expect(reconnect.ok).toBe(true);
    expect(reconnect.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1", "edit-2"]);
  });
});
