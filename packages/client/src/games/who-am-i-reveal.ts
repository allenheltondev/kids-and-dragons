/** Who Am I? reveal core (#809). Pure: no fetch, no writes, no input mutation. */
export interface WhoAmIPicture { id: string; name: string; art: string | null }
export interface WhoAmIRoundInput {
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  clues: string[];
}
export interface WhoAmIState {
  targetId: string;
  choiceIds: string[];
  choices: WhoAmIPicture[];
  clues: string[];
  revealStage: number;
  revealedClues: string[];
  /** 0..1; strictly rises per reveal, below 1 until solved. */
  pictureReveal: number;
  /** Wrong choice ids, each recorded once. */
  guesses: string[];
  solved: boolean;
  phase: "guessing" | "solved";
  target: { name: string; art: string | null; fact: string };
}
type Started = { ok: true; state: WhoAmIState } | { ok: false; reason: "invalid-round" };
const INVALID: Started = { ok: false, reason: "invalid-round" };
const blank = (s: unknown) => typeof s !== "string" || s.trim() === "";

export function startWhoAmI(round: WhoAmIRoundInput): Started {
  try {
    const { target, choices, clues } = round ?? ({} as WhoAmIRoundInput);
    if (!target || !Array.isArray(choices) || !Array.isArray(clues)) return INVALID;
    if (choices.length < 2 || choices.length > 4) return INVALID;
    if (choices.some((c) => !c || blank(c.id))) return INVALID;
    const ids = choices.map((c) => c.id);
    if (new Set(ids).size !== ids.length) return INVALID;
    const arts = choices.map((c) => c.art).filter((a): a is string => typeof a === "string" && a !== "");
    if (new Set(arts).size !== arts.length) return INVALID;
    if (ids.filter((i) => i === target.id).length !== 1) return INVALID;
    if (blank(target.name) || blank(target.fact)) return INVALID;
    if (clues.length === 0 || clues.some(blank)) return INVALID;
    const name = target.name.trim().toLowerCase();
    if (clues.some((c) => c.toLowerCase().includes(name))) return INVALID;
    return {
      ok: true,
      state: {
        targetId: target.id,
        choiceIds: ids,
        choices: choices.map((c) => ({ id: c.id, name: c.name, art: c.art ?? null })),
        clues: [...clues],
        revealStage: 0,
        revealedClues: [],
        pictureReveal: 0,
        guesses: [],
        solved: false,
        phase: "guessing",
        target: { name: target.name, art: target.art ?? null, fact: target.fact },
      },
    };
  } catch {
    return INVALID;
  }
}

export function startWhoAmIFrom808(
  built: { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] } | { ok: false; reason: string },
  fact: string,
): Started {
  if (!built || built.ok !== true || blank(fact) || !Array.isArray(built.choices)) return INVALID;
  const matches = built.choices.filter((c) => c && c.id === built.targetId);
  if (matches.length !== 1) return INVALID;
  const { id, name, art } = matches[0]!;
  return startWhoAmI({ target: { id, name, art, fact }, choices: built.choices, clues: built.clues });
}

export function revealWhoAmIClue(state: WhoAmIState): WhoAmIState {
  if (state.solved) return state;
  const max = state.clues.length + 1;
  if (state.revealStage >= max) return state;
  const revealStage = state.revealStage + 1;
  return {
    ...state,
    revealStage,
    revealedClues: state.clues.slice(0, Math.min(revealStage, state.clues.length)),
    pictureReveal: revealStage / (max + 1),
  };
}

export function guessWhoAmI(state: WhoAmIState, choiceId: string): WhoAmIState {
  if (state.solved || !state.choiceIds.includes(choiceId)) return state;
  if (choiceId === state.targetId) return { ...state, solved: true, phase: "solved", pictureReveal: 1 };
  if (state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

export function whoAmIMysteryLabel(state: WhoAmIState): string {
  return state.solved ? state.target.name : "Mystery creature silhouette";
}

export function whoAmICelebration(state: WhoAmIState): { name: string; art: string | null; fact: string } | null {
  return state.solved ? { ...state.target } : null;
}
