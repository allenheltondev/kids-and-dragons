/**
 * Habitat Concentration (#813, epic #801): the harder mode of Creature
 * Concentration (#812), apart from its screen. Instead of two cards of one
 * picture, each pair is two different pictures that belong together — a
 * creature and the home it lives in — drawn only from authored, unambiguous
 * relationships the caller passes in.
 *
 * A relationship is dealable only when it is authored and unambiguous: a
 * non-blank explanation, both pictures present, neither side locked (the
 * caller marks `creatureDiscovered` / `habitatDiscovered` false for pictures
 * the household has not discovered), the creature id and the habitat id each
 * used by exactly one usable relationship (two creatures sharing one
 * displayed home excludes both), and no card picture colliding with another
 * card's picture. Boards are dealt only from what survives, so every card on
 * the board has exactly one defensible partner.
 *
 * Forgiving by construction, like #812: a mismatch stays face up in a
 * `comparing` phase until the screen settles it, double taps, taps on matched
 * cards and extra flips during a comparison are ignored, and there is no
 * timer, score or penalty. The rule is explained in `state.rule` before play
 * and names no specific creature; a match's explanation is available through
 * `habitatMatchExplanation` only once the pair is matched. A fresh deal
 * carries no face-up or matched state, so switching modes mid-round starts
 * clean. Nothing here writes anywhere, and no input is mutated.
 */

export interface HabitatPicture {
  id: string;
  name: string;
  art: string | null;
}

export interface HabitatRelationship {
  creature: HabitatPicture;
  habitat: HabitatPicture;
  /** One short sentence, shown when the pair is matched. Blank: not authored. */
  explanation: string;
  /** False when the household has not discovered the creature: the pair is locked. */
  creatureDiscovered?: boolean;
  /** False when the household has not discovered the home: the pair is locked. */
  habitatDiscovered?: boolean;
}

export interface HabitatCard {
  /** Stable within a deal: `"<pairId>#creature"` / `"<pairId>#habitat"`. */
  key: string;
  picture: HabitatPicture;
  /** The creature id of the relationship this card belongs to. */
  pairId: string;
  side: "creature" | "habitat";
}

export interface HabitatConcentrationState {
  cards: HabitatCard[];
  /** Indices of unmatched cards currently face up: none, one, or a comparing pair. */
  faceUp: number[];
  /** Pair ids already matched; those cards stay visible. */
  matched: string[];
  /** The rule, explained before play. Names no specific creature. */
  rule: string;
  phase: "playing" | "comparing" | "won";
  /** Pair id to its authored explanation, for the pairs this deal dealt. */
  explanations: Record<string, string>;
}

