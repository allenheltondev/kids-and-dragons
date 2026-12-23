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
  type SavedBook,
  type Session,
} from "./offline-launch";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function fullCatalog(): Catalog {
  return {
    creatures: [
      { id: "creature-1", name: "Embermoth", art: "/art/embermoth.png" },
      { id: "creature-2", name: "Bone Crawler", art: "/art/bone-crawler.png" },
    ],
    settings: [{ id: "setting-1", name: "Enchanted Woods", art: "/art/woods.png" }],
    friends: [
      { id: "friend-1", name: "Duckling", art: "/art/duckling.png" },
      { id: "friend-2", name: "Bun", art: "/art/bun.png" },
    ],
    campPieces: [{ id: "piece-1", name: "Picnic Blanket", art: "/art/blanket.png" }],
    pictures: [
      { id: "creature-1", name: "Embermoth", art: "/art/embermoth.png" },
      { id: "creature-2", name: "Bone Crawler", art: "/art/bone-crawler.png" },
      { id: "friend-1", name: "Duckling", art: "/art/duckling.png" },
    ],
    buddy: { id: "friend-1", name: "Duckling", art: "/art/duckling.png" },
  };
}

function representativeBook(): SavedBook {
  return {
    householdId: "home-1",
    selectedHeroId: "hero-1",
    selectedCrewId: "crew-1",
    crews: [
      {
        crewId: "crew-1",
        heroId: "hero-1",
        xp: 120,
        campLayout: { placed: { friends_corner: "piece-1" }, frameStage: 2 },
        catalog: fullCatalog(),
      },
      {
        crewId: "crew-2",
        heroId: "hero-2",
        xp: 45,
        campLayout: { placed: { tent: "piece-9" } },
        catalog: {
          creatures: [{ id: "other-creature", name: "Secret Beast", art: "/art/secret.png" }],
          settings: [],
          friends: [{ id: "other-friend", name: "Stranger", art: "/art/stranger.png" }],
          campPieces: [],
          buddy: null,
        },
      },
    ],
    queuedCampEdits: [{ id: "edit-1", kind: "camp:place", payload: { spot: "tent", piece: "piece-1" } }],
  };
}

const ALL_ASSETS = [
  "/art/embermoth.png",
  "/art/bone-crawler.png",
  "/art/woods.png",
  "/art/duckling.png",
  "/art/bun.png",
  "/art/blanket.png",
];

const REQUIRED_ASSETS: Partial<Record<Game, string[]>> = {
  "hide-and-seek": ["/art/woods.png", "/art/duckling.png"],
  "who-am-i": ["/art/embermoth.png", "/art/bone-crawler.png"],
  "whats-missing": ["/art/blanket.png"],
  concentration: ["/art/embermoth.png", "/art/bone-crawler.png", "/art/duckling.png"],
};

function preparedStorage(book: SavedBook = representativeBook()): OfflineStorage {
  return prepareOfflineBook({
    book,
    cachedAssets: ALL_ASSETS,
    requiredAssets: REQUIRED_ASSETS,
  }).storage;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

describe("pinned constants", () => {
  it("OFFLINE_GAMES is the four games in order", () => {
    expect(OFFLINE_GAMES).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
  });

  it("OFFLINE_STORAGE_KEYS are the three pinned keys", () => {
    expect(OFFLINE_STORAGE_KEYS).toEqual({
      book: "camp-games:offline-book:v1",
      assets: "camp-games:offline-assets:v1",
      queuedCampEdits: "camp-games:queued-camp-edits:v1",
    });
  });

  it("OFFLINE_CHECKS is the pinned list in order", () => {
    expect(OFFLINE_CHECKS).toEqual([
      "cold-offline-launch",
      "hide-and-seek",
      "who-am-i",
      "whats-missing",
      "concentration",
      "handoff",
      "habitat-matching",
      "sparse-book",
      "missing-artwork",
      "reconnect-no-game-writes",
      "journal-navigation",
      "crew-isolation",
    ]);
  });
});

// ---------------------------------------------------------------------------
// prepareOfflineBook
// ---------------------------------------------------------------------------

describe("prepareOfflineBook", () => {
  it("writes the book, manifest and queued edits under the three pinned keys", () => {
    const book = representativeBook();
    const { storage, preparedFor } = prepareOfflineBook({
      book,
      cachedAssets: ALL_ASSETS,
      requiredAssets: REQUIRED_ASSETS,
      missingArt: ["/art/bun.png"],
    });
    expect(preparedFor).toBe("home-1");
    expect(Object.keys(storage).sort()).toEqual(
      [OFFLINE_STORAGE_KEYS.assets, OFFLINE_STORAGE_KEYS.book, OFFLINE_STORAGE_KEYS.queuedCampEdits].sort(),
    );
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!)).toEqual(book);
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.assets]!)).toEqual({
      cachedAssets: ALL_ASSETS,
      requiredAssets: REQUIRED_ASSETS,
      missingArt: ["/art/bun.png"],
    });
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toEqual(book.queuedCampEdits);
  });

  it("does not mutate its input", () => {
    const book = representativeBook();
    const snapshot = JSON.parse(JSON.stringify(book));
    const cachedAssets = [...ALL_ASSETS];
    const requiredAssets = JSON.parse(JSON.stringify(REQUIRED_ASSETS));
    prepareOfflineBook({ book, cachedAssets, requiredAssets });
    expect(book).toEqual(snapshot);
    expect(cachedAssets).toEqual(ALL_ASSETS);
    expect(requiredAssets).toEqual(REQUIRED_ASSETS);
  });

  it("prepares a book with no queued edits as an empty list", () => {
    const book: SavedBook = { ...representativeBook(), queuedCampEdits: [] };
    const { storage } = prepareOfflineBook({ book, cachedAssets: [], requiredAssets: {} });
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// coldLaunchOffline — failure statuses
// ---------------------------------------------------------------------------

describe("coldLaunchOffline failure statuses", () => {
  it("missing assets key is not-prepared, even with a book present", () => {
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

  it("a different householdId option is household-changed", () => {
    const result = coldLaunchOffline(preparedStorage(), { householdId: "home-2" });
    expect(result.ok).toBe(false);
    expect(result.status).toBe("household-changed");
  });

  it("the same householdId option still restores", () => {
    const result = coldLaunchOffline(preparedStorage(), { householdId: "home-1" });
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
  });

  it("every failure leaks nothing from the book and never throws", () => {
    const storage: OfflineStorage = {
      [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify({ cachedAssets: [], requiredAssets: {} }),
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(representativeBook()),
    };
    const result = coldLaunchOffline(storage, { householdId: "someone-else" });
    expect(result.ok).toBe(false);
    expect(result.catalog).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null });
    expect(result.xp).toBe(0);
    expect(result.campLayout).toEqual({});
    expect(result.queuedCampEdits).toEqual([]);
    expect(result.heroId).toBeNull();
    expect(result.crewId).toBeNull();
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game].available).toBe(false);
    }
    // No other crew's content leaked anywhere.
    expect(JSON.stringify(result)).not.toContain("Secret Beast");
    expect(JSON.stringify(result)).not.toContain("Stranger");
  });

  it("empty storage is not-prepared and does not throw", () => {
    const result = coldLaunchOffline({});
    expect(result.ok).toBe(false);
    expect(result.status).toBe("not-prepared");
  });
});

