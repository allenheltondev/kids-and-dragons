/**
 * Fair changes to a copy of camp (#810): which pieces a round may change, what
 * each kind of round does and which answers are right for it, what a sparse
 * camp gets instead, and that neither the crew's camp nor an edit waiting to
 * sync is touched. Every camp here is frozen before a round is made from it,
 * so writing to one throws.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { friendsOut, type JournalResponse } from "@kad/shared";
import { KIT_QUEUE_KEY, dropKitQueue, enqueueKitChanges, loadKitQueue, withQueuedKit } from "../store/kit-queue";
import { defaultStorage } from "../store/persistence";
import { DECORATION_ART, campSpots, kitName } from "../world/camp-scene";
import { campLayoutFor } from "../world/lobby-camp";
import { campGameCatalog } from "./camp-game-catalog";
import {
  createWhatsMissingRound,
  eligibleWhatsMissingPieces,
  type CampPieceInput,
  type WhatsMissingOptions,
  type WhatsMissingRound,
} from "./whats-missing-scene";

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const each of Object.values(value)) deepFreeze(each);
  }
  return value;
}

const piece = (id: string, over: Partial<CampPieceInput> = {}): CampPieceInput => ({
  id,
  name: `The ${id}`,
  art: `/assets/camp/${id}.png`,
  spot: `${id} spot`,
  ...over,
});
const ids = (pieces: readonly CampPieceInput[]): string[] => pieces.map((p) => p.id);
const fair = (pieces: readonly CampPieceInput[]): string[] => ids(eligibleWhatsMissingPieces(deepFreeze(pieces)));

/** Five fair pieces: as few as a harder round takes. */
const FIVE = ["cookfire", "awning", "lanterns", "bench", "banner"].map((id) => piece(id));

/** One of each thing a round must leave alone. */
const UNFAIR: CampPieceInput[] = [
  piece("flag on Ada's tent", { name: "Little flag", art: "/assets/camp/decorations/little-flag.png" }),
  piece("flag on Bo's tent", { name: "Little flag", art: "/assets/camp/decorations/little-flag.png" }),
  piece("near tent", { overlaps: ["far tent"] }),
  piece("far tent"),
  piece("rug", { spot: "by the fire" }),
  piece("stool", { spot: "by the fire" }),
  piece("behind the trees", { visible: false }),
  piece("not painted yet", { art: null }),
  piece("bun", { kind: "friend" }),
];

function deal(pieces: readonly CampPieceInput[], options?: WhatsMissingOptions): WhatsMissingRound {
  const result = createWhatsMissingRound(deepFreeze(pieces), options);
  if (!result.ok) throw new Error(`no round: only ${String(result.have)} fair pieces`);
  return result.round;
}

/** Every kind of round there is to ask for. */
const ROUNDS: [string, WhatsMissingOptions][] = [
  ["one removal", {}],
  ["two removals", { difficulty: "harder" }],
  ["a move", { difficulty: "harder", changeKind: "moved", emptySpots: ["clearing"] }],
  ["a swap", { difficulty: "harder", changeKind: "swapped" }],
];
/** Every way two draws can land among as many as eight pieces, each as a `random`. */
const everyDraw = (): (() => number)[] =>
  Array.from({ length: 64 }, (_, i) => {
    const numbers = [Math.floor(i / 8) / 8, (i % 8) / 8];
    return () => numbers.shift()!;
  });

