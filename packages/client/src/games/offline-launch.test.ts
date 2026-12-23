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
} from "./offline-launch";
import type {
  Action,
  Catalog,
  ColdLaunchResult,
  Entry,
  Game,
  OfflineStorage,
  QueuedCampEdit,
  SavedBook,
} from "./offline-launch";

/* ------------------------------------------------------------------ */
/* Fixtures                                                             */
/* ------------------------------------------------------------------ */

const entry = (id: string, art: string | null = `/art/${id}.png`): Entry => ({
  id,
  name: `name-${id}`,
  art,
});

const FULL_CACHED = [
  "/code/hide-and-seek.js",
  "/code/who-am-i.js",
  "/code/whats-missing.js",
  "/code/concentration.js",
];

const FULL_REQUIRED: Partial<Record<Game, string[]>> = {
  "hide-and-seek": ["/code/hide-and-seek.js"],
  "who-am-i": ["/code/who-am-i.js"],
  "whats-missing": ["/code/whats-missing.js"],
  concentration: ["/code/concentration.js"],
};

/** A representative saved book: two crews, a rich catalog, a queued edit. */
function representativeBook(): SavedBook {
  return {
    householdId: "home-1",
    selectedHeroId: "hero-a",
    selectedCrewId: "crew-a",
    crews: [
      {
        crewId: "crew-a",
        heroId: "hero-a",
        xp: 120,
        campLayout: {
          tent: "green",
          nest: { spots: ["a", "b"], detail: { level: 2, flags: { x: true, y: false } } },
        },
        catalog: {
          creatures: [entry("creature-1"), entry("creature-2"), entry("creature-3")],
          settings: [entry("setting-1"), entry("setting-2")],
          friends: [entry("friend-1"), entry("friend-2")],
          campPieces: [entry("piece-1"), entry("piece-2")],
          pictures: [entry("pic-1"), entry("pic-2"), entry("pic-3")],
          buddy: entry("friend-1"),
        },
      },
      {
        crewId: "crew-b",
        heroId: "hero-b",
        xp: 5,
        campLayout: { tent: "red" },
        catalog: {
          creatures: [entry("other-creature")],
          settings: [entry("other-setting")],
          friends: [entry("other-friend")],
          campPieces: [entry("other-piece")],
          pictures: [entry("other-pic-1"), entry("other-pic-2"), entry("other-pic-3")],
          buddy: null,
        },
      },
    ],
    queuedCampEdits: [{ id: "edit-1", kind: "camp:move", payload: { piece: "piece-1", to: "lake" } }],
  };
}

/** A single-crew book over a given catalog (empty buckets by default). */
function bookWith(
  catalog: Partial<Catalog>,
  opts: { xp?: number; campLayout?: Record<string, unknown>; queuedCampEdits?: QueuedCampEdit[] } = {},
): SavedBook {
  return {
    householdId: "home-1",
    selectedHeroId: "hero-a",
    selectedCrewId: "crew-a",
    crews: [
      {
        crewId: "crew-a",
        heroId: "hero-a",
        xp: opts.xp ?? 0,
        campLayout: opts.campLayout ?? {},
        catalog: {
          creatures: [],
          settings: [],
          friends: [],
          campPieces: [],
          pictures: [],
          buddy: null,
          ...catalog,
        },
      },
    ],
    queuedCampEdits: opts.queuedCampEdits ?? [],
  };
}

/** A catalog that meets every game's minima. */
function fullCatalog(): Catalog {
  return {
    creatures: [entry("c1"), entry("c2")],
    settings: [entry("s1")],
    friends: [entry("f1")],
    campPieces: [entry("p1")],
    pictures: [entry("pic1"), entry("pic2"), entry("pic3")],
    buddy: null,
  };
}

function prepareStorage(
  book: SavedBook,
  manifest: {
    cachedAssets?: string[];
    requiredAssets?: Partial<Record<Game, string[]>>;
    missingArt?: string[];
  } = {},
): OfflineStorage {
  return prepareOfflineBook({
    book,
    cachedAssets: manifest.cachedAssets ?? [...FULL_CACHED],
    requiredAssets: manifest.requiredAssets ?? FULL_REQUIRED,
    missingArt: manifest.missingArt,
  }).storage;
}

function mutateBook(storage: OfflineStorage, fn: (book: SavedBook) => void): OfflineStorage {
  const book = JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!) as SavedBook;
  fn(book);
  return { ...storage, [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(book) };
}

