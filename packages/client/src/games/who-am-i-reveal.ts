/** Who Am I? reveal round (#809): the pure core for a mystery silhouette. Clues and
 * picture reveals come one tap at a time; a wrong guess can be retried; a correct guess
 * celebrates the creature with its Field Guide fact. No fetch, no writes, no narration:
 * the shell draws the art and the buttons (#808 supplies the round through the adapter). */
export interface WhoAmIPicture { id: string; name: string; art: string | null }

export interface WhoAmIRound {
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  clues: string[];
}

export interface WhoAmIState {
  targetId: string;
  /** The hidden creature. The shell shows it only through whoAmICelebration. */
  target: WhoAmIPicture & { fact: string };
  choiceIds: string[];
  choices: WhoAmIPicture[];
  clues: string[];
  /** Taps so far: 0 at start, at most clues.length + 1. */
  revealStage: number;
  /** min(revealStage, clues.length). */
  revealedClues: number;
  /** 0 at start, strictly rising, below 1 until solved (then exactly 1). */
  pictureReveal: number;
  /** Wrong choice ids, each recorded once, in the order first guessed. */
  guesses: string[];
  solved: boolean;
  phase: "guessing" | "solved";
}

export type State = WhoAmIState;

export type WhoAmIStart = { ok: true; state: WhoAmIState } | { ok: false; reason: "invalid-round" };

/** #808's buildWhoAmIRound result, as the adapter receives it. */
export type WhoAmIBuilt =
  | { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] }
  | { ok: false; reason: string };

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;
const INVALID: WhoAmIStart = { ok: false, reason: "invalid-round" };

/** Case-insensitive, whitespace-collapsed text for comparing names inside clues. */
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function pictureOf(x: unknown): WhoAmIPicture | null {
  if (!x || typeof x !== "object") return null;
  const p = x as { id?: unknown; name?: unknown; art?: unknown };
  if (typeof p.id !== "string" || p.id.length === 0) return null;
  if (typeof p.name !== "string") return null;
  if (p.art !== undefined && p.art !== null && typeof p.art !== "string") return null;
  return { id: p.id, name: p.name, art: typeof p.art === "string" && p.art.length > 0 ? p.art : null };
}

function begin(round: WhoAmIRound): WhoAmIStart {
  if (!round || typeof round !== "object") return INVALID;

  const target = pictureOf(round.target);
  if (!target || target.name.trim() === "") return INVALID;
  const fact = (round.target as { fact?: unknown }).fact;
  if (typeof fact !== "string" || fact.trim() === "") return INVALID;

  if (!Array.isArray(round.choices)) return INVALID;
  const choices: WhoAmIPicture[] = [];
  for (const raw of round.choices) {
    const picture = pictureOf(raw);
    if (!picture) return INVALID;
    choices.push(picture);
  }
  if (choices.length < MIN_CHOICES || choices.length > MAX_CHOICES) return INVALID;

  const ids = new Set<string>();
  const arts = new Set<string>();
  for (const choice of choices) {
    if (ids.has(choice.id)) return INVALID;
    ids.add(choice.id);
    if (choice.art !== null) {
      if (arts.has(choice.art)) return INVALID;
      arts.add(choice.art);
    }
  }
  if (choices.filter((c) => c.id === target.id).length !== 1) return INVALID;

  if (!Array.isArray(round.clues) || round.clues.length === 0) return INVALID;
  const name = norm(target.name);
  const clues: string[] = [];
  for (const clue of round.clues) {
    if (typeof clue !== "string" || clue.trim() === "") return INVALID;
    if (norm(clue).includes(name)) return INVALID;
    clues.push(clue);
  }

  return {
    ok: true,
    state: {
      targetId: target.id,
      target: { ...target, fact },
      choiceIds: choices.map((c) => c.id),
      choices,
      clues,
      revealStage: 0,
      revealedClues: 0,
      pictureReveal: 0,
      guesses: [],
      solved: false,
      phase: "guessing",
    },
  };
}

/** Starts a round. Refuses (never throws) with invalid-round when the round is unplayable. */
export function startWhoAmI(round: WhoAmIRound): WhoAmIStart {
  try {
    return begin(round);
  } catch {
    return INVALID;
  }
}

/** Adapter for #808: `fact` is the Field Guide fact for built.targetId, supplied by the shell.
 * Behaves exactly as startWhoAmI({ target: {...the choices entry for targetId, fact}, choices, clues }). */
export function startWhoAmIFrom808(built: WhoAmIBuilt, fact: string): WhoAmIStart {
  try {
    if (!built || typeof built !== "object" || built.ok !== true) return INVALID;
    if (typeof fact !== "string" || fact.trim() === "") return INVALID;
    if (typeof built.targetId !== "string" || !Array.isArray(built.choices) || !Array.isArray(built.clues)) {
      return INVALID;
    }
    const matches = built.choices.filter((c) => c && c.id === built.targetId);
    if (matches.length !== 1) return INVALID;
    return startWhoAmI({ target: { ...matches[0]!, fact }, choices: built.choices, clues: built.clues });
  } catch {
    return INVALID;
  }
}

/** One tap: the next clue and a little more of the picture. Inert once solved or at the cap. */
export function revealWhoAmIClue(state: WhoAmIState): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  if (state.revealStage >= state.clues.length + 1) return state;
  const revealStage = state.revealStage + 1;
  return {
    ...state,
    revealStage,
    revealedClues: Math.min(revealStage, state.clues.length),
    pictureReveal: revealStage / (state.clues.length + 2),
  };
}

/** A guess at one of the choices. A wrong one is recorded once and play goes on; the right
 * one solves the round. Unknown or repeated ids, and any guess after solving, change nothing. */
export function guessWhoAmI(state: WhoAmIState, choiceId: string): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  if (typeof choiceId !== "string" || !state.choiceIds.includes(choiceId)) return state;
  if (choiceId === state.targetId) {
    return { ...state, solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

/** Accessible label for the mystery picture. Neutral until solved: no name, id or art path. */
export function whoAmIMysteryLabel(state: WhoAmIState): string {
  if (state.solved) return `It is the ${state.target.name}!`;
  return `Mystery picture, ${state.revealedClues} of ${state.clues.length} clues shown.`;
}

/** The answer buttons, in choice order. Each is labelled with the creature's name; `wrong`
 * marks a choice already guessed. */
export function whoAmIChoiceButtons(state: WhoAmIState): { id: string; label: string; art: string | null; wrong: boolean }[] {
  return state.choices.map((c) => ({
    id: c.id,
    label: c.name,
    art: c.art,
    wrong: state.guesses.includes(c.id),
  }));
}

/** What to celebrate: the full creature, its name and its Field Guide fact. Null until solved. */
export function whoAmICelebration(state: WhoAmIState): { name: string; art: string | null; fact: string } | null {
  if (!state.solved) return null;
  return { name: state.target.name, art: state.target.art, fact: state.target.fact };
}
