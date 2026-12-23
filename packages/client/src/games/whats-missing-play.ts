/** What's Missing? play core (#811, epic #801). Pure: no fetch, no writes.
 * Plays one #810 round as a phase machine (study -> transition -> finding,
 * with peek, reveal and exit). The round is copied on the way in and every
 * projection hands out fresh copies, so the real camp is never mutated and
 * its piece objects are never handed out. The goal is set before study and
 * names no answer piece. Wrong guesses cost nothing (a friendly retry, each
 * recorded once), found answers survive a peek, and finding every answer
 * reveals the original scene on its own. Exit is final from any phase. */

import type { CampPieceInput, WhatsMissingChange } from "./whats-missing-scene";

/** A camp piece as #810 deals it. */
export type Piece = CampPieceInput;

/** The round to play: #810's shape. `difficulty` and the spot fields ride along unused. */
export interface WhatsMissingPlayRound {
  before: Piece[];
  after: Piece[];
  changes: WhatsMissingChange[];
  answers: string[];
  difficulty?: "easy" | "harder";
}

export type WhatsMissingPhase = "study" | "transition" | "finding" | "revealed" | "exited";

/** How the change is covered while the scene swaps: the magical cloud, or a simple transition under reduced motion. */
export type WhatsMissingTransition = "cloud" | "simple";

export interface WhatsMissingState {
  phase: WhatsMissingPhase;
  transition: WhatsMissingTransition;
  reducedMotion: boolean;
  /** Set before study; says what to look for and names no answer piece. */
  goal: string;
  /** Answer ids found so far, in the order they were tapped. */
  found: string[];
  /** Wrong guesses, each recorded once; play continues, no penalty. */
  guesses: string[];
  peeks: number;
  /** The round, copied at start. Projections hand out copies of these pieces. */
  round: {
    before: Piece[];
    after: Piece[];
    changes: WhatsMissingChange[];
    answers: string[];
  };
}

/** Convenience alias for the state the functions pass around. */
export type State = WhatsMissingState;

export type WhatsMissingStart =
  | { ok: true; state: WhatsMissingState }
  | { ok: false; reason: "invalid-round" };

const copyPiece = (piece: Piece): Piece =>
  piece.overlaps ? { ...piece, overlaps: [...piece.overlaps] } : { ...piece };

const copyChange = (change: WhatsMissingChange): WhatsMissingChange => ({
  ...change,
  pieceIds: [...change.pieceIds],
  answerIds: [...change.answerIds],
});

/** The goal, set before study. Removal rounds say what is missing; move and swap rounds say to tap what changed. No answer piece is named. */
function goalFor(changes: readonly WhatsMissingChange[], answerCount: number): string {
  const kinds = new Set(changes.map((change) => change.kind));
  const study = "Study it as long as you like, then tap Ready";
  if (kinds.has("removed")) {
    return answerCount > 1
      ? `Some things are missing from the camp! ${study} and tap what is missing.`
      : `Something is missing from the camp! ${study} and tap what is missing.`;
  }
  if (kinds.has("swapped")) {
    return `Things in the camp swapped places! ${study} and tap what changed.`;
  }
  return answerCount > 1
    ? `Things in the camp moved! ${study} and tap what changed.`
    : `Something in the camp moved! ${study} and tap what changed.`;
}

/** A round is refused when it has no changes or answers, duplicate answers, or an answer absent from `before`. */
function isValidRound(round: WhatsMissingPlayRound | null | undefined): round is WhatsMissingPlayRound {
  if (!round || typeof round !== "object") return false;
  const { before, after, changes, answers } = round;
  if (!Array.isArray(before) || !Array.isArray(after)) return false;
  if (!Array.isArray(changes) || changes.length === 0) return false;
  if (!Array.isArray(answers) || answers.length === 0) return false;
  for (const change of changes) {
    if (!change || (change.kind !== "removed" && change.kind !== "moved" && change.kind !== "swapped")) return false;
    if (!Array.isArray(change.pieceIds) || !Array.isArray(change.answerIds)) return false;
  }
  const seen = new Set<string>();
  for (const answer of answers) {
    if (typeof answer !== "string" || answer.length === 0 || seen.has(answer)) return false;
    seen.add(answer);
  }
  const beforeIds = new Set<string>();
  for (const piece of before) {
    if (piece && typeof piece.id === "string") beforeIds.add(piece.id);
  }
  return answers.every((answer) => beforeIds.has(answer));
}

