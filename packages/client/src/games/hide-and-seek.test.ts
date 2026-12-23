/**
 * Hide and Seek (#806): misses, both hints, success, replay, exit, resize,
 * and the spoiler rule that the view names no spot before hint 2 or a find.
 */

import { describe, expect, it } from "vitest";
import type { CatalogEntry, HidingSpot } from "./hiding-spots";
import {
  exitHideAndSeek,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  type HideAndSeekState,
} from "./hide-and-seek";

const setting: CatalogEntry = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/woods.webp" };
const friend: CatalogEntry = { id: "bun", name: "Bun", art: "/bun.webp" };
const spot: HidingSpot = {
  id: "woods-hollow-tree",
  label: "the hollow tree",
  x: 0.22,
  y: 0.58,
  occlusion: 0.55,
  tapRadius: 0.14,
  area: "on the left, by the trees",
};

function started(overrides: Partial<Parameters<typeof startHideAndSeek>[0]> = {}): HideAndSeekState {
  const result = startHideAndSeek({ setting, friend, spot, ...overrides });
  if (!result.ok) throw new Error(`start failed: ${result.reason}`);
  return result.state;
}

describe("hide and seek (#806)", () => {
  it("starts a round and reports missing setting, friend or spot", () => {
    const state = started();
    expect(state.phase).toBe("searching");
    expect(state.misses).toBe(0);
    expect(state.hintLevel).toBe(0);
    expect(state.feedback).toContain("Bun");
    expect(startHideAndSeek({ setting: null, friend, spot })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting, friend: null, spot })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting, friend, spot: null })).toEqual({ ok: false, reason: "missing-spot" });
  });

  it("a miss gives gentle feedback and the round continues", () => {
    const state = started();
    const missed = tapHideAndSeek(state, { x: 0.9, y: 0.9 });
    expect(missed.phase).toBe("searching");
    expect(missed.misses).toBe(1);
    expect(missed.feedback).not.toBe(state.feedback);
    // The round continues: another miss counts, a later hit still finds.
    const missedAgain = tapHideAndSeek(missed, { x: 0.05, y: 0.05 });
    expect(missedAgain.misses).toBe(2);
    const found = tapHideAndSeek(missedAgain, { x: spot.x, y: spot.y });
    expect(found.phase).toBe("found");
  });

  it("a hit within the generous tap radius reveals the friend and offers another round", () => {
    const state = started();
    // Just inside the tap radius counts as a hit (#805 generous tap).
    const grazed = tapHideAndSeek(state, { x: spot.x + spot.tapRadius * 0.9, y: spot.y });
    expect(grazed.phase).toBe("found");
    expect(grazed.feedback).toContain("Bun");
    const view = seekerView(grazed);
    expect(view.canReplay).toBe(true);
    expect(view.revealedSpot).toEqual({ id: spot.id, label: spot.label });
  });

  it("hint 1 narrows to the area only; hint 2 points to the hiding place; capped at 2", () => {
    let state = started();
    const view0 = seekerView(state);
    expect(view0.hintArea).toBeNull();
    expect(view0.revealedSpot).toBeNull();

    state = requestHint(state);
    expect(state.hintLevel).toBe(1);
    expect(state.feedback).toContain(spot.area);
    const view1 = seekerView(state);
    expect(view1.hintArea).toBe(spot.area);
    expect(view1.revealedSpot).toBeNull(); // still no spot id or label

    state = requestHint(state);
    expect(state.hintLevel).toBe(2);
    expect(state.feedback).toContain(spot.label);
    const view2 = seekerView(state);
    expect(view2.revealedSpot).toEqual({ id: spot.id, label: spot.label });

    // Capped: further requests change nothing.
    const capped = requestHint(state);
    expect(capped).toBe(state);
  });

  it("the view leaks no spot id or label before hint 2 or a find", () => {
    const state = started();
    const view = seekerView(state);
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain(spot.id);
    expect(serialized).not.toContain(spot.label);
  });

  it("taps after found or exited are no-ops", () => {
    const found = tapHideAndSeek(started(), { x: spot.x, y: spot.y });
    expect(tapHideAndSeek(found, { x: 0.5, y: 0.5 })).toBe(found);
    const exited = exitHideAndSeek(started());
    expect(exited.phase).toBe("exited");
    expect(tapHideAndSeek(exited, { x: spot.x, y: spot.y })).toBe(exited);
    expect(seekerView(exited).canReplay).toBe(false);
  });

  it("replay deals a fresh round", () => {
    const state = started();
    const played = tapHideAndSeek(state, { x: 0.9, y: 0.9 });
    expect(played.misses).toBe(1);
    const otherSpot: HidingSpot = { ...spot, id: "woods-fern-bank", label: "the fern bank", x: 0.82, y: 0.62 };
    const replayed = replayHideAndSeek(played, { setting, friend, spot: otherSpot });
    expect(replayed.phase).toBe("searching");
    expect(replayed.misses).toBe(0);
    expect(replayed.hintLevel).toBe(0);
    expect(replayed.spot.id).toBe("woods-fern-bank");
    expect(replayed.feedback).toContain("Bun");
  });

  it("resize and rotation preserve the spot and progress and keep tap targets aligned", () => {
    let state = started();
    state = tapHideAndSeek(state, { x: 0.9, y: 0.9 });
    state = requestHint(state);
    const portrait = resizeHideAndSeek(state, { width: 390, height: 844 });
    expect(portrait.spot.id).toBe(spot.id);
    expect(portrait.misses).toBe(1);
    expect(portrait.hintLevel).toBe(1);
    const landscape = resizeHideAndSeek(portrait, { width: 844, height: 390 });
    expect(landscape.spot.id).toBe(spot.id);
    expect(landscape.misses).toBe(1);
    expect(landscape.hintLevel).toBe(1);
    // The round is still solvable after rotation.
    const found = tapHideAndSeek(landscape, { x: spot.x, y: spot.y });
    expect(found.phase).toBe("found");
  });

  it("stays solvable with reduced motion and sound off", () => {
    const state = started({ reducedMotion: true, soundOff: true });
    expect(state.reducedMotion).toBe(true);
    expect(state.soundOff).toBe(true);
    expect(state.feedback.length).toBeGreaterThan(0); // text feedback always present
    // Hints are text; a miss is text; the find is text. No sound or motion needed.
    const hinted = requestHint(requestHint(state));
    expect(hinted.feedback).toContain(spot.label);
    const missed = tapHideAndSeek(hinted, { x: 0.9, y: 0.9 });
    expect(missed.feedback.length).toBeGreaterThan(0);
    const found = tapHideAndSeek(missed, { x: spot.x, y: spot.y });
    expect(found.phase).toBe("found");
    expect(found.feedback).toContain("Bun");
  });

  it("never mutates its inputs", () => {
    const state = started();
    const before = JSON.stringify(state);
    const settingBefore = JSON.stringify(setting);
    const friendBefore = JSON.stringify(friend);
    const spotBefore = JSON.stringify(spot);
    tapHideAndSeek(state, { x: 0.5, y: 0.5 });
    requestHint(state);
    resizeHideAndSeek(state, { width: 390, height: 844 });
    exitHideAndSeek(state);
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(setting)).toBe(settingBefore);
    expect(JSON.stringify(friend)).toBe(friendBefore);
    expect(JSON.stringify(spot)).toBe(spotBefore);
  });
});
