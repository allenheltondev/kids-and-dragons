/**
 * The Hide and Seek hiding spots (#805, epic #801, on the #802 catalog):
 * the authored settings against the real Field Guide, validation of bad
 * coordinates and missing references, selection over visited settings and
 * crew friends, the generous tap test, and placement across figure shapes
 * and portrait and landscape cover crops.
 */

import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import fieldGuideJson from "../../../../content/field-guide.json";
import { campGameCatalog } from "./camp-game-catalog";
import {
  DEFAULT_FIGURE,
  DEFAULT_PAINTING_ASPECT,
  HIDING_SETTINGS,
  MIN_TAP_BOX,
  MIN_TAP_RADIUS,
  OCCLUSION_MAX,
  OCCLUSION_MIN,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type HidingSetting,
  type HidingSpot,
} from "./hiding-spots";

const guide = fieldGuideJson as unknown as FieldGuide;
const placeIds = new Set(
  Object.values(guide.entries)
    .filter((e) => e.category === "places")
    .map((e) => e.id),
);

const friend = (id: string, name: string) => ({
  id,
  name,
  figure: `entities/${id}`,
  reactions: [],
  source: "Met somewhere",
});

/** A saved book that visited the authored settings, with a crew and a buddy. */
function book(visited: string[] = HIDING_SETTINGS.map((s) => s.settingId)): JournalResponse {
  const fieldGuide: Record<string, { firstFoundBy: string; foundAt: string }> = {};
  visited.forEach((id, i) => {
    fieldGuide[id] = { firstFoundBy: "p1", foundAt: `2026-01-0${i + 1}T00:00:00Z` };
  });
  return {
    heroes: [{ id: "hero-a", name: "Ada", inventory: [] }],
    fieldGuide,
    finders: {},
    whereabouts: { chapterId: "gemfall-01", biome: "enchanted_woods" },
    camp: {
      crews: [
        {
          crew: null,
          name: "The Otter Crew",
          camp: { revision: 1, frameStage: 1, grownBy: [], dashCash: 0, owned: [], placed: {}, friends: ["pip", "fern"], shopOpen: true },
          friends: [friend("pip", "Pip"), friend("fern", "Fern")],
          sources: {},
        },
      ],
      kits: {
        "hero-a": { revision: 1, style: null, tent: null, color: null, slots: [], unlocked: [], buddies: { "": "fern" } },
      },
    },
  } as unknown as JournalResponse;
}

const catalog = (visited?: string[]) => campGameCatalog(book(visited), { fieldGuide: guide });

const spot = (over: Partial<HidingSpot> = {}): HidingSpot => ({
  id: "test-spot",
  label: "Test spot",
  x: 0.5,
  y: 0.5,
  occlusion: 0.5,
  tapRadius: 0.1,
  area: 0.16,
  ...over,
});

const setting = (over: Partial<HidingSetting> = {}): HidingSetting => ({
  settingId: "location.bramblewood",
  art: "/assets/biomes/bramblewood/portrait.webp",
  spots: [spot({ id: "a" }), spot({ id: "b" }), spot({ id: "c" })],
  ...over,
});

