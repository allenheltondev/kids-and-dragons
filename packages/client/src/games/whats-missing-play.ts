/** What's Missing? play core (#811). Pure state machine over a copy of the
 * round from #810; never touches the real camp or the caller's round. */
export interface Piece {
  id: string; name: string; art: string | null; spot: string;
  visible?: boolean; overlaps?: string[];
}
export interface PlayChange {
  kind: "removed" | "moved" | "swapped"; pieceIds: string[]; answerIds: string[];
}
export interface PlayRound {
  before: Piece[]; after: Piece[]; changes: PlayChange[]; answers: string[];
}
export type Phase = "study" | "transition" | "finding" | "revealed" | "exited";
export interface State {
  phase: Phase;
  transition: "cloud" | "simple";
  reducedMotion: boolean;
  goal: string;
  round: PlayRound;
  found: string[];
  guesses: string[];
  wrong: string[];
  peeks: number;
}

const copyPiece = (p: Piece): Piece => ({ ...p, overlaps: p.overlaps ? [...p.overlaps] : undefined });

export function startWhatsMissing(
  round: PlayRound, options: { reducedMotion?: boolean } = {},
): { ok: true; state: State } | { ok: false; reason: "invalid-round" } {
  const bad = { ok: false, reason: "invalid-round" } as const;
  if (!round || !Array.isArray(round.before) || !Array.isArray(round.after) ||
    !Array.isArray(round.changes) || !Array.isArray(round.answers)) return bad;
  if (!round.changes.length || !round.answers.length) return bad;
  if (new Set(round.answers).size !== round.answers.length) return bad;
  const ids = new Set(round.before.map((p) => p?.id));
  if (round.answers.some((a) => typeof a !== "string" || !ids.has(a))) return bad;
  const copy: PlayRound = {
    before: round.before.map(copyPiece), after: round.after.map(copyPiece),
    changes: round.changes.map((c) => ({
      kind: c.kind, pieceIds: [...(c.pieceIds ?? [])], answerIds: [...(c.answerIds ?? [])],
    })),
    answers: [...round.answers],
  };
  const reducedMotion = options.reducedMotion === true;
  const removal = copy.changes.some((c) => c.kind === "removed");
  const goal = removal
    ? "Look closely at camp. Then tell us which pieces go missing!"
    : "Look closely at camp. Then tap the things that changed!";
  return {
    ok: true,
    state: {
      phase: "study", transition: reducedMotion ? "simple" : "cloud", reducedMotion,
      goal, round: copy, found: [], guesses: [], wrong: [], peeks: 0,
    },
  };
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
  if (s.phase !== "finding" || typeof pieceId !== "string") return s;
  if (s.guesses.includes(pieceId)) return s;
  const guesses = [...s.guesses, pieceId];
  if (!s.round.answers.includes(pieceId)) {
    return { ...s, guesses, wrong: [...s.wrong, pieceId] };
  }
  const found = [...s.found, pieceId];
  const done = found.length === s.round.answers.length;
  return { ...s, guesses, found, phase: done ? "revealed" : "finding" };
}

export const revealWhatsMissing = (s: State): State =>
  s.phase === "finding" || s.phase === "transition" ? { ...s, phase: "revealed" } : s;

export function whatsMissingProgress(s: State): { found: number; total: number; complete: boolean } {
  const total = s.round.answers.length;
  const found = s.found.length;
  return { found, total, complete: found === total };
}

export const whatsMissingScene = (s: State): Piece[] =>
  (s.phase === "study" || s.phase === "revealed" ? s.round.before : s.round.after).map(copyPiece);

export const whatsMissingChoices = (s: State): Piece[] =>
  (s.round.changes.some((c) => c.kind === "removed") ? s.round.before : s.round.after).map(copyPiece);
