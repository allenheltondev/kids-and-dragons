/**
 * The camp games' shared catalog (#802, part of #801): one spoiler-safe read
 * of the saved adventure book (`GET /api/journal`) that all four camp games
 * draw their eligible creatures, buddies, visited settings and visible camp
 * pieces from.
 *
 * Spoiler safety is the point: everything here comes from what the household
 * has already discovered (`snapshot.fieldGuide`) or already owns (the selected
 * crew's camp), never from the full content catalog. An undiscovered creature,
 * an unvisited place, another crew's friends and pieces, and a stale
 * `whereabouts` must not leak into any game. When a reference is missing —
 * an old save with no `camp`, a guide entry the content no longer carries, a
 * hero or crew id nothing matches — the bucket is empty, not filled from
 * elsewhere.
 *
 * Pure and deterministic: no fetch, no write, no mutation of the inputs, and
 * the same inputs always give the same output.
 */

import { campPieceLabel } from "@kad/shared";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { camp as campManifest } from "../../../../assets/manifest.json";

/** One catalog entry a game can offer: a stable id, a display name, and art. */
export interface Entry {
  id: string;
  name: string;
  art: string | null;
}

/** What the camp games draw from: five buckets, each spoiler-safe by construction. */
export interface CampGameCatalog {
  /** Household finds: discovered creatures, from the Field Guide. */
  creatures: Entry[];
  /** Household finds: visited places, from the Field Guide. */
  settings: Entry[];
  /** The selected crew's friends (which include the selected hero's buddy). */
  friends: Entry[];
  /** The selected crew's owned-and-placed camp pieces. */
  campPieces: Entry[];
  /** The selected hero's buddy in the selected crew's camp, or null. */
  buddy: Entry | null;
}

export interface CampGameCatalogOptions {
  /** The hero whose buddy to read; omitted selects the first hero. */
  heroId?: string;
  /** The crew whose friends and pieces to read; null or omitted selects the first crew. */
  crewId?: string | null;
  /** The Field Guide content, for resolving discovered ids to names and art. */
  fieldGuide?: FieldGuide | null;
}

/** A crew piece as the art manifest declares it (camp-scene.ts `CampArtPiece`). */
interface ManifestCrewPiece {
  id: string;
  path?: string;
}

const CREW_PIECE_ART: readonly ManifestCrewPiece[] =
  ((campManifest as { crewPieces?: ManifestCrewPiece[] }).crewPieces ?? []) as ManifestCrewPiece[];

/** The art url a friend's figure slug resolves to, or null when the slug is not a figure. */
function figureArt(figure: string | undefined): string | null {
  if (!figure) return null;
  const match = /^(entities|characters|cast)\/([a-z0-9]+(?:[_-][a-z0-9]+)*)$/.exec(figure);
  if (!match) return null;
  const [, kind, id] = match;
  return kind === "characters"
    ? `/assets/characters/${id}/fledgling/assembled.png`
    : `/assets/${kind}/${id}/assembled.png`;
}

/** The art url a camp piece's manifest path resolves to, or null when unknown. */
function pieceArt(pieceId: string): string | null {
  const piece = CREW_PIECE_ART.find((p) => p.id === pieceId);
  return piece?.path ? `/assets/${piece.path}` : null;
}

/**
 * The spoiler-safe catalog the camp games share, read off the saved journal
 * snapshot (#802). See the file's header for the rules; in short:
 *
 *   - `creatures` and `settings` list only ids the household's Field Guide
 *     record holds (`snapshot.fieldGuide`) that resolve in the guide content
 *     (`options.fieldGuide.entries`) under the "creatures" and "places"
 *     categories. Nothing undiscovered ever appears, and nothing is borrowed
 *     from the full content catalog when a reference is missing.
 *   - `friends` and `campPieces` come from the selected crew only. An unknown
 *     `crewId` borrows nothing from another crew: both are empty.
 *   - `buddy` is the selected hero's buddy in the selected crew, and only
 *     while that friend is still one of the crew's friends.
 */
export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions = {},
): CampGameCatalog {
  const empty: CampGameCatalog = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };
  if (!snapshot) return empty;

  const guide = options.fieldGuide ?? null;
  const guideEntries = guide?.entries ?? {};

  // Household finds: only what snapshot.fieldGuide records as discovered,
  // resolved through the guide content. A key the guide no longer carries is
  // dropped, never named from elsewhere.
  const creatures: Entry[] = [];
  const settings: Entry[] = [];
  for (const canonId of Object.keys(snapshot.fieldGuide ?? {})) {
    const entry = guideEntries[canonId];
    if (!entry) continue;
    const found: Entry = { id: canonId, name: entry.title, art: entry.art ?? null };
    if (entry.category === "creatures") creatures.push(found);
    else if (entry.category === "places") settings.push(found);
  }

  // The selected crew: `crewId` null or omitted is the first crew (the one
  // whose `crew` is null). An id no crew carries selects nothing.
  const crews = snapshot.camp?.crews ?? [];
  const wantedCrew = options.crewId ?? null;
  const crew = crews.find((c) => (c.crew ?? null) === wantedCrew) ?? null;

  // The selected hero: `heroId` or the first hero. An id no hero carries
  // selects no hero, so no buddy; the household finds above still return.
  const heroes = snapshot.heroes ?? [];
  const heroId = options.heroId ?? heroes[0]?.id;
  const hero = heroId !== undefined ? heroes.find((h) => h.id === heroId) ?? null : null;

  const friends: Entry[] = [];
  const campPieces: Entry[] = [];
  let buddy: Entry | null = null;

  if (crew) {
    for (const friend of crew.friends ?? []) {
      friends.push({ id: friend.id, name: friend.name, art: figureArt(friend.figure) });
    }

    // Owned-and-placed pieces: in `camp.owned` and standing at a hotspot in
    // `camp.placed`. Unknown ids are dropped; a piece placed at two hotspots
    // collapses to one entry.
    const owned = new Set(crew.camp?.owned ?? []);
    const placed = new Set(Object.values(crew.camp?.placed ?? {}));
    const seen = new Set<string>();
    for (const pieceId of owned) {
      if (!placed.has(pieceId) || seen.has(pieceId)) continue;
      seen.add(pieceId);
      campPieces.push({ id: pieceId, name: campPieceLabel(pieceId), art: pieceArt(pieceId) });
    }

    // The buddy: the hero's pick in this crew, only while the friend is
    // still one of the crew's friends (a stale reference reads as none).
    if (hero) {
      const buddyId = snapshot.camp?.kits?.[hero.id]?.buddies?.[wantedCrew ?? ""];
      if (buddyId !== undefined) {
        const card = (crew.friends ?? []).find((f) => f.id === buddyId);
        if (card) buddy = { id: card.id, name: card.name, art: figureArt(card.figure) };
      }
    }
  }

  return { creatures, settings, friends, campPieces, buddy };
}