describe("HIDING_SETTINGS (#805)", () => {
  it("authors at least two real Field Guide settings with at least three spots each", () => {
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
    for (const s of HIDING_SETTINGS) {
      expect(placeIds.has(s.settingId), `${s.settingId} is a real place id`).toBe(true);
      expect(s.spots.length).toBeGreaterThanOrEqual(3);
      // The art is the picture the Field Guide records for that place.
      expect(guide.entries[s.settingId]?.art).toBe(s.art);
    }
  });

  it("validates clean against the real Field Guide place ids", () => {
    expect(validateHidingSpots()).toEqual({ ok: true, errors: [] });
    expect(validateHidingSpots(HIDING_SETTINGS, placeIds)).toEqual({ ok: true, errors: [] });
  });

  it("records occlusion and a generous tap area relative to the painting", () => {
    for (const s of HIDING_SETTINGS) {
      for (const p of s.spots) {
        // A recognizable part peeks out: between a quarter and nine tenths hidden.
        expect(p.occlusion).toBeGreaterThanOrEqual(OCCLUSION_MIN);
        expect(p.occlusion).toBeLessThanOrEqual(OCCLUSION_MAX);
        expect(p.occlusion).toBeLessThan(1);
        // Generous, reachable tap area: at least the floor, and never
        // smaller than the hiding place's own half-extent.
        expect(p.tapRadius).toBeGreaterThanOrEqual(MIN_TAP_RADIUS);
        expect(p.tapRadius).toBeGreaterThanOrEqual(p.area / 2);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(1);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("validateHidingSpots (#805)", () => {
  it("reports too few settings and too few spots", () => {
    const one = validateHidingSpots([setting()]);
    expect(one.ok).toBe(false);
    expect(one.errors).toContainEqual({ code: "too-few-settings" });

    const fewSpots = validateHidingSpots([
      setting({ spots: [spot({ id: "a" }), spot({ id: "b" })] }),
      setting({ settingId: "location.hollow_gate", spots: [spot({ id: "d" }), spot({ id: "e" }), spot({ id: "f" })] }),
    ]);
    expect(fewSpots.errors).toContainEqual({ code: "too-few-spots", settingId: "location.bramblewood" });
  });

  it("reports bad coordinates, a too-small tap and out-of-range occlusion", () => {
    const bad = validateHidingSpots([
      setting({
        spots: [
          spot({ id: "a", x: -0.1 }),
          spot({ id: "b", y: 1.5 }),
          spot({ id: "c", x: Number.NaN }),
          spot({ id: "d", area: 0 }),
          spot({ id: "e", tapRadius: MIN_TAP_RADIUS / 2 }),
          spot({ id: "f", tapRadius: Number.NaN }),
          spot({ id: "g", occlusion: OCCLUSION_MIN - 0.01 }),
          spot({ id: "h", occlusion: OCCLUSION_MAX + 0.01 }),
        ],
      }),
      setting({ settingId: "location.hollow_gate", spots: [spot({ id: "i" }), spot({ id: "j" }), spot({ id: "k" })] }),
    ]);
    const codes = bad.errors.map((e) => [e.code, e.spotId]);
    expect(codes).toContainEqual(["bad-coordinate", "a"]);
    expect(codes).toContainEqual(["bad-coordinate", "b"]);
    expect(codes).toContainEqual(["bad-coordinate", "c"]);
    expect(codes).toContainEqual(["bad-coordinate", "d"]);
    expect(codes).toContainEqual(["tap-too-small", "e"]);
    expect(codes).toContainEqual(["tap-too-small", "f"]);
    expect(codes).toContainEqual(["occlusion-out-of-range", "g"]);
    expect(codes).toContainEqual(["occlusion-out-of-range", "h"]);
    expect(bad.ok).toBe(false);
  });

  it("reports duplicate spot ids across the whole catalog", () => {
    const dup = validateHidingSpots([
      setting({ spots: [spot({ id: "a" }), spot({ id: "b" }), spot({ id: "c" })] }),
      setting({ settingId: "location.hollow_gate", spots: [spot({ id: "c" }), spot({ id: "d" }), spot({ id: "e" })] }),
    ]);
    expect(dup.errors).toContainEqual({
      code: "duplicate-spot",
      spotId: "c",
      settingId: "location.hollow_gate",
    });
  });

  it("reports missing references: unknown setting, missing art, missing label", () => {
    const missing = validateHidingSpots(
      [
        setting({ settingId: "location.removed", art: "", spots: [spot({ id: "a", label: "" }), spot({ id: "b" }), spot({ id: "c" })] }),
        setting({ settingId: "location.hollow_gate", spots: [spot({ id: "d" }), spot({ id: "e" }), spot({ id: "f" })] }),
      ],
      placeIds,
    );
    expect(missing.errors).toContainEqual({ code: "missing-setting", settingId: "location.removed" });
    expect(missing.errors).toContainEqual({ code: "missing-art", settingId: "location.removed" });
    expect(missing.errors).toContainEqual({
      code: "missing-label",
      spotId: "a",
      settingId: "location.removed",
    });
    // Without knownSettingIds the membership check is skipped, but an empty id still fails.
    const noKnown = validateHidingSpots([setting({ settingId: "" }), setting({ settingId: "location.hollow_gate" })]);
    expect(noKnown.errors).toContainEqual({ code: "missing-setting" });
  });
});

describe("selectHidingSpot (#805)", () => {
  it("selects only visited settings that the authored catalog holds", () => {
    // Only Bramblewood visited: every draw lands there, never on an unvisited setting.
    for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) {
      const result = selectHidingSpot(catalog(["location.bramblewood"]), { random: () => roll });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.setting.settingId).toBe("location.bramblewood");
    }
    // A visited place with no authored spots is not available.
    const none = selectHidingSpot(catalog(["location.academy"]), { random: () => 0 });
    expect(none).toEqual({ ok: false, reason: "no-visited-setting" });
  });

  it("fails with no-friend when the crew has no friends", () => {
    const lonely = book();
    (lonely.camp!.crews[0] as { friends: unknown[] }).friends = [];
    const c = campGameCatalog(lonely, { fieldGuide: guide });
    expect(selectHidingSpot(c, { random: () => 0 })).toEqual({ ok: false, reason: "no-friend" });
  });

  it("prefers the chosen buddy, and honours an explicit friend only in the crew", () => {
    const c = catalog();
    const buddyPick = selectHidingSpot(c, { random: () => 0 });
    expect(buddyPick.ok).toBe(true);
    if (buddyPick.ok) expect(buddyPick.friend.id).toBe("fern"); // the kit's buddy

    const explicit = selectHidingSpot(c, { random: () => 0, friendId: "pip" });
    expect(explicit.ok).toBe(true);
    if (explicit.ok) expect(explicit.friend.id).toBe("pip");

    // A friend the crew does not have is not honoured; the buddy hides instead.
    const stranger = selectHidingSpot(c, { random: () => 0, friendId: "not-in-crew" });
    expect(stranger.ok).toBe(true);
    if (stranger.ok) expect(stranger.friend.id).toBe("fern");
  });

  it("avoids the previous spot when an alternative exists, and repeats only when forced", () => {
    const c = catalog(["location.bramblewood"]);
    const first = selectHidingSpot(c, { random: () => 0 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    // Same draw, but the previous spot is excluded while alternatives exist.
    const second = selectHidingSpot(c, { random: () => 0, previousSpotId: first.spot.id });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.spot.id).not.toBe(first.spot.id);

    // Forced: a one-spot custom catalog has no alternative, so it repeats.
    const only = setting({ spots: [spot({ id: "only" })] });
    const forced = selectHidingSpot(c, { random: () => 0, previousSpotId: "only", settings: [only] });
    expect(forced.ok).toBe(true);
    if (forced.ok) expect(forced.spot.id).toBe("only");
  });

  it("is deterministic under an injected random and leaves the catalog unmutated", () => {
    const c = catalog();
    const before = JSON.stringify(c);
    const a = selectHidingSpot(c, { random: () => 0.5 });
    const b = selectHidingSpot(c, { random: () => 0.5 });
    expect(a).toEqual(b);
    // The extremes of the draw pick the first and last candidate.
    const lo = selectHidingSpot(c, { random: () => 0 });
    const hi = selectHidingSpot(c, { random: () => 1 });
    expect(lo.ok && hi.ok).toBe(true);
    if (lo.ok && hi.ok) expect(lo.spot.id).not.toBe(hi.spot.id);
    // A degenerate random still deals a valid round.
    expect(selectHidingSpot(c, { random: () => Number.NaN }).ok).toBe(true);
    expect(JSON.stringify(c)).toBe(before);
  });
});

describe("isTapOnSpot (#805)", () => {
  it("counts taps within the generous radius, and only those", () => {
    const s = spot({ x: 0.5, y: 0.5, tapRadius: 0.1 });
    expect(isTapOnSpot(s, { x: 0.5, y: 0.5 })).toBe(true);
    expect(isTapOnSpot(s, { x: 0.5 + 0.09, y: 0.5 })).toBe(true);
    expect(isTapOnSpot(s, { x: 0.5, y: 0.5 - 0.1 })).toBe(true); // on the boundary
    expect(isTapOnSpot(s, { x: 0.5 + 0.11, y: 0.5 })).toBe(false);
    expect(isTapOnSpot(s, { x: 0.5 + 0.08, y: 0.5 + 0.08 })).toBe(false); // 0.113 away
    expect(isTapOnSpot(s, { x: Number.NaN, y: 0.5 })).toBe(false);
  });
});

describe("spotPlacement (#805)", () => {
  const viewports = [
    { name: "phone portrait", width: 390, height: 844 },
    { name: "tablet portrait", width: 820, height: 1180 },
    { name: "square", width: 900, height: 900 },
    { name: "laptop landscape", width: 1440, height: 900 },
    { name: "TV landscape", width: 1920, height: 1080 },
  ];
  const aspects = [DEFAULT_PAINTING_ASPECT, 3 / 4, 1];
  const figures = [
    { name: "default", shape: DEFAULT_FIGURE },
    { name: "tall", shape: { width: 0.08, height: 0.34 } },
    { name: "wide", shape: { width: 0.24, height: 0.14 } },
    { name: "small", shape: { width: 0.06, height: 0.1 } },
  ];

  const inFrame = (box: { left: number; top: number; width: number; height: number }) =>
    box.left >= 0 && box.top >= 0 && box.left + box.width <= 1 && box.top + box.height <= 1;

  it("stays in-frame with a reachable tap box for every crop and figure shape", () => {
    for (const s of HIDING_SETTINGS) {
      for (const p of s.spots) {
        for (const vp of viewports) {
          for (const pa of aspects) {
            for (const f of figures) {
              const placement = spotPlacement(p, vp, f.shape, pa);
              const when = `${s.settingId}/${p.id} on ${vp.name} aspect ${pa} figure ${f.name}`;
              expect(inFrame(placement), when).toBe(true);
              expect(inFrame(placement.tap), when).toBe(true);
              expect(placement.tap.width).toBeGreaterThanOrEqual(MIN_TAP_BOX);
              expect(placement.tap.height).toBeGreaterThanOrEqual(MIN_TAP_BOX);
              // The authored spots are central enough to survive every crop here.
              expect(placement.visible, when).toBe(true);
            }
          }
        }
      }
    }
  });

  it("places the peek above the spot line by the recorded occlusion", () => {
    // On a TV the 16:9 painting fills the viewport, so nothing is cropped or clamped.
    const tv = { width: 1920, height: 1080 };
    for (const s of HIDING_SETTINGS) {
      for (const p of s.spots) {
        const placement = spotPlacement(p, tv);
        const tapCenterY = placement.tap.top + placement.tap.height / 2;
        const tapCenterX = placement.tap.left + placement.tap.width / 2;
        // The tap box is centered on the spot, and the fraction of the figure
        // above the spot line is (1 - occlusion): the part that peeks out.
        expect(tapCenterX).toBeCloseTo(p.x, 5);
        expect(tapCenterY).toBeCloseTo(p.y, 5);
        const peekFraction = (tapCenterY - placement.top) / placement.height;
        expect(peekFraction).toBeCloseTo(1 - p.occlusion, 5);
        expect(peekFraction).toBeGreaterThanOrEqual(1 - OCCLUSION_MAX);
      }
    }
  });

  it("sizes the figure box by the figure shape", () => {
    const tv = { width: 1920, height: 1080 };
    const p = spot({ x: 0.5, y: 0.5, occlusion: 0.5 });
    const tall = spotPlacement(p, tv, { width: 0.08, height: 0.34 });
    const wide = spotPlacement(p, tv, { width: 0.24, height: 0.14 });
    // On a 16:9 painting filling a 16:9 viewport, fractions map one to one.
    expect(tall.width).toBeCloseTo(0.08, 5);
    expect(tall.height).toBeCloseTo(0.34, 5);
    expect(wide.width).toBeCloseTo(0.24, 5);
    expect(wide.height).toBeCloseTo(0.14, 5);
    expect(tall.height).toBeGreaterThan(wide.height);
    expect(wide.width).toBeGreaterThan(tall.width);
  });

  it("reports a cropped-away spot as not visible while keeping boxes in-frame", () => {
    // A spot at the painting's left edge is cropped out on a portrait phone
    // holding a 16:9 painting, but whole on the TV.
    const edge = spot({ x: 0.02, y: 0.5 });
    const phone = spotPlacement(edge, { width: 390, height: 844 });
    expect(phone.visible).toBe(false);
    expect(inFrame(phone)).toBe(true);
    expect(inFrame(phone.tap)).toBe(true);
    expect(phone.tap.width).toBeGreaterThanOrEqual(MIN_TAP_BOX);

    const tv = spotPlacement(edge, { width: 1920, height: 1080 });
    expect(tv.visible).toBe(true);

    // Degenerate inputs still place in-frame rather than throwing.
    const degenerate = spotPlacement(spot({ x: Number.NaN, y: 2, tapRadius: 0 }), { width: 0, height: 0 }, { width: -1, height: 0 }, 0);
    expect(inFrame(degenerate)).toBe(true);
    expect(inFrame(degenerate.tap)).toBe(true);
    expect(degenerate.tap.width).toBeGreaterThanOrEqual(MIN_TAP_BOX);
  });
});
