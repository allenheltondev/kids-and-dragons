/**
 * "Who Am I?" clues and answer sets (#808, epic #801).
 *
 * The clues are written by hand from what each creature's Field Guide page
 * already says (canon/creatures.yaml: habitat, behavior and lore); nothing is
 * generated at play time. A clue names nobody: not its own creature, and no
 * other creature, person or named place, so it cannot give the answer away or
 * mention something the household has not found. Write for a listener of
 * about eight, and give every creature clues no other creature has.
 *
 * A round is dealt only from the creatures the caller passes in, which is the
 * spoiler-safe catalog's discovered list (`campGameCatalog(...).creatures`,
 * #802). A creature without clues here may be a wrong choice, never the
 * answer. Pure: nothing is fetched or written, and the input is not changed.
 */

import type { CampGameEntry } from "./camp-game-catalog";

export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "I wear a shell that I built out of old fossil pieces.",
    "When I grow too big for my home, a younger one moves in.",
    "I crowd around anything that hums with fresh magic.",
  ],
  "creature.cinder_wolf": [
    "Warm light glows faintly under my ash-dark fur.",
    "I sleep in a big, cozy pile with my pack.",
    "I howl long complaints at the mountain.",
  ],
  "creature.cloud_whale": [
    "I am enormous and gentle, and I swim through the high sky.",
    "I sing long songs when a storm is near.",
    "Little fliers rest in the calm spot behind my fins.",
  ],
  "creature.embermoth": [
    "I gather on warm cracks before the mountain starts to rumble.",
    "My smoky wings glow orange, like drifting sparks.",
    "I like to sit around a traveler's lantern in a polite ring.",
  ],
  "creature.jackalope": [
    "I am small and very fast, and I have little branching antlers.",
    "I love to race wagons down long roads through the grass.",
    "I munch apples that fall from the trees.",
  ],
  "creature.will_o_wisp": [
    "I am a tiny light that floats over the marsh.",
    "I began as a strong memory that got tangled in magic.",
    "I may lead you to a place I remember, even if the path is gone.",
  ],
  "creature.mire_mimic": [
    "I can look like a safe patch of ground, a log, or an old boat.",
    "I lie very still beside busy marsh paths.",
    "Big, loud stomping can make me move away.",
  ],
  "creature.silver_otter": [
    "I love to play in safe, clean river currents.",
    "I keep polished stones and buttons on a shelf under a root.",
    "I sometimes bring back things that people dropped.",
  ],
  "creature.mosshorn": [
    "I look like a deer, and ferns and flowers grow on my antlers.",
    "I walk only where the forest is healthy.",
    "I trade seedlings by gently knocking antlers with my herd.",
  ],
  "creature.snowhorn_goat": [
    "I climb steep mountains on big, sure hooves.",
    "I leave a slope before an avalanche happens.",
    "I like to stand in spots that look impossible to reach.",
  ],
  "creature.reefglider": [
    "I live in warm sea water and have long, glowing fins.",
    "Bright coral patterns cover my broad, flat body.",
    "I circle anything new for one whole afternoon.",
  ],
  "creature.glassback_crab": [
    "My see-through shell sparkles like a gem.",
    "I guard a warm burrow that I dug myself.",
    "I give you one warning before I charge.",
  ],
  "creature.river_drake": [
    "I guard deep pools and the shadows under bridges.",
    "I may block your boat until you pay me a snack.",
    "I remember the faces of people who pass through my water.",
  ],
  "creature.frost_wyrm": [
    "I am long like a snake, and I tunnel through glacier ice.",
    "Sometimes I sleep through a whole season on purpose.",
    "If you leave my tunnel, I stop bothering you.",
  ],
  "creature.echo_hunter": [
    "I have no eyes, so I find my way by listening.",
    "I remember every drip and footstep in my dark tunnels.",
    "Lots of noises all at once make me back away.",
  ],
};

export type WhoAmICreature = Pick<CampGameEntry, "id" | "name" | "art">;

export type WhoAmIRefusal = "too-few-finds" | "no-supported-target" | "ambiguous";

export type WhoAmIRound<T extends WhoAmICreature = CampGameEntry> =
  | { ok: true; targetId: string; clues: string[]; choices: T[] }
  | { ok: false; reason: WhoAmIRefusal };

export interface WhoAmIRoundOptions<T extends WhoAmICreature = CampGameEntry> {
  /** Discovered creatures only: `campGameCatalog(...).creatures`. */
  creatures: readonly T[];
  /** Defaults to the authored `WHO_AM_I_CLUES`. */
  clues?: Readonly<Record<string, readonly string[]>>;
  /** A number in [0, 1), as `Math.random` (the default) gives. */
  random?: () => number;
  /** Two to four; fewer when the household has found fewer. Default four. */
  choiceCount?: number;
  /** Creatures that may not appear at all, as answer or as choice. */
  lockedIds?: Iterable<string>;
}

export type WhoAmIClueErrorCode =
  | "unknown-creature"
  | "no-clues"
  | "blank-clue"
  | "name-leak"
  | "duplicate-clue"
  | "shared-clue";

export interface WhoAmIClueError {
  code: WhoAmIClueErrorCode;
  creatureId: string;
}

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;

