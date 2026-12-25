import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_VIEWPORT,
  exitHideAndSeek,
  figurePlacement,
  hintBox,
  paintingBoxToScreen,
  paintingRect,
  paintingToScreen,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  screenToPainting,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  type HideAndSeekState,
} from "./hide-and-seek";
import { HIDING_SETTINGS, type HidingSpot } from "./hiding-spots";

const woods = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/assets/biomes/enchanted_woods/portrait.webp" };
const fields = { id: "biome.sunward_fields", name: "Sunward Fields", art: "/assets/biomes/sunward_fields/portrait.webp" };
const bun = { id: "bun", name: "Bun", art: "/assets/cast/bun.webp" };
const hollow = HIDING_SETTINGS[0]!.spots[0]!; // woods-hollow-tree: the hollow tree, on the left

/** Deep-freezes a value, so any mutation of an input throws (strict mode). */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

function begin(overrides: Partial<Parameters<typeof startHideAndSeek>[0]> = {}): HideAndSeekState {
  const started = startHideAndSeek({ setting: woods, friend: bun, spot: hollow, ...overrides });
  if (!started.ok) throw new Error(started.reason);
  return started.state;
}

/** A tap that misses the spot, well away from every authored spot in the woods. */
const MISS = { x: 0.95, y: 0.05 };

afterEach(() => vi.unstubAllGlobals());

describe("start (#806)", () => {
  it("names the missing piece and nothing else", () => {
    expect(startHideAndSeek({ setting: undefined as never, friend: bun, spot: hollow })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting: woods, friend: undefined as never, spot: hollow })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting: woods, friend: bun, spot: undefined as never })).toEqual({ ok: false, reason: "missing-spot" });
  });

  it("opens a searching round with a gentle start line and no hints", () => {
    const state = begin();
    expect(state).toMatchObject({ phase: "searching", misses: 0, hintLevel: 0, canReplay: false, reducedMotion: false, soundOff: false, viewport: null });
    expect(state.feedback).toBe("Where is Bun hiding? Tap the picture to look.");
  });

  it("does not hold or change the caller's objects", () => {
    const frozenSpot = deepFreeze({ ...hollow });
    const frozenFriend = deepFreeze({ ...bun });
    const frozenSetting = deepFreeze({ ...woods });
    const state = begin({ setting: frozenSetting, friend: frozenFriend, spot: frozenSpot });
    tapHideAndSeek(state, MISS);
    requestHint(state);
    expect(state.spot).not.toBe(frozenSpot);
    expect(frozenSpot).toEqual(hollow);
  });
});

describe("misses and the find (#806)", () => {
  it("a miss is gentle, counts, and the round goes on", () => {
    const first = tapHideAndSeek(begin(), MISS);
    expect(first).toMatchObject({ phase: "searching", misses: 1, canReplay: false });
    expect(first.feedback).not.toBe("");
    expect(first.feedback).not.toMatch(/hollow|tree|you lost|wrong|fail/i);
    const second = tapHideAndSeek(first, MISS);
    expect(second.misses).toBe(2);
    expect(second.feedback).not.toBe(first.feedback);
  });

  it("a tap on the spot finds the friend and offers another round", () => {
    const found = tapHideAndSeek(begin(), { x: hollow.x, y: hollow.y });
    expect(found).toMatchObject({ phase: "found", canReplay: true, misses: 0 });
    expect(found.feedback).toBe("You found Bun! Well done!");
  });

  it("the generous tap radius of #805 counts, and a tap just outside it does not", () => {
    const near = { x: hollow.x + hollow.tapRadius * 0.9, y: hollow.y };
    const far = { x: hollow.x + hollow.tapRadius * 1.5, y: hollow.y };
    expect(tapHideAndSeek(begin(), near).phase).toBe("found");
    expect(tapHideAndSeek(begin(), far).phase).toBe("searching");
  });

  it("ignores a tap with no position at all", () => {
    const state = begin();
    expect(tapHideAndSeek(state, { x: Number.NaN, y: 0.5 })).toBe(state);
  });

  it("taps after the find change nothing", () => {
    const found = tapHideAndSeek(begin(), { x: hollow.x, y: hollow.y });
    expect(tapHideAndSeek(found, MISS)).toBe(found);
  });
});

