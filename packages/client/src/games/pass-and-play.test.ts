/**
 * Pass-and-play Hide and Seek (#807): the pick is previewed privately, covered
 * before the phone changes hands, then searched by solo's rules (#806).
 * Handoff, back, rotation, replay, exit and reload must each keep the hiding
 * place from the seeker until the second hint or the find gives it away.
 */

import { describe, expect, it } from "vitest";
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

const WOODS = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/woods.webp" };
const BUN: CatalogEntry = { id: "bun", name: "Bun", art: "/bun.png" };
const PIP: CatalogEntry = { id: "pip", name: "Pip", art: null };
const SPOTS = HIDING_SETTINGS[0]!.spots;
const SPOT = SPOTS[0]!;
const OTHER_SPOT = SPOTS[2]!;
const MISS = { x: 0.99, y: 0.05 };
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

const create = (spots = SPOTS): PassAndPlayState =>
  createPassAndPlay({ setting: WOODS, friends: [BUN, PIP], spots, pickerName: "Ava", seekerName: "Sam" });
const pick = (state = create(), friend = BUN, spot = SPOT): PassAndPlayState => pickSpot(pickFriend(state, friend.id), spot.id);
const cover = (picked = pick()): PassAndPlayState => confirmHandoff(previewPick(picked));
/** A search one miss and one hint in: the seeker knows roughly where, not which spot. */
const midSearch = (): PassAndPlayState => passHint(passTap(seekerReady(cover()), MISS));
const found = (): PassAndPlayState => passTap(midSearch(), SPOT);

/** One state per phase, plus the cover over a search the seeker stepped back from. */
const everyState = (): Record<string, PassAndPlayState> => ({
  picker: pick(),
  preview: previewPick(pick()),
  handoff: cover(),
  searching: midSearch(),
  "handoff over a search": passBack(midSearch()),
  found: found(),
});

/** Nothing the seeker is given names, places or marks `spot`. */
function expectHidden(state: PassAndPlayState, spot: HidingSpot = SPOT): void {
  const view = passSeekerView(state);
  expect(view.revealedSpot).toBeNull();
  const shown = JSON.stringify(view);
  for (const secret of [spot.id, spot.label, String(spot.x), String(spot.y), '"x":', '"y":']) expect(shown).not.toContain(secret);
  expect(shown).not.toMatch(/chosen|marker|focus|highlight|select/i);
}

/** The private screen has nothing left on it: no choices to focus, none highlighted, no preview. */
function expectPickerClosed(state: PassAndPlayState): void {
  expect(pickerView(state)).toEqual({
    phase: state.phase, setting: null, friends: [], spots: [], chosenFriendId: null, chosenSpotId: null, preview: null,
  });
}

/** The answer is gone from the state itself, not only from what is shown. */
function expectForgotten(state: PassAndPlayState): void {
  expect(state).toMatchObject({ chosenFriendId: null, chosenSpotId: null, round: null });
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.freeze(value);
    for (const each of Object.values(value)) deepFreeze(each);
  }
  return value;
}