function withQueued(storage: OfflineStorage, edits: unknown): OfflineStorage {
  return { ...storage, [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify(edits) };
}

/** Freezing inputs makes any mutation throw under strict mode. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

function expectEmptyFailure(result: ColdLaunchResult, status: string) {
  expect(result.ok).toBe(false);
  expect(result.status).toBe(status);
  expect(result.heroId).toBeNull();
  expect(result.crewId).toBeNull();
  expect(result.catalog).toEqual({
    creatures: [],
    settings: [],
    friends: [],
    campPieces: [],
    pictures: [],
    buddy: null,
  });
  for (const game of OFFLINE_GAMES) {
    expect(result.games[game]).toEqual({ available: false, reason: "needs-discoveries", missing: [] });
  }
  expect(result.xp).toBe(0);
  expect(result.campLayout).toEqual({});
  expect(result.queuedCampEdits).toEqual([]);
  expect(result.session.screen).toBe("camp");
  expect(result.session.available).toEqual([]);
  expect(result.session.heroId).toBeNull();
  expect(result.session.crewId).toBeNull();
}

/* ------------------------------------------------------------------ */
/* Tests                                                                */
/* ------------------------------------------------------------------ */

describe("pinned constants (#814)", () => {
  it("pins the games, storage keys and check list exactly", () => {
    expect(OFFLINE_GAMES).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(OFFLINE_STORAGE_KEYS).toEqual({
      book: "camp-games:offline-book:v1",
      assets: "camp-games:offline-assets:v1",
      queuedCampEdits: "camp-games:queued-camp-edits:v1",
    });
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

describe("prepareOfflineBook", () => {
  it("writes exactly the three pinned keys as JSON strings", () => {
    const book = representativeBook();
    const { storage, preparedFor } = prepareOfflineBook({
      book,
      cachedAssets: ["/a.js"],
      requiredAssets: { "who-am-i": ["/a.js"] },
      missingArt: ["/art/x.png"],
    });
    expect(preparedFor).toBe("home-1");
    expect(Object.keys(storage).sort()).toEqual(
      [OFFLINE_STORAGE_KEYS.assets, OFFLINE_STORAGE_KEYS.book, OFFLINE_STORAGE_KEYS.queuedCampEdits].sort(),
    );
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.book]!)).toEqual(book);
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.assets]!)).toEqual({
      cachedAssets: ["/a.js"],
      requiredAssets: { "who-am-i": ["/a.js"] },
      missingArt: ["/art/x.png"],
    });
    expect(JSON.parse(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toEqual(book.queuedCampEdits);
  });

  it("omits missingArt when not given and never mutates its input", () => {
    const input = deepFreeze({
      book: representativeBook(),
      cachedAssets: [] as string[],
      requiredAssets: {} as Partial<Record<Game, string[]>>,
    });
    const snapshot = JSON.stringify(input);
    const { storage } = prepareOfflineBook(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    const manifest = JSON.parse(storage[OFFLINE_STORAGE_KEYS.assets]!);
    expect("missingArt" in manifest).toBe(false);
  });

  it("round-trips through a cold launch", () => {
    const { storage } = prepareOfflineBook({
      book: representativeBook(),
      cachedAssets: [...FULL_CACHED],
      requiredAssets: FULL_REQUIRED,
    });
    const result = coldLaunchOffline(storage);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
  });
});

describe("coldLaunchOffline failures", () => {
  it("empty storage is not-prepared", () => {
    expectEmptyFailure(coldLaunchOffline({}), "not-prepared");
  });

  it("a book without the assets key is still not-prepared", () => {
    const storage = { [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(representativeBook()) };
    expectEmptyFailure(coldLaunchOffline(storage), "not-prepared");
  });

  it("assets without a book is no-saved-book", () => {
    const storage = {
      [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify({ cachedAssets: [], requiredAssets: {} }),
    };
    expectEmptyFailure(coldLaunchOffline(storage), "no-saved-book");
  });

  it("unparseable JSON under any pinned key is corrupt-storage", () => {
    const good = prepareStorage(representativeBook());
    expectEmptyFailure(
      coldLaunchOffline({ ...good, [OFFLINE_STORAGE_KEYS.assets]: "{oops" }),
      "corrupt-storage",
    );
    expectEmptyFailure(
      coldLaunchOffline({ ...good, [OFFLINE_STORAGE_KEYS.book]: "{oops" }),
      "corrupt-storage",
    );
    expectEmptyFailure(
      coldLaunchOffline({ ...good, [OFFLINE_STORAGE_KEYS.queuedCampEdits]: "{oops" }),
      "corrupt-storage",
    );
  });

  it("wrong-shape JSON under a pinned key is corrupt-storage", () => {
    const good = prepareStorage(representativeBook());
    expectEmptyFailure(
      coldLaunchOffline({ ...good, [OFFLINE_STORAGE_KEYS.book]: '"hello"' }),
      "corrupt-storage",
    );
    expectEmptyFailure(
      coldLaunchOffline({ ...good, [OFFLINE_STORAGE_KEYS.book]: '{"foo":1}' }),
      "corrupt-storage",
    );
    expectEmptyFailure(
      coldLaunchOffline({ ...good, [OFFLINE_STORAGE_KEYS.assets]: "[1,2]" }),
      "corrupt-storage",
    );
  });

  it("a different household is household-changed", () => {
    const storage = prepareStorage(representativeBook());
    expectEmptyFailure(coldLaunchOffline(storage, { householdId: "home-2" }), "household-changed");
    expect(coldLaunchOffline(storage, { householdId: "home-1" }).status).toBe("restored");
  });

  it("never throws, whatever the storage holds", () => {
    const weird = {
      [OFFLINE_STORAGE_KEYS.book]: "null",
      [OFFLINE_STORAGE_KEYS.assets]: "123",
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: '"x"',
    };
    expect(() => coldLaunchOffline(weird)).not.toThrow();
    expect(coldLaunchOffline(weird).ok).toBe(false);
    expect(
      () => coldLaunchOffline({ [OFFLINE_STORAGE_KEYS.assets]: 42 as unknown as string }),
    ).not.toThrow();
  });

  it("leaks nothing from the book on failure", () => {
    const storage = prepareStorage(representativeBook());
    const result = coldLaunchOffline(storage, { householdId: "home-2" });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("creature-1");
    expect(serialized).not.toContain("hero-a");
    expect(serialized).not.toContain("edit-1");
  });
});

describe("coldLaunchOffline restore", () => {
  it("restores the selected crew from the seeded strings alone", () => {
    const book = representativeBook();
    const storage = deepFreeze(prepareStorage(book));
    const snapshot = JSON.stringify(storage);
    const result = coldLaunchOffline(storage);
    expect(JSON.stringify(storage)).toBe(snapshot); // launch never writes
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.heroId).toBe("hero-a");
    expect(result.crewId).toBe("crew-a");
    expect(result.xp).toBe(120);
    expect(result.campLayout).toEqual(book.crews[0]!.campLayout);
    expect(result.queuedCampEdits).toEqual(book.queuedCampEdits);
    expect(result.catalog.creatures.map((e) => e.id)).toEqual(["creature-1", "creature-2", "creature-3"]);
    expect(result.catalog.pictures.map((e) => e.id)).toEqual(["pic-1", "pic-2", "pic-3"]);
    expect(result.catalog.buddy).toEqual(entry("friend-1"));
    expect(result.catalog.friends.map((e) => e.id)).toContain("friend-1");
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game]).toEqual({ available: true, reason: "ready", missing: [] });
    }
    expect(result.session.available).toEqual([...OFFLINE_GAMES]);
  });

  it("is deterministic and keeps no prior session", () => {
    const storage = prepareStorage(representativeBook());
    const first = coldLaunchOffline(storage);
    let s = offlineSessionReduce(first.session, { type: "open-picker" });
    s = offlineSessionReduce(s, { type: "start", game: "who-am-i" });
    s = offlineSessionReduce(s, { type: "finish" });
    expect(s.finished).toEqual(["who-am-i"]);
    const second = coldLaunchOffline(storage);
    expect(second.session).toEqual(first.session);
    expect(second.session.finished).toEqual([]);
    expect(second.session.screen).toBe("camp");
  });

  it("ignores unrelated storage keys", () => {
    const storage = { ...prepareStorage(representativeBook()), "unrelated:key": "value" };
    expect(coldLaunchOffline(storage).status).toBe("restored");
  });
});

