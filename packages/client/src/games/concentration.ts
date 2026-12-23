/* Creature Concentration (#812): pure deck and state core. */

export interface ConcentrationPictureInput {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}
export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}
export interface ConcentrationCard {
  key: string;
  picture: ConcentrationPicture;
}
export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards. */
  faceUp: number[];
  /** Matched picture ids. */
  matched: string[];
}
export type DealConcentrationResult =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

export function dealConcentration(
  pictures: readonly ConcentrationPictureInput[],
  pairs: number,
  random: () => number = Math.random,
): DealConcentrationResult {
  const seen = new Map<string, ConcentrationPictureInput>();
  for (const p of pictures) if (!seen.has(p.id)) seen.set(p.id, p);
  const distinct = [...seen.values()];
  if (!Number.isInteger(pairs) || pairs < 2) {
    return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  }
  if (distinct.length < pairs) {
    return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  }
  const chosen = shuffle(distinct, random).slice(0, pairs);
  const cards: ConcentrationCard[] = [];
  for (const p of chosen) {
    for (const side of ["a", "b"]) {
      cards.push({ key: `${p.id}:${side}`, picture: { ...p } });
    }
  }
  return { ok: true, state: { cards: shuffle(cards, random), faceUp: [], matched: [] } };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const r = random();
    const j = Math.min(i, Math.max(0, Math.floor((r >= 0 && r < 1 ? r : 0) * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** True while two face-up cards differ and wait for `settleConcentration`. */
export function awaitingSettle(state: ConcentrationState): boolean {
  return state.faceUp.length >= 2;
}

export function concentrationComplete(state: ConcentrationState): boolean {
  return state.cards.length > 0 && state.matched.length * 2 === state.cards.length;
}

export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
  if (!Number.isInteger(index) || !card) return state;
  if (awaitingSettle(state)) return state;
  if (state.faceUp.includes(index)) return state;
  if (state.matched.includes(card.picture.id)) return state;
  if (state.faceUp.length === 0) return { ...state, faceUp: [index] };
  const first = state.cards[state.faceUp[0]!]!;
  if (first.picture.id === card.picture.id) {
    return { ...state, faceUp: [], matched: [...state.matched, card.picture.id] };
  }
  return { ...state, faceUp: [state.faceUp[0]!, index] };
}

export function settleConcentration(state: ConcentrationState): ConcentrationState {
  return awaitingSettle(state) ? { ...state, faceUp: [] } : state;
}

/** Label for a card: a face-down card never reveals its picture. */
export function concentrationCardLabel(state: ConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "";
  const shown = state.faceUp.includes(index) || state.matched.includes(card.picture.id);
  const place = `Card ${index + 1} of ${state.cards.length}`;
  if (!shown) return `${place}, face down`;
  return state.matched.includes(card.picture.id)
    ? `${place}, ${card.picture.name}, matched`
    : `${place}, ${card.picture.name}`;
}
