/**
 * Creature Concentration: a memory game of face-down pairs (#812, epic #801).
 *
 * A pure deck/state core, no fetch and no writes. The shell (#803) owns the
 * picker, starting and replaying a round; this module owns the cards:
 *
 *   - `dealConcentration` takes the catalog's distinct pictures (#802) and a
 *     pair count and deals exactly two cards per picture, shuffled. Too few
 *     distinct pictures is a refusal that says how many more are needed,
 *     never a padded or silently capped board.
 *   - `flipConcentration` turns one card face-up by index. A double tap on
 *     the same card, a tap on a matched card, or any tap while a mismatch
 *     waits to be settled changes nothing. A matching second flip keeps both
 *     cards visible and records the picture id; a mismatching one leaves both
 *     face-up so the child can compare them before they turn back over.
 *   - `settleConcentration` turns a compared mismatch face-down again; it is
 *     a no-op when nothing is being compared.
 *
 * Completion is observable: `matched` covers every dealt picture id. Replay
 * is a fresh deal. Face-down cards carry their picture for the deal to draw
 * from, so assistive labels must come from `faceUp` and `matched`, never from
 * the card's picture, to keep face-down names hidden.
 */

export interface ConcentrationPicture {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}

export interface ConcentrationCard {
  /** Stable per deal: the picture id plus which of its two cards this is. */
  key: string;
  picture: { id: string; name: string; art: string | null };
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched face-up cards: one waiting, or two being compared. */
  faceUp: number[];
  /** Picture ids whose two cards are matched and stay visible. */
  matched: string[];
}

export type DealResult =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** Distinct pictures by id, first occurrence wins; the input is never mutated. */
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

/** Fisher-Yates over a copy, driven by `random` (default Math.random). */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const hold = out[i]!;
    out[i] = out[j]!;
    out[j] = hold;
  }
  return out;
}

export function dealConcentration(
  pictures: readonly ConcentrationPicture[],
  pairs: number,
  random: () => number = Math.random,
): DealResult {
  const distinct = distinctPictures(pictures);
  if (pairs < 2 || distinct.length < pairs) {
    return { ok: false, reason: "too-few-pictures", needed: pairs, have: distinct.length };
  }
  const dealt = shuffled(distinct, random).slice(0, pairs);
  const cards: ConcentrationCard[] = shuffled(
    dealt.flatMap((picture) => [
      { key: `${picture.id}:0`, picture: { id: picture.id, name: picture.name, art: picture.art } },
      { key: `${picture.id}:1`, picture: { id: picture.id, name: picture.name, art: picture.art } },
    ]),
    random,
  );
  return { ok: true, state: { cards, faceUp: [], matched: [] } };
}

/** Whether a mismatch is being compared right now: two face-up cards that do not match. */
function comparingMismatch(state: ConcentrationState): boolean {
  if (state.faceUp.length !== 2) return false;
  const [a, b] = state.faceUp;
  return state.cards[a!]!.picture.id !== state.cards[b!]!.picture.id;
}

export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
  if (!card) return state;
  // A double tap on the card already up, a matched card, or any tap while a
  // mismatch waits to be settled: nothing changes.
  if (state.faceUp.includes(index)) return state;
  if (state.matched.includes(card.picture.id)) return state;
  if (comparingMismatch(state)) return state;

  const faceUp = [...state.faceUp, index];
  if (faceUp.length === 2) {
    const [first, second] = faceUp;
    if (state.cards[first!]!.picture.id === card.picture.id) {
      // A match: both stay visible and the picture id is recorded.
      return { ...state, faceUp: [], matched: [...state.matched, card.picture.id] };
    }
    // A mismatch: both stay face-up for the child to compare; settling turns
    // them back over.
    return { ...state, faceUp };
  }
  return { ...state, faceUp };
}

export function settleConcentration(state: ConcentrationState): ConcentrationState {
  if (!comparingMismatch(state)) return state;
  return { ...state, faceUp: [] };
}

/** Every dealt picture id, for the round to read completion from. */
export function dealtPictureIds(state: ConcentrationState): string[] {
  return [...new Set(state.cards.map((card) => card.picture.id))];
}

/** Whether the round is won: every dealt picture is matched. */
export function concentrationComplete(state: ConcentrationState): boolean {
  const dealt = dealtPictureIds(state);
  return dealt.length > 0 && dealt.every((id) => state.matched.includes(id));
}