describe("the pieces a round may change", () => {
  it("are the ones clearly visible, one of a kind and clear of the rest, in the order given", () => {
    expect(fair([...UNFAIR, ...FIVE])).toEqual(ids(FIVE));
  });

  it("are never ones a kid cannot make out: hidden, or with no picture", () => {
    expect(fair([piece("a", { visible: false }), piece("b", { art: null }), piece("c", { art: "" }), piece("d", { visible: true })])).toEqual(["d"]);
  });

  it("are never identical decorations, on whichever tent, though a name or a picture of its own is enough to tell one", () => {
    const flag = { name: "Little flag", art: "/assets/camp/decorations/little-flag.png" };
    expect(fair([piece("a", flag), piece("b", flag), piece("c", flag)])).toEqual([]);
    expect(fair([piece("a", flag), piece("b", { ...flag, name: "Big flag" }), piece("c", { ...flag, art: "/assets/camp/decorations/bunting.png" })])).toEqual(["a", "b", "c"]);
  });

  it("are never two that overlap, whichever of them says so", () => {
    expect(fair([piece("a", { overlaps: ["b"] }), piece("b"), piece("c")])).toEqual(["c"]);
    expect(fair([piece("a"), piece("b", { overlaps: ["a"] }), piece("c")])).toEqual(["c"]);
    // Something that is not in camp hides nothing.
    expect(fair([piece("a", { overlaps: ["put away last week"] })])).toEqual(["a"]);
  });

  it("are never two at one spot", () => {
    expect(fair([piece("a", { spot: "pole" }), piece("b", { spot: "pole" }), piece("c")])).toEqual(["c"]);
  });

  it("are judged against everything in camp, a piece nobody can make out included", () => {
    const hidden = piece("hidden", { visible: false });
    expect(fair([hidden, piece("its twin", { name: hidden.name, art: hidden.art }), piece("a")])).toEqual(["a"]);
    expect(fair([hidden, piece("at its spot", { spot: hidden.spot }), piece("a")])).toEqual(["a"]);
    expect(fair([hidden, piece("across it", { overlaps: ["hidden"] }), piece("a")])).toEqual(["a"]);
  });

  it("count a repeated id once, as it was first given", () => {
    const camp = [piece("a"), piece("a"), piece("a", { spot: "b spot", overlaps: ["c"] }), piece("b"), piece("c")];
    expect(eligibleWhatsMissingPieces(deepFreeze(camp))).toEqual([piece("a"), piece("b"), piece("c")]);
    expect(deal(camp).before).toEqual([piece("a"), piece("b"), piece("c")]);
  });
});

