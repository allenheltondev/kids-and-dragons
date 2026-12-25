/**
 * Who Am I? reveal core (#809, epic #801). Pure: no fetch, no writes, no
 * narration or audio. The shell draws whatever this returns; art paths are
 * passed through untouched so the shell can draw them from its cache.
 *
 * A round is one mystery creature, a set of picture choices (2 to 4, the
 * target among them exactly once) and authored clues. Each reveal tap shows
 * one more clue and one more piece of the picture; each guess either solves
 * the round or is recorded and play goes on. Replaying means starting again.
 */

export interface WhoAmIPicture { id: string; name: string; art: string | null }

export type WhoAmIPhase = "guessing" | "solved";

export interface WhoAmIState {
  targetId: string;
  /** The creature being guessed, with the Field Guide fact the shell supplied. */
  target: WhoAmIPicture & { fact: string };
  choiceIds: string[];
  choices: WhoAmIPicture[];
  clues: string[];
  /** 0 means nothing shown yet; the cap is `clues.length + 1` (the last stage shows every clue). */
  revealStage: number;
  revealedClues: number;
  /** 0 before any reveal, strictly rising with each reveal, and below 1 until solved. */
  pictureReveal: number;
  /** Ids guessed so far, in order; each wrong id appears once. */
  guesses: string[];
  solved: boolean;
  phase: WhoAmIPhase;
}

export type WhoAmIStartResult = { ok: true; state: WhoAmIState } | { ok: false; reason: "invalid-round" };

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** A copy of a picture with its own fields; null when the id or name is missing or art is not text. */
function readPicture(p: unknown): WhoAmIPicture | null {
  if (!isRecord(p)) return null;
  const { id, name, art } = p;
  if (!isText(id) || !isText(name)) return null;
  if (art !== null && art !== undefined && typeof art !== "string") return null;
  return { id, name, art: isText(art) ? art : null };
}

/** Starts a fresh round at stage 0. Refuses (never throws) a round that could not be played fairly. */
export function startWhoAmI(round: {
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  clues: string[];
}): WhoAmIStartResult {
  const refuse = { ok: false as const, reason: "invalid-round" as const };
  if (!isRecord(round)) return refuse;

  const target = readPicture(round.target);
  const fact = isRecord(round.target) ? round.target.fact : undefined;
  if (!target || !isText(fact)) return refuse;

  if (!Array.isArray(round.choices)) return refuse;
  const choices: WhoAmIPicture[] = [];
  for (const raw of round.choices) {
    const choice = readPicture(raw);
    if (!choice) return refuse;
    choices.push(choice);
  }
  if (choices.length < MIN_CHOICES || choices.length > MAX_CHOICES) return refuse;

  const ids = new Set<string>();
  const arts = new Set<string>();
  for (const choice of choices) {
    if (ids.has(choice.id)) return refuse;
    ids.add(choice.id);
    if (choice.art !== null) {
      if (arts.has(choice.art)) return refuse;
      arts.add(choice.art);
    }
  }
  if (choices.filter((c) => c.id === target.id).length !== 1) return refuse;

  if (!Array.isArray(round.clues) || round.clues.length === 0) return refuse;
  const needle = target.name.trim().toLowerCase();
  for (const clue of round.clues) {
    if (!isText(clue)) return refuse;
    if (clue.toLowerCase().includes(needle)) return refuse;
  }

  return {
    ok: true,
    state: {
      targetId: target.id,
      target: { ...target, fact },
      choiceIds: choices.map((c) => c.id),
      choices,
      clues: [...round.clues],
      revealStage: 0,
      revealedClues: 0,
      pictureReveal: 0,
      guesses: [],
      solved: false,
      phase: "guessing",
    },
  };
}

/**
 * Starts a round from #808's `buildWhoAmIRound` result. The shell supplies the
 * Field Guide fact for `built.targetId`; this core does not look one up.
 */
export function startWhoAmIFrom808(
  built:
    | { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] }
    | { ok: false; reason: string },
  fact: string,
): WhoAmIStartResult {
  const refuse = { ok: false as const, reason: "invalid-round" as const };
  if (!isRecord(built) || built.ok !== true) return refuse;
  if (!Array.isArray(built.choices) || !isText(fact)) return refuse;
  const matches = built.choices.filter((c) => isRecord(c) && c.id === built.targetId);
  if (matches.length !== 1) return refuse;
  return startWhoAmI({
    target: { ...matches[0]!, fact },
    choices: built.choices,
    clues: built.clues,
  });
}

/** Shows the next clue and the next piece of the picture. Inert once solved or at the last stage. */
export function revealWhoAmIClue(state: WhoAmIState): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  if (state.revealStage >= state.clues.length + 1) return state;
  const revealStage = state.revealStage + 1;
  return {
    ...state,
    revealStage,
    revealedClues: Math.min(revealStage, state.clues.length),
    // The picture is never fully shown before the solve: the divisor leaves room for the last stage.
    pictureReveal: revealStage / (state.clues.length + 2),
  };
}

/**
 * A guess from the picture choices. The target solves the round; any other
 * choice is recorded once and play carries on. Unknown or repeated ids, and
 * any guess after solving, change nothing.
 */
export function guessWhoAmI(state: WhoAmIState, choiceId: string): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  if (typeof choiceId !== "string" || !state.choiceIds.includes(choiceId)) return state;
  if (choiceId === state.targetId) {
    return { ...state, guesses: [...state.guesses, choiceId], solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

/** Neutral until solved: no creature name, id or art path. */
export function whoAmIMysteryLabel(state: WhoAmIState): string {
  return state.solved ? `It is ${state.target.name}!` : "Mystery creature";
}

/** Name, art and fact to celebrate with once solved; null while guessing. */
export function whoAmICelebration(state: WhoAmIState): { name: string; art: string | null; fact: string } | null {
  if (!state.solved) return null;
  return { name: state.target.name, art: state.target.art, fact: state.target.fact };
}

/** The text for one answer button: the creature's name, or null for an id not in this round. */
export function whoAmIChoiceLabel(state: WhoAmIState, choiceId: string): string | null {
  const choice = state.choices.find((c) => c.id === choiceId);
  return choice ? `Guess ${choice.name}` : null;
}
