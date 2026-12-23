export interface ConcentrationInput { id: string; name: string; art: string | null; icon?: string }
export interface ConcentrationPicture { id: string; name: string; art: string | null }
export interface ConcentrationCard { key: string; picture: ConcentrationPicture }
export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards. */
  faceUp: number[];
  /** Ids of matched pictures; their cards stay visible. */
  matched: string[];
}
export type ConcentrationDeal =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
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
): ConcentrationDeal {
  if (!Number.isInteger(pairs) || pairs < 2) throw new RangeError("pairs must be an integer of at least 2");
  const distinct = new Map<string, ConcentrationPicture>();
  for (const p of pictures) {
    if (!distinct.has(p.id)) distinct.set(p.id, { id: p.id, name: p.name, art: p.art ?? null });
  }
  if (distinct.size < pairs) return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.size };
  const chosen = shuffle([...distinct.values()], random).slice(0, pairs);
  const cards = shuffle(
    chosen.flatMap((picture) => [0, 1].map((n) => ({ key: `${picture.id}#${n}`, picture: { ...picture } }))),
    random,
  );
  return { ok: true, state: { cards, faceUp: [], matched: [] } };
}

/** A mismatch is awaiting settlement while two unmatched cards are face up. */
export function awaitingSettle(state: ConcentrationState): boolean {
  return state.faceUp.length >= 2;
}

export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = Number.isInteger(index) ? state.cards[index] : undefined;
  if (!card || awaitingSettle(state) || state.faceUp.includes(index) || state.matched.includes(card.picture.id)) return state;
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
  return state.cards.length > 0 && state.matched.length * 2 === state.cards.length;
}

/** Whether a card shows its picture. */
export function isCardRevealed(state: ConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return !!card && (state.faceUp.includes(index) || state.matched.includes(card.picture.id));
}

/** Assistive label: a face-down card never names its picture. */
export function concentrationCardLabel(state: ConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "";
  return isCardRevealed(state, index) ? card.picture.name : `Face-down card ${index + 1}`;
}
