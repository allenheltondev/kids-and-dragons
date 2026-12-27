/**
 * Who Am I? (#808, epic #801): short guessing rounds about one creature the
 * household has already found.
 *
 * The clues below are authored here and committed like any other content,
 * never written at play time. Each is grounded in the creature's canon entry
 * (canon/creatures.yaml: habitat, behavior and look) and names no creature,
 * place or people, so a clue gives away neither the answer nor anything the
 * household has not met. The story's mysteries (the legendary dragon, the
 * kavari, the restless remains and the loftmire) have no clues on purpose:
 * they can be wrong answers in a round, never the one being guessed.
 *
 * Eligibility is the caller's: pass the discovered creatures
 * (`campGameCatalog(...).creatures`), never the full Field Guide. Nothing here
 * reads the network or writes anything, and no input is mutated.
 */

export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "I wear a shell I put together from old fossil pieces.",
    "When something hums with fresh magic, my whole swarm rushes over to it.",
    "When I outgrow my home, I leave it on the sand for someone younger.",
  ],
  "creature.cinder_wolf": [
    "My pack sleeps in one big, warm heap.",
    "A warm glow hides under my dark, ashy fur.",
    "When the mountain grumbles and my food moves away, my pack wanders onto the roads.",
  ],
  "creature.cloud_whale": [
    "I drift on the high winds that carry islands through the sky.",
    "I sing long songs when a storm is near.",
    "Little fliers can rest in the calm behind my huge fins.",
  ],
  "creature.embermoth": [
    "I gather near warm cracks in the ground before the mountain changes.",
    "I flutter in a polite ring around a traveler's lantern.",
    "I am small and warm, and my smoky wings look like they have sparks on them.",
  ],
  "creature.jackalope": [
    "I love to race wagons along the roads of the open plains.",
    "I hop on rabbit legs and wear a tiny pair of branching antlers.",
    "If you leave your snack alone, I might come to sniff it.",
  ],
  "creature.mosshorn": [
    "Ferns and little flowers grow on my antlers.",
    "I walk the healthy paths of the forest and leave where its magic is hurt.",
    "I stand very still in good light so my garden can bloom.",
  ],
  "creature.snowhorn_goat": [
    "I climb steep, icy mountain ledges on big, sure hooves.",
    "My herd leaves a slope before an avalanche comes.",
    "The points on my head are icy blue, and you can almost see through them.",
  ],
  "creature.silver_otter": [
    "I love to play in clean water and slide down muddy banks.",
    "I keep a shelf of polished stones and lost buttons under a root.",
    "I sometimes give travelers back the things they dropped.",
  ],
  "creature.reefglider": [
    "My friends and I swim in patterns through the warm sea.",
    "The patterns on my back match the coral where I grew up.",
    "I like to circle around while the singers of the cove make music.",
  ],
  "creature.glassback_crab": [
    "My see-through shell shines like a gemstone.",
    "I guard my warm burrow and give one warning before I charge.",
    "I dig with heavy claws in the warm foothills.",
  ],
  "creature.mire_mimic": [
    "I lie very still in the marsh and pretend to be a log or an old boat.",
    "I wait beside busy paths, looking like safe ground.",
    "Fire and hard stomping send me away.",
  ],
  "creature.frost_wyrm": [
    "I dig long tunnels deep inside a glacier.",
    "I guard my nest fiercely, but leave my tunnel and I stop.",
    "My long, scaly body polishes icy walls until they shine like glass.",
  ],
  "creature.river_drake": [
    "I claim a deep pool and stop the boats that try to cross it.",
    "Pay me a snack as a toll and you may pass.",
    "I nap in the shadow of a bridge with one eye open.",
  ],
  "creature.echo_hunter": [
    "I cannot see, so I find my way through dark tunnels by listening.",
    "I remember every drip and footstep in my cave.",
    "Lots of noise all at once makes me back away.",
  ],
  "creature.will_o_wisp": [
    "I am a tiny floating light made from a strong memory.",
    "I replay one moment again and again.",
    "I may lead you toward a place I remember, even if the path is not safe.",
  ],
};

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;

