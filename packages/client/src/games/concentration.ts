/**
 * Creature Concentration: a memory game of face-down pairs (#812, epic #801).
 *
 * A pure deck and state core, exported for the round component and for
 * tests. No fetch, no writes, no DOM: the same functions drive the screen
 * and the invariants the tests assert.
 *
 * The deal:
 *   - Pictures are distinct by `id`; duplicate inputs collapse to the first
 *     occurrence, and the input array is never mutated.
 *   - `pairs` is explicit and at least 2. When the distinct pictures are
 *     fewer than `pairs`, the deal is refused (`too-few-pictures`, with
 *     `needed` and `have`): never padded with invented pictures, never
 *     silently capped.
 *   - Otherwise exactly `pairs` pictures are dealt, two cards each, with
 *     unique stable keys, shuffled by the given `random` (Fisher-Yates),
 *     `faceUp: []` and `matched: []`.
 *
 * The flips:
 *   - Flip is by card index. Flipping the already-up card (a double tap), a
 *     matched card, or any card while a mismatch awaits settlement leaves
 *     the observable state unchanged.
 *   - A matching second flip adds the picture id to `matched` (the pair
 *     stays visible) and clears `faceUp`.
 *   - A mismatching second flip leaves both indices in `faceUp`: the child
 *     compares them before `settleConcentration` turns them back over.
 *     There is no instant flip-back.
 *
 * Completion is observable when `matched` covers every dealt picture.
 * Re-dealing is replay.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}

export interface ConcentrationCard {
  /** Unique and stable for the round: picture id plus which of the two it is. */
  key: string;
  picture: { id: string; name: string; art: string | null };
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards: one flipping, or two awaiting comparison. */
  faceUp: number[];
  /** Picture ids already matched; those cards stay visible. */
  matched: string[];
}

export type DealResult =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** Distinct pictures by id, first occurrence wins, input untouched. */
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

/** Fisher-Yates over a copy, driven by `random` ([0,1)); the input is not mutated. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): DealResult {
  const distinct = distinctPictures(pictures);
  if (!Number.isInteger(pairs) || pairs < 2 || distinct.length < pairs) {
    return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  }
  const chosen = distinct.slice(0, pairs);
  const cards: ConcentrationCard[] = chosen.flatMap((picture) =>
    [0, 1].map((copy) => ({
      key: `${picture.id}#${copy}`,
      picture: { id: picture.id, name: picture.name, art: picture.art },
    })),
  );
  return {
    ok: true,
    state: { cards: shuffled(cards, random), faceUp: [], matched: [] },
  };
}

export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
  if (!card) return state; // out of range: no-op
  if (state.faceUp.includes(index)) return state; // double tap on one card
  if (state.matched.includes(card.picture.id)) return state; // already matched
  // A mismatch awaiting settlement: no extra flips until it is settled.
  if (state.faceUp.length >= 2) return state;

  const faceUp = [...state.faceUp, index];
  if (faceUp.length < 2) return { ...state, faceUp };

  const [first, second] = faceUp as [number, number];
  const a = state.cards[first]!;
  const b = state.cards[second]!;
  if (a.picture.id === b.picture.id) {
    // A match: the pair stays visible via `matched`, no longer "face up".
    return { ...state, faceUp: [], matched: [...state.matched, a.picture.id] };
  }
  // A mismatch: both stay face up so the child can compare them.
  return { ...state, faceUp };
}

export function settleConcentration(state: ConcentrationState): ConcentrationState {
  if (state.faceUp.length !== 2) return state; // nothing compared: no-op
  const [first, second] = state.faceUp as [number, number];
  const a = state.cards[first]!;
  const b = state.cards[second]!;
  if (a.picture.id === b.picture.id) return state; // a match settles itself
  return { ...state, faceUp: [] };
}

/** Every dealt picture matched: the round is complete. */
export function concentrationComplete(state: ConcentrationState): boolean {
  const dealt = new Set(state.cards.map((card) => card.picture.id));
  return dealt.size > 0 && [...dealt].every((id) => state.matched.includes(id));
}
