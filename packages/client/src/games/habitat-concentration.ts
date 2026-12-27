/**
 * Habitat Concentration (#813, epic #801): the harder, optional mode of
 * Creature Concentration. The pure game, apart from its screen: face-down
 * pairs of two different pictures that belong together, a creature and the
 * home it lives in.
 *
 * Only an authored, unambiguous relationship is dealt: it has an explanation
 * and both pictures, neither side is locked, and no other usable relationship
 * shares its creature, its home or either picture. Two creatures sharing one
 * displayed home leaves both out, since neither card would have one partner.
 *
 * Forgiving like the classic game (concentration.ts): a mismatch holds face
 * up until the screen settles it, ignored taps return the very same state,
 * and nothing is scored, timed or written. A fresh deal carries nothing over.
 */

import { shuffled } from "./concentration";

/** The board a deal aims for, and the smallest one worth playing. */
export const HABITAT_BOARD_PAIRS = 3;
export const HABITAT_MIN_PAIRS = 2;

/** What a child is told before play. It names no creature and no place. */
export const HABITAT_RULE =
  "This time the two cards are different. Match each creature to the home where it lives.";

export interface HabitatPicture {
  id: string;
  name: string;
  art: string | null;
}

export interface HabitatRelationship {
  creature: HabitatPicture;
  habitat: HabitatPicture;
  /** Why they belong together, shown after the match. */
  explanation: string;
  /** `false` locks the card: the household has not discovered it. */
  creatureDiscovered?: boolean;
  habitatDiscovered?: boolean;
}

export type HabitatSide = "creature" | "habitat";

export interface HabitatCard {
  /** Stable within a deal: `"<pairId>#creature"` / `"<pairId>#habitat"`. */
  key: string;
  picture: HabitatPicture;
  pairId: string;
  side: HabitatSide;
}

export interface HabitatConcentrationState {
  cards: HabitatCard[];
  /** Indices of unmatched cards currently face up: none, one, or a comparing pair. */
  faceUp: number[];
  /** Pair ids already matched; those cards stay visible. */
  matched: string[];
  rule: string;
  phase: "playing" | "comparing" | "won";
  /** By pair id. Read through `habitatMatchExplanation`, which waits for the match. */
  explanations: Record<string, string>;
}

export type HabitatDeal =
  | { ok: true; state: HabitatConcentrationState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

const filled = (value: unknown): boolean => typeof value === "string" && value.trim().length > 0;

function usable(relationship: HabitatRelationship): boolean {
  const { creature, habitat, explanation } = relationship;
  return (
    filled(explanation) &&
    filled(creature.art) &&
    filled(habitat.art) &&
    relationship.creatureDiscovered !== false &&
    relationship.habitatDiscovered !== false
  );
}

function tally(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** The relationships a board may deal: every card among them has exactly one partner. */
export function unambiguousHabitatPairs(relationships: readonly HabitatRelationship[]): HabitatRelationship[] {
  const candidates = relationships.filter(usable);
  const creatures = tally(candidates.map((r) => r.creature.id));
  const habitats = tally(candidates.map((r) => r.habitat.id));
  const arts = tally(candidates.flatMap((r) => [r.creature.art!, r.habitat.art!]));
  return candidates.filter(
    (r) =>
      creatures.get(r.creature.id) === 1 &&
      habitats.get(r.habitat.id) === 1 &&
      arts.get(r.creature.art!) === 1 &&
      arts.get(r.habitat.art!) === 1,
  );
}

export function habitatModeAvailable(relationships: readonly HabitatRelationship[]): boolean {
  return unambiguousHabitatPairs(relationships).length >= HABITAT_MIN_PAIRS;
}

/**
 * Deal a board: three pairs, or two when that is all there is. Asking for
 * more pairs than are unambiguous is a plain refusal, never a padded or
 * silently smaller board. `random` is injectable for tests.
 */
export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatDeal {
  const eligible = unambiguousHabitatPairs(relationships);
  const have = eligible.length;
  const random = options.random ?? Math.random;
  const asked = options.pairs;
  const wanted =
    asked === undefined || Number.isNaN(asked)
      ? Math.max(HABITAT_MIN_PAIRS, Math.min(HABITAT_BOARD_PAIRS, have))
      : Math.max(HABITAT_MIN_PAIRS, Math.floor(asked));
  if (have < wanted) return { ok: false, reason: "too-few-pairs", needed: wanted, have };

  const explanations: Record<string, string> = {};
  const deck = shuffled(eligible, random)
    .slice(0, wanted)
    .flatMap(({ creature, habitat, explanation }) => {
      const pairId = `${creature.id}+${habitat.id}`;
      explanations[pairId] = explanation;
      const card = (side: HabitatSide, { id, name, art }: HabitatPicture): HabitatCard => ({
        key: `${pairId}#${side}`,
        picture: { id, name, art },
        pairId,
        side,
      });
      return [card("creature", creature), card("habitat", habitat)];
    });
  return {
    ok: true,
    state: {
      cards: shuffled(deck, random),
      faceUp: [],
      matched: [],
      rule: HABITAT_RULE,
      phase: "playing",
      explanations,
    },
  };
}

/**
 * Turn one card over. Ignored taps return the very same state: a double tap,
 * a matched card, any card while a mismatch is being compared, and anything
 * after the final pair.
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

/** Why this pair belongs together, once it has been matched; null before. */
export function habitatMatchExplanation(state: HabitatConcentrationState, pairId: string): string | null {
  return state.matched.includes(pairId) ? (state.explanations[pairId] ?? null) : null;
}

export function isHabitatFaceUp(state: HabitatConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return card !== undefined && (state.faceUp.includes(index) || state.matched.includes(card.pairId));
}

/** A face-down card is only ever "Face-down card N", as in the classic game. */
export function habitatCardLabel(state: HabitatConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "Card";
  if (!isHabitatFaceUp(state, index)) return `Face-down card ${index + 1}`;
  const label = `${card.picture.name}, ${card.side === "creature" ? "creature" : "home"}`;
  return state.matched.includes(card.pairId) ? `${label}, matched` : label;
}
