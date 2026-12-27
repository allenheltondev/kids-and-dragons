/**
 * "Who Am I?" (#808, epic #801): short guessing rounds about one discovered
 * creature, built from the Field Guide.
 *
 * The clues are authored here, never written at runtime. Each one restates a
 * habitat or a behavior from canon (canon/creatures.yaml) in words an
 * eight-year-old can read alone, and names nothing: not the creature, and not
 * another creature, people or place, which the household may not have found.
 *
 * The creatures a round may use come from the caller, normally
 * `campGameCatalog(...).creatures`, so eligibility stays the saved book's.
 * Everything here is pure: nothing is fetched or written, and no input is
 * mutated.
 */

import type { CampGameEntry } from "./camp-game-catalog";

export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "I build my shell out of old fossil pieces.",
    "I hide from big creatures, but my group swarms anything humming with new magic.",
    "When I outgrow my shell, a younger one of my kind moves in.",
  ],
  "creature.cinder_wolf": [
    "My pack sleeps in one big, warm heap.",
    "A warm glow shows through my ash-dark fur.",
    "When the mountain shakes and food runs low, my pack wanders toward the roads.",
  ],
  "creature.cloud_whale": [
    "I swim the high winds that carry the drifting islands.",
    "When a storm is near, I sing about it.",
    "Small fliers rest in the calm behind my huge fins.",
  ],
  "creature.embermoth": [
    "I gather by warm cracks in the ground before the mountain starts to change.",
    "My dark wings are edged in orange, and my group looks like drifting sparks.",
    "If my group leaves in a big hurry, take it as a warning.",
  ],
  "creature.jackalope": [
    "I hang around well-kept roads through open grassland, where danger is easy to spot.",
    "I love to race wagons, even when they don't know it's a race.",
    "I run from danger, but I can't resist food that nobody is watching.",
  ],
  "creature.mosshorn": [
    "Ferns and little flowers grow on my living antlers.",
    "I follow healthy forest paths and leave places where the magic is hurt.",
  ],
  "creature.snowhorn_goat": [
    "I climb steep, icy mountains on big hooves.",
    "I always leave a slope before it slides, so careful climbers watch where I stand.",
  ],
  "creature.silver_otter": [
    "I keep a secret shelf of polished stones under a root.",
    "I play in safe river currents and sometimes bring back things people drop.",
    "I make mudslides just for the fun of sliding down them.",
  ],
  "creature.reefglider": [
    "My group swims warm sea currents and signals with glowing fins.",
    "When something new shows up, I circle it politely for a whole afternoon.",
  ],
  "creature.glassback_crab": [
    "My see-through shell takes on the colors around me, so people mistake me for treasure.",
    "I guard a warm burrow in the hot foothills.",
    "I warn you before I charge, and I stop chasing once you leave my patch.",
  ],
  "creature.mire_mimic": [
    "I lie very still in the marsh and pretend to be safe ground, a log or a boat.",
    "Hard stomping makes me move somewhere else.",
  ],
  "creature.frost_wyrm": [
    "I dig long tunnels through deep snow and old glacier ice.",
    "Stay out of my tunnel and I will leave you alone.",
  ],
  "creature.river_drake": [
    "I claim a deep pool and may block boats until they toss me food.",
    "I learn faces and boats, and my regulars get waved through.",
  ],
  "creature.echo_hunter": [
    "I live deep underground and cannot see, so I map tunnels by listening.",
    "One repeating sound makes me curious, but lots of noise at once drives me away.",
  ],
  "creature.will_o_wisp": [
    "I am a small floating light that replays one strong memory.",
    "I may lead travelers toward a remembered place, even when the way is not safe.",
  ],
  "creature.restless_remains": [
    "I lie still until something is taken or disturbed, and then I rise.",
    "Put back what was taken, and I lie down again.",
  ],
};

/** What a round needs of a creature; a `CampGameEntry` is one. */
export type WhoAmICreature = Pick<CampGameEntry, "id" | "name" | "art">;

export interface WhoAmIRoundOptions<T extends WhoAmICreature> {
  /** The household's discovered creatures. */
  creatures: readonly T[];
  /** Defaults to `WHO_AM_I_CLUES`. */
  clues?: Record<string, string[]>;
  /** Returns [0, 1), like `Math.random`, which is the default. */
  random?: () => number;
  /** How many pictures to offer: held to 2–4 and to how many there are. Default 4. */
  choiceCount?: number;
  /** Creatures that may not appear at all, as a choice or as the answer. */
  lockedIds?: Iterable<string>;
}

export type WhoAmIRound<T extends WhoAmICreature = WhoAmICreature> =
  | { ok: true; targetId: string; clues: string[]; choices: T[] }
  | { ok: false; reason: "too-few-finds" | "no-supported-target" | "ambiguous" };

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;

/** Lower case, letters and digits only, one space apart. */
const normalize = (text: string): string =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The words of a name a clue may not use. "o" and "the" in a name give nothing away. */
function nameWords(name: string): string[] {
  return normalize(name)
    .split(" ")
    .filter((word) => word.length > 2 && word !== "the");
}

/**
 * Whether a clue uses a word of the name. A word that starts with a name word
 * counts ("whales", "snowy"), as do the plurals that change the stem ("wolves").
 */
function leaksName(clue: string, name: string): boolean {
  const words = normalize(clue).split(" ");
  return nameWords(name).some((part) => {
    const stems = [part];
    if (/fe?$/.test(part)) stems.push(part.replace(/fe?$/, "ves"));
    if (/[^aeiou]y$/.test(part)) stems.push(`${part.slice(0, -1)}ies`);
    if (/[^s]s$/.test(part)) stems.push(part.slice(0, -1));
    return words.some((word) => stems.some((stem) => word.startsWith(stem)));
  });
}

