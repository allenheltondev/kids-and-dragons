/**
 * The spoiler-safe catalog the camp mini-games draw from (#802, part of #801):
 * one way for all four games to find the eligible creatures, buddies, visited
 * settings and visible camp pieces, read off the saved adventure book
 * (`JournalResponse`) rather than the full content catalog.
 *
 * Spoiler safety is the point: an entry appears only when the household's own
 * saved book says it was found. The content catalog (`options.fieldGuide`)
 * supplies names and art for ids the book already holds; it is never iterated
 * to fill a bucket, so an undiscovered creature, an unvisited place and a stale
 * `whereabouts` cannot leak in. A missing reference (an id the content no
 * longer ships) is dropped, never substituted.
 *
 * Household finds (`creatures`, `settings`) come from the household's Field
 * Guide and belong to no crew; `friends`, `campPieces` and `buddy` come from
 * the selected crew's camp and the selected hero's kit, so two crews at one
 * household see different friends and pieces. An unknown hero or crew borrows
 * nothing from another: the household finds still return, the unavailable
 * crew's friends and pieces are empty, and the buddy is null.
 *
 * Pure and deterministic: no fetch, no write, no mutation of the inputs, and
 * the same snapshot always yields the same catalog.
 */

import type { FieldGuide, JournalCrewCamp, JournalFriend, JournalResponse } from "@kad/shared";
import { pieceArt, pieceName } from "../world/camp-scene";

/** One entry in a game's catalog: a stable id, a display name, and art or null. */
export interface Entry {
  id: string;
  name: string;
  art: string | null;
}

export interface CampGameCatalog {
  /** Household finds: discovered creatures, from the Field Guide. */
  creatures: Entry[];
  /** Household finds: visited places, from the Field Guide. */
  settings: Entry[];
  /** The selected crew's friends, buddy included. */
  friends: Entry[];
  /** The selected crew's owned-and-placed camp pieces. */
  campPieces: Entry[];
  /** The selected hero's buddy in the selected crew's camp, or null. */
  buddy: Entry | null;
}

export interface CampGameCatalogOptions {
  /** The hero whose kit and buddy to read; omitted selects the first hero. */
  heroId?: string;
  /** The crew whose camp to read; null or omitted selects the first crew. */
  crewId?: string | null;
  /** The content Field Guide, for names and art of ids the book holds. */
  fieldGuide?: FieldGuide | null;
}

/**
 * A friend's figure (`cast/bun`, `entities/mosshorn`) as the art URL the
 * screens draw, built directly so the result is deterministic in every
 * environment (art-paths.ts `castArtUrl` routes through `fitArt`, which
 * depends on the build and the device).
 */
function figureArt(figure: string): string | null {
  const match = /^(entities|characters|cast)\/([a-z0-9]+(?:[_-][a-z0-9]+)*)$/.exec(figure);
  if (!match) return null;
  const [, kind, id] = match;
  return kind === "characters"
    ? `/assets/characters/${id}/fledgling/assembled.png`
    : `/assets/${kind}/${id}/assembled.png`;
}

/** A friend as a catalog entry, preserving its id, name and figure art. */
function friendEntry(friend: JournalFriend): Entry {
  return { id: friend.id, name: friend.name, art: figureArt(friend.figure) };
}

/**
 * The crew the options select: the first crew when `crewId` is null or
 * omitted, else the crew whose id matches. An unknown id selects no crew;
 * it never falls back to another crew's camp.
 */
function selectCrew(camp: JournalResponse["camp"], crewId: string | null | undefined): JournalCrewCamp | null {
  const crews = camp?.crews;
  if (!crews || crews.length === 0) return null;
  if (crewId === null || crewId === undefined) return crews[0] ?? null;
  return crews.find((c) => c.crew === crewId) ?? null;
}

/**
 * The hero the options select: the first hero when `heroId` is omitted, else
 * the hero whose id matches. An unknown id selects no hero.
 */
function selectHero(snapshot: Partial<JournalResponse>, heroId: string | undefined): string | null {
  const heroes = snapshot.heroes;
  if (!heroes || heroes.length === 0) return null;
  if (heroId === undefined) return heroes[0]?.id ?? null;
  return heroes.some((h) => h.id === heroId) ? heroId : null;
}

/**
 * The household's discovered entries of one guide category, in the book's own
 * order. Only ids the saved book holds are read; the content guide supplies
 * the name and art, and an id it no longer resolves is dropped.
 */
function guideEntries(
  snapshot: Partial<JournalResponse>,
  guide: FieldGuide | null | undefined,
  category: "creatures" | "places",
): Entry[] {
  const finds = snapshot.fieldGuide;
  const entries = guide?.entries;
  if (!finds || !entries) return [];
  const out: Entry[] = [];
  for (const id of Object.keys(finds)) {
    const entry = entries[id];
    if (!entry || entry.category !== category) continue;
    out.push({ id, name: entry.title, art: entry.art ?? null });
  }
  return out;
}

/**
 * The selected crew's owned-and-placed pieces: owned pieces that stand at a
 * hotspot, each once, in the order the camp lists them. A piece id the art
 * manifest no longer knows is dropped; frame defaults and other crews'
 * pieces never appear.
 */
function campPieceEntries(crew: JournalCrewCamp | null): Entry[] {
  const camp = crew?.camp;
  if (!camp) return [];
  const placed = new Set(Object.values(camp.placed ?? {}));
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const id of camp.owned ?? []) {
    if (!placed.has(id) || seen.has(id)) continue;
    const art = pieceArt(id);
    if (!art) continue;
    seen.add(id);
    out.push({ id, name: pieceName(id), art: art.path ? `/assets/${art.path}` : null });
  }
  return out;
}

/**
 * The spoiler-safe catalog for the camp games, from the saved adventure book.
 * Tolerates a null snapshot, an old save with no `camp`, empty collections
 * and stale hero, crew, buddy and guide references: every one reads as an
 * empty bucket, never as the full content catalog.
 */
export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions = {},
): CampGameCatalog {
  const book = snapshot ?? {};
  const guide = options.fieldGuide ?? null;

  const creatures = guideEntries(book, guide, "creatures");
  const settings = guideEntries(book, guide, "places");

  const crew = selectCrew(book.camp, options.crewId);
  const heroId = selectHero(book, options.heroId);

  const friends: Entry[] = (crew?.friends ?? []).map(friendEntry);
  const campPieces = campPieceEntries(crew);

  // The buddy is the hero's pick in this crew's camp, kept only while that
  // friend is still one of the crew's; a stale reference reads as no buddy.
  let buddy: Entry | null = null;
  const kit = heroId !== null ? book.camp?.kits?.[heroId] : undefined;
  const buddyId = kit?.buddies?.[crew?.crew ?? ""];
  if (buddyId !== undefined && crew !== null) {
    const friend = crew.friends.find((f) => f.id === buddyId);
    if (friend) buddy = friendEntry(friend);
  }

  return { creatures, settings, friends, campPieces, buddy };
}
