/**
 * Camp Game "Who Am I?" (#808, epic #801): short guessing rounds whose answer
 * is one discovered creature.
 *
 * Clues are authored below, grounded in the Field Guide's own descriptions and
 * lore, and never generated at runtime. A clue says what the creature looks
 * like or does, never its name. A round is built only from the creatures the
 * household has found (the Camp Games catalog's `creatures`), so a clue can
 * never spoil a creature that has not been met.
 *
 * Pure: nothing is fetched or written and the inputs are never mutated. All
 * randomness comes from the injected `random` (default `Math.random`).
 */

import type { CampGameEntry } from "./camp-game-catalog";

/** Curated clues per Field Guide creature id, shown in the order written. */
export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "A pale scavenger that lives among old fossils.",
    "It builds its shell out of borrowed fossil fragments.",
    "A younger one moves into a shell an elder has outgrown.",
  ],
  "creature.cinder_wolf": [
    "A lean pack hunter with ash-dark fur.",
    "Heat glows faintly beneath its coat.",
    "Its family sleeps in one pile around a hearth that never quite goes out.",
  ],
  "creature.cloud_whale": [
    "An enormous, gentle swimmer of the high winds.",
    "It follows the same currents as the drifting islands.",
    "It sings long songs about storms.",
  ],
  "creature.embermoth": [
    "A warm-bodied flier with smoky wings and glowing markings.",
    "Its swarms settle near warm cracks before the mountain rumbles.",
    "It circles a traveler's lantern in a polite ring.",
  ],
  "creature.jackalope": [
    "A fast plains animal with small branching antlers.",
    "It looks like a rabbit, but with antlers.",
    "It treats every caravan on the road as a race.",
  ],
  "creature.echo_hunter": [
    "A blind predator that lives underground.",
    "It maps tunnels by sound and tracks movement by listening.",
    "It loves to listen again to its favorite chambers.",
  ],
  "creature.frost_wyrm": [
    "A large serpent of ice that burrows through deep snow.",
    "It coils beneath singing halls to feel low notes through the glacier.",
    "It was living in the glacier before anyone else arrived.",
  ],
  "creature.glassback_crab": [
    "A large burrower with a see-through mineral shell.",
    "It is very territorial about its patch of the foothills.",
    "It arranges a little mineral garden at its burrow mouth.",
  ],
};

export type WhoAmIRefusal = "too-few-finds" | "no-supported-target" | "ambiguous";

export type WhoAmIRound =
  | { ok: true; targetId: string; clues: string[]; choices: CampGameEntry[] }
  | { ok: false; reason: WhoAmIRefusal };

export interface WhoAmIOptions {
  /** Discovered creatures (the catalog's `creatures`). Only these can appear. */
  creatures: readonly CampGameEntry[];
  /** Clue table; defaults to `WHO_AM_I_CLUES`. */
  clues?: Record<string, readonly string[]>;
  /** Returns a number in [0, 1); defaults to `Math.random`. */
  random?: () => number;
  /** Wanted number of choices, clamped to 2-4 and to what is available. Default 3. */
  choiceCount?: number;
  /** Creatures that are locked and must never appear. */
  lockedIds?: readonly string[];
}

export interface WhoAmIClueError {
  code: "name-leak" | "blank-clue" | "duplicate-clue" | "no-clues" | "unknown-creature";
  creatureId: string;
}

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;
const DEFAULT_CHOICES = 3;

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The words of a name worth guarding: letters only, three or more of them. */
function nameWords(name: string): string[] {
  return (name.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 3);
}

function nameFromId(id: string): string {
  return id.replace(/^[^.]*\./, "").replace(/_/g, " ");
}

/** True when the clue contains a word of the name (also as a prefix: "wolves" is not caught, "wolf's" is). */
function leaksName(clue: string, name: string): boolean {
  const lower = clue.toLowerCase();
  const whole = name.toLowerCase().trim();
  if (whole.length >= 3 && lower.includes(whole)) return true;
  return nameWords(name).some((w) => new RegExp(`(^|[^a-z])${escapeRegExp(w)}`).test(lower));
}

const normalize = (clue: string): string => clue.trim().replace(/\s+/g, " ").toLowerCase();

