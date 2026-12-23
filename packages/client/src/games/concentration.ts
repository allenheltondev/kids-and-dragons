/**
 * Creature Concentration: the pure deck and state core (#812, epic #801).
 *
 * A memory game with face-down pairs of familiar pictures. The rules, as
 * pure functions over an immutable state, so the round component draws
 * whatever the state says and the tests can drive every path without a
 * browser:
 *
 *   - `dealConcentration` picks `pairs` distinct pictures (by id, duplicates
 *     collapsed, input never mutated), deals exactly two cards each with
 *     unique stable keys, shuffled. Too few distinct pictures is a refusal
 *     that says what was needed and what there was; it never pads with
 *     invented pictures and never silently caps the board.
 *   - `flipConcentration` flips a card by index. Flipping the already-up
 *     card, a matched card, or any card while a mismatch awaits settlement
 *     leaves the state unchanged (double taps and extra flips during
 *     comparison are ignored). A matching second flip adds the picture id
 *     to `matched` and the pair stays visible; a mismatching second flip
 *     leaves both cards in `faceUp` so the child can compare them.
 *   - `settleConcentration` turns a compared mismatch back face-down; it is
 *     a no-op in every other situation.
 *   - Completion is observable when `matched` covers every dealt picture.
 *     Re-dealing is replay: a fresh shuffle each time.
 *
 * Nothing here writes anywhere and nothing here knows about the DOM.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}

export interface ConcentrationCard {
  /** Stable unique key for this card within the deal (picture id + copy number). */
  key: string;
  picture: { id: string; name: string; art: string | null };
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards (0, 1 or 2 of them). */
  faceUp: number[];
  /** Picture ids whose pair has been matched; those cards stay visible. */
  matched: string[];
}

export type DealResult =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** Fisher-Yates shuffle driven by the given random source, returning a new array. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Deal a board of `pairs` pictures, two cards each, shuffled.
 *
 * Distinct pictures are counted by id; duplicate inputs collapse to the
 * first occurrence and the input array is never mutated. When the distinct
 * count is below `pairs`, the refusal names `needed` (the pairs asked for)
 * and `have` (the distinct pictures available).
 */
export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): DealResult {
  // Distinct by id, first occurrence wins, input untouched.
  const distinct: ConcentrationPicture[] = [];
  const seen = new Set<string>();
  for (const picture of pictures) {
    if (seen.has(picture.id)) continue;
    seen.add(picture.id);
    distinct.push(picture);
  }

  if (distinct.length < pairs) {
    return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  }

  const chosen = shuffled(distinct, random).slice(0, pairs);
  const cards: ConcentrationCard[] = [];
  for (const picture of chosen) {
    for (let copy = 0; copy < 2; copy += 1) {
      cards.push({
        key: `${picture.id}#${copy}`,
        picture: { id: picture.id, name: picture.name, art: picture.art },
      });
    }
  }

  return {
    ok: true,
    state: {
      cards: shuffled(cards, random),
      faceUp: [],
      matched: [],
    },
  };
}

/**
 * Flip the card at `index`.
 *
 * Returns the same state object (unchanged) when the flip is not allowed:
 * the index is out of range, the card is already face-up, the card's picture
 * is already matched, or a mismatch is still awaiting settlement (two cards
 * are face-up and do not match). Otherwise returns a new state.
 */
export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  if (index < 0 || index >= state.cards.length) return state;

  const card = state.cards[index]!;

  // A matched card stays visible and cannot be flipped again.
  if (state.matched.includes(card.picture.id)) return state;

  // The already-up card: a double tap changes nothing.
  if (state.faceUp.includes(index)) return state;

  // A mismatch awaiting settlement: extra flips during comparison are ignored.
  if (state.faceUp.length >= 2) return state;

  const faceUp = [...state.faceUp, index];

  if (faceUp.length === 2) {
    const [first, second] = faceUp;
    const a = state.cards[first!]!.picture.id;
    const b = state.cards[second!]!.picture.id;
    if (a === b) {
      // A match: the pair stays visible, faceUp clears for the next turn.
      return { ...state, faceUp: [], matched: [...state.matched, a] };
    }
    // A mismatch: both stay face-up so the child can compare them.
    return { ...state, faceUp };
  }

  return { ...state, faceUp };
}

/**
 * Turn a compared mismatch back face-down.
 *
 * Only acts when exactly two cards are face-up and they do not match; in
 * every other situation (nothing up, one card up, a matched pair) it
 * returns the state unchanged.
 */
export function settleConcentration(state: ConcentrationState): ConcentrationState {
  if (state.faceUp.length !== 2) return state;
  const [first, second] = state.faceUp;
  const a = state.cards[first!]!.picture.id;
  const b = state.cards[second!]!.picture.id;
  if (a === b) return state;
  return { ...state, faceUp: [] };
}

/** Whether every dealt picture has been matched: the round is complete. */
export function concentrationComplete(state: ConcentrationState): boolean {
  const dealt = new Set(state.cards.map((card) => card.picture.id));
  return [...dealt].every((id) => state.matched.includes(id));
}

/** The distinct picture ids dealt on this board, in deal order. */
export function dealtPictureIds(state: ConcentrationState): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const card of state.cards) {
    if (seen.has(card.picture.id)) continue;
    seen.add(card.picture.id);
    out.push(card.picture.id);
  }
  return out;
}
