/** What's Missing? play core (#811, epic #801). Pure state machine over a
 * #810 round (`createWhatsMissingRound`); never mutates the round input or
 * the real camp. Kids study the scene, tap Ready, watch the cloud pass,
 * then find what changed. Removal rounds offer pictured answers; move and
 * swap rounds let kids tap the changed objects. Wrong guesses are friendly
 * retries (recorded once, no penalty), found answers survive a peek, and
 * finding every answer reveals the original scene. Reduced motion swaps
 * the cloud for a simple transition. */

export interface Piece {
  id: string;
  name: string;
  art: string | null;
  spot: string;
  visible?: boolean;
  overlaps?: string[];
}

export interface PlayChange {
  kind: "removed" | "moved" | "swapped";
  pieceIds: string[];
  answerIds: string[];
  fromSpot?: string;
  toSpot?: string;
}

export interface PlayRound {
  before: Piece[];
  after: Piece[];
  changes: PlayChange[];
  answers: string[];
}

export type WhatsMissingPhase = "study" | "transition" | "finding" | "revealed" | "exited";
export type WhatsMissingTransitionKind = "cloud" | "simple";

export interface WhatsMissingState {
  phase: WhatsMissingPhase;
  transition: WhatsMissingTransitionKind;
  reducedMotion: boolean;
  /** Set before study; says what to look for and names no answer piece. */
  goal: string;
  /** Answer ids the child has found so far. */
  found: string[];
  /** Wrong guesses, each recorded once (friendly retry, no penalty). */
  guesses: string[];
  peeks: number;
  round: PlayRound;
}

export type WhatsMissingStart =
  | { ok: true; state: WhatsMissingState }
  | { ok: false; reason: "invalid-round" };

const copyPiece = (p: Piece): Piece => ({ ...p, overlaps: p.overlaps ? [...p.overlaps] : undefined });

function copyRound(round: PlayRound): PlayRound {
  return {
    before: (round.before ?? []).map(copyPiece),
    after: (round.after ?? []).map(copyPiece),
    changes: (round.changes ?? []).map((c) => ({
      ...c,
      pieceIds: [...(c.pieceIds ?? [])],
      answerIds: [...(c.answerIds ?? [])],
    })),
    answers: [...(round.answers ?? [])],
  };
}

/** The goal, set before study: what is missing (removal) or tap what changed
 * (move/swap). It never names an answer piece. */
function goalFor(changes: readonly PlayChange[]): string {
  const hasRemoval = changes.some((c) => c.kind === "removed");
  if (hasRemoval) {
    return "Something is missing from camp! Study the scene, then find what is gone.";
  }
  return "Something moved! Study the scene, then tap what changed.";
}

export function startWhatsMissing(
  round: PlayRound,
  options: { reducedMotion?: boolean } = {},
): WhatsMissingStart {
  const changes = round?.changes ?? [];
  const answers = round?.answers ?? [];
  if (changes.length === 0 || answers.length === 0) {
    return { ok: false, reason: "invalid-round" };
  }
  const answerSet = new Set(answers);
  if (answerSet.size !== answers.length) {
    return { ok: false, reason: "invalid-round" }; // duplicate answers
  }
  const beforeIds = new Set((round.before ?? []).map((p) => p.id));
  for (const answer of answers) {
    if (!beforeIds.has(answer)) {
      return { ok: false, reason: "invalid-round" }; // answer absent from before
    }
  }
  const reducedMotion = options.reducedMotion ?? false;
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
      round: copyRound(round),
    },
  };
}

const exited = (state: WhatsMissingState): boolean => state.phase === "exited";

/** study -> transition. Ready resumes after a peek (found answers kept). */
export function readyWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (exited(state) || state.phase !== "study") return state;
  return { ...state, phase: "transition" };
}

/** transition -> finding. */
export function finishWhatsMissingTransition(state: WhatsMissingState): WhatsMissingState {
  if (exited(state) || state.phase !== "transition") return state;
  return { ...state, phase: "finding" };
}

/** finding -> study, peeks+1, found kept. Another peek is always allowed. */
export function peekWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (exited(state) || state.phase !== "finding") return state;
  return { ...state, phase: "study", peeks: state.peeks + 1 };
}

/** any phase -> exited, final: nothing revives it. */
export function exitWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (exited(state)) return state;
  return { ...state, phase: "exited" };
}

/** A tap in finding: an answer is found; a wrong tap is recorded once and
 * play continues. Repeated taps are inert. Finding every answer auto-reveals
 * the original scene. Guesses count only in finding. */
export function guessWhatsMissing(state: WhatsMissingState, pieceId: string): WhatsMissingState {
  if (exited(state) || state.phase !== "finding") return state;
  if (state.found.includes(pieceId)) return state; // repeated tap on a found answer
  if (state.guesses.includes(pieceId)) return state; // wrong guess already recorded
  const isAnswer = state.round.answers.includes(pieceId);
  if (isAnswer) {
    const found = [...state.found, pieceId];
    const complete = found.length === state.round.answers.length;
    return { ...state, found, phase: complete ? "revealed" : "finding" };
  }
  return { ...state, guesses: [...state.guesses, pieceId] };
}

/** finding/transition -> revealed: show the original scene. */
export function revealWhatsMissing(state: WhatsMissingState): WhatsMissingState {
  if (exited(state)) return state;
  if (state.phase !== "finding" && state.phase !== "transition") return state;
  return { ...state, phase: "revealed" };
}

/** Partial credit: how many answers are found out of the total. */
export function whatsMissingProgress(state: WhatsMissingState): {
  found: number;
  total: number;
  complete: boolean;
} {
  const total = state.round.answers.length;
  const found = state.found.length;
  return { found, total, complete: total > 0 && found === total };
}

/** The scene to draw: the original (before) in study/revealed, else the
 * changed (after) scene. */
export function whatsMissingScene(state: WhatsMissingState): Piece[] {
  if (state.phase === "study" || state.phase === "revealed") {
    return state.round.before;
  }
  return state.round.after;
}

/** Pictured answers: the before pieces when any removal (the missing piece
 * is only pictured there), else the after pieces (kids tap changed objects). */
export function whatsMissingChoices(state: WhatsMissingState): Piece[] {
  const hasRemoval = state.round.changes.some((c) => c.kind === "removed");
  return hasRemoval ? state.round.before : state.round.after;
}
