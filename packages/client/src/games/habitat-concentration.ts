/**
 * Habitat Concentration (#813, epic #801): the harder mode of Creature
 * Concentration (#812), apart from its screen. Instead of two cards showing
 * the same picture, each pair is two different pictures that belong
 * together — a creature and the home it lives in — drawn only from
 * verified, authored relationships the caller passes in (canon's
 * `primary_locations`, resolved against the field guide).
 *
 * A relationship deals only when it is authored and unambiguous: a non-blank
 * explanation, a picture on both sides, neither side locked
 * (`creatureDiscovered` / `habitatDiscovered` not `false`), the creature id
 * and the habitat id each claimed by exactly one usable relationship (two
 * creatures sharing one displayed home excludes both), and no card's picture
 * colliding with another card's. A board therefore always has exactly one
 * defensible partner per card; when fewer than two such pairs exist the mode
 * is unavailable (`habitatModeAvailable`) and the screen keeps classic mode.
 *
 * Forgiving by construction, like #812: a mismatch stays face up in a
 * `comparing` phase until the screen settles it, double taps, taps on matched
 * cards and extra flips during a comparison are ignored, and there is no
 * timer, score or penalty. The rule is stated before play (`rule`, which
 * names no specific creature), and a match shows its short explanation only
 * once it is matched (`habitatMatchExplanation`). A fresh deal carries no
 * face-up or matched state, so switching modes mid-round starts clean.
 * Nothing here writes anywhere, and no input is ever mutated.
 */

export interface HabitatSide {
  id: string;
  name: string;
  /** Site-absolute picture, or null when the content has none for this side. */
  art: string | null;
}

/** One authored creature-to-home relationship, as the caller resolved it. */
export interface HabitatRelationship {
  creature: HabitatSide;
  habitat: HabitatSide;
  /** Why these two belong together, shown when the pair is matched. */
  explanation: string;
  /** False when the household has not discovered the creature: the pair stays out. */
  creatureDiscovered?: boolean;
  /** False when the household has not visited the home: the pair stays out. */
  habitatDiscovered?: boolean;
}

export interface HabitatCard {
  /** Stable within a deal: `"<pairId>#creature"` / `"<pairId>#habitat"`. */
  key: string;
  picture: HabitatSide;
  /** The pair this card belongs to; both of its cards carry the same id. */
  pairId: string;
  side: "creature" | "habitat";
}

export interface HabitatConcentrationState {
  cards: HabitatCard[];
  /** Indices of unmatched cards currently face up: none, one, or a comparing pair. */
  faceUp: number[];
  /** Pair ids already matched; those cards stay visible. */
  matched: string[];
  /** The rule, stated before play; names no specific creature. */
  rule: string;
  phase: "playing" | "comparing" | "won";
  /** Pair id to explanation, for the matches the board was dealt from. */
  explanations: Record<string, string>;
}

export type HabitatConcentrationDeal =
  | { ok: true; state: HabitatConcentrationState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

/** The smallest board: one pair is not a game, and the mode needs two. */
export const HABITAT_MIN_PAIRS = 2;
/** The default board, when enough unambiguous pairs exist. */
export const HABITAT_DEFAULT_PAIRS = 3;

/**
 * The rule shown before play. It says what a match is — a creature and the
 * home it lives in — and deliberately names no specific creature, so it
 * gives nothing away about any board.
 */
export const HABITAT_CONCENTRATION_RULE =
  "Some cards show a creature and some show a home. Turn over two cards at a time, and match each creature with the home it lives in.";

/** The id both cards of a pair carry: its creature and its home, joined. */
export function habitatPairId(relationship: HabitatRelationship): string {
  return `${relationship.creature.id}~${relationship.habitat.id}`;
}

const present = (art: string | null): art is string => art !== null && art.trim().length > 0;

function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The relationships a board may deal: authored (a non-blank explanation), both
 * pictures present, neither side locked, and unambiguous — the creature id and
 * the habitat id each used by exactly one usable relationship, and no card's
 * picture shared with another card. Ambiguity is judged over the relationships
 * that would actually deal, since excluded ones never reach a board. The input
 * is read, never mutated, and the surviving relationships are returned as they
 * were given.
 */
export function unambiguousHabitatPairs(
  relationships: readonly HabitatRelationship[],
): HabitatRelationship[] {
  const usable = relationships.filter(
    (relationship) =>
      relationship.explanation.trim().length > 0 &&
      present(relationship.creature.art) &&
      present(relationship.habitat.art) &&
      relationship.creatureDiscovered !== false &&
      relationship.habitatDiscovered !== false,
  );

  // One defensible partner per card: a creature or a home claimed by two
  // usable relationships would make both ambiguous, so both stay out.
  const claimed = (side: (relationship: HabitatRelationship) => string): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const relationship of usable) {
      const id = side(relationship);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  };
  const creatureUse = claimed((relationship) => relationship.creature.id);
  const habitatUse = claimed((relationship) => relationship.habitat.id);
  const unique = usable.filter(
    (relationship) =>
      creatureUse.get(relationship.creature.id) === 1 && habitatUse.get(relationship.habitat.id) === 1,
  );

  // Nor may two cards on the board show the same picture: a child could then
  // match two cards that are not a pair.
  const artUse = new Map<string, number>();
  for (const relationship of unique) {
    for (const art of [relationship.creature.art, relationship.habitat.art]) {
      const key = art as string;
      artUse.set(key, (artUse.get(key) ?? 0) + 1);
    }
  }
  return unique.filter(
    (relationship) =>
      artUse.get(relationship.creature.art as string) === 1 &&
      artUse.get(relationship.habitat.art as string) === 1,
  );
}

