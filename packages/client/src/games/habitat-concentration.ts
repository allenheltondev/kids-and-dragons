/**
 * Habitat Concentration (#813, epic #801): the harder Creature Concentration
 * mode, apart from its screen. Instead of two copies of one picture, each pair
 * is two different pictures that belong together — a creature and the home it
 * lives in — from authored relationships the household has already discovered
 * (the spoiler-safe catalog, #802, says which).
 *
 * Only unambiguous relationships deal: a board must offer exactly one
 * defensible partner per card, so two creatures sharing one displayed home
 * excludes both, and so does any pair of cards that would show the same
 * picture. When too few unambiguous pairs remain the mode simply is not
 * offered (`habitatModeAvailable`), and classic Concentration stays available.
 *
 * Forgiving by construction, like #812: a mismatch stays face up in a
 * `comparing` phase until the screen settles it, double taps, taps on matched
 * cards and extra flips during a comparison are ignored, and there is no
 * timer, score or penalty. The rule is stated before play (`rule`, naming no
 * specific creature) and each match keeps its authored explanation, shown only
 * once the pair is matched (`habitatMatchExplanation`). A fresh deal carries
 * no matched or face-up state, so switching modes mid-round starts clean.
 * Nothing here writes anywhere: no camp edit, no item spent, no XP.
 */

/** One side of an authored relationship: a creature, or the home it lives in. */
export interface HabitatSide {
  id: string;
  name: string;
  art: string | null;
}

/**
 * An authored creature-to-home pairing. `explanation` is the short line shown
 * when the pair is matched; a blank one means the relationship was never
 * authored and never deals. `creatureDiscovered` / `habitatDiscovered` are
 * the household's discoveries: an explicit `false` locks that side out of
 * play (a home not yet visited stays a spoiler), anything else deals.
 */
export interface HabitatRelationship {
  creature: HabitatSide;
  habitat: HabitatSide;
  explanation: string;
  creatureDiscovered?: boolean;
  habitatDiscovered?: boolean;
}

export interface HabitatCard {
  /** Stable within a deal: `"<pairId>#creature"` / `"<pairId>#habitat"`. */
  key: string;
  picture: HabitatSide;
  /** The relationship this card belongs to; the two cards of a pair share it. */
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
  /** Authored explanation per pair id, shown once the pair is matched. */
  explanations: Record<string, string>;
}

