/**
 * What a Camp game may show, read off the saved adventure book (#802; #801).
 *
 * Every game asks here, so they cannot disagree about what a family has found:
 *
 *   - **Household finds** (`creatures`, `settings`): only the Field Guide ids in
 *     the book's own `fieldGuide`, named and pictured by the public guide. The
 *     guide is never listed by itself, and `whereabouts` is never read, so
 *     nothing undiscovered or unvisited can show.
 *   - **Crew friends and pieces** (`friends`, `campPieces`): the selected crew's
 *     only. A piece must be both owned and placed; the frame's own piece counts
 *     as owned on a spot it was placed on.
 *   - **The hero's buddy** (`buddy`): hers in that crew's camp, while the crew
 *     still has that friend. It stays in `friends` too.
 *
 * Pure: no fetch, no write, the inputs left as they were. A missing, old or
 * stale part of the book reads as empty, and a hero or crew the book does not
 * have is never swapped for another.
 */

import type { FieldGuide, FieldGuideCategory, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { castArtUrl } from "../world/art-paths";
import { ALL_HOTSPOTS, pieceArt, pieceName } from "../world/camp-scene";

export interface Entry {
  /** Stable: a canon id, a friend id or a camp piece id. */
  id: string;
  /** Display name. */
  name: string;
  /** Site-absolute picture URL, or null when there is none. */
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
  /** Whose buddy. Omitted: the book's first hero. */
  heroId?: string;
  /** Whose friends and pieces. Null or omitted: the book's first crew. */
  crewId?: string | null;
  /** The public guide (`loadFieldGuide`). Without it no find can be named, so none are listed. */
  fieldGuide?: FieldGuide | null;
}

export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions,
): CampGameCatalog {
  const heroes = snapshot?.heroes ?? [];
  const heroId = options.heroId ?? heroes[0]?.id;
  const hero = heroes.find((h) => h.id === heroId);

  const crews = snapshot?.camp?.crews ?? [];
  const crew = options.crewId == null ? crews[0] : crews.find((c) => c.crew === options.crewId);
  const friends = crew ? friendsOf(crew) : [];

  // Kits key her buddy by crew id, "" for the household's first crew.
  const buddyId = hero && crew ? snapshot?.camp?.kits?.[hero.id]?.buddies?.[crew.crew ?? ""] : undefined;
  const buddy = friends.find((f) => f.id === buddyId);

  const found = snapshot?.fieldGuide ?? {};
  return {
    creatures: findsIn("creatures", found, options.fieldGuide),
    settings: findsIn("places", found, options.fieldGuide),
    friends,
    campPieces: crew ? piecesOf(crew) : [],
    buddy: buddy ? { ...buddy } : null,
  };
}

/** The household's finds of one guide category, by id. */
function findsIn(
  category: FieldGuideCategory,
  found: Partial<JournalResponse["fieldGuide"]>,
  guide: FieldGuide | null | undefined,
): Entry[] {
  const entries = guide?.entries ?? {};
  return Object.keys(found)
    .sort()
    .flatMap((id) => {
      // A key with no find record is still locked.
      if (!found[id] || !Object.hasOwn(entries, id)) return [];
      const entry = entries[id];
      return entry?.category === category ? [{ id, name: entry.title, art: entry.art ?? null }] : [];
    });
}

/** The crew's friends, in the book's order. */
function friendsOf(crew: JournalCrewCamp): Entry[] {
  return unique(crew.friends ?? [], (f) => f.id).map((f) => ({
    id: f.id,
    name: f.name,
    art: f.figure ? castArtUrl(f.figure) : null,
  }));
}

/** The crew's owned pieces standing in its camp, by id. An id the art does not know is dropped. */
function piecesOf(crew: JournalCrewCamp): Entry[] {
  const owned = new Set(crew.camp?.owned ?? []);
  const placed = Object.entries(crew.camp?.placed ?? {})
    .filter(([spot, id]) => owned.has(id) || ALL_HOTSPOTS.some((h) => h.id === spot && h.default === id))
    .map(([, id]) => id);
  return unique(placed, (id) => id)
    .sort()
    .flatMap((id) => {
      const art = pieceArt(id);
      return art ? [{ id, name: pieceName(id), art: `/assets/${art.path}` }] : [];
    });
}

/** The first of each id. */
function unique<T>(items: readonly T[], id: (item: T) => string): T[] {
  const seen = new Map<string, T>();
  for (const item of items) if (!seen.has(id(item))) seen.set(id(item), item);
  return [...seen.values()];
}
