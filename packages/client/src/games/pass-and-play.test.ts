/**
 * Hide and Seek for two on one phone (#807): the pick stays private, the cover
 * gives nothing away, the search is the solo one, and no step back, exit or
 * reload opens the picker with the answer still picked.
 *
 * The last block walks every state a game can reach by every move, so those
 * promises hold for orders of taps nobody thought to write down.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "./game-picker";
import { requestHint, startHideAndSeek, tapHideAndSeek } from "./hide-and-seek";
import { HIDING_SETTINGS, type HidingSpot } from "./hiding-spots";
import {
  confirmHandoff,
  createPassAndPlay,
  passBack,
  passExit,
  passHint,
  passResize,
  passSeekerView,
  passTap,
  pickFriend,
  pickSpot,
  pickerView,
  previewPick,
  restorePassAndPlay,
  seekerReady,
  serializePassAndPlay,
  swapRoles,
  type PassAndPlayState,
} from "./pass-and-play";

const WOODS = HIDING_SETTINGS[0]!;
const TREE = WOODS.spots[0]!;
const RING = WOODS.spots[1]!;
const setting: CatalogEntry = { id: WOODS.settingId, name: "Enchanted Woods", art: WOODS.art };
const bun: CatalogEntry = { id: "bun", name: "Bun", art: "/assets/bun.png" };
const pip: CatalogEntry = { id: "pip", name: "Pip", art: null };
/** Far from every spot in the woods. */
const NOWHERE = { x: 0.99, y: 0.05 };
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

const game = (): PassAndPlayState =>
  createPassAndPlay({ setting, friends: [bun, pip], spots: WOODS.spots, pickerName: "Ada", seekerName: "Sam" });
const picked = (friend = bun, spot = TREE) => pickSpot(pickFriend(game(), friend.id), spot.id);
const previewed = (friend = bun, spot = TREE) => previewPick(picked(friend, spot));
const covered = (friend = bun, spot = TREE) => confirmHandoff(previewed(friend, spot));
/** From a picker to a seeker who has just tapped Ready. */
const play = (state: PassAndPlayState, friend: CatalogEntry, spot: HidingSpot) =>
  seekerReady(confirmHandoff(previewPick(pickSpot(pickFriend(state, friend.id), spot.id))));
const searching = (friend = bun, spot = TREE) => play(game(), friend, spot);
const found = (friend = bun, spot = TREE) => passTap(searching(friend, spot), spot);

/** What in `view` would tell a seeker where to look: the spot's id, its name or where it is. */
const clues = (view: unknown, spot: HidingSpot): string[] =>
  [spot.id, spot.label, String(spot.x), String(spot.y)].filter((clue) => JSON.stringify(view).includes(clue));

const nothingPicked = { chosenFriendId: null, chosenSpotId: null };

afterEach(() => vi.unstubAllGlobals());

describe("picking in private (#807)", () => {
  it("starts with nothing picked, and names the players when nobody else has", () => {
    expect(game()).toMatchObject({ phase: "picker", pickerName: "Ada", seekerName: "Sam", round: null });
    expect(game()).toMatchObject(nothingPicked);
    expect(createPassAndPlay({ setting, friends: [bun], spots: WOODS.spots, seekerName: "  " }))
      .toMatchObject({ pickerName: "Player 1", seekerName: "Player 2" });
  });

  it("takes a friend and a spot, lets the picker change their mind, and ignores what is not there", () => {
    const state = picked(bun, TREE);
    expect(pickerView(state)).toMatchObject({ chosenFriendId: "bun", chosenSpotId: TREE.id, canPreview: true });
    expect(pickerView(pickSpot(pickFriend(state, "pip"), RING.id)))
      .toMatchObject({ chosenFriendId: "pip", chosenSpotId: RING.id });
    expect(pickFriend(state, "nobody")).toBe(state);
    expect(pickSpot(state, "nowhere")).toBe(state);
  });

  it("previews only once both are picked", () => {
    for (const state of [game(), pickFriend(game(), "bun"), pickSpot(game(), TREE.id)]) {
      expect(pickerView(state).canPreview).toBe(false);
      expect(previewPick(state)).toBe(state);
    }
    expect(previewed().phase).toBe("preview");
    expect(pickerView(previewed()).canPreview).toBe(false);
  });

  it("shows the preview to the picker and not to the seeker", () => {
    expect(pickerView(previewed())).toMatchObject({
      friend: bun, spot: TREE, message: "Bun will hide by the hollow tree. Only Ada should see this!",
    });
    for (const state of [picked(), previewed()]) {
      const view = passSeekerView(state);
      expect(view).toMatchObject({ friend: null, revealedSpot: null, message: "Ada is hiding a friend. No peeking!" });
      expect(clues(view, TREE)).toEqual([]);
    }
  });

  it("holds the pick still from the preview on", () => {
    for (const state of [previewed(), covered(), searching(), found()]) {
      expect(pickFriend(state, "pip")).toBe(state);
      expect(pickSpot(state, RING.id)).toBe(state);
    }
  });
});

