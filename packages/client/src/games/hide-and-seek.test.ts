/**
 * Hide and Seek (#806): misses, both hints, success, replay and exit, with the
 * spoiler rule that the spot's id and label stay hidden until hint 2 or a hit.
 * The round stays solvable with reduced motion and sound off: text feedback is
 * always present. Rotation preserves the hiding place and keeps tap targets
 * aligned, because the spot lives in painting coordinates and the viewport
 * separately.
 */

import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS, spotPlacement, type HidingSpot } from "./hiding-spots";
import {
  exitHideAndSeek,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  type HideAndSeekState,
  type SeekEntry,
} from "./hide-and-seek";

const setting: SeekEntry = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/woods.webp" };
const friend: SeekEntry = { id: "fern", name: "Fern", art: "/fern.webp" };
const spot: HidingSpot = HIDING_SETTINGS[0]!.spots[0]!; // the hollow tree, area "on the left, by the trees"

function started(overrides: Partial<Parameters<typeof startHideAndSeek>[0]> = {}): HideAndSeekState {
  const result = startHideAndSeek({ setting, friend, spot, ...overrides });
  if (!result.ok) throw new Error(`start failed: ${result.reason}`);
  return result.state;
}

/** A tap far from the spot: a miss. */
const miss = { x: 0.95, y: 0.05 };
/** A tap right on the spot: a hit. */
const hit = { x: spot.x, y: spot.y };

describe("startHideAndSeek (#806)", () => {
  it("starts a searching round with text feedback and no spot leak", () => {
    const state = started();
    expect(state.phase).toBe("searching");
    expect(state.misses).toBe(0);
    expect(state.hintLevel).toBe(0);
    expect(state.feedback).toBe("Can you find Fern hiding in Enchanted Woods?");
    expect(state.feedback).not.toContain(spot.label);
    expect(state.feedback).not.toContain(spot.area);
    const view = seekerView(state);
    expect(view.hintArea).toBeNull();
    expect(view.revealedSpot).toBeNull();
    expect(view.canReplay).toBe(false);
    expect(JSON.stringify(view)).not.toContain(spot.id);
    expect(JSON.stringify(view)).not.toContain(spot.label);
  });

  it("reports a missing setting, friend or spot instead of guessing", () => {
    expect(startHideAndSeek({ setting: null, friend, spot })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting, friend: undefined, spot })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting, friend, spot: null })).toEqual({ ok: false, reason: "missing-spot" });
  });

  it("carries reduced motion and sound off without changing the round", () => {
    const state = started({ reducedMotion: true, soundOff: true });
    expect(state.reducedMotion).toBe(true);
    expect(state.soundOff).toBe(true);
    expect(state.phase).toBe("searching");
    expect(state.feedback.length).toBeGreaterThan(0);
  });
});

