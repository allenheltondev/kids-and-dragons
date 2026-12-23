import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS } from "./hiding-spots";
import {
  confirmHandoff,
  createPassAndPlay,
  passBack,
  passExit,
  passHint,
  passSeekerView,
  passTap,
  pickFriend,
  pickerView,
  pickSpot,
  previewPick,
  restorePassAndPlay,
  seekerReady,
  serializePassAndPlay,
  swapRoles,
} from "./pass-and-play";

const setting = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/w.png" };
const friends = [
  { id: "bun", name: "Bun", art: "/bun.png" },
  { id: "pip", name: "Pip", art: "/pip.png" },
];
const spots = HIDING_SETTINGS[0]!.spots;
const spot = spots[0]!;

const fresh = () => createPassAndPlay({ setting, friends, spots, pickerName: "Ada", seekerName: "Bo" });
const picked = () => pickSpot(pickFriend(fresh(), "bun"), spot.id);
const searching = () => seekerReady(confirmHandoff(previewPick(picked())));

describe("pass and play (#807)", () => {
  it("invalid picks are ignored; preview requires both choices", () => {
    let s = fresh();
    expect(pickFriend(s, "nobody")).toBe(s);
    expect(pickSpot(s, "nowhere")).toBe(s);
    expect(previewPick(s).phase).toBe("picker"); // neither chosen
    s = pickFriend(s, "bun");
    expect(previewPick(s).phase).toBe("picker"); // only friend
    s = pickSpot(s, spot.id);
    expect(previewPick(s).phase).toBe("preview");
    // picks outside the picker phase are ignored too
    const p = previewPick(s);
    expect(pickFriend(p, "pip")).toBe(p);
    expect(pickSpot(p, spots[1]!.id)).toBe(p);
  });

  it("pickerView exposes the choices; preview is picker-private", () => {
    const s = picked();
    const v = pickerView(s);
    expect(v.chosenFriendId).toBe("bun");
    expect(v.chosenSpotId).toBe(spot.id);
    expect(v.canPreview).toBe(true);
    expect(pickerView(fresh()).canPreview).toBe(false);
    // preview keeps the choices visible to the picker only
    const p = previewPick(s);
    expect(p.phase).toBe("preview");
    expect(pickerView(p).chosenSpotId).toBe(spot.id);
  });

  it("handoff is a neutral cover naming the seeker, with no answer", () => {
    const h = confirmHandoff(previewPick(picked()));
    expect(h.phase).toBe("handoff");
    const v = passSeekerView(h);
    expect(v.message).toContain("Bo");
    expect(v.friend).toBeNull();
    expect(v.revealedSpot).toBeNull();
    expect(v.canSwapRoles).toBe(false);
    // the cover string names no friend, spot label or spot id
    expect(v.message).not.toContain("Bun");
    expect(v.message).not.toContain(spot.label);
    expect(v.message).not.toContain(spot.id);
  });

  it("seeker view before hint-2/found carries no spot id, label or coordinates", () => {
    let s = searching();
    const assertSafe = (state: typeof s) => {
      const v = passSeekerView(state);
      expect(v.revealedSpot).toBeNull();
      const leaked = JSON.stringify(v);
      expect(leaked).not.toContain(spot.id);
      expect(leaked).not.toContain(spot.label);
      expect(leaked).not.toContain(`"x":${spot.x}`);
      expect(leaked).not.toContain("chosenSpotId");
      expect(leaked).not.toContain("chosenFriendId");
    };
    assertSafe(s);
    s = passTap(s, { x: 0.99, y: 0.05 }); // a miss
    expect(s.round?.misses).toBe(1);
    assertSafe(s);
    s = passHint(s); // hint 1: area only
    expect(passSeekerView(s).hintLevel).toBe(1);
    assertSafe(s);
    s = passHint(s); // hint 2: reveals
    expect(passSeekerView(s).revealedSpot?.id).toBe(spot.id);
  });

  it("ready reuses solo search and hints; finding offers swap", () => {
    let s = searching();
    expect(s.round).toMatchObject({ misses: 0, hintLevel: 0, phase: "searching" });
    expect(s.round?.friend.id).toBe("bun");
    expect(s.round?.spot.id).toBe(spot.id);
    s = passTap(s, { x: spot.x, y: spot.y });
    expect(s.phase).toBe("found");
    const v = passSeekerView(s);
    expect(v.canSwapRoles).toBe(true);
    expect(v.revealedSpot?.id).toBe(spot.id);
    expect(v.message).toContain("Bun");
  });

  it("back: preview/handoff return to picker; searching goes to the cover, never the picker", () => {
    const p = previewPick(picked());
    expect(passBack(p).phase).toBe("picker");
    const h = confirmHandoff(p);
    expect(passBack(h).phase).toBe("picker"); // no round yet
    const s = searching();
    const back = passBack(s);
    expect(back.phase).toBe("handoff");
    expect(back.round).not.toBeNull(); // round kept to resume
    // back again from the cover with a round must not reopen the picker
    expect(passBack(back).phase).toBe("handoff");
    // ready resumes the same round
    const resumed = seekerReady(back);
    expect(resumed.phase).toBe("searching");
    expect(resumed.round?.misses).toBe(s.round?.misses);
    // found also goes back to the cover only
    const found = passTap(s, { x: spot.x, y: spot.y });
    expect(passBack(found).phase).toBe("handoff");
    // ready from the cover resumes a found round as found, never un-finds it
    const resumedFound = seekerReady(passBack(found));
    expect(resumedFound.phase).toBe("found");
    expect(passSeekerView(resumedFound).canSwapRoles).toBe(true);
  });

  it("swap exchanges roles and clears the answer", () => {
    const found = passTap(searching(), { x: spot.x, y: spot.y });
    const swapped = swapRoles(found);
    expect(swapped.phase).toBe("picker");
    expect(swapped.pickerName).toBe("Bo");
    expect(swapped.seekerName).toBe("Ada");
    expect(swapped.chosenFriendId).toBeNull();
    expect(swapped.chosenSpotId).toBeNull();
    expect(swapped.round).toBeNull();
    // swap outside found is a no-op
    const s = searching();
    expect(swapRoles(s)).toBe(s);
  });

  it("exit clears the answer", () => {
    const s = passExit(searching());
    expect(s.phase).toBe("exited");
    expect(s.chosenFriendId).toBeNull();
    expect(s.chosenSpotId).toBeNull();
    expect(s.round).toBeNull();
  });

  it("serialization before searching stores no answer and restores as exited", () => {
    for (const s of [fresh(), picked(), previewPick(picked()), confirmHandoff(previewPick(picked()))]) {
      const json = serializePassAndPlay(s);
      expect(json).not.toContain(spot.id);
      expect(json).not.toContain('"bun"');
      expect(json).not.toContain("chosenSpotId");
      const restored = restorePassAndPlay(json);
      expect(restored).not.toBeNull();
      expect(restored!.phase).toBe("exited");
      expect(restored!.chosenFriendId).toBeNull();
      expect(restored!.chosenSpotId).toBeNull();
      expect(restored!.round).toBeNull();
    }
  });

  it("reload during searching restores the search, seeker view still spoiler-safe", () => {
    let s = searching();
    s = passTap(s, { x: 0.99, y: 0.05 });
    s = passHint(s);
    const restored = restorePassAndPlay(serializePassAndPlay(s));
    expect(restored).not.toBeNull();
    expect(restored!.phase).toBe("searching");
    expect(restored!.round?.misses).toBe(1);
    expect(restored!.round?.hintLevel).toBe(1);
    expect(restored!.round?.spot.id).toBe(spot.id);
    // the restored seeker view still reveals nothing before hint-2/found
    const v = passSeekerView(restored!);
    expect(v.revealedSpot).toBeNull();
    expect(JSON.stringify(v)).not.toContain(spot.id);
    // and the search can continue to found
    const found = passTap(restored!, { x: spot.x, y: spot.y });
    expect(found.phase).toBe("found");
    expect(passSeekerView(found).canSwapRoles).toBe(true);
  });

  it("reload after found restores found with swap offered", () => {
    const found = passTap(searching(), { x: spot.x, y: spot.y });
    const restored = restorePassAndPlay(serializePassAndPlay(found));
    expect(restored!.phase).toBe("found");
    expect(passSeekerView(restored!).canSwapRoles).toBe(true);
    expect(passSeekerView(restored!).revealedSpot?.id).toBe(spot.id);
  });

  it("exit then reload never reopens the picker with the answer", () => {
    const exited = passExit(searching());
    const restored = restorePassAndPlay(serializePassAndPlay(exited));
    expect(restored!.phase).toBe("exited");
    expect(restored!.chosenSpotId).toBeNull();
    // no transition out of exited reopens the picker
    expect(passBack(restored!).phase).toBe("exited");
    expect(seekerReady(restored!).phase).toBe("exited");
    expect(previewPick(restored!).phase).toBe("exited");
  });

  it("rotation does not disturb the round", () => {
    // The module tracks no viewport; a rotation is a pure re-render. The
    // round and its spoiler-safe view are unchanged across a resize.
    const s = searching();
    const before = passSeekerView(s);
    const after = passSeekerView({ ...s });
    expect(after).toEqual(before);
    expect(s.round?.spot.id).toBe(spot.id);
  });

  it("garbage restore returns null", () => {
    expect(restorePassAndPlay("not json")).toBeNull();
    expect(restorePassAndPlay("42")).toBeNull();
    expect(restorePassAndPlay("null")).toBeNull();
    expect(restorePassAndPlay("[1,2]")).toBeNull();
    expect(restorePassAndPlay("{}")).toBeNull();
    expect(restorePassAndPlay(JSON.stringify({ v: 999, phase: "exited" }))).toBeNull();
    expect(restorePassAndPlay(JSON.stringify({ v: 1, phase: "picker" }))).toBeNull();
    // searching without a valid round is garbage
    expect(restorePassAndPlay(JSON.stringify({ v: 1, phase: "searching", pickerName: "A", seekerName: "B",
      setting, friends, spots }))).toBeNull();
  });

  it("replay: after swap the new picker can pick again and play a fresh round", () => {
    const found = passTap(searching(), { x: spot.x, y: spot.y });
    let s = swapRoles(found);
    s = pickFriend(s, "pip");
    s = pickSpot(s, spots[1]!.id);
    s = seekerReady(confirmHandoff(previewPick(s)));
    expect(s.phase).toBe("searching");
    expect(s.round?.friend.id).toBe("pip");
    expect(s.round?.spot.id).toBe(spots[1]!.id);
    expect(s.round?.misses).toBe(0);
    expect(s.round?.hintLevel).toBe(0);
  });
});