describe("crew isolation and selection", () => {
  it("leaks nothing of another crew", () => {
    const result = coldLaunchOffline(prepareStorage(representativeBook()));
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("other-");
    expect(serialized).not.toContain('"hero-b"');
    expect(serialized).not.toContain('"crew-b"');
    expect(serialized).not.toContain('"red"');
    expect(result.xp).toBe(120);
  });

  it("options override the saved selection", () => {
    const storage = prepareStorage(representativeBook());
    const result = coldLaunchOffline(storage, { heroId: "hero-b", crewId: "crew-b" });
    expect(result.status).toBe("restored");
    expect(result.heroId).toBe("hero-b");
    expect(result.crewId).toBe("crew-b");
    expect(result.xp).toBe(5);
    expect(result.campLayout).toEqual({ tent: "red" });
    expect(result.catalog.creatures.map((e) => e.id)).toEqual(["other-creature"]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('"hero-a"');
    expect(serialized).not.toContain('"crew-a"');
    expect(serialized).not.toContain("creature-1");
  });

  it("an explicit null crew borrows nothing", () => {
    const result = coldLaunchOffline(prepareStorage(representativeBook()), { crewId: null });
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.crewId).toBeNull();
    expect(result.heroId).toBe("hero-a");
    expect(result.catalog).toEqual({
      creatures: [],
      settings: [],
      friends: [],
      campPieces: [],
      pictures: [],
      buddy: null,
    });
    expect(result.xp).toBe(0);
    expect(result.campLayout).toEqual({});
    for (const game of OFFLINE_GAMES) {
      expect(result.games[game].available).toBe(false);
      expect(result.games[game].reason).toBe("needs-discoveries");
    }
    expect(result.session.available).toEqual([]);
    // book-level queued edits still restore
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1"]);
  });

  it("an unknown crew borrows nothing but the request is echoed", () => {
    const result = coldLaunchOffline(prepareStorage(representativeBook()), {
      heroId: "hero-x",
      crewId: "crew-nope",
    });
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.heroId).toBe("hero-x");
    expect(result.crewId).toBe("crew-nope");
    expect(result.catalog).toEqual({
      creatures: [],
      settings: [],
      friends: [],
      campPieces: [],
      pictures: [],
      buddy: null,
    });
    expect(result.xp).toBe(0);
    expect(result.campLayout).toEqual({});
    expect(result.session.heroId).toBe("hero-x");
    expect(result.session.crewId).toBe("crew-nope");
    expect(result.session.available).toEqual([]);
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1"]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("creature-1");
    expect(serialized).not.toContain("other-creature");
  });
});

