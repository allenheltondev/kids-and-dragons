import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS, spotPlacement } from "./hiding-spots";
import { exitHideAndSeek, replayHideAndSeek, requestHint, resizeHideAndSeek, seekerView, startHideAndSeek, tapHideAndSeek } from "./hide-and-seek";

const setting = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/w.png" };
const friend = { id: "bun", name: "Bun", art: "/bun.png" };
const spots = HIDING_SETTINGS[0]!.spots;
const spot = spots[0]!;
const begin = (o = {}) => { const r = startHideAndSeek({ setting, friend, spot, ...o }); if (!r.ok) throw new Error("start"); return r.state; };

describe("hide and seek (#806)", () => {
  it("refuses missing inputs", () => {
    expect(startHideAndSeek({ friend, spot })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting, spot })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting, friend })).toEqual({ ok: false, reason: "missing-spot" });
  });
  it("a miss is gentle and the round continues", () => {
    const s = tapHideAndSeek(begin(), { x: 0.9, y: 0.1 });
    expect(s.phase).toBe("searching"); expect(s.misses).toBe(1); expect(s.feedback).not.toBe("");
  });
  it("hints narrow, then point, and cap at 2", () => {
    let s = begin();
    expect(JSON.stringify(seekerView(s))).not.toContain(spot.id);
    s = requestHint(s);
    const v1 = seekerView(s);
    expect(v1.hintArea).toBe(spot.area); expect(v1.revealedSpot).toBeNull();
    expect(JSON.stringify(v1)).not.toContain(spot.id); expect(JSON.stringify(v1)).not.toContain(spot.label);
    s = requestHint(s);
    expect(seekerView(s).revealedSpot?.id).toBe(spot.id);
    expect(requestHint(s)).toBe(s); expect(s.hintLevel).toBe(2);
  });
  it("a generous tap finds the friend, offers replay, then taps are no-ops", () => {
    const s = tapHideAndSeek(begin(), { x: spot.x + spot.tapRadius * 0.9, y: spot.y });
    expect(s.phase).toBe("found"); expect(s.canReplay).toBe(true);
    expect(seekerView(s).revealedSpot?.id).toBe(spot.id);
    expect(tapHideAndSeek(s, { x: 0, y: 0 })).toBe(s); expect(requestHint(s)).toBe(s);
  });
  it("replays with a new spot and exits", () => {
    const found = tapHideAndSeek(begin({ reducedMotion: true, soundOff: true }), spot);
    const again = replayHideAndSeek(found, { setting, friend, spot: spots[1]! });
    expect(again.phase).toBe("searching"); expect(again.spot.id).toBe(spots[1]!.id);
    expect(again.misses).toBe(0); expect(again.hintLevel).toBe(0); expect(again.soundOff).toBe(true);
    expect(replayHideAndSeek(again, { setting, friend, spot })).toBe(again);
    const out = exitHideAndSeek(again);
    expect(out.phase).toBe("exited"); expect(tapHideAndSeek(out, spots[1]!)).toBe(out);
  });
  it("resize keeps the spot and progress; tap target stays aligned", () => {
    let s = requestHint(tapHideAndSeek(begin(), { x: 0.9, y: 0.05 }));
    const r = resizeHideAndSeek(s, { width: 844, height: 390 });
    expect(r.spot).toEqual(s.spot); expect(r.misses).toBe(1); expect(r.hintLevel).toBe(1);
    const p = spotPlacement(r.spot, r.viewport!);
    expect(p.tap.left).toBeLessThanOrEqual(p.left + p.width); expect(p.tap.top).toBeLessThanOrEqual(p.top + p.height);
    expect(tapHideAndSeek(r, spot).phase).toBe("found");
  });
  it("is solvable with reduced motion and sound off, text feedback always present, inputs unmutated", () => {
    const before = JSON.stringify({ setting, friend, spot });
    let s = begin({ reducedMotion: true, soundOff: true });
    for (const st of [s, (s = tapHideAndSeek(s, { x: 1, y: 1 })), (s = requestHint(s)), (s = requestHint(s))]) expect(st.feedback.length).toBeGreaterThan(0);
    s = tapHideAndSeek(s, spot);
    expect(s.phase).toBe("found"); expect(s.feedback.length).toBeGreaterThan(0);
    expect(JSON.stringify({ setting, friend, spot })).toBe(before);
  });
});