/** Authored clues that check out for one creature: non-blank, no name words, no repeats. */
function usableClues(clues: readonly string[] | undefined, name: string): string[] {
  if (!Array.isArray(clues)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const clue of clues) {
    if (typeof clue !== "string" || normalize(clue) === "") continue;
    if (leaksName(clue, name)) continue;
    const key = normalize(clue);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clue);
  }
  return out;
}

/** Checks a clue table: every clue is present, distinct, and free of its creature's name. */
export function validateWhoAmIClues(
  clues: Record<string, readonly string[]> = WHO_AM_I_CLUES,
  namesById?: Record<string, string>,
): { ok: boolean; errors: WhoAmIClueError[] } {
  const errors: WhoAmIClueError[] = [];
  for (const [creatureId, list] of Object.entries(clues)) {
    if (namesById && typeof namesById[creatureId] !== "string") {
      errors.push({ code: "unknown-creature", creatureId });
    }
    const name = namesById?.[creatureId] ?? nameFromId(creatureId);
    if (!Array.isArray(list) || list.length === 0) {
      errors.push({ code: "no-clues", creatureId });
      continue;
    }
    const seen = new Set<string>();
    for (const clue of list) {
      if (typeof clue !== "string" || normalize(clue) === "") {
        errors.push({ code: "blank-clue", creatureId });
        continue;
      }
      if (leaksName(clue, name)) errors.push({ code: "name-leak", creatureId });
      const key = normalize(clue);
      if (seen.has(key)) errors.push({ code: "duplicate-clue", creatureId });
      seen.add(key);
    }
  }
  return { ok: errors.length === 0, errors };
}

const pickIndex = (random: () => number, length: number): number => {
  const r = random();
  const n = Number.isFinite(r) ? Math.min(Math.max(r, 0), 0.999999999) : 0;
  return Math.floor(n * length);
};

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = pickIndex(random, i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function buildWhoAmIRound(options: WhoAmIOptions): WhoAmIRound {
  const table = options.clues ?? WHO_AM_I_CLUES;
  const random = options.random ?? Math.random;
  const locked = new Set(options.lockedIds ?? []);

  // Discovered, unlocked, illustrated, first of each id; then drop every
  // creature whose picture another one shares (two names for one image).
  const seenIds = new Set<string>();
  const illustrated: CampGameEntry[] = [];
  for (const entry of options.creatures ?? []) {
    if (!entry || typeof entry.id !== "string" || seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    if (locked.has(entry.id) || typeof entry.art !== "string" || entry.art === "") continue;
    illustrated.push(entry);
  }
  const artCount = new Map<string, number>();
  for (const e of illustrated) artCount.set(e.art!, (artCount.get(e.art!) ?? 0) + 1);
  const eligible = illustrated.filter((e) => artCount.get(e.art!) === 1);

  if (eligible.length < MIN_CHOICES) return { ok: false, reason: "too-few-finds" };

  const clueSets = new Map<string, string[]>();
  for (const e of eligible) clueSets.set(e.id, usableClues(table[e.id], e.name));
  const supported = eligible.filter((e) => clueSets.get(e.id)!.length > 0);
  if (supported.length === 0) return { ok: false, reason: "no-supported-target" };

  // A clue another eligible creature also has cannot point at one answer.
  const owners = new Map<string, Set<string>>();
  for (const e of eligible) {
    for (const clue of clueSets.get(e.id)!) {
      const key = normalize(clue);
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key)!.add(e.id);
    }
  }
  const fairClues = (id: string): string[] =>
    clueSets.get(id)!.filter((clue) => owners.get(normalize(clue))!.size === 1);
  const fair = supported.filter((e) => fairClues(e.id).length > 0);
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };

  const target = fair[pickIndex(random, fair.length)]!;
  const wanted = Math.floor(Number.isFinite(options.choiceCount) ? (options.choiceCount as number) : DEFAULT_CHOICES);
  const count = Math.min(Math.max(wanted, MIN_CHOICES), MAX_CHOICES, eligible.length);
  const others = shuffled(
    eligible.filter((e) => e.id !== target.id),
    random,
  ).slice(0, count - 1);
  const choices = shuffled([target, ...others], random).map((e) => ({ ...e }));

  return { ok: true, targetId: target.id, clues: fairClues(target.id), choices };
}