describe("hints (#806)", () => {
  it("hint 1 narrows to the spot's area only and does not name the spot", () => {
    const hinted = requestHint(begin());
    expect(hinted).toMatchObject({ hintLevel: 1, misses: 0 });
    expect(hinted.feedback).toBe("Here is a clue: look on the left, by the trees.");
    expect(hinted.feedback).not.toContain(hollow.label);
    const view = seekerView(hinted);
    expect(view.hintArea).toEqual(hintBox(hollow));
    expect(view.revealedSpot).toBeNull();
  });

  it("hint 2 points to the hiding place", () => {
    const hinted = requestHint(requestHint(begin()));
    expect(hinted.hintLevel).toBe(2);
    expect(hinted.feedback).toBe("Bun is hiding in the hollow tree! Tap there to find them.");
    expect(seekerView(hinted).revealedSpot).toEqual({ x: hollow.x, y: hollow.y, label: hollow.label });
  });

  it("hints cap at two: asking again changes nothing", () => {
    const second = requestHint(requestHint(begin()));
    expect(requestHint(second)).toBe(second);
  });

  it("hints after the find change nothing", () => {
    const found = tapHideAndSeek(begin(), { x: hollow.x, y: hollow.y });
    expect(requestHint(found)).toBe(found);
  });

  it("a hint is not a miss", () => {
    expect(requestHint(begin()).misses).toBe(0);
  });
});

describe("the seeker view and the spoiler rule (#806)", () => {
  const everySpot = HIDING_SETTINGS.flatMap((s) => s.spots);

  it("carries no spot id or label before hint 2 or the find, for every authored spot", () => {
    for (const spot of everySpot) {
      const base = begin({ setting: woods, spot });
      const misses = tapHideAndSeek(base, MISS);
      for (const state of [base, misses, requestHint(base)]) {
        const json = JSON.stringify(seekerView(state));
        expect(json).not.toContain(spot.id);
        expect(json).not.toContain(spot.label);
      }
    }
  });

  it("reveals the spot's label after hint 2 and after the find", () => {
    const afterFind = tapHideAndSeek(begin(), { x: hollow.x, y: hollow.y });
    expect(seekerView(afterFind).revealedSpot).toEqual({ x: hollow.x, y: hollow.y, label: hollow.label });
    expect(seekerView(afterFind).canReplay).toBe(true);
  });

  it("has a non-empty feedback line in every phase", () => {
    const states = [begin(), tapHideAndSeek(begin(), MISS), requestHint(begin()), tapHideAndSeek(begin(), { x: hollow.x, y: hollow.y }), exitHideAndSeek(begin())];
    for (const state of states) expect(seekerView(state).feedback.trim().length).toBeGreaterThan(0);
  });
});

describe("exit and replay (#806)", () => {
  it("exit leaves from any phase, and an exited round takes no taps or hints", () => {
    const exited = exitHideAndSeek(begin());
    expect(exited.phase).toBe("exited");
    expect(exited.feedback).toBe("Back to camp. Bye for now!");
    expect(tapHideAndSeek(exited, { x: hollow.x, y: hollow.y })).toBe(exited);
    expect(requestHint(exited)).toBe(exited);
    expect(exitHideAndSeek(exited)).toBe(exited);
    expect(exitHideAndSeek(tapHideAndSeek(begin(), { x: hollow.x, y: hollow.y })).phase).toBe("exited");
  });

  it("replay after a find starts a fresh search with a new spot", () => {
    const found = tapHideAndSeek(requestHint(begin()), { x: hollow.x, y: hollow.y });
    const next = HIDING_SETTINGS[1]!.spots[0]!;
    const again = replayHideAndSeek(found, { setting: fields, spot: next });
    expect(again).toMatchObject({ phase: "searching", misses: 0, hintLevel: 0, canReplay: false, setting: fields, friend: bun });
    expect(again.spot).toEqual(next);
  });

  it("replay keeps the friend and the sound and motion choices", () => {
    const state = begin({ reducedMotion: true, soundOff: true });
    const again = replayHideAndSeek(state, { spot: HIDING_SETTINGS[1]!.spots[0]! });
    expect(again).toMatchObject({ reducedMotion: true, soundOff: true, friend: bun, setting: woods });
  });

  it("replay with no spot to hide the friend in changes nothing", () => {
    const state = begin();
    expect(replayHideAndSeek(state, { spot: undefined as never })).toBe(state);
  });
});

describe("resizing and rotating (#806)", () => {
  it("keeps the spot, the misses and the hints", () => {
    const state = requestHint(tapHideAndSeek(begin(), MISS));
    const rotated = resizeHideAndSeek(state, { width: 844, height: 390 });
    expect(rotated).toMatchObject({ phase: "searching", misses: 1, hintLevel: 1, viewport: { width: 844, height: 390 } });
    expect(rotated.spot).toEqual(state.spot);
    expect(resizeHideAndSeek(rotated, { width: 390, height: 844 }).spot).toEqual(state.spot);
  });

  it("ignores a screen with no size", () => {
    const state = begin();
    expect(resizeHideAndSeek(state, { width: 0, height: 844 })).toBe(state);
  });
});