export type HabitatDeal =
  | { ok: true; state: HabitatConcentrationState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

/** Smallest board this mode deals: one pair is no game. */
export const HABITAT_MIN_PAIRS = 2;
/** Default board size; a default deal settles for fewer only down to the minimum. */
export const HABITAT_DEFAULT_PAIRS = 3;

/**
 * The rule, shown before play. It explains creature-to-home matching and
 * names no specific creature, so it cannot give a board away.
 */
export const HABITAT_CONCENTRATION_RULE =
  "Flip two cards. If one shows a creature and the other shows the home that creature lives in, they match and stay face up. Find every creature's home to clear the board.";

const nonBlank = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim().length > 0;

/**
 * Authored and displayable on its own: non-blank ids, a non-blank
 * explanation, both pictures present, and neither side locked. Locked means
 * the discovery flag is exactly `false`; an absent flag reads as discovered.
 */
function isUsable(relationship: HabitatRelationship): boolean {
  return (
    nonBlank(relationship.creature.id) &&
    nonBlank(relationship.habitat.id) &&
    nonBlank(relationship.explanation) &&
    nonBlank(relationship.creature.art) &&
    nonBlank(relationship.habitat.art) &&
    relationship.creatureDiscovered !== false &&
    relationship.habitatDiscovered !== false
  );
}

/**
 * The relationships a board may deal: usable ones whose creature id and
 * habitat id each appear in exactly one usable relationship (two creatures
 * sharing a displayed home excludes both, and so does one creature with two
 * homes), and whose card pictures collide with no other candidate's card
 * pictures. Order is the input order; nothing is mutated.
 */
export function unambiguousHabitatPairs(
  relationships: readonly HabitatRelationship[],
): HabitatRelationship[] {
  const usable = relationships.filter(isUsable);
  const creatureUse = new Map<string, number>();
  const habitatUse = new Map<string, number>();
  for (const relationship of usable) {
    creatureUse.set(relationship.creature.id, (creatureUse.get(relationship.creature.id) ?? 0) + 1);
    habitatUse.set(relationship.habitat.id, (habitatUse.get(relationship.habitat.id) ?? 0) + 1);
  }
  const candidates = usable.filter(
    (relationship) =>
      creatureUse.get(relationship.creature.id) === 1 && habitatUse.get(relationship.habitat.id) === 1,
  );
  // Only candidates can reach a board, so only their pictures can collide on
  // one. Both sides of every candidate count, so a pair whose two pictures
  // are the same image excludes itself.
  const artUse = new Map<string, number>();
  for (const relationship of candidates) {
    for (const art of [relationship.creature.art, relationship.habitat.art]) {
      artUse.set(art as string, (artUse.get(art as string) ?? 0) + 1);
    }
  }
  return candidates.filter(
    (relationship) =>
      artUse.get(relationship.creature.art as string) === 1 &&
      artUse.get(relationship.habitat.art as string) === 1,
  );
}

/** The mode is offered when at least a minimum board can be dealt. */
export function habitatModeAvailable(relationships: readonly HabitatRelationship[]): boolean {
  return unambiguousHabitatPairs(relationships).length >= HABITAT_MIN_PAIRS;
}

function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function cardFor(relationship: HabitatRelationship, side: "creature" | "habitat"): HabitatCard {
  const pairId = relationship.creature.id;
  const picture = side === "creature" ? relationship.creature : relationship.habitat;
  return {
    key: `${pairId}#${side}`,
    picture: { id: picture.id, name: picture.name, art: picture.art },
    pairId,
    side,
  };
}

/**
 * Deal a board of creature-and-home pairs. The default board is
 * `HABITAT_DEFAULT_PAIRS` pairs, settling for fewer only down to
 * `HABITAT_MIN_PAIRS`. An explicit `pairs` below the minimum, or more pairs
 * than the unambiguous relationships allow, is a plain refusal
 * (`too-few-pairs` with `needed` and `have`) — never a padded board and
 * never a silently capped one. `random` is injectable for tests. The deal
 * carries no face-up or matched state, so dealing again after a partial
 * round (switching modes) starts clean.
 */
export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatDeal {
  const available = unambiguousHabitatPairs(relationships);
  const have = available.length;
  const random = options.random ?? Math.random;
  let wanted: number;
  if (options.pairs === undefined) {
    if (have < HABITAT_MIN_PAIRS) {
      return { ok: false, reason: "too-few-pairs", needed: HABITAT_MIN_PAIRS, have };
    }
    wanted = Math.min(HABITAT_DEFAULT_PAIRS, have);
  } else {
    wanted = Math.floor(options.pairs);
    if (!Number.isFinite(wanted) || wanted < HABITAT_MIN_PAIRS) {
      return { ok: false, reason: "too-few-pairs", needed: HABITAT_MIN_PAIRS, have };
    }
    if (have < wanted) {
      return { ok: false, reason: "too-few-pairs", needed: wanted, have };
    }
  }
  const chosen = shuffled(available, random).slice(0, wanted);
  const deck = chosen.flatMap((relationship) => [
    cardFor(relationship, "creature"),
    cardFor(relationship, "habitat"),
  ]);
  const explanations: Record<string, string> = {};
  for (const relationship of chosen) explanations[relationship.creature.id] = relationship.explanation;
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
 * compared or after the final pair, and an index no card holds. A creature
 * and its own home match; any other second card is a mismatch that stays
 * face up until `settleHabitatConcentration`.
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

/**
 * The authored explanation for a matched pair, and null before the pair is
 * matched (and for any pair this deal did not deal), so an explanation
 * never spoils a card that is still face down.
 */
export function habitatMatchExplanation(
  state: HabitatConcentrationState,
  pairId: string,
): string | null {
  if (!state.matched.includes(pairId)) return null;
  return state.explanations[pairId] ?? null;
}

/** Whether a card shows its picture: face up now, or matched and staying up. */
export function isHabitatCardFaceUp(state: HabitatConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return (
    card !== undefined && (state.faceUp.includes(index) || state.matched.includes(card.pairId))
  );
}
