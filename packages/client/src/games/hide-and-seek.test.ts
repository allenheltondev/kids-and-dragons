import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS } from "./hiding-spots";
import { exitHideAndSeek, replayHideAndSeek, requestHint, resizeHideAndSeek, seekerView, startHideAndSeek, tapHideAndSeek } from "./hide-and-seek";

const setting = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/w.png" };
const friend = { id: "bun", name: "Bun", art: "/bun.png" };
const [s0, s1] = HIDING_SETTINGS[0]!.spots;
const begin = () => { const r = startHideAndSeek({ setting, friend, spot: s0!, reducedMotion: true, soundOff: true }); if (!r.ok) throw new Error(); return r.state; };

describe("hide and seek (#806)", () => {
  it("refuses missing inputs", () => {
    expect(startHideAndSeek({ friend, spot: s0 })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting, spot: s0 })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting, friend })).toEqual({ ok: false, reason: "missing-spot" });
  });
  it("misses are gentle and the round continues, without leaking the spot", () => {
    let s = begin(); const before = JSON.stringify(s);
    s = tapHideAndSeek(s, { x: 0.95, y: 0.05 }); s = tapHideAndSeek(s, { x: 0.95, y: 0.05 });
    expect(s.phase).toBe("searching"); expect(s.misses).toBe(2); expect(s.feedback.length).toBeGreaterThan(0);
    expect(JSON.stringify(seekerView(s))).not.toContain(s0!.id);
    expect(JSON.stringify(seekerView(s))).not.toContain(s0!.label);
    expect(JSON.stringify(begin())).toBe(before);
  });
  it("hint 1 narrows to the area, hint 2 names the place, capped at 2", () => {
    let s = requestHint(begin());
    let v = seekerView(s);
    expect(v.hintLevel).toBe(1); expect(v.hintArea).toBe(s0!.area); expect(v.revealedSpot).toBeNull();
    expect(JSON.stringify(v)).not.toContain(s0!.label);
    s = requestHint(s); v = seekerView(s);
    expect(v.hintLevel).toBe(2); expect(v.revealedSpot?.id).toBe(s0!.id); expect(s.feedback).toContain(s0!.label);
    expect(requestHint(s).hintLevel).toBe(2);
  });
  it("a hit reveals the friend and offers replay; later taps are no-ops", () => {
    let s = tapHideAndSeek(begin(), { x: s0!.x, y: s0!.y });
    expect(s.phase).toBe("found"); expect(seekerView(s).canReplay).toBe(true); expect(seekerView(s).revealedSpot?.id).toBe(s0!.id);
    expect(tapHideAndSeek(s, { x: 0, y: 0 })).toBe(s); expect(requestHint(s)).toBe(s);
  });
  it("replay starts fresh with a new spot", () => {
    const found = tapHideAndSeek(requestHint(begin()), { x: s0!.x, y: s0!.y });
    const s = replayHideAndSeek(found, { setting, friend, spot: s1! });
    expect(s.phase).toBe("searching"); expect(s.misses).toBe(0); expect(s.hintLevel).toBe(0); expect(s.spot.id).toBe(s1!.id);
    expect(replayHideAndSeek(begin(), { setting, friend, spot: s1! }).spot.id).toBe(s0!.id);
  });
  it("exit ends the round; taps do nothing", () => {
    const s = exitHideAndSeek(begin());
    expect(s.phase).toBe("exited"); expect(tapHideAndSeek(s, { x: s0!.x, y: s0!.y })).toBe(s);
  });
  it("rotation keeps spot and progress and re-aligns the tap target", () => {
    let s = requestHint(tapHideAndSeek(begin(), { x: 0.95, y: 0.05 }));
    const a = resizeHideAndSeek(s, { width: 390, height: 844 }), b = resizeHideAndSeek(a, { width: 844, height: 390 });
    for (const r of [a, b]) { expect(r.spot).toBe(s.spot); expect(r.misses).toBe(1); expect(r.hintLevel).toBe(1); }
    expect(a.tapTarget).not.toEqual(b.tapTarget);
    expect(tapHideAndSeek(b, { x: s0!.x, y: s0!.y }).phase).toBe("found");
    expect(resizeHideAndSeek(s, { width: 0, height: 0 })).toBe(s);
  });
  it("is solvable with reduced motion and sound off via text alone", () => {
    let s = begin(); expect(s.reducedMotion && s.soundOff).toBe(true);
    s = requestHint(requestHint(s)); expect(s.feedback).toContain(s0!.label);
    expect(tapHideAndSeek(s, { x: s0!.x, y: s0!.y }).phase).toBe("found");
  });
});
