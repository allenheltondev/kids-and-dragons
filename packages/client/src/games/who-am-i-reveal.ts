/** Who Am I? reveal core (#809). Pure: no fetch, no writes, no input mutation. */
export interface WhoAmIPicture { id: string; name: string; art: string | null }
export interface WhoAmIRoundInput { target: WhoAmIPicture & { fact: string }; choices: WhoAmIPicture[]; clues: string[] }
export interface WhoAmIState {
  targetId: string;
  choiceIds: string[];
  choices: WhoAmIPicture[];
  clues: string[];
  revealStage: number;
  revealedClues: string[];
  pictureReveal: number;
  guesses: string[];
  solved: boolean;
  phase: "guessing" | "solved";
  target: WhoAmIPicture & { fact: string };
}
export type WhoAmIStart = { ok: true; state: WhoAmIState } | { ok: false; reason: "invalid-round" };
const INVALID = { ok: false, reason: "invalid-round" } as const;
const blank = (s: unknown) => typeof s !== "string" || s.trim() === "";

export function startWhoAmI(round: WhoAmIRoundInput): WhoAmIStart {
  try {
    const { target, choices, clues } = round ?? ({} as WhoAmIRoundInput);
    if (!target || !Array.isArray(choices) || !Array.isArray(clues)) return INVALID;
    if (choices.length < 2 || choices.length > 4) return INVALID;
    if (blank(target.name) || blank(target.fact)) return INVALID;
    const ids = new Set<string>(); const arts = new Set<string>();
    for (const c of choices) {
      if (!c || blank(c.id) || ids.has(c.id)) return INVALID;
      ids.add(c.id);
      if (c.art != null) { if (arts.has(c.art)) return INVALID; arts.add(c.art); }
    }
    if (choices.filter((c) => c.id === target.id).length !== 1) return INVALID;
    if (clues.length === 0) return INVALID;
    const name = target.name.trim().toLowerCase();
    for (const clue of clues) {
      if (blank(clue) || clue.toLowerCase().includes(name)) return INVALID;
    }
    const copy = choices.map((c) => ({ id: c.id, name: c.name, art: c.art }));
    return {
      ok: true,
      state: {
        targetId: target.id, choiceIds: copy.map((c) => c.id), choices: copy, clues: [...clues],
        revealStage: 0, revealedClues: [], pictureReveal: 0, guesses: [], solved: false, phase: "guessing",
        target: { id: target.id, name: target.name, art: target.art, fact: target.fact },
      },
    };
  } catch {
    return INVALID;
  }
}

/** Adapter for #808's buildWhoAmIRound result; the shell supplies the Field Guide fact. */
export function startWhoAmIFrom808(
  built: { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] } | { ok: false; reason: string },
  fact: string,
): WhoAmIStart {
  if (!built || built.ok !== true || !Array.isArray(built.choices)) return INVALID;
  const matches = built.choices.filter((c) => c?.id === built.targetId);
  if (matches.length !== 1 || blank(fact)) return INVALID;
  const t = matches[0]!;
  return startWhoAmI({ target: { id: t.id, name: t.name, art: t.art, fact }, choices: built.choices, clues: built.clues });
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
  return state.solved ? `${state.target.name}` : "Mystery creature silhouette";
}

export function whoAmICelebration(state: WhoAmIState): { name: string; art: string | null; fact: string } | null {
  if (!state.solved) return null;
  return { name: state.target.name, art: state.target.art, fact: state.target.fact };
}
