/**
 * Who Am I? — a Camp Game of fair clues and answer sets (#808, epic #801).
 *
 * One discovered creature is the answer; the party hears authored habitat and
 * behavior clues grounded in canon and picks it from two to four illustrated
 * choices. Everything here is pure and authored: the clues are written by hand
 * from the Field Guide's lore (never generated at runtime), name no creature,
 * and spoil nothing the guide has not already told a household that found the
 * creature.
 *
 * Fairness rules (the issue's "Done when"):
 *
 * - A clue that contains its own creature's name words is dropped, never
 *   shown; a creature left with no usable clue is unsupported and is never the
 *   target (it may still appear as a choice).
 * - Choices are two to four distinct discovered creatures, each with its own
 *   picture (non-null art, no two sharing one image), and exactly one is the
 *   target. Locked ids and duplicate-art entries never appear.
 * - A target whose clue set another eligible creature shares is ambiguous and
 *   skipped; when no fair target remains the round is refused as `ambiguous`.
 * - `choiceCount` is clamped to 2–4 and to what is available.
 * - Ordering is deterministic under the injected `random`, and the target's
 *   position varies across seeds.
 *
 * Pure: no fetch, zero writes, the input is read and never mutated.
 */

import type { CampGameEntry } from "./camp-game-catalog";

/**
 * Curated authored clues, keyed by canon creature id. Each clue is a short
 * habitat or behavior line grounded in the Field Guide entry's lore (hook,
 * pastimes, social, short description). No clue contains its creature's name
 * words; `validateWhoAmIClues` enforces that. Written for the early
 * discoveries first, so a young household can play from its first finds.
 */
export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "Wears a protective shell pieced together from old fossil fragments.",
    "Moves in big clattering groups and swarms anything glowing with fresh magic.",
    "Leaves its old shell standing when it outgrows it, like a hand-me-down coat.",
  ],
  "creature.cinder_wolf": [
    "Runs in packs with banked heat glowing faintly under dark fur.",
    "Sleeps in a stacked pile so the whole pack shares one hearth.",
    "Plays pounce-games with glowing insect swarms; no insect has ever been harmed.",
  ],
  "creature.cloud_whale": [
    "So large it never needs to land.",
    "Swims through the sky on the same high winds the floating islands ride.",
    "Sings storm-songs that take three days to finish; the storm is usually gone by the second verse.",
  ],
  "creature.embermoth": [
    "Small warm-bodied flier with smoky gray wings and glowing markings.",
    "Basks in spirals on sun-warmed stone, in strict order of seniority.",
    "Rides on the backs of pack predators between warm patches, like slow ferries.",
  ],
  "creature.jackalope": [
    "The fastest thing on the plains, and it needs you to know it.",
    "Has small branching antlers on a rabbit-like body.",
    "Races caravans that never agreed to enter the race.",
  ],
  "creature.mosshorn": [
    "A gentle forest walker whose antlers grow living gardens of moss and flowers.",
    "Stands very still in the best light so its antler flowers open.",
    "Trades seedlings by gently knocking antlers together, the way other folk clink mugs.",
  ],
  "creature.silver_otter": [
    "Playful river swimmer with water-shedding blue-gray fur.",
    "Polishes stones in the eddies under bridge pilings, where the current does the work.",
    "Runs elaborate mudslides, redesigned every season and graded harshly by the juveniles.",
  ],
  "creature.snowhorn_goat": [
    "Sure-footed mountain climber with translucent ice-colored points on its head.",
    "Stands on the most impossible ledge available, for no reason anyone has established.",
    "Has never once been wrong about an avalanche, and is not going to start explaining itself now.",
  ],
  "creature.echo_hunter": [
    "Has never seen anything in its life.",
    "Maps tunnels by listening to sound bouncing back off the walls.",
    "Knows the underground dark better than you know your own name.",
  ],
  "creature.will_o_wisp": [
    "A floating light born when a strong memory becomes tangled in marsh magic.",
    "Replays the good part over and over.",
    "Leads anything that cares to follow toward the place it remembers.",
  ],
};

/** The result of building a round: a fair question, or why none could be dealt. */
export type WhoAmIRoundResult =
  | { ok: true; targetId: string; clues: string[]; choices: CampGameEntry[] }
  | { ok: false; reason: "too-few-finds" | "no-supported-target" | "ambiguous" };

export interface WhoAmIRoundOptions {
  /** Discovered creatures from the camp game catalog (eligibility comes from here alone). */
  creatures: readonly CampGameEntry[];
  /** Clue sets by creature id; defaults to {@link WHO_AM_I_CLUES}. */
  clues?: Record<string, string[]>;
  /** Injected randomness (mulberry32 or similar), for deterministic ordering. */
  random?: () => number;
  /** How many choices to deal; clamped to 2–4 and to availability. */
  choiceCount?: number;
  /** Ids that must never appear (already used, set aside, or otherwise locked). */
  lockedIds?: readonly string[];
}

export interface WhoAmIClueError {
  code: "name-leak" | "empty-clues" | "unknown-creature" | "not-a-creature";
  creatureId: string;
}

export interface WhoAmIClueValidation {
  ok: boolean;
  errors: WhoAmIClueError[];
}