// ---------------------------------------------------------------------------
// coldLaunchOffline — restoration
// ---------------------------------------------------------------------------

describe("coldLaunchOffline restoration", () => {
  it("restores the selected crew's catalog, xp and campLayout", () => {
    const result = coldLaunchOffline(preparedStorage());
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.heroId).toBe("hero-1");
    expect(result.crewId).toBe("crew-1");
    expect(result.xp).toBe(120);
    expect(result.campLayout).toEqual({ placed: { friends_corner: "piece-1" }, frameStage: 2 });
    expect(result.catalog.creatures.map((c) => c.id)).toEqual(["creature-1", "creature-2"]);
    expect(result.catalog.friends.map((f) => f.id)).toEqual(["friend-1", "friend-2"]);
    expect(result.catalog.buddy?.id).toBe("friend-1");
  });

  it("restores queued camp edits from storage", () => {
    const result = coldLaunchOffline(preparedStorage());
    expect(result.queuedCampEdits).toEqual([
      { id: "edit-1", kind: "camp:place", payload: { spot: "tent", piece: "piece-1" } },
    ]);
  });

  it("another crew's entries never appear in the result", () => {
    const result = coldLaunchOffline(preparedStorage());
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("other-creature");
    expect(serialized).not.toContain("other-friend");
    expect(serialized).not.toContain("Secret Beast");
    expect(serialized).not.toContain("Stranger");
    expect(serialized).not.toContain("piece-9");
  });

  it("options override the book's selection", () => {
    const result = coldLaunchOffline(preparedStorage(), { heroId: "hero-2", crewId: "crew-2" });
    expect(result.ok).toBe(true);
    expect(result.heroId).toBe("hero-2");
    expect(result.crewId).toBe("crew-2");
    expect(result.xp).toBe(45);
    expect(result.catalog.creatures.map((c) => c.id)).toEqual(["other-creature"]);
    // And crew-1's content is nowhere.
    expect(JSON.stringify(result)).not.toContain("creature-1");
  });

  it("an unknown crew borrows nothing but still restores, echoing the request", () => {
    const result = coldLaunchOffline(preparedStorage(), { heroId: "hero-9", crewId: "crew-9" });
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.heroId).toBe("hero-9");
    expect(result.crewId).toBe("crew-9");
    expect(result.catalog).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null });
    expect(result.xp).toBe(0);
    expect(result.campLayout).toEqual({});
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game]).toMatchObject({ available: false, reason: "needs-discoveries" });
    }
  });

  it("buckets dedupe by id, order preserved", () => {
    const book = representativeBook();
    book.crews[0]!.catalog.creatures = [
      { id: "a", name: "A", art: "/a.png" },
      { id: "b", name: "B", art: "/b.png" },
      { id: "a", name: "A again", art: "/a2.png" },
    ];
    const result = coldLaunchOffline(preparedStorage(book));
    expect(result.catalog.creatures).toEqual([
      { id: "a", name: "A", art: "/a.png" },
      { id: "b", name: "B", art: "/b.png" },
    ]);
  });

  it("buddy survives only while its id is among the crew's friends", () => {
    const book = representativeBook();
    // Buddy is friend-1, who is in friends: kept.
    const kept = coldLaunchOffline(preparedStorage(book));
    expect(kept.catalog.buddy?.id).toBe("friend-1");
    expect(kept.catalog.friends.some((f) => f.id === "friend-1")).toBe(true);

    // Buddy points at someone no longer a friend: dropped to null.
    const dropped = representativeBook();
    dropped.crews[0]!.catalog.buddy = { id: "friend-9", name: "Ghost", art: "/art/ghost.png" };
    const gone = coldLaunchOffline(preparedStorage(dropped));
    expect(gone.catalog.buddy).toBeNull();
  });

  it("art listed in missingArt is restored as null, never a broken reference", () => {
    const book = representativeBook();
    const { storage } = prepareOfflineBook({
      book,
      cachedAssets: ALL_ASSETS,
      requiredAssets: REQUIRED_ASSETS,
      missingArt: ["/art/duckling.png"],
    });
    const result = coldLaunchOffline(storage);
    const duckling = result.catalog.friends.find((f) => f.id === "friend-1");
    expect(duckling).toEqual({ id: "friend-1", name: "Duckling", art: null });
    // The buddy is the same friend, so its art is nulled too.
    expect(result.catalog.buddy?.art).toBeNull();
    // Other art is untouched.
    expect(result.catalog.friends.find((f) => f.id === "friend-2")?.art).toBe("/art/bun.png");
  });

  it("a sparse book still restores; the journal opens", () => {
    const sparse: SavedBook = {
      householdId: "home-1",
      selectedHeroId: "hero-1",
      selectedCrewId: "crew-1",
      crews: [
        {
          crewId: "crew-1",
          heroId: "hero-1",
          xp: 0,
          campLayout: {},
          catalog: { creatures: [], settings: [], friends: [], campPieces: [], buddy: null },
        },
      ],
      queuedCampEdits: [],
    };
    const result = coldLaunchOffline(preparedStorage(sparse));
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.catalog.pictures).toEqual([]);
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game].available).toBe(false);
      expect(result.games[game].reason).toBe("needs-discoveries");
    }
  });

  it("does not mutate the storage it reads", () => {
    const storage = preparedStorage();
    const snapshot = { ...storage };
    coldLaunchOffline(storage);
    expect(storage).toEqual(snapshot);
  });
});

