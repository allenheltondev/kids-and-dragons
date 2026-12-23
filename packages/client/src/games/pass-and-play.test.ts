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
const picked = () => previewPick(pickSpot(pickFriend(fresh(), "bun"), spot.id));
const searching = () => seekerReady(confirmHandoff(picked()));
describe("pass and play (#807)", () => {
  it("ignores invalid picks; preview needs both", () => {
    let s = pickFriend(fresh(), "nope"); s = pickSpot(s, "nope");
    expect(s.chosenFriendId).toBeNull(); expect(previewPick(pickFriend(s, "bun")).phase).toBe("picker");
    expect(pickerView(picked())).toMatchObject({ chosenFriendId: "bun", chosenSpotId: spot.id });
  });
  it("handoff cover names seeker and leaks nothing", () => {
    const s = confirmHandoff(picked());
    expect(s.phase).toBe("handoff");
    const v = JSON.stringify(passSeekerView(s));
    expect(v).toContain("Ben"); expect(v).not.toContain(spot.id); expect(v).not.toContain(spot.label);
    expect(pickerView(s).chosenSpotId).toBeNull();
  });
  it("searching reuses solo search and hints; view hides spot until hint 2", () => {
    let s = searching(); expect(s.phase).toBe("searching");
    let v = JSON.stringify(passSeekerView(s)); expect(v).not.toContain(spot.id); expect(v).not.toContain(String(spot.x));
    s = passTap(s, { x: 0.99, y: 0.05 }); expect(s.round!.misses).toBe(1);
    s = passHint(s); expect(passSeekerView(s).revealedSpot).toBeNull();
    s = passHint(s); expect(passSeekerView(s).revealedSpot?.id).toBe(spot.id);
    s = passTap(s, { x: spot.x, y: spot.y });
    expect(s.phase).toBe("found"); expect(passSeekerView(s).canSwapRoles).toBe(true);
  });
  it("back goes to the cover, never the picker, from searching", () => {
    expect(passBack(picked()).phase).toBe("picker");
    expect(passBack(confirmHandoff(picked())).phase).toBe("picker");
    const b = passBack(searching()); expect(b.phase).toBe("handoff");
    expect(seekerReady(b).phase).toBe("searching");
    expect(passBack(b).phase).toBe("exited");
  });
  it("swap exchanges roles and clears the answer", () => {
    const f = passTap(searching(), { x: spot.x, y: spot.y });
    const s = swapRoles(f);
    expect(s).toMatchObject({ phase: "picker", pickerName: "Ben", seekerName: "Ana", chosenSpotId: null, chosenFriendId: null, round: null });
    expect(swapRoles(searching()).phase).toBe("searching");
  });
  it("reload before searching restores exited with no answer", () => {
    for (const s of [picked(), confirmHandoff(picked()), passExit(picked())]) {
      const json = serializePassAndPlay(s);
      expect(json).not.toContain(spot.id);
      const r = restorePassAndPlay(json)!;
      expect(r).toMatchObject({ phase: "exited", chosenSpotId: null, chosenFriendId: null, round: null });
      expect(pickerView(r).chosenSpotId).toBeNull();
    }
  });
  it("reload during searching keeps the search spoiler-safe", () => {
    let s = passTap(searching(), { x: 0.99, y: 0.05 });
    const r = restorePassAndPlay(serializePassAndPlay(s))!;
    expect(r.phase).toBe("searching"); expect(r.round!.misses).toBe(1);
    expect(JSON.stringify(passSeekerView(r))).not.toContain(spot.id);
    expect(pickerView(r).chosenSpotId).toBeNull();
    expect(passTap(r, { x: spot.x, y: spot.y }).phase).toBe("found");
  });
  it("garbage restores to null", () => {
    for (const g of ["", "{", "null", "[]", '{"v":1}', '{"v":1,"pickerName":"a","seekerName":"b","phase":"searching"}'])
      expect(restorePassAndPlay(g)).toBeNull();
  });
});
