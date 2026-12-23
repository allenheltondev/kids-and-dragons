/**
 * The spoiler-safe catalog the camp games draw their picks from (#802, part of
 * #801): one pure read of the saved adventure book (`JournalResponse`) that
 * finds the eligible creatures, visited settings, crew friends, visible camp
 * pieces and the selected hero's buddy, so all four games ask the same way.
 *
 * Spoiler safety is the point of the module. Everything comes out of the
 * household's own snapshot — what it has found, which crews it has and what
 * those crews own — and never out of the full content catalog: an
 * undiscovered creature, an unvisited place, another crew's friends and
 * pieces, and a `whereabouts` the save only names are all absent, and a
 * reference that no longer resolves (an old save, a renamed id) is dropped
 * rather than substituted. Empty and missing collections read as empty,
 * never as "everything".
 *
 * The three kinds of thing stay distinct (#801): `creatures` and `settings`
 * are the household's Field Guide finds, `friends` and `campPieces` belong to
 * the selected crew alone, and `buddy` is the selected hero's own pick in
 * that crew's camp — unknown heroes and crews borrow nothing from another.
 *
 * Pure and deterministic: no fetch, no write, no mutation of the inputs, and
 * the same snapshot always answers the same catalog. The games only draw
 * what this returns.
 */

import type { FieldGuide, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { pieceArt, pieceName } from "../world/camp-scene";

/** One pickable thing, as a game lists it: its stable id, display name and art. */
export interface Entry {
  id: string;
  name: string;
  art: string | null;
}

/** What `campGameCatalog` returns: the eligible picks, by kind. */
export interface CampGameCatalog {
  /** The household's discovered creatures (Field Guide category `creatures`). */
  creatures: Entry[];
  /** The household's visited places (Field Guide category `places`). */
  settings: Entry[];
  /** The selected crew's friends, the buddy among them. */
  friends: Entry[];
  /** The selected crew's owned-and-placed pieces — what its camp shows. */
  campPieces: Entry[];
  /** The selected hero's buddy in the selected crew's camp, or null. */
  buddy: Entry | null;
}

/** A figure slug (`cast/bun`, `entities/mosshorn`) as its painting, or null for one the art store cannot have. */
const FIGURE = /^(entities|characters|cast)\/[a-z0-9]+(?:[_-][a-z0-9]+)*$/;

function figureArt(figure: string | undefined): string | null {
  return figure !== undefined && FIGURE.test(figure) ? `/assets/${figure}/assembled.png` : null;
}

/** The crew the options select: the first crew for null/omitted, else the one named; undefined when unknown. */
function selectCrew(crews: readonly JournalCrewCamp[], crewId: string | null | undefined): JournalCrewCamp | undefined {
  if (crewId === null || crewId === undefined) return crews[0];
  return crews.find((crew) => crew.crew === crewId);
}

/**
 * The catalog one saved book offers the camp games. `snapshot` is the book as
 * last read (any part of it may be missing on an old save); `options.heroId`
 * and `options.crewId` select the hero and crew, defaulting to the first of
 * each, and `options.fieldGuide` is the guide content the find ids resolve
 * against — without it no find resolves, and nothing is substituted.
 */
export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: { heroId?: string; crewId?: string | null; fieldGuide?: FieldGuide | null } = {},
): CampGameCatalog {
  // Household finds: only what the snapshot's Field Guide holds, resolved in
  // the guide content. `whereabouts` is never read — a place it names that
  // was never found stays out.
  const creatures: Entry[] = [];
  const settings: Entry[] = [];
  const finds = snapshot?.fieldGuide;
  const guide = options.fieldGuide?.entries;
  if (finds && typeof finds === "object" && guide) {
    for (const id of Object.keys(finds)) {
      const entry = guide[id];
      if (!entry) continue; // a find the content no longer names: dropped, never substituted
      const found: Entry = { id, name: entry.title, art: entry.art ?? null };
      if (entry.category === "creatures") creatures.push(found);
      else if (entry.category === "places") settings.push(found);
    }
  }

  // The selected crew, and only its own friends and pieces. An unknown crew
  // borrows nothing: both stay empty.
  const camp = snapshot?.camp;
  const crews = Array.isArray(camp?.crews) ? camp.crews : [];
  const crew = selectCrew(crews, options.crewId);

  const friends: Entry[] = (crew?.friends ?? []).map((friend) => ({
    id: friend.id,
    name: friend.name,
    art: figureArt(friend.figure),
  }));

  // Owned *and* placed: what the crew's camp actually shows. A frame's
  // default piece is placed but unowned, and a fresh find is owned but not
  // up yet — neither is in. Unknown ids are dropped and duplicates collapse.
  const campPieces: Entry[] = [];
  const view = crew?.camp;
  const owned = Array.isArray(view?.owned) ? view.owned : [];
  const placed = view?.placed && typeof view.placed === "object" ? Object.values(view.placed) : [];
  const isPlaced = new Set(placed);
  for (const id of owned) {
    if (!isPlaced.has(id) || campPieces.some((piece) => piece.id === id)) continue;
    const art = pieceArt(id);
    if (!art) continue;
    campPieces.push({ id, name: pieceName(id), art: `/assets/${art.path}` });
  }

  // The selected hero's buddy in this crew's camp, only while that friend is
  // still the crew's. An unknown hero, a missing kit or a stale buddy id
  // reads as null, never as another hero's or crew's pick.
  const heroes = Array.isArray(snapshot?.heroes) ? snapshot.heroes : [];
  const heroId = options.heroId ?? heroes[0]?.id;
  let buddy: Entry | null = null;
  if (crew && heroId !== undefined) {
    const buddyId = camp?.kits?.[heroId]?.buddies?.[crew.crew ?? ""];
    if (buddyId !== undefined) buddy = friends.find((friend) => friend.id === buddyId) ?? null;
  }

  return { creatures, settings, friends, campPieces, buddy };
}
