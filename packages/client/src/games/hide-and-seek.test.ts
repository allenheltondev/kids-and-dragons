import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS, type CatalogEntry, type HidingSpot } from "./hiding-spots";
import {
  boxToViewport,
  exitHideAndSeek,
  paintingFor,
  paintingFrame,
  paintingToViewport,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  spotLayout,
  startHideAndSeek,
  tapHideAndSeek,
  viewportToPainting,
  type HideAndSeekState,
} from "./hide-and-seek";

/** Deep-frozen fixtures: any mutation of an input throws (modules are strict). */
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === "object") for (const v of Object.values(value)) deepFreeze(v);
  return Object.freeze(value);
};

const setting: CatalogEntry = deepFreeze({ id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/w.png" });
const friend: CatalogEntry = deepFreeze({ id: "bun", name: "Bun", art: "/bun.png" });
const woods = HIDING_SETTINGS.find((s) => s.settingId === "biome.enchanted_woods")!;
const spot: HidingSpot = woods.spots[0]!; // the hollow tree, on the left
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

function begin(overrides: Partial<Parameters<typeof startHideAndSeek>[0]> = {}): HideAndSeekState {
  const r = startHideAndSeek({ setting, friend, spot, ...overrides });
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

/** A tap well away from every authored spot in the woods. */
const MISS = { x: 0.97, y: 0.02 };
/** The spot's centre, and a generous tap just inside its radius. */
const ON = { x: spot.x, y: spot.y };

describe("Hide and Seek round (#806)", () => {
  describe("starting", () => {
    it("names each missing input and never starts without it", () => {
      expect(startHideAndSeek({ friend, spot })).toEqual({ ok: false, reason: "missing-setting" });
      expect(startHideAndSeek({ setting, spot })).toEqual({ ok: false, reason: "missing-friend" });
      expect(startHideAndSeek({ setting, friend })).toEqual({ ok: false, reason: "missing-spot" });
      expect(startHideAndSeek({})).toEqual({ ok: false, reason: "missing-setting" });
    });

    it("starts searching with zero misses, no hints and a feedback line", () => {
      const state = begin();
      expect(state.phase).toBe("searching");
      expect(state.misses).toBe(0);
      expect(state.hintLevel).toBe(0);
      expect(state.feedback.length).toBeGreaterThan(0);
      expect(state.feedback).toContain("Bun");
      expect(state.reducedMotion).toBe(false);
      expect(state.soundOff).toBe(false);
    });

    it("copies its inputs rather than holding them", () => {
      const state = begin();
      expect(state.spot).not.toBe(spot);
      expect(state.friend).not.toBe(friend);
      expect(state.setting).not.toBe(setting);
    });
  });

  describe("misses", () => {
    it("gives gentle feedback and the round goes on", () => {
      const first = tapHideAndSeek(begin(), MISS);
      expect(first.phase).toBe("searching");
      expect(first.misses).toBe(1);
      expect(first.feedback).not.toMatch(/found|hiding/i);
      const second = tapHideAndSeek(first, MISS);
      expect(second.misses).toBe(2);
      expect(second.feedback.length).toBeGreaterThan(0);
    });

    it("a tap just outside the generous radius is still a miss", () => {
      const outside = { x: spot.x + spot.tapRadius + 0.05, y: spot.y };
      expect(tapHideAndSeek(begin(), outside).phase).toBe("searching");
    });

    it("counts a non-numeric tap as a miss rather than a find", () => {
      const state = begin();
      const next = tapHideAndSeek(state, { x: Number.NaN, y: 0.5 });
      expect(next.phase).toBe("searching");
      expect(next.misses).toBe(1);
    });
  });

  describe("hints", () => {
    it("hint 1 narrows to the spot's area only: no id or label", () => {
      const state = requestHint(begin());
      const view = seekerView(state);
      expect(view.hintLevel).toBe(1);
      expect(view.hintArea).not.toBeNull();
      expect(view.revealedSpot).toBeNull();
      expect(view.feedback).toContain(spot.area);
      expect(view.feedback).not.toContain(spot.label);
      expect(JSON.stringify(view)).not.toContain(spot.id);
    });

    it("the narrowed area holds the spot", () => {
      const area = seekerView(requestHint(begin())).hintArea!;
      expect(spot.x).toBeGreaterThanOrEqual(area.left);
      expect(spot.x).toBeLessThanOrEqual(area.left + area.width);
      expect(spot.y).toBeGreaterThanOrEqual(area.top);
      expect(spot.y).toBeLessThanOrEqual(area.top + area.height);
    });

    it("hint 2 points at the hiding place", () => {
      const view = seekerView(requestHint(requestHint(begin())));
      expect(view.hintLevel).toBe(2);
      expect(view.revealedSpot).toEqual({ id: spot.id, label: spot.label, x: spot.x, y: spot.y });
      expect(view.feedback).toContain(spot.label);
      expect(view.phase).toBe("searching");
    });

    it("is capped at two: a third request changes nothing", () => {
      const twice = requestHint(requestHint(begin()));
      expect(requestHint(twice)).toBe(twice);
    });

    it("an unhinted, unfound view carries no spot id or label", () => {
      const view = JSON.stringify(seekerView(begin()));
      expect(view).not.toContain(spot.id);
      expect(view).not.toContain(spot.label);
    });
  });

  describe("success", () => {
    it("a tap on the hiding place finds the friend, reveals the spot and offers another round", () => {
      const found = tapHideAndSeek(begin(), ON);
      expect(found.phase).toBe("found");
      const view = seekerView(found);
      expect(view.canReplay).toBe(true);
      expect(view.revealedSpot?.id).toBe(spot.id);
      expect(view.feedback).toContain("Bun");
      expect(view.feedback).toContain(spot.label);
    });

    it("the generous tap counts: just inside the radius is a find", () => {
      const inside = { x: spot.x + spot.tapRadius * 0.9, y: spot.y };
      expect(tapHideAndSeek(begin(), inside).phase).toBe("found");
    });

    it("taps and hints after a find change nothing", () => {
      const found = tapHideAndSeek(begin(), ON);
      expect(tapHideAndSeek(found, MISS)).toBe(found);
      expect(tapHideAndSeek(found, ON)).toBe(found);
      expect(requestHint(found)).toBe(found);
    });

    it("a find after a miss and a hint still counts the miss", () => {
      const state = tapHideAndSeek(requestHint(tapHideAndSeek(begin(), MISS)), ON);
      expect(state.phase).toBe("found");
      expect(state.misses).toBe(1);
      expect(state.hintLevel).toBe(1);
    });
  });

  describe("replay", () => {
    it("starts a fresh round with new picks and keeps the accessibility choices and the layout", () => {
      const found = tapHideAndSeek(begin({ reducedMotion: true, soundOff: true, viewport: PORTRAIT }), ON);
      const other = woods.spots[1]!;
      const next = replayHideAndSeek(found, { setting, friend, spot: other });
      expect(next.ok).toBe(true);
      if (!next.ok) return;
      expect(next.state.phase).toBe("searching");
      expect(next.state.spot.id).toBe(other.id);
      expect(next.state.misses).toBe(0);
      expect(next.state.reducedMotion).toBe(true);
      expect(next.state.soundOff).toBe(true);
      expect(next.state.viewport).toEqual(PORTRAIT);
    });

    it("reports a missing pick rather than starting", () => {
      expect(replayHideAndSeek(begin(), { setting, friend, spot: undefined as unknown as HidingSpot })).toEqual({ ok: false, reason: "missing-spot" });
    });
  });

  describe("exit", () => {
    it("leaves the round: taps and hints are no-ops, and there is nothing to replay", () => {
      const exited = exitHideAndSeek(tapHideAndSeek(begin(), MISS));
      expect(exited.phase).toBe("exited");
      expect(exited.feedback.length).toBeGreaterThan(0);
      expect(tapHideAndSeek(exited, ON)).toBe(exited);
      expect(requestHint(exited)).toBe(exited);
      expect(seekerView(exited).canReplay).toBe(false);
      expect(exitHideAndSeek(exited)).toBe(exited);
    });
  });

  describe("rotation and resize", () => {
    it("keeps the spot, the misses and the hints when the viewport changes", () => {
      const before = requestHint(tapHideAndSeek(begin({ viewport: PORTRAIT }), MISS));
      const after = resizeHideAndSeek(before, LANDSCAPE);
      expect(after.viewport).toEqual(LANDSCAPE);
      expect(after.spot).toEqual(before.spot);
      expect(after.misses).toBe(1);
      expect(after.hintLevel).toBe(1);
      expect(after.phase).toBe("searching");
    });

    it("ignores a viewport with no size, and returns the same state for the same size", () => {
      const state = begin({ viewport: PORTRAIT });
      expect(resizeHideAndSeek(state, { width: 0, height: 0 })).toBe(state);
      expect(resizeHideAndSeek(state, PORTRAIT)).toBe(state);
    });
  });

  describe("reduced motion and sound off", () => {
    it("stays solvable with text alone, for every authored spot", () => {
      for (const painting of HIDING_SETTINGS) {
        for (const s of painting.spots) {
          const settingEntry: CatalogEntry = { id: painting.settingId, name: "Somewhere", art: null };
          let state = begin({ setting: settingEntry, spot: s, reducedMotion: true, soundOff: true });
          expect(state.feedback.length).toBeGreaterThan(0);
          state = tapHideAndSeek(state, MISS);
          expect(state.feedback.length).toBeGreaterThan(0);
          state = requestHint(state);
          expect(state.feedback).toContain(s.area);
          state = requestHint(state);
          expect(state.feedback).toContain(s.label);
          state = tapHideAndSeek(state, { x: s.x, y: s.y });
          expect(state.phase).toBe("found");
          expect(state.feedback).toContain("Bun");
          expect(seekerView(state).canReplay).toBe(true);
        }
      }
    });
  });

  describe("purity", () => {
    it("never mutates an input state, and returns a new one for each change", () => {
      const state = deepFreeze(begin({ viewport: PORTRAIT }));
      const snapshot = JSON.stringify(state);
      const steps = [
        tapHideAndSeek(state, MISS),
        requestHint(state),
        exitHideAndSeek(state),
        resizeHideAndSeek(state, LANDSCAPE),
        tapHideAndSeek(state, ON),
      ];
      expect(JSON.stringify(state)).toBe(snapshot);
      for (const next of steps) expect(next).not.toBe(state);
    });
  });

  describe("authored spots", () => {
    it("every spot's area text is safe to show before a find", () => {
      for (const painting of HIDING_SETTINGS) {
        for (const s of painting.spots) {
          expect(s.area).not.toContain(s.label);
          expect(s.area.length).toBeGreaterThan(0);
        }
      }
    });

    it("every authored setting has a painting", () => {
      for (const painting of HIDING_SETTINGS) expect(paintingFor(painting.settingId)).toBe(painting.art);
      expect(paintingFor("biome.not_a_place")).toBeNull();
    });
  });

  describe("geometry", () => {
    const aspects = [0.56, 0.75, 1, 16 / 9, 2];
    const viewports = [PORTRAIT, LANDSCAPE, { width: 600, height: 600 }];

    it("a painting is letterboxed inside the viewport, never cropped", () => {
      for (const vp of viewports) for (const aspect of aspects) {
        const f = paintingFrame(vp, aspect);
        expect(f.left).toBeGreaterThanOrEqual(-1e-9);
        expect(f.top).toBeGreaterThanOrEqual(-1e-9);
        expect(f.left + f.width).toBeLessThanOrEqual(vp.width + 1e-9);
        expect(f.top + f.height).toBeLessThanOrEqual(vp.height + 1e-9);
        expect(f.width / f.height).toBeCloseTo(aspect, 6);
      }
    });

    it("every authored spot is on screen in every orientation and aspect", () => {
      for (const painting of HIDING_SETTINGS) for (const s of painting.spots) for (const vp of viewports) for (const aspect of aspects) {
        const p = paintingToViewport(s, vp, aspect);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(vp.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(vp.height);
      }
    });

    it("a tap on the drawn figure lands on the spot, at every size and orientation", () => {
      for (const painting of HIDING_SETTINGS) for (const s of painting.spots) for (const vp of viewports) for (const aspect of aspects) {
        const layout = spotLayout(s, vp, aspect);
        const tapped = viewportToPainting(layout.center, vp, aspect);
        expect(tapped.x).toBeCloseTo(s.x, 9);
        expect(tapped.y).toBeCloseTo(s.y, 9);
        expect(tapHideAndSeek(
          { ...begin(), spot: s, viewport: vp },
          tapped,
        ).phase).toBe("found");
      }
    });

    it("the tap ring is the hit radius: its edge is a find, just past it is a miss", () => {
      const vp = LANDSCAPE;
      const aspect = 16 / 9;
      const layout = spotLayout(spot, vp, aspect);
      const frame = paintingFrame(vp, aspect);
      const radius = Math.max(spot.tapRadius, 0.08);
      const edge = viewportToPainting({ x: layout.center.x + radius * frame.width * 0.95, y: layout.center.y }, vp, aspect);
      const past = viewportToPainting({ x: layout.center.x + radius * frame.width * 1.2, y: layout.center.y }, vp, aspect);
      expect(layout.ring.width).toBeCloseTo(2 * radius * frame.width, 6);
      expect(tapHideAndSeek(begin(), edge).phase).toBe("found");
      expect(tapHideAndSeek(begin(), past).phase).toBe("searching");
    });

    it("hint areas are placed inside the painting", () => {
      const vp = PORTRAIT;
      const aspect = 1.5;
      const frame = paintingFrame(vp, aspect);
      const area = seekerView(requestHint(begin())).hintArea!;
      const box = boxToViewport(area, vp, aspect);
      expect(box.left).toBeGreaterThanOrEqual(frame.left - 1e-9);
      expect(box.left + box.width).toBeLessThanOrEqual(frame.left + frame.width + 1e-9);
    });
  });
});