describe("a round of What's Missing?", () => {
  it("takes one thing away to start with", () => {
    const round = deal(FIVE);
    expect(round.difficulty).toBe("easy");
    expect(round.before).toEqual(FIVE);
    expect(round.changes).toHaveLength(1);
    const [gone] = round.answers as [string];
    expect(round.changes[0]).toEqual({ kind: "removed", pieceIds: [gone], answerIds: [gone], fromSpot: `${gone} spot` });
    expect(round.after).toEqual(FIVE.filter((p) => p.id !== gone));
    // The kind of change is a harder round's to choose.
    expect(deal(FIVE, { changeKind: "swapped" }).changes.map((c) => c.kind)).toEqual(["removed"]);
  });

  it("takes two away for a harder one, each its own change with its own answer", () => {
    for (const changeKind of [undefined, "removed"] as const) {
      const round = deal(FIVE, { difficulty: "harder", changeKind, random: () => 0 });
      expect(round.difficulty).toBe("harder");
      expect(round.changes.map((c) => [c.kind, c.answerIds])).toEqual([["removed", ["cookfire"]], ["removed", ["awning"]]]);
      expect(round.answers).toEqual(["cookfire", "awning"]);
      expect(ids(round.after)).toEqual(["lanterns", "bench", "banner"]);
    }
  });

  it("moves one thing to the first spot that is really empty", () => {
    const camp = [...FIVE, piece("hidden", { visible: false, spot: "behind the trees" })];
    const emptySpots = ["banner spot", "behind the trees", "clearing", "trail"];
    const round = deal(camp, { difficulty: "harder", changeKind: "moved", emptySpots, random: () => 0 });
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([{ kind: "moved", pieceIds: ["cookfire"], answerIds: ["cookfire"], fromSpot: "cookfire spot", toSpot: "clearing" }]);
    expect(round.answers).toEqual(["cookfire"]);
    expect(round.after).toEqual([{ ...piece("cookfire"), spot: "clearing" }, ...camp.slice(1)]);
  });

  it("takes two away instead when there is nowhere to move one to", () => {
    for (const emptySpots of [undefined, [], ["banner spot", "bench spot"]]) {
      const round = deal(FIVE, { difficulty: "harder", changeKind: "moved", emptySpots });
      expect(round.difficulty).toBe("harder");
      expect(round.changes.map((c) => c.kind)).toEqual(["removed", "removed"]);
      expect(round.after).toHaveLength(3);
    }
  });

  it("swaps two things, and takes either as the answer", () => {
    const round = deal(FIVE, { difficulty: "harder", changeKind: "swapped", random: () => 0 });
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([
      { kind: "swapped", pieceIds: ["cookfire", "awning"], answerIds: ["cookfire", "awning"], fromSpot: "cookfire spot", toSpot: "awning spot" },
    ]);
    expect(round.answers).toEqual(["cookfire", "awning"]);
    expect(round.after).toEqual([{ ...piece("cookfire"), spot: "awning spot" }, { ...piece("awning"), spot: "cookfire spot" }, ...FIVE.slice(2)]);
  });

  it("never swaps two that share a picture, which would look just as it did, while there is another to swap with", () => {
    const tent = { art: "/assets/camp/tents/patched.png" };
    const camp = [piece("Ada's tent", tent), piece("Bo's tent", tent), piece("Cy's tent", tent), piece("cookfire"), piece("banner")];
    const swap: WhatsMissingOptions = { difficulty: "harder", changeKind: "swapped" };
    for (const random of everyDraw()) {
      const { before, answers } = deal(camp, { ...swap, random });
      const pictures = before.filter((p) => answers.includes(p.id)).map((p) => p.art);
      expect(new Set(pictures).size).toBe(2);
    }
    // Only names to tell them apart: the names will have to do.
    expect(deal(camp.map((p) => ({ ...p, ...tent })), swap).changes.map((c) => c.kind)).toEqual(["swapped"]);
  });

  it("refuses a camp with fewer than three fair pieces, and says how many it has", () => {
    for (const have of [0, 1, 2]) {
      const sparse = deepFreeze([...FIVE.slice(0, have), ...UNFAIR]);
      expect(createWhatsMissingRound(sparse)).toEqual({ ok: false, reason: "too-few-pieces", have });
      expect(createWhatsMissingRound(sparse, { difficulty: "harder" })).toEqual({ ok: false, reason: "too-few-pieces", have });
    }
  });

  it.each(ROUNDS)("falls back from %s to one easy removal with three or four fair pieces", (_, options) => {
    for (const have of [3, 4]) {
      const round = deal([...FIVE.slice(0, have), ...UNFAIR], options);
      expect(round.difficulty).toBe("easy");
      expect(round.changes.map((c) => c.kind)).toEqual(["removed"]);
    }
  });

  it("lets `random` choose, from the first fair piece to the last", () => {
    const answers = (at: number): string[] => deal([...UNFAIR, ...FIVE], { random: () => at }).answers;
    expect([0, 0.2, 0.4, 0.6, 0.8, 0.999].map((at) => answers(at)[0])).toEqual(["cookfire", "awning", "lanterns", "bench", "banner", "banner"]);
    // A `random` that reaches 1 still picks a piece.
    expect(answers(1)).toEqual(["banner"]);
  });

  it.each(ROUNDS)("changes only fair pieces for %s and holds the rest still, whatever is drawn", (_, options) => {
    const camp = [...UNFAIR, ...FIVE];
    const seen = new Set<string>();
    for (const random of everyDraw()) {
      const { before, after, changes, answers } = deal(camp, { ...options, random });
      const changed = changes.flatMap((c) => c.pieceIds);
      const still = (view: CampPieceInput[]) => view.filter((p) => !changed.includes(p.id));
      expect(before).toEqual(camp);
      expect(still(after)).toEqual(still(before));
      expect(new Set(changed).size).toBe(changed.length);
      expect(answers).toEqual(changes.flatMap((c) => c.answerIds));
      for (const id of [...changed, ...answers]) seen.add(id);
    }
    expect([...seen].sort()).toEqual(ids(FIVE).sort());
  });

  it("hands back copies that share nothing with the camp or with each other", () => {
    const camp = [piece("rug", { overlaps: ["put away last week"] }), ...FIVE];
    const scribble = (view: CampPieceInput[]): void => {
      for (const p of view) {
        p.name = "scribbled on";
        p.overlaps?.push("scribble");
      }
    };
    const { before, after } = deal(camp, { random: () => 0.999 });
    const untouched = structuredClone(after);
    // The camp is frozen, so scribbling on anything still shared with it throws.
    scribble(before);
    expect(after).toEqual(untouched);
    scribble(after);
    scribble(eligibleWhatsMissingPieces(camp));
    expect(camp).toEqual([piece("rug", { overlaps: ["put away last week"] }), ...["cookfire", "awning", "lanterns", "bench", "banner"].map((id) => piece(id))]);
  });
});

