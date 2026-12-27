/**
 * Creature Concentration's habitat mode (#813, epic #801): the pure game.
 * Instead of two copies of one picture, a pair is two different pictures that
 * belong together, a creature and its home.
 *
 * A board must have one defensible partner per card. A relationship is only
 * dealt when it is authored (it has an explanation), both sides are pictured
 * and discovered, its creature and its home belong to no other such
 * relationship, and its pictures are unlike every other card's. Two creatures
 * sharing a home leaves both out. A board also never puts out a home where
 * another of its creatures lives too (`otherHabitatIds`).
 *
 * Forgiving like the classic game (concentration.ts): a mismatch stays up
 * until the screen settles it, and ignored taps return the very same state.
 * Nothing here writes anywhere or mutates what it is given.
 */

import { shuffled } from "./concentration";

export interface HabitatPicture {
  id: string;
  name: string;
  art: string | null;
}

export interface HabitatRelationship {
  creature: HabitatPicture;
  habitat: HabitatPicture;
  /** One short sentence, shown once the pair is matched. */
  explanation: string;
  /** `false` means locked: the household has not found it yet. */
  creatureDiscovered?: boolean;
  habitatDiscovered?: boolean;
  /** Other places this creature also lives: never dealt on a board with it. */
  otherHabitatIds?: readonly string[];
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
  phase: "playing" | "comparing" | "won";
  /** What makes a pair, said before play. Names no creature. */
  rule: string;
  /** Each dealt pair's explanation; read it through `habitatMatchExplanation`. */
  explanations: Readonly<Record<string, string>>;
}

export type HabitatDeal =
  | { ok: true; state: HabitatConcentrationState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

export const HABITAT_MIN_PAIRS = 2;
export const HABITAT_DEFAULT_PAIRS = 3;
export const HABITAT_RULE = "Match each creature to its home. Turn over a creature and the place where it lives.";

function usable(relationship: HabitatRelationship): boolean {
  return (
    relationship.explanation.trim().length > 0 &&
    Boolean(relationship.creature.art) &&
    Boolean(relationship.habitat.art) &&
    relationship.creatureDiscovered !== false &&
    relationship.habitatDiscovered !== false
  );
}

function counts(values: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const value of values) out.set(value, (out.get(value) ?? 0) + 1);
  return out;
}

/** The relationships that may be dealt, in the order given. */
export function unambiguousHabitatPairs(relationships: readonly HabitatRelationship[]): HabitatRelationship[] {
  const pool = relationships.filter(usable);
  const creatures = counts(pool.map((r) => r.creature.id));
  const habitats = counts(pool.map((r) => r.habitat.id));
  const single = pool.filter((r) => creatures.get(r.creature.id) === 1 && habitats.get(r.habitat.id) === 1);
  // Two cards with one picture cannot be told apart, so neither pair plays.
  const art = counts(single.flatMap((r) => [r.creature.art!, r.habitat.art!]));
  return single.filter((r) => art.get(r.creature.art!) === 1 && art.get(r.habitat.art!) === 1);
}

/** Whether neither creature could also be matched to the other pair's home. */
function compatible(a: HabitatRelationship, b: HabitatRelationship): boolean {
  return !a.otherHabitatIds?.includes(b.habitat.id) && !b.otherHabitatIds?.includes(a.habitat.id);
}

/** The first `size` pairs of `pool` that can share a board, or null when no such board exists. */
function findBoard(pool: readonly HabitatRelationship[], size: number, from = 0): HabitatRelationship[] | null {
  if (size === 0) return [];
  for (let i = from; i <= pool.length - size; i++) {
    const first = pool[i]!;
    const rest = findBoard(pool.slice(i + 1).filter((other) => compatible(first, other)), size - 1);
    if (rest) return [first, ...rest];
  }
  return null;
}

export function habitatModeAvailable(relationships: readonly HabitatRelationship[]): boolean {
  return findBoard(unambiguousHabitatPairs(relationships), HABITAT_MIN_PAIRS) !== null;
}

/**
 * Deal a fresh board: three pairs by default, two when only two can share
 * one. Asking for more pairs than can be dealt is refused, never padded or
 * cut down. Dealing again is how a round replays and how a mode switch
 * starts clean.
 */
export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatDeal {
  const random = options.random ?? Math.random;
  const pool = shuffled(unambiguousHabitatPairs(relationships), random);
  const asked =
    options.pairs !== undefined && options.pairs >= HABITAT_MIN_PAIRS ? Math.floor(options.pairs) : undefined;
  const board =
    asked !== undefined
      ? findBoard(pool, asked)
      : (findBoard(pool, HABITAT_DEFAULT_PAIRS) ?? findBoard(pool, HABITAT_MIN_PAIRS));
  if (!board) {
    const needed = asked ?? HABITAT_MIN_PAIRS;
    let have = Math.min(pool.length, needed - 1);
    while (have > 0 && !findBoard(pool, have)) have--;
    return { ok: false, reason: "too-few-pairs", needed, have };
  }
  const explanations: Record<string, string> = {};
  const deck = board.flatMap((relationship) => {
    const pairId = `${relationship.creature.id}:${relationship.habitat.id}`;
    explanations[pairId] = relationship.explanation.trim();
    return (["creature", "habitat"] as const).map((side): HabitatCard => {
      const { id, name, art } = relationship[side];
      return { key: `${pairId}#${side}`, picture: { id, name, art }, pairId, side };
    });
  });
  return {
    ok: true,
    state: { cards: shuffled(deck, random), faceUp: [], matched: [], phase: "playing", rule: HABITAT_RULE, explanations },
  };
}

/**
 * Turn one card over. Ignored taps return the very same state: a double tap,
 * a matched card, any card while a mismatch is being compared, and anything
 * after the final pair.
 */
export function flipHabitatConcentration(state: HabitatConcentrationState, index: number): HabitatConcentrationState {
  const card = state.cards[index];
  if (!card || state.phase !== "playing") return state;
  if (state.faceUp.includes(index) || state.matched.includes(card.pairId)) return state;
  if (state.faceUp.length === 0) return { ...state, faceUp: [index] };
  if (state.cards[state.faceUp[0]!]!.pairId === card.pairId) {
    const matched = [...state.matched, card.pairId];
    return { ...state, faceUp: [], matched, phase: matched.length * 2 === state.cards.length ? "won" : "playing" };
  }
  return { ...state, faceUp: [state.faceUp[0]!, index], phase: "comparing" };
}

/** Turn a compared mismatch back over. A no-op outside the comparing phase. */
export function settleHabitatConcentration(state: HabitatConcentrationState): HabitatConcentrationState {
  if (state.phase !== "comparing") return state;
  return { ...state, faceUp: [], phase: "playing" };
}

/** Why a matched pair belongs together; null until it is matched. */
export function habitatMatchExplanation(state: HabitatConcentrationState, pairId: string): string | null {
  return state.matched.includes(pairId) ? (state.explanations[pairId] ?? null) : null;
}
