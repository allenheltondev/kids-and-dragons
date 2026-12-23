/** What's Missing? study/find core (#811). Round shape from #810; shell #803.
 * Pure: real camp is never touched. */
export interface CampPieceInput { id: string; name: string; art: string | null; spot: string;
  visible?: boolean; overlaps?: string[] }
export interface WhatsMissingRound {
  before: CampPieceInput[]; after: CampPieceInput[];
  changes: { kind: "removed" | "moved" | "swapped"; pieceIds: string[]; answerIds: string[];
    fromSpot?: string; toSpot?: string }[];
  answers: string[]; difficulty?: "easy" | "harder";
}

export interface WhatsMissingPlayState {
  phase: "study" | "transition" | "finding" | "revealed" | "exited";
  transition: "cloud" | "simple"; reducedMotion: boolean;
  goal: string; found: string[]; guesses: string[]; peeks: number;
  round: WhatsMissingRound;
}
export type WhatsMissingStart =
  | { ok: true; state: WhatsMissingPlayState }
  | { ok: false; reason: "invalid-round" };

export function startWhatsMissing(round: WhatsMissingRound, options: { reducedMotion?: boolean } = {}): WhatsMissingStart {
  if (!round || !Array.isArray(round.before) || !Array.isArray(round.after) ||
      !Array.isArray(round.changes) || !Array.isArray(round.answers)) return { ok: false, reason: "invalid-round" };
  if (round.changes.length < 1 || round.answers.length < 1) return { ok: false, reason: "invalid-round" };
  if (new Set(round.answers).size !== round.answers.length) return { ok: false, reason: "invalid-round" };
  const beforeIds = new Set(round.before.map((p) => p.id));
  if (round.answers.some((id) => !beforeIds.has(id))) return { ok: false, reason: "invalid-round" };
  const kinds = new Set(round.changes.map((c) => c.kind));
  const goal = kinds.has("removed") && kinds.size === 1
    ? round.answers.length > 1 ? "Study camp, then find what is missing." : "Study camp, then find the missing thing."
    : "Study camp, then tap what changed.";
  const reducedMotion = options.reducedMotion === true;
  return { ok: true, state: { phase: "study", transition: reducedMotion ? "simple" : "cloud",
    reducedMotion, goal, found: [], guesses: [], peeks: 0, round } };
}

export function readyWhatsMissing(state: WhatsMissingPlayState): WhatsMissingPlayState {
  return state.phase === "study" ? { ...state, phase: "transition" } : state;
}
export function finishWhatsMissingTransition(state: WhatsMissingPlayState): WhatsMissingPlayState {
  return state.phase === "transition" ? { ...state, phase: "finding" } : state;
}
export function peekWhatsMissing(state: WhatsMissingPlayState): WhatsMissingPlayState {
  return state.phase === "finding" ? { ...state, phase: "study", peeks: state.peeks + 1 } : state;
}
export function exitWhatsMissing(state: WhatsMissingPlayState): WhatsMissingPlayState {
  return state.phase === "exited" ? state : { ...state, phase: "exited" };
}
export function guessWhatsMissing(state: WhatsMissingPlayState, pieceId: string): WhatsMissingPlayState {
  if (state.phase !== "finding") return state;
  if (state.found.includes(pieceId) || state.guesses.includes(pieceId)) return state;
  if (!state.round.answers.includes(pieceId)) return { ...state, guesses: [...state.guesses, pieceId] };
  const found = [...state.found, pieceId];
  return { ...state, found, guesses: [...state.guesses, pieceId],
    phase: found.length >= state.round.answers.length ? "revealed" : "finding" };
}
export function revealWhatsMissing(state: WhatsMissingPlayState): WhatsMissingPlayState {
  return state.phase === "finding" || state.phase === "transition" ? { ...state, phase: "revealed" } : state;
}
export function whatsMissingProgress(state: WhatsMissingPlayState): { found: number; total: number; complete: boolean } {
  return { found: state.found.length, total: state.round.answers.length,
    complete: state.found.length >= state.round.answers.length };
}
export function whatsMissingScene(state: WhatsMissingPlayState): CampPieceInput[] {
  return state.phase === "study" || state.phase === "revealed" ? state.round.before : state.round.after;
}
export function whatsMissingChoices(state: WhatsMissingPlayState): CampPieceInput[] {
  return state.round.changes.some((c) => c.kind === "removed") ? state.round.before : state.round.after;
}