/** A discovered creature, as `campGameCatalog(...).creatures` holds it. */
export interface WhoAmICreature {
  id: string;
  name: string;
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

export interface WhoAmIRoundOptions {
  /** The household's discovered creatures. */
  creatures: readonly WhoAmICreature[];
  /** Defaults to `WHO_AM_I_CLUES`. */
  clues?: Readonly<Record<string, readonly string[]>>;
  /** A number in [0, 1) per call; defaults to `Math.random`. */
  random?: () => number;
  /** Two to four; defaults to four, and never more than there are creatures to show. */
  choiceCount?: number;
  /** Creatures that must not appear at all, as answer or wrong choice. */
  lockedIds?: Iterable<string>;
}

export type WhoAmIClueErrorCode =
  | "unknown-creature"
  | "no-clues"
  | "empty-clue"
  | "name-leak"
  | "duplicate-clue"
  | "shared-clue";

export interface WhoAmIClueError {
  code: WhoAmIClueErrorCode;
  creatureId: string;
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Two clues are the same clue whatever their case, spacing or punctuation. */
const clueKey = (clue: string): string => words(clue).join(" ");

/**
 * Whether a clue says any word of the creature's name or id, at the start of a
 * word so that plurals count ("whales", "wolves"). A lone letter (the "o" of a
 * will-o'-wisp) gives nothing away.
 */
function leaksName(clue: string, creatureId: string, name: string): boolean {
  const slug = creatureId.slice(creatureId.indexOf(".") + 1);
  const stems = [...words(name), ...words(slug)]
    .filter((word) => word.length > 1)
    .flatMap((word) => (word.endsWith("f") ? [word, `${word.slice(0, -1)}ves`] : [word]));
  return words(clue).some((word) => stems.some((stem) => word.startsWith(stem)));
}

/** A creature's clues fit to show: written, not repeated, and not naming it. */
function usableClues(
  clues: Readonly<Record<string, readonly string[]>>,
  creatureId: string,
  name: string,
): string[] {
  const authored: unknown = Object.hasOwn(clues, creatureId) ? clues[creatureId] : undefined;
  if (!Array.isArray(authored)) return [];
  const byKey = new Map<string, string>();
  for (const clue of authored) {
    if (typeof clue !== "string" || leaksName(clue, creatureId, name)) continue;
    const key = clueKey(clue);
    if (key && !byKey.has(key)) byKey.set(key, clue);
  }
  return [...byKey.values()];
}

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * One round: a target with clues that fit no other creature the household
 * could be shown, among two to four creatures with different pictures. Where
 * two creatures share a picture, only the first listed takes part.
 */
export function buildWhoAmIRound({
  creatures,
  clues = WHO_AM_I_CLUES,
  random = Math.random,
  choiceCount = MAX_CHOICES,
  lockedIds = [],
}: WhoAmIRoundOptions): WhoAmIRound {
  const locked = new Set(lockedIds);
  const seenIds = new Set<string>();
  const seenArt = new Set<string>();
  const pool: WhoAmIChoice[] = [];
  for (const { id, name, art } of creatures) {
    if (!art || locked.has(id) || seenIds.has(id) || seenArt.has(art)) continue;
    seenIds.add(id);
    seenArt.add(art);
    pool.push({ id, name, art });
  }
  if (pool.length < MIN_CHOICES) return { ok: false, reason: "too-few-finds" };

  const supported = pool
    .map((creature) => ({ creature, clues: usableClues(clues, creature.id, creature.name) }))
    .filter((candidate) => candidate.clues.length > 0);
  if (supported.length === 0) return { ok: false, reason: "no-supported-target" };

  // How many creatures in the pool each clue describes.
  const uses = new Map<string, number>();
  for (const candidate of supported) {
    for (const clue of candidate.clues) uses.set(clueKey(clue), (uses.get(clueKey(clue)) ?? 0) + 1);
  }
  const fair = supported.filter((candidate) => candidate.clues.every((clue) => uses.get(clueKey(clue)) === 1));
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };

  const target = shuffled(fair, random)[0]!;
  const wanted = Number.isFinite(choiceCount) ? Math.floor(choiceCount) : MAX_CHOICES;
  const count = Math.min(pool.length, Math.max(MIN_CHOICES, Math.min(MAX_CHOICES, wanted)));
  const others = shuffled(
    pool.filter((creature) => creature.id !== target.creature.id),
    random,
  ).slice(0, count - 1);

  return {
    ok: true,
    targetId: target.creature.id,
    clues: target.clues,
    choices: shuffled([target.creature, ...others], random),
  };
}

/**
 * The content gate for the clues. With `namesById` (creature id to Field Guide
 * title) it also rejects an id that names no creature; without it, names are
 * read from the ids.
 */
export function validateWhoAmIClues(
  clues: Readonly<Record<string, readonly string[]>> = WHO_AM_I_CLUES,
  namesById?: Readonly<Record<string, string>>,
): { ok: boolean; errors: WhoAmIClueError[] } {
  const errors: WhoAmIClueError[] = [];
  const owners = new Map<string, Set<string>>();

  for (const [creatureId, authored] of Object.entries(clues)) {
    const report = (code: WhoAmIClueErrorCode) => errors.push({ code, creatureId });
    const known = namesById === undefined || Object.hasOwn(namesById, creatureId);
    if (!creatureId.startsWith("creature.") || !known) report("unknown-creature");
    if (!Array.isArray(authored) || authored.length === 0) {
      report("no-clues");
      continue;
    }
    const name = namesById && Object.hasOwn(namesById, creatureId) ? namesById[creatureId]! : "";
    const seen = new Set<string>();
    for (const clue of authored as readonly unknown[]) {
      const key = typeof clue === "string" ? clueKey(clue) : "";
      if (!key) {
        report("empty-clue");
        continue;
      }
      if (leaksName(clue as string, creatureId, name)) report("name-leak");
      if (seen.has(key)) report("duplicate-clue");
      seen.add(key);
      owners.set(key, (owners.get(key) ?? new Set()).add(creatureId));
    }
  }

  for (const shared of owners.values()) {
    if (shared.size < 2) continue;
    for (const creatureId of shared) errors.push({ code: "shared-clue", creatureId });
  }
  return { ok: errors.length === 0, errors };
}
