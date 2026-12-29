/**
 * What's Missing? rounds (#810): what may change and what is held still, the
 * right answers, sparse camps, and a camp from the adventure book with edits
 * still waiting to sync. Every camp here is frozen all the way down, so a
 * round that wrote to one would throw.
 */

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { friendsOut } from "@kad/shared";
import type { JournalResponse } from "@kad/shared";
import { loadSavedJournal, saveJournal } from "../store/journal-db";
import { KIT_QUEUE_KEY, dropKitQueue, enqueueKitChanges, loadKitQueue, onKitQueue, withQueuedKit, type QueuedKitChange } from "../store/kit-queue";
import { defaultStorage } from "../store/persistence";
import { DECORATION_ART, kitName } from "../world/camp-scene";
import { seededRandom } from "../world/camp-wander";
import { campGameCatalog } from "./camp-game-catalog";
import { createWhatsMissingRound, eligibleWhatsMissingPieces } from "./whats-missing-scene";
import type { CampPieceInput, WhatsMissingOptions, WhatsMissingRound } from "./whats-missing-scene";

/** Freezes an object and everything under it, so any write to it throws (ESM is strict). */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const each of Object.values(value)) deepFreeze(each);
  }
  return value;
}

const piece = (id: string, more: Partial<CampPieceInput> = {}): CampPieceInput => ({
  id,
  name: `The ${id}`,
  art: `/assets/camp/${id}.png`,
  spot: `${id}-spot`,
  ...more,
});

/** Six pieces, every one of them fair to change. */
const FAIR = deepFreeze(["awning", "lanterns", "banner", "cookfire", "bench", "trophy"].map((id) => piece(id)));

/** Everything else a camp can have in it: none of these may ever change. */
const UNFAIR = deepFreeze([
  piece("stored", { visible: false }),
  piece("unpainted", { art: null }),
  piece("blank", { art: "" }),
  piece("flag-a", { name: "Little flag", art: "/assets/camp/flag.png" }),
  piece("flag-b", { name: "Little flag", art: "/assets/camp/flag.png" }),
  piece("rug", { spot: "corner" }),
  piece("crock", { spot: "corner" }),
  piece("post", { overlaps: ["rope"] }),
  piece("rope", { overlaps: ["post"] }),
  piece("bun", { kind: "friend" }),
  piece("otter", { kind: "friend" }),
]);

const BUSY = deepFreeze([...UNFAIR.slice(0, 6), ...FAIR, ...UNFAIR.slice(6)]);

/** One of every round there is. "corner" is taken in `BUSY`, so a move there would be a pile. */
const ASKS: readonly WhatsMissingOptions[] = [
  {},
  { difficulty: "harder" },
  { difficulty: "harder", changeKind: "moved", emptySpots: ["corner", "clearing"] },
  { difficulty: "harder", changeKind: "swapped" },
];

const ids = (pieces: readonly { id: string }[]): string[] => pieces.map((p) => p.id);
const fairIds = (pieces: readonly CampPieceInput[]): string[] => ids(eligibleWhatsMissingPieces(pieces));
const first = (): number => 0;

function round(pieces: readonly CampPieceInput[], options?: WhatsMissingOptions): WhatsMissingRound {
  const result = createWhatsMissingRound(pieces, options);
  if (!result.ok) throw new Error(`refused, with ${String(result.have)} fair pieces`);
  return result.round;
}

