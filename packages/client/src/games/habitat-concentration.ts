/**
 * Creature Concentration's harder mode (#813, epic #801): match each creature
 * to its home. The pure game, apart from its screen; turning cards behaves as
 * it does in concentration.ts.
 *
 * A board is only dealt from relationships with one defensible partner per
 * card. A creature or a home that two usable relationships claim, or a picture
 * two cards would share, drops every relationship involved rather than
 * picking a winner.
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
  /** The authored line shown once the two are matched. */
  explanation: string;
  /** `false`: the household has not found this side yet, so it never deals. */
  creatureDiscovered?: boolean;
  habitatDiscovered?: boolean;
}

export type HabitatSide = "creature" | "habitat";

export interface HabitatCard {
  /** Stable within a deal. */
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
  /** How to play, shown before the first flip. Names no creature. */
  rule: string;
  /** Pair id to its authored explanation; read through `habitatMatchExplanation`. */
  explanations: Record<string, string>;
}

export type HabitatDeal =
  | { ok: true; state: HabitatConcentrationState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

export const HABITAT_MIN_PAIRS = 2;
export const HABITAT_DEFAULT_PAIRS = 3;
export const HABITAT_RULE = "Match each creature to its home. Turn over two cards: a creature, and the place where it lives.";

const hasText = (value: string | null | undefined): boolean => typeof value === "string" && value.trim().length > 0;

/** Authored, pictured and discovered on both sides. */
function usable(relationship: HabitatRelationship): boolean {
  const { creature, habitat } = relationship;
  return (
    hasText(relationship.explanation) &&
    hasText(creature.art) &&
    hasText(habitat.art) &&
    relationship.creatureDiscovered !== false &&
    relationship.habitatDiscovered !== false
  );
}

/** The relationships a board may deal: each card in them has exactly one partner. */
export function unambiguousHabitatPairs(relationships: readonly HabitatRelationship[]): HabitatRelationship[] {
  const candidates = relationships.filter(usable);
  const uses = new Map<string, number>();
  const cardsByArt = new Map<string, Set<string>>();
  const sides = (r: HabitatRelationship): [string, HabitatPicture][] => [
    [`creature:${r.creature.id}`, r.creature],
    [`habitat:${r.habitat.id}`, r.habitat],
  ];
  for (const relationship of candidates) {
    for (const [card, picture] of sides(relationship)) {
      uses.set(card, (uses.get(card) ?? 0) + 1);
      const sharing = cardsByArt.get(picture.art!) ?? new Set<string>();
      cardsByArt.set(picture.art!, sharing.add(card));
    }
  }
  return candidates.filter((relationship) =>
    sides(relationship).every(([card, picture]) => uses.get(card) === 1 && cardsByArt.get(picture.art!)!.size === 1),
  );
}

export function habitatModeAvailable(relationships: readonly HabitatRelationship[]): boolean {
  return unambiguousHabitatPairs(relationships).length >= HABITAT_MIN_PAIRS;
}

/**
 * Deal a fresh board: three pairs, or two when only two are possible. Asking
 * for more pairs than there are is a refusal, never a padded or smaller board.
 */
export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatDeal {
  const random = options.random ?? Math.random;
  const pool = unambiguousHabitatPairs(relationships);
  const wanted = Math.floor(
    options.pairs ?? Math.max(HABITAT_MIN_PAIRS, Math.min(HABITAT_DEFAULT_PAIRS, pool.length)),
  );
  if (!(wanted >= HABITAT_MIN_PAIRS) || pool.length < wanted) {
    const needed = wanted >= HABITAT_MIN_PAIRS ? wanted : HABITAT_MIN_PAIRS;
    return { ok: false, reason: "too-few-pairs", needed, have: pool.length };
  }
  const explanations: Record<string, string> = {};
  const deck = shuffled(pool, random)
    .slice(0, wanted)
    .flatMap(({ creature, habitat, explanation }): HabitatCard[] => {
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
    state: { cards: shuffled(deck, random), faceUp: [], matched: [], phase: "playing", rule: HABITAT_RULE, explanations },
  };
}

/** Deal again, away from the layout just played when a shuffle can manage it. */
export function replayHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  previous: HabitatConcentrationState,
  random: () => number = Math.random,
): HabitatDeal {
  const layout = (state: HabitatConcentrationState): string => state.cards.map((card) => card.key).join("\n");
  const before = layout(previous);
  let deal = dealHabitatConcentration(relationships, { random });
  for (let attempt = 0; attempt < 8 && deal.ok && layout(deal.state) === before; attempt++) {
    deal = dealHabitatConcentration(relationships, { random });
  }
  return deal;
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
  const first = state.cards[state.faceUp[0]!]!;
  if (first.pairId === card.pairId) {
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

export function isHabitatFaceUp(state: HabitatConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return card !== undefined && (state.faceUp.includes(index) || state.matched.includes(card.pairId));
}

/** What assistive tech calls a card: never its name while it is face down. */
export function habitatCardLabel(state: HabitatConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "Card";
  if (!isHabitatFaceUp(state, index)) return `Face-down card ${index + 1}`;
  return state.matched.includes(card.pairId) ? `${card.picture.name}, matched` : card.picture.name;
}
