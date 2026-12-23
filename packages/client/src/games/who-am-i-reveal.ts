/** Who Am I? reveal core (#809). Pure: no fetch, no storage, no narration. */
export interface WhoAmIPicture { id: string; name: string; art: string | null }
export interface WhoAmIState {
  targetId: string;
  choiceIds: string[];
  clues: string[];
  revealStage: number;
  revealedClues: string[];
  pictureReveal: number;
  guesses: string[];
  solved: boolean;
  phase: "guessing" | "solved";
  /** Private-ish round data needed for the label and celebration. */
  target: { name: string; art: string | null; fact: string };
}
type State = WhoAmIState;
type Start = { ok: true; state: State } | { ok: false; reason: "invalid-round" };
const invalid: Start = { ok: false, reason: "invalid-round" };
const blank = (s: unknown) => typeof s !== "string" || s.trim() === "";

export function startWhoAmI(round: {
  target: WhoAmIPicture & { fact: string }; choices: WhoAmIPicture[]; clues: string[];
}): Start {
  const { target, choices, clues } = round ?? ({} as typeof round);
  if (!target || !Array.isArray(choices) || !Array.isArray(clues)) return invalid;
  if (choices.length < 2 || choices.length > 4) return invalid;
  if (choices.some((c) => !c || blank(c.id))) return invalid;
  const ids = choices.map((c) => c.id);
  if (new Set(ids).size !== ids.length) return invalid;
  const arts = choices.map((c) => c.art).filter((a): a is string => a != null);
  if (new Set(arts).size !== arts.length) return invalid;
  if (ids.filter((i) => i === target.id).length !== 1) return invalid;
  if (blank(target.name) || blank(target.fact)) return invalid;
  if (clues.length === 0 || clues.some(blank)) return invalid;
  const name = target.name.trim().toLowerCase();
  if (clues.some((c) => c.toLowerCase().includes(name))) return invalid;
  return {
    ok: true,
    state: {
      targetId: target.id, choiceIds: [...ids], clues: [...clues], revealStage: 0,
      revealedClues: [], pictureReveal: 0, guesses: [], solved: false, phase: "guessing",
      target: { name: target.name, art: target.art, fact: target.fact },
    },
  };
}

export function startWhoAmIFrom808(
  built: { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] } | { ok: false; reason: string },
  fact: string,
): Start {
  if (!built || built.ok !== true || !Array.isArray(built.choices) || blank(fact)) return invalid;
  const matches = built.choices.filter((c) => c?.id === built.targetId);
  if (matches.length !== 1) return invalid;
  return startWhoAmI({ target: { ...matches[0]!, fact }, choices: built.choices, clues: built.clues });
}

export function revealWhoAmIClue(state: State): State {
  if (state.solved) return state;
  const max = state.clues.length + 1;
  if (state.revealStage >= max) return state;
  const revealStage = state.revealStage + 1;
  return {
    ...state, revealStage,
    revealedClues: state.clues.slice(0, Math.min(revealStage, state.clues.length)),
    pictureReveal: revealStage / (max + 1),
  };
}

export function guessWhoAmI(state: State, choiceId: string): State {
  if (state.solved || !state.choiceIds.includes(choiceId)) return state;
  if (choiceId === state.targetId) {
    return { ...state, solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

export function whoAmIMysteryLabel(state: State): string {
  return state.solved ? state.target.name : "Mystery creature, not yet identified";
}

export function whoAmICelebration(state: State): { name: string; art: string | null; fact: string } | null {
  return state.solved ? { ...state.target } : null;
}