describe("what may change (#810)", () => {
  it("is a piece that is clearly seen, looks like no other, has its spot to itself and touches nothing", () => {
    expect(eligibleWhatsMissingPieces(BUSY)).toEqual(FAIR);
  });

  it("is never one of two identical decorations, but a name or a picture alone may be shared", () => {
    const flag = { name: "Little flag", art: "/assets/camp/flag.png" };
    const camp = deepFreeze([piece("ada-flag", flag), piece("bo-flag", flag), piece("red-flag", { name: "Little flag" }), piece("pennant", { art: flag.art })]);
    expect(fairIds(camp)).toEqual(["red-flag", "pennant"]);
  });

  it("is neither of two pieces that overlap, whichever of them says so", () => {
    expect(fairIds(deepFreeze([piece("tent", { overlaps: ["crate"] }), piece("crate"), piece("pot")]))).toEqual(["pot"]);
    expect(fairIds(deepFreeze([piece("tent"), piece("crate", { overlaps: ["tent"] }), piece("pot")]))).toEqual(["pot"]);
    // A friend standing in front of a piece hides it as well as another piece would.
    expect(fairIds(deepFreeze([piece("bun", { kind: "friend", overlaps: ["crate"] }), piece("crate"), piece("pot")]))).toEqual(["pot"]);
  });

  it("does not mind an overlap with something that is not in the picture", () => {
    const camp = deepFreeze([piece("tent", { overlaps: ["tent", "long-gone", "stored"] }), piece("stored", { visible: false, overlaps: ["pot"] }), piece("pot")]);
    expect(fairIds(camp)).toEqual(["tent", "pot"]);
  });

  it("counts a twin, or another piece at the spot, even one that cannot be seen", () => {
    const camp = deepFreeze([
      piece("lamp"),
      piece("spare-lamp", { name: "The lamp", art: "/assets/camp/lamp.png", visible: false }),
      piece("bench"),
      piece("under-bench", { spot: "bench-spot", visible: false }),
      piece("pot"),
    ]);
    expect(fairIds(camp)).toEqual(["pot"]);
  });

  it("reads an id given twice as the first piece that has it", () => {
    const camp = deepFreeze([...FAIR, piece("awning", { name: "Another awning", spot: "bench-spot", overlaps: ["lanterns"] })]);
    expect(eligibleWhatsMissingPieces(camp)).toEqual(FAIR);
    expect(round(camp).before).toEqual(FAIR);
  });
});

describe("an easy round (#810)", () => {
  it("takes away one piece, which is the answer, and is what a round is unless asked", () => {
    expect(round(FAIR, { random: first })).toEqual({
      before: FAIR,
      after: FAIR.slice(1),
      changes: [{ kind: "removed", pieceIds: ["awning"], answerIds: ["awning"], fromSpot: "awning-spot" }],
      answers: ["awning"],
      difficulty: "easy",
    });
    // The kinds of change are for harder rounds.
    for (const changeKind of ["moved", "swapped"] as const) {
      expect(round(FAIR, { difficulty: "easy", changeKind, emptySpots: ["clearing"], random: first })).toEqual(round(FAIR, { random: first }));
    }
  });
});

describe("a harder round (#810)", () => {
  it("takes away two pieces, and both are answers", () => {
    const made = round(FAIR, { difficulty: "harder", random: first });
    expect(made).toMatchObject({
      after: FAIR.slice(2),
      changes: [
        { kind: "removed", pieceIds: ["awning"], answerIds: ["awning"] },
        { kind: "removed", pieceIds: ["lanterns"], answerIds: ["lanterns"] },
      ],
      answers: ["awning", "lanterns"],
      difficulty: "harder",
    });
    expect(made.after).toHaveLength(FAIR.length - 2);
  });

  it("moves one piece to the first spot that is really empty", () => {
    // Somebody is at each of the first three, though the last of them cannot be seen.
    const camp = deepFreeze([...FAIR, piece("bun", { kind: "friend" }), piece("stored", { visible: false })]);
    const emptySpots = ["bench-spot", "bun-spot", "stored-spot", "clearing", "hill"];
    const made = round(camp, { difficulty: "harder", changeKind: "moved", emptySpots, random: first });
    expect(made.changes).toEqual([{ kind: "moved", pieceIds: ["awning"], answerIds: ["awning"], fromSpot: "awning-spot", toSpot: "clearing" }]);
    expect(made.after).toEqual([{ ...camp[0]!, spot: "clearing" }, ...camp.slice(1)]);
    expect(made).toMatchObject({ answers: ["awning"], difficulty: "harder" });
  });

  it("takes away two pieces when a piece has nowhere empty to move to", () => {
    const removals = round(FAIR, { difficulty: "harder", random: first });
    for (const emptySpots of [undefined, [], ["bench-spot", "awning-spot"]]) {
      expect(round(FAIR, { difficulty: "harder", changeKind: "moved", ...(emptySpots ? { emptySpots } : {}), random: first })).toEqual(removals);
    }
  });

  it("swaps two pieces, and either is right", () => {
    const made = round(FAIR, { difficulty: "harder", changeKind: "swapped", random: first });
    expect(made.changes).toEqual([
      { kind: "swapped", pieceIds: ["awning", "lanterns"], answerIds: ["awning", "lanterns"], fromSpot: "awning-spot", toSpot: "lanterns-spot" },
    ]);
    expect(made.after).toEqual([{ ...FAIR[0]!, spot: "lanterns-spot" }, { ...FAIR[1]!, spot: "awning-spot" }, ...FAIR.slice(2)]);
    expect(made).toMatchObject({ answers: ["awning", "lanterns"], difficulty: "harder" });
  });
});

