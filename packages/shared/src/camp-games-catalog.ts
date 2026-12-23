/**
 * What the four camp games may draw on (#802, part of #801): the creatures,
 * buddies, visited settings and visible camp pieces a household has earned,
 * read from the adventure book's saved snapshot (`JournalResponse`).
 *
 * Spoiler-safe by construction: an entry is offered only when the snapshot
 * says it is found, owned or placed. A missing, old or malformed part of the
 * snapshot yields less, never the content catalog's everything. Pure, and
 * never changes what it is given.
 *
 * Three kinds of creature stay apart, because the games treat them
 * differently: `household` (Field Guide finds, the household's, whichever crew
 * made them), `crew` friends (this crew's camp), and the selected hero's
 * `buddy` (one of the crew's friends, so it is also in `friends`).
 */

import { hotspotsAt, shownAt, type HotspotRule } from "./camp-edit.js";
import { campPieceName } from "./camp-shop.js";
import type { FieldGuide, FieldGuideEntry } from "./field-guide.js";
import type { JournalResponse } from "./types/protocol.js";

/** Where an item's picture comes from, by the id the art is declared under. */
export type CampGameArt =
  /** A Field Guide entry's picture (`FieldGuideEntry.art`, a site URL). */
  | { kind: "entry"; ref: string }
  /** A camp friend's figure (`cast/<id>`, `entities/<id>`). */
  | { kind: "figure"; ref: string }
  /** A crew piece in the manifest (`camp.crewPieces[].id`). */
  | { kind: "crew-piece"; ref: string };

export interface CampGameItem {
  /** Stable: the canon id, friend id or crew piece id. */
  id: string;
  name: string;
  /** Null when the content names no picture for it. */
  art: CampGameArt | null;
}

export interface CampGameCreature extends CampGameItem {
  source: "household";
}

export interface CampGameFriend extends CampGameItem {
  source: "crew";
  /** Whether it is the selected hero's buddy. */
  buddy: boolean;
}

export interface CampGameBuddy extends CampGameItem {
  source: "buddy";
}

export interface CampGameSetting extends CampGameItem {
  source: "household";
}

export interface CampGamePiece extends CampGameItem {
  source: "crew";
}

export interface CampGameCatalog {
  /** Creatures the household has found in the Field Guide, in canon-id order. */
  creatures: CampGameCreature[];
  /** The chosen crew's friends, in the book's order (the order spare seats fill). */
  friends: CampGameFriend[];
  /** The selected hero's buddy in the chosen crew, or null. */
  buddy: CampGameBuddy | null;
  /** Places (biomes, locations) the household has found. */
  settings: CampGameSetting[];
  /** Pieces the camp shows: the crew's placed picks, each unlocked spot's own piece and finished-campaign trophies. In hotspot order (placed picks by hotspot id when no hotspots are given). */
  pieces: CampGamePiece[];
}

