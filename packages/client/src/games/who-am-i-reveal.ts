/**
 * Who Am I? round core (#809, epic #801). Pure: no fetch, no writes, no
 * narration, and no Field Guide lookups. The shell supplies each round's
 * fact; this file never invents one.
 *
 * A round shows a mystery silhouette above the choices. Each reveal tap
 * shows one more clue and a little more of the picture (stage 0 shows
 * nothing). A wrong guess is recorded once and play goes on, with no
 * penalty. A correct guess solves the round, after which reveals and guesses
 * do nothing. Replaying means starting a fresh round.
 */

export interface WhoAmIPicture { id: string; name: string; art: string | null }

export interface WhoAmIRound {
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  clues: string[];
}

export type WhoAmIPhase = "guessing" | "solved";

export interface WhoAmIState {
  targetId: string;
  target: WhoAmIPicture & { fact: string };
  choiceIds: string[];
  /** The answer buttons, in the order they are shown. Each carries its name for the label. */
  choices: WhoAmIPicture[];
  clues: string[];
  /** How many reveal taps have been made, capped at clues.length + 1. */
  revealStage: number;
  /** How many clues are shown: min(revealStage, clues.length). */
  revealedClues: number;
  /** How much of the picture shows, 0..1. Below 1 until solved. */
  pictureReveal: number;
  /** Wrong choice ids, each recorded once, in the order they were guessed. */
  guesses: string[];
  solved: boolean;
  phase: WhoAmIPhase;
}

export type State = WhoAmIState;

export type WhoAmIStart =
  | { ok: true; state: State }
  | { ok: false; reason: "invalid-round" };

/** The shape #808's buildWhoAmIRound returns, as the adapter reads it. */
export type WhoAmIBuilt =
  | { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] }
  | { ok: false; reason: string };

const MIN_CHOICES = 2;
const MAX_CHOICES = 4;
/** Neutral until solved: no name, id slug, art path or "creature" word. */
const MYSTERY_LABEL = "Mystery silhouette";

/** A fresh refusal each time, so no caller can alter a shared one. */
const refuse = (): { ok: false; reason: "invalid-round" } => ({ ok: false, reason: "invalid-round" });

const isFilled = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";

/** Copies one picture; null when it is not an object with a usable id and name. */
function readPicture(x: unknown): WhoAmIPicture | null {
  if (!x || typeof x !== "object") return null;
  const { id, name, art } = x as { id?: unknown; name?: unknown; art?: unknown };
  if (!isFilled(id) || typeof name !== "string") return null;
  if (typeof art === "string") return { id, name, art: art.trim() === "" ? null : art };
  if (art === null || art === undefined) return { id, name, art: null };
  return null;
}

function begin(round: unknown): WhoAmIStart {
  if (!round || typeof round !== "object") return refuse();
  const { target: rawTarget, choices: rawChoices, clues: rawClues } = round as {
    target?: unknown; choices?: unknown; clues?: unknown;
  };
  const target = readPicture(rawTarget);
  if (!target || !isFilled(target.name)) return refuse();
  const fact = (rawTarget as { fact?: unknown }).fact;
  if (!isFilled(fact)) return refuse();

  if (!Array.isArray(rawChoices) || rawChoices.length < MIN_CHOICES || rawChoices.length > MAX_CHOICES) return refuse();
  const choices: WhoAmIPicture[] = [];
  for (const raw of rawChoices) {
    const picture = readPicture(raw);
    if (!picture) return refuse();
    choices.push(picture);
  }
  const ids = new Set<string>();
  const arts = new Set<string>();
  for (const choice of choices) {
    if (ids.has(choice.id)) return refuse();
    ids.add(choice.id);
    if (choice.art !== null) {
      if (arts.has(choice.art)) return refuse();
      arts.add(choice.art);
    }
  }
  if (choices.filter((c) => c.id === target.id).length !== 1) return refuse();

  if (!Array.isArray(rawClues) || rawClues.length === 0) return refuse();
  const needle = target.name.trim().toLowerCase();
  const clues: string[] = [];
  for (const clue of rawClues) {
    if (!isFilled(clue)) return refuse();
    if (clue.toLowerCase().includes(needle)) return refuse();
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

/** Starts a round. Refuses with `invalid-round` (never throws) when the round is not playable. */
export function startWhoAmI(round: WhoAmIRound): WhoAmIStart {
  try {
    return begin(round);
  } catch {
    return refuse();
  }
}

/**
 * Starts a round from #808's built round. `fact` is the Field Guide fact for
 * `built.targetId`, supplied by the caller. Behaves exactly as startWhoAmI
 * with the matching choice as the target.
 */
export function startWhoAmIFrom808(built: WhoAmIBuilt, fact: string): WhoAmIStart {
  try {
    if (!built || typeof built !== "object" || built.ok !== true) return refuse();
    if (!isFilled(fact) || !isFilled(built.targetId)) return refuse();
    if (!Array.isArray(built.choices)) return refuse();
    const matches = built.choices.filter((c) => c && c.id === built.targetId);
    if (matches.length !== 1) return refuse();
    const entry = matches[0]!;
    return startWhoAmI({
      target: { id: entry.id, name: entry.name, art: entry.art, fact },
      choices: built.choices,
      clues: built.clues,
    });
  } catch {
    return refuse();
  }
}

/** One reveal tap: one more clue and a little more of the picture. Inert once solved or at the last stage. */
export function revealWhoAmIClue(state: State): State {
  if (state.phase === "solved") return state;
  const lastStage = state.clues.length + 1;
  if (state.revealStage >= lastStage) return state;
  const stage = state.revealStage + 1;
  return {
    ...state,
    revealStage: stage,
    revealedClues: Math.min(stage, state.clues.length),
    // Strictly rising, and below 1 even at the last stage; 1 only once solved.
    pictureReveal: stage / (state.clues.length + 2),
  };
}

/**
 * A guess. The right choice solves the round. A wrong choice is recorded
 * once and play goes on. A repeated wrong choice, an unknown id, or any
 * guess after solving changes nothing.
 */
export function guessWhoAmI(state: State, choiceId: string): State {
  if (state.phase === "solved") return state;
  if (!state.choiceIds.includes(choiceId)) return state;
  if (choiceId === state.targetId) {
    return { ...state, solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

/** The mystery picture's accessible label: neutral until solved, then it names the creature. */
export function whoAmIMysteryLabel(state: State): string {
  return state.phase === "solved" ? `It is the ${state.target.name}!` : MYSTERY_LABEL;
}

/** What to celebrate once solved (name, picture and Field Guide fact); null while guessing. */
export function whoAmICelebration(state: State): { name: string; art: string | null; fact: string } | null {
  if (state.phase !== "solved") return null;
  return { name: state.target.name, art: state.target.art, fact: state.target.fact };
}