describe("catalog restore rules", () => {
  it("dedupes buckets by id, first wins, order preserved", () => {
    const book = bookWith({
      creatures: [
        { id: "c1", name: "first", art: "/a.png" },
        { id: "c2", name: "second", art: "/b.png" },
        { id: "c1", name: "duplicate", art: "/c.png" },
        { id: "c3", name: "third", art: null },
      ],
    });
    const result = coldLaunchOffline(prepareStorage(book));
    expect(result.catalog.creatures).toEqual([
      { id: "c1", name: "first", art: "/a.png" },
      { id: "c2", name: "second", art: "/b.png" },
      { id: "c3", name: "third", art: null },
    ]);
  });

  it("keeps a buddy only while it is one of the crew's friends", () => {
    const kept = coldLaunchOffline(
      prepareStorage(bookWith({ friends: [entry("f1"), entry("f2")], buddy: entry("f1") })),
    );
    expect(kept.catalog.buddy).toEqual(entry("f1"));
    expect(kept.catalog.friends.map((e) => e.id)).toEqual(["f1", "f2"]);

    const dropped = coldLaunchOffline(
      prepareStorage(bookWith({ friends: [entry("f1")], buddy: entry("f9") })),
    );
    expect(dropped.catalog.buddy).toBeNull();
  });

  it("restores missing artwork as art: null, never a broken reference", () => {
    const book = bookWith({
      creatures: [entry("c1", "/art/c1.png"), entry("c2", "/art/c2.png")],
      friends: [entry("f1", "/art/f1.png")],
      buddy: entry("f1", "/art/f1.png"),
    });
    const storage = prepareStorage(book, { missingArt: ["/art/c1.png", "/art/f1.png"] });
    const result = coldLaunchOffline(storage);
    expect(result.catalog.creatures).toEqual([
      { id: "c1", name: "name-c1", art: null },
      { id: "c2", name: "name-c2", art: "/art/c2.png" },
    ]);
    expect(result.catalog.buddy).toEqual({ id: "f1", name: "name-f1", art: null });
    expect(result.catalog.friends[0]).toEqual({ id: "f1", name: "name-f1", art: null });
  });

  it("a sparse book still restores — the journal opens", () => {
    const result = coldLaunchOffline(prepareStorage(bookWith({})));
    expect(result.ok).toBe(true);
    expect(result.status).toBe("restored");
    expect(result.catalog).toEqual({
      creatures: [],
      settings: [],
      friends: [],
      campPieces: [],
      pictures: [],
      buddy: null,
    });
    expect(result.session.available).toEqual([]);
    for (const game of OFFLINE_GAMES) expect(result.games[game].reason).toBe("needs-discoveries");
  });
});

describe("game availability", () => {
  const launch = (catalog: Partial<Catalog>) =>
    coldLaunchOffline(prepareStorage(bookWith(catalog)));

  it("enforces each game's minima over the restored catalog", () => {
    // hide-and-seek: >=1 setting + >=1 friend
    expect(launch({}).games["hide-and-seek"].reason).toBe("needs-discoveries");
    expect(launch({ settings: [entry("s1")] }).games["hide-and-seek"].reason).toBe(
      "needs-discoveries",
    );
    expect(launch({ friends: [entry("f1")] }).games["hide-and-seek"].reason).toBe(
      "needs-discoveries",
    );
    expect(launch({ settings: [entry("s1")], friends: [entry("f1")] }).games["hide-and-seek"]).toEqual(
      { available: true, reason: "ready", missing: [] },
    );
    // who-am-i: >=2 creatures
    expect(launch({ creatures: [entry("c1")] }).games["who-am-i"].reason).toBe("needs-discoveries");
    expect(launch({ creatures: [entry("c1"), entry("c2")] }).games["who-am-i"]).toEqual({
      available: true,
      reason: "ready",
      missing: [],
    });
    // whats-missing: >=1 camp piece
    expect(launch({}).games["whats-missing"].reason).toBe("needs-discoveries");
    expect(launch({ campPieces: [entry("p1")] }).games["whats-missing"]).toEqual({
      available: true,
      reason: "ready",
      missing: [],
    });
  });

  it("concentration counts distinct ids in pictures when present, else creatures+friends", () => {
    const concentration = (catalog: Partial<Catalog>) => launch(catalog).games.concentration;
    // pool = creatures + friends when pictures is empty; ids must be distinct
    expect(
      concentration({ creatures: [entry("c1"), entry("c2")], friends: [entry("c2")] }).reason,
    ).toBe("needs-discoveries");
    expect(
      concentration({ creatures: [entry("c1"), entry("c2")], friends: [entry("f1")] }),
    ).toEqual({ available: true, reason: "ready", missing: [] });
    // pictures non-empty: the pool is pictures, even when creatures+friends would do
    expect(
      concentration({
        pictures: [entry("p1"), entry("p2")],
        creatures: [entry("c1"), entry("c2"), entry("c3")],
      }).reason,
    ).toBe("needs-discoveries");
    expect(concentration({ pictures: [entry("p1"), entry("p2"), entry("p3")] })).toEqual({
      available: true,
      reason: "ready",
      missing: [],
    });
  });

  it("needs-discoveries wins over asset reasons, but missing still lists the gaps", () => {
    const storage = prepareStorage(bookWith({}), {
      cachedAssets: [],
      requiredAssets: { "hide-and-seek": ["/code/hide.js"] },
    });
    const result = coldLaunchOffline(storage);
    expect(result.games["hide-and-seek"]).toEqual({
      available: false,
      reason: "needs-discoveries",
      missing: ["/code/hide.js"],
    });
  });

  it("blocks only the games whose required assets are missing", () => {
    const storage = prepareStorage(bookWith(fullCatalog()), {
      cachedAssets: [],
      requiredAssets: { "hide-and-seek": ["/code/hide.js"] },
    });
    const result = coldLaunchOffline(storage);
    expect(result.games["hide-and-seek"]).toEqual({
      available: false,
      reason: "needs-download",
      missing: ["/code/hide.js"],
    });
    expect(result.games["who-am-i"]).toEqual({ available: true, reason: "ready", missing: [] });
    expect(result.games["whats-missing"]).toEqual({ available: true, reason: "ready", missing: [] });
    expect(result.games.concentration).toEqual({ available: true, reason: "ready", missing: [] });
    expect(result.session.available).toEqual(["who-am-i", "whats-missing", "concentration"]);
  });

  it("names missing assets in required order, deduped", () => {
    const storage = prepareStorage(bookWith(fullCatalog()), {
      cachedAssets: [],
      requiredAssets: { "who-am-i": ["/b.js", "/a.js", "/b.js"] },
    });
    expect(coldLaunchOffline(storage).games["who-am-i"]).toEqual({
      available: false,
      reason: "needs-download",
      missing: ["/b.js", "/a.js"],
    });
  });

  it("missing-artwork wins when a missing asset is listed in missingArt", () => {
    const book = bookWith(fullCatalog());
    // cached but listed as missing art
    const a = coldLaunchOffline(
      prepareStorage(book, {
        cachedAssets: ["/art/x.png"],
        requiredAssets: { concentration: ["/art/x.png"] },
        missingArt: ["/art/x.png"],
      }),
    );
    expect(a.games.concentration).toEqual({
      available: false,
      reason: "missing-artwork",
      missing: ["/art/x.png"],
    });
    // not cached and listed as missing art
    const b = coldLaunchOffline(
      prepareStorage(book, {
        cachedAssets: [],
        requiredAssets: { concentration: ["/art/x.png"] },
        missingArt: ["/art/x.png"],
      }),
    );
    expect(b.games.concentration.reason).toBe("missing-artwork");
    // not cached, not listed: needs-download
    const c = coldLaunchOffline(
      prepareStorage(book, {
        cachedAssets: [],
        requiredAssets: { concentration: ["/art/x.png"] },
      }),
    );
    expect(c.games.concentration.reason).toBe("needs-download");
  });
});

