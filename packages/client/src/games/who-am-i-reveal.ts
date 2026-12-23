/** Who Am I? reveal core (#809). Pure: no fetch, no writes, input unmutated.
 * Sibling of #808's who-am-i.ts (fair clues/answer sets), which this module
 * does not modify; startWhoAmIFrom808 adapts its round shape. Shell from #803. */
export interface WhoAmIPicture { id: string; name: string; art: string | null }
export interface WhoAmIRound {
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  clues: string[];
}
/** #808 buildWhoAmIRound return shape (who-am-i.ts); carries no fact. */
export type WhoAmIBuiltRound =
  | { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] }
  | { ok: false; reason: string };
export interface WhoAmIState {
  targetId: string; choiceIds: string[]; clues: string[];
  revealStage: number; revealedClues: number; pictureReveal: number;
  guesses: string[]; solved: boolean; phase: "guessing" | "solved";
  targetName: string; targetArt: string | null; fact: string;
}
export type WhoAmIStart = { ok: true; state: WhoAmIState } | { ok: false; reason: "invalid-round" };

const clean = (s: unknown): s is string => typeof s === "string" && s.trim().length > 0;
const invalid = (): WhoAmIStart => ({ ok: false, reason: "invalid-round" });

export function startWhoAmI(round: WhoAmIRound): WhoAmIStart {
  if (!round || !round.target || !Array.isArray(round.choices) || !Array.isArray(round.clues)) return invalid();
  const { target, choices, clues } = round;
  if (!clean(target.id) || !clean(target.name) || !clean(target.fact)) return invalid();
  if (choices.length < 2 || choices.length > 4) return invalid();
  if (clues.length < 1 || clues.some((c) => !clean(c))) return invalid();
  const ids = choices.map((c) => c?.id);
  if (ids.some((id) => !clean(id)) || new Set(ids).size !== ids.length) return invalid();
  if (choices.some((c) => !clean(c.name))) return invalid();
  if (ids.filter((id) => id === target.id).length !== 1) return invalid();
  const arts = choices.map((c) => c.art).filter((a) => a !== null && a !== undefined);
  if (new Set(arts).size !== arts.length) return invalid();
  const name = target.name.trim().toLowerCase();
  if (clues.some((c) => c.toLowerCase().includes(name))) return invalid();
  return { ok: true, state: {
    targetId: target.id, choiceIds: [...ids] as string[], clues: [...clues],
    revealStage: 0, revealedClues: 0, pictureReveal: 0,
    guesses: [], solved: false, phase: "guessing",
    targetName: target.name, targetArt: target.art ?? null, fact: target.fact,
  } };
}

/** Adapter from #808: `fact` is the Field Guide fact for built.targetId,
 * supplied by the caller — #808/#802 entries carry only {id,name,art}, so
 * this core never looks a fact up or invents one. */
export function startWhoAmIFrom808(built: WhoAmIBuiltRound, fact: string): WhoAmIStart {
  if (!built || built.ok !== true || !Array.isArray(built.choices)) return invalid();
  const targets = built.choices.filter((c) => c?.id === built.targetId);
  if (targets.length !== 1) return invalid();
  return startWhoAmI({
    target: { ...targets[0]!, fact },
    choices: built.choices,
    clues: built.clues,
  });
}

export function revealWhoAmIClue(state: WhoAmIState): WhoAmIState {
  if (state.solved) return state;
  const max = state.clues.length + 1;
  if (state.revealStage >= max) return state;
  const stage = state.revealStage + 1;
  return { ...state, revealStage: stage, revealedClues: Math.min(stage, state.clues.length),
    pictureReveal: stage / (state.clues.length + 2) };
}

export function guessWhoAmI(state: WhoAmIState, choiceId: string): WhoAmIState {
  if (state.solved || !state.choiceIds.includes(choiceId)) return state;
  if (choiceId === state.targetId) {
    return { ...state, guesses: [...state.guesses, choiceId], solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

export function whoAmIMysteryLabel(state: WhoAmIState): string {
  return state.solved ? state.targetName : "Mystery creature";
}

export function whoAmICelebration(state: WhoAmIState): { name: string; art: string | null; fact: string } | null {
  return state.solved ? { name: state.targetName, art: state.targetArt, fact: state.fact } : null;
}
