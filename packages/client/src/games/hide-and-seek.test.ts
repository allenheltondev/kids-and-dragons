/**
 * The Hide and Seek round (#806): the engine behind the painting. Misses are
 * gentle and the round goes on; two hints narrow then point; a find reveals
 * the friend and offers another round; exit and replay close and reopen it.
 * Every step is pure and text-first, so the round is solvable with reduced
 * motion on and sound off.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "./hiding-spots";
import { HIDING_SETTINGS, isTapOnSpot, spotPlacement, type HidingSpot } from "./hiding-spots";
import {
  exitHideAndSeek,
  paintingToView,
  replayHideAndSeek,
  requestHint,
  resizeHideAndSeek,
  seekerView,
  startHideAndSeek,
  tapHideAndSeek,
  viewToPainting,
  type HideAndSeekState,
} from "./hide-and-seek";

afterEach(() => { vi.unstubAllGlobals(); });

const woods: CatalogEntry = { id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/assets/biomes/enchanted_woods/portrait.webp" };
const fields: CatalogEntry = { id: "biome.sunward_fields", name: "Sunward Fields", art: "/assets/biomes/sunward_fields/portrait.webp" };
const bun: CatalogEntry = { id: "bun", name: "Bun", art: "/assets/entities/bun/portrait.webp" };
const authored = (settingId: string): HidingSpot[] => HIDING_SETTINGS.find((s) => s.settingId === settingId)!.spots;
const hollow = authored("biome.enchanted_woods").find((s) => s.id === "woods-hollow-tree")!;
const mushroom = authored("biome.enchanted_woods").find((s) => s.id === "woods-mushroom-ring")!;

function begin(overrides: Partial<{ reducedMotion: boolean; soundOff: boolean }> = {}, spot: HidingSpot = hollow): HideAndSeekState {
  const r = startHideAndSeek({ setting: woods, friend: bun, spot, ...overrides });
  if (!r.ok) throw new Error(`start refused: ${r.reason}`);
  return r.state;
}

const miss = { x: 0.97, y: 0.04 };
const onSpot = (s: HidingSpot) => ({ x: s.x, y: s.y });

describe("startHideAndSeek (#806)", () => {
  it("refuses a missing setting, friend or spot by name", () => {
    expect(startHideAndSeek({ setting: null, friend: bun, spot: hollow })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting: { id: "biome.unknown", name: "?", art: null }, friend: bun, spot: hollow })).toEqual({ ok: false, reason: "missing-setting" });
    expect(startHideAndSeek({ setting: woods, friend: null, spot: hollow })).toEqual({ ok: false, reason: "missing-friend" });
    expect(startHideAndSeek({ setting: woods, friend: bun, spot: null })).toEqual({ ok: false, reason: "missing-spot" });
  });

  it("refuses a spot that is not authored for this setting", () => {
    const hayCart = authored("biome.sunward_fields")[0]!;
    expect(startHideAndSeek({ setting: woods, friend: bun, spot: hayCart })).toEqual({ ok: false, reason: "missing-spot" });
    expect(startHideAndSeek({ setting: fields, friend: bun, spot: hollow })).toEqual({ ok: false, reason: "missing-spot" });
  });

  it("starts searching with the friend named in plain words, no hints and no misses", () => {
    const state = begin();
    expect(state).toMatchObject({ phase: "searching", misses: 0, hintLevel: 0, reducedMotion: false, soundOff: false });
    expect(state.feedback).toBe("Where is Bun? Tap the painting to look.");
    expect(state.spot).toBe(hollow);
  });

  it("does not mutate its inputs", () => {
    const inputs = { setting: structuredClone(woods), friend: structuredClone(bun), spot: structuredClone(hollow) };
    const before = structuredClone(inputs);
    startHideAndSeek(inputs);
    expect(inputs).toEqual(before);
  });
});

describe("misses (#806)", () => {
  it("a miss is gentle feedback and the round goes on", () => {
    const first = tapHideAndSeek(begin(), miss);
    expect(first).toMatchObject({ phase: "searching", misses: 1 });
    expect(first.feedback).toBe("Not quite. Keep looking, or ask for a hint.");
    const second = tapHideAndSeek(first, onSpot(hollow));
    expect(second.phase).toBe("found");
  });

  it("a miss close to the spot says so, still without naming it", () => {
    const near = tapHideAndSeek(begin(), { x: hollow.x + 0.2, y: hollow.y });
    expect(near.misses).toBe(1);
    expect(near.feedback).toBe("So close! Look just a little closer.");
    expect(near.feedback).not.toContain(hollow.label);
  });

  it("the find uses the generous tap radius from #805, not the exact centre", () => {
    expect(isTapOnSpot(hollow, { x: hollow.x + hollow.tapRadius * 0.9, y: hollow.y })).toBe(true);
    expect(tapHideAndSeek(begin(), { x: hollow.x + hollow.tapRadius * 0.9, y: hollow.y }).phase).toBe("found");
    expect(tapHideAndSeek(begin(), { x: hollow.x + hollow.tapRadius * 1.5, y: hollow.y }).phase).toBe("searching");
  });

  it("ignores a tap with a non-finite coordinate without counting it as a miss", () => {
    const state = begin();
    expect(tapHideAndSeek(state, { x: Number.NaN, y: 0.5 })).toBe(state);
  });
});

describe("hints (#806)", () => {
  it("hint 1 narrows to the spot's area only: no id, no label, no point", () => {
    const state = requestHint(begin());
    const view = seekerView(state);
    expect(view.hintLevel).toBe(1);
    expect(view.feedback).toBe(`Look ${hollow.area}.`);
    expect(view.revealedSpot).toBeNull();
    expect(view.hintArea).not.toBeNull();
    const area = view.hintArea!;
    expect(hollow.x).toBeGreaterThanOrEqual(area.left);
    expect(hollow.x).toBeLessThanOrEqual(area.left + area.width);
    expect(hollow.y).toBeGreaterThanOrEqual(area.top);
    expect(hollow.y).toBeLessThanOrEqual(area.top + area.height);
    expect(area.width).toBeLessThan(1);
    expect(JSON.stringify(view)).not.toContain(hollow.id);
    expect(JSON.stringify(view)).not.toContain(hollow.label);
  });

  it("hint 2 points to the hiding place by its label", () => {
    const state = requestHint(requestHint(begin()));
    const view = seekerView(state);
    expect(view.hintLevel).toBe(2);
    expect(view.feedback).toBe(`Bun is hiding by ${hollow.label}.`);
    expect(view.revealedSpot).toEqual({ id: hollow.id, label: hollow.label, x: hollow.x, y: hollow.y });
  });

  it("is capped at two: a third request changes nothing", () => {
    const second = requestHint(requestHint(begin()));
    expect(requestHint(second)).toBe(second);
  });

  it("does nothing once the friend is found or the round has exited", () => {
    const found = tapHideAndSeek(begin(), onSpot(hollow));
    expect(requestHint(found)).toBe(found);
    const exited = exitHideAndSeek(begin());
    expect(requestHint(exited)).toBe(exited);
  });
});

describe("the find (#806)", () => {
  it("reveals the whole friend, the hiding place, and offers another round", () => {
    const found = tapHideAndSeek(begin(), onSpot(hollow));
    expect(found.phase).toBe("found");
    expect(found.feedback).toBe("You found Bun! Want to play again?");
    const view = seekerView(found);
    expect(view.canReplay).toBe(true);
    expect(view.friend).toEqual(bun);
    expect(view.revealedSpot).toEqual({ id: hollow.id, label: hollow.label, x: hollow.x, y: hollow.y });
    expect(view.hintArea).toBeNull();
  });

  it("taps and hints after a find are no-ops", () => {
    const found = tapHideAndSeek(begin(), onSpot(hollow));
    expect(tapHideAndSeek(found, miss)).toBe(found);
    expect(tapHideAndSeek(found, onSpot(hollow))).toBe(found);
    expect(requestHint(found)).toBe(found);
  });
});

describe("exit and replay (#806)", () => {
  it("exit closes the round: taps and hints are no-ops and nothing is offered", () => {
    const exited = exitHideAndSeek(requestHint(tapHideAndSeek(begin(), miss)));
    expect(exited.phase).toBe("exited");
    expect(exited.feedback).toBe("Back to camp. Come and play again soon!");
    expect(tapHideAndSeek(exited, onSpot(hollow))).toBe(exited);
    expect(requestHint(exited)).toBe(exited);
    expect(seekerView(exited)).toMatchObject({ canReplay: false, hintArea: null, revealedSpot: null });
    expect(exitHideAndSeek(exited)).toBe(exited);
  });

  it("replay starts a fresh round at the new spot, keeping motion and sound settings", () => {
    const found = tapHideAndSeek(requestHint(begin({ reducedMotion: true, soundOff: true })), onSpot(hollow));
    const again = replayHideAndSeek(found, { setting: woods, friend: bun, spot: mushroom });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.state).toMatchObject({ phase: "searching", misses: 0, hintLevel: 0, reducedMotion: true, soundOff: true });
    expect(again.state.spot.id).toBe(mushroom.id);
    expect(again.state.feedback).toBe("Where is Bun? Tap the painting to look.");
  });

  it("replay with a spot that is not authored for the setting is refused", () => {
    const found = tapHideAndSeek(begin(), onSpot(hollow));
    expect(replayHideAndSeek(found, { setting: woods, friend: bun, spot: null })).toEqual({ ok: false, reason: "missing-spot" });
  });
});

describe("rotation (#806)", () => {
  it("a resize keeps the spot, the misses and the hints", () => {
    const progressed = requestHint(tapHideAndSeek(begin(), miss));
    const rotated = resizeHideAndSeek(progressed, { width: 844, height: 390 });
    expect(rotated.viewport).toEqual({ width: 844, height: 390 });
    expect(rotated).toMatchObject({ phase: "searching", misses: 1, hintLevel: 1 });
    expect(rotated.spot).toBe(hollow);
    expect(tapHideAndSeek(rotated, onSpot(hollow)).phase).toBe("found");
  });

  it("an unchanged or unusable viewport changes nothing", () => {
    const state = begin();
    expect(resizeHideAndSeek(state, { width: 390, height: 844 })).toBe(state);
    expect(resizeHideAndSeek(state, { width: 0, height: 844 })).toBe(state);
    expect(resizeHideAndSeek(state, { width: Number.NaN, height: 844 })).toBe(state);
  });
});

describe("reduced motion and sound off (#806)", () => {
  it("a whole round is solvable with text feedback at every step", () => {
    let state = begin({ reducedMotion: true, soundOff: true });
    const says: string[] = [state.feedback];
    state = tapHideAndSeek(state, miss); says.push(state.feedback);
    state = requestHint(state); says.push(state.feedback);
    state = requestHint(state); says.push(state.feedback);
    state = tapHideAndSeek(state, onSpot(hollow)); says.push(state.feedback);
    expect(state.phase).toBe("found");
    expect(state).toMatchObject({ reducedMotion: true, soundOff: true });
    for (const line of says) expect(line.trim().length).toBeGreaterThan(0);
  });
});

describe("the spoiler rule (#806)", () => {
  it("names no spot id or label before hint 2 or the find, for every authored spot", () => {
    for (const painting of HIDING_SETTINGS) {
      const setting: CatalogEntry = { id: painting.settingId, name: painting.settingId, art: painting.art };
      for (const spot of painting.spots) {
        const r = startHideAndSeek({ setting, friend: bun, spot });
        if (!r.ok) throw new Error(r.reason);
        const atStart = JSON.stringify(seekerView(r.state));
        const atHint1 = JSON.stringify(seekerView(requestHint(r.state)));
        for (const text of [atStart, atHint1]) {
          expect(text).not.toContain(spot.id);
          expect(text).not.toContain(spot.label);
        }
        const atHint2 = JSON.stringify(seekerView(requestHint(requestHint(r.state))));
        expect(atHint2).toContain(spot.label);
        const hintArea = seekerView(requestHint(r.state)).hintArea!;
        expect(spot.x).toBeGreaterThanOrEqual(hintArea.left);
        expect(spot.x).toBeLessThanOrEqual(hintArea.left + hintArea.width);
        expect(spot.y).toBeGreaterThanOrEqual(hintArea.top);
        expect(spot.y).toBeLessThanOrEqual(hintArea.top + hintArea.height);
      }
    }
  });
});

describe("purity (#806)", () => {
  it("makes no fetch and changes no input across a whole round", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const state = begin();
    const snapshot = structuredClone(state);
    const after = exitHideAndSeek(requestHint(requestHint(tapHideAndSeek(state, miss))));
    expect(fetch).not.toHaveBeenCalled();
    expect(state).toEqual(snapshot);
    expect(after).not.toBe(state);
  });
});

describe("painting coordinates (#806)", () => {
  it("the drawn tap box is centred on every authored spot and covers its hit radius (16:9 stage)", () => {
    for (const painting of HIDING_SETTINGS) {
      for (const spot of painting.spots) {
        const p = spotPlacement(spot, { width: 1600, height: 900 }, undefined, 16 / 9);
        expect(p.tap.left + p.tap.width / 2).toBeCloseTo(spot.x, 9);
        expect(p.tap.top + p.tap.height / 2).toBeCloseTo(spot.y, 9);
        expect(p.tap.width / 2).toBeGreaterThanOrEqual(Math.max(spot.tapRadius, 0.08) - 1e-9);
        expect(p.visible).toBe(true);
      }
    }
  });

  it("a stage the painting's own shape maps points straight through", () => {
    const point = { x: 0.3, y: 0.6 };
    expect(paintingToView(point, { width: 1600, height: 900 })).toEqual({ x: expect.closeTo(0.3, 9), y: expect.closeTo(0.6, 9) });
    expect(viewToPainting({ x: 0.3, y: 0.6 }, { width: 1600, height: 900 })).toEqual({ x: expect.closeTo(0.3, 9), y: expect.closeTo(0.6, 9) });
  });

  it("a cover-cropped portrait phone maps taps back to the painting, and round-trips", () => {
    const viewport = { width: 390, height: 844 };
    const p = { x: 0.5, y: 0.4 };
    const v = paintingToView(p, viewport);
    const back = viewToPainting(v, viewport);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });
});
