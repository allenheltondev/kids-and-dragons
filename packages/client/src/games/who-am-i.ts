/**
 * Who Am I? — a Camp Game (#808, epic #801) built on the spoiler-safe
 * catalog (#802, camp-game-catalog.ts).
 *
 * A short guessing round: the game reads two or three authored clues about
 * one discovered creature, shows two to four illustrated choices, and the
 * table picks which creature the clues describe. Field Guide knowledge the
 * household already earned becomes the play, so a round never names,
 * shows or hints at anything the snapshot has not proven discovered.
 *
 * Clues are authored here, once, by hand (WHO_AM_I_CLUES) — never generated
 * at runtime. They paraphrase habitat and behavior from the Field Guide
 * lore and avoid names entirely: a clue that contains a name word of its
 * own creature or of any other creature in play is dropped, because it
 * would give the answer away or point at another choice. validateWhoAmIClues
 * runs the same check over a whole clue set, so the curated list is held
 * to it in tests against the real Field Guide names.
 *
 * Fairness rules for a round (buildWhoAmIRound):
 * - Choices are discovered, illustrated creatures: non-null art, distinct
 *   art (two entries sharing one picture never both appear), never a
 *   locked id, exactly one of them the target.
 * - Only a creature with at least one usable clue can be the target; a
 *   creature whose clues are shared (identical clue text) with another
 *   eligible creature is ambiguous and skipped, and when no fair target
 *   remains the round is refused rather than dealt unfair.
 * - choiceCount is clamped to 2..4 and to what is available.
 * - Ordering is deterministic under the injected `random`, and the
 *   target's position varies across seeds.
 *
 * Pure: no fetch, no writes, and the inputs are read, never mutated.
 */

export interface WhoAmICreature {
  id: string;
  name: string;
  /** Site-absolute picture, or null when the content has none. */
  art: string | null;
}

/**
 * Curated, authored clues per creature id, grounded in the Field Guide
 * lore (content/field-guide.json). No runtime generation, no names: every
 * list is validated against the real creature names by
 * validateWhoAmIClues in who-am-i.test.ts.
 */
export const WHO_AM_I_CLUES: Record<string, string[]> = {
  "creature.bone_crawler": [
    "Wears a shell built from fossil fragments, passed down and refitted across many owners.",
    "When it outgrows its home it leaves the whole thing standing on the sand for a younger tenant.",
    "Arranges spare fragments in spirals on the tideline, for no reason anyone has offered.",
  ],
  "creature.cinder_wolf": [
    "Carries banked heat beneath its fur, a shared hearth that never quite goes out.",
    "A sleeping pack is one animal with twelve legs.",
    "Howls at the mountain in long complaints.",
  ],
  "creature.cloud_whale": [
    "An enormous, gentle swimmer that follows the high wind currents.",
    "Sings near storms, not to calm them but about them.",
    "Lets smaller fliers rest in the calm behind its fins, pretending not to notice.",
  ],
  "creature.embermoth": [
    "Hatches in the warm cracks of the hills and migrates from one warmth to the next.",
    "Basks in spirals on freshly warmed rock, in strict order of seniority.",
    "Crowds a traveler's lantern in a polite ring, at exactly the distance where no wings catch.",
  ],
  "creature.frost_wyrm": [
    "A large serpentine ice predator that tunnels through packed snow and ancient ice.",
    "Polishes its tunnel walls to glass with ridged scales, for reasons that may be pride.",
    "Sleeps through entire seasons, on purpose, starting from a good one.",
  ],
  "creature.glassback_crab": [
    "A territorial burrower whose translucent shell refracts whatever color is nearby.",
    "Gives exactly one warning, and holds no grudge afterward.",
    "Keeps a mineral garden at its burrow mouth, arranged to a hereditary taste.",
  ],
  "creature.jackalope": [
    "A fast, long-eared animal with small branching antlers and an attitude.",
    "Treats every road as a racetrack built for it, and always wins on a technicality.",
    "Assembles in perfect silence to watch travelers do absolutely anything at all.",
  ],
  "creature.mosshorn": [
    "Its antlers are living wood, carrying ferns and whole seasons of small flowers.",
    "The forest routes its health through this animal: where it grazes, things are well.",
    "Trades seedlings by gently knocking antlers together, the way other folk clink mugs.",
  ],
  "creature.reefglider": [
    "A bright, manta-like swimmer that glides through warm currents in coordinated groups.",
    "The patterns on its back match the coral it grew up over.",
    "Flies formations through coral arches in patterns that take a whole tide to complete.",
  ],
  "creature.river_drake": [
    "Claims a quiet stretch of water the way other folk claim a trade.",
    "Knows the ferry schedule better than the ferryman and never takes more than the toll.",
    "Naps in a bridge's shadow with one eye open, which it considers being at work.",
  ],
  "creature.silver_otter": [
    "A playful water animal with blue-gray fur that sheds water.",
    "Keeps a hoard-shelf under a root: polished pebbles, dropped buttons, one perfect shell.",
    "Returns lost things to travelers, because returning a thing makes you part of its story.",
  ],
  "creature.snowhorn_goat": [
    "Sure-footed mountain climber with translucent, ice-colored horns.",
    "When a herd abandons a slope, the slope fails within the day, every time.",
    "Leaves winter-shed horn where a traveler finds it, then watches from above.",
  ],
};

