/**
 * Creature Concentration's deck and turns (#812, epic #801). Pure: no DOM,
 * no timers, no writes. The round (concentration-game.tsx) only draws it.
 */

import { iconPicture } from "../screens/icons";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

/** Board sizes in pairs, smallest first. A bigger one is offered once enough pictures are found. */
export const BOARD_SIZES = [3, 6, 8] as const;
export const MIN_PAIRS = BOARD_SIZES[0];

export interface Card {
  /** What the card shows: two cards match exactly when these are equal. */
  picture: string;
  entry: CampGameEntry;
}

export interface ConcentrationState {
  deck: readonly Card[];
  /** Unmatched cards face up: one while choosing, two while comparing a mismatch. */
  up: readonly number[];
  /** Cards already paired; they stay face up. */
  matched: readonly number[];
}

export type ConcentrationAction =
  | { type: "flip"; index: number }
  | { type: "turn-back" }
  | { type: "deal"; deck: readonly Card[] };

/**
 * What a child would call one picture. A figure's portrait and its full
 * painting (a found creature, and the same creature as a friend) look alike,
 * so they are one; so are two icon names drawn with one painting.
 */
function pictureOf(entry: CampGameEntry): string | null {
  if (entry.art) return /^\/assets\/(?:entities|cast|characters)\/[^/]+(?=\/)/.exec(entry.art)?.[0] ?? entry.art;
  return entry.icon ? `icon:${iconPicture(entry.icon)}` : null;
}

/** The catalog's pictures a board may deal, one card face per distinct picture. */
export function concentrationPictures(catalog: CampGameCatalog): Card[] {
  const seen = new Map<string, Card>();
  for (const entry of catalog.pictures) {
    const picture = pictureOf(entry);
    if (picture && !seen.has(picture)) seen.set(picture, { picture, entry });
  }
  return [...seen.values()];
}

export function boardSizes(pictures: number): number[] {
  return BOARD_SIZES.filter((pairs) => pairs <= pictures);
}

/** Fisher–Yates, on a copy. */
function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Exactly two cards of each of `pairs` pictures, shuffled. Too few pictures deals no board. */
export function dealDeck(pictures: readonly Card[], pairs: number, random: () => number = Math.random): Card[] {
  if (pairs < 1 || pictures.length < pairs) return [];
  const chosen = shuffled(pictures, random).slice(0, pairs);
  return shuffled([...chosen, ...chosen], random);
}

export function newRound(deck: readonly Card[]): ConcentrationState {
  return { deck, up: [], matched: [] };
}

export function concentrationReduce(state: ConcentrationState, action: ConcentrationAction): ConcentrationState {
  switch (action.type) {
    case "deal":
      return newRound(action.deck);
    case "turn-back":
      return state.up.length === 2 ? { ...state, up: [] } : state;
    case "flip": {
      const { index } = action;
      const card = state.deck[index];
      // A second tap on a face-up card, or any card while two are being
      // compared, changes nothing.
      if (!card || state.up.length === 2 || state.up.includes(index) || state.matched.includes(index)) return state;
      const first = state.up[0];
      if (first === undefined) return { ...state, up: [index] };
      return state.deck[first]!.picture === card.picture
        ? { ...state, up: [], matched: [...state.matched, first, index] }
        : { ...state, up: [first, index] };
    }
  }
}
