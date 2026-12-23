import { describe, expect, it } from "vitest";
import { exitHideAndSeek, replayHideAndSeek, requestHint, resizeHideAndSeek, seekerView, startHideAndSeek, tapHideAndSeek } from "./hide-and-seek";
import { HIDING_SETTINGS } from "./hiding-spots";

const setting = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/w.webp" };
const friend = { id: "bun", name: "Bun", art: "/bun.png" };
const spots = HIDING_SETTINGS[0]!.spots;
const begin = (extra = {}) => { const r = startHideAndSeek({ setting, friend, spot: spots[0]!, ...extra }); if (!r.ok) throw new Error(); return r.state; };

describe("hide and seek (#806)", () => {
  it("refuses missing inputs", () => {
    expect(startHideAndSeek({ friend, spot: spots[0]! })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting, spot: spots[0]! })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting, friend })).toEqual({ ok: false, reason: "missing-spot" });
  });
  it("a miss is gentle and the round continues", () => {
    let s = begin();
    s = tapHideAndSeek(s, { x: 0.9, y: 0.1 });
    expect(s.phase).toBe("searching"); expect(s.misses).toBe(1);
    expect(s.feedback).toMatch(/keep looking/i);
    expect(s.feedback.length).toBeGreaterThan(0);
  });
  it("hints narrow, then point, capped at 2, without leaking early", () => {
    let s = begin();
    expect(JSON.stringify(seekerView(s))).not.toContain(spots[0]!.id);
    s = requestHint(s);
    let v = seekerView(s);
    expect(v.hintLevel).toBe(1); expect(v.hintArea).toBe(spots[0]!.area); expect(v.revealedSpot).toBeNull();
    expect(JSON.stringify(v)).not.toContain(spots[0]!.label);
    s = requestHint(s); v = seekerView(s);
    expect(v.hintLevel).toBe(2); expect(v.revealedSpot?.label).toBe(spots[0]!.label);
    expect(requestHint(s).hintLevel).toBe(2);
    expect(JSON.stringify(v)).not.toContain(spots[0]!.id);
  });
  it("success reveals the friend, offers replay, then taps are no-ops", () => {
    const s = tapHideAndSeek(begin(), { x: spots[0]!.x, y: spots[0]!.y });
    expect(s.phase).toBe("found"); expect(seekerView(s).canReplay).toBe(true);
    expect(seekerView(s).revealedSpot).not.toBeNull();
    expect(tapHideAndSeek(s, { x: 0, y: 0 })).toBe(s);
    expect(requestHint(s)).toBe(s);
  });
  it("replay starts fresh, keeping accessibility and viewport", () => {
    let s = resizeHideAndSeek(begin({ reducedMotion: true, soundOff: true }), { width: 390, height: 844 });
    s = tapHideAndSeek(requestHint(s), spots[0]!);
    const r = replayHideAndSeek(s, { setting, friend, spot: spots[1]! });
    if (!r.ok) throw new Error();
    expect(r.state).toMatchObject({ phase: "searching", misses: 0, hintLevel: 0, reducedMotion: true, soundOff: true });
    expect(r.state.spot.id).toBe(spots[1]!.id); expect(r.state.placement).not.toBeNull();
    expect(replayHideAndSeek(s, { setting, friend })).toEqual({ ok: false, reason: "missing-spot" });
  });
  it("exit ends the round; later taps do nothing", () => {
    const s = exitHideAndSeek(begin());
    expect(s.phase).toBe("exited");
    expect(tapHideAndSeek(s, spots[0]!)).toBe(s);
    expect(requestHint(s)).toBe(s);
  });
  it("rotation keeps spot and progress and keeps the tap box on the figure", () => {
    let s = requestHint(tapHideAndSeek(begin(), { x: 0.9, y: 0.1 }));
    const p = resizeHideAndSeek(s, { width: 390, height: 844 });
    const l = resizeHideAndSeek(p, { width: 844, height: 390 });
    expect(l.spot).toEqual(s.spot); expect(l.misses).toBe(1); expect(l.hintLevel).toBe(1);
    expect(l.placement).not.toEqual(p.placement);
    const t = l.placement!.tap, f = l.placement!;
    expect(t.left).toBeLessThanOrEqual(f.left + f.width); expect(t.left + t.width).toBeGreaterThanOrEqual(f.left);
  });
  it("solvable with reduced motion and sound off: feedback is text at every step", () => {
    let s = begin({ reducedMotion: true, soundOff: true });
    for (const step of [(x: typeof s) => tapHideAndSeek(x, { x: 0.9, y: 0.1 }), requestHint, requestHint, (x: typeof s) => tapHideAndSeek(x, spots[0]!)]) {
      s = step(s); expect(s.feedback.length).toBeGreaterThan(0);
    }
    expect(s.phase).toBe("found");
  });
  it("does not mutate inputs", () => {
    const input = { setting, friend, spot: spots[0]! };
    const snap = JSON.stringify(input);
    const r = startHideAndSeek(input); if (!r.ok) throw new Error();
    tapHideAndSeek(r.state, { x: 0, y: 0 });
    expect(JSON.stringify(input)).toBe(snap);
  });
});