describe("session journey", () => {
  it("launch returns a fresh session", () => {
    const result = coldLaunchOffline(prepareStorage(representativeBook()));
    expect(result.session).toEqual({
      screen: "camp",
      gameId: null,
      finished: [],
      replays: { "hide-and-seek": 0, "who-am-i": 0, "whats-missing": 0, concentration: 0 },
      handoff: false,
      habitatMatched: false,
      available: ["hide-and-seek", "who-am-i", "whats-missing", "concentration"],
      heroId: "hero-a",
      crewId: "crew-a",
      message: null,
    });
  });

  it("finishes and replays each game, with handoff and habitat matching", () => {
    const before = coldLaunchOffline(prepareStorage(representativeBook()));
    let s = before.session;
    const played: Game[] = [];
    for (const game of OFFLINE_GAMES) {
      s = offlineSessionReduce(s, { type: "open-picker" });
      expect(s.screen).toBe("picker");
      s = offlineSessionReduce(s, { type: "start", game });
      expect(s.screen).toBe("playing");
      expect(s.gameId).toBe(game);
      if (game === "hide-and-seek") {
        s = offlineSessionReduce(s, { type: "handoff" });
        expect(s.handoff).toBe(true);
      }
      if (game === "concentration") {
        s = offlineSessionReduce(s, { type: "habitat-match" });
        expect(s.habitatMatched).toBe(true);
      }
      s = offlineSessionReduce(s, { type: "replay" });
      s = offlineSessionReduce(s, { type: "finish" });
      expect(s.screen).toBe("picker");
      expect(s.gameId).toBeNull();
      played.push(game);
      expect(s.finished).toEqual(played);
      expect(s.replays[game]).toBe(1);
      // a finished game may be started again
      s = offlineSessionReduce(s, { type: "start", game });
      expect(s.screen).toBe("playing");
      s = offlineSessionReduce(s, { type: "replay" });
      expect(s.replays[game]).toBe(2);
      s = offlineSessionReduce(s, { type: "finish" });
      expect(s.finished).toEqual(played); // unique, finish order
    }
    expect(s.finished).toEqual(["hide-and-seek", "who-am-i", "whats-missing", "concentration"]);
    expect(s.handoff).toBe(true);
    expect(s.habitatMatched).toBe(true);
    // the session never carries catalog or answer content
    const serialized = JSON.stringify(s);
    expect(serialized).not.toContain("creature-1");
    expect(serialized).not.toContain("name-");
  });
});