// ---------------------------------------------------------------------------
// coldLaunchOffline — availability
// ---------------------------------------------------------------------------

describe("coldLaunchOffline availability", () => {
  it("all four games are ready on a representative book with all assets cached", () => {
    const result = coldLaunchOffline(preparedStorage());
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game]).toEqual({ available: true, reason: "ready", missing: [] });
    }
    expect(result.session.available).toEqual(OFFLINE_GAMES);
  });

  it("hide-and-seek needs at least one setting and one friend", () => {
    const book = representativeBook();
    book.crews[0]!.catalog.settings = [];
    const noSetting = coldLaunchOffline(preparedStorage(book));
    expect(noSetting.games["hide-and-seek"]).toMatchObject({ available: false, reason: "needs-discoveries" });

    const book2 = representativeBook();
    book2.crews[0]!.catalog.friends = [];
    book2.crews[0]!.catalog.buddy = null;
    const noFriend = coldLaunchOffline(preparedStorage(book2));
    expect(noFriend.games["hide-and-seek"]).toMatchObject({ available: false, reason: "needs-discoveries" });
  });

  it("who-am-i needs at least two creatures", () => {
    const book = representativeBook();
    book.crews[0]!.catalog.creatures = [{ id: "creature-1", name: "Embermoth", art: "/art/embermoth.png" }];
    const result = coldLaunchOffline(preparedStorage(book));
    expect(result.games["who-am-i"]).toMatchObject({ available: false, reason: "needs-discoveries" });
  });

  it("whats-missing needs at least one camp piece", () => {
    const book = representativeBook();
    book.crews[0]!.catalog.campPieces = [];
    const result = coldLaunchOffline(preparedStorage(book));
    expect(result.games["whats-missing"]).toMatchObject({ available: false, reason: "needs-discoveries" });
  });

  it("concentration needs three distinct picture ids from pictures, else creatures+friends", () => {
    // pictures non-empty: pool is pictures.
    const book = representativeBook();
    book.crews[0]!.catalog.pictures = [
      { id: "p1", name: "P1", art: "/p1.png" },
      { id: "p2", name: "P2", art: "/p2.png" },
    ];
    const twoPics = coldLaunchOffline(preparedStorage(book));
    expect(twoPics.games.concentration).toMatchObject({ available: false, reason: "needs-discoveries" });

    // pictures empty: pool falls back to creatures+friends (2 creatures + 2 friends = 4 distinct).
    const book2 = representativeBook();
    book2.crews[0]!.catalog.pictures = [];
    const fallback = coldLaunchOffline(preparedStorage(book2));
    expect(fallback.games.concentration).toMatchObject({ available: true, reason: "ready" });

    // creatures+friends with fewer than 3 distinct ids.
    const book3 = representativeBook();
    book3.crews[0]!.catalog.pictures = [];
    book3.crews[0]!.catalog.creatures = [{ id: "c1", name: "C1", art: "/c1.png" }];
    book3.crews[0]!.catalog.friends = [{ id: "f1", name: "F1", art: "/f1.png" }];
    book3.crews[0]!.catalog.buddy = { id: "f1", name: "F1", art: "/f1.png" };
    const tooFew = coldLaunchOffline(preparedStorage(book3));
    expect(tooFew.games.concentration).toMatchObject({ available: false, reason: "needs-discoveries" });
  });

  it("a required asset not cached blocks only the games requiring it, as needs-download", () => {
    const { storage } = prepareOfflineBook({
      book: representativeBook(),
      cachedAssets: ALL_ASSETS.filter((a) => a !== "/art/blanket.png"),
      requiredAssets: REQUIRED_ASSETS,
    });
    const result = coldLaunchOffline(storage);
    expect(result.games["whats-missing"]).toEqual({
      available: false,
      reason: "needs-download",
      missing: ["/art/blanket.png"],
    });
    // The other games do not require the blanket.
    expect(result.games["hide-and-seek"].available).toBe(true);
    expect(result.games["who-am-i"].available).toBe(true);
    expect(result.games.concentration.available).toBe(true);
  });

  it("an asset listed in missingArt gives reason missing-artwork", () => {
    const { storage } = prepareOfflineBook({
      book: representativeBook(),
      cachedAssets: ALL_ASSETS,
      requiredAssets: REQUIRED_ASSETS,
      missingArt: ["/art/embermoth.png"],
    });
    const result = coldLaunchOffline(storage);
    // who-am-i and concentration both require the embermoth.
    expect(result.games["who-am-i"]).toEqual({
      available: false,
      reason: "missing-artwork",
      missing: ["/art/embermoth.png"],
    });
    expect(result.games.concentration).toEqual({
      available: false,
      reason: "missing-artwork",
      missing: ["/art/embermoth.png"],
    });
    // hide-and-seek and whats-missing do not require it.
    expect(result.games["hide-and-seek"].available).toBe(true);
    expect(result.games["whats-missing"].available).toBe(true);
  });

  it("needs-discoveries wins over asset reasons, but missing still lists asset gaps", () => {
    const book = representativeBook();
    book.crews[0]!.catalog.creatures = []; // who-am-i below minima
    const { storage } = prepareOfflineBook({
      book,
      cachedAssets: [], // nothing cached at all
      requiredAssets: REQUIRED_ASSETS,
    });
    const result = coldLaunchOffline(storage);
    expect(result.games["who-am-i"]).toEqual({
      available: false,
      reason: "needs-discoveries",
      missing: ["/art/embermoth.png", "/art/bone-crawler.png"],
    });
  });

  it("missing lists assets in required order, deduped", () => {
    const { storage } = prepareOfflineBook({
      book: representativeBook(),
      cachedAssets: [],
      requiredAssets: {
        concentration: ["/b.png", "/a.png", "/b.png", "/c.png"],
      },
    });
    const result = coldLaunchOffline(storage);
    expect(result.games.concentration.missing).toEqual(["/b.png", "/a.png", "/c.png"]);
  });

  it("session.available lists only available games in OFFLINE_GAMES order", () => {
    const { storage } = prepareOfflineBook({
      book: representativeBook(),
      cachedAssets: ALL_ASSETS.filter((a) => a !== "/art/blanket.png" && a !== "/art/woods.png"),
      requiredAssets: REQUIRED_ASSETS,
    });
    const result = coldLaunchOffline(storage);
    expect(result.session.available).toEqual(["who-am-i", "concentration"]);
  });
});

