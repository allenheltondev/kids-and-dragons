/**
 * The spoiler-safe catalog the camp mini-games draw their subjects from
 * (#802, part of #801): one pure read of the saved adventure book
 * (`JournalResponse`) that gives all four games the same eligible creatures,
 * visited settings, crew friends, the selected hero's buddy and visible camp
 * pieces.
 *
 * Spoiler safety is the point: everything here comes from what the household
 * has already found (`snapshot.fieldGuide` keys) or what the selected crew has
 * already collected (`snapshot.camp`). Nothing is filled in from the full
 * content catalog — an undiscovered creature, an unvisited place, a locked
 * piece or a friend another crew made never appears, and a stale reference
 * (a save from before a rename, a hero or crew that is gone) is dropped
 * rather than resolved against today's content.
 *
 * Pure and deterministic: no fetch, no write, no mutation of the inputs. The
 * same snapshot and options always give the same catalog.
 */

import { campPieceLabel } from "@kad/shared";
import type { FieldGuide, JournalCrewCamp, JournalResponse } from "@kad/shared";

/** One subject a game can draw: its stable id, its display name, and its art. */
export interface Entry {
  id: string;
  name: string;
  /** The art reference: a URL for guide entries, a figure slug for friends, a piece id for camp pieces. */
  art: string | null;
}

/** What `campGameCatalog` returns: the eligible subjects, by bucket. */
export interface CampGameCatalogResult {
  /** Household finds: discovered creatures (`fieldGuide` keys resolving to guide category "creatures"). */
  creatures: Entry[];
  /** Household finds: visited places (`fieldGuide` keys resolving to guide category "places"). */
  settings: Entry[];
  /** The selected crew's friends, the selected hero's buddy among them. */
  friends: Entry[];
  /** The selected crew's owned-and-placed camp pieces. */
  campPieces: Entry[];
  /** The selected hero's buddy in the selected crew's camp, or null. */
  buddy: Entry | null;
}

export interface CampGameCatalogOptions {
  /** The hero whose buddy to read; omitted selects the snapshot's first hero. */
  heroId?: string;
  /** The crew to read; null or omitted selects the first crew. */
  crewId?: string | null;
  /** The Field Guide content the snapshot's finds resolve against. */
  fieldGuide?: FieldGuide | null;
}

/**
 * The catalog, read off the saved book. Unknown hero or crew borrows nothing
 * from another: household finds (creatures, settings) still return, the
 * unavailable crew's friends and pieces are empty, and the buddy is null.
 */
export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions = {},
): CampGameCatalogResult {
  const result: CampGameCatalogResult = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };
  if (!snapshot) return result;

  // Household finds: only what the snapshot's field guide recorded, resolved
  // against the guide content it names. A key that no longer resolves (content
  // moved on) is dropped, never substituted.
  const guide = options.fieldGuide;
  const finds = snapshot.fieldGuide ?? {};
  if (guide?.entries) {
    for (const canonId of Object.keys(finds)) {
      const entry = guide.entries[canonId];
      if (!entry) continue;
      const item: Entry = { id: canonId, name: entry.title, art: entry.art ?? null };
      if (entry.category === "creatures") result.creatures.push(item);
      else if (entry.category === "places") result.settings.push(item);
    }
  }

  // The camp: an old save has none, and then there is nothing crew-scoped to read.
  const camp = snapshot.camp;
  if (!camp) return result;

  // Select the crew. Null or omitted means the first crew; an unknown id
  // selects nothing (its friends and pieces stay empty, the buddy stays null).
  const crews = camp.crews ?? [];
  const crewId = options.crewId;
  const crew: JournalCrewCamp | undefined =
    crewId === null || crewId === undefined ? crews[0] : crews.find((c) => c.crew === crewId);
  if (!crew) return result;

  // The crew's friends, in the order the book lists them.
  const friends = crew.friends ?? [];
  for (const friend of friends) {
    result.friends.push({ id: friend.id, name: friend.name, art: friend.figure });
  }

  // The crew's visible pieces: owned and placed at a hotspot. Owned-but-waiting
  // pieces and other crews' pieces are excluded; unknown ids and duplicates
  // collapse away.
  const view = crew.camp;
  if (view) {
    const owned = new Set(view.owned ?? []);
    const placed = new Set(Object.values(view.placed ?? {}));
    const seen = new Set<string>();
    for (const pieceId of owned) {
      if (!placed.has(pieceId) || seen.has(pieceId)) continue;
      seen.add(pieceId);
      result.campPieces.push({ id: pieceId, name: campPieceLabel(pieceId), art: pieceId });
    }
  }

  // The selected hero's buddy in this crew's camp, only while that friend is
  // still one of the crew's. The buddy also remains in `friends` above.
  const heroId = options.heroId ?? snapshot.heroes?.[0]?.id;
  if (heroId !== undefined) {
    const buddyId = camp.kits?.[heroId]?.buddies?.[crewId ?? ""];
    if (buddyId !== undefined) {
      const buddy = friends.find((f) => f.id === buddyId);
      if (buddy) result.buddy = { id: buddy.id, name: buddy.name, art: buddy.figure };
    }
  }

  return result;
}