export type WhoAmIFailureReason = "too-few-finds" | "no-supported-target" | "ambiguous";

export interface WhoAmIRoundOk<T extends WhoAmICreature = WhoAmICreature> {
  ok: true;
  /** The one choice the clues describe. */
  targetId: string;
  /** The target's usable clues, in authored order. */
  clues: string[];
  /** The illustrated choices, target among them, in play order. */
  choices: T[];
}

export interface WhoAmIRoundFail {
  ok: false;
  reason: WhoAmIFailureReason;
}

export type WhoAmIRound<T extends WhoAmICreature = WhoAmICreature> =
  | WhoAmIRoundOk<T>
  | WhoAmIRoundFail;

export interface BuildWhoAmIRoundOptions<T extends WhoAmICreature = WhoAmICreature> {
  /** Discovered creatures (the catalog's household finds), in discovery order. */
  creatures: readonly T[];
  /**
   * Extra or replacement clues per creature id. A passed list replaces the
   * curated list for that id; ids not passed keep their curated clues.
   */
  clues?: Record<string, string[]>;
  /** Injected randomness, [0, 1). Defaults to Math.random. */
  random?: () => number;
  /** Wanted number of choices; clamped to 2..4 and to availability. Default 3. */
  choiceCount?: number;
  /** Ids that never appear, as target or choice. */
  lockedIds?: readonly string[];
}

export type WhoAmIClueErrorCode = "unknown-creature" | "no-clues" | "empty-clue" | "name-leak";

export interface WhoAmIClueError {
  code: WhoAmIClueErrorCode;
  creatureId: string;
}

export interface WhoAmIClueValidation {
  ok: boolean;
  errors: WhoAmIClueError[];
}

/** Name words are whole words of at least three letters, lowercased. */
const MIN_NAME_WORD = 3;

function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= MIN_NAME_WORD);
}

function clueWords(clue: string): Set<string> {
  return new Set(clue.toLowerCase().split(/[^a-z0-9]+/));
}

/** Every name word of every name, the words a clue may never contain. */
function leakWordsOf(names: Iterable<string>): Set<string> {
  const words = new Set<string>();
  for (const name of names) {
    for (const word of nameWords(name)) words.add(word);
  }
  return words;
}

/**
 * A clue leaks when it contains, as a whole word, a name word of its own
 * creature or of any other creature whose name is known. Naming another
 * choice is as unfair as naming the answer, so both are dropped.
 */
function clueLeaks(clue: string, leakWords: ReadonlySet<string>): boolean {
  if (leakWords.size === 0) return false;
  const words = clueWords(clue);
  for (const word of leakWords) {
    if (words.has(word)) return true;
  }
  return false;
}

/** The clues of one creature that may be shown: non-blank, name-free. */
function usableClues(
  id: string,
  clues: Record<string, string[]>,
  leakWords: ReadonlySet<string>,
): string[] {
  const list = clues[id];
  if (!Array.isArray(list)) return [];
  return list.filter(
    (clue): clue is string =>
      typeof clue === "string" && clue.trim().length > 0 && !clueLeaks(clue, leakWords),
  );
}