// ---------------------------------------------------------------------------
// Session journey
// ---------------------------------------------------------------------------

describe("offlineSessionReduce", () => {
  function launchedSession(): Session {
    return coldLaunchOffline(preparedStorage()).session;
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
    expect(session.heroId).toBe("hero-1");
    expect(session.crewId).toBe("crew-1");
    expect(session.message).toBeNull();
  });

  it("open-picker moves camp to picker", () => {
    const session = launchedSession();
    const next = offlineSessionReduce(session, { type: "open-picker" });
    expect(next.screen).toBe("picker");
    // From picker or playing it is a no-op.
    expect(offlineSessionReduce(next, { type: "open-picker" })).toBe(next);
  });

  it("start from picker on an available game plays it", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    expect(session.screen).toBe("playing");
    expect(session.gameId).toBe("hide-and-seek");
    expect(session.message).toBeNull();
  });

  it("start on an unavailable game stays in picker with a kid-friendly message", () => {
    const book = representativeBook();
    book.crews[0]!.catalog.creatures = []; // who-am-i unavailable
    let session = coldLaunchOffline(preparedStorage(book)).session;
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "who-am-i" });
    expect(session.screen).toBe("picker");
    expect(session.gameId).toBeNull();
    expect(session.message).toBeTruthy();
    // Names no undiscovered or other-crew content.
    expect(session.message).not.toContain("Secret Beast");
    expect(session.message).not.toContain("Embermoth");
  });

  it("start while already playing is a no-op, same or different game", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    const same = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    expect(same).toBe(session);
    const different = offlineSessionReduce(session, { type: "start", game: "concentration" });
    expect(different).toBe(session);
  });

  it("replay while playing increments that game's count and stays playing", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "concentration" });
    session = offlineSessionReduce(session, { type: "replay" });
    session = offlineSessionReduce(session, { type: "replay" });
    expect(session.screen).toBe("playing");
    expect(session.replays.concentration).toBe(2);
    expect(session.replays["hide-and-seek"]).toBe(0);
  });

  it("replay outside playing is a no-op", () => {
    const session = launchedSession();
    expect(offlineSessionReduce(session, { type: "replay" })).toBe(session);
    const picker = offlineSessionReduce(session, { type: "open-picker" });
    expect(offlineSessionReduce(picker, { type: "replay" })).toBe(picker);
  });

  it("finish while playing records the game once, in finish order, and returns to picker", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "whats-missing" });
    session = offlineSessionReduce(session, { type: "finish" });
    expect(session.screen).toBe("picker");
    expect(session.gameId).toBeNull();
    expect(session.finished).toEqual(["whats-missing"]);

    // Finish another: order is finish order.
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    session = offlineSessionReduce(session, { type: "finish" });
    expect(session.finished).toEqual(["whats-missing", "hide-and-seek"]);

    // Re-finishing the same game does not duplicate it.
    session = offlineSessionReduce(session, { type: "start", game: "whats-missing" });
    session = offlineSessionReduce(session, { type: "finish" });
    expect(session.finished).toEqual(["whats-missing", "hide-and-seek"]);
  });

  it("finish outside playing is a no-op", () => {
    const session = launchedSession();
    expect(offlineSessionReduce(session, { type: "finish" })).toBe(session);
  });

  it("a finished game may be started again", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "who-am-i" });
    session = offlineSessionReduce(session, { type: "finish" });
    session = offlineSessionReduce(session, { type: "start", game: "who-am-i" });
    expect(session.screen).toBe("playing");
    expect(session.gameId).toBe("who-am-i");
  });

  it("handoff while playing hide-and-seek sets handoff; otherwise no-op", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    session = offlineSessionReduce(session, { type: "handoff" });
    expect(session.handoff).toBe(true);

    // Not while playing another game.
    let other = launchedSession();
    other = offlineSessionReduce(other, { type: "open-picker" });
    other = offlineSessionReduce(other, { type: "start", game: "who-am-i" });
    expect(offlineSessionReduce(other, { type: "handoff" })).toBe(other);

    // Not outside playing.
    const camp = launchedSession();
    expect(offlineSessionReduce(camp, { type: "handoff" })).toBe(camp);
  });

  it("habitat-match while playing concentration sets habitatMatched; otherwise no-op", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "concentration" });
    session = offlineSessionReduce(session, { type: "habitat-match" });
    expect(session.habitatMatched).toBe(true);

    let other = launchedSession();
    other = offlineSessionReduce(other, { type: "open-picker" });
    other = offlineSessionReduce(other, { type: "start", game: "hide-and-seek" });
    expect(offlineSessionReduce(other, { type: "habitat-match" })).toBe(other);
  });

  it("back walks playing to picker to camp; camp is a no-op", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });

    const toPicker = offlineSessionReduce(session, { type: "back" });
    expect(toPicker.screen).toBe("picker");
    expect(toPicker.gameId).toBeNull();
    // Back from playing does not finish the game.
    expect(toPicker.finished).toEqual([]);

    const toCamp = offlineSessionReduce(toPicker, { type: "back" });
    expect(toCamp.screen).toBe("camp");

    expect(offlineSessionReduce(toCamp, { type: "back" })).toBe(toCamp);
  });

  it("exit from any screen returns to camp, keeping finished and replays", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "concentration" });
    session = offlineSessionReduce(session, { type: "replay" });
    session = offlineSessionReduce(session, { type: "finish" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });

    const exited = offlineSessionReduce(session, { type: "exit" });
    expect(exited.screen).toBe("camp");
    expect(exited.gameId).toBeNull();
    expect(exited.finished).toEqual(["concentration"]);
    expect(exited.replays.concentration).toBe(1);
  });

  it("the reducer never mutates the input session", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    const snapshot = JSON.parse(JSON.stringify(session));
    for (const action of [
      { type: "replay" },
      { type: "handoff" },
      { type: "finish" },
      { type: "back" },
      { type: "exit" },
      { type: "open-picker" },
      { type: "start", game: "who-am-i" },
      { type: "habitat-match" },
    ] as const) {
      offlineSessionReduce(session, action);
    }
    expect(session).toEqual(snapshot);
  });

  it("the session never carries catalog or answer content", () => {
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    session = offlineSessionReduce(session, { type: "start", game: "hide-and-seek" });
    session = offlineSessionReduce(session, { type: "handoff" });
    const serialized = JSON.stringify(session);
    expect(serialized).not.toContain("Duckling");
    expect(serialized).not.toContain("Embermoth");
    expect(serialized).not.toContain("/art/");
  });

  it("finish and replay each game in a full journey", () => {
    // The repeatable headless journey: finish and replay each of the four games.
    let session = launchedSession();
    session = offlineSessionReduce(session, { type: "open-picker" });
    for (const game of OFFLINE_GAMES) {
      session = offlineSessionReduce(session, { type: "start", game });
      expect(session.screen).toBe("playing");
      expect(session.gameId).toBe(game);
      session = offlineSessionReduce(session, { type: "replay" });
      expect(session.replays[game]).toBe(1);
      session = offlineSessionReduce(session, { type: "finish" });
      expect(session.screen).toBe("picker");
    }
    expect(session.finished).toEqual(OFFLINE_GAMES);
    // Handoff and habitat matching were exercised along the way.
    let s2 = launchedSession();
    s2 = offlineSessionReduce(s2, { type: "open-picker" });
    s2 = offlineSessionReduce(s2, { type: "start", game: "hide-and-seek" });
    s2 = offlineSessionReduce(s2, { type: "handoff" });
    expect(s2.handoff).toBe(true);
    s2 = offlineSessionReduce(s2, { type: "finish" });
    s2 = offlineSessionReduce(s2, { type: "start", game: "concentration" });
    s2 = offlineSessionReduce(s2, { type: "habitat-match" });
    expect(s2.habitatMatched).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// queueOfflineCampEdit
// ---------------------------------------------------------------------------

describe("queueOfflineCampEdit", () => {
  it("appends a legitimate edit under the queued-edits key, original unmutated", () => {
    const storage = preparedStorage();
    const snapshot = { ...storage };
    const result = queueOfflineCampEdit(storage, { id: "edit-2", kind: "camp:place", payload: { spot: "tent" } });
    expect(result.queued).toBe(true);
    expect(result.reason).toBeUndefined();
    // Original untouched.
    expect(storage).toEqual(snapshot);
    // New storage has both edits.
    const edits = JSON.parse(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!);
    expect(edits.map((e: { id: string }) => e.id)).toEqual(["edit-1", "edit-2"]);
    // Other keys carried over.
    expect(result.storage[OFFLINE_STORAGE_KEYS.book]).toBe(storage[OFFLINE_STORAGE_KEYS.book]);
  });

  it("works on storage with no queued-edits key yet", () => {
    const storage: OfflineStorage = {
      [OFFLINE_STORAGE_KEYS.book]: "{}",
      [OFFLINE_STORAGE_KEYS.assets]: "{}",
    };
    const result = queueOfflineCampEdit(storage, { id: "e1", kind: "camp:rename" });
    expect(result.queued).toBe(true);
    expect(JSON.parse(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toEqual([
      { id: "e1", kind: "camp:rename" },
    ]);
  });

  it("re-queueing the same id is idempotent", () => {
    const storage = preparedStorage();
    const result = queueOfflineCampEdit(storage, { id: "edit-1", kind: "camp:place" });
    expect(result.queued).toBe(false);
    expect(result.reason).toBe("duplicate");
    // Content unchanged.
    expect(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]).toBe(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]);
  });

  it("refuses an edit whose kind starts with gameplay:", () => {
    const storage = preparedStorage();
    const snapshot = { ...storage };
    const result = queueOfflineCampEdit(storage, { id: "evil", kind: "gameplay:xp", payload: { xp: 999 } });
    expect(result.queued).toBe(false);
    expect(result.reason).toBe("gameplay-write-refused");
    expect(result.storage).toEqual(snapshot);
    expect(storage).toEqual(snapshot);
  });

  it("queued edits are restored by the next cold launch", () => {
    const storage = preparedStorage();
    const queued = queueOfflineCampEdit(storage, { id: "edit-2", kind: "camp:place" });
    const result = coldLaunchOffline(queued.storage);
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1", "edit-2"]);
  });
});

// ---------------------------------------------------------------------------
// verifyReconnect
// ---------------------------------------------------------------------------

describe("verifyReconnect", () => {
  it("passes when nothing changed during play", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    // Play: launch + a full session journey. Storage is never written.
    let session = before.session;
    session = offlineSessionReduce(session, { type: "open-picker" });
    for (const game of OFFLINE_GAMES) {
      session = offlineSessionReduce(session, { type: "start", game });
      session = offlineSessionReduce(session, { type: "replay" });
      session = offlineSessionReduce(session, { type: "finish" });
    }
    const result = verifyReconnect(before, storage);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1"]);
  });

  it("flags saved-book-lost when the book or assets go missing or corrupt", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);

    const noBook = { ...storage };
    delete noBook[OFFLINE_STORAGE_KEYS.book];
    expect(verifyReconnect(before, noBook).violations).toContain("saved-book-lost");

    const noAssets = { ...storage };
    delete noAssets[OFFLINE_STORAGE_KEYS.assets];
    expect(verifyReconnect(before, noAssets).violations).toContain("saved-book-lost");

    const corrupt = { ...storage, [OFFLINE_STORAGE_KEYS.book]: "{oops" };
    expect(verifyReconnect(before, corrupt).violations).toContain("saved-book-lost");
  });

  it("flags crew-isolation when the launched crew is gone or its hero changed", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);

    const book = JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!);
    const goneCrew = JSON.parse(JSON.stringify(book));
    goneCrew.crews = goneCrew.crews.filter((c: { crewId: string }) => c.crewId !== "crew-1");
    const goneStorage = { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(goneCrew) };
    expect(verifyReconnect(before, goneStorage).violations).toContain("crew-isolation");

    const changedHero = JSON.parse(JSON.stringify(book));
    changedHero.crews[0].heroId = "hero-99";
    const heroStorage = { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(changedHero) };
    expect(verifyReconnect(before, heroStorage).violations).toContain("crew-isolation");
  });

  it("flags xp-changed when the stored crew's xp moved", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    const book = JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!);
    book.crews[0].xp = before.xp + 50;
    const moved = { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(book) };
    expect(verifyReconnect(before, moved).violations).toContain("xp-changed");
  });

  it("flags camp-layout-changed on content change but not on key reordering", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    const book = JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!);

    // Same content, keys re-serialized in a different order at every level: unchanged.
    const reordered = JSON.parse(JSON.stringify(book));
    reordered.crews[0].campLayout = { frameStage: 2, placed: { friends_corner: "piece-1" } };
    const reorderedStorage = { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(reordered) };
    const okResult = verifyReconnect(before, reorderedStorage);
    expect(okResult.violations).not.toContain("camp-layout-changed");

    // Nested key reorder too.
    const nestedBook = representativeBook();
    nestedBook.crews[0]!.campLayout = { outer: { b: 1, a: { y: 2, x: 1 } }, list: [1, 2, 3] };
    const nestedStorage = preparedStorage(nestedBook);
    const nestedBefore = coldLaunchOffline(nestedStorage);
    const nestedReordered = JSON.parse(nestedStorage[OFFLINE_STORAGE_KEYS.book]!);
    nestedReordered.crews[0].campLayout = { list: [1, 2, 3], outer: { a: { x: 1, y: 2 }, b: 1 } };
    const nestedResult = verifyReconnect(nestedBefore, {
      ...nestedStorage,
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(nestedReordered),
    });
    expect(nestedResult.violations).not.toContain("camp-layout-changed");

    // Array order is content: a reordered array flags.
    const arrayReordered = JSON.parse(nestedStorage[OFFLINE_STORAGE_KEYS.book]!);
    arrayReordered.crews[0].campLayout = { outer: { b: 1, a: { y: 2, x: 1 } }, list: [3, 2, 1] };
    const arrayResult = verifyReconnect(nestedBefore, {
      ...nestedStorage,
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(arrayReordered),
    });
    expect(arrayResult.violations).toContain("camp-layout-changed");

    // Real content change flags.
    const changed = JSON.parse(JSON.stringify(book));
    changed.crews[0].campLayout = { placed: { friends_corner: "piece-2" }, frameStage: 2 };
    const changedStorage = { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(changed) };
    expect(verifyReconnect(before, changedStorage).violations).toContain("camp-layout-changed");
  });

  it("flags queued-camp-edits-lost when a launch-time edit id is absent; extras are fine", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);

    const lost = {
      ...storage,
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify([]),
    };
    expect(verifyReconnect(before, lost).violations).toContain("queued-camp-edits-lost");

    // Extra legitimate edits are fine.
    const extra = queueOfflineCampEdit(storage, { id: "edit-2", kind: "camp:place" });
    const okResult = verifyReconnect(before, extra.storage);
    expect(okResult.ok).toBe(true);
    expect(okResult.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1", "edit-2"]);
  });

  it("flags gameplay-writes-queued when a stored edit has a gameplay: kind", () => {
    const storage = preparedStorage();
    const before = coldLaunchOffline(storage);
    const poisoned = {
      ...storage,
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify([
        { id: "edit-1", kind: "camp:place" },
        { id: "evil", kind: "gameplay:xp" },
      ]),
    };
    const result = verifyReconnect(before, poisoned);
    expect(result.ok).toBe(false);
    expect(result.violations).toContain("gameplay-writes-queued");
  });

  it("never throws, even on garbage storage", () => {
    const before = coldLaunchOffline(preparedStorage());
    const garbage: OfflineStorage = {
      [OFFLINE_STORAGE_KEYS.book]: "<<<",
      [OFFLINE_STORAGE_KEYS.assets]: ">>>",
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: "???",
    };
    const result = verifyReconnect(before, garbage);
    expect(result.ok).toBe(false);
    expect(typeof result.violations[0]).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// recordOfflineChecks
// ---------------------------------------------------------------------------

describe("recordOfflineChecks", () => {
  it("treats absent checks as not-run, never passed", () => {
    const result = recordOfflineChecks({});
    expect(result.passed).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(result.notRun).toEqual([...OFFLINE_CHECKS]);
    expect(result.complete).toBe(false);
  });

  it("lists each bucket in OFFLINE_CHECKS order regardless of input key order", () => {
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
      "hide-and-seek",
      "whats-missing",
      "concentration",
      "habitat-matching",
      "missing-artwork",
      "reconnect-no-game-writes",
      "journal-navigation",
    ]);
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

    // One failure breaks completeness.
    const oneFailed = recordOfflineChecks({ ...all, handoff: "failed" });
    expect(oneFailed.complete).toBe(false);

    // One not-run breaks completeness.
    const oneNotRun = recordOfflineChecks({ ...all, "journal-navigation": "not-run" });
    expect(oneNotRun.complete).toBe(false);
    expect(oneNotRun.notRun).toEqual(["journal-navigation"]);
  });

  it("ignores keys that are not in OFFLINE_CHECKS", () => {
    const result = recordOfflineChecks({ "some-other-check": "passed" });
    expect(result.passed).toEqual([]);
    expect(result.notRun).toEqual([...OFFLINE_CHECKS]);
  });
});

