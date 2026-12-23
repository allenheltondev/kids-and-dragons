import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS } from "./hiding-spots";
import {
  confirmHandoff, createPassAndPlay, passBack, passExit, passHint, passSeekerView, passTap, pickFriend, pickSpot,
  pickerView, previewPick, restorePassAndPlay, seekerReady, serializePassAndPlay, swapRoles,
} from "./pass-and-play";
const spots = HIDING_SETTINGS[0]!.spots, spot = spots[1]!;
const fresh = () => createPassAndPlay({ setting: { id: "biome.enchanted_woods", name: "Woods", art: "/w.png" },
  friends: [{ id: "bun", name: "Bun", art: null }, { id: "fox", name: "Fox", art: null }], spots, pickerName: "Ana", seekerName: "Ben" });
const picked = () => pickSpot(pickFriend(fresh(), "bun"), spot.id);
const searching = () => seekerReady(confirmHandoff(previewPick(picked())));
describe("pass and play (#807)", () => {
  it("ignores invalid picks and needs both choices to preview", () => {
    let s = pickFriend(fresh(), "nope"); s = pickSpot(s, "nope");
    expect(s.chosenFriendId).toBeNull(); expect(previewPick(pickFriend(s, "bun")).phase).toBe("picker");
    expect(previewPick(picked()).phase).toBe("preview");
  });
  it("handoff cover is neutral and names the seeker", () => {
    const h = confirmHandoff(previewPick(picked()));
    expect(h.phase).toBe("handoff");
    const v = passSeekerView(h);
    expect(v.message).toContain("Ben"); expect(JSON.stringify(v)).not.toContain(spot.id);
    expect(JSON.stringify(v)).not.toContain(spot.label);
    expect(pickerView(h).chosenSpotId).toBeNull();
  });
  it("searching reuses solo search and hints, found offers swap", () => {
    let s = searching(); expect(s.phase).toBe("searching");
    expect(JSON.stringify(passSeekerView(s))).not.toContain(spot.id);
    s = passTap(s, { x: 0.99, y: 0.01 }); expect(s.round!.misses).toBe(1);
    s = passHint(s); expect(passSeekerView(s).revealedSpot).toBeNull();
    s = passHint(s); expect(passSeekerView(s).revealedSpot?.id).toBe(spot.id);
    s = passTap(s, { x: spot.x, y: spot.y }); expect(s.phase).toBe("found");
    expect(passSeekerView(s).canSwapRoles).toBe(true);
    const w = swapRoles(s);
    expect(w).toMatchObject({ phase: "picker", pickerName: "Ben", seekerName: "Ana", chosenSpotId: null, chosenFriendId: null, round: null });
  });
  it("back goes preview/handoff to picker, searching to cover", () => {
    expect(passBack(previewPick(picked())).phase).toBe("picker");
    expect(passBack(confirmHandoff(previewPick(picked()))).phase).toBe("picker");
    const b = passBack(searching()); expect(b.phase).toBe("handoff"); expect(pickerView(b).chosenSpotId).toBeNull();
    expect(seekerReady(b).phase).toBe("searching");
  });
  it("pre-search serialization holds no answer and restores exited", () => {
    for (const s of [picked(), previewPick(picked()), confirmHandoff(previewPick(picked()))]) {
      const j = serializePassAndPlay(s); expect(j).not.toContain(spot.id);
      const r = restorePassAndPlay(j)!; expect(r.phase).toBe("exited");
      expect(r.chosenSpotId).toBeNull(); expect(r.chosenFriendId).toBeNull();
      expect(pickerView(r).chosenSpotId).toBeNull();
    }
  });
  it("reload during searching keeps the search spoiler-safe; exit clears", () => {
    let s = passTap(searching(), { x: 0.99, y: 0.01 });
    const r = restorePassAndPlay(serializePassAndPlay(s))!;
    expect(r.phase).toBe("searching"); expect(r.round!.misses).toBe(1);
    expect(JSON.stringify(passSeekerView(r))).not.toContain(spot.id);
    const e = passExit(s); expect(e).toMatchObject({ phase: "exited", chosenSpotId: null, round: null });
    expect(restorePassAndPlay(serializePassAndPlay(e))!.phase).toBe("exited");
  });
  it("garbage restore returns null", () => {
    for (const g of ["", "x", "[]", "{}", '{"v":1,"phase":"searching","pickerName":"a","seekerName":"b"}']) expect(restorePassAndPlay(g)).toBeNull();
  });
});