describe("the handoff (#807)", () => {
  it("covers everything and names the seeker", () => {
    expect(passSeekerView(covered())).toEqual({
      phase: "handoff",
      seekerName: "Sam",
      message: "Pass the phone to Sam. Sam, tap Ready when you have it.",
      setting: null, friend: null, misses: 0, hintLevel: 0, hintArea: null, revealedSpot: null, canSwapRoles: false,
    });
  });

  it("is the same cover whatever was picked", () => {
    expect(passSeekerView(covered(pip, RING))).toEqual(passSeekerView(covered(bun, TREE)));
  });

  it("cannot be reached without the preview", () => {
    for (const state of [game(), picked()]) expect(confirmHandoff(state)).toBe(state);
  });

  it("closes the picker's view, markers and all, for as long as the seeker has the phone", () => {
    for (const state of [covered(), searching(), passBack(searching()), found()]) {
      expect(pickerView(state)).toEqual({
        phase: state.phase, pickerName: "Ada", message: "", setting: null, friends: [], spots: [],
        ...nothingPicked, friend: null, spot: null, canPreview: false,
      });
    }
  });

  it("waits for Ready: no tap or hint gets through a cover, and Ready does nothing anywhere else", () => {
    for (const cover of [covered(), passBack(searching())]) {
      expect(passTap(cover, TREE)).toBe(cover);
      expect(passHint(cover)).toBe(cover);
    }
    for (const state of [game(), picked(), previewed(), searching(), found()]) expect(seekerReady(state)).toBe(state);
  });
});

describe("the search (#807)", () => {
  it("is the solo round, move for move", () => {
    const solo = startHideAndSeek({ setting, friend: bun, spot: TREE });
    if (!solo.ok) throw new Error(solo.reason);
    let round = solo.state;
    let state = searching();
    expect(state).toMatchObject({ phase: "searching", round });
    for (const tap of [NOWHERE, RING, null, NOWHERE, null, null, TREE]) {
      round = tap ? tapHideAndSeek(round, tap) : requestHint(round);
      state = tap ? passTap(state, tap) : passHint(state);
      expect(state.round).toEqual(round);
      expect(state.phase).toBe(round.phase);
    }
    expect(state.phase).toBe("found");
  });

  it("carries the phone's motion and sound settings into the round, and into the next one", () => {
    const quiet = createPassAndPlay({ setting, friends: [bun], spots: WOODS.spots, reducedMotion: true, soundOff: true });
    const first = play(quiet, bun, TREE);
    const second = play(swapRoles(passTap(first, TREE)), bun, RING);
    for (const { round } of [first, second]) expect(round).toMatchObject({ reducedMotion: true, soundOff: true });
    expect(searching().round).toMatchObject({ reducedMotion: false, soundOff: false });
  });

  it("tells the seeker who to find and nothing about where: every spot looks alike until a hint", () => {
    const missed = (spot: HidingSpot) => passSeekerView(passTap(searching(bun, spot), NOWHERE));
    expect(passSeekerView(searching(bun, TREE)))
      .toMatchObject({ setting, friend: bun, hintLevel: 0, message: expect.stringContaining("Bun") });
    expect(passSeekerView(searching(bun, RING))).toEqual(passSeekerView(searching(bun, TREE)));
    expect(missed(RING)).toEqual(missed(TREE));
  });

  it("carries no marker, focus or selection over from the picker", () => {
    expect(Object.keys(passSeekerView(searching())).sort()).toEqual([
      "canSwapRoles", "friend", "hintArea", "hintLevel", "message", "misses", "phase", "revealedSpot", "seekerName", "setting",
    ]);
  });

  it("narrows with the first hint and gives the spot away with the second", () => {
    const one = passHint(searching());
    expect(passSeekerView(one)).toMatchObject({ hintLevel: 1, hintArea: TREE.area, revealedSpot: null });
    const two = passHint(one);
    expect(passSeekerView(two)).toMatchObject({ hintLevel: 2, revealedSpot: TREE, canSwapRoles: false });
    expect(passHint(two)).toBe(two);
  });

  it("keeps every authored spot secret through the first hint", () => {
    for (const place of HIDING_SETTINGS) {
      for (const spot of place.spots) {
        const here = { id: place.settingId, name: "Here", art: place.art };
        const start = createPassAndPlay({ setting: here, friends: [bun], spots: place.spots });
        const hinted = passHint(play(start, bun, spot));
        expect(passSeekerView(hinted).hintLevel).toBe(1);
        expect(clues(passSeekerView(hinted), spot)).toEqual([]);
      }
    }
  });
});

