/**
 * What the Camp Games may draw from: the creatures, settings, friends, buddy and
 * camp pieces a household has actually earned, read from the saved adventure
 * book and nothing else (#802). Spoiler-safe by construction: an entry appears
 * only when the book holds the find, and nothing is ever filled in from the
 * full content catalog. Pure: it reads its inputs and returns fresh objects.
 */

import type { FieldGuide, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { CREW_PIECE_ART, pieceName } from "../world/camp-scene";

export interface Entry {
  id: string;
  name: string;
  art: string | null;
}

export interface CampGameCatalog {
  creatures: Entry[];
  settings: Entry[];
  friends: Entry[];
  campPieces: Entry[];
  buddy: Entry | null;
}

export interface CampGameCatalogOptions {
  heroId?: string;
  crewId?: string | null;
  fieldGuide?: FieldGuide | null;
}

const own = (obj: object | null | undefined, key: string): boolean => obj != null && Object.prototype.hasOwnProperty.call(obj, key);

function guideEntries(
  found: Record<string, unknown> | null | undefined,
  guide: FieldGuide | null | undefined,
  category: "creatures" | "places",
): Entry[] {
  const entries = guide?.entries;
  if (!found || typeof found !== "object" || !entries) return [];
  const out: Entry[] = [];
  for (const id of Object.keys(found).sort()) {
    if (!found[id] || !own(entries, id)) continue;
    const entry = entries[id];
    if (!entry || entry.category !== category || typeof entry.title !== "string") continue;
    out.push({ id, name: entry.title, art: typeof entry.art === "string" && entry.art !== "" ? entry.art : null });
  }
  return out;
}

const friendArt = (figure: string): string => `/assets/${figure}/assembled.png`;

export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions = {},
): CampGameCatalog {
  const opts = options ?? {};
  const found = snapshot?.fieldGuide;
  const catalog: CampGameCatalog = {
    creatures: guideEntries(found, opts.fieldGuide, "creatures"),
    settings: guideEntries(found, opts.fieldGuide, "places"),
    friends: [],
    campPieces: [],
    buddy: null,
  };

  const camp = snapshot?.camp;
  const crews: JournalCrewCamp[] = Array.isArray(camp?.crews) ? camp.crews : [];
  const crew = opts.crewId == null ? crews[0] : crews.find((c) => c && (c.crew ?? null) === opts.crewId);
  if (!crew) return catalog;

  const seen = new Set<string>();
  for (const f of Array.isArray(crew.friends) ? crew.friends : []) {
    if (!f || typeof f.id !== "string" || typeof f.name !== "string" || seen.has(f.id)) continue;
    seen.add(f.id);
    catalog.friends.push({ id: f.id, name: f.name, art: typeof f.figure === "string" && f.figure !== "" ? friendArt(f.figure) : null });
  }

  const owned = new Set(Array.isArray(crew.camp?.owned) ? crew.camp.owned : []);
  const placed = crew.camp?.placed && typeof crew.camp.placed === "object" ? Object.values(crew.camp.placed) : [];
  const pieces = new Set<string>();
  for (const id of placed) {
    if (typeof id === "string" && owned.has(id)) pieces.add(id);
  }
  for (const id of [...pieces].sort()) {
    const art = CREW_PIECE_ART.find((p) => p.id === id);
    if (art) catalog.campPieces.push({ id, name: pieceName(id), art: `/assets/${art.path}` });
  }

  const heroes = Array.isArray(snapshot?.heroes) ? snapshot.heroes : [];
  const hero = opts.heroId === undefined ? heroes[0] : heroes.find((h) => h?.id === opts.heroId);
  const buddies = hero && own(camp?.kits, hero.id) ? camp?.kits?.[hero.id]?.buddies : undefined;
  const key = crew.crew ?? "";
  const buddyId = buddies && own(buddies, key) ? buddies[key] : undefined;
  catalog.buddy = catalog.friends.find((f) => f.id === buddyId) ?? null;
  return catalog;
}
