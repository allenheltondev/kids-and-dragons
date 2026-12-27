/**
 * Creature Concentration (#812, epic #801): the pure game, apart from its
 * screen. Face-down pairs of pictures the catalog (#802) already proved the
 * household knows — creatures, items or characters — dealt two cards per
 * distinct picture, shuffled on every deal and replay.
 *
 * Forgiving by construction: a mismatch stays face up in a `comparing` phase
 * until the screen settles it (`settleMismatch`), so a child can look before
 * the cards turn back; there is no timer that can fail anyone, no score and
 * no penalty. Double taps on one card, taps on a matched card and extra
 * flips while a mismatch is being compared are ignored, returning the state
 * unchanged. Nothing here writes anywhere: no camp edit, no item spent, no
 * XP, no queued gameplay write.
 */

import type { CampGameEntry } from "./camp-game-catalog";

/** Pairs per board, smallest first: start small, larger as discoveries allow. */
export const CONCENTRATION_BOARD_PAIRS = [3, 6, 8] as const;
export const CONCENTRATION_MIN_PAIRS = CONCENTRATION_BOARD_PAIRS[0];
/** How long a mismatch stays up to compare before it turns back over. */
export const CONCENTRATION_COMPARE_MS = 1400;

export interface ConcentrationCard {
  /** Stable within a deal: `"<pictureId>#0"` / `"<pictureId>#1"`. */
  key: string;
  picture: CampGameEntry;
}

export interface ConcentrationState {
  cards: ConcentrationCard[];
  /** Indices of unmatched cards currently face up: none, one, or a comparing pair. */
  faceUp: number[];
  /** Picture ids already matched; those cards stay visible. */
  matched: string[];
  phase: "playing" | "comparing" | "won";
}

export type ConcentrationDeal =
  | { ok: true; state: ConcentrationState }
  | { ok: false; reason: "too-few-pictures"; needed: number; have: number };

/** Board sizes (in pairs) the discoveries allow, smallest first. */
export function concentrationBoardSizes(pictures: readonly CampGameEntry[]): number[] {
  const have = distinctPictures(pictures).length;
  return CONCENTRATION_BOARD_PAIRS.filter((pairs) => pairs <= have);
}

/** One entry per distinct picture: same id or same image counts once; pictureless entries never deal. */
export function distinctPictures(pictures: readonly CampGameEntry[]): CampGameEntry[] {
  const seenIds = new Set<string>();
  const seenImages = new Set<string>();
  const out: CampGameEntry[] = [];
  for (const picture of pictures) {
    const image = picture.art ?? (picture.icon ? `icon:${picture.icon}` : null);
    if (!image || seenIds.has(picture.id) || seenImages.has(image)) continue;
    seenIds.add(picture.id);
    seenImages.add(image);
    out.push(picture);
  }
  return out;
}

export function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Deal a board of `pairs` pairs from the eligible pictures. Too few distinct
 * pictures is a plain refusal (`too-few-pictures`), never a board padded
 * with undiscovered content. `random` is injectable for tests; replay is
 * simply dealing again, which reshuffles both which pictures play and where
 * they lie.
 */
export function dealConcentration(
  pictures: readonly CampGameEntry[],
  pairs: number = CONCENTRATION_MIN_PAIRS,
  random: () => number = Math.random,
): ConcentrationDeal {
  const distinct = distinctPictures(pictures);
  const wanted = Math.floor(pairs);
  if (!Number.isFinite(wanted) || wanted < 1 || distinct.length < wanted) {
    return { ok: false, reason: "too-few-pictures", needed: Math.max(1, wanted || CONCENTRATION_MIN_PAIRS), have: distinct.length };
  }
  const chosen = shuffled(distinct, random).slice(0, wanted);
  const deck = chosen.flatMap((picture) => [
    { key: `${picture.id}#0`, picture },
    { key: `${picture.id}#1`, picture },
  ]);
  return { ok: true, state: { cards: shuffled(deck, random), faceUp: [], matched: [], phase: "playing" } };
}

/**
 * Replay the same board size from the same pictures, shuffled afresh. When a
 * shuffle lands exactly where the last deal lay, deal again (a few times) so
 * replay is never the board the child just memorised, unless every picture
 * is the same — which distinct pictures rule out.
 */
export function replayConcentration(
  pictures: readonly CampGameEntry[],
  previous: ConcentrationState,
  random: () => number = Math.random,
): ConcentrationDeal {
  const pairs = previous.cards.length / 2;
  const before = previous.cards.map((card) => card.key).join("\n");
  let deal = dealConcentration(pictures, pairs, random);
  for (let attempt = 0; attempt < 8 && deal.ok && deal.state.cards.map((c) => c.key).join("\n") === before; attempt++) {
    deal = dealConcentration(pictures, pairs, random);
  }
  return deal;
}

/**
 * Turn one card over. Ignored taps return the very same state: a double tap
 * on the card already up, a matched card, any card while a mismatch is being
 * compared, and anything after the final pair.
 */
export function flipConcentration(state: ConcentrationState, index: number): ConcentrationState {
  const card = state.cards[index];
  if (!card || state.phase !== "playing") return state;
  if (state.faceUp.includes(index) || state.matched.includes(card.picture.id)) return state;
  if (state.faceUp.length === 0) return { ...state, faceUp: [index] };
  const first = state.cards[state.faceUp[0]!]!;
  if (first.picture.id === card.picture.id) {
    const matched = [...state.matched, card.picture.id];
    return {
      ...state,
      faceUp: [],
      matched,
      phase: matched.length * 2 === state.cards.length ? "won" : "playing",
    };
  }
  return { ...state, faceUp: [state.faceUp[0]!, index], phase: "comparing" };
}

/** Turn a compared mismatch back over. A no-op outside the comparing phase. */
export function settleConcentration(state: ConcentrationState): ConcentrationState {
  if (state.phase !== "comparing") return state;
  return { ...state, faceUp: [], phase: "playing" };
}

export function isFaceUp(state: ConcentrationState, index: number): boolean {
  const card = state.cards[index];
  return card !== undefined && (state.faceUp.includes(index) || state.matched.includes(card.picture.id));
}

/**
 * What assistive tech calls a card. A face-down card is only ever
 * "Face-down card N": its picture's name is not in the label, so the game
 * cannot be read instead of remembered.
 */
export function concentrationCardLabel(state: ConcentrationState, index: number): string {
  const card = state.cards[index];
  if (!card) return "Card";
  if (!isFaceUp(state, index)) return `Face-down card ${index + 1}`;
  return state.matched.includes(card.picture.id) ? `${card.picture.name}, matched` : card.picture.name;
}
