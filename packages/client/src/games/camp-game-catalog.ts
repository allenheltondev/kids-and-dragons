/**
 * What the camp games may draw on (#802, part of #801), read off the saved
 * adventure book (`GET /api/journal`, or the phone's copy of it) and nothing
 * else. One reading for all four games, so none of them can spoil a page.
 *
 *   - `creatures`, `settings`: the household's finds. A Field Guide page shows
 *     only when the book says it was found and the guide still has it.
 *   - `friends`, `campPieces`: one crew's.
 *   - `buddy`: one hero's, in that crew's camp.
 *
 * The guide and the art manifest only name and picture what the snapshot
 * already lists. Neither ever adds to it: a thin, old or stale save gives thin
 * or empty lists. `whereabouts` is not read at all. Pure: nothing is fetched,
 * written or changed.
 */

import type { FieldGuide, FieldGuideCategory, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { castArtUrl } from "../world/art-paths";
import { pieceArt, pieceName } from "../world/camp-scene";

export interface CampGameEntry {
  id: string;
  name: string;
  art: string | null;
}

export interface CampGameCatalog {
  creatures: CampGameEntry[];
  settings: CampGameEntry[];
  friends: CampGameEntry[];
  campPieces: CampGameEntry[];
  buddy: CampGameEntry | null;
}

export interface CampGameOptions {
  /** Whose buddy: absent for the book's first hero. */
  heroId?: string;
  /** Whose friends and pieces: a crew's id, or null (or absent) for the book's first crew. */
  crewId?: string | null;
  fieldGuide?: FieldGuide | null;
}

const byId = (a: CampGameEntry, b: CampGameEntry): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The household's found pages of one guide category. */
function found(finds: JournalResponse["fieldGuide"] | undefined, guide: FieldGuide | null | undefined, category: FieldGuideCategory): CampGameEntry[] {
  const pages = guide?.entries;
  if (!pages) return [];
  return Object.entries(finds ?? {})
    .flatMap(([id, find]) => {
      const page = find && Object.hasOwn(pages, id) ? pages[id] : undefined;
      return page?.category === category && page.title ? [{ id, name: page.title, art: page.art ?? null }] : [];
    })
    .sort(byId);
}

/** A crew's friends, in the book's order. */
function friendsOf(crew: JournalCrewCamp | undefined): CampGameEntry[] {
  const out = new Map<string, CampGameEntry>();
  for (const friend of crew?.friends ?? []) {
    if (!friend?.id || !friend.name) continue;
    out.set(friend.id, { id: friend.id, name: friend.name, art: friend.figure ? castArtUrl(friend.figure) : null });
  }
  return [...out.values()];
}

/** The pieces a crew both owns and has put up. */
function piecesOf(crew: JournalCrewCamp | undefined): CampGameEntry[] {
  const owned = new Set(crew?.camp?.owned ?? []);
  return [...new Set(Object.values(crew?.camp?.placed ?? {}))]
    .flatMap((id) => {
      const art = owned.has(id) ? pieceArt(id) : undefined;
      return art ? [{ id, name: pieceName(id), art: `/assets/${art.path}` }] : [];
    })
    .sort(byId);
}

export function campGameCatalog(snapshot: Partial<JournalResponse> | null | undefined, options: CampGameOptions): CampGameCatalog {
  const { heroId, crewId, fieldGuide } = options;
  const crews = snapshot?.camp?.crews ?? [];
  // An id the book does not have selects nothing: never another crew's, or another hero's.
  const crew = crewId == null ? crews[0] : crews.find((c) => c.crew === crewId);
  const heroes = snapshot?.heroes ?? [];
  const hero = heroId === undefined ? heroes[0] : heroes.find((h) => h.id === heroId);

  const friends = friendsOf(crew);
  const buddyId = crew && hero ? snapshot?.camp?.kits?.[hero.id]?.buddies?.[crew.crew ?? ""] : undefined;
  const buddy = friends.find((f) => f.id === buddyId);

  return {
    creatures: found(snapshot?.fieldGuide, fieldGuide, "creatures"),
    settings: found(snapshot?.fieldGuide, fieldGuide, "places"),
    friends,
    campPieces: piecesOf(crew),
    buddy: buddy ? { ...buddy } : null,
  };
}
