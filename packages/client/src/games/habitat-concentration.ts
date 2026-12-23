/**
 * Habitat Concentration (#813, epic #801): the optional harder mode of
 * Creature Concentration, pairing two different pictures that belong
 * together, a creature and its home. Pure core, no writes anywhere.
 *
 * Only authored, unambiguous relationships deal: one defensible partner per
 * card. Classic mode stays available when `habitatModeAvailable` is false.
 */

export interface HabitatPicture {
  id: string;
  name: string;
  art: string | null;
}

export interface HabitatRelationship {
  creature: HabitatPicture;
  habitat: HabitatPicture;
  explanation: string;
  creatureDiscovered?: boolean;
  habitatDiscovered?: boolean;
}

export const HABITAT_MIN_PAIRS = 2;
export const HABITAT_DEFAULT_PAIRS = 3;

export const HABITAT_RULE =
  "Match each creature to the home where it lives. Turn over two cards: if one is a creature and the other is its home, they stay up.";

export interface HabitatCard {
  /** Stable within a deal: `"creature:<id>"` / `"habitat:<id>"`. */
  key: string;
  picture: HabitatPicture;
  /** The creature's id, shared by both cards of a pair. */
  pairId: string;
  side: "creature" | "habitat";
}

export interface HabitatState {
  cards: HabitatCard[];
  faceUp: number[];
  matched: string[];
  phase: "playing" | "comparing" | "won";
  rule: string;
  explanations: Record<string, string>;
}

export type HabitatDeal =
  | { ok: true; state: HabitatState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

function usable(r: HabitatRelationship): boolean {
  return (
    !!r.creature?.id &&
    !!r.habitat?.id &&
    typeof r.explanation === "string" &&
    r.explanation.trim() !== "" &&
    !!r.creature.art?.trim() &&
    !!r.habitat.art?.trim() &&
    r.creatureDiscovered !== false &&
    r.habitatDiscovered !== false
  );
}

function tally(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return counts;
}

/** Relationships that are authored, unlocked and leave every card one partner only. */
export function unambiguousHabitatPairs(relationships: readonly HabitatRelationship[]): HabitatRelationship[] {
  const ok = relationships.filter(usable);
  const creatures = tally(ok.map((r) => r.creature.id));
  const habitats = tally(ok.map((r) => r.habitat.id));
  const arts = tally(ok.flatMap((r) => [r.creature.art!, r.habitat.art!]));
  return ok.filter(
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

function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatDeal {
  const random = options.random ?? Math.random;
  const pool = unambiguousHabitatPairs(relationships);
  const have = pool.length;
  let wanted: number;
  if (options.pairs === undefined) {
    wanted = Math.min(HABITAT_DEFAULT_PAIRS, have);
  } else {
    wanted = Math.floor(options.pairs);
    if (!Number.isFinite(wanted) || wanted < HABITAT_MIN_PAIRS) wanted = HABITAT_MIN_PAIRS;
  }
  if (wanted < HABITAT_MIN_PAIRS || have < wanted) {
    return { ok: false, reason: "too-few-pairs", needed: Math.max(wanted, HABITAT_MIN_PAIRS), have };
  }
  const chosen = shuffled(pool, random).slice(0, wanted);
  const explanations: Record<string, string> = {};
  const deck: HabitatCard[] = chosen.flatMap((r) => {
    explanations[r.creature.id] = r.explanation.trim();
    const pic = (p: HabitatPicture): HabitatPicture => ({ id: p.id, name: p.name, art: p.art });
    return [
      { key: `creature:${r.creature.id}`, picture: pic(r.creature), pairId: r.creature.id, side: "creature" as const },
      { key: `habitat:${r.habitat.id}`, picture: pic(r.habitat), pairId: r.creature.id, side: "habitat" as const },
    ];
  });
  return {
    ok: true,
    state: { cards: shuffled(deck, random), faceUp: [], matched: [], phase: "playing", rule: HABITAT_RULE, explanations },
  };
}

export function flipHabitatConcentration(state: HabitatState, index: number): HabitatState {
  const card = state.cards[index];
  if (!card || state.phase !== "playing") return state;
  if (state.faceUp.includes(index) || state.matched.includes(card.pairId)) return state;
  if (state.faceUp.length === 0) return { ...state, faceUp: [index] };
  const first = state.cards[state.faceUp[0]!]!;
  if (first.pairId === card.pairId && first.side !== card.side) {
    const matched = [...state.matched, card.pairId];
    return { ...state, faceUp: [], matched, phase: matched.length * 2 === state.cards.length ? "won" : "playing" };
  }
  return { ...state, faceUp: [state.faceUp[0]!, index], phase: "comparing" };
}

export function settleHabitatConcentration(state: HabitatState): HabitatState {
  if (state.phase !== "comparing") return state;
  return { ...state, faceUp: [], phase: "playing" };
}

/** The short reason a pair belongs together, only once that pair is matched. */
export function habitatMatchExplanation(state: HabitatState, pairId: string): string | null {
  if (!state.matched.includes(pairId)) return null;
  return state.explanations[pairId] ?? null;
}
