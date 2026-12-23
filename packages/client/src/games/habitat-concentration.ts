/**
 * Habitat Concentration (#813, epic #801): the harder Creature Concentration
 * mode, pairing a creature with its home. Pure core, apart from any screen.
 *
 * Only authored, unambiguous relationships deal: a non-blank explanation,
 * both pictures present and already discovered, and exactly one defensible
 * partner per card. Nothing here writes anywhere. When the mode lacks pairs
 * the caller keeps classic mode (`habitatModeAvailable`).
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
  "Match each creature to the home where it lives. Flip two cards: a creature and its home belong together.";

export interface HabitatCard {
  /** Stable within a deal. */
  key: string;
  picture: HabitatPicture;
  pairId: string;
  side: "creature" | "habitat";
}

export interface HabitatConcentrationState {
  cards: HabitatCard[];
  faceUp: number[];
  /** Pair ids already matched. */
  matched: string[];
  phase: "playing" | "comparing" | "won";
  rule: string;
  explanations: Record<string, string>;
}

export type HabitatDeal =
  | { ok: true; state: HabitatConcentrationState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

function usable(r: HabitatRelationship): boolean {
  return (
    !!r &&
    !!r.creature &&
    !!r.habitat &&
    typeof r.explanation === "string" &&
    r.explanation.trim() !== "" &&
    !!r.creature.id &&
    !!r.habitat.id &&
    !!r.creature.art &&
    !!r.habitat.art &&
    r.creatureDiscovered !== false &&
    r.habitatDiscovered !== false
  );
}

function tally(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return counts;
}

/** Relationships with exactly one defensible partner per card and distinct art. */
export function unambiguousHabitatPairs(relationships: readonly HabitatRelationship[]): HabitatRelationship[] {
  const ok = relationships.filter(usable);
  const creatures = tally(ok.map((r) => r.creature.id));
  const habitats = tally(ok.map((r) => r.habitat.id));
  const unique = ok.filter((r) => creatures.get(r.creature.id) === 1 && habitats.get(r.habitat.id) === 1);
  // No card's art may match another card's art (distinct pictures sharing an image).
  const arts = tally(unique.flatMap((r) => [r.creature.art!, r.habitat.art!]));
  return unique.filter((r) => arts.get(r.creature.art!) === 1 && arts.get(r.habitat.art!) === 1);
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
    wanted = have >= HABITAT_DEFAULT_PAIRS ? HABITAT_DEFAULT_PAIRS : HABITAT_MIN_PAIRS;
  } else {
    wanted = Math.floor(options.pairs);
    if (!Number.isFinite(wanted) || wanted < HABITAT_MIN_PAIRS) wanted = HABITAT_MIN_PAIRS;
  }
  if (have < wanted) return { ok: false, reason: "too-few-pairs", needed: wanted, have };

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

export function flipHabitatConcentration(state: HabitatConcentrationState, index: number): HabitatConcentrationState {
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

export function settleHabitatConcentration(state: HabitatConcentrationState): HabitatConcentrationState {
  if (state.phase !== "comparing") return state;
  return { ...state, faceUp: [], phase: "playing" };
}

/** The explanation of a pair, only once that pair has been matched. */
export function habitatMatchExplanation(state: HabitatConcentrationState, pairId: string): string | null {
  if (!state.matched.includes(pairId)) return null;
  return state.explanations[pairId] ?? null;
}