describe("back (#807)", () => {
  it("returns from the preview, and from a cover nobody has tapped Ready on, to the pick", () => {
    expect(passBack(previewed())).toEqual(picked());
    expect(passBack(covered())).toEqual(picked());
  });

  it("only covers a search, and goes no further however often it is pressed", () => {
    const cover = passBack(passHint(passHint(searching())));
    expect(cover.phase).toBe("handoff");
    expect(passSeekerView(cover)).toEqual(passSeekerView(covered()));
    expect(passBack(cover)).toBe(cover);
  });

  it("goes on with the same search when the seeker taps Ready again", () => {
    const state = passHint(passTap(searching(), NOWHERE));
    expect(seekerReady(passBack(state))).toEqual(state);
  });

  it("has nowhere to go from the picker, the find or a game that was left", () => {
    for (const state of [game(), picked(), found(), passExit(searching())]) expect(passBack(state)).toBe(state);
  });
});

describe("rotation (#807)", () => {
  it("turns the painting and nothing else: same spot, same misses and hints, same words", () => {
    for (const state of [passHint(passTap(searching(), NOWHERE)), found()]) {
      for (const viewport of [PORTRAIT, LANDSCAPE]) {
        const turned = passResize(state, viewport);
        expect(turned).toEqual({ ...state, round: { ...state.round, viewport } });
        expect(passSeekerView(turned)).toEqual(passSeekerView(state));
      }
    }
  });

  it("still finds the friend in the same place after a turn", () => {
    const turned = passResize(passResize(searching(), PORTRAIT), LANDSCAPE);
    expect(passTap(turned, NOWHERE).phase).toBe("searching");
    expect(passTap(turned, TREE).phase).toBe("found");
  });

  it("leaves the cover up, whichever way it was reached, and the picker's choice alone", () => {
    for (const state of [picked(), previewed(), covered()]) expect(passResize(state, LANDSCAPE)).toBe(state);
    const cover = passResize(passBack(searching()), LANDSCAPE);
    expect(cover.phase).toBe("handoff");
    expect(passSeekerView(cover)).toEqual(passSeekerView(covered()));
  });
});

describe("swap and replay (#807)", () => {
  it("offers to swap once the friend is found, and not before", () => {
    expect(passSeekerView(found())).toMatchObject({ canSwapRoles: true, revealedSpot: TREE, message: "You found Bun!" });
    for (const state of [game(), picked(), previewed(), covered(), searching(), passExit(found())]) {
      expect(passSeekerView(state).canSwapRoles).toBe(false);
      expect(swapRoles(state)).toBe(state);
    }
  });

  it("trades the names and forgets the answer", () => {
    expect(swapRoles(found())).toEqual({ ...game(), pickerName: "Sam", seekerName: "Ada" });
  });

  it("plays again from scratch, and swaps back", () => {
    const first = passTap(passHint(passTap(searching(), NOWHERE)), TREE);
    const second = play(swapRoles(first), pip, RING);
    expect(passSeekerView(second))
      .toMatchObject({ seekerName: "Ada", friend: pip, misses: 0, hintLevel: 0, revealedSpot: null });
    // The last round's spot is just another miss now.
    expect(passTap(second, TREE)).toMatchObject({ phase: "searching", round: { misses: 1 } });
    expect(swapRoles(passTap(second, RING))).toEqual(game());
  });
});

