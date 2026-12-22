/**
 * The spoiler-safe catalog every Camp Game reads (#802, epic #801).
 *
 * One pure projection of the saved adventure book (`JournalResponse`, as
 * saved for offline play, docs/spec.md §2.3 and docs/camp.md §7) into the
 * things a game may show: creatures and characters the household has found,
 * settings it has visited, the selected crew's friends and camp pieces, the
 * selected hero's buddy and bag items.
 *
 * Spoiler rule: eligibility comes only from the snapshot. The full content
 * catalogs (the Field Guide, the item catalog, the camp art manifest) are
 * used solely to resolve a name and a picture for an id the snapshot already
 * proves the household has met, owns or carries. An id the snapshot does not
 * contain never appears, however complete the content catalog is, and when a
 * content catalog is missing (not downloaded yet) the pool it would name is
 * empty rather than filled from anywhere else.
 *
 * Old saves are tolerated field by field: a missing camp, kit, hero, crew or
 * collection reads as empty, and a reference the current content no longer
 * knows (a removed creature, piece, friend or item, a buddy who is no longer
 * a friend of the crew) is dropped, never substituted. Asking for a hero or
 * crew the snapshot does not hold yields none, not another hero's or crew's
 * things.
 *
 * Nothing here writes: the snapshot is read, never mutated, and no gameplay
 * state is queued anywhere (epic #801: play never edits the real camp).
 */

import type { FieldGuide, ItemCatalog, JournalResponse } from "@kad/shared";
import { castArtUrl } from "../world/art-paths";
import { campSpots, pieceArt, pieceName } from "../world/camp-scene";
import { campLayoutFor } from "../world/lobby-camp";

export type CampGameEntryKind = "creature" | "character" | "setting" | "friend" | "campPiece" | "item";

/** Where eligibility came from: a household find, the crew's camp, or the hero's own things. */
export type CampGameEntrySource = "household" | "crew" | "hero";

export interface CampGameEntry {
  /** Stable id from the snapshot (canon id, friend id, piece id, item id). */
  id: string;
  kind: CampGameEntryKind;
  name: string;
  /** Site-absolute picture, or null when the content has none for this entry. */
  art: string | null;
  /** An item's icon name, when it has one instead of a picture. */
  icon?: string;
  source: CampGameEntrySource;
  /** Friends only: this friend is the selected hero's buddy in the selected crew. */
  isBuddy?: boolean;
  /** Camp pieces only: it stands in the camp picture now (placed, a frame piece, or a trophy). */
  visible?: boolean;
  /** Camp pieces only: the hotspot it is placed at, or null when it is not placed. */
  placedAt?: string | null;
}

export interface CampGameCatalog {
  /** The hero the catalog was built for, or null when the snapshot holds no such hero. */
  heroId: string | null;
  /** The crew the catalog was built for (null is the household's first crew), or null when absent. */
  crewId: string | null;
  crewName: string | null;
  /** Household finds: discovered creatures. */
  creatures: CampGameEntry[];
  /** Household finds: discovered peoples and named folk. */
  characters: CampGameEntry[];
  /** Household finds: discovered places (visited settings). */
  settings: CampGameEntry[];
  /** The selected crew's friends, the hero's buddy among them flagged `isBuddy`. */
  friends: CampGameEntry[];
  /** The selected hero's buddy in the selected crew, or null. */
  buddy: CampGameEntry | null;
  /** Every camp piece the selected crew owns or shows, visible ones flagged. */
  campPieces: CampGameEntry[];
  /** The subset of `campPieces` standing in the camp picture now. */
  visibleCampPieces: CampGameEntry[];
  /** The selected hero's bag items the item catalog can name. */
  items: CampGameEntry[];
  /**
   * One entry per distinct picture across creatures, characters, friends,
   * camp pieces and items: what a picture-matching game may deal. Entries
   * with no picture (or icon) are left out, and two entries sharing one
   * picture count once, so a pair is never two different names for one image.
   */
  pictures: CampGameEntry[];
}

export interface CampGameCatalogOptions {
  /** Hero to build for; defaults to the snapshot's first hero. */
  heroId?: string;
  /** Crew to build for (`null`: the first crew); defaults to the first crew in the snapshot. */
  crewId?: string | null;
  /** `content/field-guide.json`, for names/art of discovered entries only. Missing: no finds. */
  fieldGuide?: FieldGuide | null;
  /** `content/items.json`, for names/icons of carried items only. Missing: no items. */
  items?: ItemCatalog | null;
}

type Unknown = Record<string, unknown>;

const isRecord = (value: unknown): value is Unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/** Household finds of one kind, in discovery order, intersected with the guide content. */
function finds(
  snapshot: Unknown,
  guide: FieldGuide | null | undefined,
  categories: readonly string[],
  kind: CampGameEntryKind,
): CampGameEntry[] {
  if (!guide || !isRecord(guide.entries) || !isRecord(snapshot["fieldGuide"])) return [];
  const discovered = snapshot["fieldGuide"];
  const out: { entry: CampGameEntry; foundAt: string }[] = [];
  for (const [id, find] of Object.entries(discovered)) {
    const content = guide.entries[id];
    if (!content || !categories.includes(content.category)) continue;
    const name = asString(content.title);
    if (!name || content.id !== id) continue;
    out.push({
      foundAt: isRecord(find) ? (asString(find["foundAt"]) ?? "") : "",
      entry: { id, kind, name, art: asString(content.art), source: "household" },
    });
  }
  out.sort((a, b) => a.foundAt.localeCompare(b.foundAt) || a.entry.id.localeCompare(b.entry.id));
  return out.map(({ entry }) => entry);
}

