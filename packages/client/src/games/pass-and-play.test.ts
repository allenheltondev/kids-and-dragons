import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS } from "./hiding-spots";
import {
  confirmHandoff, createPassAndPlay, passBack, passExit, passHint, passSeekerView, passTap, pickerView, pickFriend,
  pickSpot, previewPick, restorePassAndPlay, seekerReady, serializePassAndPlay, swapRoles,
} from "./pass-and-play";
const spots = HIDING_SETTINGS[0]!.spots;
const spot = spots[1]!;
const friends = [{ id: "bun", name: "Bun", art: null }, { id: "fox", name: "Fox", art: null }];
const fresh = () => createPassAndPlay({ setting: { id: "biome.enchanted_woods", name: "Woods", art: null }, friends, spots, pickerName: "Ana", seekerName: "Ben" });
const toHandoff = () => confirmHandoff(previewPick(pickSpot(pickFriend(fresh(), "bun"), spot.id)));
const searching = () => seekerReady(toHandoff());
describe("pass and play (#807)", () => {
  it("ignores invalid picks and needs both choices to preview", () => {
    let s = pickFriend(fresh(), "nope"); s = pickSpot(s, "nope");
    expect(s.chosenFriendId).toBeNull(); expect(previewPick(pickFriend(s, "bun")).phase).toBe("picker");
    expect(pickerView(previewPick(pickSpot(pickFriend(s, "bun"), spot.id)))?.chosenSpotId).toBe(spot.id);
  });
  it("handoff cover names the seeker and leaks nothing", () => {
    const s = toHandoff(); const v = passSeekerView(s);
    expect(s.phase).toBe("handoff"); expect(v.message).toContain("Ben");
    expect(JSON.stringify(v)).not.toContain(spot.id); expect(pickerView(s)).toBeNull();
  });
  it("search reuses solo hints; spot stays hidden until hint 2 or found", () => {
    let s = searching(); expect(s.round?.spot.id).toBe(spot.id);
    expect(JSON.stringify(passSeekerView(s))).not.toContain(spot.id);
    s = passHint(s); expect(passSeekerView(s).revealedSpot).toBeNull();
    s = passTap(s, { x: 0.99, y: 0.01 }); expect(s.round?.misses).toBe(1);
    s = passTap(s, { x: spot.x, y: spot.y }); expect(s.phase).toBe("found");
    expect(passSeekerView(s)).toMatchObject({ canSwapRoles: true, revealedSpot: { id: spot.id } });
  });
  it("back never reopens the picker from a search", () => {
    expect(passBack(previewPick(pickSpot(pickFriend(fresh(), "bun"), spot.id))).phase).toBe("picker");
    expect(passBack(toHandoff()).phase).toBe("picker");
    const h = passBack(searching()); expect(h.phase).toBe("handoff");
    expect(passBack(h).phase).toBe("handoff"); expect(seekerReady(h).phase).toBe("searching");
  });
  it("swap exchanges roles and clears the answer", () => {
    const s = swapRoles(passTap(searching(), { x: spot.x, y: spot.y }));
    expect(s).toMatchObject({ phase: "picker", pickerName: "Ben", seekerName: "Ana", chosenSpotId: null, round: null });
  });
  it("serialization before searching holds no answer and restores exited", () => {
    for (const s of [pickSpot(pickFriend(fresh(), "bun"), spot.id), toHandoff(), passExit(searching())]) {
      const j = serializePassAndPlay(s); expect(j).not.toContain(spot.id);
      expect(restorePassAndPlay(j)).toMatchObject({ phase: "exited", chosenFriendId: null, chosenSpotId: null });
    }
  });
  it("reload during searching resumes, still spoiler-safe", () => {
    const r = restorePassAndPlay(serializePassAndPlay(passTap(searching(), { x: 0.99, y: 0.01 })))!;
    expect(r.phase).toBe("searching"); expect(r.round?.misses).toBe(1);
    expect(JSON.stringify(passSeekerView(r))).not.toContain(spot.id);
    expect(pickerView(r)).toBeNull();
  });
  it("garbage restores null", () => {
    for (const j of ["", "x", "{}", "[]", '{"v":1,"phase":"searching"}', "null"]) expect(restorePassAndPlay(j)).toBeNull();
  });
});