describe("exit and reload (#807)", () => {
  /** Every place the page can be reloaded with an answer picked and no search on screen. */
  const unseen: [string, (friend?: CatalogEntry, spot?: HidingSpot) => PassAndPlayState][] = [
    ["the picker", (friend, spot) => picked(friend, spot)],
    ["the preview", (friend, spot) => previewed(friend, spot)],
    ["the cover", (friend, spot) => covered(friend, spot)],
    ["a cover over a search", (friend, spot) => passBack(passHint(passHint(searching(friend, spot))))],
    ["a game that was left", (friend, spot) => passExit(searching(friend, spot))],
  ];

  it("forgets the choice on the way out, and nothing opens the game again", () => {
    for (const state of [picked(), previewed(), covered(), searching(), found()]) {
      const left = passExit(state);
      expect(left).toMatchObject({ phase: "exited", round: null, ...nothingPicked });
      expect(pickSpot(pickFriend(left, "bun"), TREE.id)).toBe(left);
      for (const move of [previewPick, confirmHandoff, seekerReady, passHint, passBack, swapRoles, passExit]) {
        expect(move(left)).toBe(left);
      }
    }
  });

  it.each(unseen)("saves no answer from %s: the string is the same whatever was picked", (_where, at) => {
    const json = serializePassAndPlay(at(bun, TREE));
    expect(json).toBe(serializePassAndPlay(at(pip, RING)));
    expect(clues(json, TREE)).toEqual([]);
    expect(json).not.toContain("bun");
  });

  it.each(unseen)("reloads %s as a game that was left, with nothing picked", (_where, at) => {
    const back = restorePassAndPlay(serializePassAndPlay(at()))!;
    expect(back).toMatchObject({ phase: "exited", pickerName: "Ada", seekerName: "Sam", round: null });
    for (const seen of [back, pickerView(back)]) expect(seen).toMatchObject(nothingPicked);
    expect(passBack(back)).toBe(back);
  });

  it("goes on with the search after a reload, and still keeps the secret", () => {
    const state = passHint(passTap(searching(), NOWHERE));
    const back = restorePassAndPlay(serializePassAndPlay(state))!;
    expect(back).toEqual(state);
    expect(clues(passSeekerView(back), TREE)).toEqual([]);
    expect(passBack(passBack(back)).phase).toBe("handoff");
    // The next round can still be picked from the same friends and spots.
    expect(pickerView(swapRoles(passTap(back, TREE))))
      .toMatchObject({ pickerName: "Sam", friends: [bun, pip], spots: WOODS.spots, ...nothingPicked });
  });

  it("goes on with the search for a friend who has no picture", () => {
    const { art: _none, ...plain } = bun;
    for (const friend of [pip, plain as CatalogEntry]) {
      const state = play(createPassAndPlay({ setting, friends: [friend], spots: WOODS.spots }), friend, TREE);
      expect(restorePassAndPlay(serializePassAndPlay(state))).toEqual(state);
    }
  });

  it("comes back to the find with the offer to swap, and measures the phone afresh", () => {
    expect(restorePassAndPlay(serializePassAndPlay(passResize(found(), PORTRAIT)))).toEqual(found());
  });

  it("keeps the phone's motion and sound settings across a reload", () => {
    const quiet = createPassAndPlay({ setting, friends: [bun], spots: WOODS.spots, reducedMotion: true, soundOff: true });
    const state = play(quiet, bun, TREE);
    expect(restorePassAndPlay(serializePassAndPlay(state))).toEqual(state);
  });

  it.each([null, "", "not json", "null", "7", '"text"', "[]", "{}", '{"phase":"picker"}', '{"version":1}'])(
    "restores nothing from %j",
    (json) => expect(restorePassAndPlay(json)).toBeNull(),
  );

  it("restores nothing from a search with a piece missing or wrong", () => {
    type Saved = Record<string, unknown> & { round: Record<string, unknown> };
    const saved = (): Saved => JSON.parse(serializePassAndPlay(searching())) as Saved;
    const spoil = (change: Record<string, unknown>) => JSON.stringify({ ...saved(), ...change });
    const spoilRound = (change: Record<string, unknown>) => spoil({ round: { ...saved().round, ...change } });
    expect(restorePassAndPlay(spoil({}))).not.toBeNull();
    for (const json of [
      spoil({ version: 0 }), spoil({ pickerName: "" }), spoil({ seekerName: 2 }),
      spoil({ friends: undefined }), spoil({ friends: [{ id: "bun" }] }),
      spoil({ spots: "tree" }), spoil({ spots: [{ ...TREE, x: null }] }),
      spoil({ round: null }), spoil({ round: [] }),
      spoilRound({ phase: "picker" }), spoilRound({ phase: "exited" }),
      spoilRound({ setting: null }), spoilRound({ friend: { ...bun, art: 3 } }),
      spoilRound({ spot: { ...TREE, label: "" } }), spoilRound({ spot: { ...TREE, tapRadius: "wide" } }),
      spoilRound({ misses: -1 }), spoilRound({ misses: 0.5 }), spoilRound({ misses: "1" }),
      spoilRound({ hintLevel: 3 }), spoilRound({ feedback: null }),
    ]) expect(restorePassAndPlay(json), json).toBeNull();
  });
});