describe("tapHideAndSeek (#806)", () => {
  it("a miss gives gentle feedback and the round continues", () => {
    let state = started();
    state = tapHideAndSeek(state, miss);
    expect(state.phase).toBe("searching");
    expect(state.misses).toBe(1);
    expect(state.feedback).toBe("Not there yet. Keep looking!");
    state = tapHideAndSeek(state, miss);
    expect(state.misses).toBe(2);
    expect(state.feedback).toBe("Almost! Try somewhere else in the painting.");
    state = tapHideAndSeek(state, miss);
    expect(state.misses).toBe(3);
    expect(state.feedback).toContain("hint");
    // The round is still searching and the spot stays hidden.
    expect(state.phase).toBe("searching");
    expect(seekerView(state).revealedSpot).toBeNull();
  });

  it("a hit on the authored spot reveals the whole friend and offers another round", () => {
    const state = tapHideAndSeek(started(), hit);
    expect(state.phase).toBe("found");
    expect(state.feedback).toBe("You found Fern hiding the hollow tree!");
    const view = seekerView(state);
    expect(view.canReplay).toBe(true);
    expect(view.revealedSpot).toBe("the hollow tree");
    expect(view.friend).toEqual(friend);
  });

  it("a tap anywhere within the generous radius is a hit, not only the exact point", () => {
    const near = { x: spot.x + spot.tapRadius * 0.9, y: spot.y };
    expect(tapHideAndSeek(started(), near).phase).toBe("found");
  });

  it("taps after found or exited are no-ops", () => {
    const found = tapHideAndSeek(started(), hit);
    expect(tapHideAndSeek(found, miss)).toBe(found);
    const exited = exitHideAndSeek(started());
    expect(tapHideAndSeek(exited, hit)).toBe(exited);
  });

  it("never mutates the input state", () => {
    const state = started();
    const before = JSON.stringify(state);
    tapHideAndSeek(state, miss);
    tapHideAndSeek(state, hit);
    requestHint(state);
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe("requestHint (#806)", () => {
  it("hint 1 narrows to the area only, hint 2 points to the hiding place, capped at 2", () => {
    let state = started();
    state = requestHint(state);
    expect(state.hintLevel).toBe(1);
    expect(state.feedback).toBe(`Look ${spot.area}.`);
    let view = seekerView(state);
    expect(view.hintArea).toBe(spot.area);
    expect(view.revealedSpot).toBeNull();
    expect(JSON.stringify(view)).not.toContain(spot.label);

    state = requestHint(state);
    expect(state.hintLevel).toBe(2);
    expect(state.feedback).toBe(`It's ${spot.label}!`);
    view = seekerView(state);
    expect(view.hintArea).toBe(spot.area);
    expect(view.revealedSpot).toBe(spot.label);

    // Capped: a third request changes nothing.
    const capped = requestHint(state);
    expect(capped).toBe(state);
    expect(capped.hintLevel).toBe(2);
  });

  it("no hint after found or exited", () => {
    const found = tapHideAndSeek(started(), hit);
    expect(requestHint(found)).toBe(found);
    const exited = exitHideAndSeek(started());
    expect(requestHint(exited)).toBe(exited);
  });
});

describe("replayHideAndSeek (#806)", () => {
  it("offers another round with a new spot, preserving reduced motion, sound off and viewport", () => {
    const other = HIDING_SETTINGS[0]!.spots[1]!;
    let state = started({ reducedMotion: true, soundOff: true });
    state = resizeHideAndSeek(state, { width: 390, height: 844 });
    state = tapHideAndSeek(state, hit); // found
    const result = replayHideAndSeek(state, { setting, friend, spot: other });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.phase).toBe("searching");
    expect(result.state.spot.id).toBe(other.id);
    expect(result.state.misses).toBe(0);
    expect(result.state.hintLevel).toBe(0);
    expect(result.state.reducedMotion).toBe(true);
    expect(result.state.soundOff).toBe(true);
    expect(result.state.viewport).toEqual({ width: 390, height: 844 });
    expect(seekerView(result.state).canReplay).toBe(false);
  });

  it("reports a missing spot instead of guessing", () => {
    const result = replayHideAndSeek(started(), { setting, friend, spot: null as unknown as HidingSpot });
    expect(result).toEqual({ ok: false, reason: "missing-spot" });
  });
});

describe("exitHideAndSeek (#806)", () => {
  it("leaves the round; further taps and hints are no-ops", () => {
    const state = exitHideAndSeek(started());
    expect(state.phase).toBe("exited");
    expect(state.feedback).toContain("Thanks for playing");
    expect(tapHideAndSeek(state, hit)).toBe(state);
    expect(requestHint(state)).toBe(state);
    expect(exitHideAndSeek(state)).toBe(state);
    expect(seekerView(state).canReplay).toBe(false);
  });
});

describe("resizeHideAndSeek (#806)", () => {
  it("rotation preserves the hiding place and progress, keeping tap targets aligned", () => {
    // A spot near the middle of the painting, visible in both orientations.
    const centerSpot = HIDING_SETTINGS[0]!.spots[1]!; // the mushroom ring
    const centerHit = { x: centerSpot.x, y: centerSpot.y };
    let state = startHideAndSeek({ setting, friend, spot: centerSpot });
    if (!state.ok) throw new Error("start failed");
    let current = state.state;
    current = tapHideAndSeek(current, miss);
    current = requestHint(current);
    const portrait = resizeHideAndSeek(current, { width: 390, height: 844 });
    expect(portrait.spot).toEqual(centerSpot);
    expect(portrait.misses).toBe(1);
    expect(portrait.hintLevel).toBe(1);
    expect(portrait.phase).toBe("searching");

    const landscape = resizeHideAndSeek(portrait, { width: 844, height: 390 });
    expect(landscape.spot).toEqual(centerSpot);
    expect(landscape.misses).toBe(1);
    expect(landscape.hintLevel).toBe(1);

    // Tap targets stay aligned with the painting in both orientations: the same
    // painting-relative tap still lands on the spot after rotation.
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const placed = spotPlacement(landscape.spot, viewport);
      expect(placed.visible).toBe(true);
      expect(placed.tap.left).toBeGreaterThanOrEqual(0);
      expect(placed.tap.left + placed.tap.width).toBeLessThanOrEqual(1.001);
      expect(placed.tap.top).toBeGreaterThanOrEqual(0);
      expect(placed.tap.top + placed.tap.height).toBeLessThanOrEqual(1.001);
    }
    // The round is still winnable after rotation.
    expect(tapHideAndSeek(landscape, centerHit).phase).toBe("found");
  });
});

describe("seekerView spoiler rule (#806)", () => {
  it("contains no spot id or label before hint 2 or a hit, in any phase", () => {
    const searching = started();
    for (const state of [
      searching,
      tapHideAndSeek(searching, miss),
      requestHint(searching),
      exitHideAndSeek(searching),
    ]) {
      const view = seekerView(state);
      const json = JSON.stringify(view);
      expect(json).not.toContain(spot.id);
      expect(json).not.toContain(spot.label);
      expect(view).not.toHaveProperty("spot");
    }
    // After hint 2 the label may show.
    const hinted = requestHint(requestHint(searching));
    expect(seekerView(hinted).revealedSpot).toBe(spot.label);
    // After a hit the label shows too.
    expect(seekerView(tapHideAndSeek(searching, hit)).revealedSpot).toBe(spot.label);
  });
});

describe("solvable with reduced motion and sound off (#806)", () => {
  it("the round can be won by tapping, with hints available, and text feedback throughout", () => {
    let state = started({ reducedMotion: true, soundOff: true });
    // Feedback is always present text, never only motion or sound.
    const feedbackAt = (s: HideAndSeekState): string => {
      expect(typeof s.feedback).toBe("string");
      expect(s.feedback.length).toBeGreaterThan(0);
      return s.feedback;
    };
    feedbackAt(state);
    state = tapHideAndSeek(state, miss);
    feedbackAt(state);
    state = requestHint(state);
    feedbackAt(state);
    expect(seekerView(state).hintArea).toBe(spot.area);
    state = requestHint(state);
    feedbackAt(state);
    expect(seekerView(state).revealedSpot).toBe(spot.label);
    state = tapHideAndSeek(state, hit);
    feedbackAt(state);
    expect(state.phase).toBe("found");
    expect(seekerView(state).canReplay).toBe(true);
  });
});
