/** Creature Concentration: pure deck and state core (#812). */
export type ConcentrationInput = { id: string; name: string; art: string | null; icon?: string };
export type ConcentrationPicture = { id: string; name: string; art: string | null; icon?: string };
export type ConcentrationCard = { key: string; picture: ConcentrationPicture };
export type ConcentrationState = {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards. */
  faceUp: number[];
  /** Matched picture ids. */
  matched: string[];
};
export type DealResult =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const r = random();
    const j = Math.min(i, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function dealConcentration(
  pictures: readonly ConcentrationInput[],
  pairs: number,
  random: () => number = Math.random,
): DealResult {
  const seen = new Set<string>();
  const distinct: ConcentrationPicture[] = [];
  for (const p of pictures) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    distinct.push({ ...p });
  }
  const needed = Math.max(2, Math.floor(Number.isFinite(pairs) ? pairs : 2));
  if (distinct.length < needed) return { ok: false, reason: "too-few-pictures", needed, have: distinct.length };
  const chosen = shuffle(distinct, random).slice(0, needed);
  const cards = chosen.flatMap((picture) => [
    { key: `${picture.id}#a`, picture: { ...picture } },
    { key: `${picture.id}#b`, picture: { ...picture } },
  ]);
  return { ok: true, state: { cards: shuffle(cards, random), faceUp: [], matched: [] } };
}

/** True while two face-up cards differ and await settlement. */
export function awaitingSettle(state: ConcentrationState): boolean {
  return state.faceUp.length >= 2;
}

export function isComplete(state: ConcentrationState): boolean {
  const ids = new Set(state.cards.map((c) => c.picture.id));
  return ids.size > 0 && state.matched.length >= ids.size;
}

export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = Number.isInteger(index) ? state.cards[index] : undefined;
  if (!card) return state;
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

/** Whether a card shows its picture (and may expose its name to assistive tech). */
export function isRevealed(state: ConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return !!card && (state.faceUp.includes(index) || state.matched.includes(card.picture.id));
}

/** Accessible label: face-down cards give their position but never the picture's name. */
export function cardLabel(state: ConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "";
  const position = `Card ${String(index + 1)}`;
  return isRevealed(state, index) ? `${position}, ${card.picture.name}` : `${position}, face down`;
}