export function startWhatsMissing(
  round: WhatsMissingPlayRound,
  options: { reducedMotion?: boolean } = {},
): WhatsMissingStart {
  if (!isValidRound(round)) return { ok: false, reason: "invalid-round" };
  const reducedMotion = options.reducedMotion === true;
  const state: WhatsMissingState = {
    phase: "study",
    transition: reducedMotion ? "simple" : "cloud",
    reducedMotion,
    goal: goalFor(round.changes, round.answers.length),
    found: [],
    guesses: [],
    peeks: 0,
    round: {
      before: round.before.map(copyPiece),
      after: round.after.map(copyPiece),
      changes: round.changes.map(copyChange),
      answers: [...round.answers],
    },
  };
  return { ok: true, state };
}

const PHASES: readonly string[] = ["study", "transition", "finding", "revealed", "exited"];

/** A state this module made (or one that survived a JSON round trip). Anything else is passed through untouched. */
function isState(state: unknown): state is WhatsMissingState {
  if (typeof state !== "object" || state === null) return false;
  const s = state as Record<string, unknown>;
  const round = s["round"] as Record<string, unknown> | null;
  return (
    typeof s["phase"] === "string" && PHASES.includes(s["phase"]) &&
    Array.isArray(s["found"]) && Array.isArray(s["guesses"]) &&
    typeof s["peeks"] === "number" &&
    typeof round === "object" && round !== null &&
    Array.isArray(round["before"]) && Array.isArray(round["after"]) &&
    Array.isArray(round["changes"]) && Array.isArray(round["answers"])
  );
}

/** Study -> transition. Ready everywhere else is inert. */
export function readyWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (!isState(state) || state.phase !== "study") return state;
  return { ...state, phase: "transition" };
}

/** Transition -> finding, when the cloud (or the simple transition) has passed. */
export function finishWhatsMissingTransition(state: WhatsMissingState): WhatsMissingState {
  if (!isState(state) || state.phase !== "transition") return state;
  return { ...state, phase: "finding" };
}

/** Finding -> study for another peek at the original scene. Found answers and guesses are kept; Ready resumes. */
export function peekWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (!isState(state) || state.phase !== "finding") return state;
  return { ...state, phase: "study", peeks: state.peeks + 1 };
}

/** Any phase -> exited. Final: nothing later revives the round. */
export function exitWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (!isState(state) || state.phase === "exited") return state;
  return { ...state, phase: "exited" };
}

/** Finding or transition -> revealed, showing the original scene. */
export function revealWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (!isState(state) || (state.phase !== "finding" && state.phase !== "transition")) return state;
  return { ...state, phase: "revealed" };
}

/**
 * A tap on a piece, counted only in finding. An answer not yet found is added
 * to `found`; finding every answer reveals the original scene on its own. Any
 * other tap is a wrong guess, recorded once, and play continues. Repeated taps
 * are inert and return the same state.
 */
export function guessWhatsMissing(state: WhatsMissingState, pieceId: string): WhatsMissingState {
  if (!isState(state) || state.phase !== "finding") return state;
  if (typeof pieceId !== "string" || pieceId.length === 0) return state;
  const answers = state.round.answers;
  if (state.found.includes(pieceId)) return state;
  if (answers.includes(pieceId)) {
    const found = [...state.found, pieceId];
    const complete = answers.every((answer) => found.includes(answer));
    return { ...state, found, phase: complete ? "revealed" : "finding" };
  }
  if (state.guesses.includes(pieceId)) return state;
  return { ...state, guesses: [...state.guesses, pieceId] };
}

/** Partial credit: how many answers are found out of how many there are. */
export function whatsMissingProgress(state: WhatsMissingState): { found: number; total: number; complete: boolean } {
  if (!isState(state)) return { found: 0, total: 0, complete: false };
  const total = state.round.answers.length;
  const found = state.found.length;
  return { found, total, complete: total > 0 && found >= total };
}

/** The scene to draw: the original in study and revealed, the changed scene otherwise. Fresh copies every call. */
export function whatsMissingScene(state: WhatsMissingState): Piece[] {
  if (!isState(state)) return [];
  const source = state.phase === "study" || state.phase === "revealed"
    ? state.round.before
    : state.round.after;
  return source.map(copyPiece);
}

/**
 * The pictured answers to offer: the original pieces when any change is a
 * removal (a missing piece is only pictured in `before`), otherwise the
 * changed scene's pieces, which the child taps directly. Fresh copies every call.
 */
export function whatsMissingChoices(state: WhatsMissingState): Piece[] {
  if (!isState(state)) return [];
  const anyRemoval = state.round.changes.some((change) => change.kind === "removed");
  return (anyRemoval ? state.round.before : state.round.after).map(copyPiece);
}
