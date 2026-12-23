/**
 * What the four camp games may draw on, read from the saved adventure book
 * (the journal snapshot) and nothing else: creatures and settings the
 * household has found, the selected crew's friends and placed pieces, and the
 * selected hero's buddy. Pure: it reads, never writes or fetches, and a
 * missing or stale reference drops out rather than being filled from the
 * full content catalog, which would spoil what nobody has found yet.
 */

import { campPieceLabel } from "@kad/shared";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { camp as campManifest } from "../../../../assets/manifest.json";

export interface CampGameEntry {
  id: string;
  name: string;
  art: string | null;
}

export interface CampGameCatalogOptions {
  heroId?: string;
  crewId?: string | null;
  fieldGuide?: FieldGuide | null;
}

export interface CampGameCatalog {
  creatures: CampGameEntry[];
  settings: CampGameEntry[];
  friends: CampGameEntry[];
  campPieces: CampGameEntry[];
  buddy: CampGameEntry | null;
}

/** Crew piece id → the painting that identifies it, from the art manifest. */
const PIECE_ART: ReadonlyMap<string, string> = new Map(
  ((campManifest.crewPieces ?? []) as { id: string; path: string }[]).map((p) => [p.id, p.path]),
);

function own(record: unknown, key: string): boolean {
  return typeof record === "object" && record !== null && Object.prototype.hasOwnProperty.call(record, key);
}

function guideEntries(
  found: unknown,
  guide: FieldGuide | null | undefined,
  category: "creatures" | "places",
): CampGameEntry[] {
  const entries = guide?.entries;
  if (typeof found !== "object" || found === null || typeof entries !== "object" || entries === null) return [];
  const out: CampGameEntry[] = [];
  for (const key of Object.keys(found)) {
    if (!own(entries, key)) continue;
    const entry = entries[key];
    if (!entry || entry.category !== category || typeof entry.title !== "string") continue;
    out.push({ id: key, name: entry.title, art: typeof entry.art === "string" && entry.art !== "" ? entry.art : null });
  }
  return out;
}

export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions = {},
): CampGameCatalog {
  const opts = options ?? {};
  const creatures = guideEntries(snapshot?.fieldGuide, opts.fieldGuide, "creatures");
  const settings = guideEntries(snapshot?.fieldGuide, opts.fieldGuide, "places");
  const result: CampGameCatalog = { creatures, settings, friends: [], campPieces: [], buddy: null };

  const camp = snapshot?.camp;
  const crews = Array.isArray(camp?.crews) ? camp.crews : [];
  const crew = opts.crewId == null ? crews[0] : crews.find((c) => c && c.crew === opts.crewId);
  if (!crew) return result;

  const seen = new Set<string>();
  for (const f of Array.isArray(crew.friends) ? crew.friends : []) {
    if (!f || typeof f.id !== "string" || seen.has(f.id)) continue;
    seen.add(f.id);
    result.friends.push({ id: f.id, name: f.name, art: typeof f.figure === "string" && f.figure !== "" ? f.figure : null });
  }

  const view = crew.camp;
  const owned = new Set(Array.isArray(view?.owned) ? view.owned : []);
  const placed = view?.placed && typeof view.placed === "object" ? view.placed : {};
  const pieces = new Set<string>();
  for (const hotspot of Object.keys(placed)) {
    const id = (placed as Record<string, string>)[hotspot];
    if (typeof id !== "string" || !owned.has(id) || !PIECE_ART.has(id) || pieces.has(id)) continue;
    pieces.add(id);
    result.campPieces.push({ id, name: campPieceLabel(id), art: PIECE_ART.get(id) ?? null });
  }

  const kits = camp?.kits;
  const heroes = Array.isArray(snapshot?.heroes) ? snapshot.heroes : [];
  const heroId = opts.heroId ?? heroes[0]?.id ?? (kits ? Object.keys(kits)[0] : undefined);
  const known = heroId !== undefined && (heroes.some((h) => h?.id === heroId) || own(kits, heroId));
  if (known && heroId !== undefined && own(kits, heroId)) {
    const buddies = kits?.[heroId]?.buddies;
    const key = crew.crew ?? "";
    const buddyId = own(buddies, key) ? buddies?.[key] : undefined;
    if (buddyId !== undefined) result.buddy = result.friends.find((f) => f.id === buddyId) ?? null;
  }
  return result;
}