describe("a sparse camp (#810)", () => {
  it("has no round with fewer than three fair pieces, however much else is in it", () => {
    for (const have of [0, 1, 2]) {
      for (const ask of ASKS) {
        expect(createWhatsMissingRound(FAIR.slice(0, have), ask)).toEqual({ ok: false, reason: "too-few-pieces", have });
        expect(createWhatsMissingRound([...FAIR.slice(0, have), ...UNFAIR], ask)).toEqual({ ok: false, reason: "too-few-pieces", have });
      }
    }
  });

  it("plays an easy round in place of any harder one until it has five", () => {
    for (const ask of ASKS.slice(1)) {
      for (const have of [3, 4]) {
        const camp = [...FAIR.slice(0, have), ...UNFAIR];
        expect(round(camp, { ...ask, random: first })).toEqual(round(camp, { random: first }));
      }
      expect(round([...FAIR.slice(0, 5), ...UNFAIR], ask).difficulty).toBe("harder");
    }
  });
});

describe("every round (#810)", () => {
  it("changes only what it says, and holds everything else still, friends included", () => {
    for (const ask of ASKS) {
      for (let seed = 0; seed < 100; seed++) {
        const { before, after, changes, answers } = round(BUSY, { ...ask, random: seededRandom(seed) });
        expect(before).toEqual(BUSY);
        const changedIds = changes.flatMap((change) => change.pieceIds);
        const still = (view: readonly CampPieceInput[]) => view.filter((p) => !changedIds.includes(p.id));
        expect(still(after)).toEqual(still(before));
        expect(still(after).filter((p) => p.kind === "friend")).toHaveLength(2);
        // Only fair pieces change, each once, and each is an answer.
        expect(new Set(changedIds).size).toBe(changedIds.length);
        expect(ids(FAIR)).toEqual(expect.arrayContaining(changedIds));
        expect(answers).toEqual(changedIds);
        // What is still there is in its old place in the order, and nothing has been piled on anything.
        expect(ids(after)).toEqual(ids(before).filter((id) => ids(after).includes(id)));
        const at = after.filter((p) => changedIds.includes(p.id)).map((p) => p.spot);
        for (const spot of at) expect(after.filter((p) => p.spot === spot)).toHaveLength(1);
      }
    }
  });

  it("is chosen by `random`: any fair piece in its turn, and the same one for the same numbers", () => {
    const taken = (random: () => number): string => round(BUSY, { random }).answers[0]!;
    expect(FAIR.map((_, i) => taken(() => i / FAIR.length))).toEqual(ids(FAIR));
    // Never off the end, even from one that reaches 1.
    expect(taken(() => 1)).toBe("trophy");
    for (const ask of ASKS) {
      expect(round(BUSY, { ...ask, random: seededRandom(7) })).toEqual(round(BUSY, { ...ask, random: seededRandom(7) }));
    }
  });

  it("is made of copies: a scribble on one reaches neither the camp nor the other view", () => {
    const camp = deepFreeze([piece("tent", { overlaps: ["long-gone"] }), ...FAIR]);
    // The camp is frozen, so this throws on a piece that is still the camp's own.
    const scribble = (view: readonly CampPieceInput[]): void => {
      for (const p of view) {
        p.name = "Scribbled on";
        p.overlaps?.push("scribble");
      }
    };
    const { before, after } = round(camp, { random: () => 0.9 });
    expect(() => scribble(eligibleWhatsMissingPieces(camp))).not.toThrow();
    expect(() => scribble(before)).not.toThrow();
    expect(after).toEqual(camp.slice(0, -1));
    expect(() => scribble(after)).not.toThrow();
  });
});