// ---------------------------------------------------------------------------
// End-to-end: the acceptance journey, headless
// ---------------------------------------------------------------------------

describe("the offline launch journey, end to end (#814)", () => {
  it("prepare once, cold launch offline, finish and replay each game, reconnect clean", () => {
    // Online, once: prepare. No game has been opened.
    const book = representativeBook();
    const { storage, preparedFor } = prepareOfflineBook({
      book,
      cachedAssets: ALL_ASSETS,
      requiredAssets: REQUIRED_ASSETS,
    });
    expect(preparedFor).toBe("home-1");

    // Offline, fresh: cold launch from the seeded strings alone.
    const launched = coldLaunchOffline(storage);
    expect(launched.ok).toBe(true);
    expect(launched.status).toBe("restored");

    // Finish and replay each game; exercise handoff and habitat matching.
    let session = launched.session;
    session = offlineSessionReduce(session, { type: "open-picker" });
    for (const game of OFFLINE_GAMES) {
      session = offlineSessionReduce(session, { type: "start", game });
      expect(session.gameId).toBe(game);
      if (game === "hide-and-seek") {
        session = offlineSessionReduce(session, { type: "handoff" });
        expect(session.handoff).toBe(true);
      }
      if (game === "concentration") {
        session = offlineSessionReduce(session, { type: "habitat-match" });
        expect(session.habitatMatched).toBe(true);
      }
      session = offlineSessionReduce(session, { type: "finish" });
      // Replay: a finished game may be started again.
      session = offlineSessionReduce(session, { type: "start", game });
      session = offlineSessionReduce(session, { type: "replay" });
      expect(session.replays[game]).toBe(1);
      session = offlineSessionReduce(session, { type: "finish" });
    }
    expect(session.finished).toEqual(OFFLINE_GAMES);

    // Play wrote nothing: storage is byte-identical.
    expect(storage).toEqual(prepareOfflineBook({
      book,
      cachedAssets: ALL_ASSETS,
      requiredAssets: REQUIRED_ASSETS,
    }).storage);

    // Reconnect: no game writes, no XP changes, no lost queued camp edits.
    const reconnect = verifyReconnect(launched, storage);
    expect(reconnect.ok).toBe(true);
    expect(reconnect.violations).toEqual([]);
    expect(reconnect.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1"]);
  });

  it("a sparse book with missing artwork still opens the journal and stays honest", () => {
    const sparse: SavedBook = {
      householdId: "home-1",
      selectedHeroId: "hero-1",
      selectedCrewId: "crew-1",
      crews: [
        {
          crewId: "crew-1",
          heroId: "hero-1",
          xp: 10,
          campLayout: {},
          catalog: {
            creatures: [{ id: "c1", name: "Embermoth", art: "/art/gone.png" }],
            settings: [],
            friends: [],
            campPieces: [],
            buddy: null,
          },
        },
      ],
      queuedCampEdits: [],
    };
    const { storage } = prepareOfflineBook({
      book: sparse,
      cachedAssets: [],
      requiredAssets: REQUIRED_ASSETS,
      missingArt: ["/art/gone.png"],
    });
    const launched = coldLaunchOffline(storage);
    // The journal opens: the launch restores.
    expect(launched.ok).toBe(true);
    expect(launched.status).toBe("restored");
    // Missing artwork is honest: art nulled, never a broken reference.
    expect(launched.catalog.creatures[0]).toEqual({ id: "c1", name: "Embermoth", art: null });
    // Nothing is advertised as playable.
    for (const game of OFFLINE_GAMES) {
      expect(launched.games[game].available).toBe(false);
    }
    expect(launched.session.available).toEqual([]);

    // A legitimate camp edit queues; a gameplay write is refused.
    const edit = queueOfflineCampEdit(storage, { id: "e1", kind: "camp:place" });
    expect(edit.queued).toBe(true);
    const refused = queueOfflineCampEdit(edit.storage, { id: "e2", kind: "gameplay:finish" });
    expect(refused.queued).toBe(false);
    expect(refused.reason).toBe("gameplay-write-refused");

    // Reconnect after that legitimate edit: no violations, edit preserved.
    const reconnect = verifyReconnect(launched, edit.storage);
    expect(reconnect.ok).toBe(true);
    expect(reconnect.queuedCampEdits.map((e) => e.id)).toEqual(["e1"]);
  });

  it("crew isolation holds across launch, play and reconnect", () => {
    const storage = preparedStorage();
    // Launch as crew-2: only crew-2's content.
    const asCrew2 = coldLaunchOffline(storage, { crewId: "crew-2", heroId: "hero-2" });
    expect(asCrew2.ok).toBe(true);
    expect(asCrew2.catalog.creatures.map((c) => c.id)).toEqual(["other-creature"]);
    expect(JSON.stringify(asCrew2)).not.toContain("creature-1");

    // Play a little (who-am-i needs 2 creatures, so nothing is available: honest).
    expect(asCrew2.session.available).toEqual([]);

    // Reconnect as crew-2: the stored crew-2 is intact, hero unchanged.
    const reconnect = verifyReconnect(asCrew2, storage);
    expect(reconnect.ok).toBe(true);

    // Launch as crew-1 and verify crew-2's data is untouched by crew-1's play.
    const asCrew1 = coldLaunchOffline(storage);
    const reconnect1 = verifyReconnect(asCrew1, storage);
    expect(reconnect1.ok).toBe(true);
  });

  it("records honestly which checks ran", () => {
    // The headless core ran these; browser and phone checks did not run here.
    const record = recordOfflineChecks({
      "cold-offline-launch": "passed",
      "hide-and-seek": "passed",
      "who-am-i": "passed",
      "whats-missing": "passed",
      concentration: "passed",
      handoff: "passed",
      "habitat-matching": "passed",
      "sparse-book": "passed",
      "missing-artwork": "passed",
      "reconnect-no-game-writes": "passed",
      "crew-isolation": "passed",
      // journal-navigation: not run here (browser UI, rubric-separate).
    });
    expect(record.passed).toEqual([
      "cold-offline-launch",
      "hide-and-seek",
      "who-am-i",
      "whats-missing",
      "concentration",
      "handoff",
      "habitat-matching",
      "sparse-book",
      "missing-artwork",
      "reconnect-no-game-writes",
      "crew-isolation",
    ]);
    expect(record.notRun).toEqual(["journal-navigation"]);
    expect(record.complete).toBe(false);
  });
});
