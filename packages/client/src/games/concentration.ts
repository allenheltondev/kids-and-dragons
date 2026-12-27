/**
 * Creature Concentration's deck and turns (#812, epic #801). Pure: no DOM, no
 * timers, no writes. A card is turned by its index; a mismatch stays face up
 * until `settleConcentration`, so a child has as long as they like to compare.
 * A move that is not allowed returns the same state.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  /** An item's icon name, when it has one instead of a picture. */
  icon?: string;
}

export interface ConcentrationCard {
  key: string;
  picture: ConcentrationPicture;
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of the unmatched face-up cards: none, one, or a mismatch being compared. */
  faceUp: number[];
  /** Ids of the pictures whose pair has been found. */
  matched: string[];
}

export type ConcentrationDeal =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** Board sizes in pairs, smallest first: larger ones open up as discoveries allow. */
export const CONCENTRATION_SIZES: readonly number[] = [3, 6, 8];

/** The pictures one per id, the first of each kept. */
export function distinctPictures<T extends { id: string }>(pictures: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const picture of pictures) {
    if (!byId.has(picture.id)) byId.set(picture.id, picture);
  }
  return [...byId.values()];
}

/** The board sizes this many distinct pictures can fill. */
export function concentrationSizes(have: number): number[] {
  return CONCENTRATION_SIZES.filter((pairs) => pairs <= have);
}

/** A shuffled copy (Fisher-Yates). */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Deal `pairs` distinct pictures, two cards each, shuffled face down. Never pads and never deals fewer. */
export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): ConcentrationDeal {
  if (!Number.isInteger(pairs) || pairs < 2) throw new RangeError(`pairs must be a whole number of at least 2, got ${pairs}`);
  const distinct = distinctPictures(pictures);
  if (distinct.length < pairs) {
    return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  }
  const cards = shuffled(distinct, random)
    .slice(0, pairs)
    .flatMap(({ id, name, art, icon }) =>
      ["a", "b"].map((half) => ({
        key: `${id}:${half}`,
        picture: { id, name, art, ...(icon ? { icon } : {}) },
      })),
    );
  return { ok: true, state: { cards: shuffled(cards, random), faceUp: [], matched: [] } };
}

/**
 * Turn the card at `index` face up. Nothing happens for a card already up or
 * matched, for an index with no card, or while a mismatch is being compared.
 */
export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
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

/** Turn a compared mismatch face down again; otherwise nothing happens. */
export function settleConcentration(state: ConcentrationState): ConcentrationState {
  return state.faceUp.length === 2 ? { ...state, faceUp: [] } : state;
}

/** Every dealt picture has been matched. */
export function concentrationComplete(state: ConcentrationState): boolean {
  return state.cards.every((card) => state.matched.includes(card.picture.id));
}
