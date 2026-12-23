/** Creature Concentration core (#812). Pure: no DOM, no storage, no fetch. */
export interface ConcentrationPicture { id: string; name: string; art: string | null; icon?: string }
export interface ConcentrationCard { key: string; picture: { id: string; name: string; art: string | null } }
export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards. */
  faceUp: number[];
  /** Matched picture ids. */
  matched: string[];
}
export type DealResult =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): DealResult {
  const seen = new Map<string, ConcentrationPicture>();
  for (const p of pictures) if (!seen.has(p.id)) seen.set(p.id, p);
  const distinct = [...seen.values()];
  if (!Number.isInteger(pairs) || pairs < 2) return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  if (distinct.length < pairs) return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  const chosen = shuffle(distinct, random).slice(0, pairs);
  const cards: ConcentrationCard[] = [];
  for (const p of chosen) {
    const picture = { id: p.id, name: p.name, art: p.art };
    cards.push({ key: `${p.id}#a`, picture }, { key: `${p.id}#b`, picture: { ...picture } });
  }
  return { ok: true, state: { cards: shuffle(cards, random), faceUp: [], matched: [] } };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const r = random();
    const j = Math.min(i, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * (i + 1))));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** True while two unmatched cards that differ are face up, waiting for settleConcentration. */
export function awaitingSettle(state: ConcentrationState): boolean {
  return state.faceUp.length >= 2;
}

export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  if (!Number.isInteger(index) || index < 0 || index >= state.cards.length) return state;
  if (awaitingSettle(state) || state.faceUp.includes(index)) return state;
  const card = state.cards[index]!;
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

export function isConcentrationComplete(state: ConcentrationState): boolean {
  const ids = new Set(state.cards.map((c) => c.picture.id));
  return ids.size > 0 && state.matched.length >= ids.size;
}

/** Whether a card shows its picture: face up or matched. */
export function isCardRevealed(state: ConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return !!card && (state.faceUp.includes(index) || state.matched.includes(card.picture.id));
}

/** Assistive label: a face-down card never says what it is. */
export function cardLabel(state: ConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "";
  const n = index + 1;
  if (state.matched.includes(card.picture.id)) return `Card ${n}, ${card.picture.name}, matched`;
  if (state.faceUp.includes(index)) return `Card ${n}, ${card.picture.name}`;
  return `Card ${n}, face down`;
}

/** Columns that fit a phone: at most 4 across, so 12 cards make 3 rows. */
export function boardColumns(cardCount: number): number {
  return cardCount <= 4 ? 2 : cardCount <= 12 ? (cardCount % 3 === 0 && cardCount <= 6 ? 3 : 4) : 4;
}