describe("the camp from her book, with edits waiting to sync (#810)", () => {
  const friend = (id: string, name: string) => ({ id, name, figure: `entities/${id}`, reactions: [], source: "Met somewhere" });
  const savedBook = (): JournalResponse =>
    ({
      heroes: [{ id: "hero-a", name: "Ada", inventory: [] }],
      fieldGuide: {},
      finders: {},
      whereabouts: null,
      camp: {
        crews: [
          {
            crew: null,
            name: "The Otter Crew",
            camp: {
              revision: 1,
              frameStage: 2,
              grownBy: ["gemfall"],
              dashCash: 0,
              owned: ["shop_striped_awning", "find_wagon_lantern", "shop_log_bench", "shop_lantern_string"],
              placed: { awning: "shop_striped_awning", lanterns: "find_wagon_lantern", friends_corner: "shop_log_bench" },
              friends: ["bun", "duckling", "mosshorn", "kid_goat", "silver_otter"],
              shopOpen: true,
            },
            friends: [friend("bun", "Bun"), friend("duckling", "Duckling"), friend("mosshorn", "Mosshorn"), friend("kid_goat", "Kid goat"), friend("silver_otter", "Silver otter")],
            sources: {},
          },
        ],
        kits: { "hero-a": { revision: 1, style: null, tent: null, color: null, slots: [null, null], unlocked: [], buddies: {} } },
      },
    }) as unknown as JournalResponse;

  /** Her camp as the book draws it: the crew's pieces, what hangs on her tent and who is out, her queued edits on top. */
  function scene(journal: JournalResponse, queue: readonly QueuedKitChange[]): CampPieceInput[] {
    const { visibleCampPieces, friends } = campGameCatalog(journal);
    const kit = withQueuedKit(journal.camp!.kits["hero-a"]!, "hero-a", queue);
    const hung = kit.slots.map((id) => DECORATION_ART.find((d) => d.id === id));
    return [
      ...visibleCampPieces.map((entry) => ({ ...entry, spot: entry.placedAt ?? entry.id })),
      ...hung.flatMap((d, slot) => (d ? [{ id: d.id, name: kitName(d.id, "decoration"), art: `/assets/${d.path}`, spot: `tent-${String(slot)}` }] : [])),
      ...friendsOut(ids(friends), [kit.buddies[""]]).map((id, spot) => ({ ...friends.find((f) => f.id === id)!, spot: `friend-${String(spot)}` })),
    ];
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    dropKitQueue();
  });

  it("plays on the camp as she left it, and touches neither the book nor the queue, and sends nothing", async () => {
    const journal = deepFreeze(savedBook());
    await saveJournal({ deviceToken: "dev_1", savedAt: "2026-12-01T10:00:00.000Z", journal });
    // With no signal she hung a pinwheel on her tent and picked a buddy who was not out. Neither has been sent.
    enqueueKitChanges("dev_1", {
      characterId: "hero-a",
      crew: null,
      changes: [{ field: "slot0", before: null, after: "deco_pinwheel" }, { field: "buddy", before: null, after: "silver_otter" }],
    });
    const queued = defaultStorage().getItem(KIT_QUEUE_KEY);
    expect(loadKitQueue("dev_1")).toHaveLength(2);
    const camp = deepFreeze(scene(journal, loadKitQueue("dev_1")));

    // From here on, anything that would be work for the sync is noticed: a send, a queued change, a write to the phone.
    const sent = vi.fn();
    vi.stubGlobal("fetch", sent);
    const queueChanged = vi.fn();
    const off = onKitQueue(queueChanged);
    const writes = [vi.spyOn(defaultStorage(), "setItem"), vi.spyOn(defaultStorage(), "removeItem"), vi.spyOn(indexedDB, "open")];
    const rounds = ASKS.flatMap((ask) => Array.from({ length: 50 }, (_, seed) => round(camp, { ...ask, random: seededRandom(seed) })));
    off();
    expect(sent).not.toHaveBeenCalled();
    expect(queueChanged).not.toHaveBeenCalled();
    for (const write of writes) expect(write).not.toHaveBeenCalled();
    expect(defaultStorage().getItem(KIT_QUEUE_KEY)).toBe(queued);
    expect((await loadSavedJournal("dev_1"))?.journal).toEqual(savedBook());

    // Her pinwheel is up in every round, and in some it is what goes missing. That takes it off no real tent.
    expect(rounds.every((r) => ids(r.before).includes("deco_pinwheel"))).toBe(true);
    expect(rounds.some((r) => r.answers.includes("deco_pinwheel") && !ids(r.after).includes("deco_pinwheel"))).toBe(true);
    // Her new buddy is out with three of the others, and the same four are out before and after.
    const out = (view: readonly CampPieceInput[]) => view.filter((p) => p.kind === "friend");
    for (const r of rounds) {
      expect(ids(out(r.before))).toEqual(["silver_otter", "bun", "duckling", "mosshorn"]);
      expect(out(r.after)).toEqual(out(r.before));
    }
  });
});
