/**
 * Habitat Concentration (#813, epic #801): the harder Creature Concentration
 * mode. Different pictures that belong together: a creature and its home.
 * Pure core, no writes anywhere.
 *
 * Only authored, unambiguous relationships deal: a non-blank explanation,
 * both pictures present and already discovered, one partner per card (two
 * creatures sharing a displayed home exclude both), and no two cards sharing
 * a picture. When fewer than two such pairs exist the mode is unavailable and
 * classic concentration stays the way to play.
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

export interface HabitatCard {
  key: string;
  picture: HabitatPicture;
  pairId: string;
  side: "creature" | "habitat";
}

export interface HabitatState {
  cards: HabitatCard[];
  faceUp: number[];
  /** Matched pair ids. */
  matched: string[];
  phase: "playing" | "comparing" | "won";
  rule: string;
  /** Explanation per pair id, revealed only once matched. */
  explanations: Record<string, string>;
}

export type HabitatDeal =
  | { ok: true; state: HabitatState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

export const HABITAT_RULE =
  "Find each creature and the home where it lives. Flip two cards: a creature and its home make a match.";

const present = (value: string | null | undefined): value is string => typeof value === "string" && value.trim() !== "";

function usable(r: HabitatRelationship): boolean {
  return (
    present(r?.explanation) &&
    present(r.creature?.id) &&
    present(r.habitat?.id) &&
    present(r.creature.art) &&
    present(r.habitat.art) &&
    r.creatureDiscovered !== false &&
    r.habitatDiscovered !== false
  );
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
}

/** Relationships with exactly one defensible partner per card, in input order. */
export function unambiguousHabitatPairs(relationships: readonly HabitatRelationship[]): HabitatRelationship[] {
  const candidates = (relationships ?? []).filter(usable);
  const creatures = countBy(candidates, (r) => r.creature.id);
  const habitats = countBy(candidates, (r) => r.habitat.id);
  const oneToOne = candidates.filter((r) => creatures.get(r.creature.id) === 1 && habitats.get(r.habitat.id) === 1);
  const arts = new Map<string, number>();
  for (const r of oneToOne) {
    for (const art of [r.creature.art!, r.habitat.art!]) arts.set(art, (arts.get(art) ?? 0) + 1);
  }
  return oneToOne.filter((r) => arts.get(r.creature.art!) === 1 && arts.get(r.habitat.art!) === 1);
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
  const explicit = options.pairs !== undefined;
  const requested = explicit ? Math.floor(options.pairs as number) : Math.min(HABITAT_DEFAULT_PAIRS, pool.length);
  const wanted = Number.isFinite(requested) ? Math.max(HABITAT_MIN_PAIRS, requested) : HABITAT_DEFAULT_PAIRS;
  if (pool.length < wanted) {
    return { ok: false, reason: "too-few-pairs", needed: wanted, have: pool.length };
  }
  const chosen = shuffled(pool, random).slice(0, wanted);
  const explanations: Record<string, string> = {};
  const deck: HabitatCard[] = chosen.flatMap((r) => {
    const pairId = `${r.creature.id}+${r.habitat.id}`;
    explanations[pairId] = r.explanation.trim();
    return [
      { key: `${pairId}#creature`, picture: { ...r.creature }, pairId, side: "creature" as const },
      { key: `${pairId}#habitat`, picture: { ...r.habitat }, pairId, side: "habitat" as const },
    ];
  });
  return {
    ok: true,
    state: { cards: shuffled(deck, random), faceUp: [], matched: [], phase: "playing", rule: HABITAT_RULE, explanations },
  };
}

export function flipHabitatConcentration(state: HabitatState, index: number): HabitatState {
  if (state.phase !== "playing") return state;
  const card = state.cards[index];
  if (!card || state.faceUp.includes(index) || state.matched.includes(card.pairId)) return state;
  if (state.faceUp.length === 0) return { ...state, faceUp: [index] };
  const other = state.cards[state.faceUp[0]!]!;
  if (other.pairId === card.pairId && other.side !== card.side) {
    const matched = [...state.matched, card.pairId];
    const won = matched.length === state.cards.length / 2;
    return { ...state, faceUp: [], matched, phase: won ? "won" : "playing" };
  }
  return { ...state, faceUp: [state.faceUp[0]!, index], phase: "comparing" };
}

export function settleHabitatConcentration(state: HabitatState): HabitatState {
  if (state.phase !== "comparing") return state;
  return { ...state, faceUp: [], phase: "playing" };
}

/** The short explanation for a pair, only once it has been matched. */
export function habitatMatchExplanation(state: HabitatState, pairId: string): string | null {
  if (!state.matched.includes(pairId)) return null;
  return state.explanations[pairId] ?? null;
}