describe("session reducer rules", () => {
  it("refuses an unavailable game with a kid-friendly message naming no content", () => {
    // crew has content, but who-am-i is below its minimum (1 creature)
    const book = bookWith({
      creatures: [entry("c1")],
      settings: [entry("s1")],
      friends: [entry("f1")],
      campPieces: [entry("p1")],
    });
    const before = coldLaunchOffline(prepareStorage(book));
    expect(before.session.available).toEqual(["hide-and-seek", "whats-missing"]);
    let s = offlineSessionReduce(before.session, { type: "open-picker" });
    s = offlineSessionReduce(s, { type: "start", game: "who-am-i" });
    expect(s.screen).toBe("picker");
    expect(s.gameId).toBeNull();
    expect(typeof s.message).toBe("string");
    expect(s.message!.length).toBeGreaterThan(0);
    expect(s.message).not.toContain("c1");
    expect(s.message).not.toContain("name-");
    // an available game still starts, and clears the message
    s = offlineSessionReduce(s, { type: "start", game: "hide-and-seek" });
    expect(s.screen).toBe("playing");
    expect(s.message).toBeNull();
  });

  it("start while playing is a no-op, same or different game", () => {
    const before = coldLaunchOffline(prepareStorage(representativeBook()));
    let s = offlineSessionReduce(before.session, { type: "open-picker" });
    s = offlineSessionReduce(s, { type: "start", game: "hide-and-seek" });
    expect(offlineSessionReduce(s, { type: "start", game: "hide-and-seek" })).toBe(s);
    expect(offlineSessionReduce(s, { type: "start", game: "who-am-i" })).toBe(s);
    // and start from camp does nothing either
    expect(offlineSessionReduce(before.session, { type: "start", game: "who-am-i" })).toBe(
      before.session,
    );
  });

  it("replay and finish only act while playing", () => {
    const before = coldLaunchOffline(prepareStorage(representativeBook()));
    const picker = offlineSessionReduce(before.session, { type: "open-picker" });
    expect(offlineSessionReduce(picker, { type: "replay" })).toBe(picker);
    expect(offlineSessionReduce(picker, { type: "finish" })).toBe(picker);
    expect(offlineSessionReduce(before.session, { type: "finish" })).toBe(before.session);
    const playing = offlineSessionReduce(picker, { type: "start", game: "concentration" });
    const replayed = offlineSessionReduce(playing, { type: "replay" });
    expect(replayed.replays.concentration).toBe(1);
    expect(replayed.screen).toBe("playing");
    expect(playing.replays.concentration).toBe(0); // input untouched
  });

  it("handoff and habitat-match only apply to their own game, while playing", () => {
    const before = coldLaunchOffline(prepareStorage(representativeBook()));
    const picker = offlineSessionReduce(before.session, { type: "open-picker" });
    expect(offlineSessionReduce(picker, { type: "handoff" })).toBe(picker);
    expect(offlineSessionReduce(picker, { type: "habitat-match" })).toBe(picker);
    const hiding = offlineSessionReduce(picker, { type: "start", game: "hide-and-seek" });
    expect(offlineSessionReduce(hiding, { type: "habitat-match" })).toBe(hiding);
    expect(offlineSessionReduce(hiding, { type: "handoff" }).handoff).toBe(true);
    const counting = offlineSessionReduce(picker, { type: "start", game: "concentration" });
    expect(offlineSessionReduce(counting, { type: "handoff" })).toBe(counting);
    expect(offlineSessionReduce(counting, { type: "habitat-match" }).habitatMatched).toBe(true);
  });

  it("back walks playing → picker → camp; exit returns to camp from anywhere", () => {
    const before = coldLaunchOffline(prepareStorage(representativeBook()));
    expect(offlineSessionReduce(before.session, { type: "back" })).toBe(before.session); // camp: no-op
    const picker = offlineSessionReduce(before.session, { type: "open-picker" });
    const playing = offlineSessionReduce(picker, { type: "start", game: "who-am-i" });
    const backToPicker = offlineSessionReduce(playing, { type: "back" });
    expect(backToPicker.screen).toBe("picker");
    expect(backToPicker.gameId).toBeNull();
    expect(backToPicker.finished).toEqual([]); // back is not a finish
    const backToCamp = offlineSessionReduce(backToPicker, { type: "back" });
    expect(backToCamp.screen).toBe("camp");
    // exit keeps finished and replays
    const played = offlineSessionReduce(playing, { type: "replay" });
    const finished = offlineSessionReduce(played, { type: "finish" });
    const restarted = offlineSessionReduce(finished, { type: "start", game: "who-am-i" });
    const exited = offlineSessionReduce(restarted, { type: "exit" });
    expect(exited.screen).toBe("camp");
    expect(exited.gameId).toBeNull();
    expect(exited.finished).toEqual(["who-am-i"]);
    expect(exited.replays["who-am-i"]).toBe(1);
    expect(offlineSessionReduce(picker, { type: "exit" }).screen).toBe("camp");
  });

  it("the reducer is pure: inputs are never mutated", () => {
    const before = coldLaunchOffline(prepareStorage(representativeBook()));
    const session = deepFreeze(before.session);
    const snapshot = JSON.stringify(session);
    const actions: Action[] = [
      { type: "open-picker" },
      { type: "start", game: "hide-and-seek" },
      { type: "replay" },
      { type: "finish" },
      { type: "handoff" },
      { type: "habitat-match" },
      { type: "back" },
      { type: "exit" },
    ];
    let s = session;
    for (const action of actions) s = offlineSessionReduce(deepFreeze(s), action);
    expect(JSON.stringify(session)).toBe(snapshot);
  });
});

