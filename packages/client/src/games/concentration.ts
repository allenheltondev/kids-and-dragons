/**
 * Creature Concentration's deck and turn rules (#812, epic #801): pure, with
 * no React, DOM, timers or writes. Every function returns a new state, or the
 * very same one when a tap changes nothing.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  /** An item's icon name, when it has one instead of a picture. */
  icon?: string;
}

export interface ConcentrationCard {
  /** Unique within a deal, and stable for its life. */
  key: string;
  picture: ConcentrationPicture;
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of the face-up cards not yet matched: one being looked at, or a mismatch being compared. */
  faceUp: number[];
  /** Ids of the pictures whose pair has been found; their cards stay face up. */
  matched: string[];
}

export type ConcentrationDeal =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** Fisher-Yates, on a copy. */
function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** One picture per id, the first seen. */
export function distinctPictures(pictures: readonly ConcentrationPicture[]): ConcentrationPicture[] {
  const byId = new Map<string, ConcentrationPicture>();
  for (const picture of pictures) if (!byId.has(picture.id)) byId.set(picture.id, picture);
  return [...byId.values()];
}

/**
 * Deal `pairs` pictures, two cards each, face down. With too few distinct
 * pictures there is no deal: never padded, never quietly made smaller.
 */
export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): ConcentrationDeal {
  if (!Number.isInteger(pairs) || pairs < 2) throw new RangeError("Concentration needs at least 2 pairs.");
  const distinct = distinctPictures(pictures);
  if (distinct.length < pairs) return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  const cards = shuffled(distinct, random)
    .slice(0, pairs)
    .flatMap(({ id, name, art, icon }) => {
      const picture: ConcentrationPicture = { id, name, art, ...(icon ? { icon } : {}) };
      return [{ key: `${id}:a`, picture }, { key: `${id}:b`, picture }];
    });
  return { ok: true, state: { cards: shuffled(cards, random), faceUp: [], matched: [] } };
}

/**
 * Turn the card at `index` face up. Nothing changes for a card already up or
 * matched, or while a mismatch is still face up.
 */
export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
  if (!card || state.faceUp.length >= 2 || state.faceUp.includes(index) || state.matched.includes(card.picture.id)) {
    return state;
  }
  const first = state.faceUp[0];
  if (first !== undefined && state.cards[first]!.picture.id === card.picture.id) {
    return { ...state, faceUp: [], matched: [...state.matched, card.picture.id] };
  }
  return { ...state, faceUp: [...state.faceUp, index] };
}

/** Turn a compared mismatch back over; anything else is left as it is. */
export function settleConcentration(state: ConcentrationState): ConcentrationState {
  return state.faceUp.length === 2 ? { ...state, faceUp: [] } : state;
}

/** Every dealt pair has been found. */
export function concentrationComplete(state: ConcentrationState): boolean {
  return state.cards.length > 0 && state.cards.every((card) => state.matched.includes(card.picture.id));
}