describe("every game there is (#807)", () => {
  function freeze<T>(value: T): T {
    if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  }

  /**
   * Everything either child, or a reload, can do next. After two misses every
   * tap finds the friend, or there would be no end of states.
   */
  function moves(state: PassAndPlayState): PassAndPlayState[] {
    const taps = state.round && state.round.misses >= 2 ? [state.round.spot] : [...WOODS.spots, NOWHERE];
    return [
      ...state.friends.map((friend) => pickFriend(state, friend.id)),
      ...state.spots.map((spot) => pickSpot(state, spot.id)),
      ...taps.map((tap) => passTap(state, tap)),
      ...[previewPick, confirmHandoff, seekerReady, passHint, passBack, passExit, swapRoles]
        .map((move) => move(state)),
      passResize(state, PORTRAIT),
      restorePassAndPlay(serializePassAndPlay(state))!,
    ];
  }

  /** Walked from the first screen, each state frozen, so a move that wrote to one would throw. */
  function reachable(): PassAndPlayState[] {
    const seen = new Map<string, PassAndPlayState>();
    const queue = [game()];
    for (const state of queue) {
      const key = JSON.stringify(state);
      if (seen.has(key)) continue;
      seen.set(key, freeze(state));
      queue.push(...moves(state));
    }
    return [...seen.values()];
  }

  it("reaches every phase", () => {
    expect(new Set(reachable().map((state) => state.phase))).toEqual(
      new Set(["picker", "preview", "handoff", "searching", "found", "exited"]),
    );
  });

  it("never opens the picker with the answer picked once a seeker has searched", () => {
    for (const state of reachable().filter((s) => s.round !== null)) {
      expect(["handoff", "searching", "found"]).toContain(state.phase);
      for (const next of moves(state)) {
        if (next.round === null) expect(next).toMatchObject(nothingPicked);
      }
    }
  });

  it("never tells the seeker where before the second hint or the find", () => {
    for (const state of reachable()) {
      const view = passSeekerView(state);
      const given = state.phase === "found" || (state.phase === "searching" && state.round?.hintLevel === 2);
      expect(view.revealedSpot).toEqual(given ? state.round!.spot : null);
      if (!given) for (const spot of WOODS.spots) expect(clues(view, spot)).toEqual([]);
    }
  });

  it("saves an answer only while the search is on screen", () => {
    for (const state of reachable()) {
      const json = serializePassAndPlay(state);
      const onScreen = state.phase === "searching" || state.phase === "found";
      for (const spot of WOODS.spots) expect(clues(json, spot).length > 0).toBe(onScreen);
      expect(restorePassAndPlay(json)!.phase).toBe(onScreen ? state.phase : "exited");
    }
  });

  it("stores and sends nothing", () => {
    const reached = vi.fn();
    for (const name of ["fetch", "localStorage", "sessionStorage", "indexedDB"]) {
      vi.stubGlobal(name, new Proxy(() => undefined, { get: reached, set: reached, apply: reached }));
    }
    reachable();
    expect(reached).not.toHaveBeenCalled();
  });
});