/** The name words of a creature, lowercased: every word of its title. */
function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

/** Does this clue contain any of the creature's own name words? */
function leaksName(clue: string, name: string): boolean {
  const words = new Set(nameWords(name));
  const clueWords = new Set(
    clue
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 0),
  );
  for (const word of words) {
    if (clueWords.has(word)) return true;
  }
  return false;
}

/** The usable clues for one creature: authored, non-empty, and naming no name word. */
function usableClues(
  creatureId: string,
  clues: Record<string, string[]>,
  namesById: Record<string, string>,
): string[] {
  const raw = clues[creatureId];
  if (!raw || raw.length === 0) return [];
  const name = namesById[creatureId];
  if (!name) return raw.filter((c) => typeof c === "string" && c.trim().length > 0);
  return raw.filter((c) => typeof c === "string" && c.trim().length > 0 && !leaksName(c, name));
}

/**
 * Validate a clue set: every entry must be a real creature, carry at least one
 * clue, and leak no name word. `namesById` maps creature id to display name;
 * when omitted, name-leak checking is skipped (the ids alone cannot leak).
 */
export function validateWhoAmIClues(
  clues?: Record<string, string[]>,
  namesById?: Record<string, string>,
): WhoAmIClueValidation {
  const errors: WhoAmIClueError[] = [];
  if (!clues) return { ok: true, errors };
  for (const [creatureId, list] of Object.entries(clues)) {
    if (!creatureId.startsWith("creature.")) {
      errors.push({ code: "not-a-creature", creatureId });
      continue;
    }
    if (namesById && !(creatureId in namesById)) {
      errors.push({ code: "unknown-creature", creatureId });
      continue;
    }
    const usable = Array.isArray(list)
      ? list.filter((c) => typeof c === "string" && c.trim().length > 0)
      : [];
    if (usable.length === 0) {
      errors.push({ code: "empty-clues", creatureId });
      continue;
    }
    if (namesById) {
      const name = namesById[creatureId];
      if (name && usable.some((c) => leaksName(c, name))) {
        errors.push({ code: "name-leak", creatureId });
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Fisher-Yates shuffle driven by the injected random; deterministic per seed. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Build one fair Who Am I? round from the household's discovered creatures.
 *
 * Eligibility comes from `creatures` alone (the spoiler-safe catalog): a
 * creature the snapshot does not hold never appears. Among the eligible, a
 * target must have usable clues and must not share its clue set with another
 * eligible creature; choices are drawn from all eligible creatures with
 * distinct art, locked ids excluded.
 */
export function buildWhoAmIRound(options: WhoAmIRoundOptions): WhoAmIRoundResult {
  const {
    creatures,
    clues = WHO_AM_I_CLUES,
    random = Math.random,
    choiceCount,
    lockedIds = [],
  } = options;

  const locked = new Set(lockedIds);
  const namesById: Record<string, string> = {};
  for (const c of creatures) namesById[c.id] = c.name;

  // Eligible: discovered, not locked, illustrated, and the first of its art
  // (two creatures sharing one picture would make an unfair choice pair).
  const seenArt = new Set<string>();
  const eligible: CampGameEntry[] = [];
  for (const c of creatures) {
    if (locked.has(c.id)) continue;
    if (!c.art) continue;
    if (seenArt.has(c.art)) continue;
    seenArt.add(c.art);
    eligible.push(c);
  }

  if (eligible.length < 2) return { ok: false, reason: "too-few-finds" };

  // Supported: eligible creatures with at least one usable clue.
  const cluesById = new Map<string, string[]>();
  for (const c of eligible) {
    const usable = usableClues(c.id, clues, namesById);
    if (usable.length > 0) cluesById.set(c.id, usable);
  }

  if (cluesById.size === 0) return { ok: false, reason: "no-supported-target" };

  // Fair targets: supported creatures whose clue set no other supported
  // creature shares. Two creatures with identical clues would make the
  // question unanswerable, so both are skipped.
  const clueSetKey = (list: string[]): string => [...list].sort().join("");
  const keyCount = new Map<string, number>();
  for (const list of cluesById.values()) {
    const key = clueSetKey(list);
    keyCount.set(key, (keyCount.get(key) ?? 0) + 1);
  }
  const fairTargets = eligible.filter((c) => {
    const list = cluesById.get(c.id);
    if (!list) return false;
    return (keyCount.get(clueSetKey(list)) ?? 0) === 1;
  });

  if (fairTargets.length === 0) return { ok: false, reason: "ambiguous" };

  // Pick the target, then the distractors, then shuffle the whole set. The
  // injected random makes every step deterministic for a seed, and the
  // shuffle moves the target's position across seeds.
  const targetPool = shuffled(fairTargets, random);
  const target = targetPool[0]!;
  const targetClues = cluesById.get(target.id)!;

  const wanted = Math.max(2, Math.min(4, Math.floor(choiceCount ?? 4)));
  const count = Math.min(wanted, eligible.length);

  const distractors = shuffled(
    eligible.filter((c) => c.id !== target.id),
    random,
  ).slice(0, count - 1);

  const choices = shuffled([target, ...distractors], random);

  return { ok: true, targetId: target.id, clues: [...targetClues], choices };
}
