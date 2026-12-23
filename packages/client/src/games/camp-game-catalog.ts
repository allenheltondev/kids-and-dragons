/**
 * The spoiler-safe catalog the camp mini-games draw from (#802): creatures
 * and places the household has found, the selected crew's friends and placed
 * pieces, and the selected hero's buddy, all read from the saved adventure
 * book. Pure: it never mutates its inputs, fetches or writes, and it never
 * falls back to the full content catalog. Anything missing, stale or
 * undiscovered is left out.
 */

import { campPieceLabel } from "@kad/shared";
import type { FieldGuide, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { camp as campManifest } from "../../../../assets/manifest.json";

export interface Entry {
  id: string;
  name: string;
  art: string | null;
}

export interface CampGameCatalog {
  creatures: Entry[];
  settings: Entry[];
  friends: Entry[];
  campPieces: Entry[];
  buddy: Entry | null;
}

export interface CampGameCatalogOptions {
  heroId?: string;
  crewId?: string | null;
  fieldGuide?: FieldGuide | null;
}

interface PieceArt {
  id: string;
  path: string;
  campaign?: string;
}

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

function pieceName(art: PieceArt): string {
  if (art.id === "kept_crew_banner") return "Crew banner";
  if (art.id === "cookfire_pot") return "Cookfire";
  if (art.campaign) return `${art.campaign.charAt(0).toUpperCase()}${art.campaign.slice(1)} trophy`;
  return campPieceLabel(art.id);
}

/** A friend's figure (`cast/<id>`, `entities/<id>`, or a bare entity id) as the screens find its art. */
function figureArt(figure: string): string {
  return figure.startsWith("cast/") || figure.startsWith("entities/") ? `/assets/${figure}/assembled.png` : `/assets/entities/${figure}/assembled.png`;
}

function guideEntries(found: unknown, guide: FieldGuide | null | undefined, category: string): Entry[] {
  if (!isObject(found) || !guide || !isObject(guide.entries)) return [];
  const out: Entry[] = [];
  for (const key of Object.keys(found).sort()) {
    if (!has(guide.entries, key)) continue;
    const entry = guide.entries[key];
    if (!isObject(entry) || entry.category !== category || !isText(entry.title)) continue;
    out.push({ id: key, name: entry.title, art: isText(entry.art) ? entry.art : null });
  }
  return out;
}

function selectCrew(crews: JournalCrewCamp[], crewId: string | null | undefined): JournalCrewCamp | null {
  if (crewId === undefined || crewId === null) return crews[0] ?? null;
  return crews.find((c) => (c.crew ?? "") === crewId) ?? null;
}

export function campGameCatalog(snapshot: Partial<JournalResponse> | null | undefined, options: CampGameCatalogOptions = {}): CampGameCatalog {
  const book: Partial<JournalResponse> = isObject(snapshot) ? snapshot : {};
  const opts = options ?? {};

  const creatures = guideEntries(book.fieldGuide, opts.fieldGuide, "creatures");
  const settings = guideEntries(book.fieldGuide, opts.fieldGuide, "places");

  const camp = isObject(book.camp) ? book.camp : null;
  const crews = camp && Array.isArray(camp.crews) ? camp.crews.filter(isObject) : [];
  const crew = selectCrew(crews, opts.crewId);

  const friends: Entry[] = [];
  const friendById = new Map<string, Entry>();
  if (crew && Array.isArray(crew.friends)) {
    for (const f of crew.friends) {
      if (!isObject(f) || !isText(f.id) || !isText(f.name) || friendById.has(f.id)) continue;
      const entry: Entry = { id: f.id, name: f.name, art: isText(f.figure) ? figureArt(f.figure) : null };
      friendById.set(f.id, entry);
      friends.push(entry);
    }
  }

  const campPieces: Entry[] = [];
  if (crew && isObject(crew.camp)) {
    const owned = new Set(Array.isArray(crew.camp.owned) ? crew.camp.owned : []);
    const placed = new Set(isObject(crew.camp.placed) ? Object.values(crew.camp.placed) : []);
    const arts = (campManifest.crewPieces ?? []) as PieceArt[];
    const seen = new Set<string>();
    for (const art of arts) {
      if (!owned.has(art.id) || !placed.has(art.id) || seen.has(art.id)) continue;
      seen.add(art.id);
      campPieces.push({ id: art.id, name: pieceName(art), art: `/assets/${art.path}` });
    }
  }

  // The hero: the one asked for, else the first. An unknown hero has no buddy.
  const heroes = Array.isArray(book.heroes) ? book.heroes : [];
  const heroId = opts.heroId ?? (isObject(heroes[0]) ? heroes[0].id : undefined);
  const heroKnown = isText(heroId) && (heroes.length === 0 || heroes.some((h) => isObject(h) && h.id === heroId));
  let buddy: Entry | null = null;
  if (crew && heroKnown && camp && isObject(camp.kits) && has(camp.kits, heroId as string)) {
    const kit = camp.kits[heroId as string];
    const buddies = isObject(kit) && isObject(kit.buddies) ? kit.buddies : null;
    const key = crew.crew ?? "";
    const buddyId = buddies && has(buddies, key) ? buddies[key] : undefined;
    if (isText(buddyId)) buddy = friendById.get(buddyId) ?? null;
  }

  return { creatures, settings, friends, campPieces, buddy: buddy ? { ...buddy } : null };
}