describe("a round that stays solvable with reduced motion and sound off (#806)", () => {
  it("is found by search and hints alone, with feedback at every step", () => {
    let state = begin({ reducedMotion: true, soundOff: true });
    const lines: string[] = [state.feedback];
    state = tapHideAndSeek(state, MISS); lines.push(state.feedback);
    state = requestHint(state); lines.push(state.feedback);
    state = requestHint(state); lines.push(state.feedback);
    state = tapHideAndSeek(state, { x: hollow.x, y: hollow.y }); lines.push(state.feedback);
    expect(state.phase).toBe("found");
    expect(state.reducedMotion).toBe(true);
    expect(state.soundOff).toBe(true);
    for (const line of lines) expect(line.length).toBeGreaterThan(0);
  });

  it("solves every authored spot by hint 2 and a tap on it", () => {
    for (const authored of HIDING_SETTINGS) {
      for (const spot of authored.spots) {
        const start = startHideAndSeek({ setting: { id: authored.settingId, name: authored.settingId, art: authored.art }, friend: bun, spot, reducedMotion: true, soundOff: true });
        if (!start.ok) throw new Error(start.reason);
        const hinted = requestHint(requestHint(start.state));
        expect(seekerView(hinted).revealedSpot?.label).toBe(spot.label);
        expect(tapHideAndSeek(hinted, { x: spot.x, y: spot.y }).phase).toBe("found");
      }
    }
  });
});

describe("placement on screen (#806)", () => {
  const screens = [
    { name: "phone upright", viewport: DEFAULT_VIEWPORT },
    { name: "phone on its side", viewport: { width: 844, height: 390 } },
    { name: "square", viewport: { width: 600, height: 600 } },
  ];
  const aspects = [16 / 9, 4 / 3, 3 / 4];

  it("shows the whole picture, so every hiding place is on screen", () => {
    for (const { viewport } of screens) {
      for (const aspect of aspects) {
        const rect = paintingRect(viewport, aspect);
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.top).toBeGreaterThanOrEqual(0);
        expect(rect.left + rect.width).toBeLessThanOrEqual(1 + 1e-9);
        expect(rect.top + rect.height).toBeLessThanOrEqual(1 + 1e-9);
        for (const { spots } of HIDING_SETTINGS) {
          for (const spot of spots) {
            const screen = paintingToScreen(viewport, spot, aspect);
            expect(screen.x).toBeGreaterThanOrEqual(0);
            expect(screen.x).toBeLessThanOrEqual(1);
            expect(screen.y).toBeGreaterThanOrEqual(0);
            expect(screen.y).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it("a tap at the friend's drawn centre is a tap on the spot, in every screen and orientation", () => {
    for (const { viewport } of screens) {
      for (const aspect of aspects) {
        for (const spot of HIDING_SETTINGS.flatMap((s) => s.spots)) {
          const figure = figurePlacement(spot, viewport, aspect);
          const painting = screenToPainting(viewport, figure.centre, aspect);
          expect(painting).not.toBeNull();
          expect(painting!.x).toBeCloseTo(spot.x, 9);
          expect(painting!.y).toBeCloseTo(spot.y, 9);
        }
      }
    }
  });

  it("a tap on the bars round the picture is not a tap on the picture", () => {
    expect(screenToPainting(DEFAULT_VIEWPORT, { x: 0.5, y: 0.01 }, 16 / 9)).toBeNull();
  });

  it("the hint box lands on the same part of the picture as the spot", () => {
    const viewport = { width: 844, height: 390 };
    const box = paintingBoxToScreen(viewport, hintBox(hollow), 16 / 9);
    const spot = paintingToScreen(viewport, hollow, 16 / 9);
    expect(spot.x).toBeGreaterThanOrEqual(box.left);
    expect(spot.x).toBeLessThanOrEqual(box.left + box.width);
    expect(spot.y).toBeGreaterThanOrEqual(box.top);
    expect(spot.y).toBeLessThanOrEqual(box.top + box.height);
  });
});

describe("pure (#806)", () => {
  it("makes no fetch and writes nothing", () => {
    const fetch = vi.fn(() => { throw new Error("no network"); });
    vi.stubGlobal("fetch", fetch);
    let state = begin();
    state = tapHideAndSeek(state, MISS);
    state = requestHint(state);
    state = resizeHideAndSeek(state, { width: 390, height: 844 });
    state = replayHideAndSeek(state, { spot: HIDING_SETTINGS[0]!.spots[1]! });
    state = exitHideAndSeek(state);
    seekerView(state);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never mutates the state it was given", () => {
    const state = deepFreeze(begin());
    expect(() => tapHideAndSeek(state, MISS)).not.toThrow();
    expect(() => requestHint(state)).not.toThrow();
    expect(() => resizeHideAndSeek(state, { width: 500, height: 500 })).not.toThrow();
    expect(() => replayHideAndSeek(state, { spot: HIDING_SETTINGS[1]!.spots[0]! })).not.toThrow();
    expect(() => exitHideAndSeek(state)).not.toThrow();
    expect(state.misses).toBe(0);
    expect(state.hintLevel).toBe(0);
  });
});
