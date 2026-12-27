/**
 * The pure deck and table state of Creature Concentration (#812, epic #801).
 *
 * No DOM, no timers, no storage and no writes: a deal is a value, and every
 * move returns a new one (or the same object when the move changes nothing,
 * so a double tap is visibly a no-op). What may be dealt is the caller's
 * business: the round passes the spoiler-safe pictures of the #802 catalog.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  /** Site-absolute picture, or null when there is none. */
  art: string | null;
  /** An item's icon name, when it has one instead of a picture. */
  icon?: string;
}

export interface ConcentrationCard {
  /** Unique and stable for the whole deal. */
  key: string;
  picture: ConcentrationPicture;
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of the face-up cards not yet matched: none, one, or a mismatched two. */
  faceUp: number[];
  /** Matched picture ids, in the order they were found. */
  matched: string[];
}

export type ConcentrationDeal =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** Fisher-Yates over a copy. */
function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Deal `pairs` distinct pictures (by id), two cards each, shuffled face down.
 * Too few distinct pictures is a refusal: never padded, never dealt smaller.
 */
export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): ConcentrationDeal {
  if (!Number.isInteger(pairs) || pairs < 2) throw new RangeError("A deal needs at least two pairs.");

  const distinct = new Map<string, ConcentrationPicture>();
  for (const picture of pictures) {
    if (!distinct.has(picture.id)) distinct.set(picture.id, picture);
  }
  if (distinct.size < pairs) return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.size };

  const chosen = shuffled([...distinct.values()], random).slice(0, pairs);
  const cards = chosen.flatMap(({ id, name, art, icon }) =>
    ["a", "b"].map((side) => ({
      key: `${id}:${side}`,
      picture: { id, name, art, ...(icon ? { icon } : {}) },
    })),
  );
  return { ok: true, state: { cards: shuffled(cards, random), faceUp: [], matched: [] } };
}

/**
 * Turn the card at `index` face up. Nothing happens for a card already up or
 * matched, while a mismatch waits to be turned back, or off the board.
 */
export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
  if (!card || state.faceUp.length >= 2 || state.faceUp.includes(index)) return state;
  if (state.matched.includes(card.picture.id)) return state;

  const [first] = state.faceUp;
  if (first !== undefined && state.cards[first]!.picture.id === card.picture.id) {
    return { ...state, faceUp: [], matched: [...state.matched, card.picture.id] };
  }
  // A first card, or a mismatch: both stay up until `settleConcentration`.
  return { ...state, faceUp: [...state.faceUp, index] };
}

/** Turn a compared mismatch face down; anything else is left as it is. */
export function settleConcentration(state: ConcentrationState): ConcentrationState {
  return state.faceUp.length === 2 ? { ...state, faceUp: [] } : state;
}

/** Every dealt picture has been matched. */
export function concentrationComplete(state: ConcentrationState): boolean {
  return state.cards.length > 0 && state.cards.every((card) => state.matched.includes(card.picture.id));
}