/** Words in a name that give nothing away. */
const FILLER = new Set(["a", "an", "and", "o", "of", "the"]);

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** A clue's words alone, so case and punctuation never make two clues differ. */
const clueKey = (clue: string): string => words(clue).join(" ");

/**
 * Whether a clue says part of a name: a name word inside one of its words
 * ("boneyard", "wolves"), or half of a joined name ("moth" for Embermoth).
 */
function leaksName(clue: string, name: string): boolean {
  const parts = words(name).filter((part) => !FILLER.has(part));
  return words(clue).some((word) =>
    [word, word.replace(/s$/, ""), word.replace(/es$/, ""), word.replace(/ves$/, "f")].some((form) =>
      parts.some((part) =>
        part.length < 3
          ? form === part
          : form.includes(part) || (form.length >= 4 && (part.startsWith(form) || part.endsWith(form))),
      ),
    ),
  );
}

/** A creature's clues that can be shown: written, not naming it, each said once. */
function usableClues(written: unknown, name: string): string[] {
  if (!Array.isArray(written)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const clue of written) {
    if (typeof clue !== "string") continue;
    const key = clueKey(clue);
    if (!key || seen.has(key) || leaksName(clue, name)) continue;
    seen.add(key);
    out.push(clue);
  }
  return out;
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * One round: the answer's clues and two to four illustrated choices, exactly
 * one of them the answer. Entries with no picture, and locked ones, are left
 * out; of entries sharing a picture or an id, the first counts. The answer
 * always has a clue no other choosable creature has.
 */
export function buildWhoAmIRound<T extends WhoAmICreature = CampGameEntry>({
  creatures,
  clues = WHO_AM_I_CLUES,
  random = Math.random,
  choiceCount = MAX_CHOICES,
  lockedIds = [],
}: WhoAmIRoundOptions<T>): WhoAmIRound<T> {
  const locked = new Set(lockedIds);
  const ids = new Set<string>();
  const pictures = new Set<string>();
  const eligible: { creature: T; clues: string[] }[] = [];
  for (const creature of creatures) {
    const { id, name, art } = creature;
    if (!art || locked.has(id) || ids.has(id) || pictures.has(art)) continue;
    ids.add(id);
    pictures.add(art);
    eligible.push({ creature, clues: usableClues(Object.hasOwn(clues, id) ? clues[id] : undefined, name) });
  }
  if (eligible.length < MIN_CHOICES) return { ok: false, reason: "too-few-finds" };

  const supported = eligible.filter((entry) => entry.clues.length > 0);
  if (supported.length === 0) return { ok: false, reason: "no-supported-target" };

  // How many choosable creatures each clue describes.
  const holders = new Map<string, number>();
  for (const entry of supported) {
    for (const clue of entry.clues) holders.set(clueKey(clue), (holders.get(clueKey(clue)) ?? 0) + 1);
  }
  const fair = supported.filter((entry) => entry.clues.some((clue) => holders.get(clueKey(clue)) === 1));
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };

  const target = shuffle(fair, random)[0]!;
  const asked = Number.isNaN(choiceCount) ? MAX_CHOICES : Math.floor(choiceCount);
  const count = Math.min(eligible.length, MAX_CHOICES, Math.max(MIN_CHOICES, asked));
  const others = shuffle(eligible.filter((entry) => entry !== target), random).slice(0, count - 1);
  return {
    ok: true,
    targetId: target.creature.id,
    clues: target.clues,
    choices: shuffle([target, ...others], random).map((entry) => ({ ...entry.creature })),
  };
}

/**
 * Checks a set of authored clues. With `namesById` (the Field Guide's titles)
 * every id must be a known creature; without it, names are read from the ids.
 */
export function validateWhoAmIClues(
  clues: Readonly<Record<string, readonly string[]>> = WHO_AM_I_CLUES,
  namesById?: Readonly<Record<string, string>>,
): { ok: boolean; errors: WhoAmIClueError[] } {
  const errors: WhoAmIClueError[] = [];
  const report = (code: WhoAmIClueErrorCode, creatureId: string): void => {
    if (!errors.some((e) => e.code === code && e.creatureId === creatureId)) errors.push({ code, creatureId });
  };
  const firstHolder = new Map<string, string>();
  for (const [creatureId, written] of Object.entries(clues)) {
    const known = namesById && Object.hasOwn(namesById, creatureId) ? namesById[creatureId] : undefined;
    if (namesById && known === undefined) report("unknown-creature", creatureId);
    const name = known ?? creatureId.replace(/^creature\./, "");
    if (!Array.isArray(written) || written.length === 0) {
      report("no-clues", creatureId);
      continue;
    }
    const own = new Set<string>();
    for (const clue of written) {
      const key = typeof clue === "string" ? clueKey(clue) : "";
      if (!key) {
        report("blank-clue", creatureId);
        continue;
      }
      if (leaksName(clue, name)) report("name-leak", creatureId);
      if (own.has(key)) report("duplicate-clue", creatureId);
      own.add(key);
      const holder = firstHolder.get(key);
      if (holder === undefined) firstHolder.set(key, creatureId);
      else if (holder !== creatureId) {
        report("shared-clue", holder);
        report("shared-clue", creatureId);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
