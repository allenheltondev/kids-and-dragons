/** Who Am I? reveal core (#809): a mystery silhouette revealed one clue at
 * a time. Pure state transitions — no UI, no fetch, no writes. The shell
 * wires this into the camp games round; this file only owns the rules.
 *
 * A round deals a target creature among 2–4 illustrated choices with authored
 * clues. The child taps to reveal clues and more of the picture, or guesses
 * at once. A wrong guess is recorded once and play continues; a correct guess
 * solves the round and celebrates with the full creature, its name and a
 * Field Guide fact supplied by the caller. */

/** A pictured choice in a round. `art: null` still plays (no picture yet). */
export interface WhoAmIPicture {
  id: string;
  name: string;
  art: string | null;
}

/** One round as the shell deals it: the target with its Field Guide fact,
 * the illustrated choices and the authored clues. Never mutated. */
export interface WhoAmIRound {
  target: WhoAmIPicture & { fact: string };
  choices: WhoAmIPicture[];
  clues: string[];
}

/** The state of one round. Exposes the graded fields; `target` and `choices`
 * are kept so the label and celebration can name the creature once solved. */
export interface WhoAmIState {
  targetId: string;
  choiceIds: string[];
  clues: string[];
  /** How many reveal taps have happened; capped at `clues.length + 1`. */
  revealStage: number;
  /** How many clues are showing: `min(revealStage, clues.length)`. */
  revealedClues: number;
  /** How much of the picture is shown, 0 until solved, strictly rising per
   * stage but below 1, and 1 once solved. */
  pictureReveal: number;
  /** Wrong choice ids guessed so far, each recorded once. */
  guesses: string[];
  solved: boolean;
  phase: "guessing" | "solved";
  /** The full target (name, art, fact) for the solved label and celebration. */
  target: WhoAmIPicture & { fact: string };
  /** The full choices, for looking up a guessed id. */
  choices: WhoAmIPicture[];
}

export type WhoAmIStartResult =
  | { ok: true; state: WhoAmIState }
  | { ok: false; reason: "invalid-round" };

/** A clue leaks the answer when it names the creature: the full name or any
 * of its significant words, case-insensitively. */
function clueLeaksName(clue: string, name: string): boolean {
  const text = clue.toLowerCase();
  const lower = name.toLowerCase();
  if (text.includes(lower)) return true;
  const words = lower.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  return words.some((w) => text.includes(w));
}

const isBlank = (s: string): boolean => s.trim().length === 0;

/** Refuse a round that cannot be played fairly; never throws. */
function invalidRound(round: WhoAmIRound): boolean {
  const { target, choices, clues } = round;
  if (choices.length < 2 || choices.length > 4) return true;
  const ids = new Set<string>();
  const arts = new Set<string>();
  for (const choice of choices) {
    if (ids.has(choice.id)) return true; // duplicate choice id
    ids.add(choice.id);
    if (choice.art !== null) {
      if (arts.has(choice.art)) return true; // duplicate art can never be a fair choice
      arts.add(choice.art);
    }
  }
  const targetMatches = choices.filter((c) => c.id === target.id);
  if (targetMatches.length !== 1) return true; // target must be exactly once in choices
  if (isBlank(target.name) || isBlank(target.fact)) return true;
  if (clues.length === 0) return true;
  for (const clue of clues) {
    if (isBlank(clue)) return true;
    if (clueLeaksName(clue, target.name)) return true;
  }
  return false;
}

/** Picture reveal for a stage: strictly rising, below 1 until solved. With
 * `clues.length` clues the last stage is `clues.length + 1`, so dividing by
 * `clues.length + 2` keeps every stage below 1. */
function pictureRevealFor(stage: number, clueCount: number): number {
  return stage / (clueCount + 2);
}

/** The neutral accessible label for the mystery image until solved: no target
 * name, id slug or art path. */
const MYSTERY_LABEL = "Mystery creature";

/** Start a round. Refuses `invalid-round` (never throws) for an unfair deal;
 * a fresh round always begins at stage 0 with a neutral label. */
export function startWhoAmI(round: WhoAmIRound): WhoAmIStartResult {
  if (invalidRound(round)) return { ok: false, reason: "invalid-round" };
  const { target, choices, clues } = round;
  return {
    ok: true,
    state: {
      targetId: target.id,
      choiceIds: choices.map((c) => c.id),
      clues: [...clues],
      revealStage: 0,
      revealedClues: 0,
      pictureReveal: 0,
      guesses: [],
      solved: false,
      phase: "guessing",
      target: { ...target },
      choices: choices.map((c) => ({ ...c })),
    },
  };
}

/** Adapter from #808: `built` is `buildWhoAmIRound`'s return value from
 * who-am-i.ts. The caller supplies `fact`, the Field Guide fact for
 * `built.targetId` as a plain string — this core neither looks one up nor
 * invents one. Behaves exactly as `startWhoAmI` with the target taken from
 * the choices entry whose id is `built.targetId`; choice order and clues are
 * preserved and the inputs are never mutated. */
export function startWhoAmIFrom808(
  built:
    | { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] }
    | { ok: false; reason: string },
  fact: string,
): WhoAmIStartResult {
  if (!built.ok) return { ok: false, reason: "invalid-round" };
  const matches = built.choices.filter((c) => c.id === built.targetId);
  if (matches.length !== 1) return { ok: false, reason: "invalid-round" };
  if (isBlank(fact)) return { ok: false, reason: "invalid-round" };
  return startWhoAmI({
    target: { ...matches[0]!, fact },
    choices: built.choices,
    clues: built.clues,
  });
}

/** One reveal tap: advance a stage (cap `clues.length + 1`), show one more
 * clue and more of the picture. Inert once solved or at the cap. */
export function revealWhoAmIClue(state: WhoAmIState): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  const cap = state.clues.length + 1;
  if (state.revealStage >= cap) return state;
  const revealStage = state.revealStage + 1;
  return {
    ...state,
    revealStage,
    revealedClues: Math.min(revealStage, state.clues.length),
    pictureReveal: pictureRevealFor(revealStage, state.clues.length),
  };
}

/** Guess a choice. A wrong guess is recorded once and play continues
 * (retry, no penalty); a repeated wrong or unknown id changes nothing. A
 * correct guess solves: full picture, the creature's name, and the
 * celebration with its Field Guide fact. Inert once solved. */
export function guessWhoAmI(state: WhoAmIState, choiceId: string): WhoAmIState {
  if (state.solved || state.phase === "solved") return state;
  if (choiceId === state.targetId) {
    return { ...state, solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (!state.choiceIds.includes(choiceId) || state.guesses.includes(choiceId)) return state;
  return { ...state, guesses: [...state.guesses, choiceId] };
}

/** The mystery image's accessible label: neutral until solved, then naming
 * the creature. */
export function whoAmIMysteryLabel(state: WhoAmIState): string {
  return state.solved ? state.target.name : MYSTERY_LABEL;
}

/** The celebration once solved: the full creature, its name and its Field
 * Guide fact; `null` while the round is still being guessed. */
export function whoAmICelebration(state: WhoAmIState): { name: string; art: string | null; fact: string } | null {
  if (!state.solved) return null;
  return { name: state.target.name, art: state.target.art, fact: state.target.fact };
}