describe("pass-and-play Hide and Seek (#807)", () => {
  it("ignores a friend or spot that is not on offer, and previews only once both are picked", () => {
    const start = create();
    expect(start).toMatchObject({ phase: "picker", pickerName: "Ava", seekerName: "Sam" });
    expectForgotten(start);
    expect(pickFriend(start, "nobody")).toBe(start);
    expect(pickSpot(start, "nowhere")).toBe(start);
    expect(previewPick(start)).toBe(start);

    const friendOnly = pickFriend(start, BUN.id);
    const spotOnly = pickSpot(start, SPOT.id);
    expect(previewPick(friendOnly)).toBe(friendOnly);
    expect(previewPick(spotOnly)).toBe(spotOnly);
    expect(pickFriend(friendOnly, "nobody").chosenFriendId).toBe(BUN.id); // a bad pick keeps the good one

    const both = pickSpot(friendOnly, SPOT.id);
    expect(confirmHandoff(both)).toBe(both); // seen before it is handed over
    expect(previewPick(both).phase).toBe("preview");
    // Once it is off the picker's screen, the pick no longer changes.
    for (const state of [previewPick(both), cover(both), midSearch()]) {
      expect(pickFriend(state, PIP.id)).toBe(state);
      expect(pickSpot(state, OTHER_SPOT.id)).toBe(state);
    }
  });

  it("names the players when nobody else does", () => {
    const start = createPassAndPlay({ setting: WOODS, friends: [BUN], spots: SPOTS, pickerName: "" });
    expect(start).toMatchObject({ pickerName: "Player 1", seekerName: "Player 2" });
  });

  it("previews the hiding place to the picker alone", () => {
    const preview = previewPick(pick());
    expect(pickerView(preview)).toMatchObject({
      phase: "preview", chosenFriendId: BUN.id, chosenSpotId: SPOT.id, preview: { setting: WOODS, friend: BUN, spot: SPOT },
    });
    for (const state of [pick(), preview]) {
      expectHidden(state);
      expect(passSeekerView(state)).toMatchObject({ message: "No peeking, Sam! Ava is hiding a friend.", setting: null, friend: null });
    }
  });

  it("covers the scene until the seeker taps Ready, naming the seeker and nothing that was picked", () => {
    const covered = cover();
    expect(passSeekerView(covered)).toEqual({
      phase: "handoff", message: "Pass the phone to Sam. Sam, tap Ready when you have it.",
      setting: null, friend: null, misses: 0, hintLevel: 0, hintArea: null, revealedSpot: null, canSwapRoles: false,
    });
    expectHidden(covered);
    expectPickerClosed(covered);
    // Nothing reaches the search from the cover, and nothing but the cover starts one.
    expect(passTap(covered, SPOT)).toBe(covered);
    expect(passHint(covered)).toBe(covered);
    for (const state of [pick(), previewPick(pick()), midSearch(), found()]) expect(seekerReady(state)).toBe(state);

    const searching = seekerReady(covered);
    expect(passSeekerView(searching)).toMatchObject({ phase: "searching", setting: WOODS, friend: BUN, hintLevel: 0 });
    expectPickerClosed(searching);
  });

  it("plays the search by solo's own rules", () => {
    const solo = startHideAndSeek({ setting: WOODS, friend: BUN, spot: SPOT, reducedMotion: true, soundOff: true });
    if (!solo.ok) throw new Error(solo.reason);
    let alone = solo.state;
    let passed = seekerReady(cover(pick(createPassAndPlay({ setting: WOODS, friends: [BUN], spots: SPOTS, reducedMotion: true, soundOff: true }))));
    expect(passed.round).toEqual(alone);
    for (const tap of [MISS, null, MISS, null, null, MISS, SPOT]) {
      alone = tap ? tapHideAndSeek(alone, tap) : requestHint(alone);
      passed = tap ? passTap(passed, tap) : passHint(passed);
      expect(passed.round).toEqual(alone);
      expect(passed.phase).toBe(alone.phase);
      expect(passSeekerView(passed)).toMatchObject({ message: alone.feedback, misses: alone.misses, hintLevel: alone.hintLevel });
    }
    expect(passed.phase).toBe("found");
  });

  it("keeps every authored hiding place from the seeker until the second hint or the find", () => {
    for (const { spots } of HIDING_SETTINGS) {
      for (const spot of spots) {
        const covered = cover(pick(create(spots), BUN, spot));
        const start = seekerReady(covered);
        const missed = passTap(start, MISS);
        const hinted = passHint(missed);
        for (const state of [covered, start, missed, hinted, passBack(hinted)]) expectHidden(state, spot);
        expect(passSeekerView(hinted)).toMatchObject({ hintLevel: 1, hintArea: spot.area });

        expect(passSeekerView(passHint(hinted)).revealedSpot).toEqual(spot);
        expect(passSeekerView(passTap(hinted, spot))).toMatchObject({ phase: "found", revealedSpot: spot });
      }
    }
  });

  it("steps back from the preview with the pick kept, and from the cover with it forgotten", () => {
    const fromPreview = passBack(previewPick(pick()));
    expect(pickerView(fromPreview)).toMatchObject({ phase: "picker", chosenFriendId: BUN.id, chosenSpotId: SPOT.id, preview: null });
    expect(previewPick(pickSpot(fromPreview, OTHER_SPOT.id)).chosenSpotId).toBe(OTHER_SPOT.id);

    // The seeker may be the one tapping Back on the cover.
    const fromCover = passBack(cover());
    expect(fromCover).toEqual(create());
    expect(pickerView(fromCover)).toMatchObject({ phase: "picker", chosenFriendId: null, chosenSpotId: null, preview: null });
  });

  it("steps back from a search to the cover, never to the pick, and Ready goes on with the same search", () => {
    // Even with the spot given away, the cover is only a cover.
    for (const search of [midSearch(), passHint(midSearch())]) {
      const covered = passBack(search);
      expect(passSeekerView(covered)).toEqual(passSeekerView(cover()));
      expectPickerClosed(covered);
      // A stray tap on it is neither a miss nor a lucky find.
      expect(passTap(covered, SPOT)).toBe(covered);
      expect(passHint(covered)).toBe(covered);
      expect(seekerReady(covered)).toEqual(search);
      // Back twice in a row still opens nobody's pick.
      expect(passBack(covered)).toEqual(create());
    }
    // Nothing further back from here: the screen around the game takes it.
    for (const state of [create(), found(), passExit(found())]) expect(passBack(state)).toBe(state);
  });

  it("turns with the phone at any step without moving anyone or showing more", () => {
    for (const [name, state] of Object.entries(everyState())) {
      const turned = passResize(passResize(state, PORTRAIT), LANDSCAPE);
      expect(pickerView(turned), name).toEqual(pickerView(state));
      expect(passSeekerView(turned), name).toEqual(passSeekerView(state));
      expect(turned, name).toEqual(state.round ? { ...state, round: { ...state.round, viewport: LANDSCAPE } } : state);
    }
    // Under the cover, then on with the search: still the same hiding place.
    const search = seekerReady(passResize(passBack(passResize(midSearch(), PORTRAIT)), LANDSCAPE));
    expect(search.round).toMatchObject({ spot: SPOT, misses: 1, hintLevel: 1, viewport: LANDSCAPE });
    expect(passTap(search, SPOT).phase).toBe("found");
  });

  it("offers a swap after the find only, and the next round starts clean", () => {
    for (const [name, state] of Object.entries(everyState())) {
      expect(passSeekerView(state).canSwapRoles, name).toBe(name === "found");
      if (name !== "found") expect(swapRoles(state), name).toBe(state);
    }
    const swapped = swapRoles(found());
    expect(swapped).toEqual({ ...create(), pickerName: "Sam", seekerName: "Ava" });

    const next = seekerReady(cover(pick(swapped, PIP, OTHER_SPOT)));
    expect(passSeekerView(next)).toMatchObject({ phase: "searching", friend: PIP, misses: 0, hintLevel: 0, hintArea: null });
    expectHidden(next, OTHER_SPOT);
    expect(passTap(next, SPOT).phase).toBe("searching"); // last round's place is empty now
    const again = swapRoles(passTap(next, OTHER_SPOT));
    expect(again).toEqual(create());
  });

  it("exits from any step for good, with nothing left to reopen", () => {
    for (const [name, state] of Object.entries(everyState())) {
      const over = passExit(state);
      expect(over, name).toMatchObject({ phase: "exited", pickerName: "Ava", seekerName: "Sam" });
      expectForgotten(over);
      expectPickerClosed(over);
      expectHidden(over);
      expect(JSON.stringify(over), name).not.toContain(SPOT.id);
      const steps = [
        (s: PassAndPlayState) => pickSpot(pickFriend(s, BUN.id), SPOT.id), previewPick, confirmHandoff, seekerReady,
        (s: PassAndPlayState) => passTap(s, SPOT), passHint, passBack, swapRoles, passExit,
      ];
      for (const step of steps) expect(step(over), name).toBe(over);
      expect(restorePassAndPlay(serializePassAndPlay(over)), name).toEqual(over);
    }
  });

  it("saves no answer before the search, so a reload finds the game over and nothing picked", () => {
    const unsearched = {
      "nothing picked": create(),
      picked: pick(),
      preview: previewPick(pick()),
      handoff: cover(),
      "handoff over a search": passBack(midSearch()),
      "the next pick, after a swap": pick(swapRoles(found())),
    };
    for (const [name, state] of Object.entries(unsearched)) {
      const saved = serializePassAndPlay(state);
      // No spot on offer is named either: a list of them would hold the answer too.
      for (const spot of SPOTS) for (const secret of [spot.id, spot.label]) expect(saved, name).not.toContain(secret);
      expect(saved, name).not.toContain(BUN.id);
      const restored = restorePassAndPlay(saved)!;
      expect(restored, name).toMatchObject({ phase: "exited", pickerName: state.pickerName, seekerName: state.seekerName });
      expectForgotten(restored);
      expectPickerClosed(restored);
    }
  });

  it("restores a search on reload, as far along as it was and no less hidden", () => {
    for (const search of [seekerReady(cover()), midSearch(), passHint(midSearch()), found()]) {
      const restored = restorePassAndPlay(serializePassAndPlay(search))!;
      expect(restored).toEqual(search);
      expect(passSeekerView(restored)).toEqual(passSeekerView(search));
      expectPickerClosed(restored);
    }
    const restored = restorePassAndPlay(serializePassAndPlay(passResize(midSearch(), PORTRAIT)))!;
    expect(restored).toEqual(midSearch()); // the screen measures itself again
    expectHidden(restored);
    expect(passBack(restored).phase).toBe("handoff");
    expect(passBack(passBack(restored))).toEqual(create());
    expect(swapRoles(passTap(restored, SPOT))).toMatchObject({ phase: "picker", pickerName: "Sam", seekerName: "Ava" });

    const quiet = createPassAndPlay({ setting: WOODS, friends: [BUN], spots: SPOTS, reducedMotion: true, soundOff: true });
    const quietSearch = seekerReady(cover(pick(quiet)));
    expect(restorePassAndPlay(serializePassAndPlay(quietSearch))).toEqual(quietSearch);
  });

  it("restores nothing from anything it did not save", () => {
    for (const junk of [null, "", "not json", "null", "7", "\"searching\"", "[]", "{}", "{\"phase\":\"searching\"}", "{\"phase\":\"exited\"}"]) {
      expect(restorePassAndPlay(junk), String(junk)).toBeNull();
    }
    const good = JSON.parse(serializePassAndPlay(midSearch())) as PassAndPlayState;
    expect(restorePassAndPlay(JSON.stringify(good))).toEqual(midSearch());
    const broken: Record<string, object> = {
      "a phase that is never saved": { phase: "picker" },
      "a private preview": { phase: "preview" },
      "a cover with a pick behind it": { phase: "handoff" },
      "no such phase": { phase: "won" },
      "a nameless seeker": { seekerName: 7 },
      "no setting": { setting: null },
      "friends that are not a list": { friends: "bun" },
      "a friend that is not one": { friends: [BUN, null] },
      "a picture that is not one": { friends: [{ ...BUN, art: {} }] },
      "spots that are not a list": { spots: {} },
      "a spot that is nowhere": { spots: [{ ...SPOT, x: "left" }] },
      "a friend who is not there": { chosenFriendId: "nobody" },
      "a spot that is not there": { chosenSpotId: "nowhere" },
      "no search": { round: null },
      "a hint that does not exist": { round: { ...good.round, hintLevel: 3 } },
      "misses that cannot be": { round: { ...good.round, misses: -1 } },
      "nothing to say": { round: { ...good.round, feedback: null } },
    };
    for (const [name, change] of Object.entries(broken)) {
      expect(restorePassAndPlay(JSON.stringify({ ...good, ...change })), name).toBeNull();
    }
  });

  it("changes nothing it is given", () => {
    const input = deepFreeze({ setting: { ...WOODS }, friends: [{ ...BUN }, { ...PIP }], spots: SPOTS.map((spot) => ({ ...spot })) });
    const steps: ((state: PassAndPlayState) => PassAndPlayState)[] = [
      (s) => pickFriend(s, BUN.id), (s) => pickSpot(s, SPOT.id), previewPick, passBack, previewPick, confirmHandoff, seekerReady,
      (s) => passResize(s, PORTRAIT), (s) => passTap(s, MISS), passHint, passHint, passBack, seekerReady,
      (s) => restorePassAndPlay(serializePassAndPlay(s))!, (s) => passTap(s, SPOT), swapRoles, passExit,
    ];
    let state = deepFreeze(createPassAndPlay(input));
    for (const step of steps) {
      const before = JSON.stringify(state);
      const next = step(state);
      pickerView(state);
      passSeekerView(state);
      expect(JSON.stringify(state)).toBe(before);
      state = deepFreeze(next);
    }
    expect(state.phase).toBe("exited");
  });
});
