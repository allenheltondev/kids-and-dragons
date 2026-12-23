/**
 * Camp Games: Who Am I? (#808, epic #801). Pure helpers that turn creatures
 * the household has already found into one short guessing round: a few
 * authored clues and two to four pictured choices, exactly one of them the
 * answer.
 *
 * Clues are curated below, grounded in each creature's Field Guide page, and
 * never generated at runtime. A clue that contains a word of its creature's
 * name is dropped, so the clues never say the answer. Nothing here fetches or
 * writes, and the inputs are never mutated; the only randomness is the
 * injected `random` (default `Math.random`).
 */

import type { CampGameEntry } from "./camp-game-catalog";

/** Authored clues by creature id: habitat or behavior, no names, no spoilers. */
export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "I carry my home on my back, and it is built from pieces of something very old.",
    "When I outgrow my home, I leave it standing on the sand for someone smaller.",
    "I arrange spare fragments in spirals along the tideline and never say why.",
  ],
  "creature.cinder_wolf": [
    "My fur is dark as ash, but a faint heat glows beneath it.",
    "I hunt with a pack, lean and quick.",
    "Some people mistake me for a monster, but I am far from home and mostly cold.",
  ],
  "creature.cloud_whale": [
    "I swim through the sky, not the sea.",
    "I follow the same high winds as the drifting islands.",
    "I am far too big to land, and far too gentle to mind.",
  ],
  "creature.embermoth": [
    "My wings are small, gray and smoky, with markings like glowing sparks.",
    "My body is warm to the touch, and I flutter in the mountains.",
    "Thousands of us together look like the mountain's mood.",
  ],
  "creature.jackalope": [
    "I am the fastest animal on the plains, and I want you to know it.",
    "I look like a rabbit, but small branching antlers grow from my head.",
    "I live in open grassland and bolt the moment anything moves.",
  ],
  "creature.echo_hunter": [
    "I have never seen anything in my life.",
    "I map the tunnels underground by listening to every sound.",
    "A crowd of clattering shells is the one noise I cannot bear.",
  ],
  "creature.glassback_crab": [
    "My shell is see-through and made of mineral.",
    "I dig burrows in the foothills and guard them fiercely.",
    "I am patient, large and much misunderstood.",
  ],
  "creature.mosshorn": [
    "Living moss, ferns and flowers grow from my antlers.",
    "I wander the forest, gentle and deer-like.",
    "I tend what grows on my head as seriously as any gardener.",
  ],
  "creature.silver_otter": [
    "My fur sheds water and shines a cool blue-gray.",
    "I keep the river's lost-and-found, and the fee is usually nothing.",
    "I am playful and love to splash along the riverbank.",
  ],
  "creature.snowhorn_goat": [
    "My horns are see-through and the color of ice.",
    "I climb steep, sure-footed slopes high in the mountains.",
    "I am never wrong about an avalanche and will not explain myself.",
  ],
  "creature.reefglider": [
    "I am wide and flat, and I glide through warm water like a kite.",
    "I travel in coordinated groups above the coral.",
    "My colors are bright, and the current does most of my flying.",
  ],
  "creature.frost_wyrm": [
    "I am long and serpentine, and I burrow through deep snow.",
    "I was living in the glacier long before anyone arrived.",
    "I slip through cracks in fractured ice to hunt.",
  ],
};

export type WhoAmIClues = Record<string, string[]>;

export type WhoAmIRound =
  | { ok: true; targetId: string; clues: string[]; choices: CampGameEntry[] }
  | { ok: false; reason: "too-few-finds" | "no-supported-target" | "ambiguous" };

export interface WhoAmIOptions {
  /** Discovered creatures, as the Camp Games catalog lists them. */
  creatures: readonly CampGameEntry[];
  /** Clue table; defaults to `WHO_AM_I_CLUES`. */
  clues?: Readonly<Record<string, readonly string[]>>;
  /** Source of numbers in [0, 1); defaults to `Math.random`. */
  random?: () => number;
  /** Wanted number of choices, clamped to 2 to 4 and to what is available. */
  choiceCount?: number;
  /** Creatures the household has not unlocked; they never appear. */
  lockedIds?: Iterable<string>;
}

export type WhoAmIClueError = { code: "name-leak" | "empty-clue" | "no-clues" | "unknown-creature"; creatureId: string };

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;
const DEFAULT_CHOICES = 3;
const MAX_CLUES = 4;