/** Whether the harder mode can be offered at all: at least two unambiguous pairs. */
export function habitatModeAvailable(relationships: readonly HabitatRelationship[]): boolean {
  return unambiguousHabitatPairs(relationships).length >= HABITAT_MIN_PAIRS;
}

/**
 * Deal a board of creature-to-home pairs. The default board is three pairs,
 * or two when only two unambiguous pairs exist; an explicit `pairs` of two or
 * more deals exactly that many. Too few unambiguous pairs is a plain refusal
 * (`too-few-pairs`, with `needed` and `have`) — never a board padded with
 * ambiguous or undiscovered content, and never silently capped. `random` is
 * injectable for tests; a fresh deal always starts with nothing face up and
 * nothing matched, so switching modes mid-round starts clean.
 */
export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatConcentrationDeal {
  const random = options.random ?? Math.random;
  const available = unambiguousHabitatPairs(relationships);
  const have = available.length;
  const wanted =
    options.pairs === undefined
      ? Math.min(HABITAT_DEFAULT_PAIRS, Math.max(HABITAT_MIN_PAIRS, have))
      : Math.floor(options.pairs);
  if (!Number.isFinite(wanted) || wanted < HABITAT_MIN_PAIRS || wanted > have) {
    return {
      ok: false,
      reason: "too-few-pairs",
      needed: Number.isFinite(wanted) ? Math.max(HABITAT_MIN_PAIRS, wanted) : HABITAT_MIN_PAIRS,
      have,
    };
  }
  const chosen = shuffled(available, random).slice(0, wanted);
  const deck = chosen.flatMap((relationship): HabitatCard[] => {
    const pairId = habitatPairId(relationship);
    return [
      { key: `${pairId}#creature`, picture: { ...relationship.creature }, pairId, side: "creature" },
      { key: `${pairId}#habitat`, picture: { ...relationship.habitat }, pairId, side: "habitat" },
    ];
  });
  const explanations: Record<string, string> = {};
  for (const relationship of chosen) {
    explanations[habitatPairId(relationship)] = relationship.explanation;
  }
  return {
    ok: true,
    state: {
      cards: shuffled(deck, random),
      faceUp: [],
      matched: [],
      rule: HABITAT_CONCENTRATION_RULE,
      phase: "playing",
      explanations,
    },
  };
}

/**
 * Turn one card over. Ignored taps return the very same state: a double tap
 * on the card already up, a matched card, any card while a mismatch is being
 * compared, anything out of range, and anything after the final pair. A
 * creature and its own home match; any other second card is a mismatch that
 * stays face up until `settleHabitatConcentration`.
 */
export function flipHabitatConcentration(
  state: HabitatConcentrationState,
  index: number,
): HabitatConcentrationState {
  const card = state.cards[index];
  if (!card || state.phase !== "playing") return state;
  if (state.faceUp.includes(index) || state.matched.includes(card.pairId)) return state;
  if (state.faceUp.length === 0) return { ...state, faceUp: [index] };
  const first = state.cards[state.faceUp[0]!]!;
  if (first.pairId === card.pairId) {
    const matched = [...state.matched, card.pairId];
    return {
      ...state,
      faceUp: [],
      matched,
      phase: matched.length * 2 === state.cards.length ? "won" : "playing",
    };
  }
  return { ...state, faceUp: [state.faceUp[0]!, index], phase: "comparing" };
}

/** Turn a compared mismatch back over. A no-op outside the comparing phase. */
export function settleHabitatConcentration(
  state: HabitatConcentrationState,
): HabitatConcentrationState {
  if (state.phase !== "comparing") return state;
  return { ...state, faceUp: [], phase: "playing" };
}

/** Whether a card shows its face: turned over, or already matched. */
export function isHabitatFaceUp(state: HabitatConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return (
    card !== undefined && (state.faceUp.includes(index) || state.matched.includes(card.pairId))
  );
}

/**
 * The short explanation for a matched pair, and null for anything else — a
 * pair still face down, a mismatch being compared, or an id this board never
 * dealt. The explanation appears only once the creature and its home are
 * matched, so it never gives a pair away before play.
 */
export function habitatMatchExplanation(
  state: HabitatConcentrationState,
  pairId: string,
): string | null {
  if (!state.matched.includes(pairId)) return null;
  return state.explanations[pairId] ?? null;
}
