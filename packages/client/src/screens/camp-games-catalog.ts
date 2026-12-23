/**
 * What the camp games may draw from: one spoiler-safe reading of the saved
 * adventure book (`JournalResponse`), shared by all of them (#802).
 *
 * Only what the snapshot says has been found, befriended or earned is listed.
 * The content (the Field Guide, the art manifest) is only ever looked up by an
 * id the snapshot already holds, to name and draw it, so a locked entry never
 * comes through, and an empty or old save gives empty lists rather than the
 * whole catalog. A list may well be empty: a game has to cope with that.
 *
 * Three owners, kept apart:
 *
 *   - `household`: the family's Field Guide finds, the same for every crew and hero.
 *   - `crew`: one crew's friends and camp pieces.
 *   - `buddy`: the selected hero's pick among that crew's friends.
 *
 * Pure, and never changes the snapshot: every entry is a new object.
 */

import type { FieldGuide, FieldGuideCategory, JournalResponse } from "@kad/shared";
import { castArtUrl } from "../world/art-paths";
import { pieceArt, pieceName } from "../world/camp-scene";

export interface CampGameEntry {
  /** Stable: a canon id for a household find, else the camp catalog's id. */
  id: string;
  name: string;
  /** A site-absolute picture URL, or null when there is none to draw. */
  art: string | null;
}

export interface CampGameFriend extends CampGameEntry {
  /** The figure the friend is drawn from (`cast/<id>`, `entities/<id>`). */
  figure: string;
}

export interface CampGameCrew {
  /** The crew's id; null for the household's first crew. */
  id: string | null;
  name: string;
  /** In the snapshot's order. The buddy is among them. */
  friends: CampGameFriend[];
  /** The crew's camp pieces the book shows: owned, trophies, and what came with the camp. */
  pieces: CampGameEntry[];
}

export interface CampGamesCatalog {
  household: {
    creatures: CampGameEntry[];
    /** Places (biomes and locations) the family has been to. */
    settings: CampGameEntry[];
  };
  /** Null when the snapshot has no camp, or not the crew asked for. */
  crew: CampGameCrew | null;
  /** Null when the hero has none here, or it is not one of this crew's friends. */
  buddy: CampGameFriend | null;
}

export interface CampGamesSelection {
  /** The saved or fresh book; null before there is one. */
  journal: JournalResponse | null | undefined;
  /** `content/field-guide.json`; null while it is not loaded, and then no household find is listed. */
  guide: FieldGuide | null | undefined;
  /** The hero the book has open. */
  heroId: string | null | undefined;
  /**
   * The crew whose camp is open (null: the household's first crew). Left out,
   * the snapshot's first crew. One the snapshot does not have gives no crew,
   * never another in its place.
   */
  crew?: string | null | undefined;
}

export function campGamesCatalog({ journal, guide, heroId, crew }: CampGamesSelection): CampGamesCatalog {
  const crews = journal?.camp?.crews ?? [];
  const source = crew === undefined ? crews[0] : crews.find((c) => c.crew === crew);

  let selected: CampGameCrew | null = null;
  if (source) {
    const friends = (source.friends ?? []).flatMap((f): CampGameFriend[] =>
      f?.id && f.name && f.figure ? [{ id: f.id, name: f.name, figure: f.figure, art: castArtUrl(f.figure) }] : [],
    );
    const pieceIds = new Set([...(source.camp?.owned ?? []), ...Object.keys(source.sources ?? {})]);
    const pieces = [...pieceIds].sort().flatMap((id): CampGameEntry[] => {
      // A piece this build has no art for is one it cannot name or draw.
      const art = pieceArt(id);
      return art ? [{ id, name: pieceName(id), art: `/assets/${art.path}` }] : [];
    });
    selected = { id: source.crew, name: source.name, friends, pieces };
  }

  // Only a hero the snapshot still has: another hero's buddy never stands in.
  const hero = journal?.heroes?.find((h) => h.id === heroId);
  const buddyId = hero && selected ? journal?.camp?.kits?.[hero.id]?.buddies?.[selected.id ?? ""] : undefined;
  const buddy = selected?.friends.find((f) => f.id === buddyId);

  return {
    household: {
      creatures: finds(journal, guide, "creatures"),
      settings: finds(journal, guide, "places"),
    },
    crew: selected,
    buddy: buddy ? { ...buddy } : null,
  };
}

/** The household's finds of one Field Guide category, by id. A find the content no longer has is left out. */
function finds(
  journal: CampGamesSelection["journal"],
  guide: CampGamesSelection["guide"],
  category: FieldGuideCategory,
): CampGameEntry[] {
  return Object.keys(journal?.fieldGuide ?? {})
    .sort()
    .flatMap((id): CampGameEntry[] => {
      const entry = guide?.entries?.[id];
      return entry?.category === category ? [{ id, name: entry.title, art: entry.art ?? null }] : [];
    });
}
