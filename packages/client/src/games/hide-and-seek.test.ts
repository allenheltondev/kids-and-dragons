/**
 * Hide and Seek (#806): misses, both hints, success, replay, exit, and
 * solvability with reduced motion and sound off. Pure: inputs unmutated.
 */

import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS } from "./hiding-spots";
import type { CatalogEntry, HidingSpot } from "./hiding-spots";
import {
  exitHideAndSeek,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
} from "./hide-and-seek";

const setting: CatalogEntry = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/w.png" };
const friend: CatalogEntry = { id: "bun", name: "Bun", art: "/bun.png" };
const spot: HidingSpot = HIDING_SETTINGS[0]!.spots[0]!; // "the hollow tree"

function started(overrides: Partial<Parameters<typeof startHideAndSeek>[0]> = {}) {
  const result = startHideAndSeek({ setting, friend, spot, ...overrides });
  if (!result.ok) throw new Error(`start failed: ${result.reason}`);
  return result.state;
}

describe("hide-and-seek (#806)", () => {
  it("starts a round and requires setting, friend and spot", () => {
    const s = started();
    expect(s.phase).toBe("searching");
    expect(s.misses).toBe(0);
    expect(s.hintLevel).toBe(0);
    expect(s.feedback).toContain("Bun");
    expect(startHideAndSeek({ setting: null, friend, spot })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting, friend: null, spot })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting, friend, spot: null })).toEqual({ ok: false, reason: "missing-spot" });
  });

  it("a miss gives gentle feedback and the round continues", () => {
    const s = started();
    const missed = tapHideAndSeek(s, { x: 0.99, y: 0.01 }); // far from the spot
    expect(missed.phase).toBe("searching");
    expect(missed.misses).toBe(1);
    expect(missed.feedback.length).toBeGreaterThan(0);
    // The original state is unmutated.
    expect(s.misses).toBe(0);
  });

  it("hint 1 narrows to the area, hint 2 points to the hiding place, capped at 2", () => {
    let s = started();
    expect(seekerView(s).hintArea).toBeNull();
    expect(seekerView(s).revealedSpot).toBeNull();

    s = requestHint(s);
    expect(s.hintLevel).toBe(1);
    expect(seekerView(s).hintArea).toBe(spot.area);
    expect(seekerView(s).revealedSpot).toBeNull(); // still spoiler-safe

    s = requestHint(s);
    expect(s.hintLevel).toBe(2);
    expect(seekerView(s).revealedSpot).toBe(spot.label);

    s = requestHint(s); // capped
    expect(s.hintLevel).toBe(2);
  });

  it("a hit reveals the whole friend and offers another round", () => {
    const s = started();
    const found = tapHideAndSeek(s, { x: spot.x, y: spot.y });
    expect(found.phase).toBe("found");
    expect(found.feedback).toContain("found");
    const view = seekerView(found);
    expect(view.canReplay).toBe(true);
    expect(view.revealedSpot).toBe(spot.label); // found reveals the spot
  });

  it("taps after found or exited are no-ops", () => {
    const s = started();
    const found = tapHideAndSeek(s, { x: spot.x, y: spot.y });
    expect(tapHideAndSeek(found, { x: 0.5, y: 0.5 })).toBe(found);
    const exited = exitHideAndSeek(s);
    expect(exited.phase).toBe("exited");
    expect(tapHideAndSeek(exited, { x: spot.x, y: spot.y })).toBe(exited);
  });

  it("replay deals a fresh round with the new setting, friend and spot", () => {
    const s = started();
    const found = tapHideAndSeek(s, { x: spot.x, y: spot.y });
    const otherSpot = HIDING_SETTINGS[0]!.spots[1]!;
    const replayed = replayHideAndSeek(found, { setting, friend, spot: otherSpot });
    expect(replayed.phase).toBe("searching");
    expect(replayed.misses).toBe(0);
    expect(replayed.hintLevel).toBe(0);
    expect(replayed.spot.id).toBe(otherSpot.id);
  });

  it("exit ends the round", () => {
    const s = started();
    const exited = exitHideAndSeek(s);
    expect(exited.phase).toBe("exited");
    expect(seekerView(exited).canReplay).toBe(false);
  });

  it("resize and rotation preserve spot and progress", () => {
    let s = started();
    s = tapHideAndSeek(s, { x: 0.99, y: 0.01 }); // one miss
    s = requestHint(s); // hint 1
    const rotated = resizeHideAndSeek(s, { width: 844, height: 390 });
    expect(rotated.spot.id).toBe(spot.id);
    expect(rotated.misses).toBe(1);
    expect(rotated.hintLevel).toBe(1);
    expect(rotated.viewport).toEqual({ width: 844, height: 390 });
  });

  it("seekerView contains no spot id or label before hint 2 or found", () => {
    let s = started();
    const before = JSON.stringify(seekerView(s));
    expect(before).not.toContain(spot.id);
    expect(before).not.toContain(spot.label);
    s = requestHint(s); // hint 1: area only
    const hint1 = JSON.stringify(seekerView(s));
    expect(hint1).not.toContain(spot.id);
    expect(hint1).not.toContain(spot.label);
    expect(hint1).toContain(spot.area);
  });

  it("the round remains solvable with reduced motion and sound off", () => {
    let s = started({ reducedMotion: true, soundOff: true });
    expect(s.reducedMotion).toBe(true);
    expect(s.soundOff).toBe(true);
    expect(s.feedback.length).toBeGreaterThan(0); // text feedback always present
    // A hit still works: no motion or sound needed.
    const found = tapHideAndSeek(s, { x: spot.x, y: spot.y });
    expect(found.phase).toBe("found");
    expect(found.feedback.length).toBeGreaterThan(0);
  });

  it("inputs are never mutated (pure)", () => {
    const s = started();
    const before = JSON.stringify(s);
    tapHideAndSeek(s, { x: 0.5, y: 0.5 });
    requestHint(s);
    exitHideAndSeek(s);
    resizeHideAndSeek(s, { width: 1, height: 1 });
    expect(JSON.stringify(s)).toBe(before);
  });
});
