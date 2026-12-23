/** What's Missing? play core (#811, epic #801). Pure round state machine over
 * a #810 round (whats-missing-scene.ts): study the camp, tap Ready, the cloud
 * passes, find the changes, peek back, reveal the original scene.
 *
 * Every function takes a state and returns a new one; nothing here mutates its
 * input, and the round is copied on start, so play never edits the real camp.
 * Wrong guesses are a friendly retry, never a penalty: they are recorded once
 * and play continues. Exit is final, even mid-transition. */

import type { CampPieceInput } from "./whats-missing-scene";

/** A camp piece as the play core reads it: the #810 round shape. */
export type Piece = CampPieceInput;

/** One change in a round, as the play core reads it (#810 shape). */
export interface PlayChange {
  kind: "removed" | "moved" | "swapped";
  pieceIds: string[];
  answerIds: string[];
}

/** The round a game starts from: #810's round, minus what play does not read. */
export interface WhatsMissingPlayRound {
  before: Piece[];
  after: Piece[];
  changes: PlayChange[];
  answers: string[];
}

export type WhatsMissingPhase = "study" | "transition" | "finding" | "revealed" | "exited";
/** How the change is shown: the magical cloud, or a simple transition under reduced motion. */
export type WhatsMissingTransition = "cloud" | "simple";

export interface WhatsMissingState {
  phase: WhatsMissingPhase;
  transition: WhatsMissingTransition;
  reducedMotion: boolean;
  /** The goal, set before study: what to look for, naming no answer piece. */
  goal: string;
  /** Answer ids found so far. */
  found: string[];
  /** Wrong guesses, each recorded once; a friendly retry, never a penalty. */
  guesses: string[];
  /** How many times the child has peeked back at the original scene. */
  peeks: number;
  /** Copies of the round, so the input is never mutated and play never touches the real camp. */
  before: Piece[];
  after: Piece[];
  changes: PlayChange[];
  answers: string[];
}

export type WhatsMissingStart =
  | { ok: true; state: WhatsMissingState }
  | { ok: false; reason: "invalid-round" };

const copyPiece = (p: Piece): Piece => ({ ...p, overlaps: p.overlaps ? [...p.overlaps] : undefined });
const copyChange = (c: PlayChange): PlayChange => ({ ...c, pieceIds: [...c.pieceIds], answerIds: [...c.answerIds] });

/** The goal, said before study: what is missing (removal rounds) or to tap what
 * changed (move/swap), and never the name of an answer piece. */
function goalFor(changes: readonly PlayChange[]): string {
  const hasRemoval = changes.some((c) => c.kind === "removed");
  const hasMoveOrSwap = changes.some((c) => c.kind === "moved" || c.kind === "swapped");
  if (hasRemoval && hasMoveOrSwap) {
    return "Study your camp closely! Tap Ready when you are ready. Then find what is missing and tap what changed!";
  }
  if (hasRemoval) {
    return "Study your camp closely! Tap Ready when you are ready. Then find what is missing!";
  }
  return "Study your camp closely! Tap Ready when you are ready. Then tap what changed!";
}

export function startWhatsMissing(
  round: WhatsMissingPlayRound,
  options: { reducedMotion?: boolean } = {},
): WhatsMissingStart {
  const changes = round?.changes ?? [];
  const answers = round?.answers ?? [];
  const before = round?.before ?? [];
  if (changes.length === 0 || answers.length === 0) return { ok: false, reason: "invalid-round" };
  if (new Set(answers).size !== answers.length) return { ok: false, reason: "invalid-round" };
  const beforeIds = new Set(before.map((p) => p.id));
  if (answers.some((id) => !beforeIds.has(id))) return { ok: false, reason: "invalid-round" };
  const reducedMotion = options.reducedMotion === true;
  return {
    ok: true,
    state: {
      phase: "study",
      transition: reducedMotion ? "simple" : "cloud",
      reducedMotion,
      goal: goalFor(changes),
      found: [],
      guesses: [],
      peeks: 0,
      before: before.map(copyPiece),
      after: (round.after ?? []).map(copyPiece),
      changes: changes.map(copyChange),
      answers: [...answers],
    },
  };
}

/** Study -> transition: the child has studied as long as she likes and taps Ready. */
export function readyWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (state.phase !== "study") return state;
  return { ...state, phase: "transition" };
}

/** Transition -> finding: the cloud (or the simple transition) has passed. */
export function finishWhatsMissingTransition(state: WhatsMissingState): WhatsMissingState {
  if (state.phase !== "transition") return state;
  return { ...state, phase: "finding" };
}

/** Finding -> study: another peek at the original scene. Found answers are kept,
 * and Ready resumes the round from here. */
export function peekWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (state.phase !== "finding") return state;
  return { ...state, phase: "study", peeks: state.peeks + 1 };
}

/** Any phase -> exited, final: no later transition, guess or peek revives the round. */
export function exitWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited" };
}

/** A tap on a piece. Counts only in finding: a right tap finds an answer (and
 * finding every answer reveals the original scene); a wrong tap is recorded
 * once and play continues. Repeated taps on the same piece are inert. */
export function guessWhatsMissing(state: WhatsMissingState, pieceId: string): WhatsMissingState {
  if (state.phase !== "finding") return state;
  if (state.found.includes(pieceId)) return state;
  if (state.answers.includes(pieceId)) {
    const found = [...state.found, pieceId];
    const complete = state.answers.every((id) => found.includes(id));
    return { ...state, found, phase: complete ? "revealed" : "finding" };
  }
  if (state.guesses.includes(pieceId)) return state;
  return { ...state, guesses: [...state.guesses, pieceId] };
}

/** Finding or transition -> revealed: the original scene is shown at the end. */
export function revealWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (state.phase !== "finding" && state.phase !== "transition") return state;
  return { ...state, phase: "revealed" };
}

/** Partial credit: how many answers are found, of how many, and whether all are. */
export function whatsMissingProgress(state: WhatsMissingState): { found: number; total: number; complete: boolean } {
  const found = state.found.length;
  const total = state.answers.length;
  return { found, total, complete: total > 0 && found >= total };
}

/** The scene to draw: the original in study and revealed, the changed one else. */
export function whatsMissingScene(state: WhatsMissingState): Piece[] {
  return state.phase === "study" || state.phase === "revealed" ? state.before : state.after;
}

/** The pictured answers: the original pieces when anything was removed (a gone
 * piece can only be pictured from before), else the changed scene's pieces. */
export function whatsMissingChoices(state: WhatsMissingState): Piece[] {
  const anyRemoval = state.changes.some((c) => c.kind === "removed");
  return anyRemoval ? state.before : state.after;
}
