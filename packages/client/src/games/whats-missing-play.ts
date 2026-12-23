/** What's Missing? play core (#811). Pure state machine over a copy of the
 * round from #810; never mutates the round or the real camp. */
import type { CampPieceInput as Piece } from "./whats-missing-scene";

export type { Piece };
export interface PlayRound {
  before: Piece[]; after: Piece[];
  changes: { kind: "removed" | "moved" | "swapped"; pieceIds: string[]; answerIds: string[] }[];
  answers: string[];
}
export type WhatsMissingPhase = "study" | "transition" | "finding" | "revealed" | "exited";
export interface WhatsMissingState {
  phase: WhatsMissingPhase;
  transition: "cloud" | "simple";
  reducedMotion: boolean;
  goal: string;
  round: PlayRound;
  found: string[];
  /** Wrong guesses, each recorded once, in tap order. */
  guesses: string[];
  peeks: number;
}
export type StartWhatsMissing =
  | { ok: true; state: WhatsMissingState }
  | { ok: false; reason: "invalid-round" };

const copyPiece = (p: Piece): Piece => ({ ...p, overlaps: p.overlaps ? [...p.overlaps] : undefined });

function goalFor(round: PlayRound): string {
  const n = round.answers.length;
  if (round.changes.some((c) => c.kind === "removed")) {
    return n === 1
      ? "Study the camp. One thing will disappear. Find out what is missing!"
      : `Study the camp. ${n} things will disappear. Find out what is missing!`;
  }
  return "Study the camp. Something will change places. Tap what changed!";
}

export function startWhatsMissing(
  round: PlayRound, options: { reducedMotion?: boolean } = {},
): StartWhatsMissing {
  const bad = { ok: false, reason: "invalid-round" } as const;
  if (!round || !Array.isArray(round.before) || !Array.isArray(round.after)) return bad;
  if (!Array.isArray(round.changes) || round.changes.length === 0) return bad;
  if (!Array.isArray(round.answers) || round.answers.length === 0) return bad;
  if (new Set(round.answers).size !== round.answers.length) return bad;
  const beforeIds = new Set(round.before.map((p) => p?.id));
  if (!round.answers.every((a) => typeof a === "string" && beforeIds.has(a))) return bad;
  const reducedMotion = options.reducedMotion === true;
  const copy: PlayRound = {
    before: round.before.map(copyPiece), after: round.after.map(copyPiece),
    changes: round.changes.map((c) => ({ kind: c.kind, pieceIds: [...c.pieceIds], answerIds: [...c.answerIds] })),
    answers: [...round.answers],
  };
  return { ok: true, state: {
    phase: "study", transition: reducedMotion ? "simple" : "cloud", reducedMotion,
    goal: goalFor(copy), round: copy, found: [], guesses: [], peeks: 0,
  } };
}

const to = (s: WhatsMissingState, phase: WhatsMissingPhase): WhatsMissingState => ({ ...s, phase });

export const readyWhatsMissing = (s: WhatsMissingState) => (s.phase === "study" ? to(s, "transition") : s);
export const finishWhatsMissingTransition = (s: WhatsMissingState) => (s.phase === "transition" ? to(s, "finding") : s);
export const peekWhatsMissing = (s: WhatsMissingState): WhatsMissingState =>
  s.phase === "finding" ? { ...s, phase: "study", peeks: s.peeks + 1 } : s;
export const exitWhatsMissing = (s: WhatsMissingState) => (s.phase === "exited" ? s : to(s, "exited"));
export const revealWhatsMissing = (s: WhatsMissingState) =>
  s.phase === "finding" || s.phase === "transition" ? to(s, "revealed") : s;

export function guessWhatsMissing(s: WhatsMissingState, pieceId: string): WhatsMissingState {
  if (s.phase !== "finding" || typeof pieceId !== "string" || !pieceId) return s;
  if (s.found.includes(pieceId) || s.guesses.includes(pieceId)) return s;
  const known = s.round.before.some((p) => p.id === pieceId) || s.round.after.some((p) => p.id === pieceId);
  if (!known) return s;
  if (!s.round.answers.includes(pieceId)) return { ...s, guesses: [...s.guesses, pieceId] };
  const found = [...s.found, pieceId];
  return { ...s, found, phase: found.length >= s.round.answers.length ? "revealed" : s.phase };
}

export function whatsMissingProgress(s: WhatsMissingState) {
  const total = s.round.answers.length;
  return { found: s.found.length, total, complete: s.found.length >= total };
}

export const whatsMissingScene = (s: WhatsMissingState): Piece[] =>
  (s.phase === "study" || s.phase === "revealed" ? s.round.before : s.round.after).map(copyPiece);

export const whatsMissingChoices = (s: WhatsMissingState): Piece[] =>
  (s.round.changes.some((c) => c.kind === "removed") ? s.round.before : s.round.after).map(copyPiece);