describe("a round over the selected crew's real camp, with edits waiting to sync", () => {
  const DEVICE = "dev_1";
  const HERO = "hero-a";
  const CREW = "crew-2";
  const LANTERN = `${HERO}:deco_lantern`;

  const friend = (id: string, figure: string) => ({ id, name: id, figure, reactions: [], source: "Met somewhere" });
  const FRIENDS = [
    friend("bun", "cast/bun"),
    friend("mosshorn", "entities/mosshorn"),
    friend("duckling", "entities/duckling"),
    friend("kid_goat", "cast/snowhorn_kid"),
    friend("harbor_gull", "entities/quay_gull"),
    friend("silver_otter", "entities/silver_otter"),
  ];
  /** The saved book: a stage-2 camp with six pieces up and its second trophy spot empty, beside another crew's. */
  const book = (friends = FRIENDS): JournalResponse =>
    ({
      heroes: [{ id: HERO, name: "Ada", inventory: [] }],
      fieldGuide: {},
      camp: {
        crews: [
          { crew: null, name: "The Otter Crew", camp: { revision: 1, frameStage: 1, grownBy: [], dashCash: 0, owned: ["find_picnic_blanket"], placed: { friends_corner: "find_picnic_blanket" }, friends: [], shopOpen: false }, friends: [], sources: {} },
          {
            crew: CREW,
            name: "The Fox Crew",
            camp: {
              revision: 7,
              frameStage: 2,
              grownBy: ["gemfall"],
              dashCash: 3,
              owned: ["shop_striped_awning", "shop_lantern_string", "shop_log_bench", "find_noodle_awning"],
              placed: { awning: "shop_striped_awning", lanterns: "shop_lantern_string", friends_corner: "shop_log_bench" },
              friends: friends.map((f) => f.id),
              shopOpen: true,
            },
            friends,
            sources: {},
          },
        ],
        kits: { [HERO]: { revision: 4, style: null, tent: null, color: null, slots: [null, null], unlocked: [], buddies: {} } },
      },
    }) as unknown as JournalResponse;

  /** That camp as the book draws it for her: what stands at each spot, her decorations and the friends out, her waiting picks laid on. */
  function shown(journal: JournalResponse): { pieces: CampPieceInput[]; emptySpots: string[] } {
    const crew = journal.camp!.crews.find((c) => c.crew === CREW)!;
    const catalog = campGameCatalog(journal, { crewId: CREW });
    const kit = withQueuedKit(journal.camp!.kits[HERO]!, HERO, loadKitQueue(DEVICE));
    const spots = campSpots(campLayoutFor(crew.camp.frameStage)!, crew.camp);
    const standing = spots.flatMap((spot) => catalog.visibleCampPieces.filter((p) => p.id === spot.pieceId).map((p) => ({ ...p, spot: spot.id })));
    const hung = kit.slots.flatMap((id, slot) =>
      DECORATION_ART.filter((d) => d.id === id).map((d) => ({ id: `${HERO}:${d.id}`, name: kitName(d.id, "decoration"), art: `/assets/${d.path}`, spot: `${HERO} slot ${String(slot)}` })),
    );
    const out = friendsOut(crew.friends.map((f) => f.id), [kit.buddies[CREW]]).map((id, place) => ({ ...catalog.friends.find((f) => f.id === id)!, spot: `friend_${String(place)}` }));
    return { pieces: [...standing, ...hung, ...out], emptySpots: spots.filter((spot) => spot.pieceId === null).map((spot) => spot.id) };
  }
  const friendsIn = (view: readonly CampPieceInput[]): CampPieceInput[] => view.filter((p) => p.kind === "friend");

  beforeEach(() => {
    // Picked in the car with no signal: a lantern for her tent, and the otter for her buddy at this crew's camp.
    enqueueKitChanges(DEVICE, {
      characterId: HERO,
      crew: CREW,
      changes: [
        { field: "slot0", before: null, after: "deco_lantern" },
        { field: "buddy", before: null, after: "silver_otter" },
      ],
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    dropKitQueue();
  });

  it("shows the camp as she sees it, and leaves the book and her waiting picks alone, with nothing new to sync", () => {
    const journal = deepFreeze(book());
    const { pieces, emptySpots } = shown(journal);
    expect(ids(pieces)).toEqual([
      "cookfire_pot", "shop_striped_awning", "shop_lantern_string", "shop_log_bench", "kept_crew_banner", "trophy_gemfall",
      LANTERN,
      "silver_otter", "bun", "mosshorn", "duckling",
    ]);
    expect(emptySpots).toEqual(["trophy_2"]);
    const waiting = defaultStorage().getItem(KIT_QUEUE_KEY);
    expect(waiting).toContain("deco_lantern");

    // Everything sync does is a write to the phone's storage or a send.
    const writes = [vi.spyOn(defaultStorage(), "setItem"), vi.spyOn(defaultStorage(), "removeItem")];
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const kinds = new Set<string>();
    const answered = new Set<string>();
    for (const [, options] of ROUNDS) {
      for (const random of everyDraw()) {
        const round = deal(pieces, { ...options, emptySpots, random });
        expect(round.before).toEqual(pieces);
        for (const change of round.changes) kinds.add(change.kind);
        for (const id of round.answers) answered.add(id);
      }
    }
    expect([...kinds].sort()).toEqual(["moved", "removed", "swapped"]);
    // Rounds took away the very lantern that is waiting to sync, and it is still waiting.
    expect(answered).toContain(LANTERN);

    for (const write of writes) expect(write).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(defaultStorage().getItem(KIT_QUEUE_KEY)).toBe(waiting);
    expect(journal).toEqual(book());
    expect(shown(journal).pieces).toEqual(pieces);
  });

  it.each(ROUNDS)("holds the friends who are out still for %s, and never makes one the answer", (_, options) => {
    const { pieces, emptySpots } = shown(book());
    const out = structuredClone(friendsIn(pieces));
    expect(ids(out)).toEqual(["silver_otter", "bun", "mosshorn", "duckling"]);
    for (const random of everyDraw()) {
      const round = deal(pieces, { ...options, emptySpots, random });
      expect(friendsIn(round.before)).toEqual(out);
      expect(friendsIn(round.after)).toEqual(out);
      expect(round.answers.filter((id) => ids(out).includes(id))).toEqual([]);
    }
  });

  it("does not follow the camp once dealt: friends taking their turn mid-round change neither view", () => {
    const camp = shown(book()).pieces;
    const result = createWhatsMissingRound(camp, { random: () => 0 });
    if (!result.ok) throw new Error("no round");
    const { before, after } = structuredClone(result.round);
    // The rotation moves on: the two who have been out longest make way for the two who have not.
    const later = shown(book([...FRIENDS.slice(2), ...FRIENDS.slice(0, 2)])).pieces;
    expect(ids(friendsIn(later))).toEqual(["silver_otter", "duckling", "kid_goat", "harbor_gull"]);
    camp.splice(0, camp.length, ...later);
    expect(result.round.before).toEqual(before);
    expect(result.round.after).toEqual(after);
    expect(friendsIn(result.round.after)).toEqual(friendsIn(result.round.before));
  });
});