export type HabitatConcentrationDeal =
  | { ok: true; state: HabitatConcentrationState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

/** The smallest board this mode deals, and the default when pairs allow. */
export const HABITAT_MIN_PAIRS = 2;
export const HABITAT_DEFAULT_PAIRS = 3;

/**
 * The rule, shown before play. It explains creature-to-home matching and
 * names no specific creature, so it is safe on any board.
 */
export const HABITAT_CONCENTRATION_RULE =
  "Flip two cards. Match each creature to the home it lives in.";

const hasText = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim().length > 0;

/** The pair id of a relationship: its creature and its home, together. */
export function habitatPairId(relationship: HabitatRelationship): string {
  return `${relationship.creature.id}~${relationship.habitat.id}`;
}

/**
 * The relationships a board may deal, in input order. A relationship is
 * dealable only if it is authored and unambiguous:
 *
 * - its explanation is non-blank and both sides have a picture (a card
 *   without a picture cannot be matched by looking);
 * - neither side is locked: `creatureDiscovered` / `habitatDiscovered` are
 *   not `false`;
 * - its creature id and its habitat id are each claimed by exactly one
 *   usable relationship — two creatures sharing one displayed home excludes
 *   both, and one creature claimed by two homes excludes both;
 * - no card's picture collides with another card's picture, so every card on
 *   the board looks like exactly one thing.
 */
export function unambiguousHabitatPairs(
  relationships: readonly HabitatRelationship[],
): HabitatRelationship[] {
  // Authored and unlocked, with both pictures present (hasText narrows the
  // arts to strings for the collision count below).
  const authored: { relationship: HabitatRelationship; creatureArt: string; habitatArt: string }[] = [];
  for (const relationship of relationships) {
    if (!hasText(relationship.explanation)) continue;
    if (!hasText(relationship.creature.art) || !hasText(relationship.habitat.art)) continue;
    if (relationship.creatureDiscovered === false || relationship.habitatDiscovered === false) continue;
    authored.push({
      relationship,
      creatureArt: relationship.creature.art,
      habitatArt: relationship.habitat.art,
    });
  }

  const creatureClaims = new Map<string, number>();
  const habitatClaims = new Map<string, number>();
  for (const { relationship } of authored) {
    creatureClaims.set(relationship.creature.id, (creatureClaims.get(relationship.creature.id) ?? 0) + 1);
    habitatClaims.set(relationship.habitat.id, (habitatClaims.get(relationship.habitat.id) ?? 0) + 1);
  }
  const claimed = authored.filter(
    ({ relationship }) =>
      creatureClaims.get(relationship.creature.id) === 1 && habitatClaims.get(relationship.habitat.id) === 1,
  );

  const artClaims = new Map<string, number>();
  for (const { creatureArt, habitatArt } of claimed) {
    artClaims.set(creatureArt, (artClaims.get(creatureArt) ?? 0) + 1);
    artClaims.set(habitatArt, (artClaims.get(habitatArt) ?? 0) + 1);
  }
  return claimed
    .filter(({ creatureArt, habitatArt }) => artClaims.get(creatureArt) === 1 && artClaims.get(habitatArt) === 1)
    .map(({ relationship }) => relationship);
}

/**
 * Whether the habitat mode can be offered at all: at least two unambiguous
 * pairs make a board. Below that the mode stays hidden and classic
 * Concentration remains the way to play.
 */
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

/**
 * Deal a board of `pairs` pairs from the unambiguous relationships. The
 * default board is three pairs, or two when only two are available. Too few
 * pairs is a plain refusal (`too-few-pairs`, with `needed` and `have`), never
 * a board padded with locked or ambiguous content and never silently capped
 * to what happens to be available. `random` is injectable for tests; replay
 * is simply dealing again. The relationships are read, never mutated.
 */
export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatConcentrationDeal {
  const random = options.random ?? Math.random;
  const available = unambiguousHabitatPairs(relationships);
  const have = available.length;

  let wanted: number;
  if (options.pairs === undefined) {
    wanted = have >= HABITAT_DEFAULT_PAIRS ? HABITAT_DEFAULT_PAIRS : HABITAT_MIN_PAIRS;
  } else {
    wanted = Math.floor(options.pairs);
    if (!Number.isFinite(wanted) || wanted < HABITAT_MIN_PAIRS) {
      return { ok: false, reason: "too-few-pairs", needed: HABITAT_MIN_PAIRS, have };
    }
  }
  if (have < wanted) {
    return { ok: false, reason: "too-few-pairs", needed: wanted, have };
  }

  const chosen = shuffled(available, random).slice(0, wanted);
  const deck = chosen.flatMap((relationship): HabitatCard[] => {
    const pairId = habitatPairId(relationship);
    return [
      { key: `${pairId}#creature`, picture: relationship.creature, pairId, side: "creature" },
      { key: `${pairId}#habitat`, picture: relationship.habitat, pairId, side: "habitat" },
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
 * compared, anything after the final pair, and an index off the board.
 * Only a creature and its own home share a pair id, so only they match.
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
export function settleHabitatConcentration(state: HabitatConcentrationState): HabitatConcentrationState {
  if (state.phase !== "comparing") return state;
  return { ...state, faceUp: [], phase: "playing" };
}

export function isHabitatFaceUp(state: HabitatConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return card !== undefined && (state.faceUp.includes(index) || state.matched.includes(card.pairId));
}

/**
 * The authored explanation for a matched pair, or null before the pair is
 * matched (and for a pair id this board never dealt), so an explanation is
 * only ever shown once its match has been found.
 */
export function habitatMatchExplanation(state: HabitatConcentrationState, pairId: string): string | null {
  if (!state.matched.includes(pairId)) return null;
  return state.explanations[pairId] ?? null;
}

/**
 * What assistive tech calls a card. A face-down card is only ever
 * "Face-down card N": its picture's name is not in the label, so the game
 * cannot be read instead of remembered.
 */
export function habitatCardLabel(state: HabitatConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "Card";
  if (!isHabitatFaceUp(state, index)) return `Face-down card ${index + 1}`;
  return state.matched.includes(card.pairId) ? `${card.picture.name}, matched` : card.picture.name;
}
