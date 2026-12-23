/**
 * Camp Games: Who Am I? (#808, epic #801). Pure round building: short, authored
 * clues about one discovered creature, and two to four pictured choices with
 * exactly one answer.
 *
 * Every clue is written by hand from Field Guide canon (habitat, habits and
 * pastimes); nothing is generated at runtime. A clue never says its creature's
 * name, and a round never offers a creature the household has not found, a
 * locked one, or two choices drawn with the same picture. The inputs are the
 * discovered creatures from the Camp Games catalog (#802); nothing is
 * fetched, written or mutated.
 */

export interface WhoAmICreature {
  id: string;
  name: string;
  /** Site-absolute picture, or null when the content has none. */
  art: string | null;
}

export interface WhoAmIChoice {
  id: string;
  name: string;
  art: string;
}

export type WhoAmIRefusal = "too-few-finds" | "no-supported-target" | "ambiguous";

export type WhoAmIRound =
  | { ok: true; targetId: string; clues: string[]; choices: WhoAmIChoice[] }
  | { ok: false; reason: WhoAmIRefusal };

export interface BuildWhoAmIRoundInput {
  /** Discovered creatures only (the catalog's `creatures`). */
  creatures: readonly WhoAmICreature[];
  /** Clue sets by creature id; defaults to the curated `WHO_AM_I_CLUES`. */
  clues?: Readonly<Record<string, readonly string[]>>;
  /** Returns [0, 1); defaults to `Math.random`. */
  random?: () => number;
  /** Wanted number of choices, clamped to 2 to 4 and to what is available. */
  choiceCount?: number;
  /** Creatures the household has not unlocked for play; never offered. */
  lockedIds?: readonly string[];
}

export type WhoAmIClueErrorCode = "unknown-creature" | "no-clues" | "blank-clue" | "duplicate-clue" | "name-leak";

export interface WhoAmIClueError {
  code: WhoAmIClueErrorCode;
  creatureId: string;
}

export const MIN_CHOICES = 2;
export const MAX_CHOICES = 4;

/** Curated clues, written from the Field Guide pages. Habitat and behavior, never the name. */
export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "I am a pale scavenger that builds my own armor out of loose fossil fragments.",
    "When I outgrow my shell I leave it standing on the sand for a smaller scavenger to move into.",
    "I arrange spare fragments in spirals along the tideline, and I will not say why.",
  ],
  "creature.cinder_wolf": [
    "I am a lean pack hunter with ash-dark fur and a glow of heat under my coat.",
    "My pack sleeps in a stacked pile, and we take turns being on the bottom.",
    "I howl long complaints at the mountain, and dragonling children say they can translate.",
  ],
  "creature.cloud_whale": [
    "I am enormous and gentle, and I swim the high wind currents of the sky.",
    "I follow the drifting islands and let their hanging roots comb along my back.",
    "I sing songs about storms that take three days to finish.",
  ],
  "creature.embermoth": [
    "I am a warm-bodied flier with smoky wings and glowing, ember-like markings.",
    "I spend my whole life migrating from one warm spot to the next.",
    "I crowd around a traveler's lantern in a polite ring, never close enough to singe a wing.",
  ],
  "creature.jackalope": [
    "I am a fast plains animal with a rabbit's ears and small branching antlers.",
    "I treat every caravan on the road as a race, and I always win.",
    "I hold antler-hooking contests over windfall apples, best of five, no biting.",
  ],
  "creature.mosshorn": [
    "I am a gentle forest animal, and living ferns and flowers grow from my antlers.",
    "I stand very still in the best light so my antler flowers will open.",
    "I wade into slow streams and let minnows hide in my antler roots until dusk.",
  ],
  "creature.silver_otter": [
    "I am a playful swimmer with water-shedding, blue-gray fur.",
    "I polish stones in the eddies under bridge pilings and let the current do the work.",
    "I build elaborate mudslides and redesign them every season.",
  ],
  "creature.snowhorn_goat": [
    "I am sure-footed, and my horns are translucent and the color of ice.",
    "I stand on the most impossible point of the mountain for no reason anyone has found.",
    "I leave my shed horn where a traveler will find it, then watch from above.",
  ],
  "creature.river_drake": [
    "I am long-bodied and I claim deep pools, bridge shadows and narrow currents.",
    "I time the caravan line from underwater and surface when it is longest.",
    "I nap in the shadow of a bridge with one eye open, and I call that working.",
  ],
  "creature.reefglider": [
    "I am a bright, flat swimmer that glides through warm reef currents with others like me.",
    "We fly in formation through the reef arches, and a pattern takes a whole tide to finish.",
    "I circle the merfolk song circles, keeping time with my fins.",
  ],
};

