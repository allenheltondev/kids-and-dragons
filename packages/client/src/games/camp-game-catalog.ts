/**
 * What the four camp games may draw from (#802): the creatures and places the
 * household has found, the selected crew's friends and camp pieces, and the
 * selected hero's buddy, all read off the saved adventure book.
 *
 * Spoiler safety is the rule: an entry is here only because the snapshot names
 * it. The Field Guide, the art manifest and the friends' figures only put a
 * name and a picture to those ids; none of them is ever listed from, so a
 * missing or stale reference leaves a gap and never the whole catalog.
 * `whereabouts` is not read. Pure: nothing is fetched, written or mutated.
 */

import type { FieldGuide, FieldGuideCategory, JournalResponse } from "@kad/shared";
import { castArtUrl } from "../world/art-paths";
import { pieceArt, pieceName } from "../world/camp-scene";

export interface Entry {
  id: string;
  name: string;
  art: string | null;
}

export interface CampGameCatalog {
  /** Household finds, by id: the same whichever hero and crew are selected. */
  creatures: Entry[];
  /** Household finds, by id: the places in the guide. */
  settings: Entry[];
  /** The selected crew's friends, in the book's order, the buddy among them. */
  friends: Entry[];
  /** What the selected crew has up in its camp, by id. */
  campPieces: Entry[];
  /** The selected hero's buddy in the selected crew. */
  buddy: Entry | null;
}

export interface CampGameCatalogOptions {
  /** Omitted: the book's first hero. */
  heroId?: string;
  /** Null or omitted: the book's first crew. */
  crewId?: string | null;
  fieldGuide?: FieldGuide | null;
}

type Snapshot = Partial<JournalResponse> | null | undefined;

const byId = (a: Entry, b: Entry): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The found pages of one category that the guide can still name. */
function finds(snapshot: Snapshot, guide: FieldGuide | null | undefined, category: FieldGuideCategory): Entry[] {
  const entries = guide?.entries ?? {};
  return Object.entries(snapshot?.fieldGuide ?? {})
    .flatMap(([id, find]) => {
      const page = find && Object.hasOwn(entries, id) ? entries[id] : undefined;
      return page?.category === category ? [{ id, name: page.title, art: page.art ?? null }] : [];
    })
    .sort(byId);
}

/**
 * The crew's placed pieces that it owns, or that the camp comes with (the
 * frame's own and the crew's banner, which are never bought or found).
 */
function placedPieces(owned: readonly string[], placed: Readonly<Record<string, string>>): Entry[] {
  return [...new Set(Object.values(placed))]
    .flatMap((id) => {
      const art = pieceArt(id);
      if (!art || !(owned.includes(id) || art.group === "frame" || art.group === "kept")) return [];
      return [{ id, name: pieceName(id), art: `/assets/${art.path}` }];
    })
    .sort(byId);
}

export function campGameCatalog(snapshot: Snapshot, options: CampGameCatalogOptions): CampGameCatalog {
  const { heroId, crewId, fieldGuide } = options;
  // An id the book does not have selects nothing: never somebody else's.
  const hero = heroId === undefined ? snapshot?.heroes?.[0] : snapshot?.heroes?.find((h) => h.id === heroId);
  const crews = snapshot?.camp?.crews ?? [];
  const crew = crewId == null ? crews[0] : crews.find((c) => c.crew === crewId);

  const friends: Entry[] = (crew?.friends ?? []).map((f) => ({ id: f.id, name: f.name, art: f.figure ? castArtUrl(f.figure) : null }));
  const picked = hero && crew ? snapshot?.camp?.kits?.[hero.id]?.buddies?.[crew.crew ?? ""] : undefined;
  const buddy = friends.find((f) => f.id === picked);

  return {
    creatures: finds(snapshot, fieldGuide, "creatures"),
    settings: finds(snapshot, fieldGuide, "places"),
    friends,
    campPieces: placedPieces(crew?.camp?.owned ?? [], crew?.camp?.placed ?? {}),
    buddy: buddy ? { ...buddy } : null,
  };
}
