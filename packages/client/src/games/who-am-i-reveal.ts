/**
 * Who Am I? reveal core (#809): a mystery silhouette revealed one clue at a
 * time. Pure state transitions only: no fetch, no writes, no narration. The
 * shell supplies the Field Guide fact and draws the picture from
 * `pictureReveal`; this module only tracks the round.
 *
 * The mystery image's accessible label stays neutral until the creature is
 * solved, a wrong guess is recorded once and always allows another try, and a
 * correct guess celebrates with the full creature, its name and its fact.
 */

export interface WhoAmIPicture {
  id: string;
  name: string;
  /** Site-absolute picture, or null when the content has none: missing art still plays. */
  art: string | null;
}

export interface WhoAmITarget extends WhoAmIPicture {
  /** The Field Guide fact for the target, supplied by the caller (the shell). */
  fact: string;
}

export type WhoAmIPhase = "guessing" | "solved";

export interface WhoAmIState {
  targetId: string;
  /** Choice ids in the dealt order. */
  choiceIds: string[];
  /** Every clue of the round; `revealedClues` counts how many are showing. */
  clues: string[];
  /** Reveal taps so far, capped at clues.length + 1. */
  revealStage: number;
  /** Clues showing: min(revealStage, clues.length). */
  revealedClues: number;
  /** Fraction of the picture showing (0..1); 1 only once solved. */
  pictureReveal: number;
  /** Wrong choice ids guessed so far, each recorded once, in order. */
  guesses: string[];
  solved: boolean;
  phase: WhoAmIPhase;
  /** The target picture with its fact. */
  target: WhoAmITarget;
  /** The choices in the dealt order. */
  choices: WhoAmIPicture[];
}

/** The contract's name for the state. */
export type State = WhoAmIState;

export type WhoAmIStartResult =
  | { ok: true; state: WhoAmIState }
  | { ok: false; reason: "invalid-round" };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const invalid = (): WhoAmIStartResult => ({ ok: false, reason: "invalid-round" });

interface ParsedRound {
  target: WhoAmITarget;
  choices: WhoAmIPicture[];
  clues: string[];
}

/**
 * Validate a round into a normalized copy, or null when the round is invalid.
 * Never throws: any malformed input reads as an invalid round.
 */
function parseRound(round: unknown): ParsedRound | null {
  if (!isRecord(round)) return null;
  const target = round["target"];
  const choices = round["choices"];
  const clues = round["clues"];
  if (!isRecord(target) || !Array.isArray(choices) || !Array.isArray(clues)) return null;
  if (choices.length < 2 || choices.length > 4) return null;

  const ids = new Set<string>();
  const arts = new Set<string>();
  const parsedChoices: WhoAmIPicture[] = [];
  for (const choice of choices) {
    if (!isRecord(choice)) return null;
    const id = choice["id"];
    const name = choice["name"];
    const art = choice["art"];
    if (typeof id !== "string" || id.trim().length === 0) return null;
    if (typeof name !== "string") return null;
    if (art !== null && art !== undefined && typeof art !== "string") return null;
    if (ids.has(id)) return null; // duplicate choice ids
    ids.add(id);
    const picture = typeof art === "string" ? art : null;
    if (picture !== null) {
      if (arts.has(picture)) return null; // duplicate non-null choice art
      arts.add(picture);
    }
    parsedChoices.push({ id, name, art: picture });
  }

  const targetId = target["id"];
  const targetName = target["name"];
  const targetFact = target["fact"];
  const targetArt = target["art"];
  if (typeof targetId !== "string" || targetId.trim().length === 0) return null;
  if (typeof targetName !== "string" || targetName.trim().length === 0) return null; // empty target name
  if (typeof targetFact !== "string" || targetFact.trim().length === 0) return null; // empty target fact
  if (targetArt !== null && targetArt !== undefined && typeof targetArt !== "string") return null;

  // The target must appear exactly once among the choices.
  if (parsedChoices.filter((choice) => choice.id === targetId).length !== 1) return null;

  if (clues.length === 0) return null; // no clues
  const leakedName = targetName.trim().toLowerCase();
  const parsedClues: string[] = [];
  for (const clue of clues) {
    if (typeof clue !== "string" || clue.trim().length === 0) return null; // blank clue
    if (clue.toLowerCase().includes(leakedName)) return null; // a clue naming the target
    parsedClues.push(clue);
  }

  return {
    target: {
      id: targetId,
      name: targetName,
      art: typeof targetArt === "string" ? targetArt : null,
      fact: targetFact,
    },
    choices: parsedChoices,
    clues: parsedClues,
  };
}

/** Fraction of the picture showing at a reveal stage: strictly rising, below 1 until solved. */
function pictureRevealAt(stage: number, clueCount: number): number {
  return stage / (clueCount + 2);
}

function startParsed(round: unknown): WhoAmIStartResult {
  try {
    const parsed = parseRound(round);
    if (!parsed) return invalid();
    const state: WhoAmIState = {
      targetId: parsed.target.id,
      choiceIds: parsed.choices.map((choice) => choice.id),
      clues: [...parsed.clues],
      revealStage: 0,
      revealedClues: 0,
      pictureReveal: 0,
      guesses: [],
      solved: false,
      phase: "guessing",
      target: parsed.target,
      choices: parsed.choices,
    };
    return { ok: true, state };
  } catch {
    return invalid();
  }
}