/** [0, 1) mapped to a safe index, whatever the injected random returns. */
function indexOf(random: () => number, length: number): number {
  return Math.max(0, Math.min(Math.floor(random() * length), length - 1));
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = indexOf(random, i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function clampChoiceCount(choiceCount: number | undefined): number {
  if (typeof choiceCount !== "number" || !Number.isFinite(choiceCount)) return 3;
  return Math.max(2, Math.min(4, Math.floor(choiceCount)));
}

/**
 * Deal one fair round, or refuse with a reason. See the module comment
 * for the fairness rules. Deterministic under the injected `random`;
 * reads its inputs, never mutates them.
 */
export function buildWhoAmIRound<T extends WhoAmICreature>(
  options: BuildWhoAmIRoundOptions<T>,
): WhoAmIRound<T> {
  const { creatures, random = Math.random, lockedIds = [] } = options;
  const clues: Record<string, string[]> = { ...WHO_AM_I_CLUES, ...(options.clues ?? {}) };
  const locked = new Set(lockedIds);

  // Names of every creature in play, locked or not: a clue may name none
  // of them, discovered or withheld.
  const names: string[] = [];
  for (const creature of creatures) {
    if (creature && typeof creature.name === "string") names.push(creature.name);
  }
  const leakWords = leakWordsOf(names);

  // The eligible pool: unlocked, illustrated, one entry per distinct
  // picture, no repeated id. First occurrence wins, in discovery order.
  const eligible: T[] = [];
  const seenIds = new Set<string>();
  const seenArt = new Set<string>();
  for (const creature of creatures) {
    if (!creature || typeof creature.id !== "string") continue;
    if (locked.has(creature.id) || seenIds.has(creature.id)) continue;
    const art = typeof creature.art === "string" && creature.art.length > 0 ? creature.art : null;
    if (art === null || seenArt.has(art)) continue;
    seenIds.add(creature.id);
    seenArt.add(art);
    eligible.push(creature);
  }

  if (eligible.length < 2) return { ok: false, reason: "too-few-finds" };

  const usable = new Map<string, string[]>();
  for (const creature of eligible) {
    usable.set(creature.id, usableClues(creature.id, clues, leakWords));
  }

  // A target needs at least one usable clue of its own.
  const supported = eligible.filter((creature) => (usable.get(creature.id) ?? []).length > 0);
  if (supported.length === 0) return { ok: false, reason: "no-supported-target" };

  // A target whose clue text another eligible creature also claims would
  // be guessable as either; skip it, and refuse when none is fair.
  const fair = supported.filter((target) => {
    const mine = new Set(usable.get(target.id) ?? []);
    return !eligible.some(
      (other) =>
        other.id !== target.id && (usable.get(other.id) ?? []).some((clue) => mine.has(clue)),
    );
  });
  if (fair.length === 0) return { ok: false, reason: "ambiguous" };

  const target = fair[indexOf(random, fair.length)]!;
  const size = Math.min(clampChoiceCount(options.choiceCount), eligible.length);
  const others = shuffled(
    eligible.filter((creature) => creature.id !== target.id),
    random,
  );
  const choices = shuffled([target, ...others.slice(0, size - 1)], random);

  return {
    ok: true,
    targetId: target.id,
    clues: [...(usable.get(target.id) ?? [])],
    choices: choices.map((choice) => ({ ...choice })),
  };
}

/**
 * Check a clue set against the names it will be played with. `clues`
 * defaults to the curated WHO_AM_I_CLUES; `namesById` maps creature id to
 * display name and, when given, also decides which ids are known at all.
 * A clue leaks when it contains a name word of its own creature or of any
 * other named creature. Without `namesById` only the structural checks
 * run. Pure: reads, never mutates.
 */
export function validateWhoAmIClues(
  clues: Record<string, string[]> = WHO_AM_I_CLUES,
  namesById?: Record<string, string>,
): WhoAmIClueValidation {
  const errors: WhoAmIClueError[] = [];
  const names = namesById ?? {};
  const leakWords = leakWordsOf(
    Object.values(names).filter((name): name is string => typeof name === "string"),
  );

  for (const [id, list] of Object.entries(clues ?? {})) {
    if (namesById && !(id in names)) {
      errors.push({ code: "unknown-creature", creatureId: id });
      continue;
    }
    if (!Array.isArray(list) || list.length === 0) {
      errors.push({ code: "no-clues", creatureId: id });
      continue;
    }
    for (const clue of list) {
      if (typeof clue !== "string" || clue.trim().length === 0) {
        errors.push({ code: "empty-clue", creatureId: id });
        continue;
      }
      if (clueLeaks(clue, leakWords)) {
        errors.push({ code: "name-leak", creatureId: id });
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