const words = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Name words of a creature: from its display name and from its id. */
function nameWords(id: string, name?: string): string[] {
  const fromId = id.replace(/^[^.]*\./, "").split(/[_\-\s]+/);
  const all = [...words(name ?? ""), ...fromId.flatMap(words)];
  return [...new Set(all.filter((word) => word.length >= 3))];
}

function leaks(clue: string, banned: readonly string[]): boolean {
  const used = words(clue);
  return banned.some((word) => used.some((w) => w === word || w.startsWith(word)));
}

/** Clues that are real text and say none of the creature's name words, once each. */
function usableClues(list: readonly unknown[] | undefined, id: string, name?: string): string[] {
  if (!Array.isArray(list)) return [];
  const banned = nameWords(id, name);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const clue of list) {
    if (typeof clue !== "string") continue;
    const text = clue.trim();
    if (!text || seen.has(text) || leaks(text, banned)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** Checks a clue table (default: the authored one) for names, blanks and strays. */
export function validateWhoAmIClues(
  clues: Readonly<Record<string, readonly string[]>> = WHO_AM_I_CLUES,
  namesById?: Readonly<Record<string, string>>,
): { ok: boolean; errors: WhoAmIClueError[] } {
  const errors: WhoAmIClueError[] = [];
  for (const [creatureId, list] of Object.entries(clues)) {
    if (namesById && !(creatureId in namesById)) errors.push({ code: "unknown-creature", creatureId });
    const entries: unknown[] = Array.isArray(list) ? list : [];
    if (entries.length === 0) errors.push({ code: "no-clues", creatureId });
    const banned = nameWords(creatureId, namesById?.[creatureId]);
    for (const clue of entries) {
      if (typeof clue !== "string" || !clue.trim()) errors.push({ code: "empty-clue", creatureId });
      else if (leaks(clue, banned)) errors.push({ code: "name-leak", creatureId });
    }
  }
  return { ok: errors.length === 0, errors };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const r = random();
    const j = Math.min(i, Math.max(0, Math.floor(Number.isFinite(r) ? r * (i + 1) : 0)));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function buildWhoAmIRound(options: WhoAmIOptions): WhoAmIRound {
  const random = options.random ?? Math.random;
  const table = options.clues ?? WHO_AM_I_CLUES;
  const locked = new Set(options.lockedIds ?? []);
  const requested = Number.isFinite(options.choiceCount) ? Math.trunc(options.choiceCount as number) : DEFAULT_CHOICES;

  // Eligible: found, unlocked, pictured, one per distinct picture.
  const arts = new Set<string>();
  const eligible: CampGameEntry[] = [];
  const seenIds = new Set<string>();
  for (const entry of options.creatures ?? []) {
    if (!entry || typeof entry.id !== "string" || seenIds.has(entry.id) || locked.has(entry.id)) continue;
    if (typeof entry.art !== "string" || entry.art.length === 0 || arts.has(entry.art)) continue;
    seenIds.add(entry.id);
    arts.add(entry.art);
    eligible.push(entry);
  }
  if (eligible.length < MIN_CHOICES) return { ok: false, reason: "too-few-finds" };

  const clueSets = new Map<string, string[]>();
  for (const entry of eligible) clueSets.set(entry.id, usableClues(table[entry.id], entry.id, entry.name));
  const supported = eligible.filter((entry) => clueSets.get(entry.id)!.length > 0);
  if (supported.length === 0) return { ok: false, reason: "no-supported-target" };

  // A target is fair only when no other eligible creature has all of its clues.
  const fair = supported.filter((entry) => {
    const mine = clueSets.get(entry.id)!;
    return !eligible.some((other) => {
      if (other.id === entry.id) return false;
      const theirs = new Set(clueSets.get(other.id));
      return mine.every((clue) => theirs.has(clue));
    });
  });
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };

  const target = fair[Math.min(fair.length - 1, Math.floor(random() * fair.length) || 0)]!;
  const count = Math.min(Math.max(requested, MIN_CHOICES), MAX_CHOICES, eligible.length);
  const others = shuffled(eligible.filter((entry) => entry.id !== target.id), random).slice(0, count - 1);
  const choices = shuffled([target, ...others], random).map((entry) => ({ ...entry }));
  return { ok: true, targetId: target.id, clues: clueSets.get(target.id)!.slice(0, MAX_CLUES), choices };
}
