/**
 * What's Missing? — the round core of the camp game (#810, epic #801, on the
 * spoiler-safe catalog of #802): before and after views of the selected
 * crew's camp, built on copies so play never touches the real layout or the
 * edits waiting to sync.
 *
 * The game shows the camp as it stands, then the same camp with one fair
 * change, and the party says what changed. Fairness rules, all decided here:
 *
 * - Duplicate ids collapse (first wins) before anything else reads the input.
 * - A piece is an eligible change target only when it is clearly visible
 *   (`visible !== false` and a non-empty `art`), looks distinct (no other
 *   piece shares its name and art, so identical decorations are never
 *   offered), stands alone in its `spot`, and overlaps no present piece (an
 *   id in its `overlaps` that names another piece of this input; ids that
 *   name nothing here are stale and ignored).
 * - Fewer than 3 eligible pieces refuses the round (`too-few-pieces`, with
 *   `have` the eligible count): a sparse camp gets no unfair question.
 * - Easy rounds (the default) remove exactly one piece. Harder rounds need at
 *   least 5 eligible pieces, else they fall back to an easy one-removal round
 *   (`difficulty: "easy"`): two removals by default, one piece moved to the
 *   first genuinely empty `emptySpots` entry (a spot no input piece occupies;
 *   none free falls back to two removals), or two pieces swapping spots, both
 *   answers.
 * - `before` copies every (deduplicated) input piece; `after` differs only by
 *   the changes, so every unrelated detail — friends and their rotation
 *   included — is held still, deep-equal between the two views.
 * - `answers` is the union of the changes' `answerIds`: what a correct answer
 *   names for each change.
 *
 * One change entry is recorded per action, its `pieceIds` listing every piece
 * the action touches (two for a double removal or a swap) and `fromSpot` /
 * `toSpot` carried by a move.
 *
 * Nothing here writes: the module imports nothing, the input is never
 * mutated, and every returned piece is a copy, so no sync work can be queued
 * by playing (epic #801: play never edits the real camp).
 */

export interface CampPieceInput {
  id: string;
  name: string;
  art: string | null;
  spot: string;
  visible?: boolean;
  overlaps?: string[];
}

export type WhatsMissingDifficulty = "easy" | "harder";

export type WhatsMissingChangeKind = "removed" | "moved" | "swapped";

export interface WhatsMissingChange {
  kind: WhatsMissingChangeKind;
  /** Every piece the action touches (two for a double removal or a swap). */
  pieceIds: string[];
  /** What a correct answer names for this change. */
  answerIds: string[];
  /** Moves only: the spot the piece stood at and the spot it moved to. */
  fromSpot?: string;
  toSpot?: string;
}

export interface WhatsMissingRound {
  /** A copy of every input piece (duplicate ids collapsed, first wins). */
  before: CampPieceInput[];
  /** The same camp with only the changes applied; unrelated pieces deep-equal. */
  after: CampPieceInput[];
  changes: WhatsMissingChange[];
  /** The union of the changes' `answerIds`. */
  answers: string[];
  difficulty: WhatsMissingDifficulty;
}

export type WhatsMissingRoundResult =
  | { ok: true; round: WhatsMissingRound }
  | { ok: false; reason: "too-few-pieces"; have: number };

export interface WhatsMissingRoundOptions {
  /** Defaults to "easy": exactly one removal. */
  difficulty?: WhatsMissingDifficulty;
  /** Harder rounds only: "removed" (default), "moved" or "swapped". */
  changeKind?: WhatsMissingChangeKind;
  /** Candidate destinations for a move, in order; occupied spots do not count. */
  emptySpots?: string[];
  /** Injected randomness controlling target choice; defaults to Math.random. */
  random?: () => number;
}

/** Fewer eligible pieces than this refuses the round outright. */
const MIN_ELIGIBLE = 3;
/** A harder round needs at least this many eligible pieces, else it eases off. */
const HARDER_ELIGIBLE = 5;

/** Duplicate ids collapse, first wins, keeping input order. */
function dedupPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const seen = new Set<string>();
  const out: CampPieceInput[] = [];
  for (const piece of pieces) {
    if (seen.has(piece.id)) continue;
    seen.add(piece.id);
    out.push(piece);
  }
  return out;
}

/** A deep copy of one piece: mutating it never reaches the input. */
function copyPiece(piece: CampPieceInput): CampPieceInput {
  return { ...piece, ...(piece.overlaps ? { overlaps: [...piece.overlaps] } : {}) };
}

/**
 * The pieces a change may target, in input order: clearly visible, looking
 * distinct, alone in their spot and overlapping no present piece. Compared
 * against every deduplicated input piece, visible or not.
 */
function eligibleFrom(unique: readonly CampPieceInput[]): CampPieceInput[] {
  return unique.filter((piece) => {
    if (piece.visible === false) return false;
    if (typeof piece.art !== "string" || piece.art.length === 0) return false;
    return unique.every((other) => {
      if (other.id === piece.id) return true;
      if (other.name === piece.name && other.art === piece.art) return false; // identical decorations
      if (other.spot === piece.spot) return false; // alone in its spot
      if ((piece.overlaps ?? []).includes(other.id)) return false; // overlapping a present piece
      return true;
    });
  });
}

/**
 * The eligible change targets among the given pieces, as copies. Duplicate
 * ids collapse (first wins) before eligibility is read.
 */
export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  return eligibleFrom(dedupPieces(pieces)).map(copyPiece);
}

/** `random` mapped to an index of `count`, clamped; a non-finite roll reads as 0. */
function pickIndex(random: () => number, count: number): number {
  const roll = random();
  const value = Number.isFinite(roll) ? roll : 0;
  const index = Math.floor(value * count);
  return Math.min(Math.max(index, 0), count - 1);
}

