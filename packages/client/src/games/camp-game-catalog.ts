/**
 * What the Camp Games may draw from: the creatures, places, friends and camp
 * pieces one hero and crew have actually earned, read from the saved adventure
 * book (`JournalResponse`). Pure: it reads, never writes or fetches, and it
 * never falls back to the full content catalog, so nothing a household has not
 * found can leak into a game.
 */

import type { CampView, FieldGuide, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { pieceArt, pieceName } from "../world/camp-scene";

export interface CampGameEntry {
  id: string;
  name: string;
  art: string | null;
}

export interface CampGameCatalog {
  /** Household finds: Field Guide creatures the household has discovered. */
  creatures: CampGameEntry[];
  /** Household finds: Field Guide places the household has visited. */
  settings: CampGameEntry[];
  /** The selected crew's friends. */
  friends: CampGameEntry[];
  /** The selected crew's owned pieces that stand in camp. */
  campPieces: CampGameEntry[];
  /** The selected hero's buddy in the selected crew, also listed in `friends`. */
  buddy: CampGameEntry | null;
}

export interface CampGameCatalogOptions {
  heroId?: string;
  crewId?: string | null;
  fieldGuide?: FieldGuide | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = <T>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);

function guideEntries(
  found: unknown,
  guide: FieldGuide | null | undefined,
  category: "creatures" | "places",
): CampGameEntry[] {
  const entries = guide && isRecord(guide.entries) ? guide.entries : null;
  if (!entries || !isRecord(found)) return [];
  const out: CampGameEntry[] = [];
  for (const key of Object.keys(found)) {
    const entry = Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : undefined;
    if (!entry || entry.category !== category || typeof entry.title !== "string") continue;
    out.push({ id: key, name: entry.title, art: typeof entry.art === "string" && entry.art !== "" ? entry.art : null });
  }
  return out;
}

function selectCrew(crews: JournalCrewCamp[], crewId: string | null | undefined): JournalCrewCamp | null {
  const valid = crews.filter(isRecord) as JournalCrewCamp[];
  if (crewId === undefined || crewId === null || crewId === "") {
    return valid.length > 0 ? valid[0]! : null;
  }
  return valid.find((c) => c.crew === crewId) ?? null;
}

export function campGameCatalog(
  snapshot: Partial<JournalResponse> | null | undefined,
  options: CampGameCatalogOptions = {},
): CampGameCatalog {
  const book = isRecord(snapshot) ? snapshot : {};
  const opts = options ?? {};
  const creatures = guideEntries(book.fieldGuide, opts.fieldGuide, "creatures");
  const settings = guideEntries(book.fieldGuide, opts.fieldGuide, "places");

  const camp = isRecord(book.camp) ? book.camp : null;
  const crew = camp ? selectCrew(list(camp.crews), opts.crewId) : null;

  const friends: CampGameEntry[] = [];
  const seenFriends = new Set<string>();
  for (const f of list(crew?.friends)) {
    if (!isRecord(f) || typeof f.id !== "string" || seenFriends.has(f.id)) continue;
    seenFriends.add(f.id);
    friends.push({
      id: f.id,
      name: typeof f.name === "string" ? f.name : f.id,
      art: typeof f.figure === "string" && f.figure !== "" ? f.figure : null,
    });
  }

  const campPieces: CampGameEntry[] = [];
  const view: Partial<CampView> | null = crew && isRecord(crew.camp) ? crew.camp : null;
  if (view) {
    const owned = new Set(list(view.owned));
    const placed = isRecord(view.placed) ? view.placed : {};
    const seen = new Set<string>();
    for (const spot of Object.keys(placed)) {
      const id = placed[spot];
      if (typeof id !== "string" || seen.has(id) || !owned.has(id)) continue;
      const art = pieceArt(id);
      if (!art) continue;
      seen.add(id);
      campPieces.push({ id, name: pieceName(id), art: art.path });
    }
  }

  let buddy: CampGameEntry | null = null;
  if (crew) {
    const heroes = list(book.heroes);
    const heroId = opts.heroId ?? (isRecord(heroes[0]) ? (heroes[0] as { id?: string }).id : undefined);
    const kits = camp && isRecord(camp.kits) ? camp.kits : {};
    const kit = heroId !== undefined && Object.prototype.hasOwnProperty.call(kits, heroId) ? kits[heroId] : undefined;
    const buddies = kit && isRecord(kit.buddies) ? kit.buddies : {};
    const key = crew.crew ?? "";
    const buddyId = Object.prototype.hasOwnProperty.call(buddies, key) ? buddies[key] : undefined;
    buddy = (typeof buddyId === "string" && friends.find((f) => f.id === buddyId)) || null;
    if (buddy) buddy = { ...buddy };
  }

  return { creatures, settings, friends, campPieces, buddy };
}