/**
 * Start a round. Refuses `invalid-round` (never throws) for fewer than 2 or
 * more than 4 choices, duplicate choice ids, duplicate non-null choice art,
 * a target not exactly once in the choices, an empty target name or fact, no
 * clues or a blank clue, or a clue containing the target name. Missing art
 * still plays. The input round is never mutated.
 */
export function startWhoAmI(round: {
  target: WhoAmITarget;
  choices: WhoAmIPicture[];
  clues: string[];
}): WhoAmIStartResult {
  return startParsed(round);
}

/**
 * Adapter from #808: `built` is buildWhoAmIRound's return value. Behaves
 * exactly as startWhoAmI with the choices entry whose id is `built.targetId`
 * as the target plus the caller-supplied Field Guide `fact`; choice order and
 * clues are preserved and the inputs are never mutated. Refuses
 * `invalid-round` (never throws) when `built.ok` is not true, the target is
 * absent or duplicated in the choices, or `fact` is empty or blank, in
 * addition to every startWhoAmI refusal.
 */
export function startWhoAmIFrom808(
  built:
    | { ok: true; targetId: string; clues: string[]; choices: WhoAmIPicture[] }
    | { ok: false; reason: string },
  fact: string,
): WhoAmIStartResult {
  try {
    const raw: unknown = built;
    if (!isRecord(raw) || raw["ok"] !== true) return invalid();
    if (typeof fact !== "string" || fact.trim().length === 0) return invalid();
    const targetId = raw["targetId"];
    const choices = raw["choices"];
    const clues = raw["clues"];
    if (typeof targetId !== "string" || !Array.isArray(choices) || !Array.isArray(clues)) {
      return invalid();
    }
    let match: Record<string, unknown> | null = null;
    for (const choice of choices) {
      if (isRecord(choice) && choice["id"] === targetId) {
        if (match) return invalid(); // the target is duplicated in the choices
        match = choice;
      }
    }
    if (!match) return invalid(); // the target is absent from the choices
    return startParsed({ target: { ...match, fact }, choices, clues });
  } catch {
    return invalid();
  }
}

/** Advance one reveal stage: a clue, then more of the picture, capped at clues.length + 1. Inert once solved or capped. */
export function revealWhoAmIClue(state: WhoAmIState): WhoAmIState {
  if (state.phase === "solved" || state.solved) return state;
  if (state.revealStage >= state.clues.length + 1) return state;
  const stage = state.revealStage + 1;
  return {
    ...state,
    revealStage: stage,
    revealedClues: Math.min(stage, state.clues.length),
    pictureReveal: pictureRevealAt(stage, state.clues.length),
  };
}

/**
 * Guess a choice. A wrong guess is recorded once and play continues (retry,
 * no penalty); repeated wrong and unknown ids change nothing. A correct guess
 * solves: phase "solved", pictureReveal 1. Inert once solved.
 */
export function guessWhoAmI(state: WhoAmIState, choiceId: string): WhoAmIState {
  if (state.phase === "solved" || state.solved) return state;
  if (typeof choiceId !== "string" || !state.choiceIds.includes(choiceId)) return state;
  if (choiceId === state.targetId) {
    return { ...state, solved: true, phase: "solved", pictureReveal: 1 };
  }
  if (state.guesses.includes(choiceId)) return state; // a wrong guess is recorded once
  return { ...state, guesses: [...state.guesses, choiceId] };
}

/** The clues showing at the current stage, in order. */
export function whoAmIRevealedClues(state: WhoAmIState): string[] {
  return state.clues.slice(0, state.revealedClues);
}

/** Neutral labels for the mystery image, tried in order until one cannot leak the answer. */
const NEUTRAL_LABELS = ["Mystery creature", "Mystery silhouette", "Who am I?"];

/** Every string that would give the answer away if the label contained it. */
function answerNeedles(target: WhoAmIPicture): string[] {
  const needles: string[] = [];
  const add = (value: string) => {
    const text = value.trim().toLowerCase();
    if (text.length > 0) needles.push(text);
  };
  const addWithParts = (value: unknown) => {
    if (typeof value !== "string") return;
    add(value);
    // The id's and the art path's own segments, and the slug forms.
    for (const part of value.toLowerCase().split(/[^a-z0-9]+/)) {
      if (part.length >= 3) needles.push(part);
    }
    add(value.toLowerCase().replace(/[^a-z0-9]+/g, " "));
    add(value.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
  };
  addWithParts(target.name);
  addWithParts(target.id);
  addWithParts(target.art);
  // The name's significant words, so a label never echoes part of the answer.
  for (const word of target.name.toLowerCase().split(/[^a-z0-9]+/)) {
    if (word.length >= 3) needles.push(word);
  }
  return needles;
}

function neutralLabel(target: WhoAmIPicture): string {
  const needles = answerNeedles(target);
  for (const label of NEUTRAL_LABELS) {
    const text = label.toLowerCase();
    if (!needles.some((needle) => text.includes(needle))) return label;
  }
  return "???";
}

/**
 * The mystery image's accessible label: neutral (no target name, id slug or
 * art path) until solved, then it names the creature.
 */
export function whoAmIMysteryLabel(state: WhoAmIState): string {
  if (state.phase === "solved" || state.solved) return state.target.name;
  return neutralLabel(state.target);
}

/**
 * The celebration after a correct answer: the full creature's name, its art
 * and its Field Guide fact. Null until solved.
 */
export function whoAmICelebration(
  state: WhoAmIState,
): { name: string; art: string | null; fact: string } | null {
  if (state.phase !== "solved" && !state.solved) return null;
  return { name: state.target.name, art: state.target.art, fact: state.target.fact };
}
