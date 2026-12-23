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

function started() {
  let s = createPassAndPlay({ setting, friends, spots, pickerName: "Ada", seekerName: "Bo" });
  s = pickFriend(s, "bun");
  s = pickSpot(s, spot.id);
  s = previewPick(s);
  s = confirmHandoff(s);
  s = seekerReady(s);
  return s;
}

describe("pass and play (#807)", () => {
  it("picker chooses privately, handoff covers, seeker searches", () => {
    let s = createPassAndPlay({ setting, friends, spots, pickerName: "Ada", seekerName: "Bo" });
    expect(s.phase).toBe("picker");
    // Invalid picks are ignored.
    expect(pickFriend(s, "nobody")).toBe(s);
    expect(pickSpot(s, "nowhere")).toBe(s);
    // Preview requires both choices.
    s = pickFriend(s, "bun");
    expect(previewPick(s).phase).toBe("picker");
    s = pickSpot(s, spot.id);
    expect(pickerView(s).chosenFriendId).toBe("bun");
    expect(pickerView(s).chosenSpotId).toBe(spot.id);
    s = previewPick(s);
    expect(s.phase).toBe("preview");
    // The seeker view during preview shows nothing of the answer.
    expect(passSeekerView(s).revealedSpot).toBeNull();
    expect(passSeekerView(s).friend).toBeNull();
    s = confirmHandoff(s);
    expect(s.phase).toBe("handoff");
    // Handoff is a neutral cover naming the seeker, with no answer.
    const handoffView = passSeekerView(s);
    expect(handoffView.message).toContain("Bo");
    expect(handoffView.revealedSpot).toBeNull();
    expect(handoffView.friend).toBeNull();
    s = seekerReady(s);
    expect(s.phase).toBe("searching");
    expect(s.round).toMatchObject({ misses: 0, hintLevel: 0, phase: "searching" });
    expect(s.round?.friend.id).toBe("bun");
    expect(s.round?.spot.id).toBe(spot.id);
  });

  it("seeker view never spoils before hint 2 or a find", () => {
    let s = started();
    const v0 = passSeekerView(s);
    expect(v0.revealedSpot).toBeNull();
    expect(v0.hintArea).toBeNull();
    expect(v0.message).not.toContain(spot.id);
    expect(v0.message).not.toContain(spot.label);
    expect(v0).not.toHaveProperty("chosenSpotId");
    expect(v0).not.toHaveProperty("chosenFriendId");
    // A miss is gentle and still spoils nothing.
    s = passTap(s, { x: 0.99, y: 0.05 });
    expect(s.round?.misses).toBe(1);
    expect(passSeekerView(s).revealedSpot).toBeNull();
    // Hint 1 narrows to an area, not the spot.
    s = passHint(s);
    const v1 = passSeekerView(s);
    expect(v1.hintLevel).toBe(1);
    expect(v1.revealedSpot).toBeNull();
    expect(v1.hintArea).toBe(spot.area);
    expect(v1.message).not.toContain(spot.label);
    // Hint 2 reveals.
    s = passHint(s);
    expect(passSeekerView(s).revealedSpot?.id).toBe(spot.id);
    // Taps after found do nothing.
    const found = passTap(started(), { x: spot.x, y: spot.y });
    expect(found.phase).toBe("found");
    expect(passTap(found, { x: 0, y: 0 }).phase).toBe("found");
  });

  it("back: preview/handoff return to picker; searching returns to handoff cover only", () => {
    let s = createPassAndPlay({ setting, friends, spots });
    s = pickFriend(s, "bun");
    s = pickSpot(s, spot.id);
    s = previewPick(s);
    expect(passBack(s).phase).toBe("picker");
    s = confirmHandoff(s);
    expect(passBack(s).phase).toBe("picker");
    s = seekerReady(confirmHandoff(previewPick(pickSpot(pickFriend(createPassAndPlay({ setting, friends, spots }), "bun"), spot.id))));
    expect(s.phase).toBe("searching");
    // Back from searching goes to the handoff cover, never the picker.
    const back = passBack(s);
    expect(back.phase).toBe("handoff");
    expect(back.chosenFriendId).toBe("bun");
    expect(back.chosenSpotId).toBe(spot.id);
    // Back from found also goes to the handoff cover.
    const found = passTap(s, { x: spot.x, y: spot.y });
    expect(passBack(found).phase).toBe("handoff");
  });

  it("found offers swap; swap exchanges roles and clears the answer", () => {
    let s = started();
    s = passTap(s, { x: spot.x, y: spot.y });
    expect(s.phase).toBe("found");
    expect(passSeekerView(s).canSwapRoles).toBe(true);
    const swapped = swapRoles(s);
    expect(swapped.phase).toBe("picker");
    expect(swapped.pickerName).toBe("Bo");
    expect(swapped.seekerName).toBe("Ada");
    expect(swapped.chosenFriendId).toBeNull();
    expect(swapped.chosenSpotId).toBeNull();
    expect(swapped.round).toBeNull();
    // Swap is only offered from found.
    const searching = started();
    expect(swapRoles(searching)).toBe(searching);
  });

  it("exit clears the answer; serialize before searching stores no answer", () => {
    let s = createPassAndPlay({ setting, friends, spots, pickerName: "Ada", seekerName: "Bo" });
    s = pickFriend(s, "bun");
    s = pickSpot(s, spot.id);
    // Serialize while still in the picker: no chosen ids anywhere in the string.
    const json = serializePassAndPlay(s);
    expect(json).not.toContain("bun");
    expect(json).not.toContain(spot.id);
    expect(json).not.toContain("chosenSpotId");
    expect(json).not.toContain("chosenFriendId");
    // Restore yields exited with nothing selected.
    const restored = restorePassAndPlay(json);
    expect(restored).not.toBeNull();
    expect(restored?.phase).toBe("exited");
    expect(restored?.chosenFriendId).toBeNull();
    expect(restored?.chosenSpotId).toBeNull();
    expect(restored?.round).toBeNull();
    // Same for preview and handoff phases.
    const preview = previewPick(s);
    const previewJson = serializePassAndPlay(preview);
    expect(previewJson).not.toContain(spot.id);
    expect(restorePassAndPlay(previewJson)?.phase).toBe("exited");
    const handoff = confirmHandoff(preview);
    const handoffJson = serializePassAndPlay(handoff);
    expect(handoffJson).not.toContain(spot.id);
    expect(restorePassAndPlay(handoffJson)?.phase).toBe("exited");
    // Exit also clears.
    const exited = passExit(handoff);
    expect(exited.phase).toBe("exited");
    expect(exited.chosenFriendId).toBeNull();
    expect(exited.chosenSpotId).toBeNull();
  });

  it("reload during searching restores the search, seeker view still spoiler-safe", () => {
    let s = started();
    s = passTap(s, { x: 0.99, y: 0.05 }); // one miss
    const json = serializePassAndPlay(s);
    const restored = restorePassAndPlay(json);
    expect(restored).not.toBeNull();
    expect(restored?.phase).toBe("searching");
    expect(restored?.round?.misses).toBe(1);
    expect(restored?.round?.friend.id).toBe("bun");
    expect(restored?.round?.spot.id).toBe(spot.id);
    // The restored seeker view is still spoiler-safe.
    const v = passSeekerView(restored!);
    expect(v.revealedSpot).toBeNull();
    expect(v.hintArea).toBeNull();
    // A found round restores as found with swap offered.
    const found = passTap(started(), { x: spot.x, y: spot.y });
    const foundRestored = restorePassAndPlay(serializePassAndPlay(found));
    expect(foundRestored?.phase).toBe("found");
    expect(passSeekerView(foundRestored!).canSwapRoles).toBe(true);
  });

  it("garbage restore returns null", () => {
    expect(restorePassAndPlay("not json")).toBeNull();
    expect(restorePassAndPlay("{}")).toBeNull();
    expect(restorePassAndPlay('{"v":2}')).toBeNull();
    expect(restorePassAndPlay('{"v":1,"phase":"bogus"}')).toBeNull();
    expect(restorePassAndPlay('{"v":1,"phase":"searching"}')).toBeNull();
    expect(restorePassAndPlay('{"v":1,"phase":"searching","round":{"setting":null}}')).toBeNull();
    expect(restorePassAndPlay("[1,2,3]")).toBeNull();
    expect(restorePassAndPlay("null")).toBeNull();
  });

  it("rotation does not change the round or the answer", () => {
    const s = started();
    // Rotation is a viewport concern; the pure state has no viewport field,
    // so any re-render with a new viewport leaves the round untouched.
    const v = passSeekerView(s);
    expect(v.revealedSpot).toBeNull();
    expect(s.round?.spot.id).toBe(spot.id);
    // Back from searching keeps the answer for the handoff cover, and a
    // subsequent Ready resumes the same round rather than resetting it.
    const back = passBack(s);
    expect(back.phase).toBe("handoff");
    const resumed = seekerReady(back);
    expect(resumed.phase).toBe("searching");
    expect(resumed.round?.spot.id).toBe(spot.id);
  });
});
