// Creature Concentration: pure deck/state core (#812). No UI, no timers.
export type ConcentrationPicture = { id: string; name: string; art: string | null; icon?: string };
export type ConcentrationCard = { key: string; picture: { id: string; name: string; art: string | null } };
export type ConcentrationState = { cards: ConcentrationCard[]; faceUp: number[]; matched: string[] };
export type DealResult =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): DealResult {
  const wanted = Number.isFinite(pairs) ? Math.max(2, Math.floor(pairs)) : 2;
  const seen = new Set<string>();
  const distinct: ConcentrationPicture[] = [];
  for (const p of pictures) if (!seen.has(p.id)) { seen.add(p.id); distinct.push(p); }
  if (distinct.length < wanted) return { ok: false, reason: "too-few-pictures", needed: wanted, have: distinct.length };
  const chosen = shuffled(distinct, random).slice(0, wanted);
  const cards: ConcentrationCard[] = chosen.flatMap((p) =>
    ["a", "b"].map((side) => ({ key: `${p.id}#${side}`, picture: { id: p.id, name: p.name, art: p.art } })));
  return { ok: true, state: { cards: shuffled(cards, random), faceUp: [], matched: [] } };
}

/** True while two unmatched face-up cards await `settleConcentration`. */
export const awaitingSettle = (s: ConcentrationState): boolean => s.faceUp.length >= 2;

export const concentrationComplete = (s: ConcentrationState): boolean =>
  s.cards.length > 0 && s.matched.length * 2 === s.cards.length;

export function flipConcentration(state: State, index: number): State {
  const card = Number.isInteger(index) ? state.cards[index] : undefined;
  if (!card || awaitingSettle(state) || state.faceUp.includes(index) || state.matched.includes(card.picture.id)) return state;
  if (state.faceUp.length === 0) return { ...state, faceUp: [index] };
  const first = state.cards[state.faceUp[0]!]!;
  if (first.picture.id === card.picture.id) return { ...state, faceUp: [], matched: [...state.matched, card.picture.id] };
  return { ...state, faceUp: [...state.faceUp, index] };
}

export function settleConcentration(state: State): State {
  return awaitingSettle(state) ? { ...state, faceUp: [] } : state;
}

type State = ConcentrationState;