function pickOne(eligible: readonly CampPieceInput[], random: () => number): CampPieceInput {
  return eligible[pickIndex(random, eligible.length)]!;
}

/** Two distinct targets: the second picked from the pieces the first left. */
function pickTwo(
  eligible: readonly CampPieceInput[],
  random: () => number,
): [CampPieceInput, CampPieceInput] {
  const firstIndex = pickIndex(random, eligible.length);
  const first = eligible[firstIndex]!;
  const rest = eligible.filter((_, index) => index !== firstIndex);
  const second = rest[pickIndex(random, rest.length)]!;
  return [first, second];
}

/** The first `emptySpots` entry no input piece occupies, or null when none is free. */
function firstEmptySpot(unique: readonly CampPieceInput[], emptySpots: readonly string[]): string | null {
  const occupied = new Set(unique.map((piece) => piece.spot));
  for (const spot of emptySpots) {
    if (!occupied.has(spot)) return spot;
  }
  return null;
}

function roundOf(
  before: CampPieceInput[],
  after: CampPieceInput[],
  changes: WhatsMissingChange[],
  difficulty: WhatsMissingDifficulty,
): WhatsMissingRoundResult {
  const answers: string[] = [];
  for (const change of changes) {
    for (const id of change.answerIds) {
      if (!answers.includes(id)) answers.push(id);
    }
  }
  return { ok: true, round: { before, after, changes, answers, difficulty } };
}

/** Easy: exactly one clearly visible piece removed. */
function oneRemoval(
  before: CampPieceInput[],
  eligible: readonly CampPieceInput[],
  random: () => number,
  difficulty: WhatsMissingDifficulty,
): WhatsMissingRoundResult {
  const target = pickOne(eligible, random);
  const change: WhatsMissingChange = { kind: "removed", pieceIds: [target.id], answerIds: [target.id] };
  const after = before.filter((piece) => piece.id !== target.id).map(copyPiece);
  return roundOf(before, after, [change], difficulty);
}

/** Harder, removed: two clearly visible pieces removed. */
function twoRemovals(
  before: CampPieceInput[],
  eligible: readonly CampPieceInput[],
  random: () => number,
): WhatsMissingRoundResult {
  const [a, b] = pickTwo(eligible, random);
  const change: WhatsMissingChange = { kind: "removed", pieceIds: [a.id, b.id], answerIds: [a.id, b.id] };
  const after = before.filter((piece) => piece.id !== a.id && piece.id !== b.id).map(copyPiece);
  return roundOf(before, after, [change], "harder");
}

/** Harder, moved: one piece relocated to a genuinely empty spot. */
function moved(
  before: CampPieceInput[],
  eligible: readonly CampPieceInput[],
  random: () => number,
  toSpot: string,
): WhatsMissingRoundResult {
  const target = pickOne(eligible, random);
  const change: WhatsMissingChange = {
    kind: "moved",
    pieceIds: [target.id],
    answerIds: [target.id],
    fromSpot: target.spot,
    toSpot,
  };
  const after = before.map((piece) =>
    piece.id === target.id ? { ...copyPiece(piece), spot: toSpot } : copyPiece(piece),
  );
  return roundOf(before, after, [change], "harder");
}

/** Harder, swapped: two pieces exchange spots, both answers. */
function swapped(
  before: CampPieceInput[],
  eligible: readonly CampPieceInput[],
  random: () => number,
): WhatsMissingRoundResult {
  const [a, b] = pickTwo(eligible, random);
  const change: WhatsMissingChange = { kind: "swapped", pieceIds: [a.id, b.id], answerIds: [a.id, b.id] };
  const after = before.map((piece) => {
    if (piece.id === a.id) return { ...copyPiece(piece), spot: b.spot };
    if (piece.id === b.id) return { ...copyPiece(piece), spot: a.spot };
    return copyPiece(piece);
  });
  return roundOf(before, after, [change], "harder");
}

/**
 * Build one round of What's Missing? on copies of the given camp pieces.
 * Refuses with `too-few-pieces` (and `have` the eligible count) when fewer
 * than 3 pieces are eligible; a harder round on a sparser camp falls back to
 * an easy one-removal round. The input is never mutated.
 */
export function createWhatsMissingRound(
  pieces: readonly CampPieceInput[],
  options: WhatsMissingRoundOptions = {},
): WhatsMissingRoundResult {
  const unique = dedupPieces(pieces);
  const eligible = eligibleFrom(unique);
  if (eligible.length < MIN_ELIGIBLE) {
    return { ok: false, reason: "too-few-pieces", have: eligible.length };
  }
  const random = options.random ?? Math.random;
  const before = unique.map(copyPiece);

  // Easy is exactly one removal, whatever change kind was asked for.
  if (options.difficulty !== "harder") {
    return oneRemoval(before, eligible, random, "easy");
  }
  // A sparse camp cannot ask a harder question fairly: ease off to one removal.
  if (eligible.length < HARDER_ELIGIBLE) {
    return oneRemoval(before, eligible, random, "easy");
  }
  const changeKind = options.changeKind ?? "removed";
  if (changeKind === "moved") {
    const toSpot = firstEmptySpot(unique, options.emptySpots ?? []);
    if (toSpot !== null) {
      return moved(before, eligible, random, toSpot);
    }
    // No genuinely empty spot to move to: fall back to two removals.
  }
  if (changeKind === "swapped") {
    return swapped(before, eligible, random);
  }
  return twoRemovals(before, eligible, random);
}
