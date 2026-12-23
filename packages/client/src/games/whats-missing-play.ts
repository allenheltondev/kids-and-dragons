/** What's Missing? play core (#811). Pure state machine over a copy of the
 * round from #810; never mutates the round or the real camp. */
import type { CampPieceInput, WhatsMissingChange } from "./whats-missing-scene";

export type Piece = CampPieceInput;
export type WhatsMissingPhase = "study" | "transition" | "finding" | "revealed" | "exited";
export interface PlayRound {
  before: Piece[]; after: Piece[];
  changes: { kind: "removed" | "moved" | "swapped"; pieceIds: string[]; answerIds: string[] }[];
  answers: string[];
}
export interface State {
  phase: WhatsMissingPhase;
  transition: "cloud" | "simple";
  reducedMotion: boolean;
  goal: string;
  before: Piece[]; after: Piece[];
  changes: WhatsMissingChange[];
  answers: string[];
  found: string[];
  /** Distinct pieces tapped while finding (right or wrong). */
  guesses: string[];
  /** Distinct wrong taps; no penalty. */
  wrong: string[];
  peeks: number;
}

const copy = (p: Piece): Piece => ({ ...p, overlaps: p.overlaps ? [...p.overlaps] : undefined });

export function startWhatsMissing(
  round: PlayRound, options: { reducedMotion?: boolean } = {},
): { ok: true; state: State } | { ok: false; reason: "invalid-round" } {
  const bad = { ok: false, reason: "invalid-round" } as const;
  if (!round || !Array.isArray(round.before) || !Array.isArray(round.after) ||
    !Array.isArray(round.changes) || !Array.isArray(round.answers)) return bad;
  if (round.changes.length === 0 || round.answers.length === 0) return bad;
  if (new Set(round.answers).size !== round.answers.length) return bad;
  const ids = new Set(round.before.map((p) => p?.id));
  if (!round.answers.every((a) => typeof a === "string" && ids.has(a))) return bad;
  const removal = round.changes.some((c) => c.kind === "removed");
  const reducedMotion = options.reducedMotion === true;
  return { ok: true, state: {
    phase: "study",
    transition: reducedMotion ? "simple" : "cloud",
    reducedMotion,
    goal: removal
      ? "Look closely at camp. Something will go missing. Can you find what it was?"
      : "Look closely at camp. Some things will change. Can you tap what changed?",
    before: round.before.map(copy), after: round.after.map(copy),
    changes: round.changes.map((c) => ({ ...c, pieceIds: [...c.pieceIds], answerIds: [...c.answerIds] })),
    answers: [...round.answers],
    found: [], guesses: [], wrong: [], peeks: 0,
  } };
}

export const readyWhatsMissing = (s: State): State =>
  s.phase === "study" ? { ...s, phase: "transition" } : s;

export const finishWhatsMissingTransition = (s: State): State =>
  s.phase === "transition" ? { ...s, phase: "finding" } : s;

export const peekWhatsMissing = (s: State): State =>
  s.phase === "finding" ? { ...s, phase: "study", peeks: s.peeks + 1 } : s;

export const exitWhatsMissing = (s: State): State =>
  s.phase === "exited" ? s : { ...s, phase: "exited" };

export function guessWhatsMissing(s: State, pieceId: string): State {
  if (s.phase !== "finding" || typeof pieceId !== "string" || s.guesses.includes(pieceId)) return s;
  const guesses = [...s.guesses, pieceId];
  if (!s.answers.includes(pieceId)) return { ...s, guesses, wrong: [...s.wrong, pieceId] };
  const found = [...s.found, pieceId];
  return { ...s, guesses, found, phase: found.length === s.answers.length ? "revealed" : s.phase };
}

export const revealWhatsMissing = (s: State): State =>
  s.phase === "finding" || s.phase === "transition" ? { ...s, phase: "revealed" } : s;

export function whatsMissingProgress(s: State): { found: number; total: number; complete: boolean } {
  const found = s.found.length, total = s.answers.length;
  return { found, total, complete: found === total };
}

export const whatsMissingScene = (s: State): Piece[] =>
  (s.phase === "study" || s.phase === "revealed" ? s.before : s.after).map(copy);

export const whatsMissingChoices = (s: State): Piece[] =>
  (s.changes.some((c) => c.kind === "removed") ? s.before : s.after).map(copy);
