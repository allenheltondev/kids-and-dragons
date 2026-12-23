/** Creature Concentration habitat mode (#813), on the #812 flip rules.
 * Pure core; authored relationships and discovered pictures only. */
export interface HabitatPicture { id: string; name: string; art: string | null }
export interface HabitatRelationship {
  creature: HabitatPicture; habitat: HabitatPicture; explanation: string;
  creatureDiscovered?: boolean; habitatDiscovered?: boolean;
}
export interface HabitatCard { key: string; picture: HabitatPicture; pairId: string; side: "creature" | "habitat" }
export interface HabitatState {
  cards: HabitatCard[]; faceUp: number[]; matched: string[]; rule: string;
  explanations: Record<string, string>;
}
export type HabitatDeal =
  | { ok: true; state: HabitatState }
  | { ok: false; reason: "too-few-pairs"; needed: number; have: number };

export const HABITAT_RULE = "Match each creature with its home.";

export function unambiguousHabitatPairs(relationships: readonly HabitatRelationship[]): HabitatRelationship[] {
  const usable = (relationships ?? []).filter((r) => r && r.creature?.id && r.habitat?.id &&
    r.creatureDiscovered !== false && r.habitatDiscovered !== false &&
    typeof r.explanation === "string" && r.explanation.trim().length > 0 &&
    r.creature.art && r.habitat.art);
  const count = (key: (r: HabitatRelationship) => string) => {
    const m = new Map<string, number>();
    for (const r of usable) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
    return m;
  };
  const creatures = count((r) => r.creature.id), habitats = count((r) => r.habitat.id);
  const arts = count((r) => r.creature.art!), habitatArts = count((r) => r.habitat.art!);
  const seen = new Set<string>();
  return usable.filter((r) => {
    if (creatures.get(r.creature.id) !== 1 || habitats.get(r.habitat.id) !== 1) return false;
    if (arts.get(r.creature.art!) !== 1 || habitatArts.get(r.habitat.art!) !== 1) return false;
    if (r.creature.art === r.habitat.art) return false;
    const pairId = `${r.creature.id}->${r.habitat.id}`;
    if (seen.has(pairId)) return false;
    seen.add(pairId); return true;
  });
}

export function habitatModeAvailable(relationships: readonly HabitatRelationship[]): boolean {
  return unambiguousHabitatPairs(relationships).length >= 2;
}

export function dealHabitatConcentration(
  relationships: readonly HabitatRelationship[],
  options: { pairs?: number; random?: () => number } = {},
): HabitatDeal {
  const available = unambiguousHabitatPairs(relationships);
  const needed = options.pairs ?? Math.min(3, available.length);
  if (!Number.isInteger(needed) || needed < 2 || available.length < needed) {
    return { ok: false, reason: "too-few-pairs", needed: Math.max(2, needed || 2), have: available.length };
  }
  const random = options.random ?? Math.random;
  const pool = [...available]; const chosen: HabitatRelationship[] = [];
  while (chosen.length < needed) {
    chosen.push(pool.splice(Math.min(pool.length - 1, Math.floor(random() * pool.length)), 1)[0]!);
  }
  const cards: HabitatCard[] = chosen.flatMap((r) => {
    const pairId = `${r.creature.id}->${r.habitat.id}`;
    return [
      { key: `${pairId}:creature`, picture: { ...r.creature }, pairId, side: "creature" as const },
      { key: `${pairId}:habitat`, picture: { ...r.habitat }, pairId, side: "habitat" as const },
    ];
  });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  return { ok: true, state: { cards, faceUp: [], matched: [], rule: HABITAT_RULE,
    explanations: Object.fromEntries(chosen.map((r) => [`${r.creature.id}->${r.habitat.id}`, r.explanation])) } };
}

export function flipHabitatConcentration(state: HabitatState, index: number): HabitatState {
  const card = state.cards[index];
  if (!card || state.faceUp.includes(index) || state.matched.includes(card.pairId)) return state;
  if (state.faceUp.length >= 2) return state;
  const faceUp = [...state.faceUp, index];
  if (faceUp.length === 2 && state.cards[faceUp[0]!]!.pairId === card.pairId) {
    return { ...state, faceUp: [], matched: [...state.matched, card.pairId] };
  }
  return { ...state, faceUp };
}
export function settleHabitatConcentration(state: HabitatState): HabitatState {
  return state.faceUp.length === 2 ? { ...state, faceUp: [] } : state;
}
export function habitatMatchExplanation(state: HabitatState, pairId: string): string | null {
  return state.matched.includes(pairId) ? state.explanations[pairId] ?? null : null;
}
