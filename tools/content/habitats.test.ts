/**
 * content/habitats.json against the content it points at (#813): every
 * creature and home is a Field Guide entry with a picture on disk or in the
 * asset lock, and each creature lists exactly the homes canon gives it, so a
 * board cannot call a true home wrong.
 */

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCanon } from "../../packages/canon/src/index.ts";
import type { FieldGuide } from "../../packages/shared/src/field-guide.ts";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = <T>(file: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")) as T;

const habitats = read<{ creatures: Record<string, Record<string, string>> }>("content/habitats.json").creatures;
const guide = read<FieldGuide>("content/field-guide.json").entries;
const lock = fs.readFileSync(path.join(ROOT, "assets.lock.json"), "utf8");

const hasPicture = (art: string | undefined): boolean =>
  art !== undefined && (lock.includes(`"${art.slice(1)}"`) || fs.existsSync(path.join(ROOT, art)));

describe("content/habitats.json (#813)", () => {
  it("lists every canon creature with exactly its canon homes", () => {
    const canon = loadCanon(path.join(ROOT, "canon"));
    const expected = Object.fromEntries(
      [...canon.byId.values()]
        .filter((entity) => entity.id.startsWith("creature."))
        .map((entity) => {
          const relationships = (entity as unknown as { relationships: { primary_locations: string[] } }).relationships;
          return [entity.id, [...relationships.primary_locations].sort()];
        }),
    );
    expect(Object.fromEntries(Object.entries(habitats).map(([id, homes]) => [id, Object.keys(homes).sort()])))
      .toEqual(expected);
  });

  it("points only at Field Guide creatures and places that have pictures", () => {
    for (const [creatureId, homes] of Object.entries(habitats)) {
      expect(guide[creatureId]?.category, creatureId).toBe("creatures");
      expect(hasPicture(guide[creatureId]?.art), creatureId).toBe(true);
      for (const homeId of Object.keys(homes)) {
        expect(guide[homeId]?.category, homeId).toBe("places");
        expect(hasPicture(guide[homeId]?.art), homeId).toBe(true);
      }
    }
  });

  it("explains each home briefly, naming no other creature or people", () => {
    const names = Object.values(guide).filter((e) => e.category === "creatures" || e.category === "peoples");
    for (const [creatureId, homes] of Object.entries(habitats)) {
      for (const [homeId, explanation] of Object.entries(homes)) {
        const at = `${creatureId} ${homeId}`;
        expect(explanation.trim().length, at).toBeGreaterThan(0);
        expect(explanation.length, at).toBeLessThanOrEqual(100);
        expect(explanation, at).not.toContain("\u2014");
        const home = guide[homeId]!.title.replace(/^The /, "");
        expect(explanation, at).toContain(home);
        const others = names.filter((e) => e.id !== creatureId && explanation.includes(e.title));
        expect(others.map((e) => e.title), at).toEqual([]);
      }
    }
  });
});