describe("queueOfflineCampEdit", () => {
  it("appends a legitimate edit to a new storage, leaving the original untouched", () => {
    const storage = prepareStorage(bookWith({}));
    const frozen = deepFreeze(storage);
    const snapshot = JSON.stringify(storage);
    const edit: QueuedCampEdit = { id: "e1", kind: "camp:move", payload: { to: "lake" } };
    const result = queueOfflineCampEdit(frozen, edit);
    expect(result.queued).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.storage).not.toBe(storage);
    expect(JSON.stringify(storage)).toBe(snapshot); // original unmutated
    expect(JSON.parse(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!)).toEqual([edit]);
    // the other keys are carried over unchanged
    expect(result.storage[OFFLINE_STORAGE_KEYS.book]).toBe(storage[OFFLINE_STORAGE_KEYS.book]);
    expect(result.storage[OFFLINE_STORAGE_KEYS.assets]).toBe(storage[OFFLINE_STORAGE_KEYS.assets]);
  });

  it("appends after the edits the book already had", () => {
    const storage = prepareStorage(representativeBook()); // queued key holds edit-1
    const result = queueOfflineCampEdit(storage, { id: "e2", kind: "camp:add" });
    expect(result.queued).toBe(true);
    expect(
      (JSON.parse(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!) as QueuedCampEdit[]).map(
        (e) => e.id,
      ),
    ).toEqual(["edit-1", "e2"]);
  });

  it("falls back to the book's embedded edits when the queued key is absent", () => {
    const book = representativeBook();
    const storage: OfflineStorage = {
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(book),
      [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify({
        cachedAssets: [...FULL_CACHED],
        requiredAssets: FULL_REQUIRED,
      }),
    };
    const result = queueOfflineCampEdit(storage, { id: "e2", kind: "camp:add" });
    expect(result.queued).toBe(true);
    expect(
      (JSON.parse(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]!) as QueuedCampEdit[]).map(
        (e) => e.id,
      ),
    ).toEqual(["edit-1", "e2"]);
  });

  it("re-queueing the same id is a duplicate no-op", () => {
    const storage = prepareStorage(representativeBook());
    const result = queueOfflineCampEdit(storage, { id: "edit-1", kind: "camp:move" });
    expect(result.queued).toBe(false);
    expect(result.reason).toBe("duplicate");
    expect(result.storage).toEqual(storage);
  });

  it("refuses gameplay writes and leaves storage unchanged", () => {
    const storage = prepareStorage(representativeBook());
    const snapshot = JSON.stringify(storage);
    const result = queueOfflineCampEdit(deepFreeze(storage), { id: "g1", kind: "gameplay:finish" });
    expect(result.queued).toBe(false);
    expect(result.reason).toBe("gameplay-write-refused");
    expect(JSON.stringify(storage)).toBe(snapshot);
    expect(result.storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]).toBe(
      storage[OFFLINE_STORAGE_KEYS.queuedCampEdits],
    );
    // only a leading "gameplay:" is refused
    expect(queueOfflineCampEdit(storage, { id: "g2", kind: "camp:gameplay:finish" }).queued).toBe(true);
  });

  it("queued edits are restored by the next cold launch", () => {
    const storage = prepareStorage(bookWith({}));
    const queued = queueOfflineCampEdit(storage, { id: "e1", kind: "camp:move" }).storage;
    const result = coldLaunchOffline(queued);
    expect(result.ok).toBe(true);
    expect(result.queuedCampEdits).toEqual([{ id: "e1", kind: "camp:move" }]);
  });
});