const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** A readable name from a canon id: `creature.bone_crawler` is "Bone Crawler". */
const nameFromId = (id: string): string => id.replace(/^[^.]*\./, "").replace(/_/g, " ");

/** True when the clue says the name, or any word of it (3+ letters), or runs the name together. */
function leaksName(clue: string, name: string): boolean {
  const nameWords = words(name).filter((word) => word.length >= 3);
  if (nameWords.length === 0) return false;
  const clueWords = words(clue);
  const stems = (word: string) => [word, `${word}s`, `${word}es`];
  if (nameWords.some((word) => clueWords.some((token) => stems(word).includes(token)))) return true;
  const joined = words(name).join("");
  return joined.length >= 3 && clueWords.join("").includes(joined);
}

const usableClues = (clues: readonly string[] | undefined, name: string): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const clue of Array.isArray(clues) ? clues : []) {
    if (typeof clue !== "string") continue;
    const text = clue.trim();
    if (!text || leaksName(text, name)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
};

export function validateWhoAmIClues(
  clues: Readonly<Record<string, readonly string[]>> = WHO_AM_I_CLUES,
  namesById: Readonly<Record<string, string>> = {},
): { ok: boolean; errors: WhoAmIClueError[] } {
  const errors: WhoAmIClueError[] = [];
  const known = Object.keys(namesById).length > 0;
  for (const [creatureId, list] of Object.entries(clues ?? {})) {
    if (known && !(creatureId in namesById)) errors.push({ code: "unknown-creature", creatureId });
    const name = namesById[creatureId] ?? nameFromId(creatureId);
    if (!Array.isArray(list) || list.length === 0) {
      errors.push({ code: "no-clues", creatureId });
      continue;
    }
    const seen = new Set<string>();
    for (const clue of list) {
      const text = typeof clue === "string" ? clue.trim() : "";
      if (!text) errors.push({ code: "blank-clue", creatureId });
      else if (seen.has(text.toLowerCase())) errors.push({ code: "duplicate-clue", creatureId });
      else if (leaksName(text, name)) errors.push({ code: "name-leak", creatureId });
      seen.add(text.toLowerCase());
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Fisher-Yates over a copy, so the input is never reordered. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const r = random();
    const j = Math.min(i, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function buildWhoAmIRound(input: BuildWhoAmIRoundInput): WhoAmIRound {
  const random = input.random ?? Math.random;
  const clueSets = input.clues ?? WHO_AM_I_CLUES;
  const locked = new Set(input.lockedIds ?? []);
  const wanted = Number.isFinite(input.choiceCount) ? Math.trunc(input.choiceCount as number) : MAX_CHOICES;
  const count = Math.min(MAX_CHOICES, Math.max(MIN_CHOICES, wanted));

  // Eligible: found, unlocked, illustrated, and one entry per picture (first wins).
  const eligible: (WhoAmIChoice & { clues: string[] })[] = [];
  const ids = new Set<string>();
  const arts = new Set<string>();
  for (const creature of input.creatures ?? []) {
    if (!creature || typeof creature.id !== "string" || locked.has(creature.id) || ids.has(creature.id)) continue;
    if (typeof creature.art !== "string" || creature.art.length === 0 || arts.has(creature.art)) continue;
    ids.add(creature.id);
    arts.add(creature.art);
    eligible.push({
      id: creature.id,
      name: creature.name,
      art: creature.art,
      clues: usableClues(clueSets[creature.id], creature.name ?? nameFromId(creature.id)),
    });
  }
  if (eligible.length < MIN_CHOICES) return { ok: false, reason: "too-few-finds" };

  const supported = eligible.filter((c) => c.clues.length > 0);
  if (supported.length === 0) return { ok: false, reason: "no-supported-target" };

  // Fair: keep only the clues no other eligible creature also has; a target with none left is ambiguous.
  const fair = supported
    .map((target) => {
      const others = new Set<string>();
      for (const other of eligible) {
        if (other.id !== target.id) for (const clue of other.clues) others.add(clue.toLowerCase());
      }
      return { target, clues: target.clues.filter((clue) => !others.has(clue.toLowerCase())) };
    })
    .filter((candidate) => candidate.clues.length > 0);
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };

  const pick = fair[Math.min(fair.length - 1, Math.floor(Math.max(0, random()) * fair.length))]!;
  const distractors = shuffled(
    eligible.filter((c) => c.id !== pick.target.id),
    random,
  ).slice(0, Math.min(count, eligible.length) - 1);
  const choices = shuffled([pick.target, ...distractors], random).map(({ id, name, art }) => ({ id, name, art }));
  return { ok: true, targetId: pick.target.id, clues: pick.clues, choices };
}
