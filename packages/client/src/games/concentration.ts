/**
 * Creature Concentration (#812, epic #801): the pure deck and state of a round.
 *
 * Cards are flipped by index. A matching second flip keeps both cards showing;
 * a mismatching one leaves both face up for the child to compare, until
 * `settleConcentration` turns them back. Every function returns a new state,
 * or the very same one when a tap changes nothing. Nothing here fetches,
 * writes or keeps time.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  /** An item's icon name, when it has one instead of a picture. */
  icon?: string;
}

export interface ConcentrationCard {
  /** Unique within the deck and stable for the whole round. */
  key: string;
  picture: ConcentrationPicture;
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards: none, one, or a mismatched two. */
  faceUp: number[];
  /** Ids of the pictures whose pair has been found. */
  matched: string[];
}

export type ConcentrationDeal =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** One entry per id, the first one given. */
export function distinctPictures<T extends { id: string }>(pictures: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const picture of pictures) if (!byId.has(picture.id)) byId.set(picture.id, picture);
  return [...byId.values()];
}

/** Fisher-Yates, on a copy. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Two cards each of `pairs` distinct pictures, shuffled and face down. With
 * more pictures than pairs, which ones are dealt is shuffled too. With too
 * few, a refusal: never padded, never a smaller board than asked for.
 */
export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): ConcentrationDeal {
  if (!Number.isInteger(pairs) || pairs < 2) throw new RangeError(`pairs must be a whole number of at least 2, not ${pairs}`);
  const distinct = distinctPictures(pictures);
  if (distinct.length < pairs) return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  const cards = shuffled(distinct, random)
    .slice(0, pairs)
    .flatMap(({ id, name, art, icon }) =>
      [0, 1].map((copy) => ({ key: `${id}:${copy}`, picture: { id, name, art, ...(icon ? { icon } : {}) } })),
    );
  return { ok: true, state: { cards: shuffled(cards, random), faceUp: [], matched: [] } };
}

export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
  // Not a card, a mismatch still being compared, or a card already showing.
  if (!card || state.faceUp.length >= 2 || state.faceUp.includes(index) || state.matched.includes(card.picture.id)) {
    return state;
  }
  const first = state.faceUp[0];
  if (first === undefined) return { ...state, faceUp: [index] };
  if (state.cards[first]!.picture.id === card.picture.id) {
    return { ...state, faceUp: [], matched: [...state.matched, card.picture.id] };
  }
  return { ...state, faceUp: [first, index] };
}

/** Turns a compared mismatch face down; otherwise nothing. */
export function settleConcentration(state: ConcentrationState): ConcentrationState {
  return state.faceUp.length === 2 ? { ...state, faceUp: [] } : state;
}

export function isConcentrationComplete(state: ConcentrationState): boolean {
  return state.cards.every((card) => state.matched.includes(card.picture.id));
}