export interface CampGameCatalogRequest {
  /** The saved book. Anything may be missing or malformed (an old save). */
  journal: Partial<JournalResponse> | null | undefined;
  /** The Field Guide content, for names and pictures. Without it no creature or setting can be named, so none is offered. */
  guide: Pick<FieldGuide, "entries"> | null | undefined;
  /** The crew whose camp is played: its id, or null for the household's first crew. */
  crew?: string | null;
  /** The camp catalog's hotspots (`hotspots` of the frame), to find what each spot shows. Absent: only the crew's placed picks. */
  hotspots?: readonly HotspotRule[];
  /** The catalog's trophy pieces: `{ id, campaign }`. Needed to name a finished campaign's trophy. */
  trophies?: readonly { id: string; campaign: string }[];
  /** The selected hero. Absent: no buddy. */
  heroId?: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

function entryItem(id: string, entry: FieldGuideEntry): CampGameItem {
  return { id, name: entry.title, art: isText(entry.art) ? { kind: "entry", ref: entry.art } : null };
}

function foundEntries(journal: Record<string, unknown>, guide: Record<string, unknown>, category: "creatures" | "places"): CampGameItem[] {
  const found = journal["fieldGuide"];
  if (!isRecord(found)) return [];
  const out: CampGameItem[] = [];
  for (const id of Object.keys(found).sort()) {
    const entry = guide[id];
    if (!isRecord(entry) || entry["category"] !== category || !isText(entry["title"])) continue;
    out.push(entryItem(id, entry as unknown as FieldGuideEntry));
  }
  return out;
}

/** Everything a camp game may use, from the saved book. Never throws, never reads the content catalog beyond names and pictures of what was found. */
export function campGameCatalog(request: CampGameCatalogRequest): CampGameCatalog {
  const out: CampGameCatalog = { creatures: [], friends: [], buddy: null, settings: [], pieces: [] };
  const journal = request.journal as unknown;
  if (!isRecord(journal)) return out;
  const guide = isRecord(request.guide) && isRecord(request.guide.entries) ? request.guide.entries : {};

  out.creatures = foundEntries(journal, guide, "creatures").map((i) => ({ ...i, source: "household" as const }));
  out.settings = foundEntries(journal, guide, "places").map((i) => ({ ...i, source: "household" as const }));

  const camp = journal["camp"];
  if (!isRecord(camp)) return out;
  const wanted = request.crew ? request.crew : null;
  const crew = (Array.isArray(camp["crews"]) ? camp["crews"] : []).find((c): c is Record<string, unknown> => isRecord(c) && (isText(c["crew"]) ? c["crew"] : null) === wanted);
  if (!crew) return out;

  // The camp view's own list says which friends the crew has; the book's cards say who they are.
  const view = isRecord(crew["camp"]) ? crew["camp"] : {};
  const held = Array.isArray(view["friends"]) ? new Set(view["friends"].filter(isText)) : null;
  const seen = new Set<string>();
  const friends: CampGameFriend[] = [];
  for (const f of Array.isArray(crew["friends"]) ? crew["friends"] : []) {
    if (!isRecord(f) || !isText(f["id"]) || !isText(f["name"]) || seen.has(f["id"]) || (held && !held.has(f["id"]))) continue;
    seen.add(f["id"]);
    friends.push({ id: f["id"], name: f["name"], art: isText(f["figure"]) ? { kind: "figure", ref: f["figure"] } : null, source: "crew", buddy: false });
  }

  // A buddy counts only for a hero this book still has, and only if the crew still has that friend.
  const heroes = journal["heroes"];
  const heroKnown = Array.isArray(heroes) ? heroes.some((h) => isRecord(h) && h["id"] === request.heroId) : true;
  const kits = isRecord(camp["kits"]) ? camp["kits"] : {};
  const kit = isText(request.heroId) && heroKnown ? kits[request.heroId] : undefined;
  const buddies = isRecord(kit) && isRecord(kit["buddies"]) ? kit["buddies"] : {};
  const buddyId = buddies[wanted ?? ""];
  const buddy = isText(buddyId) ? friends.find((f) => f.id === buddyId) : undefined;
  out.friends = friends.map((f) => (f === buddy ? { ...f, buddy: true } : f));
  if (buddy) out.buddy = { id: buddy.id, name: buddy.name, art: buddy.art ? { ...buddy.art } : null, source: "buddy" };

  const owned = Array.isArray(view["owned"]) ? new Set(view["owned"].filter(isText)) : new Set<string>();
  const placed = isRecord(view["placed"]) ? view["placed"] : {};
  const shown = new Set<string>();
  const add = (id: string, campaign?: string): void => {
    if (shown.has(id)) return;
    shown.add(id);
    out.pieces.push({ id, name: campPieceName(id, campaign), art: { kind: "crew-piece", ref: id }, source: "crew" });
  };
  const hotspots = Array.isArray(request.hotspots) ? request.hotspots.filter((h): h is HotspotRule => isRecord(h) && isText(h.id) && isText(h.kind)) : null;
  if (!hotspots) {
    for (const hotspot of Object.keys(placed).sort()) {
      const id = placed[hotspot];
      if (isText(id) && owned.has(id)) add(id);
    }
    return out;
  }
  // What the camp screen shows: each spot unlocked at the frame stage, in order.
  const stage = typeof view["frameStage"] === "number" ? view["frameStage"] : 1;
  const picks: Record<string, string> = {};
  for (const [spot, id] of Object.entries(placed)) if (isText(id) && owned.has(id)) picks[spot] = id;
  const campaigns = (Array.isArray(view["grownBy"]) ? view["grownBy"] : []).filter(isText);
  const trophyFor = (campaign: string) => (request.trophies ?? []).find((t) => isRecord(t) && t.campaign === campaign && isText(t.id));
  let next = 0;
  for (const h of hotspotsAt(hotspots, stage)) {
    if (h.kind === "trophy") {
      const t = campaigns.map(trophyFor).filter((x) => x !== undefined)[next++];
      if (t) add(t.id, t.campaign);
      continue;
    }
    const id = shownAt(h, picks);
    if (id) add(id);
  }
  return out;
}