/** Whether a clue says another creature's whole name, or its plural. */
function namesCreature(clue: string, name: string): boolean {
  const whole = normalize(name);
  if (!whole) return false;
  const text = ` ${normalize(clue)} `;
  const forms = [whole, `${whole}s`, whole.replace(/fe?$/, "ves")];
  return forms.some((form) => text.includes(` ${form} `));
}

/** The authored clues of one creature, blank and repeated ones left out. */
function authored(clues: Record<string, string[]>, id: string): string[] {
  const list: unknown = Object.hasOwn(clues, id) ? clues[id] : [];
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.filter((clue): clue is string => {
    if (typeof clue !== "string") return false;
    const key = normalize(clue);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * One round: an answer, its clues and the pictures to choose from.
 *
 * Choices are illustrated creatures that are not locked, one per id and per
 * picture (the first in the given order). The answer is one of them with a
 * clue that names nothing and belongs to no other of them; a clue two share is
 * never shown, and a creature left with none of its own is never the answer.
 */
export function buildWhoAmIRound<T extends WhoAmICreature>(
  options: WhoAmIRoundOptions<T>,
): WhoAmIRound<T> {
  const { creatures, clues = WHO_AM_I_CLUES, random = Math.random, choiceCount = MAX_CHOICES } = options;
  const locked = new Set(options.lockedIds ?? []);

  const ids = new Set<string>();
  const pictures = new Set<string>();
  const eligible: T[] = [];
  for (const creature of creatures) {
    const { id, art } = creature;
    if (!art || locked.has(id) || ids.has(id) || pictures.has(art)) continue;
    ids.add(id);
    pictures.add(art);
    eligible.push(creature);
  }
  if (eligible.length < MIN_CHOICES) return { ok: false, reason: "too-few-finds" };

  const owners = new Map<string, number>();
  for (const { id } of eligible) {
    for (const clue of authored(clues, id)) {
      const key = normalize(clue);
      owners.set(key, (owners.get(key) ?? 0) + 1);
    }
  }

  let supported = false;
  const fair: { creature: T; clues: string[] }[] = [];
  for (const creature of eligible) {
    const usable = authored(clues, creature.id).filter(
      (clue) =>
        !leaksName(clue, creature.name) &&
        !creatures.some((other) => other.id !== creature.id && namesCreature(clue, other.name)),
    );
    if (usable.length === 0) continue;
    supported = true;
    const own = usable.filter((clue) => owners.get(normalize(clue)) === 1);
    if (own.length > 0) fair.push({ creature, clues: own });
  }
  if (!supported) return { ok: false, reason: "no-supported-target" };
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };

  /** A whole number in [0, size), whatever `random` hands back. */
  const roll = (size: number): number => Math.min(size - 1, Math.max(0, Math.floor(random() * size) || 0));
  const shuffled = <V>(list: readonly V[]): V[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = roll(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };

  const wanted = Number.isNaN(choiceCount) ? MAX_CHOICES : Math.floor(choiceCount);
  const count = Math.min(eligible.length, MAX_CHOICES, Math.max(MIN_CHOICES, wanted));
  const target = fair[roll(fair.length)]!;
  const others = shuffled(eligible.filter((creature) => creature !== target.creature)).slice(0, count - 1);

  return {
    ok: true,
    targetId: target.creature.id,
    clues: target.clues,
    choices: shuffled([target.creature, ...others]).map((creature) => ({ ...creature })),
  };
}

export type WhoAmIClueErrorCode =
  | "unknown-creature"
  | "no-clues"
  | "empty-clue"
  | "name-leak"
  | "names-other-creature"
  | "duplicate-clue"
  | "shared-clue";

export interface WhoAmIClueValidation {
  ok: boolean;
  errors: { code: WhoAmIClueErrorCode; creatureId: string }[];
}

/**
 * Checks a clue set as content. With `namesById` (the Field Guide's creature
 * titles) every id must be one of them; without it, names are read from the
 * ids and references are not checked.
 */
export function validateWhoAmIClues(
  clues: Record<string, string[]> = WHO_AM_I_CLUES,
  namesById?: Record<string, string>,
): WhoAmIClueValidation {
  const errors: WhoAmIClueValidation["errors"] = [];
  const fromId = (id: string): string => id.replace(/^creature\./, "").replace(/_/g, " ");
  const names = new Map(
    namesById ? Object.entries(namesById) : Object.keys(clues).map((id) => [id, fromId(id)]),
  );
  const firstOwner = new Map<string, string>();
  const shared = new Set<string>();

  for (const [creatureId, list] of Object.entries(clues)) {
    const report = (code: WhoAmIClueErrorCode) => errors.push({ code, creatureId });
    const name = names.get(creatureId);
    if (name === undefined) report("unknown-creature");
    if (!Array.isArray(list) || list.length === 0) {
      report("no-clues");
      continue;
    }
    const own = new Set<string>();
    for (const clue of list) {
      const key = typeof clue === "string" ? normalize(clue) : "";
      if (!key) {
        report("empty-clue");
        continue;
      }
      if (leaksName(clue, name ?? fromId(creatureId))) report("name-leak");
      if ([...names].some(([id, other]) => id !== creatureId && namesCreature(clue, other))) {
        report("names-other-creature");
      }
      if (own.has(key)) report("duplicate-clue");
      own.add(key);
      const owner = firstOwner.get(key);
      if (owner === undefined) firstOwner.set(key, creatureId);
      else if (owner !== creatureId) {
        // Both sides are at fault, each reported once per clue.
        if (!shared.has(key)) errors.push({ code: "shared-clue", creatureId: owner });
        shared.add(key);
        report("shared-clue");
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
