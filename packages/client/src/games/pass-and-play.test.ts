import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS } from "./hiding-spots";
import { confirmHandoff, createPassAndPlay, passSeekerView, pickFriend, pickSpot, previewPick, restorePassAndPlay, seekerReady, serializePassAndPlay } from "./pass-and-play";
const setting = { id: "biome.enchanted_woods", name: "Woods", art: "/w.png" };
const friends = [{ id: "bun", name: "Bun", art: "/bun.png" }];
describe("pass and play (#807)", () => {
  it("handoff view and pre-ready serialization hide the answer", () => {
    let s = createPassAndPlay({ setting, friends, spots: HIDING_SETTINGS[0]!.spots });
    s = pickSpot(pickFriend(s, "bun"), "woods-hollow-tree");
    s = confirmHandoff(previewPick(s));
    expect(JSON.stringify(passSeekerView(s))).not.toContain("woods-hollow-tree");
    expect(serializePassAndPlay(s)).not.toContain("woods-hollow-tree");
    expect(restorePassAndPlay(serializePassAndPlay(s))?.phase).toBe("exited");
    expect(seekerReady(s).phase).toBe("searching");
  });
});