describe("verifyReconnect", () => {
  it("is ok when nothing changed, echoing the stored edits", () => {
    const storage = prepareStorage(representativeBook());
    const before = coldLaunchOffline(storage);
    const result = verifyReconnect(before, storage);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.queuedCampEdits).toEqual(before.queuedCampEdits);
  });

  it("play writes nothing: a full journey leaves storage untouched and reconnect clean", () => {
    const storage = prepareStorage(representativeBook());
    const snapshot = JSON.stringify(storage);
    const before = coldLaunchOffline(storage);
    let s = before.session;
    for (const game of OFFLINE_GAMES) {
      s = offlineSessionReduce(s, { type: "open-picker" });
      s = offlineSessionReduce(s, { type: "start", game });
      s = offlineSessionReduce(s, { type: "replay" });
      s = offlineSessionReduce(s, { type: "finish" });
    }
    expect(JSON.stringify(storage)).toBe(snapshot);
    const result = verifyReconnect(before, storage);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("flags saved-book-lost when the book or assets are missing or corrupt", () => {
    const storage = prepareStorage(representativeBook());
    const before = coldLaunchOffline(storage);
    const noBook = { ...storage };
    delete noBook[OFFLINE_STORAGE_KEYS.book];
    expect(verifyReconnect(before, noBook).violations).toEqual(["saved-book-lost"]);
    expect(
      verifyReconnect(before, { ...storage, [OFFLINE_STORAGE_KEYS.book]: "{oops" }).violations,
    ).toEqual(["saved-book-lost"]);
    const noAssets = { ...storage };
    delete noAssets[OFFLINE_STORAGE_KEYS.assets];
    expect(verifyReconnect(before, noAssets).violations).toEqual(["saved-book-lost"]);
    expect(
      verifyReconnect(before, { ...storage, [OFFLINE_STORAGE_KEYS.assets]: "{oops" }).violations,
    ).toEqual(["saved-book-lost"]);
    expect(verifyReconnect(before, noBook).ok).toBe(false);
  });

  it("flags crew-isolation when the launched crew is gone or its hero changed", () => {
    const storage = prepareStorage(representativeBook());
    const before = coldLaunchOffline(storage);
    const gone = mutateBook(storage, (book) => {
      book.crews = book.crews.filter((c) => c.crewId !== "crew-a");
    });
    expect(verifyReconnect(before, gone).violations).toEqual(["crew-isolation"]);
    const heroChanged = mutateBook(storage, (book) => {
      book.crews[0]!.heroId = "hero-z";
    });
    expect(verifyReconnect(before, heroChanged).violations).toEqual(["crew-isolation"]);
  });

  it("flags xp-changed and camp-layout-changed", () => {
    const storage = prepareStorage(representativeBook());
    const before = coldLaunchOffline(storage);
    const xp = mutateBook(storage, (book) => {
      book.crews[0]!.xp = 999;
    });
    expect(verifyReconnect(before, xp).violations).toEqual(["xp-changed"]);
    const layout = mutateBook(storage, (book) => {
      book.crews[0]!.campLayout = { tent: "blue" };
    });
    expect(verifyReconnect(before, layout).violations).toEqual(["camp-layout-changed"]);
  });

  it("compares camp layout key-order-insensitively at every level, but array order is content", () => {
    const storage = prepareStorage(representativeBook());
    const before = coldLaunchOffline(storage);
    // same content, object keys re-serialized in a different order at every level
    const reordered = mutateBook(storage, (book) => {
      book.crews[0]!.campLayout = {
        nest: { detail: { flags: { y: false, x: true }, level: 2 }, spots: ["a", "b"] },
        tent: "green",
      };
    });
    expect(verifyReconnect(before, reordered).violations).toEqual([]);
    // a reordered array is a change
    const arrayReordered = mutateBook(storage, (book) => {
      book.crews[0]!.campLayout = {
        tent: "green",
        nest: { spots: ["b", "a"], detail: { level: 2, flags: { x: true, y: false } } },
      };
    });
    expect(verifyReconnect(before, arrayReordered).violations).toEqual(["camp-layout-changed"]);
  });

  it("flags queued-camp-edits-lost, allows extra legitimate edits", () => {
    const storage = prepareStorage(representativeBook());
    const before = coldLaunchOffline(storage);
    const lost = withQueued(storage, []);
    expect(verifyReconnect(before, lost).violations).toEqual(["queued-camp-edits-lost"]);
    const extra = queueOfflineCampEdit(storage, { id: "e2", kind: "camp:add" }).storage;
    const result = verifyReconnect(before, extra);
    expect(result.ok).toBe(true);
    expect(result.queuedCampEdits.map((e) => e.id)).toEqual(["edit-1", "e2"]);
  });

  it("flags gameplay-writes-queued for any stored gameplay edit", () => {
    const storage = prepareStorage(representativeBook());
    const before = coldLaunchOffline(storage);
    const withGameplay = withQueued(storage, [
      ...before.queuedCampEdits,
      { id: "g1", kind: "gameplay:finish" },
    ]);
    expect(verifyReconnect(before, withGameplay).violations).toEqual(["gameplay-writes-queued"]);
  });

  it("never throws", () => {
    const before = coldLaunchOffline(prepareStorage(representativeBook()));
    expect(() => verifyReconnect(before, {})).not.toThrow();
    expect(verifyReconnect(before, {}).ok).toBe(false);
    expect(() =>
      verifyReconnect(before, deepFreeze({ [OFFLINE_STORAGE_KEYS.book]: "null" })),
    ).not.toThrow();
  });
});

describe("recordOfflineChecks", () => {
  it("matches the contract's ordering example", () => {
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

  it("treats absent checks as not-run, never passed; unknown keys are ignored", () => {
    const result = recordOfflineChecks({ bogus: "passed" });
    expect(result.passed).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(result.notRun).toEqual(OFFLINE_CHECKS);
    expect(result.complete).toBe(false);
    const explicit = recordOfflineChecks({ "hide-and-seek": "not-run" });
    expect(explicit.notRun).toContain("hide-and-seek");
    expect(explicit.passed).toEqual([]);
  });

  it("is complete only when every check passed, in pinned order whatever the input order", () => {
    const all: Record<string, "passed"> = {};
    for (const check of [...OFFLINE_CHECKS].reverse()) all[check] = "passed";
    const result = recordOfflineChecks(all);
    expect(result.passed).toEqual(OFFLINE_CHECKS);
    expect(result.failed).toEqual([]);
    expect(result.notRun).toEqual([]);
    expect(result.complete).toBe(true);
    // one failure anywhere means not complete
    expect(recordOfflineChecks({ ...all, concentration: "failed" }).complete).toBe(false);
  });
});
