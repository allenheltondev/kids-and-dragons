/**
 * Creature Concentration: the pure deck and state core (#812, epic #801).
 *
 * A memory game of face-down pairs dealt from the spoiler-safe #802 catalog's
 * pictures. Everything here is pure and write-nothing: a deal reads the
 * pictures it is given, and flips and settles return new state, so a round can
 * be replayed by dealing again and play never edits the real camp.
 *
 * The rules, in the shape the interface contract states them:
 *
 *   - Distinct by `id`: duplicate inputs collapse to their first occurrence,
 *     and the input array is never mutated.
 *   - `pairs` is explicit and at least 2. When the distinct pictures are fewer
 *     than `pairs`, the deal is refused (`too-few-pictures`, with `needed` and
 *     `have`) rather than padded with invented pictures or silently capped.
 *     Otherwise exactly `pairs` pictures are dealt, two cards each, with unique
 *     stable keys, shuffled, `faceUp: []` and `matched: []`.
 *   - Flips are by index. Flipping the already-up card, a matched card, or any
 *     card while a compared mismatch awaits settlement leaves the state
 *     unchanged (a double tap or an extra flip during comparison does
 *     nothing). A matching second flip adds the picture id to `matched` and the
 *     pair stays visible; a mismatching second flip leaves both cards in
 *     `faceUp` so the child can compare them before they turn back over.
 *   - `settleConcentration` turns a compared mismatch face down; it is a no-op
 *     otherwise.
 *   - Completion is observable when `matched` covers every dealt picture
 *     (`concentrationComplete`). Re-dealing is replay, and the shuffle makes
 *     each replay a fresh arrangement.
 *
 * Invariant the flips maintain: `faceUp` holds zero, one, or two indices, and
 * two only while a mismatch awaits settlement (a match resolves at once into
 * `matched`). Matched cards leave `faceUp` because `faceUp` counts unmatched
 * face-up cards only; they stay visible through `matched`.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}

export interface ConcentrationCard {
  /** Unique and stable for the round: derived from the picture id and copy. */
  key: string;
  picture: { id: string; name: string; art: string | null };
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards: none, one, or a compared mismatch. */
  faceUp: number[];
  /** Picture ids whose pair has been found; those cards stay visible. */
  matched: string[];
}

export type ConcentrationDeal =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** The smallest board a round will deal: one pair is not a memory game. */
export const CONCENTRATION_MIN_PAIRS = 2;

/** First occurrence per id wins; the input array and its entries are only read. */
function distinctPictures(pictures: readonly ConcentrationPicture[]): ConcentrationPicture[] {
  const seen = new Set<string>();
  const out: ConcentrationPicture[] = [];
  for (const picture of pictures) {
    if (seen.has(picture.id)) continue;
    seen.add(picture.id);
    out.push(picture);
  }
  return out;
}

/** Fisher-Yates over a copy, so the caller's array is never reordered. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    // Clamped so a random source at the edge of [0,1) cannot index past the end.
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/**
 * Deal a board of `pairs` pictures, two cards each, shuffled. The picture
 * choice and the card order both draw on `random`, so a replay (a fresh deal)
 * shuffles again. Refused, never padded or capped, when there are too few
 * distinct pictures.
 */
export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): ConcentrationDeal {
  const distinct = distinctPictures(pictures);
  const requested = Math.trunc(pairs);
  const needed = Number.isFinite(requested) ? Math.max(CONCENTRATION_MIN_PAIRS, requested) : CONCENTRATION_MIN_PAIRS;
  if (!Number.isFinite(requested) || requested < CONCENTRATION_MIN_PAIRS || distinct.length < needed) {
    return { ok: false, reason: "too-few-pictures", needed, have: distinct.length };
  }
  const chosen = shuffled(distinct, random).slice(0, needed);
  const cards: ConcentrationCard[] = [];
  for (const picture of chosen) {
    for (let copy = 0; copy < 2; copy += 1) {
      cards.push({
        key: `${picture.id}#${copy}`,
        picture: { id: picture.id, name: picture.name, art: picture.art },
      });
    }
  }
  return { ok: true, state: { cards: shuffled(cards, random), faceUp: [], matched: [] } };
}

/**
 * Flip the card at `index`. Anything that is not a fresh flip of a face-down,
 * unmatched card while no comparison is pending returns the state unchanged:
 * the already-up card (a double tap), a matched card, any card during a
 * compared mismatch, and an out-of-range index.
 */
export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = Number.isInteger(index) ? state.cards[index] : undefined;
  if (!card) return state;
  if (state.matched.includes(card.picture.id)) return state;
  if (state.faceUp.includes(index)) return state;
  if (state.faceUp.length >= 2) return state; // a compared mismatch awaits settlement
  const faceUp = [...state.faceUp, index];
  if (faceUp.length === 2) {
    const first = state.cards[faceUp[0] as number];
    if (first && first.picture.id === card.picture.id) {
      // A match: the id joins `matched` and the pair stays visible there.
      return { ...state, faceUp: [], matched: [...state.matched, card.picture.id] };
    }
    // A mismatch: both stay face up for the child to compare. No instant
    // flip-back; `settleConcentration` turns them over.
  }
  return { ...state, faceUp };
}

/** Turn a compared mismatch face down. A no-op in every other situation. */
export function settleConcentration(state: ConcentrationState): ConcentrationState {
  if (state.faceUp.length !== 2) return state;
  const [a, b] = state.faceUp as [number, number];
  const first = state.cards[a];
  const second = state.cards[b];
  if (!first || !second || first.picture.id === second.picture.id) return state;
  return { ...state, faceUp: [] };
}

/** Whether the card at `index` shows its picture: face up, or matched. */
export function concentrationCardFaceUp(state: ConcentrationState, index: number): boolean {
  const card = state.cards[index];
  if (!card) return false;
  return state.faceUp.includes(index) || state.matched.includes(card.picture.id);
}

/** Whether two mismatched cards are face up, waiting to be turned back over. */
export function concentrationAwaitingSettlement(state: ConcentrationState): boolean {
  if (state.faceUp.length !== 2) return false;
  const [a, b] = state.faceUp as [number, number];
  const first = state.cards[a];
  const second = state.cards[b];
  return Boolean(first && second && first.picture.id !== second.picture.id);
}

/** Whether `matched` covers every dealt picture: the board is finished. */
export function concentrationComplete(state: ConcentrationState): boolean {
  const ids = new Set(state.cards.map((card) => card.picture.id));
  if (ids.size === 0) return false;
  return [...ids].every((id) => state.matched.includes(id));
}

/**
 * The assistive label for the card at `index`. A face-down card is announced
 * by its position only, never by its picture's name, so a screen reader does
 * not give the memory away; a face-up or matched card names its picture.
 */
export function concentrationCardLabel(state: ConcentrationState, index: number): string {
  const card = state.cards[index];
  const position = `Card ${index + 1}`;
  if (!card) return position;
  if (!concentrationCardFaceUp(state, index)) return `${position}, face down`;
  return state.matched.includes(card.picture.id)
    ? `${position}, ${card.picture.name}, matched`
    : `${position}, ${card.picture.name}`;
}