export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions = {},
): CampGameCatalog {
  const book: Unknown = isRecord(snapshot) ? snapshot : {};

  // The selected hero: the one asked for, else the first. A stale id is none,
  // never another hero (her buddy and bag are hers alone).
  const heroes = asArray(book["heroes"]).filter(isRecord);
  const hero =
    options.heroId === undefined
      ? (heroes.find((h) => asString(h["id"]) !== null) ?? null)
      : (heroes.find((h) => h["id"] === options.heroId) ?? null);
  const heroId = hero ? asString(hero["id"]) : null;

  // The selected crew, likewise: asked-for-and-absent is no crew at all.
  const camp = isRecord(book["camp"]) ? book["camp"] : null;
  const crews = camp ? asArray(camp["crews"]).filter(isRecord) : [];
  const crew =
    options.crewId === undefined
      ? (crews[0] ?? null)
      : (crews.find((c) => (c["crew"] ?? null) === options.crewId) ?? null);
  const crewId = crew ? ((crew["crew"] as string | null | undefined) ?? null) : null;

  // The hero's buddy in this crew, from her kit. A buddy the crew no longer
  // counts as a friend is dropped below, when the friends are resolved.
  const kits = camp && isRecord(camp["kits"]) ? camp["kits"] : {};
  const kit = heroId !== null && isRecord(kits[heroId]) ? kits[heroId] : null;
  const buddies = kit && isRecord(kit["buddies"]) ? kit["buddies"] : {};
  const buddyId = crew ? asString(buddies[crewId ?? ""]) : null;

  const friends: CampGameEntry[] = [];
  if (crew) {
    const seen = new Set<string>();
    for (const raw of asArray(crew["friends"])) {
      if (!isRecord(raw)) continue;
      const id = asString(raw["id"]);
      const name = asString(raw["name"]);
      const figure = asString(raw["figure"]);
      if (!id || !name || !figure || seen.has(id)) continue;
      seen.add(id);
      friends.push({
        id,
        kind: "friend",
        name,
        art: castArtUrl(figure),
        source: "crew",
        isBuddy: id === buddyId,
      });
    }
  }
  const buddy = friends.find((f) => f.isBuddy) ?? null;

  const campPieces: CampGameEntry[] = [];
  if (crew && isRecord(crew["camp"])) {
    const view = crew["camp"];
    const placed: Record<string, string> = {};
    if (isRecord(view["placed"])) {
      for (const [hotspot, pieceId] of Object.entries(view["placed"])) {
        const id = asString(pieceId);
        if (id) placed[hotspot] = id;
      }
    }
    const owned = asArray(view["owned"]).map(asString).filter((id): id is string => id !== null);
    const grownBy = asArray(view["grownBy"]).map(asString).filter((id): id is string => id !== null);
    const frameStage = typeof view["frameStage"] === "number" ? view["frameStage"] : 1;
    // What stands in the picture now, by the camp's own reading (campSpots):
    // placed pieces, the frame's own pieces and one trophy per finished campaign.
    const layout = campLayoutFor(frameStage);
    const visibleIds = new Set<string>(
      layout
        ? campSpots(layout, { placed, grownBy }).flatMap((spot) => (spot.pieceId ? [spot.pieceId] : []))
        : Object.values(placed),
    );
    const placedAt = new Map<string, string>();
    for (const [hotspot, pieceId] of Object.entries(placed)) {
      if (!placedAt.has(pieceId)) placedAt.set(pieceId, hotspot);
    }
    const seen = new Set<string>();
    for (const id of [...owned, ...visibleIds]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const art = pieceArt(id);
      if (!art) continue; // content no longer knows this piece: drop, never substitute
      campPieces.push({
        id,
        kind: "campPiece",
        name: pieceName(id),
        art: `/assets/${art.path}`,
        source: "crew",
        visible: visibleIds.has(id),
        placedAt: placedAt.get(id) ?? null,
      });
    }
  }

  const items: CampGameEntry[] = [];
  if (hero && options.items) {
    const seen = new Set<string>();
    for (const raw of asArray(hero["inventory"])) {
      if (!isRecord(raw)) continue;
      const id = asString(raw["itemId"]);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const def = options.items[id];
      const name = def ? asString(def.name) : null;
      if (!def || !name) continue;
      items.push({
        id,
        kind: "item",
        name,
        art: null,
        ...(asString(def.icon) ? { icon: def.icon } : {}),
        source: "hero",
      });
    }
  }

  const creatures = finds(book, options.fieldGuide, ["creatures"], "creature");
  const characters = finds(book, options.fieldGuide, ["peoples", "folk"], "character");
  const settings = finds(book, options.fieldGuide, ["places"], "setting");

  const pictures: CampGameEntry[] = [];
  const seenPictures = new Set<string>();
  for (const entry of [...creatures, ...characters, ...friends, ...campPieces, ...items]) {
    const picture = entry.art ?? (entry.icon ? `icon:${entry.icon}` : null);
    if (!picture || seenPictures.has(picture)) continue;
    seenPictures.add(picture);
    pictures.push(entry);
  }

  return {
    heroId,
    crewId,
    crewName: crew ? asString(crew["name"]) : null,
    creatures,
    characters,
    settings,
    friends,
    buddy,
    campPieces,
    visibleCampPieces: campPieces.filter((piece) => piece.visible),
    items,
    pictures,
  };
}
